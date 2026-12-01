// Package service defines the data source abstractions and coordinates
// connection lifecycle, persistence and the Kafka client implementations.
package service

import (
	"context"

	"sheng-shou-yun-he/backend/internal/model"
)

// DataSource is the unified interface for any connectable data source,
// designed so MySQL and Elasticsearch can be added later.
type DataSource interface {
	Connect(ctx context.Context) error
	Close() error
	GetName() string
	GetType() string
}

// KafkaDataSource extends DataSource with Kafka-specific operations.
type KafkaDataSource interface {
	DataSource
	ListTopics(ctx context.Context) ([]*model.Topic, error)
	GetTopicMessageCounts(ctx context.Context, topics ...string) (map[string]model.TopicMessageCounts, error)
	DescribeTopic(ctx context.Context, name string) (*model.TopicDetail, error)
	AlterTopicConfig(ctx context.Context, name string, entries []model.TopicConfigEntry) error
	AlterTopicPartitions(ctx context.Context, name string, target int32) error
	DescribeCluster(ctx context.Context) (*model.ClusterHealth, error)
	CreateTopic(ctx context.Context, name string, partitions int32, replicationFactor int16) error
	DeleteTopic(ctx context.Context, name string) error
	DeleteTopics(ctx context.Context, names []string) ([]*model.TopicDeleteResult, error)
	DeleteConsumerGroup(ctx context.Context, name string) error
	ListConsumerGroups(ctx context.Context) ([]*model.ConsumerGroup, error)
	DescribeGroup(ctx context.Context, group string) (*model.GroupDetail, error)
	ConsumeMessages(ctx context.Context, topic string, partition int32, offset int64, limit int) ([]*model.Message, error)
	ConsumeMessagesByTimestamp(ctx context.Context, topic string, partition int32, timestampMS int64, limit int) ([]*model.Message, error)
	GetPartitionLag(ctx context.Context, topic string, group string) (map[int32]int64, error)
	ListActiveProducers(ctx context.Context, topic string) ([]*model.ActiveProducer, error)
	ListActiveConsumers(ctx context.Context, group, topic string) ([]*model.ActiveConsumer, error)
	ResetConsumerGroupOffset(ctx context.Context, group, topic string, mode model.ResetOffsetMode, timestampMS int64, offsets map[int32]int64) error
	PreviewResetOffset(ctx context.Context, topic string, mode model.ResetOffsetMode, timestampMS int64) (map[int32]int64, error)
	ProduceMessage(ctx context.Context, topic string, partition int32, key, value []byte, compression string) error
	ProduceMessages(ctx context.Context, topic string, partition int32, messages []model.BatchProduceMessage, compression string) ([]*model.ProduceResult, error)
}

// ClientFactory creates KafkaDataSource instances; it exists so callers can
// inject fakes in tests.
type ClientFactory interface {
	NewKafkaClient(ctx context.Context, cfg model.KafkaConfig) (KafkaDataSource, error)
}

// ClientFactoryFunc adapts a function to the ClientFactory interface.
type ClientFactoryFunc func(ctx context.Context, cfg model.KafkaConfig) (KafkaDataSource, error)

// NewKafkaClient implements ClientFactory.
func (f ClientFactoryFunc) NewKafkaClient(ctx context.Context, cfg model.KafkaConfig) (KafkaDataSource, error) {
	return f(ctx, cfg)
}

