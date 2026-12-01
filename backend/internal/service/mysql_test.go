package service

import (
	"context"
	"database/sql"
	"database/sql/driver"
	"errors"
	"io"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/go-sql-driver/mysql"

	"sheng-shou-yun-he/backend/internal/model"
)

func strPtrOf(s string) *string { return &s }

// --- 纯函数:DSN 构造 ---

func TestBuildMysqlDSN_Basics(t *testing.T) {
	dsn, err := buildMysqlDSN(model.MysqlConfig{Host: "127.0.0.1", Port: 4000, Username: "root", Password: "pw", Database: "app"}, "")
	if err != nil {
		t.Fatalf("buildMysqlDSN: %v", err)
	}
	for _, want := range []string{
		"root:pw@tcp(127.0.0.1:4000)/app",
		"charset=utf8mb4",
		"parseTime=true",
		"loc=Local",
	} {
		if !strings.Contains(dsn, want) {
			t.Fatalf("dsn must contain %q, got %s", want, dsn)
		}
	}
	if strings.Contains(dsn, "tls=") {
		t.Fatalf("disabled tls_mode must not append a tls param, got %s", dsn)
	}
}

func TestBuildMysqlDSN_DefaultPort(t *testing.T) {
	dsn, err := buildMysqlDSN(model.MysqlConfig{Host: "h"}, "")
	if err != nil {
		t.Fatalf("buildMysqlDSN: %v", err)
	}
	if !strings.Contains(dsn, "tcp(h:3306)") {
		t.Fatalf("port 0 must default to 3306, got %s", dsn)
	}
}

func TestBuildMysqlDSN_TLSModes(t *testing.T) {
	dsn, err := buildMysqlDSN(model.MysqlConfig{Host: "h", TLSMode: model.MysqlTLSSkipVerify}, "")
	if err != nil {
		t.Fatalf("buildMysqlDSN: %v", err)
	}
	if !strings.Contains(dsn, "tls=skip-verify") {
		t.Fatalf("skip-verify must map to tls=skip-verify, got %s", dsn)
	}

	dsn, err = buildMysqlDSN(model.MysqlConfig{Host: "h", TLSMode: model.MysqlTLSVerifyFull}, "")
	if err != nil {
		t.Fatalf("buildMysqlDSN: %v", err)
	}
	want := "tls=" + mysqlTLSConfigName("h")
	if !strings.Contains(dsn, want) {
		t.Fatalf("verify-full must register a custom tls name, want %q in %s", want, dsn)
	}
	// 同一 host 重复注册必须幂等(不报错、名字稳定)。
	dsn2, err := buildMysqlDSN(model.MysqlConfig{Host: "h", TLSMode: model.MysqlTLSVerifyFull}, "")
	if err != nil || dsn2 != dsn {
		t.Fatalf("verify-full registration must be idempotent: %v %s vs %s", err, dsn2, dsn)
	}
}

func TestBuildMysqlDSN_EscapesCredentials(t *testing.T) {
	dsn, err := buildMysqlDSN(model.MysqlConfig{Host: "h", Username: "u@ser", Password: "p@ss'w/rd"}, "")
	if err != nil {
		t.Fatalf("buildMysqlDSN: %v", err)
	}
	// DSN 必须能被驱动解析回去,凭据不破坏结构。
	parsed, err := mysql.ParseDSN(dsn)
	if err != nil {
		t.Fatalf("ParseDSN: %v (dsn %s)", err, dsn)
	}
	if parsed.User != "u@ser" || parsed.Passwd != "p@ss'w/rd" {
		t.Fatalf("credentials must round-trip: user=%q passwd=%q", parsed.User, parsed.Passwd)
	}
}

func TestBuildMysqlDSN_RejectsInvalidConfig(t *testing.T) {
	if _, err := buildMysqlDSN(model.MysqlConfig{}, ""); err == nil {
		t.Fatal("empty host must be rejected before dialing")
	}
}

// --- 纯函数:单元格更新的展示文本与参数化语句 ---

func TestBuildMysqlCellUpdateStatement_DisplayText(t *testing.T) {
	set := model.MysqlCellValue{Column: "note", Value: strPtrOf("it's")}
	where := []model.MysqlCellValue{{Column: "id", Value: strPtrOf("1")}}
	stmt, err := buildMysqlCellUpdateStatement("app", "users", set, where)
	if err != nil {
		t.Fatalf("buildMysqlCellUpdateStatement: %v", err)
	}
	want := "UPDATE `app`.`users` SET `note` = 'it''s' WHERE `id` = '1'"
	if stmt != want {
		t.Fatalf("unexpected statement:\n got %s\nwant %s", stmt, want)
	}

	// nil 值渲染为 NULL。
	stmt, err = buildMysqlCellUpdateStatement("app", "users", model.MysqlCellValue{Column: "note"}, where)
	if err != nil {
		t.Fatalf("buildMysqlCellUpdateStatement: %v", err)
	}
	if !strings.Contains(stmt, "SET `note` = NULL") {
		t.Fatalf("nil value must render as NULL, got %s", stmt)
	}
}

func TestBuildMysqlCellUpdateStatement_Validation(t *testing.T) {
	where := []model.MysqlCellValue{{Column: "id", Value: strPtrOf("1")}}
	if _, err := buildMysqlCellUpdateStatement("app", " ", model.MysqlCellValue{Column: "a"}, where); err == nil {
		t.Fatal("empty table must be rejected")
	}
	if _, err := buildMysqlCellUpdateStatement("app", "t", model.MysqlCellValue{Column: " "}, where); err == nil {
		t.Fatal("empty set column must be rejected")
	}
	if _, err := buildMysqlCellUpdateStatement("app", "t", model.MysqlCellValue{Column: "a"}, nil); err == nil {
		t.Fatal("empty where must be rejected")
	}
	if _, err := buildMysqlCellUpdateStatement("app", "t", model.MysqlCellValue{Column: "a"},
		[]model.MysqlCellValue{{Column: " ", Value: strPtrOf("1")}}); err == nil {
		t.Fatal("empty where column must be rejected")
	}
}

func TestBuildMysqlUpdateExec_Parameterized(t *testing.T) {
	set := model.MysqlCellValue{Column: "note", Value: strPtrOf("x")}
	where := []model.MysqlCellValue{
		{Column: "id", Value: strPtrOf("1")},
		{Column: "tenant", Value: strPtrOf("a")},
	}
	query, args, err := buildMysqlUpdateExec("app", "users", set, where)
	if err != nil {
		t.Fatalf("buildMysqlUpdateExec: %v", err)
	}
	want := "UPDATE `app`.`users` SET `note` = ? WHERE `id` = ? AND `tenant` = ?"
	if query != want {
		t.Fatalf("unexpected query:\n got %s\nwant %s", query, want)
	}
	if len(args) != 3 || args[0].(string) != "x" || args[1].(string) != "1" || args[2].(string) != "a" {
		t.Fatalf("unexpected args: %+v", args)
	}
}

func TestBuildMysqlUpdateExec_NilValueIsNULLArg(t *testing.T) {
	// SET 值 nil → 参数 nil(驱动发送 SQL NULL);WHERE 值 nil → IS NULL 且不带参数。
	set := model.MysqlCellValue{Column: "note"}
	where := []model.MysqlCellValue{{Column: "id"}, {Column: "k", Value: strPtrOf("a")}}
	query, args, err := buildMysqlUpdateExec("app", "t", set, where)
	if err != nil {
		t.Fatalf("buildMysqlUpdateExec: %v", err)
	}
	want := "UPDATE `app`.`t` SET `note` = ? WHERE `id` IS NULL AND `k` = ?"
	if query != want {
		t.Fatalf("unexpected query:\n got %s\nwant %s", query, want)
	}
	if len(args) != 2 || args[0] != nil || args[1].(string) != "a" {
		t.Fatalf("unexpected args: %+v", args)
	}
}

func TestBuildMysqlCountQuery(t *testing.T) {
	where := []model.MysqlCellValue{{Column: "id", Value: strPtrOf("1")}}
	query, args, err := buildMysqlCountQuery("app", "users", where)
	if err != nil {
		t.Fatalf("buildMysqlCountQuery: %v", err)
	}
	if query != "SELECT COUNT(*) FROM `app`.`users` WHERE `id` = ?" {
		t.Fatalf("unexpected count query: %s", query)
	}
	if len(args) != 1 || args[0].(string) != "1" {
		t.Fatalf("unexpected args: %+v", args)
	}
	if _, _, err := buildMysqlCountQuery("app", "users", nil); err == nil {
		t.Fatal("empty where must be rejected for count")
	}
}

// --- 纯函数:主键校验(表无主键/where 仅允许主键列) ---

func TestRequireMysqlPrimaryKey(t *testing.T) {
	if err := requireMysqlPrimaryKey(nil); err == nil || !strings.Contains(err.Error(), "表无主键") {
		t.Fatalf("no primary key must error with 表无主键, got %v", err)
	}
	if err := requireMysqlPrimaryKey([]string{"id"}); err != nil {
		t.Fatalf("primary key present must pass: %v", err)
	}
}

func TestValidateMysqlEditWhere(t *testing.T) {
	if err := validateMysqlEditWhere(nil, []string{"id"}, []string{"id", "name"}); err == nil {
		t.Fatal("empty where must be rejected")
	}
	// 主键模式:条件列 ⊆ 主键列。
	if err := validateMysqlEditWhere([]model.MysqlCellValue{{Column: "id", Value: strPtrOf("1")}}, []string{"id", "tenant"}, []string{"id", "name", "tenant"}); err != nil {
		t.Fatalf("primary-key where must pass: %v", err)
	}
	// 整行模式:条件列集合 == 表全部列集合(顺序无关)。
	wholeRow := []model.MysqlCellValue{
		{Column: "name", Value: strPtrOf("x")},
		{Column: "id", Value: strPtrOf("1")},
	}
	if err := validateMysqlEditWhere(wholeRow, nil, []string{"id", "name"}); err != nil {
		t.Fatalf("whole-row where must pass without primary key: %v", err)
	}
	if err := validateMysqlEditWhere(wholeRow, []string{"id"}, []string{"id", "name"}); err != nil {
		t.Fatalf("whole-row where must pass with primary key too: %v", err)
	}
	// 混合/缺失列:非主键列且不覆盖整行 → 拒绝。
	err := validateMysqlEditWhere([]model.MysqlCellValue{{Column: "name", Value: strPtrOf("x")}}, []string{"id"}, []string{"id", "name"})
	if err == nil || !strings.Contains(err.Error(), "主键") || !strings.Contains(err.Error(), "整行") {
		t.Fatalf("non-primary-key partial where must be rejected, got %v", err)
	}
	// 缺失列:集合差一列(整行不完整)→ 拒绝。
	if err := validateMysqlEditWhere([]model.MysqlCellValue{{Column: "id", Value: strPtrOf("1")}}, nil, []string{"id", "name"}); err == nil {
		t.Fatal("partial whole-row where on pk-less table must be rejected")
	}
	// 重复列:集合大小不足,不算整行 → 拒绝。
	if err := validateMysqlEditWhere([]model.MysqlCellValue{{Column: "id", Value: strPtrOf("1")}, {Column: "id", Value: strPtrOf("2")}}, nil, []string{"id", "name"}); err == nil {
		t.Fatal("duplicate-column where must not count as whole-row mode")
	}
	// 无主键且非整行:沿用表无主键文案。
	err = validateMysqlEditWhere([]model.MysqlCellValue{{Column: "name", Value: strPtrOf("x")}}, nil, []string{"id", "name"})
	if err == nil || !strings.Contains(err.Error(), "表无主键") {
		t.Fatalf("pk-less partial where must report missing primary key, got %v", err)
	}
}

// --- 集成:单元格更新按主键/整行两种模式定位(fake 驱动,不拨号) ---

