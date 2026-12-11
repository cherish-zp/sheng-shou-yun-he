<script setup lang="ts">
import { computed, defineAsyncComponent, nextTick, onBeforeUnmount, onMounted, ref, watch, type Component, type ComponentPublicInstance } from 'vue'
import { useTabsStore, type Tab, type TabKind } from '@/store/tabs'
import type { Connection } from '@/api/types'
import ConnectionTree from '@/components/common/ConnectionTree.vue'
import CommandPalette from '@/components/common/CommandPalette.vue'
import BrandLogo from '@/components/common/BrandLogo.vue'
// 壳层 DBX 化:顶栏按钮统一走 shadcn Button(ghost/sm 与 ghost/icon),
// 图标统一 lucide-vue-next,替换手写 SVG 与全局 .btn 基类。
import { Button } from '@/components/ui/button'
import { ArrowDownToLine, BookOpen, FilePlus, FileText, RefreshCw, Settings, X } from 'lucide-vue-next'
// tab 级重量视图统一异步分包:首屏只保留连接树/欢迎页等必需内容,以下面板
// 在对应 tab 首次打开时按需加载(props/事件接线与静态导入完全一致)。
import MessageBrowser from '@/components/kafka/MessageBrowser.vue'
const ConsumerGroupView = defineAsyncComponent(() => import('@/components/kafka/ConsumerGroupView.vue'))
const ProducerPanel = defineAsyncComponent(() => import('@/components/kafka/ProducerPanel.vue'))
import GlobalLagView from '@/components/kafka/GlobalLagView.vue'
const RedisKeysView = defineAsyncComponent(() => import('@/components/kafka/RedisKeysView.vue'))
const ClusterHealthPanel = defineAsyncComponent(() => import('@/components/kafka/ClusterHealthPanel.vue'))
const CHTableBrowser = defineAsyncComponent(() => import('@/components/kafka/CHTableBrowser.vue'))
const MysqlTableBrowser = defineAsyncComponent(() => import('@/components/kafka/MysqlTableBrowser.vue'))
const PostgresTableBrowser = defineAsyncComponent(() => import('@/components/kafka/PostgresTableBrowser.vue'))
const HiveTableBrowser = defineAsyncComponent(() => import('@/components/kafka/HiveTableBrowser.vue'))
const EsTableBrowser = defineAsyncComponent(() => import('@/components/kafka/EsTableBrowser.vue'))
const EsTemplatesPanel = defineAsyncComponent(() => import('@/components/kafka/EsTemplatesPanel.vue'))
const EsClusterMonitor = defineAsyncComponent(() => import('@/components/kafka/EsClusterMonitor.vue'))
// SQL 控制台携带 CodeMirror 编辑器体系,体积大且非首屏必需:异步分包,
// 首次打开对应 tab 时按需加载(props/事件接线与静态导入完全一致)。
const SqlConsole = defineAsyncComponent(() => import('@/components/kafka/SqlConsole.vue'))
const CHSqlConsole = defineAsyncComponent(() => import('@/components/kafka/CHSqlConsole.vue'))
const MysqlSqlConsole = defineAsyncComponent(() => import('@/components/kafka/MysqlSqlConsole.vue'))
const PostgresSqlConsole = defineAsyncComponent(() => import('@/components/kafka/PostgresSqlConsole.vue'))
const EsSqlConsole = defineAsyncComponent(() => import('@/components/kafka/EsSqlConsole.vue'))
const HiveSqlConsole = defineAsyncComponent(() => import('@/components/kafka/HiveSqlConsole.vue'))
// 设置/更新/文档三个弹窗在 Layout 常驻渲染(无 v-if),异步化也会启动即拉取,
// 保持静态导入;StatusBar/QueryFilesPanel/HomeView 同理为首屏轻量组件。
import SettingsPanel from '@/components/settings/SettingsPanel.vue'
import UpdateDialog from './UpdateDialog.vue'
import DocsDialog from '@/components/docs/DocsDialog.vue'
import StatusBar from '@/components/layout/StatusBar.vue'
import QueryFilesPanel, { type SqlConsoleApi } from './QueryFilesPanel.vue'
import { useToastStore } from '@/store/toast'
import { useConnectionsStore } from '@/store/connections'
import HomeView from '@/views/HomeView.vue'
import { getApi } from '@/api/client'
import { APP_VERSION } from '@/version'
import { getIgnoredVersion } from '@/utils/updateIgnore'

const props = defineProps<{ connections: Connection[] }>()
const emit = defineEmits<{
  (e: 'new'): void
  (e: 'delete-connection', id: string): void
  (e: 'edit-connection', conn: Connection): void
}>()

const tabs = useTabsStore()
const connectionsStore = useConnectionsStore()

// --- 生产安全模式(只读)标识 -------------------------------------------------
// 启动时读一次 App 设置;设置面板关闭后重读一次,保证开关改动即时反映到
// 状态栏 Badge。读取失败按未开启处理(后端为最终裁决,前端仅作提醒)。
const readonlyMode = ref(false)

async function loadReadonlyMode(): Promise<void> {
  try {
    const settings = await getApi().getAppSettings?.()
    readonlyMode.value = settings?.readonly_mode === true
  } catch {
    readonlyMode.value = false
  }
}

// reorderConnections 接住连接树的排序 emit,转调 connections store 持久化
// (组件只 emit,store 调用收敛在 Layout,与 tabs 打开逻辑同层)。
function reorderConnections(ids: string[]): void {
  void connectionsStore.reorderConnections(ids)
}