// RedisDataSource extends DataSource with the Redis key-space operations of
// the MVP browser (scan/view/edit/delete/TTL/flush/INFO).
type RedisDataSource interface {
	DataSource
	Ping(ctx context.Context) error
	Databases(ctx context.Context) ([]model.RedisDBInfo, error)
	IsCluster() bool
	Scan(ctx context.Context, db int, cursor uint64, match string, count int64) (uint64, []model.RedisKeyInfo, error)
	GetKey(ctx context.Context, db int, key string) (model.RedisValue, error)
	RenameKey(ctx context.Context, db int, from, to string) error
	DeleteKeys(ctx context.Context, db int, keys []string) (int64, error)
	SetTTL(ctx context.Context, db int, key string, ttlSeconds int64) error
	SetString(ctx context.Context, db int, key, value string, ttlSeconds int64) error
	HashSetField(ctx context.Context, db int, key, field, value string) error
	HashDeleteField(ctx context.Context, db int, key, field string) error
	ListSetIndex(ctx context.Context, db int, key string, index int64, value string) error
	ListPush(ctx context.Context, db int, key, value string, atHead bool) error
	ListDeleteIndex(ctx context.Context, db int, key string, index int64) error
	SetAdd(ctx context.Context, db int, key, member string) error
	SetRemove(ctx context.Context, db int, key, member string) error
	ZSetAdd(ctx context.Context, db int, key, member string, score float64) error
	ZSetRemove(ctx context.Context, db int, key, member string) error
	FlushDB(ctx context.Context, db int) error
	FlushAll(ctx context.Context) error
	ServerInfo(ctx context.Context) (model.RedisServerInfo, error)
}

// ClickHouseDataSource extends DataSource with the ClickHouse browser
// operations: database/table listing, paged rows, truncate and a SQL console.
type ClickHouseDataSource interface {
	DataSource
	Databases(ctx context.Context) ([]string, error)
	Tables(ctx context.Context, database string, showSystem bool) ([]model.CHTableInfo, error)
	PageRows(ctx context.Context, database, table, where, orderBy string, asc bool, limit, offset int) (model.CHPageRowsResult, error)
	TruncateTable(ctx context.Context, database, table string, onCluster bool) error
	// Execute runs the script statement by statement. limit>0 启用服务端分页:
	// 可包装的查询语句(SELECT/WITH)被子查询改写为仅返回 offset 起的 limit
	// 行并附 total_rows;其余返回行的语句走客户端截断回退。
	Execute(ctx context.Context, sqlText string, limit, offset int) ([]model.CHStatementResult, error)
}

// MysqlDataSource extends DataSource with the MySQL browser operations:
// database/table listing, paged rows, truncate, a SQL console and parameterized
// cell edits. TiDB speaks the MySQL protocol, so one implementation serves
// both the mysql and tidb connection types (GetType reports the real one).
type MysqlDataSource interface {
	DataSource
	Databases(ctx context.Context) ([]string, error)
	// Tables lists the database's base tables (views are always excluded).
	Tables(ctx context.Context, database string) ([]model.MysqlTableInfo, error)
	PageRows(ctx context.Context, database, table, where, orderBy string, asc bool, limit, offset int) (model.MysqlPageRowsResult, error)
	TruncateTable(ctx context.Context, database, table string) error
	// Execute runs the SQL script statement by statement. When database is
	// non-empty every statement runs on one dedicated connection pinned to it
	// via USE (pool connections do not keep session state); empty keeps the
	// pool path. limit>0 启用服务端分页:SELECT/WITH 语句被子查询包装为仅
	// 返回 offset 起的 limit 行并附 total_rows,SHOW/DESC/EXPLAIN 等走客户端
	// 截断回退。
	Execute(ctx context.Context, database, sqlText string, limit, offset int) ([]model.MysqlStatementResult, error)
	// PreviewCellUpdate renders the display text of the UPDATE and counts the
	// rows matched by the same WHERE conditions (read-only, nothing executes).
	PreviewCellUpdate(ctx context.Context, database, table string, set model.MysqlCellValue, where []model.MysqlCellValue) (model.MysqlCellUpdatePreview, error)
	// UpdateCell executes the parameterized cell update; WHERE conditions may
	// only reference primary key columns.
	UpdateCell(ctx context.Context, database, table string, set model.MysqlCellValue, where []model.MysqlCellValue) error
}

