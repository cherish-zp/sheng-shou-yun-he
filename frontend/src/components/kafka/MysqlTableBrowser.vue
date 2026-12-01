<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { Check, Minus, Plus, X } from 'lucide-vue-next'
import ConfirmDialog from '@/components/common/ConfirmDialog.vue'
import TableDataGrid from '@/components/common/TableDataGrid.vue'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { usePagedTable } from '@/composables/usePagedTable'
import { useCellEdit } from '@/composables/useCellEdit'
import { useRowDelete } from '@/composables/useRowDelete'
import { useToastStore } from '@/store/toast'
import { applyPaste, emptyRow, missingRequiredColumns, primaryKeyValueText, type RowEditColumn } from '@/utils/rowEdit'
import { getApi } from '@/api/client'

const props = defineProps<{ connectionId: string; database: string; table: string }>()

const toast = useToastStore()

// 每页行数与后端 MysqlPageRows 的 limit 对齐。
const PAGE_SIZE = 200
// 超长单元格客户端截断展示(完整值保留在 title 提示中)。
const CELL_TRUNCATE = 200

interface MysqlColumn {
  name: string
  type: string
  comment?: string
  is_in_primary_key?: boolean
}

interface MysqlPageRowsResult {
  columns: MysqlColumn[]
  rows: (string | null)[][]
  total_rows: number
  primary_key: string[]
  engine: string
}

// 单元格更新的定位/写入描述;set 为新值(null = 写 NULL),where 为行定位
// 条件(MySQL 语义下后端契约:仅主键列,前端禁止拼 SQL 文本)。
interface MysqlCellRef {
  column: string
  value: string | null
}

interface MysqlCellUpdateTarget {
  connection_id: string
  database: string
  table: string
  set: MysqlCellRef
  where: MysqlCellRef[]
}

// 按行删除请求:where 只允许主键列(后端契约,前端禁止拼 SQL 文本)。
interface MysqlDeleteRowTarget {
  connection_id: string
  database: string
  table: string
  where: MysqlCellRef[]
}

// Mysql* 系列绑定调用统一收口到 api/client.ts 适配层(WailsApi 按 wailsjs
// 绑定名转发,req 为契约形状原样;测试在 wailsjs 模块层 mock,命中同一转发)。
// 绑定在 Api 接口上为可选成员,调用方用可选链访问;缺绑定按请求失败处理。

const columns = ref<MysqlColumn[]>([])
const rows = ref<(string | null)[][]>([])
const engine = ref('')
const totalRows = ref(0)
// 后端返回的主键列名列表(空数组=无主键,整表只读)。
const primaryKey = ref<string[]>([])
const loading = ref(false)
const error = ref<string | null>(null)

// 仅当表有主键时开放行内编辑;无主键表所有数据单元格只读。
const canEdit = computed(() => primaryKey.value.length > 0)
const confirmTruncate = ref(false)

// --- 生产安全模式(只读):与 Layout 同源读取 App 设置,读取失败按未开启。 ---
const readonlyMode = ref(false)

async function loadReadonlyMode(): Promise<void> {
  try {
    readonlyMode.value = (await getApi().getAppSettings?.())?.readonly_mode === true
  } catch {
    readonlyMode.value = false
  }
}

// --- 分页/过滤/排序:共用组合式承担状态与翻页动作,取数回调整体注入。 ---
const {
  where,
  appliedWhere,
  orderBy,
  asc,
  offset,
  page,
  applyWhere,
  refresh,
  sortBy,
  nextPage,
  prevPage,
  resetFilters,
} = usePagedTable({ pageSize: PAGE_SIZE, refetch: fetchPage })

// --- 行内编辑态:共用组合式(无主键表通过 canStart 全表只读)。 ---
const {
  editing,
  editValue,
  isEditing,
  startEdit,
  cancelEdit,
  focusEditor,
  discard: discardEdit,
} = useCellEdit({ loading, rows, columns, canStart: () => canEdit.value })