// TestMysqlPreviewCellUpdatePrimaryKeyLocate 回归主键模式:表有主键、条件列
// 仅主键列时预览放行,COUNT 与展示语句按同一 WHERE 生成。
func TestMysqlPreviewCellUpdatePrimaryKeyLocate(t *testing.T) {
	conn := &fakeMysqlDrvConn{
		pkByTable: map[string][]string{"app.users": {"id"}},
		countRows: &fakeMysqlDrvRows{cols: []string{"COUNT(*)"}, vals: [][]driver.Value{{int64(1)}}},
	}
	c, created := newFakeMysqlClient(t, conn)
	set := model.MysqlCellValue{Column: "name", Value: strPtrOf("carol")}
	where := []model.MysqlCellValue{{Column: "id", Value: strPtrOf("1")}}
	preview, err := c.PreviewCellUpdate(context.Background(), "app", "users", set, where)
	if err != nil {
		t.Fatalf("PreviewCellUpdate: %v", err)
	}
	if preview.MatchedRows != 1 {
		t.Fatalf("matched rows = %d, want 1", preview.MatchedRows)
	}
	wantStmt := "UPDATE `app`.`users` SET `name` = 'carol' WHERE `id` = '1'"
	if preview.Statement != wantStmt {
		t.Fatalf("statement:\n got %s\nwant %s", preview.Statement, wantStmt)
	}
	var countQuery string
	for _, cn := range *created {
		for _, q := range cn.queries {
			if strings.Contains(q, "COUNT(*)") {
				countQuery = q
			}
		}
	}
	if want := "SELECT COUNT(*) FROM `app`.`users` WHERE `id` = ?"; countQuery != want {
		t.Fatalf("count query:\n got %s\nwant %s", countQuery, want)
	}
}

// TestMysqlCellUpdateWholeRowLocate 整行定位:无主键表条件列覆盖全部列(含
// NULL 列)时预览与执行都放行;NULL 列必须渲染为 IS NULL 才能命中。
func TestMysqlCellUpdateWholeRowLocate(t *testing.T) {
	conn := &fakeMysqlDrvConn{
		colsByTable: map[string][][2]string{"app.users": {{"id", "PRI"}, {"name", ""}, {"note", ""}}},
		countRows:   &fakeMysqlDrvRows{cols: []string{"COUNT(*)"}, vals: [][]driver.Value{{int64(1)}}},
	}
	c, created := newFakeMysqlClient(t, conn)
	set := model.MysqlCellValue{Column: "name", Value: strPtrOf("bob")}
	where := []model.MysqlCellValue{
		{Column: "id", Value: strPtrOf("2")},
		{Column: "name", Value: strPtrOf("alice")},
		{Column: "note"}, // NULL 原值 → IS NULL
	}
	ctx := context.Background()
	preview, err := c.PreviewCellUpdate(ctx, "app", "users", set, where)
	if err != nil {
		t.Fatalf("whole-row preview must pass: %v", err)
	}
	wantStmt := "UPDATE `app`.`users` SET `name` = 'bob' WHERE `id` = '2' AND `name` = 'alice' AND `note` IS NULL"
	if preview.Statement != wantStmt {
		t.Fatalf("statement:\n got %s\nwant %s", preview.Statement, wantStmt)
	}
	if preview.MatchedRows != 1 {
		t.Fatalf("matched rows = %d, want 1", preview.MatchedRows)
	}
	if err := c.UpdateCell(ctx, "app", "users", set, where); err != nil {
		t.Fatalf("whole-row update must pass: %v", err)
	}
	var countQuery, updateExec string
	for _, cn := range *created {
		for _, q := range cn.queries {
			if strings.Contains(q, "COUNT(*)") {
				countQuery = q
			}
		}
		updateExec = strings.Join(cn.execs, ";")
	}
	if want := "SELECT COUNT(*) FROM `app`.`users` WHERE `id` = ? AND `name` = ? AND `note` IS NULL"; countQuery != want {
		t.Fatalf("count query:\n got %s\nwant %s", countQuery, want)
	}
	if want := "UPDATE `app`.`users` SET `name` = ? WHERE `id` = ? AND `name` = ? AND `note` IS NULL"; updateExec != want {
		t.Fatalf("update exec:\n got %s\nwant %s", updateExec, want)
	}
}

// TestMysqlUpdateCellRejectsMixedWhere 混合定位(非主键列且不覆盖整行)必须
// 拒绝,主键表与无主键表都要拦住。
func TestMysqlUpdateCellRejectsMixedWhere(t *testing.T) {
	set := model.MysqlCellValue{Column: "note", Value: strPtrOf("x")}
	where := []model.MysqlCellValue{{Column: "name", Value: strPtrOf("alice")}}
	ctx := context.Background()
	for _, tc := range []struct {
		name string
		conn *fakeMysqlDrvConn
		want string
	}{
		{
			name: "主键表",
			conn: &fakeMysqlDrvConn{
				pkByTable:   map[string][]string{"app.users": {"id"}},
				colsByTable: map[string][][2]string{"app.users": {{"id", "PRI"}, {"name", ""}}},
			},
			want: "仅支持按主键或整行定位",
		},
		{
			name: "无主键表缺列",
			conn: &fakeMysqlDrvConn{
				colsByTable: map[string][][2]string{"app.users": {{"id", ""}, {"name", ""}}},
			},
			want: "表无主键",
		},
	} {
		t.Run(tc.name, func(t *testing.T) {
			c, _ := newFakeMysqlClient(t, tc.conn)
			err := c.UpdateCell(ctx, "app", "users", set, where)
			if err == nil || !strings.Contains(err.Error(), tc.want) {
				t.Fatalf("mixed where must be rejected with %q, got %v", tc.want, err)
			}
		})
	}
}

// --- 纯函数:系统库过滤 ---

func TestIsMysqlSystemDatabase(t *testing.T) {
	for _, name := range []string{"information_schema", "mysql", "performance_schema", "sys"} {
		if !isMysqlSystemDatabase(name) {
			t.Fatalf("%q must be recognized as a system database", name)
		}
		if !isMysqlSystemDatabase(strings.ToUpper(name)) {
			t.Fatalf("system database match must be case-insensitive: %q", name)
		}
	}
	for _, name := range []string{"app", "app_sys", "mysqlx", "syslog"} {
		if isMysqlSystemDatabase(name) {
			t.Fatalf("%q must not be treated as a system database", name)
		}
	}
}

func TestMysqlDatabasesQuery(t *testing.T) {
	query := mysqlDatabasesQuery()
	if !strings.Contains(query, "information_schema.schemata") || !strings.Contains(query, "ORDER BY schema_name") {
		t.Fatalf("unexpected databases query: %s", query)
	}
	if got := strings.Count(query, "?"); got != 4 {
		t.Fatalf("databases query must exclude exactly the 4 system schemas, got %d placeholders: %s", got, query)
	}
}

// --- 纯函数:语句是否走查询(返回结果集) ---

func TestMysqlStatementReturnsRows(t *testing.T) {
	for _, stmt := range []string{"SELECT 1", "show tables", "DESC t", "DESCRIBE t", "EXPLAIN SELECT 1", "WITH c AS (SELECT 1) SELECT * FROM c"} {
		if !mysqlStatementReturnsRows(stmt) {
			t.Fatalf("%q must be treated as a rows-returning statement", stmt)
		}
	}
	for _, stmt := range []string{"INSERT INTO t VALUES (1)", "UPDATE t SET a = 1", "DELETE FROM t", "CREATE TABLE t (id int)", "TRUNCATE TABLE t", "SET @x = 1"} {
		if mysqlStatementReturnsRows(stmt) {
			t.Fatalf("%q must not be treated as a rows-returning statement", stmt)
		}
	}
}

// --- 客户端类型元数据 ---

func TestMysqlClientTypeMetadata(t *testing.T) {
	c := &MysqlClient{connType: model.ConnectionTypeTiDB}
	if c.GetType() != "tidb" {
		t.Fatalf("GetType must return the real connection type, got %q", c.GetType())
	}
	if c.GetName() != "mysql" {
		t.Fatalf("unexpected name %q", c.GetName())
	}
	c2 := &MysqlClient{connType: model.ConnectionTypeMySQL}
	if c2.GetType() != "mysql" {
		t.Fatalf("GetType must return mysql, got %q", c2.GetType())
	}
}

func TestNewMysqlClientOfType_RejectsForeignType(t *testing.T) {
	if _, err := NewMysqlClientOfType(model.MysqlConfig{Host: "h"}, model.ConnectionTypeKafka); err == nil {
		t.Fatal("non-mysql/tidb connection type must be rejected")
	}
}

// --- Service 层类型分发 ---

// fakeMysqlDS implements MysqlDataSource for service-layer dispatch tests.
type fakeMysqlDS struct {
	fakeDataSource
	dbs          []string
	tables       []model.MysqlTableInfo
	page         model.MysqlPageRowsResult
	pageTarget   string
	truncated    string
	execDB       string
	execSQL      string
	execLimit    int
	execOffset   int
	execResult   []model.MysqlStatementResult
	previewOut   model.MysqlCellUpdatePreview
	previewErr   error
	updateErr    error
	previewArgs  mysqlCellUpdateArgs
	updateArgs   mysqlCellUpdateArgs
	hitDatabases bool
}

type mysqlCellUpdateArgs struct {
	database, table string
	set             model.MysqlCellValue
	where           []model.MysqlCellValue
}

func (f *fakeMysqlDS) Databases(context.Context) ([]string, error) {
	f.hitDatabases = true
	return f.dbs, nil
}
func (f *fakeMysqlDS) Tables(_ context.Context, database string) ([]model.MysqlTableInfo, error) {
	f.pageTarget = "tables:" + database
	return f.tables, nil
}
func (f *fakeMysqlDS) PageRows(_ context.Context, database, table, _, _ string, _ bool, _, _ int) (model.MysqlPageRowsResult, error) {
	f.pageTarget = database + "." + table
	return f.page, nil
}
func (f *fakeMysqlDS) TruncateTable(_ context.Context, database, table string) error {
	f.truncated = database + "." + table
	return nil
}
func (f *fakeMysqlDS) Execute(_ context.Context, database, sqlText string, limit, offset int) ([]model.MysqlStatementResult, error) {
	f.execDB = database
	f.execSQL = sqlText
	f.execLimit, f.execOffset = limit, offset
	return f.execResult, nil
}
func (f *fakeMysqlDS) PreviewCellUpdate(_ context.Context, database, table string, set model.MysqlCellValue, where []model.MysqlCellValue) (model.MysqlCellUpdatePreview, error) {
	f.previewArgs = mysqlCellUpdateArgs{database: database, table: table, set: set, where: where}
	return f.previewOut, f.previewErr
}
func (f *fakeMysqlDS) UpdateCell(_ context.Context, database, table string, set model.MysqlCellValue, where []model.MysqlCellValue) error {
	f.updateArgs = mysqlCellUpdateArgs{database: database, table: table, set: set, where: where}
	return f.updateErr
}

var _ MysqlDataSource = (*fakeMysqlDS)(nil)

