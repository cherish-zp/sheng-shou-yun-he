package service

import (
	"context"
	"database/sql/driver"
	"encoding/json"
	"errors"
	"strings"
	"testing"

	"sheng-shou-yun-he/backend/internal/model"
)

// --- JSON wire 契约(字段全部 snake_case,与前端 api/types.ts 严格一致) ---

func TestMysqlInsertRowsJSONContract(t *testing.T) {
	b, err := json.Marshal(MysqlInsertRowsRequest{
		ConnectionID: "c", Database: "d", Table: "t",
		Columns: []string{"id", "name"},
		Rows:    [][]*string{{strPtrOf("1"), nil}},
	})
	if err != nil {
		t.Fatalf("marshal request: %v", err)
	}
	for _, key := range []string{`"connection_id"`, `"database"`, `"table"`, `"columns"`, `"rows"`} {
		if !strings.Contains(string(b), key) {
			t.Fatalf("MysqlInsertRowsRequest JSON must expose %s, got %s", key, b)
		}
	}
	b, err = json.Marshal(MysqlInsertRowsResult{InsertedRows: 3})
	if err != nil {
		t.Fatalf("marshal result: %v", err)
	}
	for _, key := range []string{`"inserted_rows"`} {
		if !strings.Contains(string(b), key) {
			t.Fatalf("MysqlInsertRowsResult JSON must expose %s, got %s", key, b)
		}
	}
}

// --- 纯函数:INSERT 执行计划构造 ---

// insertDefs 构造三列的完整定义:id(自增主键)、name(NOT NULL 无默认)、note(可空)。
func insertDefs() []MysqlTableColumn {
	return []MysqlTableColumn{
		{Name: "id", Extra: "auto_increment", IsPrimaryKey: true},
		{Name: "name"},
		{Name: "note", Nullable: true},
	}
}

// TestBuildMysqlInsertExecQuoting 锁定参数化骨架:标识符反引号转义(内嵌反引号
// 双写),值一律 ? 占位、绝不出现在语句文本里。
func TestBuildMysqlInsertExecQuoting(t *testing.T) {
	plan, err := buildMysqlInsertExec("a`b", "t`x", []string{"na`me"},
		[][]*string{{strPtrOf("it's")}},
		[]MysqlTableColumn{{Name: "na`me", Nullable: true}})
	if err != nil {
		t.Fatalf("buildMysqlInsertExec: %v", err)
	}
	want := "INSERT INTO `a``b`.`t``x` (`na``me`) VALUES (?)"
	if plan.statement != want {
		t.Fatalf("statement:\n got %s\nwant %s", plan.statement, want)
	}
	if len(plan.rowArgs) != 1 || len(plan.rowArgs[0]) != 1 || plan.rowArgs[0][0] != "it's" {
		t.Fatalf("unexpected args: %+v", plan.rowArgs)
	}
}

// TestBuildMysqlInsertExecAutoIncrement 自增列语义:全部行为 nil → 剔除出列清单
// (交自增);任一行有值 → 保留显式插入,nil 行为以 NULL 参数交由服务器自增。
func TestBuildMysqlInsertExecAutoIncrement(t *testing.T) {
	// 全 nil:id 剔除。
	plan, err := buildMysqlInsertExec("app", "users", []string{"id", "name"},
		[][]*string{{nil, strPtrOf("a")}, {nil, strPtrOf("b")}}, insertDefs())
	if err != nil {
		t.Fatalf("all-nil auto_increment: %v", err)
	}
	want := "INSERT INTO `app`.`users` (`name`) VALUES (?)"
	if plan.statement != want {
		t.Fatalf("statement:\n got %s\nwant %s", plan.statement, want)
	}
	if len(plan.rowArgs) != 2 || plan.rowArgs[0][0] != "a" || plan.rowArgs[1][0] != "b" {
		t.Fatalf("unexpected args: %+v", plan.rowArgs)
	}

	// 全有值:保留显式插入。
	plan, err = buildMysqlInsertExec("app", "users", []string{"id", "name"},
		[][]*string{{strPtrOf("7"), strPtrOf("a")}}, insertDefs())
	if err != nil {
		t.Fatalf("explicit auto_increment: %v", err)
	}
	if plan.statement != "INSERT INTO `app`.`users` (`id`, `name`) VALUES (?, ?)" {
		t.Fatalf("statement: %s", plan.statement)
	}

	// 混合:列保留,nil 行以 NULL 参数交自增(MySQL 对自增列的 NULL 即生成)。
	plan, err = buildMysqlInsertExec("app", "users", []string{"id", "name"},
		[][]*string{{nil, strPtrOf("a")}, {strPtrOf("7"), strPtrOf("b")}}, insertDefs())
	if err != nil {
		t.Fatalf("mixed auto_increment: %v", err)
	}
	if plan.statement != "INSERT INTO `app`.`users` (`id`, `name`) VALUES (?, ?)" {
		t.Fatalf("statement: %s", plan.statement)
	}
	if plan.rowArgs[0][0] != nil || plan.rowArgs[0][1] != "a" || plan.rowArgs[1][0] != "7" {
		t.Fatalf("unexpected args: %+v", plan.rowArgs)
	}
}

