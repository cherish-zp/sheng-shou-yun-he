<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, unref, watch } from 'vue'
import type { SqlTableSchema } from '@/components/common/SqlEditor.vue'
import { getApi } from '@/api/client'
import type { MysqlTableColumn, MysqlTableDDLRequest } from '@/api/types'
import { parseCHSingleTableSelect } from '@/utils/chSql'
import { splitSqlStatements } from '@/utils/sqlSplit'
import {
  applyPaste as applyPasteBlock,
  emptyRow,
  missingRequiredColumns,
  primaryKeyValueText,
  type RowEditColumn,
} from '@/utils/rowEdit'
import { useQueryFiles } from '@/composables/queryFiles'
import { useStatementMarks, useConsoleCursor, statementSummary, tabLabel, tabsFromSegments, applyTabStatus, marksFromResults } from '@/composables/useConsoleStatements'
import type { MarkedStatement } from '@/composables/useConsoleStatementRefresh'
import { useConsolePaging } from '@/composables/useConsolePaging'
import { useConsoleLayout } from '@/composables/useConsoleLayout'
import { useConsoleCellUpdate } from '@/composables/useConsoleCellUpdate'
import { useConsoleCellEdit, resolveSourceTable } from '@/composables/useConsoleCellEdit'
import { useConsoleRowDelete, pkLocateHint, buildPkWhere } from '@/composables/useConsoleRowDelete'
import { refreshStatementInPlace } from '@/composables/useConsoleStatementRefresh'
import { useTabsStore } from '@/store/tabs'
import { useToastStore } from '@/store/toast'
import SqlEditor from '@/components/common/SqlEditor.vue'
import SqlResultCard, { type ResultRowEdit } from '@/components/common/SqlResultCard.vue'
import SqlResultTabs, { type ResultTabItem } from '@/components/common/SqlResultTabs.vue'
import PromptDialog from '@/components/common/PromptDialog.vue'
import ConfirmDialog from '@/components/common/ConfirmDialog.vue'
import TableDdlCard from '@/components/common/TableDdlCard.vue'
import { Button } from '@/components/ui/button'
import { Loader2, X } from 'lucide-vue-next'
import * as App from '../../../wailsjs/go/backend/App'

// tabId 必填:控制台据此把 tabs store 中自己的 tab 重命名为当前关联文件名。
const props = defineProps<{ tabId: string; connectionId: string; database?: string }>()

// MysqlExecute / MysqlPreviewCellUpdate / MysqlUpdateCell / ListMysqlTables 绑定
// 尚未由 wails generate module 生成,这里按显式形状断言调用(req 为
// snake_case 字段原样,Wails 按字段名序列化);生成后签名一致,无需改动本文件。
interface MysqlColumn {
  name: string
  type: string
  comment?: string
}
interface MysqlStatementResult {
  sql: string
  duration_ms: number
  error?: string
  columns?: MysqlColumn[]
  rows?: (string | null)[][]
  // 单表 SELECT 时后端填充的主键列名数组(供结果卡行选择/INSERT 选项)。
  primary_key?: string[]
  // 单表 SELECT 的来源库/表(未限定表名按执行库解析),供「删除行」定位;
  // 非单表或解析失败时缺省。
  source_database?: string
  source_table?: string
  // 服务端分页结果:≥0 精确总数;-1 无法计数(SHOW 类取满一页);缺省未启用。
  total_rows?: number
}
interface MysqlTableInfo {
  name: string
  engine?: string
  table_rows?: number
  comment?: string
}
// 单元格更新目标:参数化在后端,前端只传列名与值(禁止拼 SQL 文本执行)。
interface MysqlCellRef {
  column: string
  value: string | null
}
interface MysqlCellUpdateTarget {
  connection_id: string
  database: string // '' = 连接当前库
  table: string
  set: MysqlCellRef
  where: MysqlCellRef[] // 行定位:主键列原值,无主键表整行所有列原值(NULL→null)
}
// 按行删除目标(与单元格更新同形状约束):where 只允许主键列(后端强制),
// database/table 取后端回传的来源定位。
interface MysqlDeleteRowTarget {
  connection_id: string
  database: string
  table: string
  where: MysqlCellRef[]
}

const app = App as unknown as {
  MysqlExecute(req: { connection_id: string; sql: string; database?: string; limit?: number; offset?: number }): Promise<MysqlStatementResult[]>
  MysqlPreviewCellUpdate(req: MysqlCellUpdateTarget): Promise<{ statement: string; matched_rows: number }>
  MysqlUpdateCell(req: MysqlCellUpdateTarget): Promise<void>
  MysqlPreviewDeleteRow(req: MysqlDeleteRowTarget): Promise<{ statement: string; matched_rows: number }>
  MysqlDeleteRow(req: MysqlDeleteRowTarget): Promise<void>
  ListMysqlTables(req: { connection_id: string; database: string }): Promise<MysqlTableInfo[]>
  // ListMysqlDatabases 绑定已生成,签名为 (connection_id: string) => Promise<string[]>;
  // 为与未生成方法统一经断言对象调用,这里按实际形状声明。
  ListMysqlDatabases(id: string): Promise<string[]>
}

const sql = ref('')
const running = ref(false)
const error = ref<string | null>(null)
const results = ref<MysqlStatementResult[]>([])
const editor = ref<InstanceType<typeof SqlEditor> | null>(null)

// --- 结果 Tab 条:每个语句结果一个 tab,Tab 条下方只渲染 active 的那张卡。 ---
// label = 语句起始上方最近的注释文本(commentAbove),无注释回退「结果 N」;
// status 随运行推进 running → ok/fail;title 为语句单行摘要。
const resultTabs = ref<ResultTabItem[]>([])
const activeResult = ref(0)
const activeCard = computed(() => results.value[activeResult.value])

// --- 结果区分页(服务端分页,默认 500 条/页) --------------------------------
// 新查询成功后记录 lastRequest(重放依据)并回到第 1 页;翻页 = lastRequest
// + 新 offset 重新执行,不经过编辑器(编辑器内容可能与重放脚本不同)。
// 状态与翻页动作由 useConsolePaging 组合式承担;replay 闭包携带当前库。
const {
  pageSize: PAGE_SIZE,
  page,
  rowResults,
  exactTotal,
  allUnknownTotal,
  pagerVisible,
  lastPage,
  pagerInfo,
  canPrev,
  canNext,
  commitRequest,
  prevPage,
  nextPage,
} = useConsolePaging<MysqlStatementResult, { sql: string; database: string }>({
  results,
  running,
  statementOf: (r) => r.sql,
  replay: (req, targetPage) => {
    void executeScript(req.sql, req.database, targetPage)
  },
})

// (只读判定/分页可见性/页码信息/翻页动作均在 useConsolePaging 组合式内。)

// (语句摘要/tab 标签/运行 tab 生成/状态映射由 useConsoleStatements 共享模块
// 提供;行为与既有实现逐字一致。)

// --- 三层补全(表 → 列):挂载时(及 database 变化)拉表清单,再查一次
// information_schema.columns 组装列;失败静默降级,不打断编辑。 ---
const tables = ref<SqlTableSchema[]>([])

// 数据库名内嵌进只读系统表查询的 SQL 文本前,按 MySQL 字符串字面量转义
// (反斜杠与单引号),防止特殊字符破坏语句结构。
function quoteLiteral(s: string): string {
  return `'${s.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`
}

// --- 当前库(单一状态源):命令条选择器、执行 payload、保存文件头、三层补全
// 都取自 activeDb;初值来自入口传参(表浏览器等),为空 = 连接默认库。 ---
const activeDb = ref(props.database ?? '')
const databases = ref<string[]>([])

