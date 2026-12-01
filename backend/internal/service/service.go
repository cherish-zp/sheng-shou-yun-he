package service

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"sync"

	"github.com/google/uuid"

	"sheng-shou-yun-he/backend/internal/model"
	"sheng-shou-yun-he/backend/internal/store"
)

// Service coordinates persistence, the connection pool and the Kafka client
// factory. It is the single entry point used by the Wails app layer.
type Service struct {
	store   *store.Store
	pool    *Pool
	factory ClientFactory
	// buildMu/builds 冷建单飞:同一连接的冷建并发只执行一次(见 connectOnce)。
	buildMu sync.Mutex
	builds  map[string]*connectFlight
	// mysqlExportClientBuilder 为表导出构建独立专用 MySQL/TiDB 客户端,
	// 使导出不与池内客户端共享生命周期(导出期间断开/编辑/删除连接互不影响)。
	// nil 时退回 buildMysqlClient;测试经 SetMysqlExportClientBuilderForTest 注入。
	mysqlExportClientBuilder func(*model.Connection) (*MysqlClient, error)
}

// NewService builds a Service around the given store and client factory.
func NewService(st *store.Store, factory ClientFactory) *Service {
	return &Service{store: st, pool: NewPool(), factory: factory}
}

// CreateConnection validates and persists a connection definition.
func (s *Service) CreateConnection(ctx context.Context, c *model.Connection) (*model.Connection, error) {
	if err := c.Validate(); err != nil {
		return nil, err
	}
	if c.ID == "" {
		c.ID = uuid.NewString()
	}
	if err := s.store.CreateConnection(c); err != nil {
		return nil, fmt.Errorf("save connection: %w", err)
	}
	return c, nil
}

// UpdateConnection validates and overwrites an existing connection definition,
// keeping its id and created_at while the store refreshes updated_at. The
// pooled client still holds the old config, so it is evicted and closed: the
// next operation reconnects with the edited settings.
//
// 编辑「留空=不变」:App 层回传前端的凭据已脱敏(maskConnectionSecrets),
// 前端把密码留空表示沿用原值——落库前用已存配置回填空敏感字段。连接不
// 存在时 GetConnection 报错,跳过回填(落库时同样报 not found)。
func (s *Service) UpdateConnection(ctx context.Context, c *model.Connection) error {
	if err := c.Validate(); err != nil {
		return err
	}
	if old, err := s.store.GetConnection(c.ID); err == nil {
		c.Config = RestoreSecrets(old.Type, old.Config, c.Config)
	}
	if err := s.store.UpdateConnection(c); err != nil {
		return fmt.Errorf("update connection: %w", err)
	}
	if ds, err := s.pool.Remove(c.ID); err == nil {
		_ = ds.Close()
	}
	return nil
}

// RestoreSecrets 用 prev 回填 next 中留空的敏感凭据字段,返回回填后的
// config JSON(纯函数:入参不修改,next 优先)。回填规则:
//   - 字段在 next 中缺失(如 redis/clickhouse 空密码省略键)或为空串,且
//     prev 中有非空值 → 回填 prev 值;
//   - next 中已有非空值 → 保留;
//   - prev 缺失或对应值为空 → 保持 next 原样。
//
// 敏感字段清单与 store 落盘加密、App 层 maskConnectionSecrets 的脱敏一致:
// kafka 为 sasl.password;redis/clickhouse/mysql/tidb/postgres/hive 为
// password;es 为 password + api_key;mysql/tidb/redis 另有 ssh 子对象的
// password/private_key/passphrase 三字段。任一 config 不是 JSON 对象时原样
// 返回 next。CreateConnection 不调用本函数(新建空密码就是空密码)。
func RestoreSecrets(connType model.ConnectionType, prev, next json.RawMessage) json.RawMessage {
	if len(prev) == 0 || len(next) == 0 {
		return next
	}
	var prevRoot, nextRoot map[string]json.RawMessage
	if err := json.Unmarshal(prev, &prevRoot); err != nil {
		return next
	}
	if err := json.Unmarshal(next, &nextRoot); err != nil {
		return next
	}
	changed := false
	restore := func(dst, src map[string]json.RawMessage, key string) {
		srcRaw, ok := src[key]
		if !ok {
			return
		}
		var srcVal string
		if err := json.Unmarshal(srcRaw, &srcVal); err != nil || srcVal == "" {
			return
		}
		if cur, ok := dst[key]; ok {
			var curVal string
			if err := json.Unmarshal(cur, &curVal); err == nil && curVal != "" {
				return
			}
		}
		dst[key] = srcRaw
		changed = true
	}
	switch connType {
	case model.ConnectionTypeKafka:
		// kafka 的凭据嵌在 sasl 子对象里;next 未启用 SASL(无 sasl 键)或
		// prev 无 sasl 时不回填。
		saslRaw, ok := nextRoot["sasl"]
		if !ok {
			break
		}
		var nextSasl map[string]json.RawMessage
		if json.Unmarshal(saslRaw, &nextSasl) != nil {
			break
		}
		prevSaslRaw, ok := prevRoot["sasl"]
		if !ok {
			break
		}
		var prevSasl map[string]json.RawMessage
		if json.Unmarshal(prevSaslRaw, &prevSasl) != nil {
			break
		}
		restore(nextSasl, prevSasl, "password")
		nextRoot["sasl"] = model.MustConfigJSON(nextSasl)
	default:
		restore(nextRoot, prevRoot, "password")
		if connType == model.ConnectionTypeES {
			restore(nextRoot, prevRoot, "api_key")
		}
		// SSH 隧道凭据(mysql/tidb/redis 的 ssh 子对象):编辑时留空的
		// 密码/私钥/私钥口令同样按「留空=不变」回填。next 无 ssh 键(未
		// 配置隧道或本轮关闭)时不动,prev 的隧道凭据不会被复活。
		if sshRaw, ok := nextRoot["ssh"]; ok {
			var nextSSH map[string]json.RawMessage
			if json.Unmarshal(sshRaw, &nextSSH) == nil {
				if prevSSHRaw, ok := prevRoot["ssh"]; ok {
					var prevSSH map[string]json.RawMessage
					if json.Unmarshal(prevSSHRaw, &prevSSH) == nil {
						restore(nextSSH, prevSSH, "password")
						restore(nextSSH, prevSSH, "private_key")
						restore(nextSSH, prevSSH, "passphrase")
						nextRoot["ssh"] = model.MustConfigJSON(nextSSH)
					}
				}
			}
		}
	}
	if !changed {
		return next
	}
	return model.MustConfigJSON(nextRoot)
}