// TestMysqlAccessorDelegatesToPooledFake verifies the mysql() pool accessor:
// a pooled MysqlDataSource (poured in via PutPooledForTest) receives the calls
// without any dialing, for both the mysql and tidb connection types.
func TestMysqlAccessorDelegatesToPooledFake(t *testing.T) {
	svc, _ := newTestService(t)
	ctx := context.Background()
	c, err := svc.CreateConnection(ctx, &model.Connection{
		Name:   "tidb-local",
		Type:   model.ConnectionTypeTiDB,
		Config: model.MustConfigJSON(model.MysqlConfig{Host: "127.0.0.1", Port: 4000}),
	})
	if err != nil {
		t.Fatalf("create tidb connection: %v", err)
	}
	fake := &fakeMysqlDS{dbs: []string{"app"}}
	if err := svc.PutPooledForTest(c.ID, fake); err != nil {
		t.Fatalf("pool fake: %v", err)
	}

	dbs, err := svc.MysqlDatabases(ctx, c.ID)
	if err != nil || len(dbs) != 1 || dbs[0] != "app" {
		t.Fatalf("MysqlDatabases: %v %+v", err, dbs)
	}
	if !fake.hitDatabases {
		t.Fatal("delegation must reach the pooled fake")
	}
	if _, err := svc.MysqlExecute(ctx, c.ID, "app", "SELECT 1", 0, 0); err != nil || fake.execSQL != "SELECT 1" || fake.execDB != "app" {
		t.Fatalf("MysqlExecute: %v sql=%q db=%q", err, fake.execSQL, fake.execDB)
	}
}

// TestMysqlAccessorRejectsNonMysqlClient verifies the type guard: a pooled
// data source that does not implement MysqlDataSource must not be cast blindly.
func TestMysqlAccessorRejectsNonMysqlClient(t *testing.T) {
	svc, _ := newTestService(t)
	ctx := context.Background()
	c, _ := svc.CreateConnection(ctx, sampleConn())
	if err := svc.PutPooledForTest(c.ID, &fakeDataSource{}); err != nil {
		t.Fatalf("pool fake: %v", err)
	}
	if _, err := svc.MysqlDatabases(ctx, c.ID); err == nil || !strings.Contains(err.Error(), "MySQL") {
		t.Fatalf("non-mysql pooled client must be rejected, got %v", err)
	}
}

// TestConnectConnectionDispatchesMysqlTypes verifies the ConnectConnection type
// switch: mysql/tidb connections reach the MySQL builder (invalid configs fail
// on validation, before any dialing — a kafka misroute would error differently).
func TestConnectConnectionDispatchesMysqlTypes(t *testing.T) {
	svc, _ := newTestService(t)
	ctx := context.Background()
	for _, typ := range []model.ConnectionType{model.ConnectionTypeMySQL, model.ConnectionTypeTiDB} {
		// 直接写 store 绕过 CreateConnection 的前置校验:让 ConnectConnection
		// 自己走到 mysql builder 的校验(空 host 在拨号前失败,kafka 误分发会
		// 报不同的错)。
		c := &model.Connection{
			ID:     "dispatch-" + string(typ),
			Name:   "local",
			Type:   typ,
			Config: model.MustConfigJSON(model.MysqlConfig{}),
		}
		if err := svc.store.CreateConnection(c); err != nil {
			t.Fatalf("store %s connection: %v", typ, err)
		}
		err := svc.ConnectConnection(ctx, c.ID)
		if err == nil {
			t.Fatalf("%s: invalid config must fail", typ)
		}
		if !strings.Contains(err.Error(), "mysql host") {
			t.Fatalf("%s must dispatch to the mysql builder, got %v", typ, err)
		}
	}
}

// TestMysqlCellUpdateServiceDelegation verifies the service layer passes the
// cell-update arguments through to the data source.
func TestMysqlCellUpdateServiceDelegation(t *testing.T) {
	svc, _ := newTestService(t)
	ctx := context.Background()
	c, _ := svc.CreateConnection(ctx, &model.Connection{
		Name:   "mysql-local",
		Type:   model.ConnectionTypeMySQL,
		Config: model.MustConfigJSON(model.MysqlConfig{Host: "127.0.0.1"}),
	})
	fake := &fakeMysqlDS{}
	if err := svc.PutPooledForTest(c.ID, fake); err != nil {
		t.Fatalf("pool fake: %v", err)
	}
	set := model.MysqlCellValue{Column: "note", Value: strPtrOf("x")}
	where := []model.MysqlCellValue{{Column: "id", Value: strPtrOf("1")}}

	if err := svc.MysqlUpdateCell(ctx, c.ID, "app", "users", set, where); err != nil {
		t.Fatalf("MysqlUpdateCell: %v", err)
	}
	if fake.updateArgs.database != "app" || fake.updateArgs.table != "users" || fake.updateArgs.set.Column != "note" {
		t.Fatalf("update args must pass through: %+v", fake.updateArgs)
	}

	fake.previewErr = errors.New("boom")
	if _, err := svc.MysqlPreviewCellUpdate(ctx, c.ID, "app", "users", set, where); err == nil {
		t.Fatal("preview failure must surface")
	}
}

// --- Execute:USE 构造与「按库执行」路径 ---

func TestBuildMysqlUseDatabase(t *testing.T) {
	if got := buildMysqlUseDatabase("app"); got != "USE `app`" {
		t.Fatalf("buildMysqlUseDatabase(app) = %q, want USE `app`", got)
	}
	// 标识符内部反引号必须双写转义。
	if got := buildMysqlUseDatabase("a`b"); got != "USE `a``b`" {
		t.Fatalf("embedded backtick must be doubled, got %q", got)
	}
}

// fakeMysqlDrvConn 是 driver.Conn 的最小实现:记录在其上 Exec/Query 过的
// 语句,供「USE 之后全部语句固定在同一连接」的断言使用;information_schema
// 主键查询由 pkByTable/pkErr 桩应答(不记入 queries)。
type fakeMysqlDrvConn struct {
	execs   []string
	queries []string
	useErr  error // 非空时对 USE 语句返回该错误(模拟库不存在)
	// pkByTable 按 "schema.table" 给出主键列(模拟 information_schema.columns
	// 按 ordinal_position 排好序的 PRI 行);缺键/空值即无主键。pkErr 非空时
	// 主键查询一律报错。pkArgs 记录每次主键查询的 (table_schema, table_name)。
	pkByTable map[string][]string
	pkErr     error
	pkArgs    [][]driver.Value
	// colsByTable 按 "schema.table" 给出全部列的 (列名, column_key) 有序表,
	// 模拟 information_schema.columns 的全列行;命中时优先于 pkByTable 渲染,
	// 供整行定位校验(条件列集合须等于表全部列)的集成测试使用。
	colsByTable map[string][][2]string
	// queryRows 非空时,业务查询(非 information_schema)返回该结果集,
	// 供 collectMysqlRows 的 wire 形状测试使用。
	queryRows *fakeMysqlDrvRows
	// countRows 非空时,SELECT COUNT(*) 查询返回该结果集(分页计数与页数据
	// 需要不同的应答,故与 queryRows 分开)。
	countRows *fakeMysqlDrvRows
	// statByTable 按 "schema.table" 给出 information_schema.statistics 形状的
	// 预置行(列: index_name, column_name, non_unique, seq_in_index),模拟
	// 「COLUMN_KEY 缺失但索引元数据完整」的变体服务器(分片代理/OceanBase 等)。
	statByTable map[string][][]driver.Value
	statQueries int
	// showIndexRows 非空时,SHOW INDEX 查询返回该结果集(statistics 也拿不到
	// 时的第三层回退桩)。
	showIndexRows    *fakeMysqlDrvRows
	showIndexQueries int
	// engineByTable 按 "schema.table" 给出 information_schema.tables 的 engine,
	// 模拟 tableMeta 的引擎查询(独立桩,不记入业务 queries);缺键即表不存在
	// (空行集 → tableMeta 报 not found)。
	engineByTable map[string]string
	engineQueries int
	// fullColsByTable 按 "schema.table" 给出 information_schema.columns 全量形状
	// (column_name, column_type, data_type, is_nullable, column_default, extra,
	// column_comment, column_key)的预置行,供插入校验的完整列定义查询桩应答;
	// 与主键查询(4 列形状)同表不同列集,按语句含 is_nullable 分流,调用计数
	// 单独记在 fullColQueries,不与 pkArgs 混用。
	fullColsByTable map[string][][]driver.Value
	fullColQueries  int
	// execErrAt 是按次序的 Exec 失败注入:第 execErrAt 次(0 起)Exec 返回
	// execErr(模拟批量写入中某行失败);execErr 为 nil 时永不失败。execCount
	// 记录已执行的 Exec 次数(含 USE 之外的全部语句)。
	execErrAt int
	execErr   error
	execCount int
	// execArgs 与 execs 一一对应,记录每次 Exec 收到的参数副本,供参数化
	// 语句的传参断言。
	execArgs [][]driver.Value
	// txs 记录 BeginTx 开启的事务及其 Commit/Rollback 结果,供事务路径断言。
	txs []*fakeMysqlDrvTx
	// countQueries/dataQueries 记录业务查询(非 information_schema、非 SHOW
	// INDEX)中 COUNT(*) 与普通查询的条数,供浏览缓存的命中断言。
	countQueries int
	dataQueries  int
}

// fakeMysqlDrvTx 记录 Commit/Rollback 调用:批量写入的全有或全无语义靠它断言。
type fakeMysqlDrvTx struct {
	committed  bool
	rolledBack bool
}

func (t *fakeMysqlDrvTx) Commit() error   { t.committed = true; return nil }
func (t *fakeMysqlDrvTx) Rollback() error { t.rolledBack = true; return nil }

// BeginTx 实现 driver.ConnBeginTx:database/sql 检测到该接口即优先于 Begin()
// 使用,原 Begin 的「不支持事务」路径保持不动,现有测试不受影响。
func (c *fakeMysqlDrvConn) BeginTx(context.Context, driver.TxOptions) (driver.Tx, error) {
	tx := &fakeMysqlDrvTx{}
	c.txs = append(c.txs, tx)
	return tx, nil
}

// pkResultRows 把桩数据渲染成 information_schema.columns 形状的结果集
// (column_name, column_type, column_comment, column_key),PRI 行按给定
// 顺序(即 ordinal 序)逐行给出;colsByTable 命中时渲染其全列行。
func (c *fakeMysqlDrvConn) pkResultRows(args []driver.Value) *fakeMysqlDrvRows {
	cols := []string{"column_name", "column_type", "column_comment", "column_key"}
	var vals [][]driver.Value
	if len(args) >= 2 {
		key := args[0].(string) + "." + args[1].(string)
		if all, ok := c.colsByTable[key]; ok {
			for _, col := range all {
				vals = append(vals, []driver.Value{col[0], "bigint", "", col[1]})
			}
			return &fakeMysqlDrvRows{cols: cols, vals: vals}
		}
		for _, name := range c.pkByTable[key] {
			vals = append(vals, []driver.Value{name, "bigint", "", "PRI"})
		}
	}
	return &fakeMysqlDrvRows{cols: cols, vals: vals}
}

func (c *fakeMysqlDrvConn) Prepare(query string) (driver.Stmt, error) {
	return &fakeMysqlDrvStmt{conn: c, query: query}, nil
}
func (c *fakeMysqlDrvConn) Close() error { return nil }
func (c *fakeMysqlDrvConn) Begin() (driver.Tx, error) {
	return nil, errors.New("transactions unsupported")
}

type fakeMysqlDrvStmt struct {
	conn  *fakeMysqlDrvConn
	query string
}

