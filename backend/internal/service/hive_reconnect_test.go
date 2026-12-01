package service

import (
	"context"
	"errors"
	"strings"
	"testing"

	"github.com/beltran/gohive"

	"sheng-shou-yun-he/backend/internal/model"
)

// --- Hive 长会话断线自动重连(broken pipe / EOF / connection reset) ---

// brokenPipeErr 复刻线上报错原文:闲置会话被防火墙/VPN 断开后写入触发。
var brokenPipeErr = errors.New("write tcp 198.18.0.1:57336->10.128.13.229:10000: write: broken pipe")

// newHealableHiveClient 构造「首连接失败一次、注入新连接即恢复」的客户端:
// redial 在持有 mu 期间被调用,故测试内直接换绑 conn(不再加锁)。
func newHealableHiveClient(t *testing.T, first *fakeHiveConn) (*HiveClient, *fakeHiveConn, *int) {
	t.Helper()
	next := &fakeHiveConn{}
	redials := 0
	client := NewHiveClientWithConn(first, "dw")
	client.redial = func() error {
		redials++
		client.conn = next
		return nil
	}
	return client, next, &redials
}

func TestIsDeadConnErrorDetectsPeerClosed(t *testing.T) {
	dead := []string{
		"write tcp 198.18.0.1:57336->10.128.13.229:10000: write: broken pipe",
		"read tcp 10.0.0.1:1->10.0.0.2:2: read: connection reset by peer",
		"use of closed network connection",
		"unexpected EOF",
	}
	for _, msg := range dead {
		if !isDeadConnError(errors.New(msg)) {
			t.Fatalf("%q must be treated as dead connection", msg)
		}
	}
	// 真实业务错误不得被误判为断线(否则会无谓重连并吞掉错误语义)。
	for _, msg := range []string{"Table not found", "SemanticException: Invalid table alias"} {
		if isDeadConnError(errors.New(msg)) {
			t.Fatalf("%q must not be treated as dead connection", msg)
		}
	}
	if isDeadConnError(nil) {
		t.Fatal("nil error is not a dead connection")
	}
}

func TestHiveUseDBRetriesAfterBrokenPipe(t *testing.T) {
	// 线上场景:切换数据库时旧会话已断,报 use database: ... broken pipe。
	// USE 尚未产生业务副作用,必须自动重拨并重试一次,用户无感。
	ctx := context.Background()
	first := &fakeHiveConn{}
	first.onExec = func(string) error {
		if len(first.execs) == 1 {
			return brokenPipeErr
		}
		return nil
	}
	client, next, redials := newHealableHiveClient(t, first)

	if err := client.useDB(ctx, "dw"); err != nil {
		t.Fatalf("USE must transparently retry after broken pipe: %v", err)
	}
	if *redials != 1 {
		t.Fatalf("expected exactly 1 redial, got %d", *redials)
	}
	if len(next.execs) != 1 || !strings.HasPrefix(next.execs[0], "USE ") {
		t.Fatalf("retry must re-issue USE on the new connection, got %v", next.execs)
	}
	if client.currentDB != "dw" {
		t.Fatalf("currentDB must be tracked for later redials, got %q", client.currentDB)
	}
}

func TestHiveQueryRetriesAfterBrokenPipe(t *testing.T) {
	// 读路径(broken pipe 发生在 Query 时)必须透明重试:读无副作用。
	ctx := context.Background()
	first := &fakeHiveConn{}
	first.onQuery = func(string) (HiveRows, error) {
		if len(first.queries) == 1 {
			return nil, brokenPipeErr
		}
		return nil, nil
	}
	next := &fakeHiveConn{onQuery: func(string) (HiveRows, error) {
		return &fakeHiveRows{cols: []model.HiveColumn{{Name: "database_name", Type: "string"}},
			rows: [][]*string{{sp("default")}, {sp("dw")}}}, nil
	}}
	client := NewHiveClientWithConn(first, "dw")
	redials := 0
	client.redial = func() error { redials++; client.conn = next; return nil }

	names, err := client.Databases(ctx)
	if err != nil {
		t.Fatalf("Databases must retry after broken pipe: %v", err)
	}
	if len(names) != 2 || names[1] != "dw" {
		t.Fatalf("retried query must return fresh rows, got %v", names)
	}
	if redials != 1 {
		t.Fatalf("expected exactly 1 redial, got %d", redials)
	}
	if len(next.queries) != 1 || next.queries[0] != "SHOW DATABASES" {
		t.Fatalf("retry must re-issue the same query, got %v", next.queries)
	}
}