// ListConnections returns every stored connection definition.
func (s *Service) ListConnections(ctx context.Context) ([]*model.Connection, error) {
	return s.store.ListConnections()
}

// ReorderConnections 按前端提交的完整有序 id 列表持久化连接顺序。
func (s *Service) ReorderConnections(ctx context.Context, ids []string) error {
	return s.store.ReorderConnections(ids)
}

// GetConnection returns a single stored connection definition.
func (s *Service) GetConnection(ctx context.Context, id string) (*model.Connection, error) {
	return s.store.GetConnection(id)
}

// RecordAudit persists an audit entry for a dangerous operation. It is a pure
// store delegation and never touches the Kafka cluster.
func (s *Service) RecordAudit(ctx context.Context, e *model.AuditEntry) error {
	return s.store.RecordAudit(e)
}

// ListAudit returns the most recent audit entries, newest first. A non-positive
// limit falls back to the store default (200).
func (s *Service) ListAudit(ctx context.Context, limit int) ([]*model.AuditEntry, error) {
	return s.store.ListAudit(limit)
}

// TestConnection verifies connectivity to the given config without persisting.
func (s *Service) TestConnection(ctx context.Context, cfg model.KafkaConfig) error {
	if err := cfg.Validate(); err != nil {
		return err
	}
	kds, err := s.factory.NewKafkaClient(ctx, cfg)
	if err != nil {
		return fmt.Errorf("create client: %w", err)
	}
	defer kds.Close()
	if err := kds.Connect(ctx); err != nil {
		return fmt.Errorf("connect: %w", err)
	}
	return nil
}

// connectFlight 冷建单飞的共享结果:done 关闭后 ds/err 可读。
type connectFlight struct {
	done chan struct{}
	ds   DataSource
	err  error
}

// connectOnce 保证同一连接的冷建(建客户端+探活+入池)全局只执行一次,
// 并发调用者等待并复用结果。修复「首开必现 context canceled」:树展开会
// 并发发多个首查请求,冷池下各自冷建客户端,Pool.Put 覆盖旧实例时把带
// 在途请求的前一个 Close,在途请求随即被取消;六数据源同病,统一在此收敛。
// 等待者尊重自身 ctx(等待期间调用方放弃则返回 ctx.Err,不阻塞其退出)。
func (s *Service) connectOnce(ctx context.Context, id string, build func(ctx context.Context) (DataSource, error)) (DataSource, error) {
	s.buildMu.Lock()
	if fl, ok := s.builds[id]; ok {
		s.buildMu.Unlock()
		select {
		case <-fl.done:
		case <-ctx.Done():
			return nil, ctx.Err()
		}
		return fl.ds, fl.err
	}
	fl := &connectFlight{done: make(chan struct{})}
	if s.builds == nil {
		s.builds = make(map[string]*connectFlight)
	}
	s.builds[id] = fl
	s.buildMu.Unlock()

	ds, err := build(ctx)
	fl.ds, fl.err = ds, err
	close(fl.done)

	s.buildMu.Lock()
	delete(s.builds, id)
	s.buildMu.Unlock()
	return ds, err
}

// ConnectConnection establishes a connection and registers it in the pool.
func (s *Service) ConnectConnection(ctx context.Context, id string) error {
	if _, err := s.connectOnce(ctx, id, func(ctx context.Context) (DataSource, error) {
		c, err := s.store.GetConnection(id)
		if err != nil {
			return nil, err
		}
		var ds DataSource
		switch c.Type {
		case model.ConnectionTypeRedis:
			ds, err = s.buildRedisClient(c)
		case model.ConnectionTypeClickHouse:
			ds, err = s.buildCHClient(c)
		case model.ConnectionTypeES:
			ds, err = s.buildEsClient(c)
		case model.ConnectionTypeMySQL, model.ConnectionTypeTiDB:
			ds, err = s.buildMysqlClient(c)
		case model.ConnectionTypePostgres:
			ds, err = s.buildPostgresClient(c)
		case model.ConnectionTypeHive:
			ds, err = s.buildHiveClient(c)
		default:
			ds, err = s.buildClient(ctx, c)
		}
		if err != nil {
			return nil, err
		}
		if err := s.pool.Put(id, ds); err != nil {
			ds.Close()
			return nil, err
		}
		return ds, nil
	}); err != nil {
		return err
	}
	return nil
}

// buildRedisClient creates the Redis client for the connection.
func (s *Service) buildRedisClient(c *model.Connection) (*RedisClient, error) {
	if c.Type != model.ConnectionTypeRedis {
		return nil, fmt.Errorf("connection %q is not a Redis source (type %q)", c.ID, c.Type)
	}
	if err := c.Validate(); err != nil {
		return nil, err
	}
	cfg, err := c.RedisConfig()
	if err != nil {
		return nil, fmt.Errorf("decode redis config: %w", err)
	}
	return NewRedisClient(cfg)
}

// buildCHClient creates the ClickHouse client for the connection (it pings as
// part of construction).
func (s *Service) buildCHClient(c *model.Connection) (*CHClient, error) {
	if c.Type != model.ConnectionTypeClickHouse {
		return nil, fmt.Errorf("connection %q is not a ClickHouse source (type %q)", c.ID, c.Type)
	}
	if err := c.Validate(); err != nil {
		return nil, err
	}
	cfg, err := c.ClickHouseConfig()
	if err != nil {
		return nil, fmt.Errorf("decode clickhouse config: %w", err)
	}
	return NewCHClient(cfg)
}

// buildEsClient creates the Elasticsearch client for the connection (it pings
// GET / as part of construction).
func (s *Service) buildEsClient(c *model.Connection) (*EsClient, error) {
	if c.Type != model.ConnectionTypeES {
		return nil, fmt.Errorf("connection %q is not an Elasticsearch source (type %q)", c.ID, c.Type)
	}
	if err := c.Validate(); err != nil {
		return nil, err
	}
	cfg, err := c.EsConfig()
	if err != nil {
		return nil, fmt.Errorf("decode es config: %w", err)
	}
	return NewEsClient(cfg)
}