// refreshRequest drives the unified refresh: the top bar 刷新 button (and the
// tab context menu's 刷新 item) bump the counter, and each data panel watches
// its refreshRequest prop to re-run its own fetch. It only ever increments,
// so a mount never double-fetches.
const refreshRequest = ref(0)

// Tab right-click menu state: the targeted tab plus the cursor position where
// the fixed-position menu should render.
const contextTab = ref<Tab | null>(null)
const contextX = ref(0)
const contextY = ref(0)
const contextMenuEl = ref<HTMLElement | null>(null)

// Drag-reorder state: the openTabs index currently being dragged.
const dragFrom = ref<number | null>(null)

const showProducer = ref(false)
const showSettings = ref(false)
const showUpdate = ref(false)
const showDocs = ref(false)

// --- 顶栏更新红点 --------------------------------------------------------------
// 挂载时静默探测一次新版本,之后每 30 分钟重查;has_update 点亮红点,
// 某次探测确认已无更新(如新版本被撤回/已更新)则同步熄灭。
// 任何失败(网络错误/绑定缺失)都静默忽略,不打扰用户、不影响页面。
const updateAvailable = ref(false)
const latestVersion = ref('')
const UPDATE_CHECK_INTERVAL_MS = 30 * 60 * 1000
let updateTimer: number | undefined = undefined

async function pollUpdate(): Promise<void> {
  try {
    const res = await getApi().checkUpdate?.({ current_version: APP_VERSION })
    if (!res) return
    // 静默探测命中「忽略此版本」时不点亮红点;手动打开弹窗(顶栏按钮/设置页
    // 检查更新)不受忽略限制,弹窗照常重新探测。
    const ignored = res.latest_version === getIgnoredVersion()
    updateAvailable.value = res.has_update && !ignored
    if (res.has_update && !ignored) latestVersion.value = res.latest_version
  } catch {
    // 静默:探测失败保持现状,不弹错误。
  }
}

// openUpdate 打开更新弹窗的同时清除红点:弹窗内会重新探测,用户已被告知。
function openUpdate(): void {
  showUpdate.value = true
  updateAvailable.value = false
}

// toast:全局轻提示浮层,在 Layout 底部居中渲染;自动消失由 store 负责。
const toast = useToastStore()

// paletteRef drives the command palette from the global shortcut handler: ⌘K
// toggles it through the exposed toggle(), keeping a single keydown owner.
const paletteRef = ref<InstanceType<typeof CommandPalette> | null>(null)

// Sidebar can be resized by dragging the divider so long topic/consumer names
// stay readable. Width is clamped between MIN_SIDEBAR and MAX_SIDEBAR.
const MIN_SIDEBAR = 200
const MAX_SIDEBAR = 640
const sidebarWidth = ref(336)
const resizing = ref(false)
let dragStartX = 0
let dragStartWidth = 0

function startResize(e: MouseEvent): void {
  resizing.value = true
  dragStartX = e.clientX
  dragStartWidth = sidebarWidth.value
  window.addEventListener('mousemove', onResize)
  window.addEventListener('mouseup', endResize)
}

function onResize(e: MouseEvent): void {
  const width = dragStartWidth + (e.clientX - dragStartX)
  sidebarWidth.value = Math.min(MAX_SIDEBAR, Math.max(MIN_SIDEBAR, width))
}

function endResize(): void {
  resizing.value = false
  window.removeEventListener('mousemove', onResize)
  window.removeEventListener('mouseup', endResize)
}

// --- SQL文件右栏 --------------------------------------------------------------
// 与左侧连接栏同款拖拽交互,方向相反:向左拖变宽。宽度与展开状态持久化到
// localStorage,默认收起;每次展开(含启动即展开)让面板 refresh() 拉一次列表。
const FILES_WIDTH_KEY = 'dbclient-files-width'
const FILES_OPEN_KEY = 'dbclient-files-open'
const MIN_FILES_WIDTH = 180
const MAX_FILES_WIDTH = 560
const DEFAULT_FILES_WIDTH = 260

function readStoredFilesWidth(): number {
  const v = Number(localStorage.getItem(FILES_WIDTH_KEY))
  if (!Number.isFinite(v) || v <= 0) return DEFAULT_FILES_WIDTH
  return Math.min(MAX_FILES_WIDTH, Math.max(MIN_FILES_WIDTH, v))
}

const filesOpen = ref(localStorage.getItem(FILES_OPEN_KEY) === '1')
const filesWidth = ref(readStoredFilesWidth())
const filesResizing = ref(false)
const filesPanelRef = ref<InstanceType<typeof QueryFilesPanel> | null>(null)
let filesDragStartX = 0
let filesDragStartWidth = 0

function toggleFilesPanel(): void {
  filesOpen.value = !filesOpen.value
  localStorage.setItem(FILES_OPEN_KEY, filesOpen.value ? '1' : '0')
  if (filesOpen.value) {
    // 等面板挂载完成再刷新,首次展开也能立即拿到文件列表。
    void nextTick(() => filesPanelRef.value?.refresh())
  }
}