// TestBuildMysqlInsertExecMissingNotNull NOT NULL 且无默认值(default 为 NULL 且
// extra 无 auto_increment/DEFAULT)而值为 nil:中文报错并列出全部缺失列名;
// 有默认值的 NOT NULL 列全行为 nil 时剔除出列清单(交默认值)。
func TestBuildMysqlInsertExecMissingNotNull(t *testing.T) {
	_, err := buildMysqlInsertExec("app", "users", []string{"name"},
		[][]*string{{nil}}, insertDefs())
	if err == nil || !strings.Contains(err.Error(), "name") {
		t.Fatalf("nil NOT NULL without default must fail naming the column, got %v", err)
	}

	// 多个缺失列全部列出。
	defs := append(insertDefs(), MysqlTableColumn{Name: "dept"})
	_, err = buildMysqlInsertExec("app", "users", []string{"name", "dept"},
		[][]*string{{strPtrOf("x"), nil}, {nil, nil}}, defs)
	if err == nil || !strings.Contains(err.Error(), "name") || !strings.Contains(err.Error(), "dept") {
		t.Fatalf("all missing columns must be listed, got %v", err)
	}

	// 有默认值的 NOT NULL 列:全 nil → 剔除(交默认值),不报错。
	withDefault := []MysqlTableColumn{
		{Name: "created_at", DefaultValue: strPtrOf("CURRENT_TIMESTAMP")},
		{Name: "name"},
	}
	plan, err := buildMysqlInsertExec("app", "users", []string{"created_at", "name"},
		[][]*string{{nil, strPtrOf("a")}}, withDefault)
	if err != nil {
		t.Fatalf("NOT NULL with default must be dropped, got %v", err)
	}
	if plan.statement != "INSERT INTO `app`.`users` (`name`) VALUES (?)" {
		t.Fatalf("statement: %s", plan.statement)
	}

	// extra 带 DEFAULT GENERATED 视为有默认值,不报错。
	generated := []MysqlTableColumn{
		{Name: "full_name", Extra: "DEFAULT GENERATED"},
		{Name: "name"},
	}
	plan, err = buildMysqlInsertExec("app", "users", []string{"full_name", "name"},
		[][]*string{{nil, strPtrOf("a")}}, generated)
	if err != nil {
		t.Fatalf("DEFAULT GENERATED must not error, got %v", err)
	}
	if plan.statement != "INSERT INTO `app`.`users` (`name`) VALUES (?)" {
		t.Fatalf("statement: %s", plan.statement)
	}
}