// buildPostgresClient creates the PostgreSQL client for the connection. It
// does not eagerly ping every potential database; Connect pings the default.
func (s *Service) buildPostgresClient(c *model.Connection) (*PostgresClient, error) {
	if c.Type != model.ConnectionTypePostgres {
		return nil, fmt.Errorf("connection %q is not a PostgreSQL source (type %q)", c.ID, c.Type)
	}
	if err := c.Validate(); err != nil {
		return nil, err
	}
	cfg, err := c.PostgresConfig()
	if err != nil {
		return nil, fmt.Errorf("decode postgres config: %w", err)
	}
	return NewPostgresClient(cfg)
}

// buildMysqlClient creates the MySQL/TiDB client for the connection (it pings
// as part of construction). TiDB speaks the MySQL protocol, so both types share
// the builder; the client keeps the real type for GetType.
func (s *Service) buildMysqlClient(c *model.Connection) (*MysqlClient, error) {
	if c.Type != model.ConnectionTypeMySQL && c.Type != model.ConnectionTypeTiDB {
		return nil, fmt.Errorf("connection %q is not a MySQL/TiDB source (type %q)", c.ID, c.Type)
	}
	if err := c.Validate(); err != nil {
		return nil, err
	}
	cfg, err := c.MysqlConfig()
	if err != nil {
		return nil, fmt.Errorf("decode mysql config: %w", err)
	}
	return NewMysqlClientOfType(cfg, c.Type)
}

// buildHiveClient creates the Hive client for the connection (it opens the
// HiveServer2 session as part of construction).
func (s *Service) buildHiveClient(c *model.Connection) (*HiveClient, error) {
	if c.Type != model.ConnectionTypeHive {
		return nil, fmt.Errorf("connection %q is not a Hive source (type %q)", c.ID, c.Type)
	}
	if err := c.Validate(); err != nil {
		return nil, err
	}
	cfg, err := c.HiveConfig()
	if err != nil {
		return nil, fmt.Errorf("decode hive config: %w", err)
	}
	return NewHiveClient(cfg)
}

// pooledSource 是五个数据源(ch/mysql/postgres/es/hive/redis)共享的泛型池
// 解析骨架:池命中且类型匹配直接返回;池命中但类型不匹配按 kind 文案报错;
// 未命中先走 ConnectConnection 自动建连,再取一次并断言。kind 是错误文案里
// 的冠词短语(如 "a ClickHouse"、"an Elasticsearch"),保证各源历史报错
// 文案逐字不变。Kafka 的解析回退路径不同(buildClient 自建并入池),不经此
// 骨架。
func pooledSource[T any](s *Service, ctx context.Context, id, kind string) (T, error) {
	var zero T
	if ds, err := s.pool.Get(id); err == nil {
		if v, ok := ds.(T); ok {
			return v, nil
		}
		return zero, fmt.Errorf("connection %q is not %s source", id, kind)
	}
	if err := s.ConnectConnection(ctx, id); err != nil {
		return zero, err
	}
	ds, err := s.pool.Get(id)
	if err != nil {
		return zero, err
	}
	v, ok := ds.(T)
	if !ok {
		return zero, fmt.Errorf("connection %q is not %s source", id, kind)
	}
	return v, nil
}

// probeConnection 是连接测试的公共骨架:校验配置 → 构造客户端 → Connect
// 探活 → 关闭,不落存储、不入池。CH/MySQL/PG/ES/Hive 五源的
// Service.TestXxxConnection 完全同形;Kafka 走 factory 并包装错误、Redis 的
// 探活(App 层直连)没有 Validate 步骤,均不经此骨架。P 约束以 *C 承载指针
// 接收者的 Validate —— 与原方法内 cfg.Validate() 对可寻址参数自动取址的
// 语义完全一致。
func probeConnection[C any, P interface {
	*C
	Validate() error
}, K interface {
	Connect(context.Context) error
	Close() error
}](ctx context.Context, cfg C, newClient func(C) (K, error)) error {
	if err := P(&cfg).Validate(); err != nil {
		return err
	}
	client, err := newClient(cfg)
	if err != nil {
		return err
	}
	defer client.Close()
	return client.Connect(ctx)
}

// redis returns the pooled Redis client for the connection, auto-connecting
// when the tree has not connected it yet. 池解析骨架见 pooledSource。
func (s *Service) redis(ctx context.Context, id string) (RedisDataSource, error) {
	return pooledSource[RedisDataSource](s, ctx, id, "a Redis")
}

// RedisDatabases lists the logical DBs of the connection's Redis.
func (s *Service) RedisDatabases(ctx context.Context, id string) ([]model.RedisDBInfo, error) {
	rds, err := s.redis(ctx, id)
	if err != nil {
		return nil, err
	}
	return rds.Databases(ctx)
}

// RedisScan pages the key space.
func (s *Service) RedisScan(ctx context.Context, id string, db int, cursor uint64, match string, count int64) (uint64, []model.RedisKeyInfo, error) {
	rds, err := s.redis(ctx, id)
	if err != nil {
		return 0, nil, err
	}
	return rds.Scan(ctx, db, cursor, match, count)
}

// RedisGetKey loads a key's typed value.
func (s *Service) RedisGetKey(ctx context.Context, id string, db int, key string) (model.RedisValue, error) {
	rds, err := s.redis(ctx, id)
	if err != nil {
		return model.RedisValue{}, err
	}
	return rds.GetKey(ctx, db, key)
}

// RedisRenameKey renames a key.
func (s *Service) RedisRenameKey(ctx context.Context, id string, db int, from, to string) error {
	if err := s.ensureWritable(ctx); err != nil {
		return err
	}
	rds, err := s.redis(ctx, id)
	if err != nil {
		return err
	}
	return rds.RenameKey(ctx, db, from, to)
}

// RedisDeleteKeys deletes keys and returns the removal count.
func (s *Service) RedisDeleteKeys(ctx context.Context, id string, db int, keys []string) (int64, error) {
	if err := s.ensureWritable(ctx); err != nil {
		return 0, err
	}
	rds, err := s.redis(ctx, id)
	if err != nil {
		return 0, err
	}
	return rds.DeleteKeys(ctx, db, keys)
}

// RedisSetTTL applies or removes a key expiry.
func (s *Service) RedisSetTTL(ctx context.Context, id string, db int, key string, ttlSeconds int64) error {
	if err := s.ensureWritable(ctx); err != nil {
		return err
	}
	rds, err := s.redis(ctx, id)
	if err != nil {
		return err
	}
	return rds.SetTTL(ctx, db, key, ttlSeconds)
}