// SQL文件面板点击条目:按文件归属的数据源自动打开/切换对应 SQL 控制台并载入。
// 归属连接已删除或不支持 SQL 控制台(如 Redis)时,toast 提示且不动 tab。
async function openQueryFileFromPanel(name: string, connectionId: string): Promise<void> {
  const conn = props.connections.find((c) => c.id === connectionId)
  if (!conn) {
    toast.show('未找到文件关联的数据源,无法打开 SQL 控制台')
    return
  }
  const target: 'sql' | 'ch-sql' | 'mysql-sql' | 'es-sql' | 'postgres-sql' | 'hive-sql' | null =
    conn.type === 'kafka'
      ? 'sql'
      : conn.type === 'clickhouse'
        ? 'ch-sql'
        : conn.type === 'mysql' || conn.type === 'tidb'
          ? 'mysql-sql'
          : conn.type === 'es'
            ? 'es-sql'
            : conn.type === 'postgres'
              ? 'postgres-sql'
              : conn.type === 'hive'
                ? 'hive-sql'
                : null
  if (!target) {
    toast.show('该数据源类型暂不支持 SQL 控制台')
    return
  }
  const act = active.value
  if (act && act.kind === target && act.connectionId === connectionId) {
    activeConsoleApi.value?.loadQueryFile(name)
    return
  }
  if (target === 'ch-sql') {
    tabs.openCHSql(connectionId)
  } else if (target === 'mysql-sql') {
    tabs.openMysqlSql(connectionId)
  } else if (target === 'postgres-sql') {
    tabs.openPostgresSql(connectionId)
  } else if (target === 'es-sql') {
    tabs.openEsSql(connectionId)
  } else if (target === 'hive-sql') {
    tabs.openHiveSql(connectionId)
  } else {
    // Kafka 不带 topic:通用「SQL 查询」tab,表名写在 SQL 的 FROM 子句里。
    tabs.openSql(connectionId, '', [])
  }
  // 等 tab 切换后控制台组件挂载完成,再取它暴露的 API 载入文件。控制台为
  // 异步分包组件,首次打开时模块尚在加载、ref 还拿不到:把文件挂起,待
  // activeConsoleApi 就绪(见下方 watch)后补载,保证首次打开也不丢载入。
  await nextTick()
  const api = activeConsoleApi.value
  if (api) {
    api.loadQueryFile(name)
  } else {
    pendingQueryFile = name
  }
}

function startFilesResize(e: MouseEvent): void {
  filesResizing.value = true
  filesDragStartX = e.clientX
  filesDragStartWidth = filesWidth.value
  window.addEventListener('mousemove', onFilesResize)
  window.addEventListener('mouseup', endFilesResize)
}

function onFilesResize(e: MouseEvent): void {
  const width = filesDragStartWidth - (e.clientX - filesDragStartX)
  filesWidth.value = Math.min(MAX_FILES_WIDTH, Math.max(MIN_FILES_WIDTH, width))
}

function endFilesResize(): void {
  filesResizing.value = false
  localStorage.setItem(FILES_WIDTH_KEY, String(filesWidth.value))
  window.removeEventListener('mousemove', onFilesResize)
  window.removeEventListener('mouseup', endFilesResize)
}

const active = computed<Tab | null>(() => tabs.openTabs.find((t) => t.id === tabs.activeTabId) ?? null)
const activeTopic = computed<Tab | null>(() => (active.value?.kind === 'topic' ? active.value : null))

// --- tab 视图 KeepAlive 映射 --------------------------------------------------
// 内容区不再走 v-else-if 链(切 tab 即销毁重挂、切回重拉数据),改为
// kind → 组件映射 + <KeepAlive> 单点动态组件:缓存键 = tab id(同类多 tab
// 各自缓存实例、状态隔离),切走只 deactivate、切回复用缓存快照;
// :max 为 LRU 上限,限制缓存条目数兜底内存;全部 tab 关闭时 KeepAlive
// 随 v-else 分支卸载、缓存整体释放(单个 tab 关闭后其条目由 LRU 兜底)。
const VIEW_CACHE_MAX = 16

const viewComponents: Record<TabKind, Component> = {
  topic: MessageBrowser,
  group: ConsumerGroupView,
  sql: SqlConsole,
  lag: GlobalLagView,
  'redis-keys': RedisKeysView,
  health: ClusterHealthPanel,
  'ch-table': CHTableBrowser,
  'ch-sql': CHSqlConsole,
  'mysql-table': MysqlTableBrowser,
  'mysql-sql': MysqlSqlConsole,
  'hive-table': HiveTableBrowser,
  'hive-sql': HiveSqlConsole,
  'postgres-table': PostgresTableBrowser,
  'postgres-sql': PostgresSqlConsole,
  'es-index': EsTableBrowser,
  'es-sql': EsSqlConsole,
  'es-templates': EsTemplatesPanel,
  'es-monitor': EsClusterMonitor,
}