async function fetchPage(): Promise<void> {
  loading.value = true
  error.value = null
  // 换页/刷新后行集合将重建,未完成的行内编辑一并丢弃。
  discardEdit()
  // 行集合重建后旧勾选失效,同步清空(未提交的新行/待删标记由防误丢守卫保全)。
  selectedRows.value = new Set()
  try {
    const res = await getApi().mysqlPageRows?.({
      connection_id: props.connectionId,
      database: props.database,
      table: props.table,
      where: appliedWhere.value || undefined,
      order_by: orderBy.value || undefined,
      asc: asc.value,
      limit: PAGE_SIZE,
      offset: offset.value,
    })
    if (!res) throw new Error('当前环境不支持 MySQL 表浏览')
    // wire 形状防御:后端异常/老版本可能给出 null 或缺字段;模板对
    // columns/rows 按数组、totalRows 按数字直接使用,任何 null/undefined
    // 都会在渲染期抛 TypeError 并中断整个调度队列(WKWebView 表现为白屏)。
    columns.value = res.columns ?? []
    rows.value = res.rows ?? []
    engine.value = res.engine ?? ''
    primaryKey.value = res.primary_key ?? []
    const total = Number(res.total_rows)
    totalRows.value = Number.isFinite(total) ? total : 0
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
  } finally {
    loading.value = false
  }
}

onMounted(() => {
  void loadReadonlyMode()
  void fetchPage()
})

// 外部(树/Layout)切换表时:存在未提交更改先确认,否则重置过滤/排序/分页与
// 批量增删行状态并重拉第一页。
watch(
  () => props.table,
  () => {
    guardNav(() => {
      resetFilters()
      rowEditCols.value = []
      rowEditColsLoaded = false
      void fetchPage()
    })
  },
)

// 清空数据:文案包含表名与引擎,确认弹窗走危险色。
const truncateMessage = computed(
  () => `确认清空表「${props.table}」(引擎 ${engine.value || '未知'})的全部数据？此操作不可恢复。`,
)

async function doTruncate(): Promise<void> {
  confirmTruncate.value = false
  try {
    await getApi().mysqlTruncateTable?.({
      connection_id: props.connectionId,
      database: props.database,
      table: props.table,
    })
    offset.value = 0
    await fetchPage()
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
  }
}

// --- 单元格渲染:nil → NULL(浅色);超长值截断(浅色标注 + title 全文)。 ---

function isTruncated(v: string | null): boolean {
  return v !== null && v.length > CELL_TRUNCATE
}

function cellDisplay(v: string | null): string {
  if (v === null) return 'NULL'
  return isTruncated(v) ? `${v.slice(0, CELL_TRUNCATE)}…` : v
}

// cellTitle 数据单元格悬停提示:无主键表为只读原因;有主键时展示完整原值。
function cellTitle(v: string | null): string {
  if (!canEdit.value) return '表无主键,不支持编辑'
  return v ?? ''
}

// colTitle 列头悬停提示:排序说明 + 类型;comment 非空时追加描述。
function colTitle(c: MysqlColumn): string {
  const base = `按 ${c.name} 排序 · ${c.type}`
  return c.comment ? `${base}\n${c.comment}` : base
}

// --- 单元格行内编辑:双击 → 输入 → 回车 → 预览确认 → 执行并刷新。 ---
// (isEditing/startEdit/cancelEdit 来自 useCellEdit 组合式,见上方解构。)