// 选项 = 后端库清单;activeDb(含失败降级场景)不在清单时动态追加,保证当前值可见。
const dbOptions = computed(() =>
  activeDb.value && !databases.value.includes(activeDb.value)
    ? [...databases.value, activeDb.value]
    : databases.value,
)

// 拉取库清单供选择器展示;失败静默为空,不影响编辑与执行。
async function loadDatabases(): Promise<void> {
  try {
    databases.value = await app.ListMysqlDatabases(props.connectionId)
  } catch {
    databases.value = []
  }
}

// 切换当前库(选择器手动切换 / 载入文件恢复):重拉三层补全并重置语句标记;
// 同库为幂等空操作。
async function switchDb(db: string): Promise<void> {
  if (activeDb.value === db) return
  activeDb.value = db
  markedStatements.value = []
  await loadTables()
}

function onDbChange(e: Event): void {
  void switchDb((e.target as HTMLSelectElement).value)
}

async function loadTables(): Promise<void> {
  let db = activeDb.value
  if (!db) {
    // 未指定库:先探测连接的当前库;失败降级为仅表名层。探测出的库只影响
    // 补全与选择器选项,不改 activeDb(执行仍按连接默认库)。
    try {
      const res = await app.MysqlExecute({
        connection_id: props.connectionId,
        sql: 'SELECT DATABASE()',
        database: activeDb.value,
      })
      db = res[0]?.rows?.[0]?.[0] ?? ''
      if (db && !databases.value.includes(db)) databases.value = [...databases.value, db]
    } catch {
      db = ''
    }
  }
  try {
    const list = await app.ListMysqlTables({ connection_id: props.connectionId, database: db })
    const columnsByTable: Record<string, string[]> = {}
    if (db) {
      try {
        const res = await app.MysqlExecute({
          connection_id: props.connectionId,
          sql: `SELECT table_name, column_name FROM information_schema.columns WHERE table_schema = ${quoteLiteral(db)} ORDER BY ordinal_position`,
          database: activeDb.value,
        })
        for (const row of res[0]?.rows ?? []) {
          const tableName = row[0]
          const columnName = row[1]
          if (tableName == null || columnName == null) continue
          ;(columnsByTable[tableName] ??= []).push(columnName)
        }
      } catch {
        // 列清单拉取失败:降级为仅表名层。
      }
    }
    tables.value = list.map((t) => {
      const cols = columnsByTable[t.name]
      return cols && cols.length > 0 ? { name: t.name, columns: cols } : { name: t.name }
    })
  } catch {
    tables.value = []
  }
}

// --- 语句状态标记(useConsoleStatements 共享模块;编辑器内容变化后按语句
// 文本对 split 结果重新定位,匹配不到的丢弃) ---
const { markedStatements, statementMarks } = useStatementMarks({ sql, split: splitSqlStatements })

// --- 光标位置与「执行当前语句」(useConsoleStatements 共享模块) ---
const { cursorPos, onCursor, statementAtCursor } = useConsoleCursor({ sql, split: splitSqlStatements })

// 单语句执行:只发该段文本,结果数组替换为该条结果;发起即置 running 标记,
// 并预置单个 running tab(标签优先取该语句的前置注释)。新查询成功后记录
// lastRequest 并回到第 1 页(服务端分页默认 500 条/页)。有未提交行编辑时
// 先弹防误丢确认(guardPendingLoss),取消则不执行。
async function runSingle(text: string): Promise<void> {
  if (running.value) return
  if (!text.trim()) return
  if (!(await guardPendingLoss())) return
  running.value = true
  error.value = null
  resultsOpen.value = true
  markedStatements.value = [{ text, status: 'running' }]
  const seg = splitSqlStatements(sql.value).find((s) => s.text.trim() === text.trim())
  resultTabs.value = [
    {
      label: seg ? tabLabel(sql.value, seg.from, 0) : '结果 1',
      status: 'running',
      title: statementSummary(text),
    },
  ]
  activeResult.value = 0
  try {
    const res = await app.MysqlExecute({
      connection_id: props.connectionId,
      sql: text,
      database: activeDb.value,
      limit: PAGE_SIZE,
      offset: 0,
    })
    results.value = res
    commitRequest({ sql: text, database: activeDb.value }, 1)
    // 选中文本可能含多条语句:结果多于预置 tab 时按序回退「结果 N」补齐。
    resultTabs.value = res.map((r, i) => ({
      label: resultTabs.value[i]?.label ?? `结果 ${i + 1}`,
      status: r.error ? 'fail' : 'ok',
      title: resultTabs.value[i]?.title ?? statementSummary(r.sql),
    }))
    markedStatements.value = marksFromResults([text], res, (r) => r.sql)
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    error.value = msg
    markedStatements.value = [{ text, status: 'fail', detail: msg }]
    resultTabs.value = resultTabs.value.map((t) => ({ ...t, status: 'fail' }))
  } finally {
    running.value = false
  }
}

// ⌘Enter:选区非空仍执行选中文本(沿用 getSelection 优先);否则执行光标所在语句。
async function runCurrentStatement(): Promise<void> {
  const selection = editor.value?.getSelection() ?? ''
  if (selection.trim() !== '') {
    await runSingle(selection)
    return
  }
  const text = statementAtCursor()
  if (text === null || !text.trim()) return
  await runSingle(text)
}

// 运行全部:整段脚本交给后端拆分,标记按 split 段与返回结果顺序映射;
// 结果 tab 同步推进(running → ok/fail),active 重置到第 0 个。
async function runAll(): Promise<void> {
  if (running.value) return
  if (!sql.value.trim()) return
  await executeScript(sql.value, activeDb.value, 1)
}

// 执行一段脚本(新查询 targetPage=1;翻页 = 重放 lastRequest + 新 offset)。
// 成功后记录 lastRequest 与当前页码;失败保持原页码,便于重试。有未提交行
// 编辑时先弹防误丢确认(guardPendingLoss,覆盖运行全部与翻页重放入口)。
async function executeScript(script: string, database: string, targetPage: number): Promise<void> {
  if (running.value) return
  if (!(await guardPendingLoss())) return
  running.value = true
  error.value = null
  resultsOpen.value = true
  const segs = splitSqlStatements(script)
  markedStatements.value = segs.map((s): MarkedStatement => ({ text: s.text, status: 'running' }))
  resultTabs.value = tabsFromSegments(segs, script)
  activeResult.value = 0
  try {
    const res = await app.MysqlExecute({
      connection_id: props.connectionId,
      sql: script,
      database,
      limit: PAGE_SIZE,
      offset: (targetPage - 1) * PAGE_SIZE,
    })
    results.value = res
    resultTabs.value = applyTabStatus(resultTabs.value, res)
    markedStatements.value = res.map((r, i): MarkedStatement => ({
      text: segs[i]?.text ?? r.sql,
      status: r.error ? 'fail' : 'ok',
      detail: r.error ?? `${r.duration_ms} ms`,
    }))
    commitRequest({ sql: script, database }, targetPage)
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    error.value = msg
    markedStatements.value = segs.map((s): MarkedStatement => ({ text: s.text, status: 'fail', detail: msg }))
    resultTabs.value = resultTabs.value.map((t) => ({ ...t, status: 'fail' }))
  } finally {
    running.value = false
  }
}

// SqlEditor 主动请求执行某条语句(如编辑器内置快捷键)——走单语句逻辑。
function onRunStatement(text: string): void {
  void runSingle(text)
}

// 右键菜单「执行选中语句」:按整段选中文本执行(多语句由后端拆分);空选区忽略。
function onRunSelection(text: string): void {
  if (!text.trim()) return
  void runSingle(text)
}