// RedisSetString writes a string key.
func (s *Service) RedisSetString(ctx context.Context, id string, db int, key, value string, ttlSeconds int64) error {
	if err := s.ensureWritable(ctx); err != nil {
		return err
	}
	rds, err := s.redis(ctx, id)
	if err != nil {
		return err
	}
	return rds.SetString(ctx, db, key, value, ttlSeconds)
}

// RedisHashSetField writes one field of a hash key.
func (s *Service) RedisHashSetField(ctx context.Context, id string, db int, key, field, value string) error {
	if err := s.ensureWritable(ctx); err != nil {
		return err
	}
	rds, err := s.redis(ctx, id)
	if err != nil {
		return err
	}
	return rds.HashSetField(ctx, db, key, field, value)
}

// RedisHashDeleteField removes one field from a hash key.
func (s *Service) RedisHashDeleteField(ctx context.Context, id string, db int, key, field string) error {
	if err := s.ensureWritable(ctx); err != nil {
		return err
	}
	rds, err := s.redis(ctx, id)
	if err != nil {
		return err
	}
	return rds.HashDeleteField(ctx, db, key, field)
}

// RedisListSetIndex overwrites the element at the given list index.
func (s *Service) RedisListSetIndex(ctx context.Context, id string, db int, key string, index int64, value string) error {
	if err := s.ensureWritable(ctx); err != nil {
		return err
	}
	rds, err := s.redis(ctx, id)
	if err != nil {
		return err
	}
	return rds.ListSetIndex(ctx, db, key, index, value)
}

// RedisListPush prepends or appends one element of a list.
func (s *Service) RedisListPush(ctx context.Context, id string, db int, key, value string, atHead bool) error {
	if err := s.ensureWritable(ctx); err != nil {
		return err
	}
	rds, err := s.redis(ctx, id)
	if err != nil {
		return err
	}
	return rds.ListPush(ctx, db, key, value, atHead)
}

// RedisListDeleteIndex removes the element at the given list index.
func (s *Service) RedisListDeleteIndex(ctx context.Context, id string, db int, key string, index int64) error {
	if err := s.ensureWritable(ctx); err != nil {
		return err
	}
	rds, err := s.redis(ctx, id)
	if err != nil {
		return err
	}
	return rds.ListDeleteIndex(ctx, db, key, index)
}

// RedisSetAdd inserts a member into a set.
func (s *Service) RedisSetAdd(ctx context.Context, id string, db int, key, member string) error {
	if err := s.ensureWritable(ctx); err != nil {
		return err
	}
	rds, err := s.redis(ctx, id)
	if err != nil {
		return err
	}
	return rds.SetAdd(ctx, db, key, member)
}

// RedisSetRemove deletes a member from a set.
func (s *Service) RedisSetRemove(ctx context.Context, id string, db int, key, member string) error {
	if err := s.ensureWritable(ctx); err != nil {
		return err
	}
	rds, err := s.redis(ctx, id)
	if err != nil {
		return err
	}
	return rds.SetRemove(ctx, db, key, member)
}

// RedisZSetAdd inserts a sorted-set member or updates its score.
func (s *Service) RedisZSetAdd(ctx context.Context, id string, db int, key, member string, score float64) error {
	if err := s.ensureWritable(ctx); err != nil {
		return err
	}
	rds, err := s.redis(ctx, id)
	if err != nil {
		return err
	}
	return rds.ZSetAdd(ctx, db, key, member, score)
}

// RedisZSetRemove deletes a member from a sorted set.
func (s *Service) RedisZSetRemove(ctx context.Context, id string, db int, key, member string) error {
	if err := s.ensureWritable(ctx); err != nil {
		return err
	}
	rds, err := s.redis(ctx, id)
	if err != nil {
		return err
	}
	return rds.ZSetRemove(ctx, db, key, member)
}

// RedisFlushDB empties the given DB (dangerous, audited by the caller).
func (s *Service) RedisFlushDB(ctx context.Context, id string, db int) error {
	if err := s.ensureWritable(ctx); err != nil {
		return err
	}
	rds, err := s.redis(ctx, id)
	if err != nil {
		return err
	}
	return rds.FlushDB(ctx, db)
}

// RedisFlushAll empties the whole instance/cluster (dangerous, audited).
func (s *Service) RedisFlushAll(ctx context.Context, id string) error {
	if err := s.ensureWritable(ctx); err != nil {
		return err
	}
	rds, err := s.redis(ctx, id)
	if err != nil {
		return err
	}
	return rds.FlushAll(ctx)
}

// RedisServerInfo builds the overview for the connection's Redis.
func (s *Service) RedisServerInfo(ctx context.Context, id string) (model.RedisServerInfo, error) {
	rds, err := s.redis(ctx, id)
	if err != nil {
		return model.RedisServerInfo{}, err
	}
	return rds.ServerInfo(ctx)
}

// CHTestConnection verifies connectivity to the given config without
// persisting or pooling anything. 连接测试骨架见 probeConnection。
func (s *Service) CHTestConnection(ctx context.Context, cfg model.ClickHouseConfig) error {
	return probeConnection(ctx, cfg, NewCHClient)
}

// ch returns the pooled ClickHouse client for the connection, auto-connecting
// when the tree has not connected it yet. 池解析骨架见 pooledSource。
func (s *Service) ch(ctx context.Context, id string) (ClickHouseDataSource, error) {
	return pooledSource[ClickHouseDataSource](s, ctx, id, "a ClickHouse")
}

// CHDatabases lists the user databases of the connection's ClickHouse server.
func (s *Service) CHDatabases(ctx context.Context, id string) ([]string, error) {
	ch, err := s.ch(ctx, id)
	if err != nil {
		return nil, err
	}
	return ch.Databases(ctx)
}

// CHTables lists a database's tables (engine + approximate row counts).
func (s *Service) CHTables(ctx context.Context, id, database string, showSystem bool) ([]model.CHTableInfo, error) {
	ch, err := s.ch(ctx, id)
	if err != nil {
		return nil, err
	}
	return ch.Tables(ctx, database, showSystem)
}

// CHPageRows returns one page of a table's rows with metadata.
func (s *Service) CHPageRows(ctx context.Context, id, database, table, where, orderBy string, asc bool, limit, offset int) (model.CHPageRowsResult, error) {
	ch, err := s.ch(ctx, id)
	if err != nil {
		return model.CHPageRowsResult{}, err
	}
	return ch.PageRows(ctx, database, table, where, orderBy, asc, limit, offset)
}

