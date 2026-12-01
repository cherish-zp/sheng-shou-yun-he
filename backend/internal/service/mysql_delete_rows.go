// MySQL/TiDB 数据网格「批量删除行」:逐行复用单行删除的同源校验(只许主键
// 定位、值不可为 NULL),全部行先校验、先构造参数,再以单事务逐行参数化执行
// ——任一行失败整体回滚。语句与执行同源(标识符反引号转义),值走 ? 占位,
// 绝不进语句文本。
package service

import (
	"context"
	"errors"
	"fmt"
	"strings"

	"sheng-shou-yun-he/backend/internal/model"
)

// --- 请求/响应形状(与前端 api/types.ts 的 MySQL 批量删除契约严格一致) ---

// MysqlDeleteRowsRequest 批量按主键删除:Wheres 每项定位一行,沿用单行删除的
// WHERE 契约(只许主键列、值不可为 NULL)。Database 可为空,兜底默认库。
type MysqlDeleteRowsRequest struct {
	ConnectionID string                   `json:"connection_id"`
	Database     string                   `json:"database"`
	Table        string                   `json:"table"`
	Wheres       [][]model.MysqlCellValue `json:"wheres"`
}

// MysqlDeleteRowsResult 返回成功删除的行数(单事务全成才有结果)。
type MysqlDeleteRowsResult struct {
	DeletedRows int64 `json:"deleted_rows"`
}

// DeleteRows 批量删除:逐行走 validateMysqlDelete 同源校验并构造参数化语句,
// 全部就绪后以单事务执行——任一行失败 Rollback 并返回错误,全部成功 Commit。
// 成功后失效该表的行数计数缓存(元数据不受数据写影响)。
func (c *MysqlClient) DeleteRows(ctx context.Context, req MysqlDeleteRowsRequest) (MysqlDeleteRowsResult, error) {
	var res MysqlDeleteRowsResult
	db := c.resolveDatabase(req.Database)
	if strings.TrimSpace(db) == "" {
		return res, errors.New("无法定位目标库:请求未带库名且连接未配置默认库")
	}
	if len(req.Wheres) == 0 {
		return res, errors.New("至少要删除一行")
	}
	// 先全部校验并构参(主键元数据走 30s 缓存,重复行不重复回源):不开着
	// 事务做校验,校验失败零副作用。
	stmts := make([]string, len(req.Wheres))
	argsList := make([][]any, len(req.Wheres))
	for i, where := range req.Wheres {
		if err := c.validateMysqlDelete(ctx, db, req.Table, where); err != nil {
			return res, err
		}
		stmt, args, err := buildMysqlDeleteRowsExec(db, req.Table, where)
		if err != nil {
			return res, err // validateMysqlDelete 已校验,防御性兜底
		}
		stmts[i], argsList[i] = stmt, args
	}
	tx, err := c.db.BeginTx(ctx, nil)
	if err != nil {
		return res, fmt.Errorf("begin delete tx: %w", err)
	}
	for i := range stmts {
		if _, err := tx.ExecContext(ctx, stmts[i], argsList[i]...); err != nil {
			_ = tx.Rollback()
			return res, fmt.Errorf("delete row %d: %w", i+1, err)
		}
	}
	if err := tx.Commit(); err != nil {
		return res, fmt.Errorf("commit delete: %w", err)
	}
	c.invalidateMysqlBrowseCounts(db, req.Table)
	res.DeletedRows = int64(len(stmts))
	return res, nil
}

// buildMysqlDeleteRowsExec 渲染一行的参数化 DELETE:与展示构造共用
// validateMysqlDeleteWhere 校验(条件非空、列名非空、主键值不可为 NULL),
// 标识符反引号转义,值一律 ? 占位(校验已拒绝 NULL 值,不会产出 IS NULL)。
func buildMysqlDeleteRowsExec(database, table string, where []model.MysqlCellValue) (string, []any, error) {
	if strings.TrimSpace(table) == "" {
		return "", nil, errors.New("表名不能为空")
	}
	if err := validateMysqlDeleteWhere(where); err != nil {
		return "", nil, err
	}
	wheres, args, err := mysqlWherePlaceholders(where)
	if err != nil {
		return "", nil, err // validateMysqlDeleteWhere 已校验,防御性兜底
	}
	return "DELETE FROM " + quoteMysqlIdent(database) + "." + quoteMysqlIdent(table) +
		" WHERE " + wheres, args, nil
}

// --- Service 层委托(断言生产 *MysqlClient;危险操作的审计由 app 层落) ---

// MysqlDeleteRows 批量删除(危险操作,审计由 app 层落)。
func (s *Service) MysqlDeleteRows(ctx context.Context, req MysqlDeleteRowsRequest) (MysqlDeleteRowsResult, error) {
	if err := s.ensureWritable(ctx); err != nil {
		return MysqlDeleteRowsResult{}, err
	}
	m, err := s.mysqlClient(ctx, req.ConnectionID)
	if err != nil {
		return MysqlDeleteRowsResult{}, err
	}
	return m.DeleteRows(ctx, req)
}
