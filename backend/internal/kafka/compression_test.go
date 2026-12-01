package kafka

import (
	"context"
	"strings"
	"testing"
	"time"

	"github.com/twmb/franz-go/pkg/kgo"

	"sheng-shou-yun-he/backend/internal/model"
)

// —— 生产压缩：默认不压缩，按次可选（snappy/gzip/lz4/zstd） ——

// TestProducerCompressionPreferenceIsNone 锁定默认契约：发送消息默认不压缩
// （用户定案）。主客户端显式声明 none；压缩仅按次经下拉框选择后走
// per-codec 生产客户端（见 producerFor）。
func TestProducerCompressionPreferenceIsNone(t *testing.T) {
	got := producerCompressionPreference()
	if len(got) != 1 || got[0] != kgo.NoCompression() {
		t.Fatalf("默认压缩偏好应为 none，实际 %v", got)
	}
}

// TestParseCompressionCodec 表驱动锁定下拉框取值 → codec 映射。
func TestParseCompressionCodec(t *testing.T) {
	cases := []struct {
		name string
		want kgo.CompressionCodec
	}{
		{"", kgo.NoCompression()},
		{"none", kgo.NoCompression()},
		{"NONE", kgo.NoCompression()},
		{"snappy", kgo.SnappyCompression()},
		{"gzip", kgo.GzipCompression()},
		{"lz4", kgo.Lz4Compression()},
		{"zstd", kgo.ZstdCompression()},
	}
	for _, c := range cases {
		got, err := parseCompressionCodec(c.name)
		if err != nil {
			t.Fatalf("parseCompressionCodec(%q): %v", c.name, err)
		}
		if got != c.want {
			t.Fatalf("parseCompressionCodec(%q) = %v, want %v", c.name, got, c.want)
		}
	}
}

func TestParseCompressionCodecRejectsUnknown(t *testing.T) {
	_, err := parseCompressionCodec("brotli")
	if err == nil {
		t.Fatal("未知压缩格式必须报错")
	}
	for _, want := range []string{"不支持的压缩格式", "snappy", "gzip", "lz4", "zstd"} {
		if !strings.Contains(err.Error(), want) {
			t.Fatalf("错误需含 %q 便于自助选择，实际 %v", want, err)
		}
	}
}

// TestProduceUsesCompressionProducer kfake 集成：选择 snappy 时消息正常生产
// 且可回读（压缩链路端到端可用）；不选（none）走主客户端。
func TestProduceUsesCompressionProducer(t *testing.T) {
	c := newCluster(t, 1, "t1")
	cl := newKafkaClient(t, c)
	ctx := context.Background()

	if err := cl.ProduceMessage(ctx, "t1", -1, nil, []byte("plain"), "none"); err != nil {
		t.Fatalf("none 生产: %v", err)
	}
	if err := cl.ProduceMessage(ctx, "t1", -1, nil, []byte("zipped"), "snappy"); err != nil {
		t.Fatalf("snappy 生产: %v", err)
	}
	msgs, err := cl.fetchAll(t, "t1", 2)
	if err != nil {
		t.Fatalf("fetch: %v", err)
	}
	if len(msgs) != 2 {
		t.Fatalf("应回读 2 条，实际 %d", len(msgs))
	}
}

// TestCompressionProducerCached 锁定缓存契约：同 codec 复用同一生产客户端，
// none 永远走主客户端不建子客户端。
func TestCompressionProducerCached(t *testing.T) {
	c := newCluster(t, 1, "t1")
	cl := newKafkaClient(t, c)

	first, err := cl.producerFor("snappy")
	if err != nil {
		t.Fatalf("producerFor: %v", err)
	}
	second, err := cl.producerFor("snappy")
	if err != nil {
		t.Fatalf("producerFor 再次: %v", err)
	}
	if first != second {
		t.Fatal("同 codec 必须复用同一生产客户端")
	}
	plain, err := cl.producerFor("none")
	if err != nil {
		t.Fatalf("producerFor(none): %v", err)
	}
	if plain != cl.kcl {
		t.Fatal("none 必须走主客户端，不得创建子客户端")
	}
}

// TestCompressionProducersClosedWithClient 锁定关闭联动：主客户端 Close 时
// 全部 per-codec 生产客户端一并关闭（不得泄漏连接）。kgo.Client 关闭后
// Ping 报错——以此断言子客户端已关闭。
func TestCompressionProducersClosedWithClient(t *testing.T) {
	c := newCluster(t, 1, "t1")
	cl := newKafkaClient(t, c)
	p, err := cl.producerFor("snappy")
	if err != nil {
		t.Fatalf("producerFor: %v", err)
	}
	if err := cl.Close(); err != nil {
		t.Fatalf("Close: %v", err)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	if err := p.Ping(ctx); err == nil {
		t.Fatal("主客户端关闭后，子生产客户端必须一并关闭")
	}
}

// fetchAll 从 topic 读取全部消息（压缩回读测试辅助）。
func (cl *Client) fetchAll(t *testing.T, topic string, limit int) ([]*model.Message, error) {
	t.Helper()
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	partitions, err := cl.listPartitions(ctx, topic)
	if err != nil {
		return nil, err
	}
	offsets := make(map[int32]kgo.Offset, len(partitions))
	for _, p := range partitions {
		offsets[p] = kgo.NewOffset().AtStart()
	}
	return cl.fetch(ctx, topic, offsets, limit)
}