// PostgresDataSource extends DataSource with PostgreSQL browser operations.
// Databases are addressed per call so one pooled client can browse beyond its
// configured default database.
type PostgresDataSource interface {
	DataSource
	Databases(ctx context.Context) ([]string, error)
	Schemas(ctx context.Context, database string) ([]string, error)
	Tables(ctx context.Context, database, schema string) ([]model.PostgresTableInfo, error)
	PageRows(ctx context.Context, database, schema, relation, relationKind, where, orderBy string, asc bool, limit, offset int) (model.PostgresPageRowsResult, error)
	// Execute runs each statement of the script on one dedicated connection;
	// a non-empty schema pins search_path first. limit>0 启用服务端分页:
	// SELECT/WITH 语句被子查询包装为仅返回 offset 起的 limit 行并附
	// total_rows,EXPLAIN/SHOW/TABLE/VALUES 等走客户端截断回退。
	Execute(ctx context.Context, database, schema, sqlText string, limit, offset int) ([]model.PostgresStatementResult, error)
	TruncateTable(ctx context.Context, database, schema, relation, relationKind string) error
	PreviewCellUpdate(ctx context.Context, req model.PostgresCellUpdateRequest) (model.PostgresCellUpdatePreview, error)
	UpdateCell(ctx context.Context, req model.PostgresCellUpdateRequest) error
}

// HiveDataSource extends DataSource with the Hive (HiveServer2) browser
// operations: database/table listing, table metadata (DESCRIBE FORMATTED +
// SHOW CREATE TABLE), ROW_NUMBER-window paged rows (Hive 无 OFFSET), a SQL
// console, ACID-only row edits and table-level DDL/export.
type HiveDataSource interface {
	DataSource
	Databases(ctx context.Context) ([]string, error)
	Tables(ctx context.Context, database string) ([]model.HiveTableInfo, error)
	// TableColumns returns the table's metadata bundle (columns/partition
	// columns/transactional/primary key/DDL/table type).
	TableColumns(ctx context.Context, database, table string) (model.HiveTableColumnsResult, error)
	// PageRows returns one page of the table's rows (ROW_NUMBER() OVER()
	// 窗口包装 + COUNT(*) 计数)。
	PageRows(ctx context.Context, database, table string, limit, offset int) (model.HivePageRowsResult, error)
	// Execute runs the SQL script statement by statement; database 非空时先
	// USE 该库。limit>0 启用服务端分页:可包装的 SELECT/WITH 用 ROW_NUMBER
	// 窗口改写并附 total_rows;SHOW/DESCRIBE 类走客户端截断回退。
	Execute(ctx context.Context, database, sqlText string, limit, offset int) ([]model.HiveStatementResult, error)
	// TruncateTable empties the table (MANAGED_TABLE only).
	TruncateTable(ctx context.Context, database, table string) error
	DropTable(ctx context.Context, database, table string) error
	// PreviewCellUpdate renders the display text of the UPDATE and counts the
	// rows matched by the same WHERE conditions (read-only, ACID 表限定).
	PreviewCellUpdate(ctx context.Context, database, table string, set model.HiveCellRef, where []model.HiveCellRef) (model.HiveCellUpdatePreview, error)
	// UpdateCell executes the ACID cell update.
	UpdateCell(ctx context.Context, database, table string, set model.HiveCellRef, where []model.HiveCellRef) error
	// PreviewDeleteRow renders the display text of the DELETE and counts the
	// rows matched by the same WHERE conditions (read-only, ACID 表限定).
	PreviewDeleteRow(ctx context.Context, database, table string, where []model.HiveCellRef) (model.HiveDeleteRowPreview, error)
	DeleteRow(ctx context.Context, database, table string, where []model.HiveCellRef) error
	AlterTable(ctx context.Context, spec HiveAlterTableSpec) error
	ExportTable(ctx context.Context, database, table string) (HiveExportTableResult, error)
}

