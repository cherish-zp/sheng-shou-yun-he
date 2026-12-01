package kafka

import (
	"fmt"
	"strings"

	"github.com/twmb/franz-go/pkg/kgo"
)

// producerCompressionPreference 生产客户端默认压缩偏好：不压缩（用户定案）。
// 主客户端显式声明 none；压缩仅按次经 UI 下拉框选择后走 per-codec 生产
// 客户端（见 producerFor）。单独提取为可比较值供契约测试锁定。
func producerCompressionPreference() []kgo.CompressionCodec {
	return []kgo.CompressionCodec{kgo.NoCompression()}
}

// parseCompressionCodec 把下拉框取值解析为 kgo 压缩 codec：空 / none = 不
// 压缩；snappy / gzip / lz4 / zstd 按名选择；未知值报中文错误并列出合法项。
func parseCompressionCodec(name string) (kgo.CompressionCodec, error) {
	switch strings.ToLower(strings.TrimSpace(name)) {
	case "", "none":
		return kgo.NoCompression(), nil
	case "snappy":
		return kgo.SnappyCompression(), nil
	case "gzip":
		return kgo.GzipCompression(), nil
	case "lz4":
		return kgo.Lz4Compression(), nil
	case "zstd":
		return kgo.ZstdCompression(), nil
	default:
		return kgo.CompressionCodec{}, fmt.Errorf("不支持的压缩格式 %q（可选 none / snappy / gzip / lz4 / zstd）", name)
	}
}

// producerFor 返回指定压缩格式的生产客户端：none 复用主客户端（零额外连
// 接）；其余格式按名惰性建独立 kgo 客户端（复用连接的全部 opts，仅覆盖压
// 缩偏好），同格式复用、随主客户端 Close 一并关闭——franz-go 的压缩是客
// 户端级配置，按次选择只能以独立客户端承载，而 UI 发送是低频动作，缓存
// 后无重复握手成本。
func (c *Client) producerFor(compression string) (*kgo.Client, error) {
	codec, err := parseCompressionCodec(compression)
	if err != nil {
		return nil, err
	}
	if codec == kgo.NoCompression() {
		return c.kcl, nil
	}
	key := strings.ToLower(strings.TrimSpace(compression))
	c.producersMu.Lock()
	defer c.producersMu.Unlock()
	if c.compressionProducers == nil {
		c.compressionProducers = make(map[string]*kgo.Client)
	}
	if cl, ok := c.compressionProducers[key]; ok {
		return cl, nil
	}
	opts := make([]kgo.Opt, len(c.opts), len(c.opts)+1)
	copy(opts, c.opts)
	opts = append(opts, kgo.ProducerBatchCompression(codec))
	cl, err := kgo.NewClient(opts...)
	if err != nil {
		return nil, fmt.Errorf("create %s producer: %w", key, err)
	}
	c.compressionProducers[key] = cl
	return cl, nil
}

// closeCompressionProducers 关闭全部 per-codec 生产客户端（随主 Close 调用）。
func (c *Client) closeCompressionProducers() {
	c.producersMu.Lock()
	defer c.producersMu.Unlock()
	for _, cl := range c.compressionProducers {
		cl.Close()
	}
	c.compressionProducers = nil
}