// --- Ctrl+表名查看建表语句(tableProbe;悬停轻预览 + Ctrl+点击固定) ---------
// SqlEditor 负责表名探测与 300ms 悬停防抖;本层维护 { none|hover|pinned }
// 状态机、数据获取(300ms 防抖 + 30s TTL Map 缓存,切连接/库清空)、
// hover 离开 150ms 延迟收起与 pinned 的 Esc/点外关闭。

type DdlMode = 'none' | 'hover' | 'pinned'
const DDL_FETCH_DEBOUNCE_MS = 300
const DDL_CACHE_TTL_MS = 30_000
const DDL_HIDE_DELAY_MS = 150

const toast = useToastStore()
const ddlCard = ref<{ mode: DdlMode; tableName: string; x: number; y: number }>({
  mode: 'none',
  tableName: '',
  x: 0,
  y: 0,
})
const ddlLoading = ref(false)
const ddlError = ref('')
const ddlText = ref('')
// 组件内缓存:键 = 表名,值 = { ddl, at };切换连接/库清空。
const ddlCache = new Map<string, { ddl: string; at: number }>()
// 在途请求序号:目标切换(换表/收起/固定)后,旧响应按序号失配丢弃。
let ddlRequestId = 0
let ddlFetchTimer: ReturnType<typeof setTimeout> | null = null
let ddlHideTimer: ReturnType<typeof setTimeout> | null = null

function clearDdlTimers(): void {
  if (ddlFetchTimer !== null) {
    clearTimeout(ddlFetchTimer)
    ddlFetchTimer = null
  }
  if (ddlHideTimer !== null) {
    clearTimeout(ddlHideTimer)
    ddlHideTimer = null
  }
}

// 命中 30s 内缓存直接展示(不发请求);返回是否命中。
function applyDdlCache(name: string): boolean {
  const hit = ddlCache.get(name)
  if (!hit || Date.now() - hit.at >= DDL_CACHE_TTL_MS) return false
  ddlText.value = hit.ddl
  ddlError.value = ''
  ddlLoading.value = false
  return true
}

function fetchDdl(name: string): void {
  if (applyDdlCache(name)) return
  ddlRequestId += 1
  const id = ddlRequestId
  ddlLoading.value = true
  ddlError.value = ''
  ddlText.value = ''
  const req: MysqlTableDDLRequest = {
    connection_id: props.connectionId,
    database: activeDb.value,
    table: name,
  }
  getApi()
    .mysqlTableDDL?.(req)
    .then((ddl) => {
      if (id !== ddlRequestId) return
      ddlCache.set(name, { ddl, at: Date.now() })
      ddlText.value = ddl
      ddlLoading.value = false
    })
    .catch((e: unknown) => {
      if (id !== ddlRequestId) return
      // 错误文案沿用后端原文。
      ddlError.value = e instanceof Error ? e.message : String(e)
      ddlLoading.value = false
    })
}

// hover 展示:pinned 态忽略悬停;命中缓存立即展示,否则防抖后拉取。
function showDdlHover(name: string, x: number, y: number): void {
  if (ddlCard.value.mode === 'pinned') return
  if (ddlHideTimer !== null) {
    clearTimeout(ddlHideTimer)
    ddlHideTimer = null
  }
  ddlCard.value = { mode: 'hover', tableName: name, x, y }
  if (applyDdlCache(name)) return
  if (ddlFetchTimer !== null) clearTimeout(ddlFetchTimer)
  ddlFetchTimer = setTimeout(() => {
    ddlFetchTimer = null
    fetchDdl(name)
  }, DDL_FETCH_DEBOUNCE_MS)
}

// hover 离开:150ms 延迟收起(防抖动;期内重新悬停同表则继续展示)。
function hideDdlHover(): void {
  if (ddlCard.value.mode !== 'hover') return
  if (ddlHideTimer !== null) clearTimeout(ddlHideTimer)
  ddlHideTimer = setTimeout(() => {
    ddlHideTimer = null
    if (ddlCard.value.mode !== 'hover') return
    ddlCard.value = { mode: 'none', tableName: '', x: 0, y: 0 }
  }, DDL_HIDE_DELAY_MS)
}

// Ctrl+点击固定:立即拉取(命中缓存直接展示),悬停不再改变卡片。
function pinDdl(target: { name: string; x: number; y: number }): void {
  clearDdlTimers()
  ddlCard.value = { mode: 'pinned', tableName: target.name, x: target.x, y: target.y }
  fetchDdl(target.name)
}

function closeDdlCard(): void {
  ddlRequestId += 1
  clearDdlTimers()
  ddlLoading.value = false
  ddlCard.value = { mode: 'none', tableName: '', x: 0, y: 0 }
}

function onTableHover(p: { name: string; x: number; y: number }): void {
  showDdlHover(p.name, p.x, p.y)
}

function onTableLeave(): void {
  hideDdlHover()
}

function onTablePin(p: { name: string; x: number; y: number }): void {
  pinDdl(p)
}

function onTableUnpin(): void {
  if (ddlCard.value.mode === 'pinned') closeDdlCard()
}

// pinned 态:Esc 关闭;点击卡片外(编辑器内 Ctrl+点表名/空白由 table-unpin
// emit 与此殊途同归)关闭。
function onDocDdlPointerDown(ev: MouseEvent): void {
  if (ddlCard.value.mode !== 'pinned') return
  const card = ddlCardEl.value?.$el
  if (card && ev.target instanceof Node && card.contains(ev.target)) return
  closeDdlCard()
}

function onDocDdlKeydown(ev: KeyboardEvent): void {
  if (ddlCard.value.mode === 'pinned' && ev.key === 'Escape') closeDdlCard()
}

const ddlCardEl = ref<{ $el: HTMLElement } | null>(null)

// 复制 DDL:clipboard 失败/缺失时降级 execCommand(与 SqlResultCard 同策略)。
async function copyDdl(): Promise<void> {
  let ok = false
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(ddlText.value)
      ok = true
    }
  } catch {
    ok = false
  }
  if (!ok) {
    const textarea = document.createElement('textarea')
    textarea.value = ddlText.value
    textarea.setAttribute('readonly', '')
    textarea.style.position = 'fixed'
    textarea.style.opacity = '0'
    document.body.appendChild(textarea)
    textarea.select()
    try {
      ok = document.execCommand('copy')
    } catch {
      ok = false
    }
    textarea.remove()
  }
  if (ok) toast.show('已复制建表语句')
}

// 切换连接/库:清空缓存并收起卡片(缓存按连接+库生效,避免跨库误用)。
watch([() => props.connectionId, activeDb], () => {
  ddlCache.clear()
  if (ddlCard.value.mode !== 'none') closeDdlCard()
})

// --- IDE 式布局:可拖拽结果区(useConsoleLayout 组合式;高度持久化与
// 双击恢复语义不变) ---
const { resultsOpen, resultsHeight, resultsResizing, rootRef, startResultsResize, resetResultsHeight } =
  useConsoleLayout()

// --- 状态栏:光标行列 / 语句条数 / 最近耗时 ------------------------------------
const statementCount = computed(() => splitSqlStatements(sql.value).length)
const lastDurationMs = computed(() => results.value.reduce((sum, r) => sum + (r.duration_ms ?? 0), 0))