// EsDataSource extends DataSource with the Elasticsearch/OpenSearch browser
// operations: index listing, paged document rows over REST (_search), mapping
// inspection, document CRUD and a SQL console (endpoint auto-probed per
// server version; pre-6.3 servers report a clear "no SQL capability" error).
type EsDataSource interface {
	DataSource
	// ListIndices lists user indices ("."-prefixed system indices filtered).
	ListIndices(ctx context.Context) ([]model.EsIndexInfo, error)
	// PageRows returns one page of an index's documents; where is the user's
	// query_string fragment (empty = match_all) and orderBy sorts on a field.
	PageRows(ctx context.Context, index, where, orderBy string, asc bool, limit, offset int) (model.EsPageRowsResult, error)
	// Mapping flattens the index mapping into columns (multi-fields included).
	Mapping(ctx context.Context, index string) ([]model.EsColumn, error)
	// GetDoc returns the document's _source JSON text.
	GetDoc(ctx context.Context, index, id string) (string, error)
	// PutDoc replaces the document identified by id with docJSON.
	PutDoc(ctx context.Context, index, id, docJSON string) error
	// CreateDoc indexes a document: an empty id posts to /{index}/_doc (the
	// server generates the _id), a non-empty id PUTs to /{index}/_doc/{id}
	// (upsert — an existing document is overwritten). docJSON must be a JSON
	// object and is sent verbatim; the _id resolved from the response is
	// returned.
	CreateDoc(ctx context.Context, index, id, docJSON string) (string, error)
	// UpdateCell patches one field of the document (value nil → JSON null).
	UpdateCell(ctx context.Context, index, id, column string, value *string) error
	// DeleteDoc removes one document.
	DeleteDoc(ctx context.Context, index, id string) error
	// DeleteByQuery deletes documents matching the DSL query (JSON query text,
	// sent as {"query":...}) and returns the removed count (dangerous, audited
	// upstream). The query must be valid JSON; an empty query is rejected.
	DeleteByQuery(ctx context.Context, index, query string) (int64, error)
	// Execute runs the SQL script statement by statement over the probed SQL
	// endpoint (/_sql, /_xpack/sql or /_plugins/_sql). limit>0 启用服务端分页:
	// SQL 端点无法表达 from/size 时结果在客户端截断(total_rows=-1 除非结果
	// 集已耗尽),本地翻译 select 路径映射为 size/from 并取 hits.total。
	Execute(ctx context.Context, sqlText string, limit, offset int) ([]model.EsStatementResult, error)
	// DSL executes one raw REST request for the DSL console (Kibana Dev Tools
	// style): method/path/body are validated then forwarded verbatim over the
	// regular request channel; every HTTP response (4xx/5xx included) comes
	// back as status+body rather than a Go error.
	DSL(ctx context.Context, method, path, body string) (model.EsDslResult, error)
	// RefreshIndex forces a refresh of the index's shards (POST
	// /{index}/_refresh) so freshly indexed documents become searchable.
	RefreshIndex(ctx context.Context, index string) error
	// ListTemplates lists the legacy index templates (GET /_template, usable
	// on 6.x OSS without X-Pack) with each template's declared order (0 when
	// absent).
	ListTemplates(ctx context.Context) ([]model.EsTemplateInfo, error)
	// GetTemplate returns the template's raw JSON text (GET /_template/{name},
	// the {"<name>":{...}} envelope passed through verbatim).
	GetTemplate(ctx context.Context, name string) (string, error)
	// PutTemplate creates or replaces the legacy index template
	// (PUT /_template/{name}); templateJSON must be valid JSON.
	PutTemplate(ctx context.Context, name, templateJSON string) error
	// DeleteTemplate removes the legacy index template (DELETE /_template/{name}).
	DeleteTemplate(ctx context.Context, name string) error
	// CreateIndex creates the index with the given shard/replica counts
	// (PUT /{index} {"settings":{...}}); the name must pass the ES index-name
	// rules (non-empty, lowercase, no \ / * ? " < > | space , # or control
	// characters, no - _ + prefix).
	CreateIndex(ctx context.Context, index string, shards, replicas int64) error
	// DeleteIndex removes the index (DELETE /{index}).
	DeleteIndex(ctx context.Context, index string) error
	// UpdateIndexSettings applies index-level settings (PUT
	// /{index}/_settings); settingsJSON must be a valid JSON object and is
	// forwarded verbatim.
	UpdateIndexSettings(ctx context.Context, index, settingsJSON string) error
	// ClusterStats aggregates the cluster monitoring metrics in one call
	// from free endpoints only (6.1 OSS compatible): /_cluster/health,
	// /_cat/indices (index/doc/store sums, system indices included),
	// /_cat/nodes (per-node name/ip/roles and heap/disk percentages) and
	// /_template (legacy template count). A failing core request (health,
	// indices, nodes) fails the whole call; a failing template count only
	// zeroes templates_count.
	ClusterStats(ctx context.Context) (model.EsClusterStats, error)
}
