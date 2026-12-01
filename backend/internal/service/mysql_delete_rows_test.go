package service

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"testing"

	"sheng-shou-yun-he/backend/internal/model"
)

// --- JSON wire 契约(字段全部 snake_case,与前端 api/types.ts 严格一致) ---

func TestMysqlDeleteRowsJSONContract(t *testing.T) {
	b, err := json.Marshal(MysqlDeleteRowsRequest{
		ConnectionID: "c", Database: "d", Table: "t",
		Wheres: [][]model.MysqlCellValue{{{Column: "id", Value: strPtrOf("1")}}},
	})
	if err != nil {
		t.Fatalf("marshal request: %v", err)
	}
	for _, key := range []string{`"connection_id"`, `"database"`, `"table"`, `"wheres"`, `"column"`, `"value"`} {
		if !strings.Contains(string(b), key) {
			t.Fatalf("MysqlDeleteRowsRequest JSON must expose %s, got %s", key, b)
		}
	}
	b, err = json.Marshal(MysqlDeleteRowsResult{DeletedRows: 2})
	if err != nil {
		t.Fatalf("marshal result: %v", err)
	}
	for _, key := range []string{`"deleted_rows"`} {
		if !strings.Contains(string(b), key) {
			t.Fatalf("MysqlDeleteRowsResult JSON must expose %s, got %s", key, b)
		}
	}
}

// --- 纯函数:参数化 DELETE 语句构造(逐行同源复用 validateMysqlDeleteWhere) ---

// TestBuildMysqlDeleteRowsExecParameterized 锁定参数化形态:标识符反引号转义、
// 值一律 ? 占位、条件按 AND 连接。
func TestBuildMysqlDeleteRowsExecParameterized(t *testing.T) {
	query, args, err := buildMysqlDeleteRowsExec("a`b", "t", []model.MysqlCellValue{
		{Column: "id", Value: strPtrOf("1")},
		{Column: "te`nant", Value: strPtrOf("it's")},
	})
	if err != nil {
		t.Fatalf("buildMysqlDeleteRowsExec: %v", err)
	}
	want := "DELETE FROM `a``b`.`t` WHERE `id` = ? AND `te``nant` = ?"
	if query != want {
		t.Fatalf("query:\n got %s\nwant %s", query, want)
	}
	if len(args) != 2 || args[0] != "1" || args[1] != "it's" {
		t.Fatalf("unexpected args: %+v", args)
	}
}

// TestBuildMysqlDeleteRowsExecValidation 形状校验与单行删除同源:表名非空、
// 条件非空(拒绝全表 DELETE)、主键值不可为 NULL、条件列名非空。
func TestBuildMysqlDeleteRowsExecValidation(t *testing.T) {
	if _, _, err := buildMysqlDeleteRowsExec("app", " ", []model.MysqlCellValue{{Column: "id", Value: strPtrOf("1")}}); err == nil {
		t.Fatal("empty table must fail")
	}
	if _, _, err := buildMysqlDeleteRowsExec("app", "t", nil); err == nil || !strings.Contains(err.Error(), "缺少定位主键") {
		t.Fatalf("empty where must fail in Chinese, got %v", err)
	}
	_, _, err := buildMysqlDeleteRowsExec("app", "t", []model.MysqlCellValue{{Column: "id"}})
	if err == nil || !strings.Contains(err.Error(), "值不能为 NULL") {
		t.Fatalf("nil pk value must fail, got %v", err)
	}
	if _, _, err := buildMysqlDeleteRowsExec("app", "t", []model.MysqlCellValue{{Column: " ", Value: strPtrOf("1")}}); err == nil {
		t.Fatal("blank column name must fail")
	}
}

// --- 客户端:fake 驱动离线验证(单事务全有或全无) ---

func deleteRowsTestReq() MysqlDeleteRowsRequest {
	return MysqlDeleteRowsRequest{
		Database: "app", Table: "users",
		Wheres: [][]model.MysqlCellValue{
			{{Column: "id", Value: strPtrOf("1")}},
			{{Column: "id", Value: strPtrOf("2")}},
		},
	}
}

// TestMysqlDeleteRowsCommitsTransaction 两行删除单事务提交:逐行参数化执行,
// 每行的定位值进各自的参数。
func TestMysqlDeleteRowsCommitsTransaction(t *testing.T) {
	conn := newDeleteTestConn(0)
	c, _ := newFakeMysqlClient(t, conn)
	res, err := c.DeleteRows(context.Background(), deleteRowsTestReq())
	if err != nil {
		t.Fatalf("DeleteRows: %v", err)
	}
	if res.DeletedRows != 2 {
		t.Fatalf("deleted_rows = %d, want 2", res.DeletedRows)
	}
	want := "DELETE FROM `app`.`users` WHERE `id` = ?"
	if len(conn.execs) != 2 || conn.execs[0] != want || conn.execs[1] != want {
		t.Fatalf("unexpected execs: %+v", conn.execs)
	}
	if len(conn.execArgs[0]) != 1 || conn.execArgs[0][0] != "1" || conn.execArgs[1][0] != "2" {
		t.Fatalf("unexpected args: %+v", conn.execArgs)
	}
	if len(conn.txs) != 1 || !conn.txs[0].committed || conn.txs[0].rolledBack {
		t.Fatalf("transaction must commit exactly once: %+v", conn.txs)
	}
}