// --- 查询结果行内编辑(仅单表 SELECT 结果可编辑) -----------------------------
// 结果若来自单表 SELECT(允许 WHERE/ORDER BY/LIMIT),卡片发出 cell-dblclick
// 进入行内编辑;edit-commit 后预览(确认弹窗展示后端生成的 UPDATE 语句全文
// 与匹配行数),确认执行成功后重新执行该条语句刷新结果。复杂查询只读。
// 预览/执行状态机由 useConsoleCellUpdate 组合式承担(MySQL 侧只传列名与值)。
const {
  previewing: cuPreviewing,
  error: cuError,
  confirmOpen: cuConfirmOpen,
  statement: cuStatement,
  matchedRows: cuMatchedRows,
  request: requestCellUpdate,
  confirm: confirmCellUpdateMachine,
  cancel: cancelCellUpdateMachine,
} = useConsoleCellUpdate<MysqlCellUpdateTarget>({
  preview: (target) => app.MysqlPreviewCellUpdate(target),
  execute: (target) => app.MysqlUpdateCell(target),
})

// 每条语句结果是否可编辑:有 error 的结果与解析不出单表来源的结果只读。
const editableResults = computed<boolean[]>(() =>
  results.value.map((r) => !r.error && parseCHSingleTableSelect(r.sql) !== null),
)

// 行内编辑状态由 useConsoleCellEdit 组合式承担(目标/草稿/进入与退出守卫)。
const { cellEdit, editingFor, startCellEdit, cancelCellEdit } = useConsoleCellEdit<MysqlStatementResult>({
  running,
  results,
  editableResults,
})

// 卡片事件适配:edit-commit 的 value 契约为 string|null(实现恒为字符串),
// 统一归一化为空串(空输入按 NULL 写入)。

// where 条件定位:结果携带主键时仅取主键列原值(NULL→null,定位最精确);
// 无主键表退化为整行所有列(后端允许整行定位,与 Navicat 行为一致)。
function buildWhere(r: MysqlStatementResult, rowIndex: number): MysqlCellRef[] {
  const cols = r.columns ?? []
  const row = r.rows?.[rowIndex] ?? []
  const names = (r.primary_key?.length ?? 0) > 0 ? (r.primary_key as string[]) : cols.map((c) => c.name)
  return names.map((name) => {
    const ci = cols.findIndex((c) => c.name === name)
    return { column: name, value: ci === -1 ? null : (row[ci] ?? null) }
  })
}

// 回车提交:构造 set(空输入→null)与定位 where(主键列或整行),交给预览并弹确认。
// 库表定位经 resolveSourceTable 共享实现:后端执行的权威来源
// (source_database/source_table,按执行时生效库解析)优先,仅在其缺失
// (旧后端)时退回文本解析值——否则未带库名前缀的语句会误落到连接默认库。
function commitCellEdit(stmtIndex: number, value: string): void {
  const e = cellEdit.value
  if (!e || e.stmtIndex !== stmtIndex) return
  const r = results.value[stmtIndex]
  const parsed = r ? parseCHSingleTableSelect(r.sql) : null
  const col = r?.columns?.[e.colIndex]
  cellEdit.value = null
  if (!r || !parsed || !col) return
  pendingStmtIndex = stmtIndex
  const source = resolveSourceTable(r, parsed)
  void requestCellUpdate({
    connection_id: props.connectionId,
    database: source.database,
    table: source.table,
    set: { column: col.name, value: value === '' ? null : value },
    where: buildWhere(r, e.rowIndex),
  })
}

// 待刷新的结果索引:确认成功后重跑该条语句并原位替换结果。
let pendingStmtIndex: number | null = null

// 确认弹窗文案:UPDATE 语句全文 + 匹配行数;匹配多行时追加警示,匹配 0 行
// 提示未命中(两种异常都把按钮置为危险色并禁用执行)。
const cellUpdateMessage = computed(() => {
  const n = cuMatchedRows.value
  const base = `${cuStatement.value}\n匹配 ${n} 行`
  if (n === 0) return `${base}\n未命中任何行,数据可能已被修改或不存在`
  return n > 1 ? `${base}\n注意:该条件命中 ${n} 行,将全部更新。` : base
})

async function confirmCellUpdate(): Promise<void> {
  const idx = pendingStmtIndex
  pendingStmtIndex = null
  if (!(await confirmCellUpdateMachine())) return
  const target = idx === null ? undefined : results.value[idx]
  if (!target) return
  // 刷新与该结果的原执行同页(当前页码),避免编辑后整页内容跳变。
  await refreshStatementInPlace({
    idx: idx as number,
    sql: target.sql,
    refetch: () =>
      app.MysqlExecute({
        connection_id: props.connectionId,
        sql: target.sql,
        database: activeDb.value,
        limit: PAGE_SIZE,
        offset: (page.value - 1) * PAGE_SIZE,
      }),
    results,
    markedStatements,
    resultTabs,
    onError: (msg) => {
      error.value = msg
    },
  })
}

function cancelCellUpdate(): void {
  pendingStmtIndex = null
  cancelCellUpdateMachine()
}

// --- 查询结果删除行(第一期单行;仅后端回传来源库/表且表有主键时可用) ---
// 行首 ✕ 按钮由 SqlResultCard 的 rowDelete prop 注入:hint 返回禁用原因或
// null(可删);点击后取该行主键列原值构造 where → 预览(确认弹窗展示 DELETE
// 全文与命中行数,命中 >1 视为定位不唯一禁用执行)→ 确认执行 → 同页刷新。
// 删除状态机由 useConsoleRowDelete 组合式承担;主键可定位校验(pkLocateHint)
// 与主键 where 构造(buildPkWhere)为共享实现。

// 单行删除的禁用判定:返回 null = 可删;非空 = 原因文案(来源定位为本源方言)。
function rowDeleteHint(r: MysqlStatementResult, rowIndex: number): string | null {
  if (!r.source_database || !r.source_table) {
    return '仅单表查询可删除:无法定位来源表'
  }
  return pkLocateHint(r, rowIndex)
}

const {
  error: drError,
  confirmOpen: drConfirmOpen,
  statement: drStatement,
  matchedRows: drMatchedRows,
  message: deleteRowMessage,
  request: requestDeleteRow,
  confirm: confirmDeleteRow,
  cancel: cancelDeleteRow,
} = useConsoleRowDelete<MysqlDeleteRowTarget, MysqlStatementResult>({
  results,
  running,
  markedStatements,
  resultTabs,
  statementOf: (r) => r.sql,
  errorSink: (msg) => {
    error.value = msg
  },
  hint: rowDeleteHint,
  buildTarget: (r, rowIndex) => ({
    connection_id: props.connectionId,
    database: r.source_database ?? '',
    table: r.source_table ?? '',
    where: buildPkWhere(r, rowIndex),
  }),
  preview: (target) => app.MysqlPreviewDeleteRow(target),
  execute: (target) => app.MysqlDeleteRow(target),
  refetchStatement: (sql) =>
    app.MysqlExecute({
      connection_id: props.connectionId,
      sql,
      database: activeDb.value,
      limit: PAGE_SIZE,
      offset: (page.value - 1) * PAGE_SIZE,
    }),
})

// 传给结果卡的 rowDelete 能力:确认弹窗等逻辑留在控制台层。
const activeRowDelete = computed(() => ({
  hint: (rowIndex: number): string | null => {
    const r = activeCard.value
    if (!r || r.error) return '当前结果不可删除'
    return rowDeleteHint(r, rowIndex)
  },
  delete: (rowIndex: number): void => {
    void requestDeleteRow(activeResult.value, rowIndex)
  },
}))