// 每 kind 的 props 接线与原 v-else-if 分支逐字等价;refreshRequest 传给有
// 统一刷新语义的面板——KeepAlive 下切回时新 vnode 的 props 与缓存实例做
// 增量 patch,refreshRequest 变化仍会触发面板自身的 watch 重拉。
const viewPropBuilders: Record<TabKind, (t: Tab) => Record<string, unknown>> = {
  topic: (t) => ({
    tabId: t.id,
    connectionId: t.connectionId,
    topic: t.topic ?? '',
    partitions: t.partitions ?? [],
    refreshRequest: refreshRequest.value,
  }),
  group: (t) => ({ tabId: t.id, connectionId: t.connectionId, group: t.group ?? '', refreshRequest: refreshRequest.value }),
  sql: (t) => ({ tabId: t.id, connectionId: t.connectionId, topic: t.topic ?? '', partitions: t.partitions ?? [] }),
  lag: (t) => ({ connectionId: t.connectionId, refreshRequest: refreshRequest.value }),
  'redis-keys': (t) => ({ connectionId: t.connectionId, db: t.db ?? 0 }),
  health: (t) => ({ connectionId: t.connectionId, refreshRequest: refreshRequest.value }),
  'ch-table': (t) => ({ connectionId: t.connectionId, database: t.database ?? '', table: t.table ?? '' }),
  'ch-sql': (t) => ({ tabId: t.id, connectionId: t.connectionId }),
  'mysql-table': (t) => ({ connectionId: t.connectionId, database: t.database ?? '', table: t.table ?? '' }),
  'mysql-sql': (t) => ({ tabId: t.id, connectionId: t.connectionId, database: t.database ?? '' }),
  'hive-table': (t) => ({ connectionId: t.connectionId, database: t.database ?? '', table: t.table ?? '' }),
  'hive-sql': (t) => ({ tabId: t.id, connectionId: t.connectionId, database: t.database ?? '' }),
  'postgres-table': (t) => ({
    connectionId: t.connectionId,
    database: t.database ?? '',
    schema: t.schema ?? '',
    relation: t.table ?? '',
    relationType: t.relationType ?? 'table',
  }),
  'postgres-sql': (t) => ({ tabId: t.id, connectionId: t.connectionId, database: t.database ?? '', schema: t.schema ?? '' }),
  'es-index': (t) => ({ connectionId: t.connectionId, index: t.index ?? '' }),
  'es-sql': (t) => ({ tabId: t.id, connectionId: t.connectionId }),
  'es-templates': (t) => ({ connectionId: t.connectionId, initialTemplate: t.template, newMode: t.newTemplate }),
  'es-monitor': (t) => ({ connectionId: t.connectionId }),
}

const currentView = computed<Component | null>(() => {
  const t = active.value
  return t ? viewComponents[t.kind] : null
})

const currentKey = computed(() => active.value?.id ?? '')

const currentProps = computed<Record<string, unknown>>(() => {
  const t = active.value
  return t ? viewPropBuilders[t.kind](t) : {}
})

// 事件接线与原分支逐字一致:仅 topic(打开生产者)与 lag(总览行定位)有 emit。
const currentEvents = computed<Record<string, unknown>>(() => {
  switch (active.value?.kind) {
    case 'topic':
      return { 'open-producer': openProducerPanel }
    case 'lag':
      return { 'open-group-lag': openGroupLagFromOverview }
    default:
      return {}
  }
})

// SQL文件面板面向「激活的 SQL 控制台」操作;内容区是单点动态组件(见下方
// KeepAlive 视图映射),激活视图的组件实例统一落在这一个模板 ref 上——SQL
// 控制台类 tab 激活时它就是对应控制台实例(暴露 loadQueryFile),其余 tab
// (含无激活 tab)一律没有可操作的控制台。
const activeViewInstance = ref<ComponentPublicInstance | null>(null)

const activeConsoleApi = computed<SqlConsoleApi | null>(() => {
  const a = active.value
  if (
    !a ||
    (a.kind !== 'sql' &&
      a.kind !== 'ch-sql' &&
      a.kind !== 'mysql-sql' &&
      a.kind !== 'postgres-sql' &&
      a.kind !== 'es-sql' &&
      a.kind !== 'hive-sql')
  ) {
    return null
  }
  return (activeViewInstance.value as unknown as SqlConsoleApi | null) ?? null
})

// SQL文件面板的待载入文件(挂起补载);同名场景后者覆盖前者(与点击语义一致)。
let pendingQueryFile: string | null = null
watch(activeConsoleApi, (api) => {
  if (!api || !pendingQueryFile) return
  api.loadQueryFile(pendingQueryFile)
  pendingQueryFile = null
})

// 顶栏「新建查询」:Kafka 系 tab 打开 SQL 控制台(topic tab 预选 topic),
// ClickHouse 系 tab 打开 CH SQL 控制台,MySQL 系 tab 打开 MySQL SQL 控制台;
// redis 或无激活 tab 时禁用。
const canNewQuery = computed(() => active.value !== null && active.value.kind !== 'redis-keys')

function openNewQuery(): void {
  const a = active.value
  if (!a) return
  if (a.kind === 'ch-table' || a.kind === 'ch-sql') {
    tabs.openCHSql(a.connectionId)
    return
  }
  const kind = a.kind
  if (kind === 'mysql-table' || kind === 'mysql-sql') {
    tabs.openMysqlSql(a.connectionId, a.database ?? '')
    return
  }
  // PG 系 tab 打开 PG SQL 控制台,并带上当前库与 schema(缺省 = 通用控制台)。
  if (kind === 'postgres-table' || kind === 'postgres-sql') {
    tabs.openPostgresSql(a.connectionId, a.database ?? '', a.schema ?? '')
    return
  }
  // ES 系 tab 打开 ES SQL 控制台(ES 无库概念,不携带 database)。
  if (kind === 'es-index' || kind === 'es-sql') {
    tabs.openEsSql(a.connectionId)
    return
  }
  // Hive 系 tab 打开 Hive SQL 控制台,并带上当前库(缺省 = 通用控制台)。
  if (kind === 'hive-table' || kind === 'hive-sql') {
    tabs.openHiveSql(a.connectionId, a.database ?? '')
    return
  }
  tabs.openSql(a.connectionId, a.topic ?? '', a.partitions ?? [])
}