// TestBuildMysqlInsertExecShapeErrors 形状校验:表名/列清单/至少一行/行宽一致/
// 未知列;全部为中文错误,未知列错误含列名。
func TestBuildMysqlInsertExecShapeErrors(t *testing.T) {
	if _, err := buildMysqlInsertExec("app", " ", []string{"id"}, [][]*string{{strPtrOf("1")}}, insertDefs()); err == nil {
		t.Fatal("empty table must fail")
	}
	if _, err := buildMysqlInsertExec("app", "users", nil, [][]*string{{strPtrOf("1")}}, insertDefs()); err == nil {
		t.Fatal("empty columns must fail")
	}
	if _, err := buildMysqlInsertExec("app", "users", []string{"id"}, nil, insertDefs()); err == nil {
		t.Fatal("empty rows must fail")
	}
	// 行宽不匹配:报错含行号。
	_, err := buildMysqlInsertExec("app", "users", []string{"id", "name"},
		[][]*string{{strPtrOf("1"), strPtrOf("a")}, {strPtrOf("2")}}, insertDefs())
	if err == nil || !strings.Contains(err.Error(), "第 2 行") {
		t.Fatalf("width mismatch must name the row, got %v", err)
	}
	// 未知列:defs 查无此列。
	_, err = buildMysqlInsertExec("app", "users", []string{"ghost"},
		[][]*string{{strPtrOf("1")}}, insertDefs())
	if err == nil || !strings.Contains(err.Error(), "ghost") {
		t.Fatalf("unknown column must be rejected naming it, got %v", err)
	}
	// 纯自增表全部剔除后列清单为空:仍合法,渲染 () VALUES ()。
	autoOnly := []MysqlTableColumn{{Name: "id", Extra: "auto_increment"}}
	plan, err := buildMysqlInsertExec("app", "users", []string{"id"},
		[][]*string{{nil}, {nil}}, autoOnly)
	if err != nil {
		t.Fatalf("auto-only table must insert defaults: %v", err)
	}
	if plan.statement != "INSERT INTO `app`.`users` () VALUES ()" {
		t.Fatalf("statement: %s", plan.statement)
	}
	if len(plan.rowArgs) != 2 || len(plan.rowArgs[0]) != 0 {
		t.Fatalf("unexpected args: %+v", plan.rowArgs)
	}
}

// --- 客户端:fake 驱动离线验证(单事务全有或全无) ---

// fullColRow 渲染 information_schema.columns 全量形状的一行(列序同
// mysqlTableColumnsQuery)。def 为 nil 表示无默认值(column_default 为 NULL)。
func fullColRow(name string, nullable bool, def *string, extra, key string) []driver.Value {
	var d driver.Value
	if def != nil {
		d = *def
	}
	n := "NO"
	if nullable {
		n = "YES"
	}
	return []driver.Value{name, "varchar(255)", "varchar", n, d, extra, "", key}
}

// newInsertTestConn 供给 app.users:id(PRI, 自增)、name(NOT NULL)、note(可空),
// 主键元数据与全量列定义两路桩齐备。
func newInsertTestConn() *fakeMysqlDrvConn {
	return &fakeMysqlDrvConn{
		colsByTable: map[string][][2]string{"app.users": {{"id", "PRI"}, {"name", ""}, {"note", ""}}},
		fullColsByTable: map[string][][]driver.Value{"app.users": {
			fullColRow("id", false, nil, "auto_increment", "PRI"),
			fullColRow("name", false, nil, "", ""),
			fullColRow("note", true, nil, "", ""),
		}},
	}
}

func insertTestReq() MysqlInsertRowsRequest {
	return MysqlInsertRowsRequest{
		Database: "app", Table: "users",
		Columns: []string{"id", "name"},
		Rows: [][]*string{
			{strPtrOf("1"), strPtrOf("alice")},
			{nil, strPtrOf("bob")},
		},
	}
}

// TestMysqlInsertRowsCommitsTransaction 两行插入单事务提交:逐行参数化执行,
// 值按位置对齐进参数(nil → NULL 参数),语句文本与行数来自执行结果。
func TestMysqlInsertRowsCommitsTransaction(t *testing.T) {
	conn := newInsertTestConn()
	c, _ := newFakeMysqlClient(t, conn)
	res, err := c.InsertRows(context.Background(), insertTestReq())
	if err != nil {
		t.Fatalf("InsertRows: %v", err)
	}
	if res.InsertedRows != 2 {
		t.Fatalf("inserted_rows = %d, want 2", res.InsertedRows)
	}
	want := "INSERT INTO `app`.`users` (`id`, `name`) VALUES (?, ?)"
	if len(conn.execs) != 2 || conn.execs[0] != want || conn.execs[1] != want {
		t.Fatalf("unexpected execs: %+v", conn.execs)
	}
	if len(conn.execArgs[0]) != 2 || conn.execArgs[0][0] != "1" || conn.execArgs[0][1] != "alice" {
		t.Fatalf("row 1 args: %+v", conn.execArgs[0])
	}
	if len(conn.execArgs[1]) != 2 || conn.execArgs[1][0] != nil || conn.execArgs[1][1] != "bob" {
		t.Fatalf("row 2 args: %+v", conn.execArgs[1])
	}
	if len(conn.txs) != 1 || !conn.txs[0].committed || conn.txs[0].rolledBack {
		t.Fatalf("transaction must commit exactly once: %+v", conn.txs)
	}
}