// --- IDEA 风格结果行编辑(+ 新增 / − 删除 / ✓ 提交 / ✕ 撤销) ---------------
// 仅「可编辑结果」开放:单表 SELECT(editableResults)且 resolveSourceTable
// 能定位来源库表。每个结果独立 pending 状态(Map<结果索引, {newRows, deletes}>),
// 结果对象被替换(重新执行/同页刷新)时按身份比对清空该结果的 pending,其他
// 结果保留。批量插入/删除经 setApi 注入的 api.mysqlInsertRows / mysqlDeleteRows
// (单事务,全有或全无);✓ 先插后删,删除前经 ConfirmDialog 确认。生产安全
// 模式(readonly_mode,与 Layout 同源读 getAppSettings)下整组按钮禁用。

interface PendingRowState {
  newRows: (string | null)[][]
  deletes: number[]
}

// 生产安全模式:与 Layout 同一来源(getAppSettings().readonly_mode),失败按
// 未开启处理(后端为最终裁决,前端仅作拦截提醒)。
const readonlyMode = ref(false)

async function loadReadonlyMode(): Promise<void> {
  try {
    const settings = await getApi().getAppSettings?.()
    readonlyMode.value = settings?.readonly_mode === true
  } catch {
    readonlyMode.value = false
  }
}

const pendingRowEdits = ref(new Map<number, PendingRowState>())
// 每个结果的列定义映射(RowEditColumn[],按结果列序对齐);+ 首次点击时拉取。
const rowEditMeta = ref(new Map<number, RowEditColumn[]>())

function ensurePending(idx: number): PendingRowState {
  let st = pendingRowEdits.value.get(idx)
  if (!st) {
    st = { newRows: [], deletes: [] }
    pendingRowEdits.value.set(idx, st)
  }
  return st
}

// 结果替换(重新执行/同页刷新)→ 该结果的 pending 与列定义缓存一并丢弃
// (行下标与新数据不再对应);身份未变的其他结果 pending 保留。
watch(results, (next, prev) => {
  for (const key of [...pendingRowEdits.value.keys()]) {
    if (prev[key] !== next[key]) {
      pendingRowEdits.value.delete(key)
      rowEditMeta.value.delete(key)
    }
  }
})

// mysqlTableColumns 的列定义映射为 RowEditColumn 并按「结果列序」排列:
// INSERT 的 columns 取该结果列名数组,pending 行必须与之逐位对齐(结果列
// 可能是表列的子集/别名序);结果中解析不到的列按可空无默认兜底。
function mapRowEditColumns(res: { columns: MysqlTableColumn[] }, resultCols: string[]): RowEditColumn[] {
  const byName = new Map(res.columns.map((c) => [c.name, c]))
  return resultCols.map((name) => {
    const c = byName.get(name)
    if (!c) return { name, nullable: true, hasDefault: false, autoIncrement: false, defaultValue: null }
    return {
      name: c.name,
      nullable: c.nullable === true,
      hasDefault: c.default_value != null,
      autoIncrement: c.extra.toLowerCase().includes('auto_increment'),
      defaultValue: c.default_value,
    }
  })
}

async function loadRowEditMeta(idx: number, r: MysqlStatementResult): Promise<RowEditColumn[] | null> {
  const cached = rowEditMeta.value.get(idx)
  if (cached) return cached
  const parsed = parseCHSingleTableSelect(r.sql)
  if (!parsed) return null
  const source = resolveSourceTable(r, parsed)
  const res = await getApi().mysqlTableColumns?.({
    connection_id: props.connectionId,
    database: source.database,
    table: source.table,
  })
  if (!res) return null
  const meta = mapRowEditColumns(res, (r.columns ?? []).map((c) => c.name))
  rowEditMeta.value.set(idx, meta)
  return meta
}

// + 新增行:预填 emptyRow(自增 null / 有默认值预填 / 其余 null);插入不需要
// 主键,主键为空也允许新增。
async function addPendingRow(idx: number, r: MysqlStatementResult): Promise<void> {
  if (readonlyMode.value) return
  const meta = await loadRowEditMeta(idx, r)
  if (!meta) {
    toast.show('无法获取表列定义,不能新增行')
    return
  }
  ensurePending(idx).newRows.push(emptyRow(meta))
}

// − 把勾选行标记待删:主键值含 NULL 的行无法定位,跳过并 toast 跳过数;
// 无主键时按钮已在卡片禁用,这里兜底忽略。
function markRowsForDelete(idx: number, r: MysqlStatementResult, rows: number[]): void {
  const pk = r.primary_key ?? []
  if (pk.length === 0) return
  const cols = r.columns ?? []
  let skipped = 0
  const st = ensurePending(idx)
  for (const ri of rows) {
    const row = r.rows?.[ri] ?? []
    const nullPk = pk.some((name) => {
      const ci = cols.findIndex((c) => c.name === name)
      return ci === -1 || row[ci] == null
    })
    if (nullPk) {
      skipped += 1
      continue
    }
    if (!st.deletes.includes(ri)) st.deletes.push(ri)
  }
  if (skipped > 0) toast.show(`${skipped} 行主键值为 NULL,无法定位,已跳过`)
}

// pending 行的粘贴/键入回写:把 TSV 矩形块从 (pendingRow, col) 锚点铺进新行
// (applyPaste 不可变返回新数组;键入在卡片层折叠为 1×1 块)。
function applyPendingPaste(idx: number, payload: { pendingRow: number; col: number; block: (string | null)[][] }): void {
  const st = pendingRowEdits.value.get(idx)
  if (!st) return
  st.newRows = applyPasteBlock(st.newRows, payload.pendingRow, payload.col, payload.block)
}

// ✕ 撤销:清空该结果 pending(不弹窗)。
function discardPending(idx: number): void {
  pendingRowEdits.value.delete(idx)
  toast.show('已撤销未提交的更改')
}

// 同页刷新某条结果(复用 refreshStatementInPlace,与原执行同页)。
async function refreshResultInPlace(idx: number): Promise<void> {
  const target = results.value[idx]
  if (!target) return
  await refreshStatementInPlace({
    idx,
    sql: target.sql,
    refetch: () =>
      app.MysqlExecute({
        connection_id: props.connectionId,
        sql: target.sql,
        database: activeDb.value,
        limit: PAGE_SIZE,
        offset: (page.value - 1) * PAGE_SIZE,
      }),
    results,
    markedStatements,
    resultTabs,
    onError: (msg) => {
      error.value = msg
    },
  })
}

// 批量删除确认弹窗(危险操作):wheres 在弹窗打开时按当前结果行快照固化,
// 确认/取消期间结果不会被替换,下标始终有效。
interface PendingDeleteBatch {
  idx: number
  database: string
  table: string
  wheres: { column: string; value: string | null }[][]
  message: string
}
const deleteRowsConfirm = ref<PendingDeleteBatch | null>(null)