function openTopic(connectionId: string, topic: string, partitions: number[]): void {
  tabs.openTopic(connectionId, topic, partitions)
}

function openGroup(connectionId: string, group: string, topic?: string): void {
  tabs.openGroup(connectionId, group, topic)
}

// Lag 总览行点击:active 一定存在(lag tab 打开时),组定位 tab、Topic 预选。
function openGroupLagFromOverview(group: string, topic: string): void {
  const conn = active.value
  if (!conn) return
  openGroup(conn.connectionId, group, topic)
}

function openRedisKeys(connectionId: string, db: number): void {
  tabs.openRedisKeys(connectionId, db)
}

// ClickHouse 表浏览器:双击树上的表节点打开/聚焦对应 tab。
function openCHTable(connectionId: string, database: string, table: string): void {
  tabs.openCHTable(connectionId, database, table)
}

// MySQL 表浏览器:双击树上的表节点打开/聚焦对应 tab。
function openMysqlTable(connectionId: string, database: string, table: string): void {
  tabs.openMysqlTable(connectionId, database, table)
}

// Hive 表浏览器:双击树上的表节点打开/聚焦对应 tab。
function openHiveTable(connectionId: string, database: string, table: string): void {
  tabs.openHiveTable(connectionId, database, table)
}

// PostgreSQL relation 浏览器:双击树上的 relation 节点打开/聚焦对应 tab。
function openPostgresTable(
  connectionId: string,
  database: string,
  schema: string,
  relation: string,
  relationType: 'table' | 'view' | 'materialized_view',
): void {
  tabs.openPostgresTable(connectionId, database, schema, relation, relationType)
}

// ES 索引浏览器:双击树上的索引节点打开/聚焦对应 tab。
function openEsIndex(connectionId: string, index: string): void {
  tabs.openEsIndex(connectionId, index)
}

// ES 索引模板管理:每连接一个 tab(树分段入口)。模板项单击 = 打开面板并
// 定位到该模板的编辑;分区标题 + = 打开面板直接进入新建态。
function openEsTemplate(connectionId: string, template: string): void {
  tabs.openEsTemplates(connectionId, { template })
}

function openEsTemplateCreate(connectionId: string): void {
  tabs.openEsTemplates(connectionId, { create: true })
}

function openLag(connectionId: string): void {
  tabs.openLag(connectionId)
}

function openHealth(connectionId: string): void {
  tabs.openHealth(connectionId)
}

function removeConnection(id: string): void {
  for (const t of [...tabs.openTabs]) {
    if (t.connectionId === id) tabs.closeTab(t.id)
  }
  emit('delete-connection', id)
}

function editConnection(conn: Connection): void {
  emit('edit-connection', conn)
}

function openProducerPanel(): void {
  showProducer.value = true
}

// refreshActive bumps the unified refresh counter for the active tab. sql
// consoles (Kafka, ClickHouse, MySQL and ES) own their editor state and are
// excluded from unified refresh.
function refreshActive(): void {
  if (!active.value) return
  if (
    active.value.kind === 'sql' ||
    active.value.kind === 'ch-sql' ||
    active.value.kind === 'mysql-sql' ||
    active.value.kind === 'postgres-sql' ||
    active.value.kind === 'es-sql' ||
    active.value.kind === 'hive-sql'
  ) {
    return
  }
  refreshRequest.value++
}

// --- Tab right-click context menu -------------------------------------------

// Menu is 130px min-width and up to 4 items tall; clamp the cursor position so
// a tab bar near the right/bottom edge cannot push it off-screen.
const CONTEXT_MENU_W = 160
const CONTEXT_MENU_H = 180

function openTabContextMenu(e: MouseEvent, t: Tab): void {
  contextTab.value = t
  contextX.value = Math.max(0, Math.min(e.clientX, window.innerWidth - CONTEXT_MENU_W))
  contextY.value = Math.max(0, Math.min(e.clientY, window.innerHeight - CONTEXT_MENU_H))
}

function closeContextMenu(): void {
  contextTab.value = null
}

// onDocClick closes the tab context menu on clicks landing outside of it.
function onDocClick(e: MouseEvent): void {
  if (contextTab.value && contextMenuEl.value && !contextMenuEl.value.contains(e.target as Node)) {
    closeContextMenu()
  }
}