// buildTarget 组装更新请求:set 为编辑后的值(空串=写 NULL);where 一律
// 只用主键列的编辑前原值快照(后端契约,前端不拼 SQL 文本)。
function buildTarget(ed: { row: number; col: number }): MysqlCellUpdateTarget {
  const cols = columns.value
  const originalRow = rows.value[ed.row] ?? []
  const edited = cols[ed.col]
  return {
    connection_id: props.connectionId,
    database: props.database,
    table: props.table,
    set: {
      column: edited.name,
      value: editValue.value === '' ? null : editValue.value,
    },
    where: primaryKey.value.map((name) => {
      const i = cols.findIndex((c) => c.name === name)
      return { column: name, value: originalRow[i] ?? null }
    }),
  }
}

// --- 单元格更新预览/确认/执行状态机(与 useCHCellUpdate 契约一致;因本次
// 只允许新建组件与测试两个文件,状态机内联于此组件)。 ---
const cuError = ref<string | null>(null)
const confirmOpen = ref(false)
const statement = ref('')
const matchedRows = ref(0)
// 预览通过后暂存的待执行目标,确认时原样发给执行。
let pending: MysqlCellUpdateTarget | null = null

// submitEdit 回车提交:先固化 target 快照再退出编辑态,随后预览并打开
// 确认弹窗;失败时 cuError 已记录并显示进现有错误区。
async function submitEdit(): Promise<void> {
  const ed = editing.value
  if (!ed) return
  const target = buildTarget(ed)
  cancelEdit()
  cuError.value = null
  pending = target
  try {
    const res = await getApi().mysqlPreviewCellUpdate?.(target)
    if (!res) throw new Error('当前环境不支持单元格更新')
    statement.value = res.statement
    matchedRows.value = res.matched_rows
    confirmOpen.value = true
  } catch (e) {
    cuError.value = e instanceof Error ? e.message : String(e)
    pending = null
  }
}

// 弹窗文案:UPDATE 语句全文 + 匹配行数;将波及多行时追加警示。
const cellUpdateMessage = computed(() => {
  const n = Number(matchedRows.value ?? 0)
  const lines = [`将执行以下语句:\n${statement.value}`, `匹配 ${n} 行`]
  if (n > 1) lines.push(`将同时更新 ${n} 行,请确认`)
  return lines.join('\n')
})

// onCellUpdateConfirm 确认执行:成功后关闭弹窗并刷新当前页;失败弹窗保持
// 打开(CH 行为一致),错误同时进错误区。
async function onCellUpdateConfirm(): Promise<void> {
  const target = pending
  if (!target) {
    confirmOpen.value = false
    return
  }
  try {
    await getApi().mysqlUpdateCell?.(target)
    pending = null
    confirmOpen.value = false
    statement.value = ''
    matchedRows.value = 0
    void fetchPage()
  } catch (e) {
    cuError.value = e instanceof Error ? e.message : String(e)
  }
}

// onCellUpdateCancel 取消:关闭弹窗并清空全部状态(含待执行目标)。
function onCellUpdateCancel(): void {
  pending = null
  confirmOpen.value = false
  statement.value = ''
  matchedRows.value = 0
  cuError.value = null
}

// --- 按行删除:行首危险按钮 → 按主键原值预览 DELETE → 确认执行并刷新。 ---
// (三段式预览/确认/执行状态机由 useRowDelete 组合式承担,文案与守卫
// 与既有实现逐字一致。)
const {
  error: delError,
  confirmOpen: confirmDeleteOpen,
  message: deleteMessage,
  request: requestDeleteRow,
  confirm: onDeleteRowConfirm,
  cancel: onDeleteRowCancel,
} = useRowDelete<MysqlDeleteRowTarget>({
  preview: async (target) => {
    const res = await getApi().mysqlPreviewDeleteRow?.(target)
    if (!res) throw new Error('当前环境不支持按行删除')
    return res
  },
  execute: async (target) => {
    await getApi().mysqlDeleteRow?.(target)
  },
  refetch: fetchPage,
})