func (s *fakeMysqlDrvStmt) Close() error  { return nil }
func (s *fakeMysqlDrvStmt) NumInput() int { return -1 }
func (s *fakeMysqlDrvStmt) Exec(args []driver.Value) (driver.Result, error) {
	if strings.HasPrefix(strings.ToUpper(s.query), "USE ") && s.conn.useErr != nil {
		return nil, s.conn.useErr
	}
	s.conn.execCount++
	at := s.conn.execErrAt
	if s.conn.execErr != nil && (at < 0 || at == s.conn.execCount-1) {
		// 按次序失败注入:失败语句同样入账(尝试过即记录),便于断言第几行。
		s.conn.execs = append(s.conn.execs, s.query)
		s.conn.execArgs = append(s.conn.execArgs, append([]driver.Value{}, args...))
		return nil, s.conn.execErr
	}
	s.conn.execs = append(s.conn.execs, s.query)
	s.conn.execArgs = append(s.conn.execArgs, append([]driver.Value{}, args...))
	return driver.RowsAffected(0), nil
}
func (s *fakeMysqlDrvStmt) Query(args []driver.Value) (driver.Rows, error) {
	if strings.HasPrefix(strings.ToUpper(s.query), "USE ") && s.conn.useErr != nil {
		return nil, s.conn.useErr
	}
	// information_schema 主键查询由桩应答,不记入业务 queries。
	if strings.Contains(s.query, "information_schema.columns") {
		// 全量列定义查询(插入校验)与主键元数据查询同表不同列集:按语句含
		// is_nullable 分流,各自的调用计数分开记,互不污染。
		if strings.Contains(s.query, "is_nullable") {
			s.conn.fullColQueries++
			var vals [][]driver.Value
			if len(args) >= 2 {
				key := args[0].(string) + "." + args[1].(string)
				vals = s.conn.fullColsByTable[key]
			}
			return &fakeMysqlDrvRows{
				cols: []string{"column_name", "column_type", "data_type", "is_nullable",
					"column_default", "extra", "column_comment", "column_key"},
				vals: vals,
			}, nil
		}
		s.conn.pkArgs = append(s.conn.pkArgs, args)
		if s.conn.pkErr != nil {
			return nil, s.conn.pkErr
		}
		return s.conn.pkResultRows(args), nil
	}
	// information_schema.statistics 与 SHOW INDEX 是主键回退探测的桩应答,
	// 同样不记入业务 queries。
	if strings.Contains(s.query, "information_schema.statistics") {
		s.conn.statQueries++
		var vals [][]driver.Value
		if len(args) >= 2 {
			key := args[0].(string) + "." + args[1].(string)
			vals = s.conn.statByTable[key]
		}
		return &fakeMysqlDrvRows{
			cols: []string{"index_name", "column_name", "non_unique", "seq_in_index"},
			vals: vals,
		}, nil
	}
	// information_schema.tables 的 engine 查询(tableMeta)由桩应答,不记入
	// 业务 queries。
	if strings.Contains(s.query, "SELECT engine FROM information_schema.tables") {
		s.conn.engineQueries++
		var vals [][]driver.Value
		if len(args) >= 2 {
			key := args[0].(string) + "." + args[1].(string)
			if engine, ok := s.conn.engineByTable[key]; ok {
				vals = append(vals, []driver.Value{engine})
			}
		}
		return &fakeMysqlDrvRows{cols: []string{"engine"}, vals: vals}, nil
	}
	if strings.HasPrefix(strings.ToUpper(strings.TrimSpace(s.query)), "SHOW INDEX") {
		s.conn.showIndexQueries++
		if s.conn.showIndexRows != nil {
			return s.conn.showIndexRows.clone(), nil
		}
		return &fakeMysqlDrvRows{cols: []string{"Key_name", "Column_name"}}, nil
	}
	s.conn.queries = append(s.conn.queries, s.query)
	if strings.Contains(strings.ToUpper(s.query), "COUNT(*)") {
		s.conn.countQueries++
	} else {
		s.conn.dataQueries++
	}
	if s.conn.countRows != nil && strings.Contains(strings.ToUpper(s.query), "COUNT(*)") {
		return s.conn.countRows.clone(), nil
	}
	if s.conn.queryRows != nil {
		return s.conn.queryRows.clone(), nil
	}
	return &fakeMysqlDrvRows{cols: []string{"1"}}, nil
}

type fakeMysqlDrvRows struct {
	cols  []string
	types []string         // 按列给出 DatabaseTypeName(缺省空串,模拟未报告类型)
	vals  [][]driver.Value // 预置数据行(空 = 立即 EOF)
	pos   int
}

func (r *fakeMysqlDrvRows) Columns() []string { return r.cols }

// clone 返回一个未消费的同内容副本:桩结果集是共享实例,同一客户端上的多次
// 查询(如翻页缓存失效断言里的两次 COUNT/页查询)各自需要独立游标。
func (r *fakeMysqlDrvRows) clone() *fakeMysqlDrvRows {
	if r == nil {
		return nil
	}
	return &fakeMysqlDrvRows{cols: r.cols, types: r.types, vals: r.vals}
}

// ColumnTypeDatabaseTypeName 让 database/sql 的 ColumnTypes 报告列类型名,
// 供按列类型格式化时间单元格的路径使用。
func (r *fakeMysqlDrvRows) ColumnTypeDatabaseTypeName(index int) string {
	if index < 0 || index >= len(r.types) {
		return ""
	}
	return r.types[index]
}
func (r *fakeMysqlDrvRows) Close() error { return nil }
func (r *fakeMysqlDrvRows) Next(dest []driver.Value) error {
	if r.pos >= len(r.vals) {
		return io.EOF
	}
	copy(dest, r.vals[r.pos])
	r.pos++
	return nil
}

// fakeMysqlConnector 按 database/sql Connector 契约供给 fake 连接;pending
// 非空时先复用它(可预置故障),否则新建并记录。
type fakeMysqlConnector struct {
	pending *fakeMysqlDrvConn
	created []*fakeMysqlDrvConn
}

func (c *fakeMysqlConnector) Connect(context.Context) (driver.Conn, error) {
	if c.pending != nil {
		conn := c.pending
		c.created = append(c.created, conn)
		c.pending = nil
		return conn, nil
	}
	conn := &fakeMysqlDrvConn{}
	c.created = append(c.created, conn)
	return conn, nil
}
func (c *fakeMysqlConnector) Driver() driver.Driver { return fakeMysqlDrv{} }

type fakeMysqlDrv struct{}

func (fakeMysqlDrv) Open(string) (driver.Conn, error) { return nil, errors.New("use sql.OpenDB") }

// newFakeMysqlClient 基于 in-memory fake 驱动构造 MysqlClient(绕过拨号),
// 返回记录所有物理连接的切片指针。
func newFakeMysqlClient(t *testing.T, pending *fakeMysqlDrvConn) (*MysqlClient, *[]*fakeMysqlDrvConn) {
	t.Helper()
	ctor := &fakeMysqlConnector{pending: pending}
	db := sql.OpenDB(ctor)
	t.Cleanup(func() { _ = db.Close() })
	return &MysqlClient{db: db, connType: model.ConnectionTypeMySQL}, &ctor.created
}

func TestMysqlExecuteWithDatabasePinsUSEAndStatements(t *testing.T) {
	c, created := newFakeMysqlClient(t, nil)
	results, err := c.Execute(context.Background(), "订单", "SELECT 1;\nSET @x = 1;", 0, 0)
	if err != nil {
		t.Fatalf("Execute: %v", err)
	}
	if len(results) != 2 || results[0].SQL != "SELECT 1" || results[1].SQL != "SET @x = 1" {
		t.Fatalf("unexpected results: %+v", results)
	}
	if len(*created) != 1 {
		t.Fatalf("all statements must run on one dedicated connection, got %d: %+v", len(*created), *created)
	}
	conn := (*created)[0]
	if len(conn.execs) != 2 || conn.execs[0] != "USE `订单`" || conn.execs[1] != "SET @x = 1" {
		t.Fatalf("USE must precede exec statements on the pinned conn: %+v", conn.execs)
	}
	if len(conn.queries) != 1 || conn.queries[0] != "SELECT 1" {
		t.Fatalf("rows statement must run on the pinned conn: %+v", conn.queries)
	}
}

// mysqlStatementTargetSchema:语句 DML/DDL 目标带显式库名时提取该库名。
func TestMysqlStatementTargetSchema(t *testing.T) {
	cases := []struct {
		name string
		in   string
		want string
	}{
		{"用户场景 INSERT 目标带库名", `insert into act_msdp.upc_menu (name)
select (select menu_id from upc_menu) , 1
from dual
where not exists(select 1 from upc_menu);`, "act_msdp"},
		{"INSERT 目标无库名", "insert into upc_menu values (1)", ""},
		{"INSERT IGNORE 反引号限定", "INSERT IGNORE INTO `db`.`t` VALUES (1)", "db"},
		{"反引号含空格与双写反引号", "insert into `my db``x`.t values (1)", "my db`x"},
		{"REPLACE INTO 限定", "REPLACE INTO db.t VALUES (1)", "db"},
		{"UPDATE 限定", "UPDATE db.t SET a = 1", "db"},
		{"UPDATE 无限定", "UPDATE t SET a = 1", ""},
		{"DELETE FROM 限定", "DELETE FROM db.t WHERE 1", "db"},
		{"TRUNCATE TABLE 限定", "TRUNCATE TABLE db.t", "db"},
		{"TRUNCATE 省略 TABLE", "truncate db.t", "db"},
		{"DROP TABLE IF EXISTS 限定", "DROP TABLE IF EXISTS db.t", "db"},
		{"CREATE TABLE IF NOT EXISTS 限定", "CREATE TABLE IF NOT EXISTS db.t (id int)", "db"},
		{"ALTER TABLE 限定", "ALTER TABLE db.t ADD c int", "db"},
		{"SELECT 不是目标语句", "SELECT a.b FROM t", ""},
		{"字符串字面量中的点号不提取", "INSERT INTO t VALUES ('db.x')", ""},
		{"前导块注释被跳过", "/* c.d */ INSERT INTO t VALUES (1)", ""},
		{"前导行注释被跳过", "-- c.d\nINSERT INTO db.t VALUES (1)", "#"},
		{"目标位置优先于后续别名限定", "INSERT INTO db.t (a, b) SELECT x.y FROM z", "db"},
		{"SET 语句不提取", "SET @x = (SELECT 1)", ""},
	}
	for _, tc := range cases {
		tc := tc
		t.Run(tc.name, func(t *testing.T) {
			want := tc.want
			if want == "#" {
				want = "db" // 行注释用例的预期值
			}
			if got := mysqlStatementTargetSchema(tc.in); got != want {
				t.Fatalf("mysqlStatementTargetSchema(%q) = %q, want %q", tc.in, got, want)
			}
		})
	}
}

// 回归:语句目标带显式库名时,整条语句应切到该库执行(未限定表名跟随目标库),
// 不再受控制台选中库影响——否则跨库初始化脚本报 Error 1146 表不存在。
func TestMysqlExecutePinsStatementTargetSchemaOverSelected(t *testing.T) {
	c, created := newFakeMysqlClient(t, nil)
	userSQL := `insert into act_msdp.upc_menu (parent_id, name)
select (select menu_id from upc_menu where name = '基础配置'), '告警处理人配置'
from dual
where not exists(select 1 from upc_menu where name = '告警处理人配置');`
	results, err := c.Execute(context.Background(), "act_monitor_system_ct", userSQL, 0, 0)
	if err != nil {
		t.Fatalf("Execute: %v", err)
	}
	if len(results) != 1 || results[0].Error != "" {
		t.Fatalf("unexpected results: %+v", results)
	}
	if len(*created) != 1 {
		t.Fatalf("must run on one dedicated connection: %+v", *created)
	}
	conn := (*created)[0]
	if len(conn.execs) != 3 || conn.execs[0] != "USE `act_monitor_system_ct`" || conn.execs[1] != "USE `act_msdp`" {
		t.Fatalf("statement target schema must override the selected one: %+v", conn.execs)
	}
	if !strings.HasPrefix(conn.execs[2], "insert into act_msdp.upc_menu") {
		t.Fatalf("insert must run after the schema switch: %+v", conn.execs)
	}
}