// onGlobalKeydown is the app-wide shortcut owner (registered once on mount,
// removed on unmount): ⌘K toggles the command palette, ⌘R refreshes the active
// tab, ⌘D closes it, and Escape closes the tab context menu. Modifier combos
// guard against IME composition; ⌘R/⌘D are additionally ignored while focus
// sits in an editable field so typing can never refresh or close a tab. Escape
// (no modifier) always processes, so the context menu can close even mid-IME.
function onGlobalKeydown(e: KeyboardEvent): void {
  const mod = e.metaKey || e.ctrlKey
  if (mod && (e.isComposing || e.keyCode === 229)) return
  if (mod && e.key.toLowerCase() === 'k') {
    e.preventDefault()
    paletteRef.value?.toggle()
    return
  }
  const target = e.target instanceof HTMLElement ? e.target : null
  const editing =
    target !== null &&
    (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
  if (!editing && mod && e.key.toLowerCase() === 'r') {
    e.preventDefault()
    refreshActive()
    return
  }
  if (!editing && mod && e.key.toLowerCase() === 'd') {
    e.preventDefault()
    if (tabs.activeTabId) tabs.closeTab(tabs.activeTabId)
    return
  }
  if (e.key === 'Escape') closeContextMenu()
}

onMounted(() => {
  document.addEventListener('click', onDocClick)
  window.addEventListener('keydown', onGlobalKeydown)
  // 启动即展开时(上次会话遗留状态),让面板立即拉一次文件列表。
  if (filesOpen.value) filesPanelRef.value?.refresh()
  // 首次静默探测新版本,之后定时重查;失败已在 pollUpdate 内静默。
  void pollUpdate()
  updateTimer = window.setInterval(() => void pollUpdate(), UPDATE_CHECK_INTERVAL_MS)
  // 只读模式标识:启动加载一次。
  void loadReadonlyMode()
})

onBeforeUnmount(() => {
  document.removeEventListener('click', onDocClick)
  window.removeEventListener('keydown', onGlobalKeydown)
  if (updateTimer !== undefined) {
    window.clearInterval(updateTimer)
    updateTimer = undefined
  }
})

function contextClose(): void {
  if (!contextTab.value) return
  tabs.closeTab(contextTab.value.id)
  closeContextMenu()
}

function contextCloseOthers(): void {
  if (!contextTab.value) return
  tabs.closeOthers(contextTab.value.id)
  closeContextMenu()
}

function contextCloseAll(): void {
  tabs.closeAll()
  closeContextMenu()
}

// contextRefresh refreshes the right-clicked tab through the same unified path
// as the top bar button. The tab content is kept alive (switching to it no
// longer remounts/refetches on its own), so the counter is bumped
// unconditionally: the target view is active by the time the bump lands and
// its refreshRequest watch fires exactly once.
function contextRefresh(): void {
  const target = contextTab.value
  if (!target) return
  tabs.setActive(target.id)
  refreshRequest.value++
  closeContextMenu()
}

// --- Tab drag reorder --------------------------------------------------------

function onTabDragStart(e: DragEvent, from: number): void {
  dragFrom.value = from
  // Firefox needs a payload to initiate a drag; the drop is consumed anyway.
  if (e.dataTransfer) {
    e.dataTransfer.effectAllowed = 'move'
    e.dataTransfer.setData('text/plain', '')
  }
}

function onTabDragOver(e: DragEvent, to: number): void {
  if (e.dataTransfer) e.dataTransfer.dropEffect = 'move'
}

function onTabDrop(_e: DragEvent, to: number): void {
  const from = dragFrom.value
  if (from == null || from === to) return
  // Dropping onto the tab at index `to` lands the dragged tab where that
  // target currently sits; dragging rightwards shifts the target left by one
  // after the removal.
  tabs.move(from, from < to ? to - 1 : to)
  dragFrom.value = null
}

function onTabDragEnd(): void {
  dragFrom.value = null
}
</script>

<template>
  <div
    class="layout flex h-screen flex-col bg-background/30 text-foreground"
    :class="[
      { resizing, 'files-resizing': filesResizing },
      resizing || filesResizing ? 'cursor-col-resize select-none' : '',
    ]"
    data-test="layout"
  >
    <!-- 皮肤继承模式(第八轮降密):栏玻璃 blur-md(12px)+底色 /35——24px 模糊核
         会把 1~2.5px 星点与 2px 流星细线在 backdrop 内物理抹除,降密后亮星/流星
         透过毛玻璃呈柔光斑「隐约可见」。栏内 fixed 弹层(es-settings 等)已全部
         Teleport 到 body,栏上 backdrop-filter 安全;唯根容器不加(toast 是其
         fixed 后代,须以视口为包含块)。浮层(toast/菜单/弹窗)保持实色。 -->
    <!-- 标题栏双栏合一:topbar 整行可拖动窗口(--wails-draggable 是 Wails v2 的
         窗口拖拽 CSS 契约),交互按钮逐个降级为 no-drag 保证可点击。
         定高 40px 与 macOS 标题栏视觉融合;padding-left 78px 给左上角红绿灯
         留位(标准位三枚按钮约 60px 宽,余量让品牌标识与红绿灯不贴)。 -->
    <header
      class="z-10 flex h-10 flex-none items-center gap-1 border-b border-glass-border bg-background/40 pr-3 pl-[78px] backdrop-blur-md backdrop-saturate-150"
      data-test="topbar"
      style="--wails-draggable: drag"
    >
      <div class="flex flex-none items-center gap-1.5" data-test="brand">
        <BrandLogo class="size-4.5 flex-none text-foreground" />
        <span class="text-[13px] font-semibold tracking-tight">圣手运河</span>
      </div>
      <div class="flex-1"></div>
      <Button
        variant="ghost"
        size="sm"
        type="button"
        class="cursor-pointer text-[13px]"
        data-test="btn-refresh-active"
        style="--wails-draggable: no-drag"
        :disabled="!active || active.kind === 'sql' || active.kind === 'ch-sql' || active.kind === 'mysql-sql' || active.kind === 'es-sql' || active.kind === 'hive-sql'"
        @click="refreshActive"
      >
        <RefreshCw class="size-3.5" />
        刷新
      </Button>
      <Button
        variant="ghost"
        size="icon"
        type="button"
        class="relative size-7 cursor-pointer"
        :class="updateAvailable ? 'has-update' : ''"
        data-test="btn-update"
        style="--wails-draggable: no-drag"
        :title="updateAvailable ? `发现新版本 ${latestVersion}，点击查看` : '检查更新'"
        @click="openUpdate"
      >
        <ArrowDownToLine class="size-4" />
        <span
          v-if="updateAvailable"
          class="update-dot absolute top-[3px] right-[3px] size-2 rounded-full bg-destructive ring-2 ring-background"
          data-test="update-dot"
        ></span>
      </Button>
      <Button
        variant="ghost"
        size="sm"
        type="button"
        class="cursor-pointer text-[13px]"
        data-test="btn-new-query"
        style="--wails-draggable: no-drag"
        :disabled="!canNewQuery"
        :title="canNewQuery ? '新建查询' : '请先打开 Kafka/ClickHouse 连接的标签页'"
        @click="openNewQuery"
      >
        <FilePlus class="size-3.5" />
        新建查询
      </Button>
      <Button
        variant="ghost"
        size="sm"
        type="button"
        class="cursor-pointer text-[13px]"
        data-test="btn-settings"
        style="--wails-draggable: no-drag"
        @click="showSettings = true"
      >
        <Settings class="size-3.5" />
        设置
      </Button>
      <Button
        variant="ghost"
        size="sm"
        type="button"
        class="cursor-pointer text-[13px]"
        data-test="btn-docs-open"
        style="--wails-draggable: no-drag"
        @click="showDocs = true"
      >
        <BookOpen class="size-3.5" />
        文档
      </Button>
      <Button
        variant="ghost"
        size="icon"
        type="button"
        class="size-7 cursor-pointer"
        data-test="btn-sql-files"
        style="--wails-draggable: no-drag"
        title="SQL文件"
        @click="toggleFilesPanel"
      >
        <FileText class="size-4" />
      </Button>
    </header>

    <div class="flex min-h-0 flex-1">
      <aside
        class="sidebar flex-none overflow-auto border-r border-glass-border bg-sidebar/35 text-sidebar-foreground backdrop-blur-md backdrop-saturate-150"
        :style="{ width: `${sidebarWidth}px` }"
        data-test="sidebar"
      >
        <ConnectionTree
          :connections="props.connections"
          @open-topic="openTopic"
          @open-group="openGroup"
          @open-lag="openLag"
          @open-redis-keys="openRedisKeys"
          @open-health="openHealth"
          @open-ch-table="openCHTable"
          @open-mysql-table="openMysqlTable"
          @open-hive-table="openHiveTable"
          @open-postgres-table="openPostgresTable"
          @open-es-index="openEsIndex"
          @open-es-template="openEsTemplate"
          @open-es-template-create="openEsTemplateCreate"
          @open-es-monitor="(id) => tabs.openEsMonitor(id)"
          @delete="removeConnection"
          @edit-connection="editConnection"
          @reorder="reorderConnections"
          @new="emit('new')"
        />
      </aside>

      <div
        class="sidebar-resizer relative z-[5] w-[5px] flex-none cursor-col-resize transition-colors hover:bg-border"
        :class="resizing ? 'bg-border' : 'bg-transparent'"
        data-test="sidebar-resizer"
        title="拖动调整侧边栏宽度"
        @mousedown.prevent="startResize"
      ></div>

      <main class="flex min-w-0 flex-1 flex-col">
        <!-- DBX 风格 tab 条:底部贯通分隔线,激活项 bg-accent + 上/侧边框与
             内容区相连;关闭钮 lucide X(12px),非激活 tab 悬停才出现。 -->
        <div v-if="tabs.openTabs.length" class="flex flex-none items-end gap-1 border-b border-glass-border px-2 pt-1">
          <div
            v-for="(t, i) in tabs.openTabs"
            :key="t.id"
            class="group flex h-8 max-w-[200px] cursor-pointer items-center gap-1.5 rounded-t-md border border-b-0 px-2.5 text-[13px] whitespace-nowrap transition-colors"
            :class="[
                          t.id === tabs.activeTabId
                ? 'active border-glass-border bg-accent text-foreground shadow-glow'
                : 'border-transparent text-muted-foreground hover:bg-accent/60 hover:text-foreground',
              dragFrom === i ? 'dragging opacity-50' : '',
            ]"
            data-test="tab"
            draggable="true"
            @click="tabs.setActive(t.id)"
            @contextmenu.prevent.stop="openTabContextMenu($event, t)"
            @dragstart="onTabDragStart($event, i)"
            @dragover.prevent="onTabDragOver($event, i)"
            @drop.prevent="onTabDrop($event, i)"
            @dragend="onTabDragEnd"
          >
            <span class="min-w-0 truncate" data-test="tab-title">{{ t.title }}</span>
            <button
              type="button"
              class="cursor-pointer rounded-sm border-none bg-transparent p-0.5 leading-none text-muted-foreground transition-opacity hover:text-destructive"
              :class="t.id === tabs.activeTabId ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'"
              data-test="tab-close"
              @click.stop="tabs.closeTab(t.id)"
            >
              <X class="size-3" />
            </button>
          </div>
        </div>

        <div class="min-h-0 flex-1 overflow-auto">
          <HomeView v-if="!active" />
          <!-- 单点动态组件 + KeepAlive:缓存键 = tab id(同类多 tab 实例隔离),
               切走缓存切回复用;max 为 LRU 上限兜底内存,全部 tab 关闭时随
               KeepAlive 卸载整体释放。props/事件接线见 viewPropBuilders/
               currentEvents,与原 v-else-if 链逐字等价。 -->
          <KeepAlive v-else :max="VIEW_CACHE_MAX">
            <component :is="currentView" :key="currentKey" ref="activeViewInstance" v-bind="currentProps" v-on="currentEvents" />
          </KeepAlive>
        </div>
      </main>

      <div
        v-if="filesOpen"
        class="files-resizer relative z-[5] w-[5px] flex-none cursor-col-resize transition-colors hover:bg-border"
        :class="filesResizing ? 'bg-border' : 'bg-transparent'"
        data-test="files-resizer"
        title="拖动调整 SQL文件栏宽度"
        @mousedown.prevent="startFilesResize"
      ></div>

      <aside
        v-if="filesOpen"
        class="files-sidebar flex-none overflow-auto border-l border-glass-border bg-sidebar/35 text-sidebar-foreground backdrop-blur-md backdrop-saturate-150"
        :style="{ width: `${filesWidth}px` }"
        data-test="files-sidebar"
      >
        <QueryFilesPanel ref="filesPanelRef" :console-api="activeConsoleApi" @open="openQueryFileFromPanel" />
      </aside>
    </div>

    <StatusBar :readonly="readonlyMode" />

    <!-- 全局轻提示浮层:由 toast store 驱动,底部居中,自动消失在 store 内定时。
         <Transition> 提供淡入 + 上浮进出场(toast-enter-*,见底部样式)。 -->
    <Transition name="toast">
      <div
        v-if="toast.message"
        class="pointer-events-none fixed bottom-[46px] left-1/2 z-[1500] max-w-[70vw] -translate-x-1/2 rounded-md border border-border bg-popover px-4 py-2 text-[13px] text-foreground shadow-md"
        data-test="toast"
      >
        {{ toast.message }}
      </div>
    </Transition>

    <ProducerPanel
      v-if="activeTopic"
      :show="showProducer"
      :connection-id="activeTopic.connectionId"
      :topic="activeTopic.topic ?? ''"
      :partitions="activeTopic.partitions ?? []"
      @close="showProducer = false"
    />
    <!-- 设置面板「关于」页点检查更新:沿用已有 UpdateDialog,避免重复弹窗。 -->
    <SettingsPanel :show="showSettings" @close="showSettings = false; loadReadonlyMode()" @check-update="showUpdate = true" />
    <UpdateDialog :show="showUpdate" @close="showUpdate = false" />
    <DocsDialog :show="showDocs" @close="showDocs = false" />
    <CommandPalette ref="paletteRef" />

    <!-- Tab context menu. Teleported to <body> so a backdrop-filter ancestor
         cannot confine the fixed positioning (same rationale as the command
         palette). It renders at the cursor and closes on outside click or
         Escape; the 刷新 item is omitted for sql tabs, which own their editor
         state and are excluded from unified refresh. -->
    <Teleport to="body">
      <div
        v-if="contextTab"
        ref="contextMenuEl"
        class="fixed z-[1200] flex min-w-[130px] flex-col rounded-md border border-border bg-popover p-1 shadow-md"
        data-test="tab-context-menu"
        :style="{ left: `${contextX}px`, top: `${contextY}px` }"
        @click.stop
        @contextmenu.prevent.stop
      >
        <button
          class="cursor-pointer rounded-sm px-2.5 py-1.5 text-left text-[13px] text-foreground transition-colors hover:bg-accent"
          type="button"
          data-test="context-close"
          @click="contextClose"
        >
          关闭
        </button>
        <button
          class="cursor-pointer rounded-sm px-2.5 py-1.5 text-left text-[13px] text-foreground transition-colors hover:bg-accent"
          type="button"
          data-test="context-close-others"
          @click="contextCloseOthers"
        >
          关闭其他
        </button>
        <button
          class="cursor-pointer rounded-sm px-2.5 py-1.5 text-left text-[13px] text-foreground transition-colors hover:bg-accent"
          type="button"
          data-test="context-close-all"
          @click="contextCloseAll"
        >
          关闭全部
        </button>
        <button
          v-if="contextTab.kind !== 'sql' && contextTab.kind !== 'ch-sql' && contextTab.kind !== 'mysql-sql' && contextTab.kind !== 'postgres-sql' && contextTab.kind !== 'es-sql' && contextTab.kind !== 'hive-sql'"
          class="cursor-pointer rounded-sm px-2.5 py-1.5 text-left text-[13px] text-foreground transition-colors hover:bg-accent"
          type="button"
          data-test="context-refresh"
          @click="contextRefresh"
        >
          刷新
        </button>
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
/* 迁移保留:更新红点的脉冲动画依赖 @keyframes 声明,无法用单一工具类表达
   (keyframes 需落在本组件 scoped 层);红点的定位/底色/描边环已全部改用
   Tailwind 工具类(见模板 .update-dot 上的类)。 */
.update-dot {
  animation: update-dot-pulse 2s ease-in-out infinite;
}
@keyframes update-dot-pulse {
  0%, 100% { transform: scale(1); opacity: 1; }
  50% { transform: scale(0.82); opacity: 0.55; }
}

/* Toast 进出场:淡入 + 上浮(translateY(8px)→0 + opacity),240ms --ui-ease。
   时长/缓动一律消费 ui-tokens 令牌,不写死。Tailwind 的 -translate-x-1/2 走
   translate 属性,与这里的 transform 叠加,不冲突。 */
.toast-enter-active,
.toast-leave-active {
  transition:
    opacity var(--ui-dur-slow) var(--ui-ease),
    transform var(--ui-dur-slow) var(--ui-ease);
}
.toast-enter-from,
.toast-leave-to {
  opacity: 0;
  transform: translateY(8px);
}
</style>