// buildDeleteTarget 组装删除请求:where 只用主键列的当前行原值快照
// (NULL 原值保持 null,由后端拼 IS NULL;前端不拼 SQL 文本)。
function buildDeleteTarget(ri: number): MysqlDeleteRowTarget {
  const cols = columns.value
  const row = rows.value[ri] ?? []
  return {
    connection_id: props.connectionId,
    database: props.database,
    table: props.table,
    where: primaryKey.value.map((name) => {
      const i = cols.findIndex((c) => c.name === name)
      return { column: name, value: row[i] ?? null }
    }),
  }
}

// askDeleteRow 点击行首删除:无主键直接忽略;预览/确认/执行交给组合式。
async function askDeleteRow(ri: number): Promise<void> {
  if (!canEdit.value) return
  await requestDeleteRow(buildDeleteTarget(ri))
}

// --- 批量增删行(IDEA 风格 +/−/✓/✕):新行以 pendingRows 暂存、待删行以行下标
// 标记,✓ 时先插后删(各自单事务、全有或全无),✕ 直接丢弃;任何重载动作
// (刷新/过滤/翻页/排序/清空数据/切表)前经 guardNav 防误丢。 ---

// 生产安全模式禁用提示(四个按钮共用)。
const READONLY_TITLE = '生产安全模式下禁止修改数据'

// 待插入的新行(每项与当前网格列按位置对齐)。
const pendingRows = ref<(string | null)[][]>([])
// 主体行中被标记待删的行下标(当前页内定位)。
const pendingDeletes = ref<number[]>([])
// 勾选的主体行下标(翻页/刷新/过滤后由 fetchPage 清空)。
const selectedRows = ref<Set<number>>(new Set())
// 新行列元数据(首次点 + 经 mysqlTableColumns 拉取并映射)。
const rowEditCols = ref<RowEditColumn[]>([])
let rowEditColsLoaded = false

const selectedRowsList = computed(() => [...selectedRows.value])
const pendingCount = computed(() => pendingRows.value.length + pendingDeletes.value.length)
const hasPending = computed(() => pendingCount.value > 0)

// 提交前置:任一新行存在「NOT NULL 且无默认且值为 null」的列则禁用,title 列缺哪几列。
const missingCols = computed(() => {
  const names = new Set<string>()
  for (const row of pendingRows.value) {
    for (const name of missingRequiredColumns(row, rowEditCols.value)) names.add(name)
  }
  return [...names]
})
const canCommit = computed(() => missingCols.value.length === 0)

// --- 四个工具栏按钮的可用态与 title ---

const addTitle = computed(() => (readonlyMode.value ? READONLY_TITLE : '新增一行(在首格粘贴可批量填充)'))

const deleteSelectedDisabled = computed(
  () => readonlyMode.value || selectedRows.value.size === 0 || primaryKey.value.length === 0,
)
const deleteSelectedTitle = computed(() => {
  if (readonlyMode.value) return READONLY_TITLE
  if (primaryKey.value.length === 0) return '表无主键,无法定位行'
  if (selectedRows.value.size === 0) return '先勾选要删除的行'
  return '将勾选行标记为待删除'
})

const commitDisabled = computed(() => readonlyMode.value || !hasPending.value || !canCommit.value)
const commitTitle = computed(() => {
  if (readonlyMode.value) return READONLY_TITLE
  if (!hasPending.value) return '没有待提交的更改'
  if (!canCommit.value) return `缺少必填列: ${missingCols.value.join(', ')}`
  return '插入新行并删除标记行(先插后删)'
})

const discardDisabled = computed(() => readonlyMode.value || !hasPending.value)
const discardTitle = computed(() =>
  readonlyMode.value ? READONLY_TITLE : hasPending.value ? '撤销全部未提交更改' : '没有待提交的更改',
)