// 多语句脚本:各语句按各自目标库切换,未限定语句保持当前库。
func TestMysqlExecuteSwitchesSchemaPerStatement(t *testing.T) {
	c, created := newFakeMysqlClient(t, nil)
	results, err := c.Execute(context.Background(), "app",
		"INSERT INTO db1.t SELECT 1;\nUPDATE db2.u SET x = 1;\nSELECT 1;", 0, 0)
	if err != nil {
		t.Fatalf("Execute: %v", err)
	}
	if len(results) != 3 {
		t.Fatalf("unexpected results: %+v", results)
	}
	conn := (*created)[0]
	want := []string{"USE `app`", "USE `db1`", "INSERT INTO db1.t SELECT 1", "USE `db2`", "UPDATE db2.u SET x = 1"}
	if len(conn.execs) != len(want) {
		t.Fatalf("execs = %+v, want %v", conn.execs, want)
	}
	for i := range want {
		if conn.execs[i] != want[i] {
			t.Fatalf("execs[%d] = %q, want %q (all: %+v)", i, conn.execs[i], want[i], conn.execs)
		}
	}
	if len(conn.queries) != 1 || conn.queries[0] != "SELECT 1" {
		t.Fatalf("SELECT must run after the last switch without another USE: %+v", conn.queries)
	}
}

// 目标库名与选中库相同时不得多发 USE。
func TestMysqlExecuteSameSchemaNoExtraUSE(t *testing.T) {
	c, created := newFakeMysqlClient(t, nil)
	if _, err := c.Execute(context.Background(), "app", "INSERT INTO app.t SELECT 1;", 0, 0); err != nil {
		t.Fatalf("Execute: %v", err)
	}
	conn := (*created)[0]
	if len(conn.execs) != 2 || conn.execs[0] != "USE `app`" || conn.execs[1] != "INSERT INTO app.t SELECT 1" {
		t.Fatalf("same-schema target must not issue an extra USE: %+v", conn.execs)
	}
}

func TestMysqlExecuteWithoutDatabaseSkipsUSE(t *testing.T) {
	c, created := newFakeMysqlClient(t, nil)
	if _, err := c.Execute(context.Background(), "", "SELECT 1", 0, 0); err != nil {
		t.Fatalf("Execute: %v", err)
	}
	for _, conn := range *created {
		for _, q := range append(append([]string{}, conn.execs...), conn.queries...) {
			if strings.HasPrefix(strings.ToUpper(q), "USE ") {
				t.Fatalf("empty database must not issue USE, got %q", q)
			}
		}
	}
	if len(*created) == 0 || len((*created)[0].queries) != 1 {
		t.Fatalf("statement must still run via the pool: %+v", *created)
	}
}

func TestMysqlExecuteUSEFailureStopsBeforeStatements(t *testing.T) {
	pinned := &fakeMysqlDrvConn{useErr: errors.New("Error 1049: Unknown database 'nope'")}
	c, created := newFakeMysqlClient(t, pinned)
	results, err := c.Execute(context.Background(), "nope", "SELECT 1;\nSET @x = 1;", 0, 0)
	if err == nil || !strings.Contains(err.Error(), "nope") {
		t.Fatalf("USE failure must surface the driver error, got %v", err)
	}
	if len(results) != 0 {
		t.Fatalf("no statement result may be produced when USE fails: %+v", results)
	}
	conn := (*created)[0]
	if len(conn.queries) != 0 || len(conn.execs) != 0 {
		t.Fatalf("statements must not run after a failed USE: execs=%+v queries=%+v", conn.execs, conn.queries)
	}
}

func TestMysqlExecuteEmptyScript(t *testing.T) {
	c, _ := newFakeMysqlClient(t, nil)
	if _, err := c.Execute(context.Background(), "app", "  \n ", 0, 0); err == nil || !strings.Contains(err.Error(), "没有可执行的 SQL 语句") {
		t.Fatalf("empty script must be rejected, got %v", err)
	}
}

// --- Execute:服务端分页(包装查询 + COUNT 计数 / SHOW 类截断回退) ---

// TestMysqlExecutePagedWrapsSelect 锁定包装分页契约:SELECT 语句被改写为
// `SELECT * FROM (<原文>) _dbp LIMIT n OFFSET m` 取页,同一连接再跑
// `SELECT COUNT(*) FROM (<原文>) _dbp` 计数,res.SQL 保持用户原文。
func TestMysqlExecutePagedWrapsSelect(t *testing.T) {
	conn := &fakeMysqlDrvConn{
		queryRows: &fakeMysqlDrvRows{
			cols: []string{"id"},
			vals: [][]driver.Value{{int64(1)}, {int64(2)}},
		},
		countRows: &fakeMysqlDrvRows{
			cols: []string{"COUNT(*)"},
			vals: [][]driver.Value{{int64(1234)}},
		},
	}
	c, created := newFakeMysqlClient(t, conn)
	results, err := c.Execute(context.Background(), "app", "SELECT * FROM users", 500, 100)
	if err != nil {
		t.Fatalf("Execute: %v", err)
	}
	res := results[0]
	if res.Error != "" {
		t.Fatalf("statement must succeed, got %q", res.Error)
	}
	if res.SQL != "SELECT * FROM users" {
		t.Fatalf("res.SQL must keep the original text, got %q", res.SQL)
	}
	wantPage := "SELECT * FROM (SELECT * FROM users) _dbp LIMIT 500 OFFSET 100"
	wantCount := "SELECT COUNT(*) FROM (SELECT * FROM users) _dbp"
	if len(conn.queries) != 2 || conn.queries[0] != wantPage || conn.queries[1] != wantCount {
		t.Fatalf("paged queries mismatch:\n got %+v\nwant [%q %q]", conn.queries, wantPage, wantCount)
	}
	if res.TotalRows == nil || *res.TotalRows != 1234 {
		t.Fatalf("total_rows must be the exact count 1234, got %+v", res.TotalRows)
	}
	if len(res.Rows) != 2 {
		t.Fatalf("unexpected rows: %+v", res.Rows)
	}
	if len(*created) != 1 {
		t.Fatalf("page and count must run on one connection, got %d", len(*created))
	}
}

// WITH 开头的语句同样可包装;尾分号去干净再进子查询。
func TestMysqlExecutePagedWrapsWithStatement(t *testing.T) {
	conn := &fakeMysqlDrvConn{
		countRows: &fakeMysqlDrvRows{cols: []string{"COUNT(*)"}, vals: [][]driver.Value{{int64(3)}}},
	}
	c, _ := newFakeMysqlClient(t, conn)
	results, err := c.Execute(context.Background(), "app", "WITH c AS (SELECT 1) SELECT * FROM c;", 10, 5)
	if err != nil || results[0].Error != "" {
		t.Fatalf("Execute: %v %+v", err, results)
	}
	wantPage := "SELECT * FROM (WITH c AS (SELECT 1) SELECT * FROM c) _dbp LIMIT 10 OFFSET 5"
	if len(conn.queries) != 2 || conn.queries[0] != wantPage {
		t.Fatalf("WITH must be wrapped with LIMIT/OFFSET, got %+v", conn.queries)
	}
	if results[0].TotalRows == nil || *results[0].TotalRows != 3 {
		t.Fatalf("total_rows must come from the count query, got %+v", results[0].TotalRows)
	}
}

// SHOW/DESC/EXPLAIN 等不能包装的语句只消费 offset+limit 行:取满 limit 行
// total_rows=-1(结果可能未耗尽),本页跳过前 offset 行。
func TestMysqlExecutePagedShowTruncatesFullPage(t *testing.T) {
	conn := &fakeMysqlDrvConn{queryRows: &fakeMysqlDrvRows{
		cols: []string{"Tables_in_app"},
		vals: [][]driver.Value{{"a"}, {"b"}, {"c"}, {"d"}, {"e"}},
	}}
	c, _ := newFakeMysqlClient(t, conn)
	results, err := c.Execute(context.Background(), "", "SHOW TABLES", 2, 1)
	if err != nil || results[0].Error != "" {
		t.Fatalf("Execute: %v %+v", err, results)
	}
	res := results[0]
	// 原语句执行(无包装、无 COUNT),页数据从 offset 起共 limit 行。
	if len(conn.queries) != 1 || conn.queries[0] != "SHOW TABLES" {
		t.Fatalf("SHOW must run verbatim, got %+v", conn.queries)
	}
	if len(res.Rows) != 2 || res.Rows[0][0] == nil || *res.Rows[0][0] != "b" || *res.Rows[1][0] != "c" {
		t.Fatalf("page must start at offset 1 with 2 rows, got %+v", res.Rows)
	}
	if res.TotalRows == nil || *res.TotalRows != -1 {
		t.Fatalf("a full page must report total_rows -1, got %+v", res.TotalRows)
	}
}

// 结果集在 offset+limit 内耗尽时,total_rows = offset+本页行数(精确)。
func TestMysqlExecutePagedShowExhaustedTotal(t *testing.T) {
	conn := &fakeMysqlDrvConn{queryRows: &fakeMysqlDrvRows{
		cols: []string{"Tables_in_app"},
		vals: [][]driver.Value{{"a"}, {"b"}, {"c"}, {"d"}},
	}}
	c, _ := newFakeMysqlClient(t, conn)
	results, err := c.Execute(context.Background(), "", "SHOW TABLES", 2, 3)
	if err != nil || results[0].Error != "" {
		t.Fatalf("Execute: %v %+v", err, results)
	}
	res := results[0]
	if len(res.Rows) != 1 || res.Rows[0][0] == nil || *res.Rows[0][0] != "d" {
		t.Fatalf("page must hold the remaining 1 row, got %+v", res.Rows)
	}
	if res.TotalRows == nil || *res.TotalRows != 4 {
		t.Fatalf("exhausted result must report offset+pageLen=4, got %+v", res.TotalRows)
	}
}

// limit=0(或未传)保持旧行为:原语句执行、不下发 total_rows。
func TestMysqlExecuteWithoutLimitKeepsLegacyBehavior(t *testing.T) {
	conn := &fakeMysqlDrvConn{queryRows: &fakeMysqlDrvRows{
		cols: []string{"id"},
		vals: [][]driver.Value{{int64(1)}, {int64(2)}, {int64(3)}},
	}}
	c, _ := newFakeMysqlClient(t, conn)
	results, err := c.Execute(context.Background(), "app", "SELECT * FROM users", 0, 0)
	if err != nil || results[0].Error != "" {
		t.Fatalf("Execute: %v %+v", err, results)
	}
	if len(conn.queries) != 1 || conn.queries[0] != "SELECT * FROM users" {
		t.Fatalf("statement must run verbatim without paging, got %+v", conn.queries)
	}
	if len(results[0].Rows) != 3 {
		t.Fatalf("all rows must be returned, got %+v", results[0].Rows)
	}
	if results[0].TotalRows != nil {
		t.Fatalf("total_rows must stay unset without paging, got %+v", results[0].TotalRows)
	}
}

// --- P1-2:分页包装丢失 ORDER BY ---

// 带顶层尾 ORDER BY 的 SELECT:外提到包装外层(派生表不保证保留子查询内的
// ORDER BY,跨页顺序可能不稳),外提片段按原文拼接。
func TestWrapMysqlPagedQueryHoistsTrailingOrderBy(t *testing.T) {
	got := wrapMysqlPagedQuery("SELECT * FROM users ORDER BY created_at DESC, id", 10, 5)
	want := "SELECT * FROM (SELECT * FROM users) _dbp ORDER BY created_at DESC, id LIMIT 10 OFFSET 5"
	if got != want {
		t.Fatalf("hoisted wrap = %q, want %q", got, want)
	}
}

// 尾巴带 LIMIT 的 ORDER BY 不外提(外提会改变语义),保持整句包装。
func TestWrapMysqlPagedQueryKeepsOrderByWithLimitTail(t *testing.T) {
	got := wrapMysqlPagedQuery("SELECT * FROM users ORDER BY created_at LIMIT 20", 10, 0)
	want := "SELECT * FROM (SELECT * FROM users ORDER BY created_at LIMIT 20) _dbp LIMIT 10 OFFSET 0"
	if got != want {
		t.Fatalf("wrap with limit tail = %q, want %q", got, want)
	}
}