// CHTruncateTable empties a table (dangerous, audited by the caller).
func (s *Service) CHTruncateTable(ctx context.Context, id, database, table string, onCluster bool) error {
	if err := s.ensureWritable(ctx); err != nil {
		return err
	}
	ch, err := s.ch(ctx, id)
	if err != nil {
		return err
	}
	return ch.TruncateTable(ctx, database, table, onCluster)
}

// CHExecute runs a SQL script statement by statement. limit>0 启用服务端分页
// (包装查询 + count() 计数,SHOW 类语句客户端截断)。只读模式下拒绝非查询
// 语句(闸门见 ensureSQLReadOnlySafe)。
func (s *Service) CHExecute(ctx context.Context, id, sqlText string, limit, offset int) ([]model.CHStatementResult, error) {
	if err := s.ensureSQLReadOnlySafe(ctx, sqlText, chStatementReturnsRows); err != nil {
		return nil, err
	}
	ch, err := s.ch(ctx, id)
	if err != nil {
		return nil, err
	}
	return ch.Execute(ctx, sqlText, limit, offset)
}

// EsTestConnection verifies connectivity to the given config without
// persisting or pooling anything (the client pings GET / during construction).
// 连接测试骨架见 probeConnection。
func (s *Service) EsTestConnection(ctx context.Context, cfg model.EsConfig) error {
	return probeConnection(ctx, cfg, NewEsClient)
}

// es returns the pooled Elasticsearch client for the connection,
// auto-connecting when the tree has not connected it yet.
// 池解析骨架见 pooledSource。
func (s *Service) es(ctx context.Context, id string) (EsDataSource, error) {
	return pooledSource[EsDataSource](s, ctx, id, "an Elasticsearch")
}

// EsListIndices lists the user indices (system indices filtered client-side).
func (s *Service) EsListIndices(ctx context.Context, id string) ([]model.EsIndexInfo, error) {
	e, err := s.es(ctx, id)
	if err != nil {
		return nil, err
	}
	return e.ListIndices(ctx)
}

// EsClusterStats aggregates the cluster monitoring metrics in one call.
func (s *Service) EsClusterStats(ctx context.Context, id string) (model.EsClusterStats, error) {
	e, err := s.es(ctx, id)
	if err != nil {
		return model.EsClusterStats{}, err
	}
	return e.ClusterStats(ctx)
}

// EsPageRows returns one page of an index's documents with metadata.
func (s *Service) EsPageRows(ctx context.Context, id, index, where, orderBy string, asc bool, limit, offset int) (model.EsPageRowsResult, error) {
	e, err := s.es(ctx, id)
	if err != nil {
		return model.EsPageRowsResult{}, err
	}
	return e.PageRows(ctx, index, where, orderBy, asc, limit, offset)
}

// EsMapping flattens an index's mapping into columns.
func (s *Service) EsMapping(ctx context.Context, id, index string) ([]model.EsColumn, error) {
	e, err := s.es(ctx, id)
	if err != nil {
		return nil, err
	}
	return e.Mapping(ctx, index)
}

// EsGetDoc loads one document's _source JSON text.
func (s *Service) EsGetDoc(ctx context.Context, id, index, docID string) (string, error) {
	e, err := s.es(ctx, id)
	if err != nil {
		return "", err
	}
	return e.GetDoc(ctx, index, docID)
}

// EsPutDoc replaces one document (dangerous, audited by the app layer).
func (s *Service) EsPutDoc(ctx context.Context, id, index, docID, docJSON string) error {
	if err := s.ensureWritable(ctx); err != nil {
		return err
	}
	e, err := s.es(ctx, id)
	if err != nil {
		return err
	}
	return e.PutDoc(ctx, index, docID, docJSON)
}

// EsCreateDoc indexes one document (dangerous, audited by the app layer): an
// empty docID lets the server generate the _id, a non-empty docID upserts
// under that id (an existing document is overwritten). The returned doc
// carries the _id resolved from the response and the request docJSON verbatim
// as source.
func (s *Service) EsCreateDoc(ctx context.Context, id, index, docID, docJSON string) (model.EsDoc, error) {
	if err := s.ensureWritable(ctx); err != nil {
		return model.EsDoc{}, err
	}
	e, err := s.es(ctx, id)
	if err != nil {
		return model.EsDoc{}, err
	}
	createdID, err := e.CreateDoc(ctx, index, docID, docJSON)
	if err != nil {
		return model.EsDoc{}, err
	}
	return model.EsDoc{ID: createdID, Source: docJSON}, nil
}

// EsUpdateCell patches one document field (dangerous, audited by the app layer).
func (s *Service) EsUpdateCell(ctx context.Context, id, index, docID, column string, value *string) error {
	if err := s.ensureWritable(ctx); err != nil {
		return err
	}
	e, err := s.es(ctx, id)
	if err != nil {
		return err
	}
	return e.UpdateCell(ctx, index, docID, column, value)
}

// EsDeleteDoc removes one document (dangerous, audited by the app layer).
func (s *Service) EsDeleteDoc(ctx context.Context, id, index, docID string) error {
	if err := s.ensureWritable(ctx); err != nil {
		return err
	}
	e, err := s.es(ctx, id)
	if err != nil {
		return err
	}
	return e.DeleteDoc(ctx, index, docID)
}

// EsDeleteByQuery deletes documents matching the DSL query (dangerous, audited
// by the app layer) and returns the removed count.
func (s *Service) EsDeleteByQuery(ctx context.Context, id, index, query string) (int64, error) {
	if err := s.ensureWritable(ctx); err != nil {
		return 0, err
	}
	e, err := s.es(ctx, id)
	if err != nil {
		return 0, err
	}
	return e.DeleteByQuery(ctx, index, query)
}

// EsExecute runs a SQL script statement by statement over the probed endpoint.
// limit>0 启用服务端分页(本地翻译 select 映射 size/from,其余客户端截断)。
// 只读模式下拒绝非查询语句(闸门见 ensureSQLReadOnlySafe;ES SQL 语法本身
// 仅支持查询族,此处按 std 判型兜底防透传类扩展)。
func (s *Service) EsExecute(ctx context.Context, id, sqlText string, limit, offset int) ([]model.EsStatementResult, error) {
	if err := s.ensureSQLReadOnlySafe(ctx, sqlText, esStatementReturnsRows); err != nil {
		return nil, err
	}
	e, err := s.es(ctx, id)
	if err != nil {
		return nil, err
	}
	return e.Execute(ctx, sqlText, limit, offset)
}