// ensureRowEditCols 首次 + 时拉取表结构并映射 RowEditColumn;失败写错误区。
async function ensureRowEditCols(): Promise<boolean> {
  if (rowEditColsLoaded) return true
  try {
    const res = await getApi().mysqlTableColumns?.({
      connection_id: props.connectionId,
      database: props.database,
      table: props.table,
    })
    if (!res) throw new Error('当前环境不支持新增行')
    rowEditCols.value = res.columns.map((c) => ({
      name: c.name,
      nullable: c.nullable,
      hasDefault: c.default_value !== null,
      autoIncrement: c.extra.toLowerCase().includes('auto_increment'),
      defaultValue: c.default_value,
    }))
    rowEditColsLoaded = true
    return true
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
    return false
  }
}

// + 新增行:自增列 null、有默认值列预填;无主键表同样允许(插入不需要主键)。
async function addRow(): Promise<void> {
  if (readonlyMode.value) return
  if (!(await ensureRowEditCols())) return
  pendingRows.value = [...pendingRows.value, emptyRow(rowEditCols.value)]
}

// − 标记删除:勾选行按主键定位;主键值含 NULL 的行无法安全定位,跳过并提示条数。
function markDeleteSelected(): void {
  if (deleteSelectedDisabled.value) return
  const cols = columns.value
  const next = [...pendingDeletes.value]
  let skipped = 0
  for (const ri of selectedRows.value) {
    const row = rows.value[ri] ?? []
    const unlocatable = primaryKey.value.some((name) => {
      const i = cols.findIndex((c) => c.name === name)
      return i < 0 || (row[i] ?? null) === null
    })
    if (unlocatable) {
      skipped++
      continue
    }
    if (!next.includes(ri)) next.push(ri)
  }
  if (skipped > 0) toast.show(`已跳过 ${skipped} 行(主键含 NULL)`)
  pendingDeletes.value = next
}

// ✓ 确认:先插后删。插入成功 → 提示/清空/刷新;失败 → 提示错误原文,新行原样
// 保留(事务已回滚)并中止。删除段经确认弹窗二次确认。
async function commitRows(): Promise<void> {
  if (commitDisabled.value) return
  if (pendingRows.value.length > 0) {
    try {
      const res = await getApi().mysqlInsertRows?.({
        connection_id: props.connectionId,
        database: props.database,
        table: props.table,
        columns: columns.value.map((c) => c.name),
        rows: pendingRows.value,
      })
      if (!res) throw new Error('当前环境不支持批量插入')
      toast.show(`已插入 ${res.inserted_rows} 行`)
      pendingRows.value = []
      void fetchPage()
    } catch (e) {
      toast.show(e instanceof Error ? e.message : String(e))
      return
    }
  }
  if (pendingDeletes.value.length > 0) confirmDeleteRowsOpen.value = true
}

// 批量删除确认弹窗:列待删行数与前 5 行主键值(超过 5 行注明等 N 行)。
const confirmDeleteRowsOpen = ref(false)

const deleteRowsMessage = computed(() => {
  const n = pendingDeletes.value.length
  const lines = [`将删除 ${n} 行`]
  for (const ri of pendingDeletes.value.slice(0, 5)) {
    lines.push(primaryKeyValueText(primaryKey.value, columns.value, rows.value[ri] ?? []))
  }
  if (n > 5) lines.push(`……等 ${n} 行`)
  lines.push('此操作不可恢复。')
  return lines.join('\n')
})

async function onDeleteRowsConfirm(): Promise<void> {
  confirmDeleteRowsOpen.value = false
  // wheres 按主键列取当前行原值(只许主键列且值非 NULL;标记时已过滤 NULL 行)。
  const wheres = pendingDeletes.value.map((ri) =>
    primaryKey.value.map((name) => {
      const i = columns.value.findIndex((c) => c.name === name)
      return { column: name, value: rows.value[ri]?.[i] ?? null }
    }),
  )
  try {
    const res = await getApi().mysqlDeleteRows?.({
      connection_id: props.connectionId,
      database: props.database,
      table: props.table,
      wheres,
    })
    if (!res) throw new Error('当前环境不支持批量删除')
    toast.show(`已删除 ${res.deleted_rows} 行`)
    pendingDeletes.value = []
    void fetchPage()
  } catch (e) {
    // 失败保留待删标记,便于修正后重试。
    toast.show(e instanceof Error ? e.message : String(e))
  }
}