// 子查询内(括号深度>0)的 ORDER BY 不外提。
func TestWrapMysqlPagedQueryKeepsSubqueryOrderBy(t *testing.T) {
	got := wrapMysqlPagedQuery("SELECT * FROM (SELECT * FROM t ORDER BY id) s", 10, 0)
	want := "SELECT * FROM (SELECT * FROM (SELECT * FROM t ORDER BY id) s) _dbp LIMIT 10 OFFSET 0"
	if got != want {
		t.Fatalf("wrap with subquery order by = %q, want %q", got, want)
	}
}

// Execute 集成:页查询外提 ORDER BY,COUNT 仍包装原文(计数不需要排序)。
func TestMysqlExecutePagedHoistsTrailingOrderBy(t *testing.T) {
	conn := &fakeMysqlDrvConn{
		queryRows: &fakeMysqlDrvRows{cols: []string{"id"}, vals: [][]driver.Value{{int64(1)}}},
		countRows: &fakeMysqlDrvRows{cols: []string{"COUNT(*)"}, vals: [][]driver.Value{{int64(7)}}},
	}
	c, _ := newFakeMysqlClient(t, conn)
	results, err := c.Execute(context.Background(), "app", "SELECT * FROM users ORDER BY created_at DESC", 10, 5)
	if err != nil || results[0].Error != "" {
		t.Fatalf("Execute: %v %+v", err, results)
	}
	wantPage := "SELECT * FROM (SELECT * FROM users) _dbp ORDER BY created_at DESC LIMIT 10 OFFSET 5"
	wantCount := "SELECT COUNT(*) FROM (SELECT * FROM users ORDER BY created_at DESC) _dbp"
	if len(conn.queries) != 2 || conn.queries[0] != wantPage || conn.queries[1] != wantCount {
		t.Fatalf("paged queries mismatch:\n got %+v\nwant [%q %q]", conn.queries, wantPage, wantCount)
	}
	if results[0].TotalRows == nil || *results[0].TotalRows != 7 {
		t.Fatalf("total_rows must come from the count query, got %+v", results[0].TotalRows)
	}
}

// --- P2-2:负数分页参数钳制 ---

// limit<0 视为禁用分页(旧行为),offset<0 视为 0:语句原样执行、不下发
// total_rows,负数不得下溢到包装或截断逻辑。
func TestMysqlExecuteClampsNegativePaging(t *testing.T) {
	conn := &fakeMysqlDrvConn{queryRows: &fakeMysqlDrvRows{
		cols: []string{"id"},
		vals: [][]driver.Value{{int64(1)}, {int64(2)}, {int64(3)}},
	}}
	c, _ := newFakeMysqlClient(t, conn)
	results, err := c.Execute(context.Background(), "app", "SELECT * FROM users", -1, -5)
	if err != nil || results[0].Error != "" {
		t.Fatalf("Execute: %v %+v", err, results)
	}
	if len(conn.queries) != 1 || conn.queries[0] != "SELECT * FROM users" {
		t.Fatalf("negative paging must disable wrapping, got %+v", conn.queries)
	}
	if len(results[0].Rows) != 3 {
		t.Fatalf("all rows must be returned, got %+v", results[0].Rows)
	}
	if results[0].TotalRows != nil {
		t.Fatalf("total_rows must stay unset without paging, got %+v", results[0].TotalRows)
	}
}

// --- 单表 SELECT 表名解析(Execute 附带 primary_key 的判定基础) ---

func TestSingleTableName(t *testing.T) {
	cases := []struct {
		sql    string
		schema string
		table  string
		ok     bool
	}{
		{"SELECT * FROM users", "", "users", true},
		{"select id, name from app.users where id = 1 order by name limit 10", "app", "users", true},
		{"SELECT * FROM `my db`.`user table`", "my db", "user table", true},
		{"SELECT * FROM `orders`", "", "orders", true},
		{"SELECT * FROM users u WHERE u.id = 1", "", "users", true},
		{"SELECT * FROM users AS u GROUP BY id HAVING count(*) > 1", "", "users", true},
		{"SELECT COUNT(*) FROM users", "", "users", true},
		{"SELECT a, (SELECT max(id) FROM logs) AS m FROM users", "", "users", true},
		{"SELECT 'FROM x' FROM users", "", "users", true},
		{"SELECT * FROM users;", "", "users", true},
		{"  select\n *\n from\n t\n", "", "t", true},
		// 多表/复合/非 SELECT/无法解析一律不判定。
		{"SELECT * FROM a JOIN b ON a.id = b.id", "", "", false},
		{"SELECT * FROM a LEFT JOIN b ON a.id = b.id", "", "", false},
		{"SELECT * FROM a, b", "", "", false},
		{"SELECT * FROM (SELECT 1) t", "", "", false},
		{"SELECT * FROM a UNION SELECT * FROM b", "", "", false},
		{"WITH c AS (SELECT 1) SELECT * FROM c", "", "", false},
		{"UPDATE users SET a = 1", "", "", false},
		{"INSERT INTO users VALUES (1)", "", "", false},
		{"SELECT 1", "", "", false},
		{"SELECT * FROM", "", "", false},
		{"SELECT * FROM t WHERE x = ?", "", "", false},
	}
	for _, tc := range cases {
		schema, table, ok := singleTableName(tc.sql)
		if ok != tc.ok || schema != tc.schema || table != tc.table {
			t.Errorf("singleTableName(%q) = (%q, %q, %v), want (%q, %q, %v)",
				tc.sql, schema, table, ok, tc.schema, tc.table, tc.ok)
		}
	}
}

// --- Execute:单表 SELECT 结果附带 primary_key ---

func TestMysqlExecuteFillsPrimaryKeyForSingleTableSelect(t *testing.T) {
	conn := &fakeMysqlDrvConn{pkByTable: map[string][]string{"app.users": {"id", "tenant_id"}}}
	c, created := newFakeMysqlClient(t, conn)
	results, err := c.Execute(context.Background(), "app", "SELECT * FROM users", 0, 0)
	if err != nil {
		t.Fatalf("Execute: %v", err)
	}
	if len(results) != 1 {
		t.Fatalf("expected 1 result, got %+v", results)
	}
	res := results[0]
	if res.Error != "" {
		t.Fatalf("statement must succeed, got error %q", res.Error)
	}
	if !reflect.DeepEqual(res.PrimaryKey, []string{"id", "tenant_id"}) {
		t.Fatalf("primary key must be filled in ordinal order, got %+v", res.PrimaryKey)
	}
	// 未限定表名按当前库解析;主键查询与语句同连接。
	if len(conn.pkArgs) != 1 || len(conn.pkArgs[0]) != 2 ||
		conn.pkArgs[0][0] != "app" || conn.pkArgs[0][1] != "users" {
		t.Fatalf("pk lookup args must be (app, users), got %+v", conn.pkArgs)
	}
	if len(*created) != 1 {
		t.Fatalf("pk lookup must run on the statement connection, got %d conns", len(*created))
	}
}

func TestMysqlExecuteQualifiedTableUsesSQLSchema(t *testing.T) {
	conn := &fakeMysqlDrvConn{pkByTable: map[string][]string{"other.users": {"uid"}}}
	c, _ := newFakeMysqlClient(t, conn)
	results, err := c.Execute(context.Background(), "app", "SELECT * FROM other.users", 0, 0)
	if err != nil {
		t.Fatalf("Execute: %v", err)
	}
	if !reflect.DeepEqual(results[0].PrimaryKey, []string{"uid"}) {
		t.Fatalf("qualified table must resolve its own schema, got %+v", results[0].PrimaryKey)
	}
	if len(conn.pkArgs) != 1 || conn.pkArgs[0][0] != "other" || conn.pkArgs[0][1] != "users" {
		t.Fatalf("pk lookup args must be (other, users), got %+v", conn.pkArgs)
	}
}

func TestMysqlExecuteUnqualifiedTableFallsBackToDefaultDB(t *testing.T) {
	conn := &fakeMysqlDrvConn{pkByTable: map[string][]string{"app.users": {"id"}}}
	c, _ := newFakeMysqlClient(t, conn)
	c.defaultDB = "app"
	results, err := c.Execute(context.Background(), "", "SELECT * FROM users", 0, 0)
	if err != nil {
		t.Fatalf("Execute: %v", err)
	}
	if !reflect.DeepEqual(results[0].PrimaryKey, []string{"id"}) {
		t.Fatalf("unqualified table must fall back to the connection default db, got %+v", results[0].PrimaryKey)
	}
	if len(conn.pkArgs) != 1 || conn.pkArgs[0][0] != "app" || conn.pkArgs[0][1] != "users" {
		t.Fatalf("pk lookup args must be (app, users), got %+v", conn.pkArgs)
	}
}

func TestMysqlExecuteLeavesPrimaryKeyEmptyForNonSingleTable(t *testing.T) {
	conn := &fakeMysqlDrvConn{pkByTable: map[string][]string{"app.users": {"id"}}}
	c, _ := newFakeMysqlClient(t, conn)
	results, err := c.Execute(context.Background(), "app",
		"SELECT * FROM a JOIN b ON a.id = b.id; SELECT 1; UPDATE t SET a = 1", 0, 0)
	if err != nil {
		t.Fatalf("Execute: %v", err)
	}
	if len(results) != 3 {
		t.Fatalf("expected 3 results, got %+v", results)
	}
	for i, res := range results {
		if len(res.PrimaryKey) != 0 {
			t.Fatalf("result %d must not carry primary key, got %+v", i, res.PrimaryKey)
		}
	}
	if len(conn.pkArgs) != 0 {
		t.Fatalf("non single-table statements must not trigger information_schema lookups, got %+v", conn.pkArgs)
	}
}

func TestMysqlExecutePrimaryKeyLookupFailureDoesNotAffectResult(t *testing.T) {
	conn := &fakeMysqlDrvConn{pkErr: errors.New("information_schema unavailable")}
	c, _ := newFakeMysqlClient(t, conn)
	results, err := c.Execute(context.Background(), "app", "SELECT * FROM users", 0, 0)
	if err != nil {
		t.Fatalf("Execute: %v", err)
	}
	res := results[0]
	if res.Error != "" {
		t.Fatalf("statement must succeed regardless of pk lookup failure, got %q", res.Error)
	}
	if len(res.Columns) == 0 {
		t.Fatalf("statement columns must survive, got %+v", res.Columns)
	}
	if len(res.PrimaryKey) != 0 {
		t.Fatalf("pk lookup failure must leave primary key empty, got %+v", res.PrimaryKey)
	}
}

func TestMysqlExecuteTableWithoutPrimaryKeyLeavesEmpty(t *testing.T) {
	conn := &fakeMysqlDrvConn{pkByTable: map[string][]string{"app.logs": nil}}
	c, _ := newFakeMysqlClient(t, conn)
	results, err := c.Execute(context.Background(), "app", "SELECT * FROM logs", 0, 0)
	if err != nil {
		t.Fatalf("Execute: %v", err)
	}
	if results[0].Error != "" {
		t.Fatalf("statement must succeed, got %q", results[0].Error)
	}
	if len(results[0].PrimaryKey) != 0 {
		t.Fatalf("pk-less table must leave primary key empty, got %+v", results[0].PrimaryKey)
	}
}