// EsRefreshIndex forces the index's shards to refresh (near-immediate search
// visibility of recently indexed documents).
func (s *Service) EsRefreshIndex(ctx context.Context, id, index string) error {
	if err := s.ensureWritable(ctx); err != nil {
		return err
	}
	e, err := s.es(ctx, id)
	if err != nil {
		return err
	}
	return e.RefreshIndex(ctx, index)
}

// EsListTemplates lists the legacy index templates (name + declared order).
func (s *Service) EsListTemplates(ctx context.Context, id string) ([]model.EsTemplateInfo, error) {
	e, err := s.es(ctx, id)
	if err != nil {
		return nil, err
	}
	return e.ListTemplates(ctx)
}

// EsGetTemplate returns the template's raw JSON text.
func (s *Service) EsGetTemplate(ctx context.Context, id, name string) (string, error) {
	e, err := s.es(ctx, id)
	if err != nil {
		return "", err
	}
	return e.GetTemplate(ctx, name)
}

// EsPutTemplate creates or replaces the legacy index template (dangerous,
// audited by the app layer).
func (s *Service) EsPutTemplate(ctx context.Context, id, name, templateJSON string) error {
	if err := s.ensureWritable(ctx); err != nil {
		return err
	}
	e, err := s.es(ctx, id)
	if err != nil {
		return err
	}
	return e.PutTemplate(ctx, name, templateJSON)
}

// EsDeleteTemplate removes the legacy index template (dangerous, audited by
// the app layer).
func (s *Service) EsDeleteTemplate(ctx context.Context, id, name string) error {
	if err := s.ensureWritable(ctx); err != nil {
		return err
	}
	e, err := s.es(ctx, id)
	if err != nil {
		return err
	}
	return e.DeleteTemplate(ctx, name)
}

// EsCreateIndex creates the index with shard/replica settings (dangerous,
// audited by the app layer).
func (s *Service) EsCreateIndex(ctx context.Context, id, index string, shards, replicas int64) error {
	if err := s.ensureWritable(ctx); err != nil {
		return err
	}
	e, err := s.es(ctx, id)
	if err != nil {
		return err
	}
	return e.CreateIndex(ctx, index, shards, replicas)
}

// EsDeleteIndex removes the index (dangerous, audited by the app layer).
func (s *Service) EsDeleteIndex(ctx context.Context, id, index string) error {
	if err := s.ensureWritable(ctx); err != nil {
		return err
	}
	e, err := s.es(ctx, id)
	if err != nil {
		return err
	}
	return e.DeleteIndex(ctx, index)
}

// EsUpdateIndexSettings applies index-level settings (dangerous, audited by
// the app layer).
func (s *Service) EsUpdateIndexSettings(ctx context.Context, id, index, settingsJSON string) error {
	if err := s.ensureWritable(ctx); err != nil {
		return err
	}
	e, err := s.es(ctx, id)
	if err != nil {
		return err
	}
	return e.UpdateIndexSettings(ctx, index, settingsJSON)
}

// MysqlTestConnection verifies connectivity to the given config without
// persisting or pooling anything (the client pings during construction).
// 连接测试骨架见 probeConnection。
func (s *Service) MysqlTestConnection(ctx context.Context, cfg model.MysqlConfig) error {
	return probeConnection(ctx, cfg, NewMysqlClient)
}

// mysql returns the pooled MySQL/TiDB client for the connection,
// auto-connecting when the tree has not connected it yet.
// 池解析骨架见 pooledSource。
func (s *Service) mysql(ctx context.Context, id string) (MysqlDataSource, error) {
	return pooledSource[MysqlDataSource](s, ctx, id, "a MySQL")
}

// PostgresTestConnection validates and pings a PostgreSQL configuration.
// 连接测试骨架见 probeConnection。
func (s *Service) PostgresTestConnection(ctx context.Context, cfg model.PostgresConfig) error {
	return probeConnection(ctx, cfg, NewPostgresClient)
}

// postgres returns the pooled PostgreSQL client, auto-connecting on first use.
// 池解析骨架见 pooledSource。
func (s *Service) postgres(ctx context.Context, id string) (PostgresDataSource, error) {
	return pooledSource[PostgresDataSource](s, ctx, id, "a PostgreSQL")
}

// PostgresDatabases lists the PostgreSQL databases visible to the connection.
func (s *Service) PostgresDatabases(ctx context.Context, id string) ([]string, error) {
	pg, err := s.postgres(ctx, id)
	if err != nil {
		return nil, err
	}
	return pg.Databases(ctx)
}

// PostgresSchemas lists user schemas in the requested database.
func (s *Service) PostgresSchemas(ctx context.Context, id, database string) ([]string, error) {
	pg, err := s.postgres(ctx, id)
	if err != nil {
		return nil, err
	}
	return pg.Schemas(ctx, database)
}

// PostgresTables lists relations in the requested schema.
func (s *Service) PostgresTables(ctx context.Context, id, database, schema string) ([]model.PostgresTableInfo, error) {
	pg, err := s.postgres(ctx, id)
	if err != nil {
		return nil, err
	}
	return pg.Tables(ctx, database, schema)
}

// PostgresPageRows returns one page of relation rows.
func (s *Service) PostgresPageRows(ctx context.Context, id, database, schema, relation, relationKind, where, orderBy string, asc bool, limit, offset int) (model.PostgresPageRowsResult, error) {
	pg, err := s.postgres(ctx, id)
	if err != nil {
		return model.PostgresPageRowsResult{}, err
	}
	return pg.PageRows(ctx, database, schema, relation, relationKind, where, orderBy, asc, limit, offset)
}

// PostgresExecute runs a SQL script statement by statement. limit>0 启用服务
// 端分页(包装查询 + COUNT 计数,EXPLAIN/SHOW 类语句客户端截断)。
func (s *Service) PostgresExecute(ctx context.Context, id, database, schema, sqlText string, limit, offset int) ([]model.PostgresStatementResult, error) {
	if err := s.ensureSQLReadOnlySafe(ctx, sqlText, postgresStatementReturnsRows); err != nil {
		return nil, err
	}
	pg, err := s.postgres(ctx, id)
	if err != nil {
		return nil, err
	}
	return pg.Execute(ctx, database, schema, sqlText, limit, offset)
}