// TestMysqlDeleteRowsRollsBackOnRowFailure 第二行失败:错误透出(含行号)、
// 事务回滚、第一行不落库。
func TestMysqlDeleteRowsRollsBackOnRowFailure(t *testing.T) {
	conn := newDeleteTestConn(0)
	conn.execErr = errors.New("deadlock found")
	conn.execErrAt = 1
	c, _ := newFakeMysqlClient(t, conn)
	_, err := c.DeleteRows(context.Background(), deleteRowsTestReq())
	if err == nil || !strings.Contains(err.Error(), "delete row 2") || !strings.Contains(err.Error(), "deadlock") {
		t.Fatalf("row-2 failure must surface with row number, got %v", err)
	}
	if len(conn.txs) != 1 || !conn.txs[0].rolledBack || conn.txs[0].committed {
		t.Fatalf("failed batch must roll back: %+v", conn.txs)
	}
}

// TestMysqlDeleteRowsRejectsBadRowsBeforeTx 任一行的定位不合法(空清单/非主键
// 列/NULL 主键值)都在开事务前拦截:不开事务,不执行任何语句。
func TestMysqlDeleteRowsRejectsBadRowsBeforeTx(t *testing.T) {
	cases := []struct {
		name   string
		wheres [][]model.MysqlCellValue
		want   string
	}{
		{"empty wheres", nil, "至少要删除一行"},
		{"non-pk column", [][]model.MysqlCellValue{
			{{Column: "id", Value: strPtrOf("1")}},
			{{Column: "name", Value: strPtrOf("x")}},
		}, "不是主键列"},
		{"nil pk value", [][]model.MysqlCellValue{
			{{Column: "id", Value: strPtrOf("1")}},
			{{Column: "id"}},
		}, "值不能为 NULL"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			conn := newDeleteTestConn(0)
			c, _ := newFakeMysqlClient(t, conn)
			if _, err := c.DeleteRows(context.Background(), MysqlDeleteRowsRequest{
				Database: "app", Table: "users", Wheres: tc.wheres,
			}); err == nil || !strings.Contains(err.Error(), tc.want) {
				t.Fatalf("%s: must fail with %q, got %v", tc.name, tc.want, err)
			}
			if len(conn.txs) != 0 || len(conn.execs) != 0 {
				t.Fatalf("%s: nothing may run after validation failure: txs=%+v execs=%+v",
					tc.name, conn.txs, conn.execs)
			}
		})
	}
}

// TestMysqlDeleteRowsInvalidatesCountCache 批量删除成功后行数计数失效,下次
// 翻页重新 COUNT;元数据不受数据写影响。
func TestMysqlDeleteRowsInvalidatesCountCache(t *testing.T) {
	c, conn := newBrowseCacheFakeClient(t)
	ctx := context.Background()
	if _, err := c.PageRows(ctx, "app", "users", "", "", true, 10, 0); err != nil {
		t.Fatalf("PageRows: %v", err)
	}
	req := MysqlDeleteRowsRequest{Database: "app", Table: "users",
		Wheres: [][]model.MysqlCellValue{{{Column: "id", Value: strPtrOf("7")}}}}
	if _, err := c.DeleteRows(ctx, req); err != nil {
		t.Fatalf("DeleteRows: %v", err)
	}
	if _, err := c.PageRows(ctx, "app", "users", "", "", true, 10, 0); err != nil {
		t.Fatalf("PageRows after delete: %v", err)
	}
	if conn.countQueries != 2 {
		t.Fatalf("count cache must be invalidated by DeleteRows, got %d count queries", conn.countQueries)
	}
	if conn.engineQueries != 1 || len(conn.pkArgs) != 1 {
		t.Fatalf("data writes must not invalidate the metadata cache: engine=%d pk=%d",
			conn.engineQueries, len(conn.pkArgs))
	}
}

// --- Service 层委托:断言池中 *MysqlClient(而非接口 fake) ---

func TestMysqlDeleteRowsServiceDelegation(t *testing.T) {
	svc, _ := newTestService(t)
	ctx := context.Background()
	c, _ := svc.CreateConnection(ctx, &model.Connection{
		Name:   "mysql-local",
		Type:   model.ConnectionTypeMySQL,
		Config: model.MustConfigJSON(model.MysqlConfig{Host: "127.0.0.1"}),
	})
	conn := newDeleteTestConn(0)
	client, _ := newFakeMysqlClient(t, conn)
	if err := svc.PutPooledForTest(c.ID, client); err != nil {
		t.Fatalf("pool client: %v", err)
	}
	req := deleteRowsTestReq()
	req.ConnectionID = c.ID
	res, err := svc.MysqlDeleteRows(ctx, req)
	if err != nil {
		t.Fatalf("MysqlDeleteRows: %v", err)
	}
	if res.DeletedRows != 2 {
		t.Fatalf("deleted_rows = %d, want 2", res.DeletedRows)
	}
	if len(conn.execs) != 2 || !strings.HasPrefix(conn.execs[0], "DELETE FROM `app`.`users`") {
		t.Fatalf("delete must reach the pooled client, got %+v", conn.execs)
	}
}

func TestMysqlDeleteRowsServiceRejectsNonMysqlClient(t *testing.T) {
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
	_, err := svc.MysqlDeleteRows(ctx, MysqlDeleteRowsRequest{ConnectionID: c.ID, Database: "app", Table: "users"})
	if err == nil || !strings.Contains(err.Error(), "not a MySQL/TiDB source") {
		t.Fatalf("non-mysql pooled client must be rejected, got %v", err)
	}
}