func TestMysqlExecutePerStatementPrimaryKey(t *testing.T) {
	conn := &fakeMysqlDrvConn{pkByTable: map[string][]string{
		"app.users":  {"id"},
		"app.orders": {"order_id"},
	}}
	c, _ := newFakeMysqlClient(t, conn)
	results, err := c.Execute(context.Background(), "app",
		"SELECT * FROM users; INSERT INTO logs(msg) VALUES ('hi'); SELECT * FROM orders", 0, 0)
	if err != nil {
		t.Fatalf("Execute: %v", err)
	}
	if len(results) != 3 {
		t.Fatalf("expected 3 results, got %+v", results)
	}
	if !reflect.DeepEqual(results[0].PrimaryKey, []string{"id"}) {
		t.Fatalf("users select must carry its pk, got %+v", results[0].PrimaryKey)
	}
	if len(results[1].PrimaryKey) != 0 {
		t.Fatalf("insert must not carry primary key, got %+v", results[1].PrimaryKey)
	}
	if !reflect.DeepEqual(results[2].PrimaryKey, []string{"order_id"}) {
		t.Fatalf("orders select must carry its own pk, got %+v", results[2].PrimaryKey)
	}
}

// --- Execute:单表 SELECT 结果附带来源库/表(删除行定位) ---

func TestMysqlExecuteFillsSourceForSingleTableSelect(t *testing.T) {
	conn := &fakeMysqlDrvConn{pkByTable: map[string][]string{
		"app.users":  {"id"},
		"other.logs": {"lid"},
	}}
	c, _ := newFakeMysqlClient(t, conn)
	c.defaultDB = "app"
	results, err := c.Execute(context.Background(), "",
		"SELECT * FROM users; SELECT id FROM other.logs WHERE lid > 1", 0, 0)
	if err != nil {
		t.Fatalf("Execute: %v", err)
	}
	if len(results) != 2 {
		t.Fatalf("expected 2 results, got %+v", results)
	}
	// 未限定表名:来源库 = 语句执行的当前生效库(连接默认库)。
	if results[0].SourceDatabase != "app" || results[0].SourceTable != "users" {
		t.Fatalf("unqualified select must resolve source to (app, users), got (%q, %q)",
			results[0].SourceDatabase, results[0].SourceTable)
	}
	// 显式库限定:来源库取 SQL 里的库名。
	if results[1].SourceDatabase != "other" || results[1].SourceTable != "logs" {
		t.Fatalf("qualified select must resolve source to (other, logs), got (%q, %q)",
			results[1].SourceDatabase, results[1].SourceTable)
	}
}

func TestMysqlExecuteSourceGating(t *testing.T) {
	conn := &fakeMysqlDrvConn{pkByTable: map[string][]string{"app.logs": nil}}
	c, _ := newFakeMysqlClient(t, conn)
	results, err := c.Execute(context.Background(), "app",
		"SELECT * FROM a JOIN b ON a.id = b.id; SELECT * FROM logs; SELECT 1", 0, 0)
	if err != nil {
		t.Fatalf("Execute: %v", err)
	}
	if len(results) != 3 {
		t.Fatalf("expected 3 results, got %+v", results)
	}
	// 非单表(JOIN):来源不下发,前端无从定位删除。
	if results[0].SourceDatabase != "" || results[0].SourceTable != "" {
		t.Fatalf("join must not carry source, got (%q, %q)",
			results[0].SourceDatabase, results[0].SourceTable)
	}
	// 无主键表:主键为空但来源仍下发(前端据此提示「该表无主键」)。
	if len(results[1].PrimaryKey) != 0 {
		t.Fatalf("pk-less table must leave primary key empty, got %+v", results[1].PrimaryKey)
	}
	if results[1].SourceDatabase != "app" || results[1].SourceTable != "logs" {
		t.Fatalf("pk-less single table must still carry source, got (%q, %q)",
			results[1].SourceDatabase, results[1].SourceTable)
	}
	// 无 FROM(SELECT 1):既无主键也无来源。
	if results[2].SourceDatabase != "" || results[2].SourceTable != "" {
		t.Fatalf("from-less select must not carry source, got (%q, %q)",
			results[2].SourceDatabase, results[2].SourceTable)
	}
}

// --- 纯函数:单元格时间格式化 ---

// TestFormatMysqlCell 验证 MySQL 单元格的时间按本地墙钟文本输出:DATETIME/
// TIMESTAMP 形如 "2026-09-24 14:52:30",DATE 只保留日期;不再走 FormatCHCell
// 的 RFC3339(T 分隔符 + 时区后缀)。其余类型委托 FormatCHCell 保持原行为。
func TestFormatMysqlCell(t *testing.T) {
	ts := time.Date(2026, 9, 24, 14, 52, 30, 0, time.Local)
	date := time.Date(2026, 9, 24, 0, 0, 0, 0, time.Local)
	cases := []struct {
		name    string
		in      any
		colType string
		want    *string
	}{
		{"datetime 去掉 T 与时区", ts, "DATETIME", strPtrOf("2026-09-24 14:52:30")},
		{"timestamp 同 datetime", ts, "TIMESTAMP", strPtrOf("2026-09-24 14:52:30")},
		{"列类型小写兼容", ts, "datetime", strPtrOf("2026-09-24 14:52:30")},
		{"date 只保留日期", date, "DATE", strPtrOf("2026-09-24")},
		{"列类型未知时按 datetime 布局", ts, "", strPtrOf("2026-09-24 14:52:30")},
		{"nil 保持 NULL", nil, "DATETIME", nil},
		{"字符串原样透传", "2026-09-24T14:52:30+08:00", "DATETIME", strPtrOf("2026-09-24T14:52:30+08:00")},
		{"数值走 FormatCHCell", int64(7), "BIGINT", strPtrOf("7")},
		{"bit 一个字节 1", []byte{0x01}, "BIT", strPtrOf("1")},
		{"bit 一个字节 0", []byte{0x00}, "BIT", strPtrOf("0")},
		{"bit 多字节大端累计", []byte{0x00, 0x2A}, "BIT", strPtrOf("42")},
		{"bit 空字节按 0", []byte{}, "BIT", strPtrOf("0")},
		{"bit 列类型小写兼容", []byte{0x01}, "bit(8)", strPtrOf("1")},
		{"非 bit 列的 bytes 原样转字符串", []byte{0x41}, "", strPtrOf("A")},
	}
	for _, tc := range cases {
		got := formatMysqlCell(tc.in, tc.colType, CHCellMaxBytes)
		switch {
		case tc.want == nil && got != nil:
			t.Fatalf("%s: got %q, want NULL", tc.name, *got)
		case tc.want != nil && got == nil:
			t.Fatalf("%s: got NULL, want %q", tc.name, *tc.want)
		case tc.want != nil && *got != *tc.want:
			t.Fatalf("%s: got %q, want %q", tc.name, *got, *tc.want)
		}
	}
}

// TestCollectMysqlRowsFormatsDateTime 验证控制台/表浏览共用的行收集按列类型
// 格式化单元格:DATETIME 输出 "YYYY-MM-DD HH:MM:SS",DATE 只保留日期,BIT 的
// 原始位字节渲染为十进制,NULL 仍为 nil;前端拿到的即最终文本,无需二次处理。
func TestCollectMysqlRowsFormatsDateTime(t *testing.T) {
	conn := &fakeMysqlDrvConn{queryRows: &fakeMysqlDrvRows{
		cols:  []string{"created_at", "birthday", "enable", "name"},
		types: []string{"DATETIME", "DATE", "BIT", "VARCHAR"},
		vals: [][]driver.Value{
			{
				time.Date(2026, 9, 24, 14, 52, 30, 0, time.Local),
				time.Date(2026, 9, 24, 0, 0, 0, 0, time.Local),
				[]byte{0x01},
				"张三",
			},
			{nil, nil, []byte{0x00}, nil},
		},
	}}
	c, _ := newFakeMysqlClient(t, conn)
	results, err := c.Execute(context.Background(), "app", "SELECT created_at, birthday, enable, name FROM users", 0, 0)
	if err != nil {
		t.Fatalf("Execute: %v", err)
	}
	res := results[0]
	if res.Error != "" {
		t.Fatalf("statement must succeed, got %q", res.Error)
	}
	wantTypes := []string{"DATETIME", "DATE", "BIT", "VARCHAR"}
	for i, col := range res.Columns {
		if col.Type != wantTypes[i] {
			t.Fatalf("column %d type = %q, want %q", i, col.Type, wantTypes[i])
		}
	}
	wantRows := [][]*string{
		{strPtrOf("2026-09-24 14:52:30"), strPtrOf("2026-09-24"), strPtrOf("1"), strPtrOf("张三")},
		{nil, nil, strPtrOf("0"), nil},
	}
	if !reflect.DeepEqual(res.Rows, wantRows) {
		t.Fatalf("rows must be wall-clock formatted, got %+v", res.Rows)
	}
}

// --- 主键探测的变体服务器回退:columns.COLUMN_KEY 缺失时逐层回退 ---

// TestTableColumnsWithPKFallsBackToStatistics 复现用户报障:部分变体服务器
// (分片代理/OceanBase 等)information_schema.columns 的 COLUMN_KEY 恒为空,
// 有主键的表被误判为无主键、编辑被拒。此时应回退 information_schema.statistics
// 的 PRIMARY 索引探测,并把 is_in_primary_key 角标一并回填。
func TestTableColumnsWithPKFallsBackToStatistics(t *testing.T) {
	conn := &fakeMysqlDrvConn{
		colsByTable: map[string][][2]string{
			"msms.msms_silent_config": {{"id", ""}, {"province_id", ""}, {"device_name", ""}},
		},
		statByTable: map[string][][]driver.Value{
			"msms.msms_silent_config": {
				{"uk_prov_op", "province_id", int64(1), int64(1)},
				{"PRIMARY", "id", int64(0), int64(1)},
			},
		},
	}
	c, _ := newFakeMysqlClient(t, conn)
	cols, pk, err := c.tableColumnsWithPK(context.Background(), c.db, "msms", "msms_silent_config")
	if err != nil {
		t.Fatalf("tableColumnsWithPK: %v", err)
	}
	if len(pk) != 1 || pk[0] != "id" {
		t.Fatalf("fallback must find PRIMARY from statistics, got pk=%v", pk)
	}
	if len(cols) != 3 || !cols[0].IsInPrimaryKey {
		t.Fatalf("is_in_primary_key must be backfilled, got %+v", cols)
	}
	if conn.statQueries == 0 {
		t.Fatal("statistics fallback query must be issued when COLUMN_KEY is empty")
	}
}

// TestTableColumnsWithPKCompositePKFromStatistics 组合主键按 seq_in_index 序
// 返回,顺序即 WHERE 列序,不能乱。
func TestTableColumnsWithPKCompositePKFromStatistics(t *testing.T) {
	conn := &fakeMysqlDrvConn{
		colsByTable: map[string][][2]string{
			"app.t": {{"order_no", ""}, {"user_id", ""}, {"amount", ""}},
		},
		statByTable: map[string][][]driver.Value{
			"app.t": {
				{"PRIMARY", "user_id", int64(0), int64(1)},
				{"PRIMARY", "order_no", int64(0), int64(2)},
			},
		},
	}
	c, _ := newFakeMysqlClient(t, conn)
	_, pk, err := c.tableColumnsWithPK(context.Background(), c.db, "app", "t")
	if err != nil {
		t.Fatalf("tableColumnsWithPK: %v", err)
	}
	if len(pk) != 2 || pk[0] != "user_id" || pk[1] != "order_no" {
		t.Fatalf("composite pk must follow seq_in_index, got %v", pk)
	}
}

// TestTableColumnsWithPKSkipsStatisticsWhenPRIPresent:COLUMN_KEY 可信
// (原生 MySQL/TiDB)时不得多发 statistics/SHOW INDEX 查询。
func TestTableColumnsWithPKSkipsStatisticsWhenPRIPresent(t *testing.T) {
	conn := &fakeMysqlDrvConn{
		colsByTable: map[string][][2]string{
			"msms.msms_silent_config": {{"id", "PRI"}, {"province_id", ""}},
		},
	}
	c, _ := newFakeMysqlClient(t, conn)
	_, pk, err := c.tableColumnsWithPK(context.Background(), c.db, "msms", "msms_silent_config")
	if err != nil {
		t.Fatalf("tableColumnsWithPK: %v", err)
	}
	if len(pk) != 1 || pk[0] != "id" {
		t.Fatalf("pk must come from COLUMN_KEY, got %v", pk)
	}
	if conn.statQueries != 0 || conn.showIndexQueries != 0 {
		t.Fatalf("no fallback queries expected, statistics=%d showIndex=%d", conn.statQueries, conn.showIndexQueries)
	}
}

