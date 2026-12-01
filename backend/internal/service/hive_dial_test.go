package service

import (
	"errors"
	"os/user"
	"strings"
	"testing"

	"github.com/beltran/gohive"

	"sheng-shou-yun-he/backend/internal/model"
)

// --- dialHive 连接参数与 EOF 降级阶梯(注入 gohiveConnect 离线断言) ---

type hiveConnectCall struct {
	host string
	port int
	auth string
	conf *gohive.ConnectConfiguration
}

// stubGohiveConnect 替换 gohiveConnect:按 auth 序列逐次返回结果,
// 记录全部调用供断言。EOF 次数 = 调用时返回 EOF 的次数。
func stubGohiveConnect(t *testing.T, responses map[string]error, finalConn *gohive.Connection) *[]hiveConnectCall {
	t.Helper()
	calls := &[]hiveConnectCall{}
	orig := gohiveConnect
	gohiveConnect = func(host string, port int, auth string, conf *gohive.ConnectConfiguration) (*gohive.Connection, error) {
		*calls = append(*calls, hiveConnectCall{host: host, port: port, auth: auth, conf: conf})
		if err, ok := responses[auth]; ok {
			return nil, err
		}
		return finalConn, nil
	}
	t.Cleanup(func() { gohiveConnect = orig })
	return calls
}

func TestDialHiveNoSASLEOFFallsBackToSASLPlain(t *testing.T) {
	// 回归:无认证集群实际是「SASL PLAIN 任意用户名」,裸 NOSASL 连接被
	// 服务端断开报 EOF——必须自动降级 SASL PLAIN 重试,重试用非空用户名。
	calls := stubGohiveConnect(t, map[string]error{
		"NOSASL": errors.New("Error opening session: EOF"),
	}, &gohive.Connection{})
	cfg := model.HiveConfig{Host: "172.31.38.131", Port: 10000, AuthMode: model.HiveAuthNoSASL}

	conn, err := dialHive(cfg)
	if err != nil {
		t.Fatalf("EOF fallback must succeed via SASL PLAIN: %v", err)
	}
	if conn == nil {
		t.Fatal("conn must be returned")
	}
	if len(*calls) != 2 {
		t.Fatalf("expected NOSASL then NONE retry, got %d calls", len(*calls))
	}
	if (*calls)[0].auth != "NOSASL" || (*calls)[1].auth != "NONE" {
		t.Fatalf("ladder must be NOSASL→NONE, got %s → %s", (*calls)[0].auth, (*calls)[1].auth)
	}
	// 重试必须带非空用户名(缺省回退系统用户名),否则 SASL PLAIN 依旧被拒。
	if u := (*calls)[1].conf.Username; u == "" {
		t.Fatal("retry must carry a non-empty username")
	} else if cur, _ := user.Current(); cur != nil && u != cur.Username {
		t.Fatalf("username fallback should be the OS user %q, got %q", cur.Username, u)
	}
}

func TestDialHiveNoSASLEOFBothAttemptsFailWithHint(t *testing.T) {
	// 两步都被断开:报错必须包含诊断提示(传输方式/LDAP),方便用户自助切换。
	stubGohiveConnect(t, map[string]error{
		"NOSASL": errors.New("EOF"),
		"NONE":   errors.New("EOF"),
	}, nil)
	cfg := model.HiveConfig{Host: "h", Port: 10000, AuthMode: model.HiveAuthNoSASL}

	_, err := dialHive(cfg)
	if err == nil {
		t.Fatal("both attempts failed, error expected")
	}
	for _, want := range []string{"NOSASL", "HTTP", "LDAP"} {
		if !strings.Contains(err.Error(), want) {
			t.Fatalf("error must mention %q for self-service diagnosis, got %v", want, err)
		}
	}
}

func TestDialHiveHTTPTransportMapsNoSASLToNone(t *testing.T) {
	// http 传输没有 NOSASL 形态(gohive 仅 NONE/KERBEROS):无认证+http 必须
	// 直接按 SASL PLAIN(NONE) 走,且 TransportMode 逐字传 http。
	calls := stubGohiveConnect(t, map[string]error{}, &gohive.Connection{})
	cfg := model.HiveConfig{Host: "h", Port: 10000, AuthMode: model.HiveAuthNoSASL, Transport: model.HiveTransportHTTP}

	if _, err := dialHive(cfg); err != nil {
		t.Fatalf("dialHive: %v", err)
	}
	if len(*calls) != 1 {
		t.Fatalf("expected exactly 1 call, got %d", len(*calls))
	}
	if (*calls)[0].auth != "NONE" {
		t.Fatalf("http+noauth must use SASL PLAIN(NONE), got %q", (*calls)[0].auth)
	}
	if (*calls)[0].conf.TransportMode != "http" {
		t.Fatalf("TransportMode must be http, got %q", (*calls)[0].conf.TransportMode)
	}
}

func TestDialHiveLDAPPassesCredentials(t *testing.T) {
	calls := stubGohiveConnect(t, map[string]error{}, &gohive.Connection{})
	cfg := model.HiveConfig{Host: "h", Port: 10000, AuthMode: model.HiveAuthLDAP, Username: "u", Password: "p"}

	if _, err := dialHive(cfg); err != nil {
		t.Fatalf("dialHive: %v", err)
	}
	c := (*calls)[0]
	if c.auth != "LDAP" || c.conf.Username != "u" || c.conf.Password != "p" {
		t.Fatalf("ldap credentials must pass through, got %+v", c)
	}
}