// ✓ 确定:先插后删(两批各自单事务)。插入无确认弹窗,成功 toast 后清空新行;
// 失败 toast 错误原文并保留行内数据供修正重试(不再继续删除)。仅删除时直接
// 弹确认;插入成功且有待删行时,先固化 where 再弹确认,刷新推迟到删除落定后
// 一次性执行(若先刷新,待删下标会指向重取后的新行集而失配)。
async function commitPendingRows(idx: number, r: MysqlStatementResult): Promise<void> {
  const st = pendingRowEdits.value.get(idx)
  if (!st) return
  const parsed = parseCHSingleTableSelect(r.sql)
  if (!parsed) return
  const source = resolveSourceTable(r, parsed)
  let inserted = false
  if (st.newRows.length > 0) {
    try {
      const res = await getApi().mysqlInsertRows?.({
        connection_id: props.connectionId,
        database: source.database,
        table: source.table,
        columns: (r.columns ?? []).map((c) => c.name),
        rows: st.newRows,
      })
      if (!res) throw new Error('当前环境不支持批量插入')
      toast.show(`已插入 ${res.inserted_rows} 行`)
      st.newRows = []
      inserted = true
    } catch (e) {
      toast.show(e instanceof Error ? e.message : String(e))
      return
    }
  }
  if (st.deletes.length > 0) {
    const pk = r.primary_key ?? []
    const wheres = st.deletes.map((ri) => buildPkWhere(r, ri))
    const lines = [`将删除 ${st.deletes.length} 行:`]
    for (const ri of st.deletes.slice(0, 5)) {
      lines.push(primaryKeyValueText(pk, r.columns ?? [], r.rows?.[ri] ?? []))
    }
    if (st.deletes.length > 5) lines.push(`等共 ${st.deletes.length} 行`)
    deleteRowsConfirm.value = {
      idx,
      database: source.database,
      table: source.table,
      wheres,
      message: lines.join('\n'),
    }
    return
  }
  if (inserted) {
    if ((pendingRowEdits.value.get(idx)?.deletes.length ?? 0) === 0) pendingRowEdits.value.delete(idx)
    await refreshResultInPlace(idx)
  }
}

async function confirmDeleteRowsCommit(): Promise<void> {
  const batch = deleteRowsConfirm.value
  deleteRowsConfirm.value = null
  if (!batch) return
  try {
    const res = await getApi().mysqlDeleteRows?.({
      connection_id: props.connectionId,
      database: batch.database,
      table: batch.table,
      wheres: batch.wheres,
    })
    if (!res) throw new Error('当前环境不支持批量删除')
    toast.show(`已删除 ${res.deleted_rows} 行`)
    const st = pendingRowEdits.value.get(batch.idx)
    if (st) {
      st.deletes = []
      if (st.newRows.length === 0) pendingRowEdits.value.delete(batch.idx)
    }
  } catch (e) {
    // 失败:错误原文入 toast,删除标记保留供修正后重试。
    toast.show(e instanceof Error ? e.message : String(e))
    return
  }
  await refreshResultInPlace(batch.idx)
}

function cancelDeleteRowsCommit(): void {
  // 取消:已插入部分保持已提交(下次刷新落定),删除标记保留可重试。
  deleteRowsConfirm.value = null
}

// 传给结果卡的 rowEdit 能力(仅可编辑结果返回,否则 null = 卡片不渲染按钮组):
// readonly 时 enabled=false 渲染禁用态;canCommit 要求有待更改且新行不缺
// 「NOT NULL 无默认」列,commitHint 给出禁用原因(✓ 的 title)。
const activeRowEdit = computed<ResultRowEdit | null>(() => {
  const r = activeCard.value
  if (!r || r.error) return null
  const parsed = parseCHSingleTableSelect(r.sql)
  if (!parsed) return null
  const source = resolveSourceTable(r, parsed)
  if (!source.database || !source.table) return null
  const idx = activeResult.value
  const st = pendingRowEdits.value.get(idx) ?? { newRows: [], deletes: [] }
  const meta = rowEditMeta.value.get(idx)
  const missing = new Set<string>()
  if (meta) {
    for (const row of st.newRows) {
      for (const name of missingRequiredColumns(row, meta)) missing.add(name)
    }
  }
  const hasPending = st.newRows.length > 0 || st.deletes.length > 0
  const canCommit = hasPending && missing.size === 0
  const commitHint = !hasPending
    ? '没有待提交的更改'
    : missing.size > 0
      ? `缺少必填列: ${[...missing].join(', ')}`
      : '提交新增与删除'
  return {
    enabled: !readonlyMode.value,
    disabledHint: '生产安全模式下禁止修改数据',
    pendingNewRows: st.newRows,
    pendingDeleteRows: st.deletes,
    canCommit,
    commitHint,
    addRow: () => void addPendingRow(idx, r),
    removeSelected: (rows: number[]) => markRowsForDelete(idx, r, rows),
    commit: () => void commitPendingRows(idx, r),
    discard: () => discardPending(idx),
    applyPaste: (payload) => applyPendingPaste(idx, payload),
  }
})

// —— 防误丢:重新执行查询/翻页前,有未提交行编辑时先弹确认(确认 = 丢弃并
// 继续,取消 = 原地不动)。runSingle/executeScript 入口统一调用,覆盖 ⌘Enter、
// 运行全部、右键执行与翻页重放。
const pendingLossConfirmShow = ref(false)
let pendingLossResolve: ((ok: boolean) => void) | null = null

const pendingLossCount = computed(() => {
  let n = 0
  for (const st of pendingRowEdits.value.values()) n += st.newRows.length + st.deletes.length
  return n
})

async function guardPendingLoss(): Promise<boolean> {
  if (pendingRowEdits.value.size === 0) return true
  if (pendingLossResolve) return false // 已有确认在等待:后到者直接放弃
  pendingLossConfirmShow.value = true
  return new Promise<boolean>((resolve) => {
    pendingLossResolve = resolve
  })
}

function confirmPendingLoss(): void {
  pendingLossConfirmShow.value = false
  pendingRowEdits.value.clear()
  pendingLossResolve?.(true)
  pendingLossResolve = null
}

function cancelPendingLoss(): void {
  pendingLossConfirmShow.value = false
  pendingLossResolve?.(false)
  pendingLossResolve = null
}

// --- 查询文件:保存/载入/删除由共享 composable 驱动,文件列表展示在全局右栏
// (Layout 层);本组件只负责编辑器侧的对话框与脏检查。 ---
// 快照:最近一次「载入/保存」完成时的编辑器内容,用于载入前的脏检查。
const savedSnapshot = ref('')

const qf = useQueryFiles({
  connectionId: () => props.connectionId,
  getContent: () => sql.value,
  // 文件内容回填编辑器的时刻 = 已保存状态,同步刷新快照。
  setContent: (s: string) => {
    sql.value = s
    savedSnapshot.value = s
  },
  // 保存把当前库写入文件头;载入按文件头恢复库并刷新补全。
  // 空串 = 文件未关联库,保持当前库不动,不误切。
  getDatabase: () => activeDb.value,
  setDatabase: (db: string) => {
    if (db) void switchDb(db)
  },
  // 同名覆盖保存时 currentFile 不变、下方 watcher 不触发,靠 onSaved 对齐
  // 快照,避免刚保存的内容被下一次载入误判为「未保存」。
  onSaved: () => {
    savedSnapshot.value = sql.value
  },
})

// composable 把 ref 嵌在普通对象里返回,模板不自动解包,这里统一取值。
const currentFile = computed(() => unref(qf.currentFile))
const nameDialogShow = computed(() => unref(qf.nameDialog.open))
const nameDialogMode = computed(() => unref(qf.nameDialog.mode))
const nameDialogTitle = computed(() => (nameDialogMode.value === 'save-as' ? '另存查询' : '保存查询'))
const overwriteShow = computed(() => unref(qf.overwriteConfirm.open))
const deleteConfirmShow = computed(() => unref(qf.deleteConfirm.open))
const deleteConfirmMessage = computed(() => unref(qf.deleteConfirm.message))

// 挂载恢复:本组件随 Layout 的 :key="active.id" 在切 tab 时销毁重建,编辑器
// 内容与文件关联持久化在所属 tab 的 draft 上;有草稿则在首次渲染前同步恢复
// (sql + 脏检查快照 + 文件关联 + 库选择,不读盘),标题由下方 renameTab watch
// 校准;恢复的 activeDb 让挂载补全按该库加载,不再退回「连接默认数据库」。
const mountedDraft = useTabsStore().openTabs.find((t) => t.id === props.tabId)?.draft
if (mountedDraft) {
  sql.value = mountedDraft.sql
  savedSnapshot.value = mountedDraft.sql
  qf.restoreFile(mountedDraft.file)
  if (mountedDraft.database) activeDb.value = mountedDraft.database
}