func TestHiveExecHealsWithoutReplaying(t *testing.T) {
	// 写路径:broken pipe 时语句可能已到达服务端,绝不能自动重发(重复执行
	// 风险);重拨 heal 连接后提示用户重新执行,且语句只执行一次。
	ctx := context.Background()
	first := &fakeHiveConn{onExec: func(string) error { return brokenPipeErr }}
	client, next, redials := newHealableHiveClient(t, first)

	res, err := client.Execute(ctx, "", "INSERT INTO t VALUES (1)", 0, 0)
	if err != nil {
		t.Fatalf("Execute must not surface transport error as call failure: %v", err)
	}
	if len(res) != 1 || res[0].Error == "" {
		t.Fatalf("statement must carry the heal error, got %+v", res)
	}
	if !strings.Contains(res[0].Error, "broken pipe") || !strings.Contains(res[0].Error, "请重新执行该操作") {
		t.Fatalf("error must explain the conn was healed and needs re-run, got %q", res[0].Error)
	}
	if len(first.execs) != 1 {
		t.Fatalf("write statement must run exactly once on the dead conn, got %d", len(first.execs))
	}
	if len(next.execs) != 0 {
		t.Fatalf("write statement must not be replayed on the new conn, got %v", next.execs)
	}
	if *redials != 1 {
		t.Fatalf("expected 1 redial after broken pipe, got %d", *redials)
	}
}

func TestHiveReconnectFailureMergesCause(t *testing.T) {
	// 重拨失败时保留原始断线错误并附带重连原因,便于用户判断是网络还是配置。
	ctx := context.Background()
	first := &fakeHiveConn{onQuery: func(string) (HiveRows, error) { return nil, brokenPipeErr }}
	client := NewHiveClientWithConn(first, "dw")
	client.redial = func() error { return errors.New("dial tcp: connection refused") }

	_, err := client.Databases(ctx)
	if err == nil {
		t.Fatal("redial failure must surface")
	}
	for _, want := range []string{"broken pipe", "自动重连失败", "connection refused"} {
		if !strings.Contains(err.Error(), want) {
			t.Fatalf("error must mention %q, got %v", want, err)
		}
	}
}

func TestHiveExecuteReplaysReadWhenFetchBreaks(t *testing.T) {
	// 大结果集取行途中断线(第一行成功、第二行 broken pipe):整条读语句
	// 必须在新连接上重放,返回完整结果(读无副作用,重放安全)。
	ctx := context.Background()
	attempts := 0
	first := &fakeHiveConn{onQuery: func(string) (HiveRows, error) {
		attempts++
		if attempts == 1 {
			return &fakeHiveRows{
				cols: []model.HiveColumn{{Name: "x", Type: "string"}},
				rows: [][]*string{{sp("a")}},
				err:  brokenPipeErr,
			}, nil
		}
		return nil, errors.New("attempt 2 must go to the new connection")
	}}
	next := &fakeHiveConn{onQuery: func(string) (HiveRows, error) {
		return &fakeHiveRows{cols: []model.HiveColumn{{Name: "x", Type: "string"}},
			rows: [][]*string{{sp("a")}, {sp("b")}}}, nil
	}}
	client := NewHiveClientWithConn(first, "dw")
	redials := 0
	client.redial = func() error { redials++; client.conn = next; return nil }

	res, err := client.Execute(ctx, "", "SELECT * FROM t", 0, 0)
	if err != nil {
		t.Fatalf("Execute must recover from mid-fetch broken pipe: %v", err)
	}
	if len(res) != 1 || res[0].Error != "" {
		t.Fatalf("statement must succeed after replay, got %+v", res)
	}
	if len(res[0].Rows) != 2 || len(res[0].Rows[1]) != 1 || *res[0].Rows[1][0] != "b" {
		t.Fatalf("replayed query must return full rows, got %+v", res[0].Rows)
	}
	if redials != 1 {
		t.Fatalf("expected exactly 1 redial after mid-fetch break, got %d", redials)
	}
	if len(next.queries) != 1 {
		t.Fatalf("read statement must be replayed once on the new conn, got %v", next.queries)
	}
}

func TestHiveNewClientStoresConfigForRedial(t *testing.T) {
	// 回归:NewHiveClient 若漏存 cfg,生产路径 reconnect() 拿空配置拨号必失败。
	calls := stubGohiveConnect(t, map[string]error{}, &gohive.Connection{})
	cfg := model.HiveConfig{Host: "10.128.13.229", Port: 10000, Database: "dw", AuthMode: model.HiveAuthNoSASL}

	client, err := NewHiveClient(cfg)
	if err != nil {
		t.Fatalf("NewHiveClient: %v", err)
	}
	if len(*calls) != 1 {
		t.Fatalf("expected 1 dial, got %d", len(*calls))
	}
	if client.cfg.Host != cfg.Host || client.cfg.Port != cfg.Port || client.cfg.Database != cfg.Database {
		t.Fatalf("client must retain dial config for reconnect, got %+v", client.cfg)
	}
}
