// MySQL/TiDB 数据网格「新增行」:批量插入以单事务全有或全无执行。列清单必须
// 是表中真实列(带缓存的浏览元数据做白名单,完整列定义回源补语义);自增列
// 全行为 nil 时剔除出列清单交自增,NOT NULL 且无默认值的列缺值在执行前中文
// 报错并列出全部缺失列;逐行参数化(? 占位)执行,值绝不进语句文本。
package service

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"strings"
)

// --- 请求/响应形状(与前端 api/types.ts 的 MySQL 批量插入契约严格一致) ---

// MysqlInsertRowsRequest 批量插入:Columns 与 Rows 内层按位置对齐,nil 单元格
// 表示 SQL NULL。Database 可为空,兜底连接配置的默认库。
type MysqlInsertRowsRequest struct {
	ConnectionID string      `json:"connection_id"`
	Database     string      `json:"database"`
	Table        string      `json:"table"`
	Columns      []string    `json:"columns"`
	Rows         [][]*string `json:"rows"`
}

// MysqlInsertRowsResult 返回成功插入的行数(单事务全成才有结果)。
type MysqlInsertRowsResult struct {
	InsertedRows int64 `json:"inserted_rows"`
}

// mysqlInsertPlan 是一次批量插入的执行计划:语句骨架全行共用(列清单一致),
// 参数逐行一份。
type mysqlInsertPlan struct {
	statement string  // 参数化 INSERT 骨架,逐行复用
	rowArgs   [][]any // 与 Rows 一一对应的参数(nil 单元格 → nil 参数 = SQL NULL)
}

// InsertRows 批量插入:先全部校验并构造计划(白名单 → 完整列定义 → 形状与
// 列语义),再以单事务逐行参数化执行——任一行失败 Rollback 并返回错误,全部
// 成功 Commit。成功后失效该表的行数计数缓存(元数据不受数据写影响)。
func (c *MysqlClient) InsertRows(ctx context.Context, req MysqlInsertRowsRequest) (MysqlInsertRowsResult, error) {
	var res MysqlInsertRowsResult
	db := c.resolveDatabase(req.Database)
	if strings.TrimSpace(db) == "" {
		return res, errors.New("无法定位目标库:请求未带库名且连接未配置默认库")
	}
	if strings.TrimSpace(req.Table) == "" {
		return res, errors.New("表名不能为空")
	}
	// 白名单:列必须是表中真实列(与翻页/控制台/删除同源的带缓存元数据)。
	cols, _, err := c.tableColumnsWithPK(ctx, c.db, db, req.Table)
	if err != nil {
		return res, err
	}
	known := make(map[string]bool, len(cols))
	for _, col := range cols {
		known[col.Name] = true
	}
	for _, name := range req.Columns {
		if !known[name] {
			return res, fmt.Errorf("列 %q 不是表 %s 的有效列", name, req.Table)
		}
	}
	// 完整列定义:auto_increment / NOT NULL / 默认值语义(现查,见
	// mysqlTableFullColumns 注释)。
	defs, err := c.mysqlTableFullColumns(ctx, db, req.Table)
	if err != nil {
		return res, err
	}
	plan, err := buildMysqlInsertExec(db, req.Table, req.Columns, req.Rows, defs)
	if err != nil {
		return res, err
	}
	tx, err := c.db.BeginTx(ctx, nil)
	if err != nil {
		return res, fmt.Errorf("begin insert tx: %w", err)
	}
	for i, args := range plan.rowArgs {
		if _, err := tx.ExecContext(ctx, plan.statement, args...); err != nil {
			_ = tx.Rollback()
			return res, fmt.Errorf("insert row %d: %w", i+1, err)
		}
	}
	if err := tx.Commit(); err != nil {
		return res, fmt.Errorf("commit insert: %w", err)
	}
	c.invalidateMysqlBrowseCounts(db, req.Table)
	res.InsertedRows = int64(len(plan.rowArgs))
	return res, nil
}