// TestTableColumnsWithPKFallsBackToShowIndex:连 statistics 也为空的代理,
// 第三层回退 SHOW INDEX(协议级实现最普遍)。
func TestTableColumnsWithPKFallsBackToShowIndex(t *testing.T) {
	conn := &fakeMysqlDrvConn{
		colsByTable: map[string][][2]string{
			"msms.msms_silent_config": {{"id", ""}, {"province_id", ""}},
		},
		showIndexRows: &fakeMysqlDrvRows{
			// SHOW INDEX 的真实列序:Table, Non_unique, Key_name, Seq_in_index, Column_name, ...
			cols: []string{"Table", "Non_unique", "Key_name", "Seq_in_index", "Column_name"},
			vals: [][]driver.Value{
				{"msms_silent_config", int64(0), "PRIMARY", int64(1), "id"},
			},
		},
	}
	c, _ := newFakeMysqlClient(t, conn)
	_, pk, err := c.tableColumnsWithPK(context.Background(), c.db, "msms", "msms_silent_config")
	if err != nil {
		t.Fatalf("tableColumnsWithPK: %v", err)
	}
	if len(pk) != 1 || pk[0] != "id" {
		t.Fatalf("show index fallback must find PRIMARY, got pk=%v", pk)
	}
	if conn.showIndexQueries == 0 {
		t.Fatal("SHOW INDEX fallback must be issued when statistics is empty")
	}
}

// TestTableColumnsWithPKNoPrimaryKeyAnywhere 三层都拿不到主键时维持原语义
// (空 pk → 上层按无主键拒绝编辑),不得误报。
func TestTableColumnsWithPKNoPrimaryKeyAnywhere(t *testing.T) {
	conn := &fakeMysqlDrvConn{
		colsByTable: map[string][][2]string{
			"msms.msms_silent_config": {{"id", ""}, {"province_id", ""}},
		},
	}
	c, _ := newFakeMysqlClient(t, conn)
	_, pk, err := c.tableColumnsWithPK(context.Background(), c.db, "msms", "msms_silent_config")
	if err != nil {
		t.Fatalf("tableColumnsWithPK: %v", err)
	}
	if len(pk) != 0 {
		t.Fatalf("pk must stay empty, got %v", pk)
	}
}

// TestValidateCellEditRejectsEmptyDatabase 复现控制台更新误报的第二层防线:
// 语句未带库名前缀且连接未配置默认库时,空库名应得到明确的定位错误,
// 而不是在 table_schema=” 上查完三层后误报「表无主键」。
func TestValidateCellEditRejectsEmptyDatabase(t *testing.T) {
	c, _ := newFakeMysqlClient(t, &fakeMysqlDrvConn{})
	err := c.validateCellEdit(context.Background(), "", "msms_silent_config",
		[]model.MysqlCellValue{{Column: "id", Value: strPtrOf("1")}})
	if err == nil {
		t.Fatal("empty database must be rejected")
	}
	if strings.Contains(err.Error(), "表无主键") {
		t.Fatalf("must not mislead with 表无主键, got %v", err)
	}
	if !strings.Contains(err.Error(), "库") {
		t.Fatalf("error must mention database, got %v", err)
	}
}

// --- 表浏览器翻页缓存:元数据(engine/列/主键)与行数计数 ---

// newBrowseCacheFakeClient 构造带全量桩数据的客户端:engine/列/主键/页数据/
// COUNT 各有独立应答,配合 fake 的查询计数供缓存命中断言。
func newBrowseCacheFakeClient(t *testing.T) (*MysqlClient, *fakeMysqlDrvConn) {
	t.Helper()
	conn := &fakeMysqlDrvConn{
		engineByTable: map[string]string{"app.users": "InnoDB"},
		colsByTable:   map[string][][2]string{"app.users": {{"id", "PRI"}, {"name", ""}}},
		queryRows: &fakeMysqlDrvRows{cols: []string{"id", "name"}, vals: [][]driver.Value{
			{int64(1), "a"}, {int64(2), "b"},
		}},
		countRows: &fakeMysqlDrvRows{cols: []string{"COUNT(*)"}, vals: [][]driver.Value{{int64(42)}}},
	}
	c, _ := newFakeMysqlClient(t, conn)
	return c, conn
}

// TestMysqlPageRowsCachesMetaAndCount 同参数连续翻页:第二次不再发 engine/
// 列元数据/COUNT 查询,页数据照常每页一条;where 仅 TrimSpace 归一,空白
// 差异命中同一计数键,实质不同的 where 各自计数(计数查询本身不依赖 where,
// 未命中路径行为与现有一致)。
func TestMysqlPageRowsCachesMetaAndCount(t *testing.T) {
	c, conn := newBrowseCacheFakeClient(t)
	ctx := context.Background()
	for i := 0; i < 2; i++ {
		res, err := c.PageRows(ctx, "app", "users", "", "", true, 10, 0)
		if err != nil {
			t.Fatalf("PageRows #%d: %v", i+1, err)
		}
		if res.Engine != "InnoDB" || res.TotalRows != 42 {
			t.Fatalf("PageRows #%d meta mismatch: engine=%q total=%d", i+1, res.Engine, res.TotalRows)
		}
		if len(res.PrimaryKey) != 1 || res.PrimaryKey[0] != "id" ||
			len(res.Columns) != 2 || len(res.Rows) != 2 {
			t.Fatalf("PageRows #%d shape mismatch: %+v", i+1, res)
		}
	}
	if conn.engineQueries != 1 || len(conn.pkArgs) != 1 {
		t.Fatalf("second page must reuse cached metadata: engine=%d pk=%d", conn.engineQueries, len(conn.pkArgs))
	}
	if conn.countQueries != 1 {
		t.Fatalf("second page must reuse the cached count, got %d count queries", conn.countQueries)
	}
	if conn.dataQueries != 2 {
		t.Fatalf("page data must still be queried per page, got %d", conn.dataQueries)
	}
	// where 归一:纯空白差异命中同一键。
	if _, err := c.PageRows(ctx, "app", "users", "   ", "", true, 10, 0); err != nil {
		t.Fatalf("PageRows blank where: %v", err)
	}
	if conn.countQueries != 1 {
		t.Fatalf("blank-space where must hit the same count key, got %d count queries", conn.countQueries)
	}
	// 实质不同的 where 是不同键:重新计数。
	if _, err := c.PageRows(ctx, "app", "users", "id = 1", "", true, 10, 0); err != nil {
		t.Fatalf("PageRows filtered: %v", err)
	}
	if conn.countQueries != 2 {
		t.Fatalf("a distinct where must be a distinct count key, got %d count queries", conn.countQueries)
	}
}

// TestMysqlPageRowsCountCacheInvalidatedByUpdateCell 数据写(UpdateCell 成功)
// 失效计数缓存:下次翻页重新 COUNT;元数据不受数据写影响,编辑校验的主键
// 探测同样命中缓存、不再发查询。
func TestMysqlPageRowsCountCacheInvalidatedByUpdateCell(t *testing.T) {
	c, conn := newBrowseCacheFakeClient(t)
	ctx := context.Background()
	if _, err := c.PageRows(ctx, "app", "users", "", "", true, 10, 0); err != nil {
		t.Fatalf("PageRows: %v", err)
	}
	set := model.MysqlCellValue{Column: "name", Value: strPtrOf("x")}
	where := []model.MysqlCellValue{{Column: "id", Value: strPtrOf("1")}}
	if err := c.UpdateCell(ctx, "app", "users", set, where); err != nil {
		t.Fatalf("UpdateCell: %v", err)
	}
	if _, err := c.PageRows(ctx, "app", "users", "", "", true, 10, 0); err != nil {
		t.Fatalf("PageRows after update: %v", err)
	}
	if conn.countQueries != 2 {
		t.Fatalf("count cache must be invalidated by UpdateCell, got %d count queries", conn.countQueries)
	}
	if conn.engineQueries != 1 || len(conn.pkArgs) != 1 {
		t.Fatalf("data writes must not invalidate the metadata cache: engine=%d pk=%d",
			conn.engineQueries, len(conn.pkArgs))
	}
}

// TestMysqlPageRowsTTLExpiry TTL 置负(全部条目立即过期)后连续翻页必须
// 全量回源:元数据与计数各自重新查询。
func TestMysqlPageRowsTTLExpiry(t *testing.T) {
	oldMeta, oldCount := browseMetaTTL, browseCountTTL
	browseMetaTTL, browseCountTTL = -time.Second, -time.Second
	defer func() { browseMetaTTL, browseCountTTL = oldMeta, oldCount }()
	c, conn := newBrowseCacheFakeClient(t)
	ctx := context.Background()
	for i := 0; i < 2; i++ {
		if _, err := c.PageRows(ctx, "app", "users", "", "", true, 10, 0); err != nil {
			t.Fatalf("PageRows #%d: %v", i+1, err)
		}
	}
	if conn.engineQueries != 2 || len(conn.pkArgs) != 2 || conn.countQueries != 2 {
		t.Fatalf("expired entries must be refetched: engine=%d pk=%d count=%d",
			conn.engineQueries, len(conn.pkArgs), conn.countQueries)
	}
}

// TestMysqlTruncateTableInvalidatesBrowseCache TRUNCATE 后元数据与计数一并
// 失效,下次翻页全量回源。
func TestMysqlTruncateTableInvalidatesBrowseCache(t *testing.T) {
	c, conn := newBrowseCacheFakeClient(t)
	ctx := context.Background()
	if _, err := c.PageRows(ctx, "app", "users", "", "", true, 10, 0); err != nil {
		t.Fatalf("PageRows: %v", err)
	}
	if err := c.TruncateTable(ctx, "app", "users"); err != nil {
		t.Fatalf("TruncateTable: %v", err)
	}
	if _, err := c.PageRows(ctx, "app", "users", "", "", true, 10, 0); err != nil {
		t.Fatalf("PageRows after truncate: %v", err)
	}
	if conn.engineQueries != 2 || len(conn.pkArgs) != 2 || conn.countQueries != 2 {
		t.Fatalf("truncate must invalidate both caches: engine=%d pk=%d count=%d",
			conn.engineQueries, len(conn.pkArgs), conn.countQueries)
	}
}

// TestMysqlExecuteReusesCachedPrimaryKey 控制台与翻页共享同一份元数据缓存:
// 两条同表 SELECT 只探测一次主键,结果仍各自携带主键。
func TestMysqlExecuteReusesCachedPrimaryKey(t *testing.T) {
	conn := &fakeMysqlDrvConn{pkByTable: map[string][]string{"app.users": {"id"}}}
	c, _ := newFakeMysqlClient(t, conn)
	results, err := c.Execute(context.Background(), "app", "SELECT * FROM users; SELECT * FROM users", 0, 0)
	if err != nil {
		t.Fatalf("Execute: %v", err)
	}
	if len(results) != 2 {
		t.Fatalf("expected 2 results, got %+v", results)
	}
	for i, res := range results {
		if !reflect.DeepEqual(res.PrimaryKey, []string{"id"}) {
			t.Fatalf("result #%d must carry primary key from cache, got %+v", i+1, res.PrimaryKey)
		}
	}
	if len(conn.pkArgs) != 1 {
		t.Fatalf("second lookup must be served from cache, got %d pk queries", len(conn.pkArgs))
	}
}