// ✕ 撤销:用户显式点击,直接丢弃全部未提交更改(不弹窗)。
function discardPending(): void {
  if (discardDisabled.value) return
  const n = pendingCount.value
  pendingRows.value = []
  pendingDeletes.value = []
  selectedRows.value = new Set()
  toast.show(`已丢弃 ${n} 处未提交更改`)
}

// --- 网格回调:新行单元格输入/粘贴落到 pendingRows ---

function onPendingCellEdit(p: { row: number; col: number; value: string }): void {
  // 空输入按既有约定视为 NULL(与单元格行内编辑一致)。
  const row = [...(pendingRows.value[p.row] ?? [])]
  row[p.col] = p.value === '' ? null : p.value
  const next = [...pendingRows.value]
  next[p.row] = row
  pendingRows.value = next
}

function onPendingPaste(p: { row: number; col: number; block: (string | null)[][] }): void {
  pendingRows.value = applyPaste(pendingRows.value, p.row, p.col, p.block)
}

function onSelectionChange(sel: number[]): void {
  selectedRows.value = new Set(sel)
}

// --- 防误丢:刷新/过滤/翻页/排序/清空数据/切表前,存在未提交更改先确认。 ---
const confirmNavOpen = ref(false)
let navAction: (() => void) | null = null

const navMessage = computed(() => `有 ${pendingCount.value} 处未提交更改,继续将丢弃。`)

function guardNav(action: () => void): void {
  if (!hasPending.value) {
    action()
    return
  }
  navAction = action
  confirmNavOpen.value = true
}

function onNavConfirm(): void {
  confirmNavOpen.value = false
  pendingRows.value = []
  pendingDeletes.value = []
  selectedRows.value = new Set()
  const action = navAction
  navAction = null
  action?.()
}

function onNavCancel(): void {
  confirmNavOpen.value = false
  navAction = null
}

// 用户触发的重载动作统一经守卫(组件内部刷新如提交后的 fetchPage 不弹窗)。
function askRefresh(): void {
  guardNav(() => refresh())
}
function askApplyWhere(): void {
  guardNav(() => applyWhere())
}
function askSort(col: string): void {
  guardNav(() => sortBy(col))
}
function askNextPage(): void {
  guardNav(() => nextPage())
}
function askPrevPage(): void {
  guardNav(() => prevPage())
}
function askTruncate(): void {
  guardNav(() => {
    confirmTruncate.value = true
  })
}
</script>