// buildMysqlInsertExec 构造参数化 INSERT 执行计划:标识符反引号转义,值一律
// ? 占位。列语义判定(逐列,跨全部行):
//   - auto_increment 且全部行 nil → 剔除出列清单(交自增);
//   - NOT NULL 且无默认值(default 为 NULL 且 extra 无 auto_increment/DEFAULT)
//     且任一行 nil → 报错列出全部缺失列名;
//   - NOT NULL 但有默认值且全部行 nil → 剔除出列清单(交默认值);
//   - 其余保留,nil 单元格以 NULL 参数下发(自增列的 NULL 亦由服务器生成)。
func buildMysqlInsertExec(database, table string, columns []string, rows [][]*string, defs []MysqlTableColumn) (mysqlInsertPlan, error) {
	var plan mysqlInsertPlan
	if strings.TrimSpace(table) == "" {
		return plan, errors.New("表名不能为空")
	}
	if len(columns) == 0 {
		return plan, errors.New("插入列清单不能为空")
	}
	if len(rows) == 0 {
		return plan, errors.New("至少要插入一行")
	}
	for i, row := range rows {
		if len(row) != len(columns) {
			return plan, fmt.Errorf("第 %d 行的值个数 %d 与列清单 %d 列不一致", i+1, len(row), len(columns))
		}
	}
	defByName := make(map[string]MysqlTableColumn, len(defs))
	for _, def := range defs {
		defByName[def.Name] = def
	}
	for _, name := range columns {
		if _, ok := defByName[name]; !ok {
			return plan, fmt.Errorf("列 %q 不是表 %s 的有效列", name, table)
		}
	}
	keep := make([]bool, len(columns))
	var missing []string
	for i, name := range columns {
		def := defByName[name]
		autoInc := mysqlColumnHasAutoIncrement(def.Extra)
		hasDefault := def.DefaultValue != nil || mysqlExtraHasDefault(def.Extra)
		anyNil, allNil := false, true
		for _, row := range rows {
			if row[i] == nil {
				anyNil = true
			} else {
				allNil = false
			}
		}
		switch {
		case autoInc && allNil:
			// 剔除,交自增。
		case !def.Nullable && !autoInc && !hasDefault && anyNil:
			missing = append(missing, name)
		case !def.Nullable && allNil:
			// NOT NULL 且有默认值(能走到这里必非自增),全 nil → 剔除交默认值。
		default:
			keep[i] = true
		}
	}
	if len(missing) > 0 {
		return plan, fmt.Errorf("以下 NOT NULL 且无默认值的列缺少值: %s", strings.Join(missing, ", "))
	}
	quoted := make([]string, 0, len(columns))
	placeholders := make([]string, 0, len(columns))
	for i, name := range columns {
		if !keep[i] {
			continue
		}
		quoted = append(quoted, quoteMysqlIdent(name))
		placeholders = append(placeholders, "?")
	}
	plan.statement = "INSERT INTO " + quoteMysqlIdent(database) + "." + quoteMysqlIdent(table) +
		" (" + strings.Join(quoted, ", ") + ") VALUES (" + strings.Join(placeholders, ", ") + ")"
	plan.rowArgs = make([][]any, 0, len(rows))
	for _, row := range rows {
		args := make([]any, 0, len(columns))
		for i := range columns {
			if !keep[i] {
				continue
			}
			args = append(args, mysqlArg(row[i]))
		}
		plan.rowArgs = append(plan.rowArgs, args)
	}
	return plan, nil
}

// mysqlColumnHasAutoIncrement 判断 extra 是否携带 auto_increment(大小写不敏感)。
func mysqlColumnHasAutoIncrement(extra string) bool {
	return strings.Contains(strings.ToLower(extra), "auto_increment")
}

// mysqlExtraHasDefault 判断 extra 是否携带 DEFAULT 标记(MySQL 8 的
// DEFAULT GENERATED 等表达式默认值形态)。
func mysqlExtraHasDefault(extra string) bool {
	return strings.Contains(strings.ToLower(extra), "default")
}

// mysqlTableFullColumns 拉取一表的完整列定义(nullable/default/extra/主键),
// 与表结构编辑器同源(同一 SQL、同一扫描)。插入校验用它判定 auto_increment
// 剔除与 NOT NULL 缺值;每次插入现查一次(单次往返):带缓存的浏览元数据
// (tableColumnsWithPK)不含这些字段,而新增行要求拿到 DDL 后的最新定义,
// 不宜再叠一层 TTL 缓存(经 SQL 控制台执行的 ALTER 依赖 TTL 兜底,见
// TableCreateSQL 注释)。
func (c *MysqlClient) mysqlTableFullColumns(ctx context.Context, database, table string) ([]MysqlTableColumn, error) {
	rows, err := c.db.QueryContext(ctx, mysqlTableColumnsQuery, database, table)
	if err != nil {
		return nil, fmt.Errorf("table columns: %w", err)
	}
	defer rows.Close()
	var cols []MysqlTableColumn
	for rows.Next() {
		var (
			name, colType, dataType, nullable, extra, comment, key sql.NullString
			def                                                    sql.NullString
		)
		if err := rows.Scan(&name, &colType, &dataType, &nullable, &def, &extra, &comment, &key); err != nil {
			return nil, fmt.Errorf("scan column: %w", err)
		}
		col := MysqlTableColumn{
			Name:         name.String,
			ColumnType:   colType.String,
			DataType:     dataType.String,
			Nullable:     strings.EqualFold(nullable.String, "YES"),
			Extra:        extra.String,
			Comment:      comment.String,
			IsPrimaryKey: strings.EqualFold(strings.TrimSpace(key.String), "PRI"),
		}
		if def.Valid {
			v := def.String
			col.DefaultValue = &v
		}
		cols = append(cols, col)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return cols, nil
}

// --- Service 层委托(断言生产 *MysqlClient;危险操作的审计由 app 层落) ---

// MysqlInsertRows 批量插入(危险操作,审计由 app 层落)。
func (s *Service) MysqlInsertRows(ctx context.Context, req MysqlInsertRowsRequest) (MysqlInsertRowsResult, error) {
	if err := s.ensureWritable(ctx); err != nil {
		return MysqlInsertRowsResult{}, err
	}
	m, err := s.mysqlClient(ctx, req.ConnectionID)
	if err != nil {
		return MysqlInsertRowsResult{}, err
	}
	return m.InsertRows(ctx, req)
}