// TestMysqlInsertRowsDropsAllNilAutoIncrement 自增列全 nil 时剔除,交自增。
func TestMysqlInsertRowsDropsAllNilAutoIncrement(t *testing.T) {
	conn := newInsertTestConn()
	c, _ := newFakeMysqlClient(t, conn)
	req := insertTestReq()
	req.Columns = []string{"id", "name"}
	req.Rows = [][]*string{{nil, strPtrOf("a")}, {nil, strPtrOf("b")}}
	res, err := c.InsertRows(context.Background(), req)
	if err != nil {
		t.Fatalf("InsertRows: %v", err)
	}
	if res.InsertedRows != 2 {
		t.Fatalf("inserted_rows = %d, want 2", res.InsertedRows)
	}
	want := "INSERT INTO `app`.`users` (`name`) VALUES (?)"
	if len(conn.execs) != 2 || conn.execs[0] != want {
		t.Fatalf("unexpected execs: %+v", conn.execs)
	}
}

// TestMysqlInsertRowsRollsBackOnRowFailure 第二行失败:错误透出(含行号与驱动
// 文本)、事务回滚、第一行不落库(全有或全无)。
func TestMysqlInsertRowsRollsBackOnRowFailure(t *testing.T) {
	conn := newInsertTestConn()
	conn.execErr = errors.New("Duplicate entry '2' for key 'users.PRIMARY'")
	conn.execErrAt = 1
	c, _ := newFakeMysqlClient(t, conn)
	_, err := c.InsertRows(context.Background(), insertTestReq())
	if err == nil || !strings.Contains(err.Error(), "insert row 2") || !strings.Contains(err.Error(), "Duplicate entry") {
		t.Fatalf("row-2 failure must surface with row number, got %v", err)
	}
	if len(conn.txs) != 1 || !conn.txs[0].rolledBack || conn.txs[0].committed {
		t.Fatalf("failed batch must roll back: %+v", conn.txs)
	}
	if len(conn.execs) != 2 {
		t.Fatalf("both rows must have been attempted: %+v", conn.execs)
	}
}

// TestMysqlInsertRowsRejectsUnknownColumn 未知列在白名单处先拦:不发全量列定义
// 查询,不开事务,不执行任何语句。
func TestMysqlInsertRowsRejectsUnknownColumn(t *testing.T) {
	conn := newInsertTestConn()
	c, _ := newFakeMysqlClient(t, conn)
	req := insertTestReq()
	req.Columns = []string{"id", "ghost"}
	if _, err := c.InsertRows(context.Background(), req); err == nil || !strings.Contains(err.Error(), "ghost") {
		t.Fatalf("unknown column must be rejected naming it, got %v", err)
	}
	if len(conn.txs) != 0 || len(conn.execs) != 0 || conn.fullColQueries != 0 {
		t.Fatalf("nothing may run after a whitelist failure: txs=%+v execs=%+v fullColQueries=%d",
			conn.txs, conn.execs, conn.fullColQueries)
	}
}

// TestMysqlInsertRowsRejectsMissingNotNull NOT NULL 无默认值缺失在执行前拦截:
// 不开事务,不执行任何语句。
func TestMysqlInsertRowsRejectsMissingNotNull(t *testing.T) {
	conn := newInsertTestConn()
	c, _ := newFakeMysqlClient(t, conn)
	req := insertTestReq()
	req.Columns = []string{"name", "note"}
	req.Rows = [][]*string{{nil, nil}}
	if _, err := c.InsertRows(context.Background(), req); err == nil || !strings.Contains(err.Error(), "name") {
		t.Fatalf("missing NOT NULL must fail naming the column, got %v", err)
	}
	if len(conn.txs) != 0 || len(conn.execs) != 0 {
		t.Fatalf("nothing may run after validation failure: txs=%+v execs=%+v", conn.txs, conn.execs)
	}
}