<template>
  <div class="p-4" data-test="mysql-table-browser">
    <div class="flex flex-wrap items-center gap-2 rounded-md border border-border bg-muted/50 px-3 py-2 text-xs text-muted-foreground" data-test="mysql-summary">
      <span class="font-mono font-semibold text-foreground" data-test="mysql-summary-table">{{ props.database }}.{{ props.table }}</span>
      <span class="text-muted-foreground/60">·</span>
      <span data-test="mysql-summary-engine">{{ engine || '—' }}</span>
      <span class="text-muted-foreground/60">·</span>
      <span class="tabular-nums" data-test="mysql-summary-rows">≈ {{ totalRows.toLocaleString() }} 行</span>
    </div>

    <div class="mt-2.5 flex flex-wrap items-center gap-2">
      <Input
        :value="where"
        class="h-8 min-w-[220px] max-w-[420px] flex-1 bg-background text-[13px]"
        type="search"
        data-test="mysql-where"
        placeholder="WHERE 条件,如 age > 18"
        autocapitalize="off"
        autocorrect="off"
        autocomplete="off"
        spellcheck="false"
        @input="where = ($event.target as HTMLInputElement).value"
        @keydown.enter="applyWhere"
      />
      <Button variant="ghost" size="sm" class="text-xs" data-test="btn-mysql-apply" :disabled="loading" @click="askApplyWhere">过滤</Button>
      <Button variant="ghost" size="sm" class="text-xs" data-test="btn-mysql-refresh" :disabled="loading" @click="askRefresh">
        {{ loading ? '加载中…' : '刷新' }}
      </Button>
      <Button variant="ghost" size="sm" class="text-xs text-destructive hover:text-destructive" data-test="btn-mysql-truncate" @click="askTruncate">清空数据</Button>
      <!-- 批量增删行(IDEA 风格):新增/标记删除/提交/撤销;生产安全模式全禁用。 -->
      <Button
        variant="ghost"
        size="icon"
        type="button"
        class="size-7 cursor-pointer text-muted-foreground hover:text-foreground"
        data-test="btn-row-add"
        :title="addTitle"
        :disabled="readonlyMode"
        @click="addRow"
      >
        <Plus class="size-4" />
      </Button>
      <Button
        variant="ghost"
        size="icon"
        type="button"
        class="size-7 cursor-pointer text-muted-foreground hover:text-foreground"
        data-test="btn-row-delete-selected"
        :title="deleteSelectedTitle"
        :disabled="deleteSelectedDisabled"
        @click="markDeleteSelected"
      >
        <Minus class="size-4" />
      </Button>
      <Button
        variant="ghost"
        size="icon"
        type="button"
        class="size-7 cursor-pointer text-success hover:text-success"
        data-test="btn-rows-commit"
        :title="commitTitle"
        :disabled="commitDisabled"
        @click="commitRows"
      >
        <Check class="size-4" />
      </Button>
      <Button
        variant="ghost"
        size="icon"
        type="button"
        class="size-7 cursor-pointer text-muted-foreground hover:text-destructive"
        data-test="btn-rows-discard"
        :title="discardTitle"
        :disabled="discardDisabled"
        @click="discardPending"
      >
        <X class="size-4" />
      </Button>
    </div>

    <div v-if="error || cuError || delError" class="mt-2 rounded-md bg-destructive/10 px-2.5 py-1.5 text-[13px] text-destructive" data-test="mysql-error">{{ error || cuError || delError }}</div>

    <!-- 空表字段面板:存在待插入新行时切换到网格(pending 行即数据)。 -->
    <div v-if="columns.length > 0 && rows.length === 0 && !loading && pendingRows.length === 0" class="mt-2.5 max-h-[calc(100vh-320px)] overflow-auto rounded-lg border border-border bg-card">
      <div class="px-0 pb-1" data-test="mysql-fields-panel">
        <div class="flex items-center justify-between border-b border-border px-3 py-2.5 text-xs font-semibold text-muted-foreground" data-test="mysql-fields-title">
          <span>表结构(共 {{ columns.length }} 字段)</span>
          <Button v-if="!readonlyMode" variant="ghost" size="sm" class="text-xs" data-test="btn-row-add-empty" @click="addRow">
            <Plus class="size-3.5" />
            新增行
          </Button>
        </div>
        <div v-for="c in columns" :key="c.name" class="flex items-baseline gap-2.5 border-b border-border px-3 py-2 last:border-b-0" data-test="mysql-field-row">
          <span class="font-mono text-[13px] font-semibold text-foreground" data-test="mysql-field-name">{{ c.name }}</span>
          <span class="shrink-0 rounded-[4px] bg-muted px-1.5 py-px font-mono text-[10px] text-muted-foreground" data-test="mysql-field-type">{{ c.type }}</span>
          <span v-if="c.comment" class="min-w-0 flex-1 truncate text-xs text-muted-foreground/80" data-test="mysql-field-comment">{{ c.comment }}</span>
        </div>
      </div>
      <div class="p-7 text-center text-muted-foreground" data-test="mysql-grid-empty">
        <div class="mb-1.5 text-[26px] leading-none">◌</div>
        <div>该表暂无数据</div>
        <div class="mt-1 text-[11px] text-muted-foreground/80">数据写入后点击「刷新」查看</div>
      </div>
    </div>

    <div v-else class="mt-2.5 max-h-[calc(100vh-320px)] overflow-auto rounded-lg border border-border bg-card">
      <!-- 共享表格网格:列头/主键角标/行删除/行内编辑/空态由 TableDataGrid 承担;
           批量增删行的 pending 行/待删标记/行勾选/选区复制经以下 props 接线。 -->
      <TableDataGrid
        v-model:edit-value="editValue"
        test-prefix="mysql"
        :columns="columns"
        :rows="rows"
        :loading="loading"
        :order-by="orderBy"
        :asc="asc"
        show-pk-badge
        row-actions
        :row-action-enabled="canEdit"
        :editing="editing"
        :cell-readonly="() => !canEdit"
        :col-title="colTitle"
        :cell-title="cellTitle"
        cell-selection
        :pending-rows="pendingRows"
        :pending-delete-rows="pendingDeletes"
        selectable
        :selected-rows="selectedRowsList"
        @sort="askSort"
        @start-edit="startEdit"
        @submit-edit="submitEdit"
        @cancel-edit="cancelEdit"
        @row-delete="askDeleteRow"
        @selection-change="onSelectionChange"
        @pending-cell-edit="onPendingCellEdit"
        @pending-paste="onPendingPaste"
      />
    </div>

    <div class="mt-2.5 flex items-center gap-2.5" data-test="mysql-pager">
      <Button variant="ghost" size="sm" class="text-xs" data-test="btn-mysql-prev" :disabled="offset === 0 || loading" @click="askPrevPage">上一页</Button>
      <span class="text-xs tabular-nums text-muted-foreground" data-test="mysql-page-label">第 {{ page }} 页</span>
      <Button variant="ghost" size="sm" class="text-xs" data-test="btn-mysql-next" :disabled="rows.length < PAGE_SIZE || loading" @click="askNextPage">下一页</Button>
    </div>

    <!-- 清空数据:危险操作,文案含表名与引擎。 -->
    <ConfirmDialog
      :show="confirmTruncate"
      :message="truncateMessage"
      confirm-text="清空"
      danger
      @confirm="doTruncate"
      @cancel="confirmTruncate = false"
    />

    <!-- 单元格更新确认:展示将执行的 UPDATE 语句全文与匹配行数。 -->
    <ConfirmDialog
      :show="confirmOpen"
      :message="cellUpdateMessage"
      confirm-text="执行"
      @confirm="onCellUpdateConfirm"
      @cancel="onCellUpdateCancel"
    />

    <!-- 按行删除确认:展示将执行的 DELETE 语句全文、命中行数与不可恢复警示。 -->
    <ConfirmDialog
      :show="confirmDeleteOpen"
      :message="deleteMessage"
      confirm-text="删除"
      danger
      @confirm="onDeleteRowConfirm"
      @cancel="onDeleteRowCancel"
    />

    <!-- 批量删除确认:列待删行数与前 5 行主键值。 -->
    <ConfirmDialog
      :show="confirmDeleteRowsOpen"
      :message="deleteRowsMessage"
      confirm-text="删除"
      danger
      @confirm="onDeleteRowsConfirm"
      @cancel="confirmDeleteRowsOpen = false"
    />

    <!-- 防误丢确认:存在未提交更改时,刷新/过滤/翻页/清空数据/切表先确认丢弃。 -->
    <ConfirmDialog
      :show="confirmNavOpen"
      :message="navMessage"
      confirm-text="继续"
      @confirm="onNavConfirm"
      @cancel="onNavCancel"
    />
  </div>
</template>