// PostgresTruncateTable empties an ordinary table (audited upstream).
func (s *Service) PostgresTruncateTable(ctx context.Context, id, database, schema, relation, relationKind string) error {
	if err := s.ensureWritable(ctx); err != nil {
		return err
	}
	pg, err := s.postgres(ctx, id)
	if err != nil {
		return err
	}
	return pg.TruncateTable(ctx, database, schema, relation, relationKind)
}

// PostgresPreviewCellUpdate previews a parameterized primary-key update.
func (s *Service) PostgresPreviewCellUpdate(ctx context.Context, req model.PostgresCellUpdateRequest) (model.PostgresCellUpdatePreview, error) {
	pg, err := s.postgres(ctx, req.ConnectionID)
	if err != nil {
		return model.PostgresCellUpdatePreview{}, err
	}
	return pg.PreviewCellUpdate(ctx, req)
}

// PostgresUpdateCell executes a parameterized primary-key update.
func (s *Service) PostgresUpdateCell(ctx context.Context, req model.PostgresCellUpdateRequest) error {
	if err := s.ensureWritable(ctx); err != nil {
		return err
	}
	pg, err := s.postgres(ctx, req.ConnectionID)
	if err != nil {
		return err
	}
	return pg.UpdateCell(ctx, req)
}

// CloseConnection removes a connection from the pool and closes it.
func (s *Service) CloseConnection(ctx context.Context, id string) error {
	ds, err := s.pool.Remove(id)
	if err != nil {
		return err
	}
	return ds.Close()
}

// PutPooledForTest registers a pre-built data source under id, bypassing any
// real connection. Test seam only: the ClickHouse driver has no offline fake
// server, so app/service-layer tests inject fakes through it.
func (s *Service) PutPooledForTest(id string, ds DataSource) error {
	return s.pool.Put(id, ds)
}

// SetMysqlExportClientBuilderForTest overrides how MysqlExportTable builds its
// dedicated client. Test seam only (the builder bypasses the pool entirely).
func (s *Service) SetMysqlExportClientBuilderForTest(fn func(*model.Connection) (*MysqlClient, error)) {
	s.mysqlExportClientBuilder = fn
}

// DeleteConnection closes any pooled client and removes the definition.
func (s *Service) DeleteConnection(ctx context.Context, id string) error {
	if ds, err := s.pool.Remove(id); err == nil {
		_ = ds.Close()
	}
	return s.store.DeleteConnection(id)
}

// CreateTopic creates a topic on the connection's cluster.
func (s *Service) CreateTopic(ctx context.Context, id, name string, partitions int32, replicationFactor int16) error {
	if err := s.ensureWritable(ctx); err != nil {
		return err
	}
	d, err := s.kafka(ctx, id)
	if err != nil {
		return err
	}
	return d.CreateTopic(ctx, name, partitions, replicationFactor)
}

// DeleteTopic removes a topic from the connection's cluster.
func (s *Service) DeleteTopic(ctx context.Context, id, name string) error {
	if err := s.ensureWritable(ctx); err != nil {
		return err
	}
	d, err := s.kafka(ctx, id)
	if err != nil {
		return err
	}
	return d.DeleteTopic(ctx, name)
}

// DeleteTopics removes several topics from the connection's cluster and
// returns one result per topic.
func (s *Service) DeleteTopics(ctx context.Context, id string, names []string) ([]*model.TopicDeleteResult, error) {
	if err := s.ensureWritable(ctx); err != nil {
		return nil, err
	}
	d, err := s.kafka(ctx, id)
	if err != nil {
		return nil, err
	}
	return d.DeleteTopics(ctx, names)
}

// DeleteConsumerGroup removes an empty consumer group from the connection's cluster.
func (s *Service) DeleteConsumerGroup(ctx context.Context, id, name string) error {
	if err := s.ensureWritable(ctx); err != nil {
		return err
	}
	d, err := s.kafka(ctx, id)
	if err != nil {
		return err
	}
	return d.DeleteConsumerGroup(ctx, name)
}

// ListTopics lists topics on the connection, auto-connecting if needed.
func (s *Service) ListTopics(ctx context.Context, id string) ([]*model.Topic, error) {
	kds, err := s.kafka(ctx, id)
	if err != nil {
		return nil, err
	}
	return kds.ListTopics(ctx)
}

// DescribeTopic describes one topic's partition topology and key configs,
// auto-connecting if needed.
func (s *Service) DescribeTopic(ctx context.Context, id, name string) (*model.TopicDetail, error) {
	kds, err := s.kafka(ctx, id)
	if err != nil {
		return nil, err
	}
	return kds.DescribeTopic(ctx, name)
}

// AlterTopicConfig applies whitelisted topic config values on the connection's
// cluster, auto-connecting if needed.
func (s *Service) AlterTopicConfig(ctx context.Context, id, topic string, entries []model.TopicConfigEntry) error {
	if err := s.ensureWritable(ctx); err != nil {
		return err
	}
	d, err := s.kafka(ctx, id)
	if err != nil {
		return err
	}
	return d.AlterTopicConfig(ctx, topic, entries)
}

// AlterTopicPartitions grows the topic to the requested final partition count
// on the connection's cluster, auto-connecting if needed.
func (s *Service) AlterTopicPartitions(ctx context.Context, id, topic string, target int32) error {
	if err := s.ensureWritable(ctx); err != nil {
		return err
	}
	d, err := s.kafka(ctx, id)
	if err != nil {
		return err
	}
	return d.AlterTopicPartitions(ctx, topic, target)
}

// GetTopicMessageCounts returns per-topic record counts derived from broker
// offsets, auto-connecting if needed.
func (s *Service) GetTopicMessageCounts(ctx context.Context, id string, topics ...string) (map[string]model.TopicMessageCounts, error) {
	d, err := s.kafka(ctx, id)
	if err != nil {
		return nil, err
	}
	return d.GetTopicMessageCounts(ctx, topics...)
}

// DescribeCluster returns the cluster health snapshot (brokers, controller,
// Kafka version, under-replicated partitions), auto-connecting if needed.
func (s *Service) DescribeCluster(ctx context.Context, id string) (*model.ClusterHealth, error) {
	kds, err := s.kafka(ctx, id)
	if err != nil {
		return nil, err
	}
	return kds.DescribeCluster(ctx)
}

