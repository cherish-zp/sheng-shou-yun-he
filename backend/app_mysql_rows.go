// MySQL/TiDB 数据网格批量写入绑定:「新增行」与「批量删除行」。方法保持薄:
// 委托 service 层。两者都是危险操作,分别落审计 action mysql_insert_rows /
// mysql_delete_rows,target 为 db.table(与单行删除/drop/truncate 同风格);
// 审计详情只含错误文本(仅引用列名,不含插入值或主键定位值),语句文本与
// 值绝不入审计。
package backend

import (
	"sheng-shou-yun-he/backend/internal/service"
)

// MysqlInsertRows 批量插入(危险操作,审计 action mysql_insert_rows,target
// 为 db.table)。
func (a *App) MysqlInsertRows(req service.MysqlInsertRowsRequest) (service.MysqlInsertRowsResult, error) {
	ctx, cancel := a.newContext()
	defer cancel()
	res, err := a.svc.MysqlInsertRows(ctx, req)
	a.audit(req.ConnectionID, "mysql_insert_rows", req.Database+"."+req.Table, auditResult(err), auditDetail(err))
	return res, err
}

// MysqlDeleteRows 批量删除(危险操作,审计 action mysql_delete_rows,target
// 为 db.table)。
func (a *App) MysqlDeleteRows(req service.MysqlDeleteRowsRequest) (service.MysqlDeleteRowsResult, error) {
	ctx, cancel := a.newContext()
	defer cancel()
	res, err := a.svc.MysqlDeleteRows(ctx, req)
	a.audit(req.ConnectionID, "mysql_delete_rows", req.Database+"."+req.Table, auditResult(err), auditDetail(err))
	return res, err
}
