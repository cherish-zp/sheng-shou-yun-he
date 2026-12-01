package backend

import (
	"database/sql/driver"
	"errors"
	"fmt"
	"strings"
	"testing"

	"sheng-shou-yun-he/backend/internal/model"
	"sheng-shou-yun-he/backend/internal/service"
)

// insertAppRespond 路由插入校验的两路 information_schema.columns 查询(主键
// 元数据 4 列形状 / 全量列定义 8 列形状,按 is_nullable 分流)。
func insertAppRespond(query string) (driver.Rows, error) {
	if strings.Contains(query, "information_schema.columns") {
		if strings.Contains(query, "is_nullable") {
			return &appDdlRows{
				cols: []string{"column_name", "column_type", "data_type", "is_nullable",
					"column_default", "extra", "column_comment", "column_key"},
				vals: [][]driver.Value{
					{"id", "bigint", "bigint", "NO", nil, "auto_increment", "", "PRI"},
					{"name", "varchar(255)", "varchar", "NO", nil, "", "", ""},
				},
			}, nil
		}
		return &appDdlRows{
			cols: []string{"column_name", "column_type", "column_comment", "column_key"},
			vals: [][]driver.Value{{"id", "bigint", "", "PRI"}, {"name", "bigint", "", ""}},
		}, nil
	}
	return nil, fmt.Errorf("unexpected query: %s", query)
}

// TestMysqlInsertRowsAppAudited 批量插入绑定:单事务执行,成功 ok、失败 error
// + 详情,审计 action mysql_insert_rows,target 为 db.table;详情只含错误文本,
// 绝不携带插入值与语句文本。
func TestMysqlInsertRowsAppAudited(t *testing.T) {
	conn := &appDdlConn{respond: insertAppRespond}
	app, connID := newMysqlDdlApp(t, conn)
	res, err := app.MysqlInsertRows(service.MysqlInsertRowsRequest{
		ConnectionID: connID, Database: "app", Table: "users",
		Columns: []string{"id", "name"},
		Rows:    [][]*string{{strPtrOf("1"), strPtrOf("alice")}, {nil, strPtrOf("bob")}},
	})
	if err != nil {
		t.Fatalf("MysqlInsertRows: %v", err)
	}
	if res.InsertedRows != 2 {
		t.Fatalf("inserted_rows = %d, want 2", res.InsertedRows)
	}
	if len(conn.execs) != 2 || !strings.HasPrefix(conn.execs[0], "INSERT INTO `app`.`users`") {
		t.Fatalf("unexpected execs: %+v", conn.execs)
	}
	if len(conn.txs) != 1 || !conn.txs[0].committed {
		t.Fatalf("insert must run in one committed transaction: %+v", conn.txs)
	}
	list, err := app.ListAudit(10)
	if err != nil {
		t.Fatalf("ListAudit: %v", err)
	}
	if list[0].Action != "mysql_insert_rows" || list[0].Target != "app.users" ||
		list[0].Result != "ok" || list[0].ConnectionID != connID {
		t.Fatalf("unexpected audit: %+v", list[0])
	}

	// 失败也要落审计(错误详情透出),且详情不携带插入值与语句文本。
	failConn := &appDdlConn{execErr: errors.New("boom"), respond: insertAppRespond}
	failApp, failID := newMysqlDdlApp(t, failConn)
	_, err = failApp.MysqlInsertRows(service.MysqlInsertRowsRequest{
		ConnectionID: failID, Database: "app", Table: "users",
		Columns: []string{"id", "name"},
		Rows:    [][]*string{{strPtrOf("1"), strPtrOf("alice")}},
	})
	if err == nil {
		t.Fatal("insert failure must surface")
	}
	list, err = failApp.ListAudit(10)
	if err != nil {
		t.Fatalf("ListAudit: %v", err)
	}
	if list[0].Action != "mysql_insert_rows" || list[0].Result != "error" || list[0].Detail == "" {
		t.Fatalf("failed insert must be audited: %+v", list[0])
	}
	if strings.Contains(list[0].Detail, "alice") || strings.Contains(list[0].Detail, "INSERT INTO") {
		t.Fatalf("audit detail must not carry inserted values or statement text: %+v", list[0])
	}
}

// TestMysqlDeleteRowsAppAudited 批量删除绑定:单事务逐行参数化执行,审计
// action mysql_delete_rows,target 为 db.table;详情只含错误文本,绝不携带
// 主键定位值与语句文本。
func TestMysqlDeleteRowsAppAudited(t *testing.T) {
	conn := &appDdlConn{respond: pkOnlyRespond}
	app, connID := newMysqlDdlApp(t, conn)
	res, err := app.MysqlDeleteRows(service.MysqlDeleteRowsRequest{
		ConnectionID: connID, Database: "app", Table: "users",
		Wheres: [][]model.MysqlCellValue{
			{{Column: "id", Value: strPtrOf("row-42")}},
			{{Column: "id", Value: strPtrOf("row-43")}},
		},
	})
	if err != nil {
		t.Fatalf("MysqlDeleteRows: %v", err)
	}
	if res.DeletedRows != 2 {
		t.Fatalf("deleted_rows = %d, want 2", res.DeletedRows)
	}
	want := "DELETE FROM `app`.`users` WHERE `id` = ?"
	if len(conn.execs) != 2 || conn.execs[0] != want || conn.execs[1] != want {
		t.Fatalf("unexpected execs: %+v", conn.execs)
	}
	if len(conn.txs) != 1 || !conn.txs[0].committed {
		t.Fatalf("delete must run in one committed transaction: %+v", conn.txs)
	}
	list, err := app.ListAudit(10)
	if err != nil {
		t.Fatalf("ListAudit: %v", err)
	}
	if list[0].Action != "mysql_delete_rows" || list[0].Target != "app.users" ||
		list[0].Result != "ok" || list[0].ConnectionID != connID {
		t.Fatalf("unexpected audit: %+v", list[0])
	}

	// 失败也要落审计(错误详情透出),且详情不携带定位值。
	failConn := &appDdlConn{execErr: errors.New("boom"), respond: pkOnlyRespond}
	failApp, failID := newMysqlDdlApp(t, failConn)
	_, err = failApp.MysqlDeleteRows(service.MysqlDeleteRowsRequest{
		ConnectionID: failID, Database: "app", Table: "users",
		Wheres: [][]model.MysqlCellValue{{{Column: "id", Value: strPtrOf("row-42")}}},
	})
	if err == nil {
		t.Fatal("delete failure must surface")
	}
	list, err = failApp.ListAudit(10)
	if err != nil {
		t.Fatalf("ListAudit: %v", err)
	}
	if list[0].Action != "mysql_delete_rows" || list[0].Result != "error" || list[0].Detail == "" {
		t.Fatalf("failed delete must be audited: %+v", list[0])
	}
	if strings.Contains(list[0].Detail, "row-42") || strings.Contains(list[0].Detail, "DELETE") {
		t.Fatalf("audit detail must not carry where values or statement text: %+v", list[0])
	}
}