// ListConsumerGroups lists consumer groups with lag on the connection.
func (s *Service) ListConsumerGroups(ctx context.Context, id string) ([]*model.ConsumerGroup, error) {
	kds, err := s.kafka(ctx, id)
	if err != nil {
		return nil, err
	}
	return kds.ListConsumerGroups(ctx)
}

// DescribeGroup describes one consumer group's state and member topology,
// auto-connecting if needed.
func (s *Service) DescribeGroup(ctx context.Context, id, group string) (*model.GroupDetail, error) {
	kds, err := s.kafka(ctx, id)
	if err != nil {
		return nil, err
	}
	return kds.DescribeGroup(ctx, group)
}

// ConsumeMessages fetches a batch of messages from the connection.
func (s *Service) ConsumeMessages(ctx context.Context, id, topic string, partition int32, offset int64, limit int) ([]*model.Message, error) {
	kds, err := s.kafka(ctx, id)
	if err != nil {
		return nil, err
	}
	return kds.ConsumeMessages(ctx, topic, partition, offset, limit)
}

// ConsumeMessagesByTimestamp fetches messages at or after a timestamp.
func (s *Service) ConsumeMessagesByTimestamp(ctx context.Context, id, topic string, partition int32, timestampMS int64, limit int) ([]*model.Message, error) {
	kds, err := s.kafka(ctx, id)
	if err != nil {
		return nil, err
	}
	return kds.ConsumeMessagesByTimestamp(ctx, topic, partition, timestampMS, limit)
}

// GetPartitionLag returns lag per partition for a group on a topic.
func (s *Service) GetPartitionLag(ctx context.Context, id, topic, group string) (map[int32]int64, error) {
	kds, err := s.kafka(ctx, id)
	if err != nil {
		return nil, err
	}
	return kds.GetPartitionLag(ctx, topic, group)
}

// ListActiveProducers returns the active producers for a topic on the connection.
func (s *Service) ListActiveProducers(ctx context.Context, id, topic string) ([]*model.ActiveProducer, error) {
	kds, err := s.kafka(ctx, id)
	if err != nil {
		return nil, err
	}
	return kds.ListActiveProducers(ctx, topic)
}

// ListActiveConsumers returns the group members assigned to a topic.
func (s *Service) ListActiveConsumers(ctx context.Context, id, group, topic string) ([]*model.ActiveConsumer, error) {
	kds, err := s.kafka(ctx, id)
	if err != nil {
		return nil, err
	}
	return kds.ListActiveConsumers(ctx, group, topic)
}

// ResetConsumerGroupOffset resets a consumer group offset.
func (s *Service) ResetConsumerGroupOffset(ctx context.Context, id, group, topic string, mode model.ResetOffsetMode, timestampMS int64, offsets map[int32]int64) error {
	if err := s.ensureWritable(ctx); err != nil {
		return err
	}
	kds, err := s.kafka(ctx, id)
	if err != nil {
		return err
	}
	return kds.ResetConsumerGroupOffset(ctx, group, topic, mode, timestampMS, offsets)
}

// PreviewResetOffset returns the per-partition target offsets a reset would
// commit (read-only dry-run), auto-connecting if needed.
func (s *Service) PreviewResetOffset(ctx context.Context, id, topic string, mode model.ResetOffsetMode, timestampMS int64) (map[int32]int64, error) {
	kds, err := s.kafka(ctx, id)
	if err != nil {
		return nil, err
	}
	return kds.PreviewResetOffset(ctx, topic, mode, timestampMS)
}

// ProduceMessage publishes a record to the connection。compression 为下拉框
// 取值(空/none=不压缩),非法值由 client 侧报中文错。
func (s *Service) ProduceMessage(ctx context.Context, id, topic string, partition int32, key, value []byte, compression string) error {
	if err := s.ensureWritable(ctx); err != nil {
		return err
	}
	kds, err := s.kafka(ctx, id)
	if err != nil {
		return err
	}
	return kds.ProduceMessage(ctx, topic, partition, key, value, compression)
}

// ProduceMessages publishes a batch of records to the connection and returns
// one result per message.
func (s *Service) ProduceMessages(ctx context.Context, id, topic string, partition int32, messages []model.BatchProduceMessage, compression string) ([]*model.ProduceResult, error) {
	if err := s.ensureWritable(ctx); err != nil {
		return nil, err
	}
	kds, err := s.kafka(ctx, id)
	if err != nil {
		return nil, err
	}
	return kds.ProduceMessages(ctx, topic, partition, messages, compression)
}

// kafka returns the pooled Kafka client for id, auto-connecting using the
// stored definition when it is not yet pooled.
func (s *Service) kafka(ctx context.Context, id string) (KafkaDataSource, error) {
	if ds, err := s.pool.Get(id); err == nil {
		kds, ok := ds.(KafkaDataSource)
		if !ok {
			return nil, errors.New("connection is not a Kafka data source")
		}
		return kds, nil
	}
	ds, err := s.connectOnce(ctx, id, func(ctx context.Context) (DataSource, error) {
		c, err := s.store.GetConnection(id)
		if err != nil {
			return nil, err
		}
		kds, err := s.buildClient(ctx, c)
		if err != nil {
			return nil, err
		}
		if err := s.pool.Put(id, kds); err != nil {
			kds.Close()
			return nil, err
		}
		return kds, nil
	})
	if err != nil {
		return nil, err
	}
	kds, ok := ds.(KafkaDataSource)
	if !ok {
		return nil, errors.New("connection is not a Kafka data source")
	}
	return kds, nil
}

// buildClient creates a Kafka client for the connection and verifies it.
func (s *Service) buildClient(ctx context.Context, c *model.Connection) (KafkaDataSource, error) {
	if c.Type != model.ConnectionTypeKafka {
		return nil, fmt.Errorf("connection %q is not a Kafka source (type %q)", c.ID, c.Type)
	}
	if err := c.Validate(); err != nil {
		return nil, err
	}
	kcfg, err := c.KafkaConfig()
	if err != nil {
		return nil, fmt.Errorf("decode kafka config: %w", err)
	}
	kds, err := s.factory.NewKafkaClient(ctx, kcfg)
	if err != nil {
		return nil, fmt.Errorf("create client: %w", err)
	}
	if err := kds.Connect(ctx); err != nil {
		kds.Close()
		return nil, fmt.Errorf("connect: %w", err)
	}
	return kds, nil
}
