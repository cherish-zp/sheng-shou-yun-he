export namespace backend {
	
	export class ActiveMembersRequest {
	    connection_id: string;
	    group: string;
	    topic: string;
	
	    static createFrom(source: any = {}) {
	        return new ActiveMembersRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.connection_id = source["connection_id"];
	        this.group = source["group"];
	        this.topic = source["topic"];
	    }
	}
	export class AlterTopicConfigRequest {
	    connection_id: string;
	    topic: string;
	    entries: model.TopicConfigEntry[];
	
	    static createFrom(source: any = {}) {
	        return new AlterTopicConfigRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.connection_id = source["connection_id"];
	        this.topic = source["topic"];
	        this.entries = this.convertValues(source["entries"], model.TopicConfigEntry);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class AlterTopicPartitionsRequest {
	    connection_id: string;
	    topic: string;
	    partitions: number;
	
	    static createFrom(source: any = {}) {
	        return new AlterTopicPartitionsRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.connection_id = source["connection_id"];
	        this.topic = source["topic"];
	        this.partitions = source["partitions"];
	    }
	}
	export class AppSettings {
	    readonly_mode: boolean;
	
	    static createFrom(source: any = {}) {
	        return new AppSettings(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.readonly_mode = source["readonly_mode"];
	    }
	}
	export class ApplyUpdateRequest {
	
	
	    static createFrom(source: any = {}) {
	        return new ApplyUpdateRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	
	    }
	}
	export class BatchProduceRequest {
	    connection_id: string;
	    topic: string;
	    partition: number;
	    messages: model.BatchProduceMessage[];
	    compression?: string;
	
	    static createFrom(source: any = {}) {
	        return new BatchProduceRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.connection_id = source["connection_id"];
	        this.topic = source["topic"];
	        this.partition = source["partition"];
	        this.messages = this.convertValues(source["messages"], model.BatchProduceMessage);
	        this.compression = source["compression"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class BuildResultXLSXRequest {
	    columns: string[];
	    rows: string[][];
	    sheet_name: string;
	
	    static createFrom(source: any = {}) {
	        return new BuildResultXLSXRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.columns = source["columns"];
	        this.rows = source["rows"];
	        this.sheet_name = source["sheet_name"];
	    }
	}
	export class CHTablesRequest {
	    connection_id: string;
	    database: string;
	    show_system: boolean;
	
	    static createFrom(source: any = {}) {
	        return new CHTablesRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.connection_id = source["connection_id"];
	        this.database = source["database"];
	        this.show_system = source["show_system"];
	    }
	}
	export class CHTruncateTableRequest {
	    connection_id: string;
	    database: string;
	    table: string;
	    on_cluster?: boolean;
	
	    static createFrom(source: any = {}) {
	        return new CHTruncateTableRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.connection_id = source["connection_id"];
	        this.database = source["database"];
	        this.table = source["table"];
	        this.on_cluster = source["on_cluster"];
	    }
	}
	export class CheckUpdateRequest {
	    current_version: string;
	
	    static createFrom(source: any = {}) {
	        return new CheckUpdateRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.current_version = source["current_version"];
	    }
	}
	export class ConsumeRequest {
	    connection_id: string;
	    topic: string;
	    partition: number;
	    offset: number;
	    timestamp_ms?: number;
	    limit: number;
	
	    static createFrom(source: any = {}) {
	        return new ConsumeRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.connection_id = source["connection_id"];
	        this.topic = source["topic"];
	        this.partition = source["partition"];
	        this.offset = source["offset"];
	        this.timestamp_ms = source["timestamp_ms"];
	        this.limit = source["limit"];
	    }
	}
	export class CreateTopicRequest {
	    connection_id: string;
	    topic: string;
	    partitions: number;
	    replication_factor: number;
	
	    static createFrom(source: any = {}) {
	        return new CreateTopicRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.connection_id = source["connection_id"];
	        this.topic = source["topic"];
	        this.partitions = source["partitions"];
	        this.replication_factor = source["replication_factor"];
	    }
	}
	export class DatabaseExecuteRequest {
	    connection_id: string;
	    database?: string;
	    sql: string;
	    limit?: number;
	    offset?: number;
	
	    static createFrom(source: any = {}) {
	        return new DatabaseExecuteRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.connection_id = source["connection_id"];
	        this.database = source["database"];
	        this.sql = source["sql"];
	        this.limit = source["limit"];
	        this.offset = source["offset"];
	    }
	}
	export class DeleteConsumerGroupRequest {
	    connection_id: string;
	    group: string;
	
	    static createFrom(source: any = {}) {
	        return new DeleteConsumerGroupRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.connection_id = source["connection_id"];
	        this.group = source["group"];
	    }
	}
	export class DeleteSavedQueryRequest {
	    id: string;
	
	    static createFrom(source: any = {}) {
	        return new DeleteSavedQueryRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	    }
	}
	export class DeleteTopicRequest {
	    connection_id: string;
	    topic: string;
	
	    static createFrom(source: any = {}) {
	        return new DeleteTopicRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.connection_id = source["connection_id"];
	        this.topic = source["topic"];
	    }
	}
	export class DeleteTopicsRequest {
	    connection_id: string;
	    names: string[];
	
	    static createFrom(source: any = {}) {
	        return new DeleteTopicsRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.connection_id = source["connection_id"];
	        this.names = source["names"];
	    }
	}
	export class DownloadUpdateRequest {
	    url: string;
	    sha256?: string;
	
	    static createFrom(source: any = {}) {
	        return new DownloadUpdateRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.url = source["url"];
	        this.sha256 = source["sha256"];
	    }
	}
	export class DriverInfo {
	    name: string;
	    library: string;
	    version: string;
	    default_port: number;
	    description: string;
	
	    static createFrom(source: any = {}) {
	        return new DriverInfo(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.name = source["name"];
	        this.library = source["library"];
	        this.version = source["version"];
	        this.default_port = source["default_port"];
	        this.description = source["description"];
	    }
	}
	export class EsCellUpdateRequest {
	    connection_id: string;
	    index: string;
	    id: string;
	    column: string;
	    value?: string;
	
	    static createFrom(source: any = {}) {
	        return new EsCellUpdateRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.connection_id = source["connection_id"];
	        this.index = source["index"];
	        this.id = source["id"];
	        this.column = source["column"];
	        this.value = source["value"];
	    }
	}
	export class EsClusterStatsRequest {
	    connection_id: string;
	
	    static createFrom(source: any = {}) {
	        return new EsClusterStatsRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.connection_id = source["connection_id"];
	    }
	}
	export class EsCreateDocRequest {
	    connection_id: string;
	    index: string;
	    id: string;
	    doc_json: string;
	
	    static createFrom(source: any = {}) {
	        return new EsCreateDocRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.connection_id = source["connection_id"];
	        this.index = source["index"];
	        this.id = source["id"];
	        this.doc_json = source["doc_json"];
	    }
	}
	export class EsCreateIndexRequest {
	    connection_id: string;
	    index: string;
	    shards: number;
	    replicas: number;
	
	    static createFrom(source: any = {}) {
	        return new EsCreateIndexRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.connection_id = source["connection_id"];
	        this.index = source["index"];
	        this.shards = source["shards"];
	        this.replicas = source["replicas"];
	    }
	}
	export class EsDeleteByQueryRequest {
	    connection_id: string;
	    index: string;
	    query: string;
	
	    static createFrom(source: any = {}) {
	        return new EsDeleteByQueryRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.connection_id = source["connection_id"];
	        this.index = source["index"];
	        this.query = source["query"];
	    }
	}
	export class EsDeleteDocRequest {
	    connection_id: string;
	    index: string;
	    id: string;
	
	    static createFrom(source: any = {}) {
	        return new EsDeleteDocRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.connection_id = source["connection_id"];
	        this.index = source["index"];
	        this.id = source["id"];
	    }
	}
	export class EsDeleteIndexRequest {
	    connection_id: string;
	    index: string;
	
	    static createFrom(source: any = {}) {
	        return new EsDeleteIndexRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.connection_id = source["connection_id"];
	        this.index = source["index"];
	    }
	}
	export class EsDeleteTemplateRequest {
	    connection_id: string;
	    name: string;
	
	    static createFrom(source: any = {}) {
	        return new EsDeleteTemplateRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.connection_id = source["connection_id"];
	        this.name = source["name"];
	    }
	}
	export class EsDslRequest {
	    connection_id: string;
	    method: string;
	    path: string;
	    body: string;
	
	    static createFrom(source: any = {}) {
	        return new EsDslRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.connection_id = source["connection_id"];
	        this.method = source["method"];
	        this.path = source["path"];
	        this.body = source["body"];
	    }
	}
	export class EsGetDocRequest {
	    connection_id: string;
	    index: string;
	    id: string;
	
	    static createFrom(source: any = {}) {
	        return new EsGetDocRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.connection_id = source["connection_id"];
	        this.index = source["index"];
	        this.id = source["id"];
	    }
	}
	export class EsGetTemplateRequest {
	    connection_id: string;
	    name: string;
	
	    static createFrom(source: any = {}) {
	        return new EsGetTemplateRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.connection_id = source["connection_id"];
	        this.name = source["name"];
	    }
	}
	export class EsMappingRequest {
	    connection_id: string;
	    index: string;
	
	    static createFrom(source: any = {}) {
	        return new EsMappingRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.connection_id = source["connection_id"];
	        this.index = source["index"];
	    }
	}
	export class EsPageRowsRequest {
	    connection_id: string;
	    index: string;
	    where?: string;
	    order_by?: string;
	    asc: boolean;
	    limit: number;
	    offset: number;
	
	    static createFrom(source: any = {}) {
	        return new EsPageRowsRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.connection_id = source["connection_id"];
	        this.index = source["index"];
	        this.where = source["where"];
	        this.order_by = source["order_by"];
	        this.asc = source["asc"];
	        this.limit = source["limit"];
	        this.offset = source["offset"];
	    }
	}
	export class EsPutDocRequest {
	    connection_id: string;
	    index: string;
	    id: string;
	    doc: string;
	
	    static createFrom(source: any = {}) {
	        return new EsPutDocRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.connection_id = source["connection_id"];
	        this.index = source["index"];
	        this.id = source["id"];
	        this.doc = source["doc"];
	    }
	}
	export class EsPutTemplateRequest {
	    connection_id: string;
	    name: string;
	    template_json: string;
	
	    static createFrom(source: any = {}) {
	        return new EsPutTemplateRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.connection_id = source["connection_id"];
	        this.name = source["name"];
	        this.template_json = source["template_json"];
	    }
	}
	export class EsRefreshIndexRequest {
	    connection_id: string;
	    index: string;
	
	    static createFrom(source: any = {}) {
	        return new EsRefreshIndexRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.connection_id = source["connection_id"];
	        this.index = source["index"];
	    }
	}
	export class EsUpdateIndexSettingsRequest {
	    connection_id: string;
	    index: string;
	    settings_json: string;
	
	    static createFrom(source: any = {}) {
	        return new EsUpdateIndexSettingsRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.connection_id = source["connection_id"];
	        this.index = source["index"];
	        this.settings_json = source["settings_json"];
	    }
	}
	export class ExecuteRequest {
	    connection_id: string;
	    sql: string;
	    limit?: number;
	    offset?: number;
	
	    static createFrom(source: any = {}) {
	        return new ExecuteRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.connection_id = source["connection_id"];
	        this.sql = source["sql"];
	        this.limit = source["limit"];
	        this.offset = source["offset"];
	    }
	}
	export class HiveAlterTableRequest {
	    connection_id: string;
	    database: string;
	    table: string;
	    add_columns: service.HiveColumnDef[];
	    modify_columns: service.HiveColumnDef[];
	    drop_columns: string[];
	
	    static createFrom(source: any = {}) {
	        return new HiveAlterTableRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.connection_id = source["connection_id"];
	        this.database = source["database"];
	        this.table = source["table"];
	        this.add_columns = this.convertValues(source["add_columns"], service.HiveColumnDef);
	        this.modify_columns = this.convertValues(source["modify_columns"], service.HiveColumnDef);
	        this.drop_columns = source["drop_columns"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class HivePageRowsRequest {
	    connection_id: string;
	    database: string;
	    table: string;
	    limit: number;
	    offset: number;
	
	    static createFrom(source: any = {}) {
	        return new HivePageRowsRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.connection_id = source["connection_id"];
	        this.database = source["database"];
	        this.table = source["table"];
	        this.limit = source["limit"];
	        this.offset = source["offset"];
	    }
	}
	export class HiveTableRequest {
	    connection_id: string;
	    database: string;
	    table: string;
	
	    static createFrom(source: any = {}) {
	        return new HiveTableRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.connection_id = source["connection_id"];
	        this.database = source["database"];
	        this.table = source["table"];
	    }
	}
	export class HiveTablesRequest {
	    connection_id: string;
	    database: string;
	
	    static createFrom(source: any = {}) {
	        return new HiveTablesRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.connection_id = source["connection_id"];
	        this.database = source["database"];
	    }
	}
	export class ListSavedQueriesRequest {
	    console_type?: string;
	    connection_id?: string;
	
	    static createFrom(source: any = {}) {
	        return new ListSavedQueriesRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.console_type = source["console_type"];
	        this.connection_id = source["connection_id"];
	    }
	}
	export class MysqlAlterTableRequest {
	    connection_id: string;
	    database: string;
	    table: string;
	    add_columns: service.MysqlColumnDef[];
	    modify_columns: service.MysqlColumnDef[];
	    drop_columns: string[];
	
	    static createFrom(source: any = {}) {
	        return new MysqlAlterTableRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.connection_id = source["connection_id"];
	        this.database = source["database"];
	        this.table = source["table"];
	        this.add_columns = this.convertValues(source["add_columns"], service.MysqlColumnDef);
	        this.modify_columns = this.convertValues(source["modify_columns"], service.MysqlColumnDef);
	        this.drop_columns = source["drop_columns"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class MysqlDropTableRequest {
	    connection_id: string;
	    database: string;
	    table: string;
	
	    static createFrom(source: any = {}) {
	        return new MysqlDropTableRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.connection_id = source["connection_id"];
	        this.database = source["database"];
	        this.table = source["table"];
	    }
	}
	export class MysqlExportTableRequest {
	    connection_id: string;
	    database: string;
	    table: string;
	    include_data: boolean;
	    data_limit?: number;
	    include_ddl: boolean;
	    insert_per_row: boolean;
	    drop_table_if_exists: boolean;
	    strip_auto_increment: boolean;
	    include_create_db: boolean;
	
	    static createFrom(source: any = {}) {
	        return new MysqlExportTableRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.connection_id = source["connection_id"];
	        this.database = source["database"];
	        this.table = source["table"];
	        this.include_data = source["include_data"];
	        this.data_limit = source["data_limit"];
	        this.include_ddl = source["include_ddl"];
	        this.insert_per_row = source["insert_per_row"];
	        this.drop_table_if_exists = source["drop_table_if_exists"];
	        this.strip_auto_increment = source["strip_auto_increment"];
	        this.include_create_db = source["include_create_db"];
	    }
	}
	export class MysqlTableColumnsRequest {
	    connection_id: string;
	    database: string;
	    table: string;
	
	    static createFrom(source: any = {}) {
	        return new MysqlTableColumnsRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.connection_id = source["connection_id"];
	        this.database = source["database"];
	        this.table = source["table"];
	    }
	}
	export class MysqlTableDDLRequest {
	    connection_id: string;
	    database: string;
	    table: string;
	
	    static createFrom(source: any = {}) {
	        return new MysqlTableDDLRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.connection_id = source["connection_id"];
	        this.database = source["database"];
	        this.table = source["table"];
	    }
	}
	export class MysqlTablesRequest {
	    connection_id: string;
	    database: string;
	
	    static createFrom(source: any = {}) {
	        return new MysqlTablesRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.connection_id = source["connection_id"];
	        this.database = source["database"];
	    }
	}
	export class MysqlTruncateTableRequest {
	    connection_id: string;
	    database: string;
	    table: string;
	
	    static createFrom(source: any = {}) {
	        return new MysqlTruncateTableRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.connection_id = source["connection_id"];
	        this.database = source["database"];
	        this.table = source["table"];
	    }
	}
	export class PageRowsRequest {
	    connection_id: string;
	    database: string;
	    table: string;
	    where?: string;
	    order_by?: string;
	    asc: boolean;
	    limit: number;
	    offset: number;
	
	    static createFrom(source: any = {}) {
	        return new PageRowsRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.connection_id = source["connection_id"];
	        this.database = source["database"];
	        this.table = source["table"];
	        this.where = source["where"];
	        this.order_by = source["order_by"];
	        this.asc = source["asc"];
	        this.limit = source["limit"];
	        this.offset = source["offset"];
	    }
	}
	export class PostgresExecuteRequest {
	    connection_id: string;
	    database?: string;
	    schema?: string;
	    sql: string;
	    limit?: number;
	    offset?: number;
	
	    static createFrom(source: any = {}) {
	        return new PostgresExecuteRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.connection_id = source["connection_id"];
	        this.database = source["database"];
	        this.schema = source["schema"];
	        this.sql = source["sql"];
	        this.limit = source["limit"];
	        this.offset = source["offset"];
	    }
	}
	export class PostgresPageRowsRequest {
	    connection_id: string;
	    database: string;
	    schema: string;
	    relation: string;
	    relation_kind?: string;
	    where?: string;
	    order_by?: string;
	    asc: boolean;
	    limit: number;
	    offset: number;
	
	    static createFrom(source: any = {}) {
	        return new PostgresPageRowsRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.connection_id = source["connection_id"];
	        this.database = source["database"];
	        this.schema = source["schema"];
	        this.relation = source["relation"];
	        this.relation_kind = source["relation_kind"];
	        this.where = source["where"];
	        this.order_by = source["order_by"];
	        this.asc = source["asc"];
	        this.limit = source["limit"];
	        this.offset = source["offset"];
	    }
	}
	export class PostgresSchemasRequest {
	    connection_id: string;
	    database: string;
	
	    static createFrom(source: any = {}) {
	        return new PostgresSchemasRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.connection_id = source["connection_id"];
	        this.database = source["database"];
	    }
	}
	export class PostgresTablesRequest {
	    connection_id: string;
	    database: string;
	    schema: string;
	
	    static createFrom(source: any = {}) {
	        return new PostgresTablesRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.connection_id = source["connection_id"];
	        this.database = source["database"];
	        this.schema = source["schema"];
	    }
	}
	export class PostgresTruncateTableRequest {
	    connection_id: string;
	    database: string;
	    schema: string;
	    relation: string;
	    relation_kind: string;
	
	    static createFrom(source: any = {}) {
	        return new PostgresTruncateTableRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.connection_id = source["connection_id"];
	        this.database = source["database"];
	        this.schema = source["schema"];
	        this.relation = source["relation"];
	        this.relation_kind = source["relation_kind"];
	    }
	}
	export class ProduceRequest {
	    connection_id: string;
	    topic: string;
	    partition: number;
	    key: string;
	    value: string;
	    compression?: string;
	
	    static createFrom(source: any = {}) {
	        return new ProduceRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.connection_id = source["connection_id"];
	        this.topic = source["topic"];
	        this.partition = source["partition"];
	        this.key = source["key"];
	        this.value = source["value"];
	        this.compression = source["compression"];
	    }
	}
	export class QueryFileContent {
	    content: string;
	    connection_id: string;
	    database: string;
	    schema: string;
	
	    static createFrom(source: any = {}) {
	        return new QueryFileContent(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.content = source["content"];
	        this.connection_id = source["connection_id"];
	        this.database = source["database"];
	        this.schema = source["schema"];
	    }
	}
	export class QueryFileDeleteRequest {
	    dir: string;
	    name: string;
	
	    static createFrom(source: any = {}) {
	        return new QueryFileDeleteRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.dir = source["dir"];
	        this.name = source["name"];
	    }
	}
	export class QueryFileListRequest {
	    dir: string;
	
	    static createFrom(source: any = {}) {
	        return new QueryFileListRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.dir = source["dir"];
	    }
	}
	export class QueryFileReadRequest {
	    dir: string;
	    name: string;
	
	    static createFrom(source: any = {}) {
	        return new QueryFileReadRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.dir = source["dir"];
	        this.name = source["name"];
	    }
	}
	export class QueryFileWriteRequest {
	    dir: string;
	    name: string;
	    content: string;
	    connection_id?: string;
	    schema?: string;
	    database?: string;
	
	    static createFrom(source: any = {}) {
	        return new QueryFileWriteRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.dir = source["dir"];
	        this.name = source["name"];
	        this.content = source["content"];
	        this.connection_id = source["connection_id"];
	        this.schema = source["schema"];
	        this.database = source["database"];
	    }
	}
	export class RedisDeleteKeysRequest {
	    connection_id: string;
	    db: number;
	    keys: string[];
	
	    static createFrom(source: any = {}) {
	        return new RedisDeleteKeysRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.connection_id = source["connection_id"];
	        this.db = source["db"];
	        this.keys = source["keys"];
	    }
	}
	export class RedisFlushRequest {
	    connection_id: string;
	    db: number;
	
	    static createFrom(source: any = {}) {
	        return new RedisFlushRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.connection_id = source["connection_id"];
	        this.db = source["db"];
	    }
	}
	export class RedisHashFieldRequest {
	    connection_id: string;
	    db: number;
	    key: string;
	    field: string;
	    value?: string;
	
	    static createFrom(source: any = {}) {
	        return new RedisHashFieldRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.connection_id = source["connection_id"];
	        this.db = source["db"];
	        this.key = source["key"];
	        this.field = source["field"];
	        this.value = source["value"];
	    }
	}
	export class RedisKeyRequest {
	    connection_id: string;
	    db: number;
	    key: string;
	    new_key?: string;
	    ttl_seconds?: number;
	
	    static createFrom(source: any = {}) {
	        return new RedisKeyRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.connection_id = source["connection_id"];
	        this.db = source["db"];
	        this.key = source["key"];
	        this.new_key = source["new_key"];
	        this.ttl_seconds = source["ttl_seconds"];
	    }
	}
	export class RedisListIndexRequest {
	    connection_id: string;
	    db: number;
	    key: string;
	    index: number;
	    value?: string;
	
	    static createFrom(source: any = {}) {
	        return new RedisListIndexRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.connection_id = source["connection_id"];
	        this.db = source["db"];
	        this.key = source["key"];
	        this.index = source["index"];
	        this.value = source["value"];
	    }
	}
	export class RedisListPushRequest {
	    connection_id: string;
	    db: number;
	    key: string;
	    value: string;
	    at_head: boolean;
	
	    static createFrom(source: any = {}) {
	        return new RedisListPushRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.connection_id = source["connection_id"];
	        this.db = source["db"];
	        this.key = source["key"];
	        this.value = source["value"];
	        this.at_head = source["at_head"];
	    }
	}
	export class RedisScanRequest {
	    connection_id: string;
	    db: number;
	    cursor: number;
	    match: string;
	    count: number;
	
	    static createFrom(source: any = {}) {
	        return new RedisScanRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.connection_id = source["connection_id"];
	        this.db = source["db"];
	        this.cursor = source["cursor"];
	        this.match = source["match"];
	        this.count = source["count"];
	    }
	}
	export class RedisScanResult {
	    cursor: number;
	    keys: model.RedisKeyInfo[];
	
	    static createFrom(source: any = {}) {
	        return new RedisScanResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.cursor = source["cursor"];
	        this.keys = this.convertValues(source["keys"], model.RedisKeyInfo);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class RedisSetMemberRequest {
	    connection_id: string;
	    db: number;
	    key: string;
	    member: string;
	
	    static createFrom(source: any = {}) {
	        return new RedisSetMemberRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.connection_id = source["connection_id"];
	        this.db = source["db"];
	        this.key = source["key"];
	        this.member = source["member"];
	    }
	}
	export class RedisSetStringRequest {
	    connection_id: string;
	    db: number;
	    key: string;
	    value: string;
	    ttl_seconds?: number;
	
	    static createFrom(source: any = {}) {
	        return new RedisSetStringRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.connection_id = source["connection_id"];
	        this.db = source["db"];
	        this.key = source["key"];
	        this.value = source["value"];
	        this.ttl_seconds = source["ttl_seconds"];
	    }
	}
	export class RedisZSetMemberRequest {
	    connection_id: string;
	    db: number;
	    key: string;
	    member: string;
	    score?: number;
	
	    static createFrom(source: any = {}) {
	        return new RedisZSetMemberRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.connection_id = source["connection_id"];
	        this.db = source["db"];
	        this.key = source["key"];
	        this.member = source["member"];
	        this.score = source["score"];
	    }
	}
	export class ResetOffsetRequest {
	    connection_id: string;
	    group: string;
	    topic: string;
	    mode: string;
	    timestamp_ms?: number;
	    per_partition_offsets?: Record<number, number>;
	
	    static createFrom(source: any = {}) {
	        return new ResetOffsetRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.connection_id = source["connection_id"];
	        this.group = source["group"];
	        this.topic = source["topic"];
	        this.mode = source["mode"];
	        this.timestamp_ms = source["timestamp_ms"];
	        this.per_partition_offsets = source["per_partition_offsets"];
	    }
	}
	export class SaveBinaryFileRequest {
	    filename: string;
	    content_base64: string;
	    mime?: string;
	
	    static createFrom(source: any = {}) {
	        return new SaveBinaryFileRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.filename = source["filename"];
	        this.content_base64 = source["content_base64"];
	        this.mime = source["mime"];
	    }
	}
	export class SaveSavedQueryRequest {
	    name: string;
	    console_type: string;
	    connection_id: string;
	    content: string;
	
	    static createFrom(source: any = {}) {
	        return new SaveSavedQueryRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.name = source["name"];
	        this.console_type = source["console_type"];
	        this.connection_id = source["connection_id"];
	        this.content = source["content"];
	    }
	}
	export class SaveTextFileRequest {
	    filename: string;
	    content: string;
	    mime?: string;
	
	    static createFrom(source: any = {}) {
	        return new SaveTextFileRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.filename = source["filename"];
	        this.content = source["content"];
	        this.mime = source["mime"];
	    }
	}
	export class SetAppSettingsRequest {
	    readonly_mode: boolean;
	
	    static createFrom(source: any = {}) {
	        return new SetAppSettingsRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.readonly_mode = source["readonly_mode"];
	    }
	}
	export class TestCHConnectionRequest {
	    connection_id?: string;
	    config: model.ClickHouseConfig;
	
	    static createFrom(source: any = {}) {
	        return new TestCHConnectionRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.connection_id = source["connection_id"];
	        this.config = this.convertValues(source["config"], model.ClickHouseConfig);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class TestConnectionRequest {
	    connection_id?: string;
	    config: model.KafkaConfig;
	
	    static createFrom(source: any = {}) {
	        return new TestConnectionRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.connection_id = source["connection_id"];
	        this.config = this.convertValues(source["config"], model.KafkaConfig);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class TestESConnectionRequest {
	    connection_id?: string;
	    config: model.EsConfig;
	
	    static createFrom(source: any = {}) {
	        return new TestESConnectionRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.connection_id = source["connection_id"];
	        this.config = this.convertValues(source["config"], model.EsConfig);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class TestHiveConnectionRequest {
	    connection_id?: string;
	    config: model.HiveConfig;
	
	    static createFrom(source: any = {}) {
	        return new TestHiveConnectionRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.connection_id = source["connection_id"];
	        this.config = this.convertValues(source["config"], model.HiveConfig);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class TestMysqlConnectionRequest {
	    connection_id?: string;
	    config: model.MysqlConfig;
	
	    static createFrom(source: any = {}) {
	        return new TestMysqlConnectionRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.connection_id = source["connection_id"];
	        this.config = this.convertValues(source["config"], model.MysqlConfig);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class TestPostgresConnectionRequest {
	    connection_id?: string;
	    config: model.PostgresConfig;
	
	    static createFrom(source: any = {}) {
	        return new TestPostgresConnectionRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.connection_id = source["connection_id"];
	        this.config = this.convertValues(source["config"], model.PostgresConfig);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class TestRedisConnectionRequest {
	    connection_id?: string;
	    config: model.RedisConfig;
	
	    static createFrom(source: any = {}) {
	        return new TestRedisConnectionRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.connection_id = source["connection_id"];
	        this.config = this.convertValues(source["config"], model.RedisConfig);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class UpdateCheckResult {
	    has_update: boolean;
	    latest_version: string;
	    notes?: string;
	    download_url?: string;
	    sha256?: string;
	
	    static createFrom(source: any = {}) {
	        return new UpdateCheckResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.has_update = source["has_update"];
	        this.latest_version = source["latest_version"];
	        this.notes = source["notes"];
	        this.download_url = source["download_url"];
	        this.sha256 = source["sha256"];
	    }
	}
	export class UpdateConnectionRequest {
	    id: string;
	    name: string;
	    type?: string;
	    config: number[];
	
	    static createFrom(source: any = {}) {
	        return new UpdateConnectionRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.name = source["name"];
	        this.type = source["type"];
	        this.config = source["config"];
	    }
	}
	export class UpdateProgressInfo {
	    phase: string;
	    percent: number;
	    error?: string;
	
	    static createFrom(source: any = {}) {
	        return new UpdateProgressInfo(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.phase = source["phase"];
	        this.percent = source["percent"];
	        this.error = source["error"];
	    }
	}
	export class UpdateSavedQueryRequest {
	    id: string;
	    name: string;
	    content: string;
	
	    static createFrom(source: any = {}) {
	        return new UpdateSavedQueryRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.name = source["name"];
	        this.content = source["content"];
	    }
	}

}

export namespace model {
	
	export class ActiveConsumer {
	    member_id: string;
	    client_id: string;
	    client_host: string;
	    partitions: number[];
	
	    static createFrom(source: any = {}) {
	        return new ActiveConsumer(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.member_id = source["member_id"];
	        this.client_id = source["client_id"];
	        this.client_host = source["client_host"];
	        this.partitions = source["partitions"];
	    }
	}
	export class ActiveProducer {
	    topic: string;
	    partition: number;
	    producer_id: number;
	    producer_epoch: number;
	    last_sequence: number;
	    last_timestamp: number;
	    leader: number;
	
	    static createFrom(source: any = {}) {
	        return new ActiveProducer(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.topic = source["topic"];
	        this.partition = source["partition"];
	        this.producer_id = source["producer_id"];
	        this.producer_epoch = source["producer_epoch"];
	        this.last_sequence = source["last_sequence"];
	        this.last_timestamp = source["last_timestamp"];
	        this.leader = source["leader"];
	    }
	}
	export class AuditEntry {
	    id?: number;
	    connection_id: string;
	    action: string;
	    target: string;
	    result: string;
	    detail?: string;
	    timestamp: number;
	
	    static createFrom(source: any = {}) {
	        return new AuditEntry(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.connection_id = source["connection_id"];
	        this.action = source["action"];
	        this.target = source["target"];
	        this.result = source["result"];
	        this.detail = source["detail"];
	        this.timestamp = source["timestamp"];
	    }
	}
	export class BatchProduceMessage {
	    key: string;
	    value: string;
	
	    static createFrom(source: any = {}) {
	        return new BatchProduceMessage(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.key = source["key"];
	        this.value = source["value"];
	    }
	}
	export class BrokerInfo {
	    id: number;
	    host: string;
	    port: number;
	    rack: string;
	    version: string;
	    online: boolean;
	
	    static createFrom(source: any = {}) {
	        return new BrokerInfo(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.host = source["host"];
	        this.port = source["port"];
	        this.rack = source["rack"];
	        this.version = source["version"];
	        this.online = source["online"];
	    }
	}
	export class CHCellUpdatePreview {
	    statement: string;
	    matched_rows: number;
	
	    static createFrom(source: any = {}) {
	        return new CHCellUpdatePreview(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.statement = source["statement"];
	        this.matched_rows = source["matched_rows"];
	    }
	}
	export class CHCellValue {
	    column: string;
	    type: string;
	    value?: string;
	
	    static createFrom(source: any = {}) {
	        return new CHCellValue(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.column = source["column"];
	        this.type = source["type"];
	        this.value = source["value"];
	    }
	}
	export class CHCellUpdateRequest {
	    connection_id: string;
	    database: string;
	    table: string;
	    set: CHCellValue;
	    where: CHCellValue[];
	
	    static createFrom(source: any = {}) {
	        return new CHCellUpdateRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.connection_id = source["connection_id"];
	        this.database = source["database"];
	        this.table = source["table"];
	        this.set = this.convertValues(source["set"], CHCellValue);
	        this.where = this.convertValues(source["where"], CHCellValue);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	
	export class CHColumn {
	    name: string;
	    type: string;
	    comment?: string;
	
	    static createFrom(source: any = {}) {
	        return new CHColumn(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.name = source["name"];
	        this.type = source["type"];
	        this.comment = source["comment"];
	    }
	}
	export class CHPageRowsResult {
	    columns: CHColumn[];
	    rows: string[][];
	    engine: string;
	    total_rows?: number;
	    primary_key: string[];
	
	    static createFrom(source: any = {}) {
	        return new CHPageRowsResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.columns = this.convertValues(source["columns"], CHColumn);
	        this.rows = source["rows"];
	        this.engine = source["engine"];
	        this.total_rows = source["total_rows"];
	        this.primary_key = source["primary_key"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class CHStatementResult {
	    sql: string;
	    duration_ms: number;
	    error?: string;
	    columns?: CHColumn[];
	    rows?: string[][];
	    total_rows?: number;
	
	    static createFrom(source: any = {}) {
	        return new CHStatementResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.sql = source["sql"];
	        this.duration_ms = source["duration_ms"];
	        this.error = source["error"];
	        this.columns = this.convertValues(source["columns"], CHColumn);
	        this.rows = source["rows"];
	        this.total_rows = source["total_rows"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class CHTableInfo {
	    name: string;
	    engine: string;
	    total_rows?: number;
	
	    static createFrom(source: any = {}) {
	        return new CHTableInfo(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.name = source["name"];
	        this.engine = source["engine"];
	        this.total_rows = source["total_rows"];
	    }
	}
	export class ClickHouseConfig {
	    hosts: string[];
	    username: string;
	    password?: string;
	    database: string;
	    tls?: boolean;
	    protocol?: string;
	
	    static createFrom(source: any = {}) {
	        return new ClickHouseConfig(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.hosts = source["hosts"];
	        this.username = source["username"];
	        this.password = source["password"];
	        this.database = source["database"];
	        this.tls = source["tls"];
	        this.protocol = source["protocol"];
	    }
	}
	export class ClusterHealth {
	    cluster_id: string;
	    controller_id: number;
	    kafka_version: string;
	    brokers: BrokerInfo[];
	    under_replicated_partitions: number;
	
	    static createFrom(source: any = {}) {
	        return new ClusterHealth(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.cluster_id = source["cluster_id"];
	        this.controller_id = source["controller_id"];
	        this.kafka_version = source["kafka_version"];
	        this.brokers = this.convertValues(source["brokers"], BrokerInfo);
	        this.under_replicated_partitions = source["under_replicated_partitions"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class Connection {
	    id: string;
	    name: string;
	    type: string;
	    config: number[];
	    created_at: number;
	    updated_at: number;
	    sort_order: number;
	
	    static createFrom(source: any = {}) {
	        return new Connection(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.name = source["name"];
	        this.type = source["type"];
	        this.config = source["config"];
	        this.created_at = source["created_at"];
	        this.updated_at = source["updated_at"];
	        this.sort_order = source["sort_order"];
	    }
	}
	export class ConsumerGroup {
	    name: string;
	    state: string;
	    topics: Record<string, Array<PartitionLag>>;
	
	    static createFrom(source: any = {}) {
	        return new ConsumerGroup(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.name = source["name"];
	        this.state = source["state"];
	        this.topics = this.convertValues(source["topics"], Array<PartitionLag>, true);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class EsNodeInfo {
	    name: string;
	    ip: string;
	    roles: string;
	    heap_percent: number;
	    disk_percent: number;
	
	    static createFrom(source: any = {}) {
	        return new EsNodeInfo(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.name = source["name"];
	        this.ip = source["ip"];
	        this.roles = source["roles"];
	        this.heap_percent = source["heap_percent"];
	        this.disk_percent = source["disk_percent"];
	    }
	}
	export class EsClusterStats {
	    cluster_name: string;
	    status: string;
	    number_of_nodes: number;
	    number_of_data_nodes: number;
	    active_shards: number;
	    active_primary_shards: number;
	    relocating_shards: number;
	    unassigned_shards: number;
	    indices_count: number;
	    docs_count: number;
	    store_size_bytes: number;
	    templates_count: number;
	    nodes: EsNodeInfo[];
	
	    static createFrom(source: any = {}) {
	        return new EsClusterStats(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.cluster_name = source["cluster_name"];
	        this.status = source["status"];
	        this.number_of_nodes = source["number_of_nodes"];
	        this.number_of_data_nodes = source["number_of_data_nodes"];
	        this.active_shards = source["active_shards"];
	        this.active_primary_shards = source["active_primary_shards"];
	        this.relocating_shards = source["relocating_shards"];
	        this.unassigned_shards = source["unassigned_shards"];
	        this.indices_count = source["indices_count"];
	        this.docs_count = source["docs_count"];
	        this.store_size_bytes = source["store_size_bytes"];
	        this.templates_count = source["templates_count"];
	        this.nodes = this.convertValues(source["nodes"], EsNodeInfo);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class EsColumn {
	    name: string;
	    type: string;
	    comment?: string;
	
	    static createFrom(source: any = {}) {
	        return new EsColumn(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.name = source["name"];
	        this.type = source["type"];
	        this.comment = source["comment"];
	    }
	}
	export class EsConfig {
	    hosts: string[];
	    username: string;
	    password?: string;
	    api_key?: string;
	    auth_mode?: string;
	    tls_mode?: string;
	
	    static createFrom(source: any = {}) {
	        return new EsConfig(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.hosts = source["hosts"];
	        this.username = source["username"];
	        this.password = source["password"];
	        this.api_key = source["api_key"];
	        this.auth_mode = source["auth_mode"];
	        this.tls_mode = source["tls_mode"];
	    }
	}
	export class EsDoc {
	    id: string;
	    source: string;
	
	    static createFrom(source: any = {}) {
	        return new EsDoc(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.source = source["source"];
	    }
	}
	export class EsDslResult {
	    status: number;
	    body: string;
	
	    static createFrom(source: any = {}) {
	        return new EsDslResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.status = source["status"];
	        this.body = source["body"];
	    }
	}
	export class EsIndexInfo {
	    name: string;
	    docs_count: number;
	    store_size_bytes: number;
	
	    static createFrom(source: any = {}) {
	        return new EsIndexInfo(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.name = source["name"];
	        this.docs_count = source["docs_count"];
	        this.store_size_bytes = source["store_size_bytes"];
	    }
	}
	
	export class EsPageRowsResult {
	    columns: EsColumn[];
	    rows: string[][];
	    total_rows: number;
	    primary_key: string[];
	    engine: string;
	
	    static createFrom(source: any = {}) {
	        return new EsPageRowsResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.columns = this.convertValues(source["columns"], EsColumn);
	        this.rows = source["rows"];
	        this.total_rows = source["total_rows"];
	        this.primary_key = source["primary_key"];
	        this.engine = source["engine"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class EsStatementResult {
	    sql: string;
	    duration_ms: number;
	    error?: string;
	    columns?: EsColumn[];
	    rows?: string[][];
	    total_rows?: number;
	
	    static createFrom(source: any = {}) {
	        return new EsStatementResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.sql = source["sql"];
	        this.duration_ms = source["duration_ms"];
	        this.error = source["error"];
	        this.columns = this.convertValues(source["columns"], EsColumn);
	        this.rows = source["rows"];
	        this.total_rows = source["total_rows"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class EsTemplateContent {
	    template_json: string;
	
	    static createFrom(source: any = {}) {
	        return new EsTemplateContent(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.template_json = source["template_json"];
	    }
	}
	export class EsTemplateInfo {
	    name: string;
	    order: number;
	
	    static createFrom(source: any = {}) {
	        return new EsTemplateInfo(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.name = source["name"];
	        this.order = source["order"];
	    }
	}
	export class GroupMember {
	    member_id: string;
	    client_id: string;
	    host: string;
	    assignment: Record<string, Array<number>>;
	
	    static createFrom(source: any = {}) {
	        return new GroupMember(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.member_id = source["member_id"];
	        this.client_id = source["client_id"];
	        this.host = source["host"];
	        this.assignment = source["assignment"];
	    }
	}
	export class GroupDetail {
	    group: string;
	    state: string;
	    protocol_type: string;
	    members: GroupMember[];
	
	    static createFrom(source: any = {}) {
	        return new GroupDetail(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.group = source["group"];
	        this.state = source["state"];
	        this.protocol_type = source["protocol_type"];
	        this.members = this.convertValues(source["members"], GroupMember);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	
	export class HashField {
	    field: string;
	    value: string;
	
	    static createFrom(source: any = {}) {
	        return new HashField(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.field = source["field"];
	        this.value = source["value"];
	    }
	}
	export class Header {
	    key: string;
	    value: string;
	
	    static createFrom(source: any = {}) {
	        return new Header(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.key = source["key"];
	        this.value = source["value"];
	    }
	}
	export class HiveCellRef {
	    column: string;
	    type: string;
	    value?: string;
	
	    static createFrom(source: any = {}) {
	        return new HiveCellRef(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.column = source["column"];
	        this.type = source["type"];
	        this.value = source["value"];
	    }
	}
	export class HiveCellUpdatePreview {
	    statement: string;
	    matched_rows: number;
	
	    static createFrom(source: any = {}) {
	        return new HiveCellUpdatePreview(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.statement = source["statement"];
	        this.matched_rows = source["matched_rows"];
	    }
	}
	export class HiveCellUpdateRequest {
	    connection_id: string;
	    database: string;
	    table: string;
	    set: HiveCellRef;
	    where: HiveCellRef[];
	
	    static createFrom(source: any = {}) {
	        return new HiveCellUpdateRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.connection_id = source["connection_id"];
	        this.database = source["database"];
	        this.table = source["table"];
	        this.set = this.convertValues(source["set"], HiveCellRef);
	        this.where = this.convertValues(source["where"], HiveCellRef);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class HiveColumn {
	    name: string;
	    type: string;
	    comment?: string;
	
	    static createFrom(source: any = {}) {
	        return new HiveColumn(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.name = source["name"];
	        this.type = source["type"];
	        this.comment = source["comment"];
	    }
	}
	export class HiveKerberosConfig {
	    principal: string;
	    keytab: string;
	    krb5_conf?: string;
	
	    static createFrom(source: any = {}) {
	        return new HiveKerberosConfig(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.principal = source["principal"];
	        this.keytab = source["keytab"];
	        this.krb5_conf = source["krb5_conf"];
	    }
	}
	export class HiveConfig {
	    host: string;
	    port: number;
	    auth_mode: string;
	    username?: string;
	    password?: string;
	    database?: string;
	    transport?: string;
	    kerberos?: HiveKerberosConfig;
	
	    static createFrom(source: any = {}) {
	        return new HiveConfig(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.host = source["host"];
	        this.port = source["port"];
	        this.auth_mode = source["auth_mode"];
	        this.username = source["username"];
	        this.password = source["password"];
	        this.database = source["database"];
	        this.transport = source["transport"];
	        this.kerberos = this.convertValues(source["kerberos"], HiveKerberosConfig);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class HiveDeleteRowPreview {
	    statement: string;
	    matched_rows: number;
	
	    static createFrom(source: any = {}) {
	        return new HiveDeleteRowPreview(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.statement = source["statement"];
	        this.matched_rows = source["matched_rows"];
	    }
	}
	export class HiveDeleteRowRequest {
	    connection_id: string;
	    database: string;
	    table: string;
	    where: HiveCellRef[];
	
	    static createFrom(source: any = {}) {
	        return new HiveDeleteRowRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.connection_id = source["connection_id"];
	        this.database = source["database"];
	        this.table = source["table"];
	        this.where = this.convertValues(source["where"], HiveCellRef);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	
	export class HivePageRowsResult {
	    columns: HiveColumn[];
	    rows: string[][];
	    total_rows: number;
	
	    static createFrom(source: any = {}) {
	        return new HivePageRowsResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.columns = this.convertValues(source["columns"], HiveColumn);
	        this.rows = source["rows"];
	        this.total_rows = source["total_rows"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class HiveStatementResult {
	    sql: string;
	    duration_ms: number;
	    error?: string;
	    columns?: HiveColumn[];
	    rows?: string[][];
	    total_rows?: number;
	
	    static createFrom(source: any = {}) {
	        return new HiveStatementResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.sql = source["sql"];
	        this.duration_ms = source["duration_ms"];
	        this.error = source["error"];
	        this.columns = this.convertValues(source["columns"], HiveColumn);
	        this.rows = source["rows"];
	        this.total_rows = source["total_rows"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class HiveTableColumnsResult {
	    columns: HiveColumn[];
	    partition_columns: HiveColumn[];
	    transactional: boolean;
	    primary_key: string[];
	    ddl: string;
	    table_type: string;
	
	    static createFrom(source: any = {}) {
	        return new HiveTableColumnsResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.columns = this.convertValues(source["columns"], HiveColumn);
	        this.partition_columns = this.convertValues(source["partition_columns"], HiveColumn);
	        this.transactional = source["transactional"];
	        this.primary_key = source["primary_key"];
	        this.ddl = source["ddl"];
	        this.table_type = source["table_type"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class HiveTableInfo {
	    name: string;
	
	    static createFrom(source: any = {}) {
	        return new HiveTableInfo(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.name = source["name"];
	    }
	}
	export class TLSConfig {
	    enabled: boolean;
	    ca_cert?: string;
	    insecure_skip_verify?: boolean;
	
	    static createFrom(source: any = {}) {
	        return new TLSConfig(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.enabled = source["enabled"];
	        this.ca_cert = source["ca_cert"];
	        this.insecure_skip_verify = source["insecure_skip_verify"];
	    }
	}
	export class SASLConfig {
	    enabled: boolean;
	    mechanism: string;
	    username: string;
	    password: string;
	    principal?: string;
	    keytab_path?: string;
	    krb5_conf_path?: string;
	    service_name?: string;
	
	    static createFrom(source: any = {}) {
	        return new SASLConfig(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.enabled = source["enabled"];
	        this.mechanism = source["mechanism"];
	        this.username = source["username"];
	        this.password = source["password"];
	        this.principal = source["principal"];
	        this.keytab_path = source["keytab_path"];
	        this.krb5_conf_path = source["krb5_conf_path"];
	        this.service_name = source["service_name"];
	    }
	}
	export class KafkaConfig {
	    bootstrap_servers: string[];
	    security_protocol?: string;
	    sasl?: SASLConfig;
	    tls?: TLSConfig;
	
	    static createFrom(source: any = {}) {
	        return new KafkaConfig(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.bootstrap_servers = source["bootstrap_servers"];
	        this.security_protocol = source["security_protocol"];
	        this.sasl = this.convertValues(source["sasl"], SASLConfig);
	        this.tls = this.convertValues(source["tls"], TLSConfig);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class Message {
	    partition: number;
	    offset: number;
	    timestamp: number;
	    key: string;
	    value: string;
	    headers: Header[];
	
	    static createFrom(source: any = {}) {
	        return new Message(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.partition = source["partition"];
	        this.offset = source["offset"];
	        this.timestamp = source["timestamp"];
	        this.key = source["key"];
	        this.value = source["value"];
	        this.headers = this.convertValues(source["headers"], Header);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class MysqlCellUpdatePreview {
	    statement: string;
	    matched_rows: number;
	
	    static createFrom(source: any = {}) {
	        return new MysqlCellUpdatePreview(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.statement = source["statement"];
	        this.matched_rows = source["matched_rows"];
	    }
	}
	export class MysqlCellValue {
	    column: string;
	    value?: string;
	
	    static createFrom(source: any = {}) {
	        return new MysqlCellValue(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.column = source["column"];
	        this.value = source["value"];
	    }
	}
	export class MysqlCellUpdateRequest {
	    connection_id: string;
	    database: string;
	    table: string;
	    set: MysqlCellValue;
	    where: MysqlCellValue[];
	
	    static createFrom(source: any = {}) {
	        return new MysqlCellUpdateRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.connection_id = source["connection_id"];
	        this.database = source["database"];
	        this.table = source["table"];
	        this.set = this.convertValues(source["set"], MysqlCellValue);
	        this.where = this.convertValues(source["where"], MysqlCellValue);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	
	export class MysqlColumn {
	    name: string;
	    type: string;
	    comment?: string;
	    is_in_primary_key: boolean;
	
	    static createFrom(source: any = {}) {
	        return new MysqlColumn(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.name = source["name"];
	        this.type = source["type"];
	        this.comment = source["comment"];
	        this.is_in_primary_key = source["is_in_primary_key"];
	    }
	}
	export class SSHTunnelConfig {
	    enabled: boolean;
	    host: string;
	    port: number;
	    username: string;
	    auth_type?: string;
	    password?: string;
	    private_key?: string;
	    passphrase?: string;
	
	    static createFrom(source: any = {}) {
	        return new SSHTunnelConfig(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.enabled = source["enabled"];
	        this.host = source["host"];
	        this.port = source["port"];
	        this.username = source["username"];
	        this.auth_type = source["auth_type"];
	        this.password = source["password"];
	        this.private_key = source["private_key"];
	        this.passphrase = source["passphrase"];
	    }
	}
	export class MysqlConfig {
	    host: string;
	    port: number;
	    username: string;
	    password?: string;
	    database: string;
	    tls_mode?: string;
	    ssh?: SSHTunnelConfig;
	
	    static createFrom(source: any = {}) {
	        return new MysqlConfig(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.host = source["host"];
	        this.port = source["port"];
	        this.username = source["username"];
	        this.password = source["password"];
	        this.database = source["database"];
	        this.tls_mode = source["tls_mode"];
	        this.ssh = this.convertValues(source["ssh"], SSHTunnelConfig);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class MysqlPageRowsResult {
	    columns: MysqlColumn[];
	    rows: string[][];
	    total_rows: number;
	    primary_key: string[];
	    engine: string;
	
	    static createFrom(source: any = {}) {
	        return new MysqlPageRowsResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.columns = this.convertValues(source["columns"], MysqlColumn);
	        this.rows = source["rows"];
	        this.total_rows = source["total_rows"];
	        this.primary_key = source["primary_key"];
	        this.engine = source["engine"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class MysqlStatementResult {
	    sql: string;
	    duration_ms: number;
	    error?: string;
	    columns?: MysqlColumn[];
	    rows?: string[][];
	    primary_key?: string[];
	    source_database?: string;
	    source_table?: string;
	    total_rows?: number;
	
	    static createFrom(source: any = {}) {
	        return new MysqlStatementResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.sql = source["sql"];
	        this.duration_ms = source["duration_ms"];
	        this.error = source["error"];
	        this.columns = this.convertValues(source["columns"], MysqlColumn);
	        this.rows = source["rows"];
	        this.primary_key = source["primary_key"];
	        this.source_database = source["source_database"];
	        this.source_table = source["source_table"];
	        this.total_rows = source["total_rows"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class MysqlTableInfo {
	    name: string;
	    engine: string;
	    table_rows?: number;
	    comment?: string;
	
	    static createFrom(source: any = {}) {
	        return new MysqlTableInfo(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.name = source["name"];
	        this.engine = source["engine"];
	        this.table_rows = source["table_rows"];
	        this.comment = source["comment"];
	    }
	}
	export class Partition {
	    id: number;
	    leader: number;
	    replicas: number[];
	    isr: number[];
	
	    static createFrom(source: any = {}) {
	        return new Partition(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.leader = source["leader"];
	        this.replicas = source["replicas"];
	        this.isr = source["isr"];
	    }
	}
	export class PartitionLag {
	    partition: number;
	    current_offset: number;
	    log_end_offset: number;
	    lag: number;
	    member_id?: string;
	    client_id?: string;
	    client_host?: string;
	
	    static createFrom(source: any = {}) {
	        return new PartitionLag(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.partition = source["partition"];
	        this.current_offset = source["current_offset"];
	        this.log_end_offset = source["log_end_offset"];
	        this.lag = source["lag"];
	        this.member_id = source["member_id"];
	        this.client_id = source["client_id"];
	        this.client_host = source["client_host"];
	    }
	}
	export class PostgresCellUpdatePreview {
	    statement: string;
	    matched_rows: number;
	
	    static createFrom(source: any = {}) {
	        return new PostgresCellUpdatePreview(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.statement = source["statement"];
	        this.matched_rows = source["matched_rows"];
	    }
	}
	export class PostgresCellValue {
	    column: string;
	    value?: string;
	
	    static createFrom(source: any = {}) {
	        return new PostgresCellValue(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.column = source["column"];
	        this.value = source["value"];
	    }
	}
	export class PostgresCellUpdateRequest {
	    connection_id: string;
	    database: string;
	    schema: string;
	    relation: string;
	    relation_kind: string;
	    set: PostgresCellValue;
	    where: PostgresCellValue[];
	
	    static createFrom(source: any = {}) {
	        return new PostgresCellUpdateRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.connection_id = source["connection_id"];
	        this.database = source["database"];
	        this.schema = source["schema"];
	        this.relation = source["relation"];
	        this.relation_kind = source["relation_kind"];
	        this.set = this.convertValues(source["set"], PostgresCellValue);
	        this.where = this.convertValues(source["where"], PostgresCellValue);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	
	export class PostgresColumn {
	    name: string;
	    type: string;
	    is_in_primary_key: boolean;
	
	    static createFrom(source: any = {}) {
	        return new PostgresColumn(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.name = source["name"];
	        this.type = source["type"];
	        this.is_in_primary_key = source["is_in_primary_key"];
	    }
	}
	export class PostgresConfig {
	    host: string;
	    port: number;
	    username: string;
	    password?: string;
	    database: string;
	    tls_mode: string;
	    search_path: string;
	    connect_timeout_ms: number;
	
	    static createFrom(source: any = {}) {
	        return new PostgresConfig(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.host = source["host"];
	        this.port = source["port"];
	        this.username = source["username"];
	        this.password = source["password"];
	        this.database = source["database"];
	        this.tls_mode = source["tls_mode"];
	        this.search_path = source["search_path"];
	        this.connect_timeout_ms = source["connect_timeout_ms"];
	    }
	}
	export class PostgresPageRowsResult {
	    columns: PostgresColumn[];
	    rows: string[][];
	    primary_key: string[];
	    total_rows: number;
	
	    static createFrom(source: any = {}) {
	        return new PostgresPageRowsResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.columns = this.convertValues(source["columns"], PostgresColumn);
	        this.rows = source["rows"];
	        this.primary_key = source["primary_key"];
	        this.total_rows = source["total_rows"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class PostgresStatementResult {
	    statement: string;
	    has_rows: boolean;
	    duration_ms: number;
	    error?: string;
	    columns?: PostgresColumn[];
	    rows?: string[][];
	    primary_key?: string[];
	    affected_rows: number;
	    source_schema?: string;
	    source_relation?: string;
	    source_kind?: string;
	    total_rows?: number;
	
	    static createFrom(source: any = {}) {
	        return new PostgresStatementResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.statement = source["statement"];
	        this.has_rows = source["has_rows"];
	        this.duration_ms = source["duration_ms"];
	        this.error = source["error"];
	        this.columns = this.convertValues(source["columns"], PostgresColumn);
	        this.rows = source["rows"];
	        this.primary_key = source["primary_key"];
	        this.affected_rows = source["affected_rows"];
	        this.source_schema = source["source_schema"];
	        this.source_relation = source["source_relation"];
	        this.source_kind = source["source_kind"];
	        this.total_rows = source["total_rows"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class PostgresTableInfo {
	    relation: string;
	    schema: string;
	    relation_type: string;
	    relation_kind: string;
	    raw_relation_type?: string;
	    primary_key: string[];
	    comment?: string;
	
	    static createFrom(source: any = {}) {
	        return new PostgresTableInfo(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.relation = source["relation"];
	        this.schema = source["schema"];
	        this.relation_type = source["relation_type"];
	        this.relation_kind = source["relation_kind"];
	        this.raw_relation_type = source["raw_relation_type"];
	        this.primary_key = source["primary_key"];
	        this.comment = source["comment"];
	    }
	}
	export class ProduceResult {
	    index: number;
	    partition: number;
	    offset: number;
	    error: string;
	
	    static createFrom(source: any = {}) {
	        return new ProduceResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.index = source["index"];
	        this.partition = source["partition"];
	        this.offset = source["offset"];
	        this.error = source["error"];
	    }
	}
	export class RedisConfig {
	    addr: string;
	    password?: string;
	    db: number;
	    tls?: boolean;
	    ssh?: SSHTunnelConfig;
	
	    static createFrom(source: any = {}) {
	        return new RedisConfig(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.addr = source["addr"];
	        this.password = source["password"];
	        this.db = source["db"];
	        this.tls = source["tls"];
	        this.ssh = this.convertValues(source["ssh"], SSHTunnelConfig);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class RedisDBInfo {
	    index: number;
	    keys: number;
	
	    static createFrom(source: any = {}) {
	        return new RedisDBInfo(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.index = source["index"];
	        this.keys = source["keys"];
	    }
	}
	export class RedisKeyInfo {
	    key: string;
	    type: string;
	    ttl_seconds: number;
	    size_bytes: number;
	
	    static createFrom(source: any = {}) {
	        return new RedisKeyInfo(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.key = source["key"];
	        this.type = source["type"];
	        this.ttl_seconds = source["ttl_seconds"];
	        this.size_bytes = source["size_bytes"];
	    }
	}
	export class RedisNodeInfo {
	    addr: string;
	    role: string;
	
	    static createFrom(source: any = {}) {
	        return new RedisNodeInfo(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.addr = source["addr"];
	        this.role = source["role"];
	    }
	}
	export class RedisServerInfo {
	    mode: string;
	    used_memory_human: string;
	    maxmemory_human?: string;
	    connected_clients: number;
	    total_keys: number;
	    hit_rate?: number;
	    nodes?: RedisNodeInfo[];
	
	    static createFrom(source: any = {}) {
	        return new RedisServerInfo(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.mode = source["mode"];
	        this.used_memory_human = source["used_memory_human"];
	        this.maxmemory_human = source["maxmemory_human"];
	        this.connected_clients = source["connected_clients"];
	        this.total_keys = source["total_keys"];
	        this.hit_rate = source["hit_rate"];
	        this.nodes = this.convertValues(source["nodes"], RedisNodeInfo);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class ZSetMember {
	    member: string;
	    score: number;
	
	    static createFrom(source: any = {}) {
	        return new ZSetMember(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.member = source["member"];
	        this.score = source["score"];
	    }
	}
	export class RedisValue {
	    key: string;
	    type: string;
	    ttl_seconds: number;
	    string?: string;
	    truncated?: boolean;
	    size_bytes?: number;
	    hash?: HashField[];
	    list?: string[];
	    set?: string[];
	    zset?: ZSetMember[];
	
	    static createFrom(source: any = {}) {
	        return new RedisValue(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.key = source["key"];
	        this.type = source["type"];
	        this.ttl_seconds = source["ttl_seconds"];
	        this.string = source["string"];
	        this.truncated = source["truncated"];
	        this.size_bytes = source["size_bytes"];
	        this.hash = this.convertValues(source["hash"], HashField);
	        this.list = source["list"];
	        this.set = source["set"];
	        this.zset = this.convertValues(source["zset"], ZSetMember);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	
	
	export class SavedQuery {
	    id: string;
	    name: string;
	    console_type: string;
	    connection_id: string;
	    content: string;
	    created_at: number;
	    updated_at: number;
	
	    static createFrom(source: any = {}) {
	        return new SavedQuery(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.name = source["name"];
	        this.console_type = source["console_type"];
	        this.connection_id = source["connection_id"];
	        this.content = source["content"];
	        this.created_at = source["created_at"];
	        this.updated_at = source["updated_at"];
	    }
	}
	
	export class Topic {
	    name: string;
	    partitions: Partition[];
	
	    static createFrom(source: any = {}) {
	        return new Topic(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.name = source["name"];
	        this.partitions = this.convertValues(source["partitions"], Partition);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class TopicConfigEntry {
	    key: string;
	    value: string;
	
	    static createFrom(source: any = {}) {
	        return new TopicConfigEntry(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.key = source["key"];
	        this.value = source["value"];
	    }
	}
	export class TopicDeleteResult {
	    name: string;
	    error: string;
	
	    static createFrom(source: any = {}) {
	        return new TopicDeleteResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.name = source["name"];
	        this.error = source["error"];
	    }
	}
	export class TopicDetail {
	    name: string;
	    partitions: Partition[];
	    configs: TopicConfigEntry[];
	
	    static createFrom(source: any = {}) {
	        return new TopicDetail(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.name = source["name"];
	        this.partitions = this.convertValues(source["partitions"], Partition);
	        this.configs = this.convertValues(source["configs"], TopicConfigEntry);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}

}

export namespace service {
	
	export class CHDeleteRowPreview {
	    statement: string;
	    matched_rows: number;
	
	    static createFrom(source: any = {}) {
	        return new CHDeleteRowPreview(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.statement = source["statement"];
	        this.matched_rows = source["matched_rows"];
	    }
	}
	export class CHDeleteRowRequest {
	    connection_id: string;
	    database: string;
	    table: string;
	    where: model.CHCellValue[];
	
	    static createFrom(source: any = {}) {
	        return new CHDeleteRowRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.connection_id = source["connection_id"];
	        this.database = source["database"];
	        this.table = source["table"];
	        this.where = this.convertValues(source["where"], model.CHCellValue);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class HiveColumnDef {
	    name: string;
	    type: string;
	    comment: string;
	
	    static createFrom(source: any = {}) {
	        return new HiveColumnDef(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.name = source["name"];
	        this.type = source["type"];
	        this.comment = source["comment"];
	    }
	}
	export class HiveExportTableResult {
	    filename: string;
	    content: string;
	
	    static createFrom(source: any = {}) {
	        return new HiveExportTableResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.filename = source["filename"];
	        this.content = source["content"];
	    }
	}
	export class MysqlColumnDef {
	    name: string;
	    column_type: string;
	    nullable: boolean;
	    default_value?: string;
	    comment: string;
	    auto_increment: boolean;
	    after?: string;
	
	    static createFrom(source: any = {}) {
	        return new MysqlColumnDef(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.name = source["name"];
	        this.column_type = source["column_type"];
	        this.nullable = source["nullable"];
	        this.default_value = source["default_value"];
	        this.comment = source["comment"];
	        this.auto_increment = source["auto_increment"];
	        this.after = source["after"];
	    }
	}
	export class MysqlDeleteRowPreview {
	    statement: string;
	    matched_rows: number;
	
	    static createFrom(source: any = {}) {
	        return new MysqlDeleteRowPreview(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.statement = source["statement"];
	        this.matched_rows = source["matched_rows"];
	    }
	}
	export class MysqlDeleteRowRequest {
	    connection_id: string;
	    database: string;
	    table: string;
	    where: model.MysqlCellValue[];
	
	    static createFrom(source: any = {}) {
	        return new MysqlDeleteRowRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.connection_id = source["connection_id"];
	        this.database = source["database"];
	        this.table = source["table"];
	        this.where = this.convertValues(source["where"], model.MysqlCellValue);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class MysqlDeleteRowsRequest {
	    connection_id: string;
	    database: string;
	    table: string;
	    wheres: model.MysqlCellValue[][];
	
	    static createFrom(source: any = {}) {
	        return new MysqlDeleteRowsRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.connection_id = source["connection_id"];
	        this.database = source["database"];
	        this.table = source["table"];
	        this.wheres = this.convertValues(source["wheres"], model.MysqlCellValue);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class MysqlDeleteRowsResult {
	    deleted_rows: number;
	
	    static createFrom(source: any = {}) {
	        return new MysqlDeleteRowsResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.deleted_rows = source["deleted_rows"];
	    }
	}
	export class MysqlExportTableResult {
	    filename: string;
	    content: string;
	
	    static createFrom(source: any = {}) {
	        return new MysqlExportTableResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.filename = source["filename"];
	        this.content = source["content"];
	    }
	}
	export class MysqlInsertRowsRequest {
	    connection_id: string;
	    database: string;
	    table: string;
	    columns: string[];
	    rows: string[][];
	
	    static createFrom(source: any = {}) {
	        return new MysqlInsertRowsRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.connection_id = source["connection_id"];
	        this.database = source["database"];
	        this.table = source["table"];
	        this.columns = source["columns"];
	        this.rows = source["rows"];
	    }
	}
	export class MysqlInsertRowsResult {
	    inserted_rows: number;
	
	    static createFrom(source: any = {}) {
	        return new MysqlInsertRowsResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.inserted_rows = source["inserted_rows"];
	    }
	}
	export class MysqlTableColumn {
	    name: string;
	    column_type: string;
	    data_type: string;
	    nullable: boolean;
	    default_value?: string;
	    extra: string;
	    comment: string;
	    is_primary_key: boolean;
	
	    static createFrom(source: any = {}) {
	        return new MysqlTableColumn(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.name = source["name"];
	        this.column_type = source["column_type"];
	        this.data_type = source["data_type"];
	        this.nullable = source["nullable"];
	        this.default_value = source["default_value"];
	        this.extra = source["extra"];
	        this.comment = source["comment"];
	        this.is_primary_key = source["is_primary_key"];
	    }
	}
	export class MysqlTableColumnsResult {
	    columns: MysqlTableColumn[];
	    ddl: string;
	
	    static createFrom(source: any = {}) {
	        return new MysqlTableColumnsResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.columns = this.convertValues(source["columns"], MysqlTableColumn);
	        this.ddl = source["ddl"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class PostgresDeleteRowPreview {
	    statement: string;
	    matched_rows: number;
	
	    static createFrom(source: any = {}) {
	        return new PostgresDeleteRowPreview(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.statement = source["statement"];
	        this.matched_rows = source["matched_rows"];
	    }
	}
	export class PostgresDeleteRowRequest {
	    connection_id: string;
	    database: string;
	    schema: string;
	    relation: string;
	    relation_kind: string;
	    where: model.PostgresCellValue[];
	
	    static createFrom(source: any = {}) {
	        return new PostgresDeleteRowRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.connection_id = source["connection_id"];
	        this.database = source["database"];
	        this.schema = source["schema"];
	        this.relation = source["relation"];
	        this.relation_kind = source["relation_kind"];
	        this.where = this.convertValues(source["where"], model.PostgresCellValue);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}

}

export namespace store {
	
	export class QueryFileInfo {
	    name: string;
	    connection_id: string;
	    size_bytes: number;
	    mod_time_ms: number;
	
	    static createFrom(source: any = {}) {
	        return new QueryFileInfo(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.name = source["name"];
	        this.connection_id = source["connection_id"];
	        this.size_bytes = source["size_bytes"];
	        this.mod_time_ms = source["mod_time_ms"];
	    }
	}

}