// TestMysqlInsertRowsInvalidatesCountCache 插入成功后行数计数失效,下次翻页
// 重新 COUNT;元数据不受数据写影响(自增列全 nil,交自增)。
func TestMysqlInsertRowsInvalidatesCountCache(t *testing.T) {
	conn := &fakeMysqlDrvConn{
		engineByTable: map[string]string{"app.users": "InnoDB"},
		colsByTable:   map[string][][2]string{"app.users": {{"id", "PRI"}, {"name", ""}}},
		fullColsByTable: map[string][][]driver.Value{"app.users": {
			fullColRow("id", false, nil, "auto_increment", "PRI"),
			fullColRow("name", false, nil, "", ""),
		}},
		queryRows: &fakeMysqlDrvRows{cols: []string{"id", "name"}, vals: [][]driver.Value{
			{int64(1), "a"},
		}},
		countRows: &fakeMysqlDrvRows{cols: []string{"COUNT(*)"}, vals: [][]driver.Value{{int64(42)}}},
	}
	c, _ := newFakeMysqlClient(t, conn)
	ctx := context.Background()
	if _, err := c.PageRows(ctx, "app", "users", "", "", true, 10, 0); err != nil {
		t.Fatalf("PageRows: %v", err)
	}
	req := MysqlInsertRowsRequest{Database: "app", Table: "users",
		Columns: []string{"name"},
		Rows:    [][]*string{{strPtrOf("a")}},
	}
	if _, err := c.InsertRows(ctx, req); err != nil {
		t.Fatalf("InsertRows: %v", err)
	}
	if _, err := c.PageRows(ctx, "app", "users", "", "", true, 10, 0); err != nil {
		t.Fatalf("PageRows after insert: %v", err)
	}
	if conn.countQueries != 2 {
		t.Fatalf("count cache must be invalidated by InsertRows, got %d count queries", conn.countQueries)
	}
	if conn.engineQueries != 1 || len(conn.pkArgs) != 1 {
		t.Fatalf("data writes must not invalidate the metadata cache: engine=%d pk=%d",
			conn.engineQueries, len(conn.pkArgs))
	}
}

// --- Service 层委托:断言池中 *MysqlClient(而非接口 fake) ---

func TestMysqlInsertRowsServiceDelegation(t *testing.T) {
	svc, _ := newTestService(t)
	ctx := context.Background()
	c, _ := svc.CreateConnection(ctx, &model.Connection{
		Name:   "mysql-local",
		Type:   model.ConnectionTypeMySQL,
		Config: model.MustConfigJSON(model.MysqlConfig{Host: "127.0.0.1"}),
	})
	conn := newInsertTestConn()
	client, _ := newFakeMysqlClient(t, conn)
	if err := svc.PutPooledForTest(c.ID, client); err != nil {
		t.Fatalf("pool client: %v", err)
	}
	req := insertTestReq()
	req.ConnectionID = c.ID
	res, err := svc.MysqlInsertRows(ctx, req)
	if err != nil {
		t.Fatalf("MysqlInsertRows: %v", err)
	}
	if res.InsertedRows != 2 {
		t.Fatalf("inserted_rows = %d, want 2", res.InsertedRows)
	}
	if len(conn.execs) != 2 || !strings.HasPrefix(conn.execs[0], "INSERT INTO `app`.`users`") {
		t.Fatalf("insert must reach the pooled client, got %+v", conn.execs)
	}
}

func TestMysqlInsertRowsServiceRejectsNonMysqlClient(t *testing.T) {
	svc, _ := newTestService(t)
	ctx := context.Background()
	c, _ := svc.CreateConnection(ctx, &model.Connection{
		Name:   "mysql-local",
		Type:   model.ConnectionTypeMySQL,
		Config: model.MustConfigJSON(model.MysqlConfig{Host: "127.0.0.1"}),
	})
	if err := svc.PutPooledForTest(c.ID, &fakeDataSource{}); err != nil {
		t.Fatalf("pool fake: %v", err)
	}
	_, err := svc.MysqlInsertRows(ctx, MysqlInsertRowsRequest{ConnectionID: c.ID, Database: "app", Table: "users"})
	if err == nil || !strings.Contains(err.Error(), "not a MySQL/TiDB source") {
		t.Fatalf("non-mysql pooled client must be rejected, got %v", err)
	}
}