// 保存成功(currentFile 变化)也刷新快照,避免刚保存的内容被误判为脏。
watch(currentFile, () => {
  savedSnapshot.value = sql.value
})

// --- tab 标题跟随当前打开的 SQL 文件 -----------------------------------------
// 载入文件、⌘S 保存为新文件(关联变化)、删除/取消关联(currentFile 归空回退
// 默认标题「SQL 控制台」)都经 currentFile 变化驱动;immediate 保证挂载时校准。
const tabs = useTabsStore()
watch(
  currentFile,
  (f) => {
    tabs.renameTab(props.tabId, f ?? 'SQL 控制台')
  },
  { immediate: true },
)

// 编辑器内容、文件关联与库选择变化时写回 tab draft,供切 tab 销毁重建后
// 恢复(见上方挂载恢复);draft 随 tab 对象存在,关闭 tab 自然丢弃。
watch([sql, currentFile, activeDb], ([v, f, db]) => {
  tabs.setTabDraft(props.tabId, { sql: v, file: f, database: db })
})

// ⌘S / Ctrl+S 保存;⌘Enter / Ctrl+Enter 执行当前语句;⌘Shift+Enter 运行全部
// (与 Kafka/CH SQL 控制台一致,忽略 IME 组合中的按键)。事件从 CodeMirror
// contentDOM 冒泡到外层容器在此接住;编辑器自带的 run-statement emit 也接入,
// 双入口由 running 守卫去重。
function onEditorKeydown(e: KeyboardEvent): void {
  if (e.isComposing || e.keyCode === 229) return
  if (running.value) return
  if ((e.metaKey || e.ctrlKey) && (e.key === 's' || e.key === 'S')) {
    e.preventDefault()
    qf.requestSave()
    return
  }
  if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key === 'Enter') {
    e.preventDefault()
    void runAll()
    return
  }
  if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
    e.preventDefault()
    void runCurrentStatement()
  }
}

// --- 载入前的未保存确认(组件本地状态):右栏载入文件时,若编辑器有
// 未保存改动,先弹确认,避免无声覆盖用户正在编辑的 SQL。 ---
const loadConfirmShow = ref(false)
let pendingLoadName: string | null = null

function isDirty(): boolean {
  // 已关联文件:内容与快照不一致即脏;未关联:只要输入过非空白内容即脏。
  return currentFile.value ? sql.value !== savedSnapshot.value : sql.value.trim() !== ''
}

function requestLoadQueryFile(name: string): void {
  if (isDirty()) {
    pendingLoadName = name
    loadConfirmShow.value = true
    return
  }
  void qf.loadQueryFile(name)
}

function confirmLoad(): void {
  loadConfirmShow.value = false
  const name = pendingLoadName
  pendingLoadName = null
  if (name) void qf.loadQueryFile(name)
}

function cancelLoad(): void {
  loadConfirmShow.value = false
  pendingLoadName = null
}

// 暴露给全局右栏(Layout 层)调用的查询文件能力。
defineExpose({
  requestSave: () => {
    qf.requestSave()
  },
  requestSaveAs: () => {
    qf.requestSaveAs()
  },
  loadQueryFile: requestLoadQueryFile,
  askRemoveCurrentFile: () => {
    qf.askRemoveCurrentFile()
  },
  currentFile: (): string | null => currentFile.value,
})

onMounted(() => {
  void loadDatabases()
  void loadTables()
  void loadReadonlyMode()
  // Ctrl+表名固定卡的全局关闭监听:仅 pinned 态生效,其余为廉价空操作。
  document.addEventListener('mousedown', onDocDdlPointerDown)
  document.addEventListener('keydown', onDocDdlKeydown)
})

onBeforeUnmount(() => {
  document.removeEventListener('mousedown', onDocDdlPointerDown)
  document.removeEventListener('keydown', onDocDdlKeydown)
  clearDdlTimers()
})

// database 变化(如表浏览器入口切库)→ 同步 activeDb 并重拉该库的补全。
watch(
  () => props.database,
  (db) => {
    activeDb.value = db ?? ''
    void loadTables()
  },
)
</script>

