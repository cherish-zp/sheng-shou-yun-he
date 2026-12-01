package kafka

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"testing"
	"time"

	"github.com/twmb/franz-go/pkg/kerr"
)

// --- 删除 Topic 超时竞态回归(admin.go) ---

func TestDeleteTopicsDeadlineExceedsBrokerBudget(t *testing.T) {
	// 回归:kadm 给 broker 发的 TimeoutMillis 默认 15s(kadm.NewClient 内置,
	// 见 kadm 源码注释「15s timeout default」)。删除大 topic/控制器繁忙时,
	// 服务端会持有请求直到自身预算耗尽;客户端 ctx 预算必须严格大于服务端
	// 预算,否则客户端先于响应到点,报「context deadline exceeded」——而
	// 实际删除结果未知(曾以 15s vs 15s 竞态在线上必现)。
	if deleteTopicsDeadline <= 15*time.Second {
		t.Fatalf("client deadline %v must strictly exceed kadm broker-side TimeoutMillis (15s)", deleteTopicsDeadline)
	}
}

func TestDecorateDeleteDeadlineAddsRefreshHint(t *testing.T) {
	// 超时族错误必须带中文自助提示:结果未知,刷新列表确认而非盲目重试。
	err := decorateDeleteTimeout(fmt.Errorf("delete topic: %w", context.DeadlineExceeded))
	for _, want := range []string{"服务端", "刷新"} {
		if !strings.Contains(err.Error(), want) {
			t.Fatalf("deadline error must mention %q, got %v", want, err)
		}
	}
	// errors.Is 链必须保留:调用方仍可判定是超时。
	if !errors.Is(err, context.DeadlineExceeded) {
		t.Fatal("context.DeadlineExceeded must stay in the wrap chain")
	}
}

func TestDecorateDeleteTimeoutKerrRequestTimedOut(t *testing.T) {
	// broker 侧 REQUEST_TIMED_OUT(删除未在 TimeoutMillis 内完成)同样是
	// 「结果未知」,需要同款提示。
	err := decorateDeleteTimeout(kerr.RequestTimedOut)
	if !strings.Contains(err.Error(), "刷新") {
		t.Fatalf("REQUEST_TIMED_OUT must carry refresh hint, got %v", err)
	}
}

func TestDecorateDeleteTimeoutLeavesOtherErrorsAlone(t *testing.T) {
	// 普通业务错误与用户主动取消(context.Canceled)不得被误标为服务端超时。
	for _, err := range []error{
		errors.New("UNKNOWN_TOPIC_OR_PARTITION"),
		context.Canceled,
		fmt.Errorf("delete topic: %w", errors.New("connection refused")),
	} {
		got := decorateDeleteTimeout(err)
		if got.Error() != err.Error() {
			t.Fatalf("error %q must pass through unchanged, got %q", err, got)
		}
	}
}