<template>
  <div ref="rootRef" class="flex h-full flex-col px-4 py-3.5 text-foreground" data-test="mysql-sql-console">
    <div class="flex min-h-0 flex-1 flex-col">
      <div class="command-bar flex flex-none items-center gap-2.5 pb-2">
        <Button size="sm" data-test="btn-mysql-run" :disabled="running || !sql.trim()" @click="runAll">
          <Loader2 v-if="running" class="animate-spin" />
          {{ running ? '运行中…' : '运行全部' }}
        </Button>
        <!-- 当前库选择器:执行与保存(文件头)统一使用该库;空值 = 连接默认库。
             原生 select(spec 以 setValue 驱动),仅按 ui Input 的 token 类对齐外观。 -->
        <label
          class="inline-flex items-center gap-1.5 text-xs text-muted-foreground"
          title="当前库:执行与保存的 SQL 都将使用该库"
        >
          <span>库</span>
          <select
            data-test="mysql-db-select"
            class="h-7 max-w-[180px] rounded-md border border-input bg-transparent px-2 text-xs shadow-xs outline-none transition-[color,box-shadow] focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
            :value="activeDb"
            @change="onDbChange"
          >
            <option value="">(连接默认库)</option>
            <option v-for="d in dbOptions" :key="d" :value="d">{{ d }}</option>
          </select>
        </label>
        <span class="text-xs text-muted-foreground">⌘Enter 执行当前语句 · ⌘Shift+Enter 运行全部 · ⌘S 保存</span>
      </div>
      <div class="flex min-h-0 flex-1" @keydown="onEditorKeydown">
        <SqlEditor
          ref="editor"
          v-model="sql"
          :tables="tables"
          height="100%"
          statement-gutter
          :statement-marks="statementMarks"
          highlight-cursor-statement
          enable-run-menu
          table-probe
          class="min-w-0 flex-1"
          data-test="mysql-sql-input"
          placeholder="SELECT * FROM users WHERE id = 1"
          @run-statement="onRunStatement"
          @run-selection="onRunSelection"
          @run-current="runCurrentStatement"
          @run-all="runAll"
          @cursor="onCursor"
          @table-hover="onTableHover"
          @table-leave="onTableLeave"
          @table-pin="onTablePin"
          @table-unpin="onTableUnpin"
        />
      </div>

      <!-- 运行错误、单元格更新失败(cuError)与删除失败(drError)共用错误展示区;
           语句级错误由 SqlResultCard 的错误卡渲染。 -->
      <div
        v-if="error || cuError || drError"
        class="mt-2.5 rounded-md bg-destructive/10 px-3 py-2 text-[13px] text-destructive"
        data-test="mysql-sql-error"
      >
        {{ error || cuError || drError }}
      </div>
    </div>

    <!-- 结果区:仅打开时渲染,高度可拖拽(160..窗口 80%),双击分隔条恢复 50/50。 -->
    <template v-if="resultsOpen">
      <div
        class="-mx-4 my-1 flex h-[7px] flex-none cursor-row-resize transition-colors"
        :class="resultsResizing ? 'bg-foreground/15' : 'hover:bg-foreground/10'"
        data-test="console-splitter"
        title="拖拽调整结果区高度,双击恢复 50/50"
        @mousedown.prevent="startResultsResize"
        @dblclick="resetResultsHeight"
      ></div>
      <!-- DataGrip/IDEA 输出区样式:与分隔条同款 -mx-4 通栏,去圆角横向贴边,
           顶部分隔线保留;内部结构(标题行/Tab 条/分页条/关闭按钮)不变。 -->
      <div
        class="-mx-4 flex flex-none flex-col overflow-hidden border border-border bg-background"
        data-test="results-pane"
        :style="{ height: `${resultsHeight}px` }"
      >
        <div class="flex items-center gap-2 border-b border-border px-2.5 py-1.5">
          <span class="text-xs font-semibold text-muted-foreground">结果</span>
          <Button
            variant="ghost"
            size="sm"
            class="ml-auto h-6 w-6 p-0"
            data-test="results-close"
            title="关闭结果区"
            @click="resultsOpen = false"
          >
            <X class="size-3.5" />
          </Button>
        </div>
        <div class="flex min-h-0 flex-1 flex-col gap-3 overflow-auto p-2.5" data-test="results-body">
          <!-- 结果 Tab 条:每条语句一个 tab,点击切换下方唯一的结果卡。 -->
          <SqlResultTabs :tabs="resultTabs" :active="activeResult" @select="activeResult = $event" />
          <!-- 分页条:服务端分页(500 条/页),翻页按上次成功请求重放;仅只读脚本可翻。 -->
          <div
            v-if="pagerVisible"
            class="flex flex-none items-center justify-center gap-3"
            data-test="result-pager"
            title="跨页分页由数据库 ORDER BY 保证顺序;无排序查询顺序以数据库返回为准"
          >
            <Button variant="ghost" size="sm" class="h-7 px-2.5 text-xs" data-test="pager-prev" :disabled="!canPrev" @click="prevPage">
              上一页
            </Button>
            <span class="font-mono text-xs tabular-nums text-muted-foreground" data-test="pager-info">{{ pagerInfo }}</span>
            <Button variant="ghost" size="sm" class="h-7 px-2.5 text-xs" data-test="pager-next" :disabled="!canNext" @click="nextPage">
              下一页
            </Button>
          </div>
          <div v-if="results.length === 0" class="py-6 text-center text-[13px] text-muted-foreground" data-test="results-empty">⌘Enter 执行当前语句 · ⌘Shift+Enter 运行全部</div>
          <!-- 仅渲染 active tab 对应的结果卡;MySQL 结果可勾选行复制 INSERT,
               可编辑结果另接 IDEA 风格行编辑(+ 新增/− 删除/✓ 确定/✕ 撤销)。 -->
          <SqlResultCard
            v-else-if="activeCard"
            :key="activeResult"
            :statement="activeCard.sql"
            :duration-ms="activeCard.duration_ms"
            :columns="activeCard.columns ?? []"
            :rows="activeCard.rows ?? []"
            :total-rows="activeCard.total_rows ?? null"
            :insert-target="parseCHSingleTableSelect(activeCard.sql)"
            :export-name="`mysql-result-${activeResult}`"
            :error="activeCard.error ?? null"
            :editing="editingFor(activeResult)"
            :row-delete="activeRowDelete"
            :row-edit="activeRowEdit"
            selectable
            :primary-key="activeCard.primary_key ?? []"
            @cell-dblclick="(row, col) => startCellEdit(activeResult, row, col)"
            @edit-commit="(value) => commitCellEdit(activeResult, value ?? '')"
            @edit-cancel="cancelCellEdit"
          />
        </div>
      </div>
    </template>

    <!-- 状态栏:光标行列 / 语句条数 / 最近耗时。 -->
    <div class="mt-2 flex flex-none gap-3.5 font-mono text-[11px] text-muted-foreground" data-test="console-statusbar">
      <span data-test="statusbar-cursor">行 {{ cursorPos.line }} : 列 {{ cursorPos.col }}</span>
      <span data-test="statusbar-statements">语句 {{ statementCount }} 条</span>
      <span data-test="statusbar-duration">最近耗时 {{ lastDurationMs }} ms</span>
    </div>

    <!-- 查询文件相关弹窗:名称输入(保存/另存为)、覆盖确认、删除确认由
         composable 的状态驱动;载入确认是本组件的本地状态。 -->
    <PromptDialog
      :show="nameDialogShow"
      :title="nameDialogTitle"
      label="文件名"
      confirm-text="保存"
      @confirm="qf.confirmName"
      @cancel="qf.nameDialog.cancel()"
    />
    <ConfirmDialog
      :show="overwriteShow"
      message="文件已存在,是否覆盖?"
      confirm-text="覆盖"
      :danger="false"
      @confirm="qf.overwriteConfirm.confirm()"
      @cancel="qf.overwriteConfirm.cancel()"
    />
    <ConfirmDialog
      :show="deleteConfirmShow"
      :message="deleteConfirmMessage"
      confirm-text="删除"
      danger
      @confirm="qf.deleteConfirm.confirm()"
      @cancel="qf.deleteConfirm.cancel()"
    />
    <ConfirmDialog
      :show="loadConfirmShow"
      message="当前 SQL 未保存,载入将替换?"
      confirm-text="载入"
      :danger="false"
      @confirm="confirmLoad"
      @cancel="cancelLoad"
    />
    <!-- 单元格更新确认:展示将执行的 UPDATE 语句全文与匹配行数;多行误伤、
         0 行未命中都置危险色并禁用执行(仅恰好命中 1 行可执行)。 -->
    <ConfirmDialog
      :show="cuConfirmOpen"
      :message="cellUpdateMessage"
      confirm-text="执行"
      :danger="cuMatchedRows !== 1"
      :confirm-disabled="cuMatchedRows !== 1"
      @confirm="confirmCellUpdate"
      @cancel="cancelCellUpdate"
    />
    <!-- 删除行确认:展示将执行的 DELETE 语句全文与命中行数;命中 >1 = 定位
         不唯一,禁用执行并警示。 -->
    <ConfirmDialog
      :show="drConfirmOpen"
      :message="deleteRowMessage"
      confirm-text="执行"
      :danger="drMatchedRows > 1"
      :confirm-disabled="drMatchedRows > 1"
      @confirm="confirmDeleteRow"
      @cancel="cancelDeleteRow"
    />
    <!-- 批量删除行确认(✓ 确定的删除批次):文案含行数与主键定位值(前 5 行,
         超出注明等共 N 行);取消保留删除标记可重试。 -->
    <ConfirmDialog
      :show="deleteRowsConfirm !== null"
      :message="deleteRowsConfirm?.message ?? ''"
      confirm-text="删除"
      danger
      @confirm="confirmDeleteRowsCommit"
      @cancel="cancelDeleteRowsCommit"
    />
    <!-- 防误丢确认:有未提交行编辑时重新执行/翻页先提示丢弃。 -->
    <ConfirmDialog
      :show="pendingLossConfirmShow"
      :message="`有 ${pendingLossCount} 处未提交更改,继续将丢弃`"
      confirm-text="继续"
      danger
      @confirm="confirmPendingLoss"
      @cancel="cancelPendingLoss"
    />

    <!-- Ctrl+表名建表语句浮层:hover 预览(无按钮)与 pinned 固定(复制/关闭)。 -->
    <TableDdlCard
      v-if="ddlCard.mode !== 'none'"
      ref="ddlCardEl"
      :pinned="ddlCard.mode === 'pinned'"
      :loading="ddlLoading"
      :error="ddlError"
      :ddl="ddlText"
      :table-name="ddlCard.tableName"
      :x="ddlCard.x"
      :y="ddlCard.y"
      @close="closeDdlCard"
      @copy="copyDdl"
    />
  </div>
</template>

