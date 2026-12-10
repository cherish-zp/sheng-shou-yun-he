<script setup lang="ts">
import { computed, ref, watch, onBeforeUnmount, onMounted, type ComponentPublicInstance } from 'vue'
import { ChevronDown, Check, Minus, Plus, X } from 'lucide-vue-next'
import { Button } from '@/components/ui/button'
import { useToastStore } from '@/store/toast'
import { buildInsertStatement, type InsertTarget } from '@/utils/insertSql'
import { buildTsv, parseTsv } from '@/utils/tsv'
import { CSV_MIME, JSONL_MIME, exportCsv, exportJsonl, exportResultXlsx, saveFile } from '@/utils/export'

export interface ResultColumn {
  name: string
  type?: string
}

// IDEA 风格行编辑能力(全部为可选 prop,缺省 = 行为与不传时完全一致,其他
// 控制台零改动)。pending 状态由调用方(控制台)持有,卡片只做渲染与转发:
// pendingNewRows 附加渲染在主体行后(绿色,单元格点击进入行内输入,paste
// TSV 矩形/键入都经 applyPaste 回写);pendingDeleteRows 为主体行待删下标
// (红色删除线,复选框强制勾选并禁用);canCommit=false 时 ✓ 禁用,title 用
// commitHint 说明原因;enabled=false(如生产安全模式)时整组按钮渲染禁用态。
export interface ResultRowEdit {
  /** false = 当前不可修改(生产安全模式等):按钮组渲染禁用态。 */
  enabled: boolean
  /** enabled=false 时按钮的禁用原因(title)。 */
  disabledHint?: string
  pendingNewRows: (string | null)[][]
  pendingDeleteRows: number[]
  canCommit: boolean
  /** canCommit=false 的原因(✓ 按钮 title)。 */
  commitHint: string
  addRow: () => void
  /** 把卡片当前勾选的主体行下标交给调用方标记待删。 */
  removeSelected: (rows: number[]) => void
  commit: () => void
  discard: () => void
  /** 把解析出的 TSV 矩形块从 (pendingRow, col) 锚点铺进待插入行。 */
  applyPaste: (payload: { pendingRow: number; col: number; block: (string | null)[][] }) => void
}

// 单元格编辑态由父组件持有:draft 为进入编辑时的初值,输入框不受控,
// 回车时把 input.value 原样通过 edit-commit 交回父组件。
export interface EditingCell {
  row: number
  col: number
  draft: string
}

const props = withDefaults(
  defineProps<{
    statement: string
    durationMs?: number | null
    columns: ResultColumn[]
    rows: (string | null)[][]
    /** 单表查询结果才可生成 INSERT;null 时按钮禁用。 */
    insertTarget?: InsertTarget | null
    exportName: string
    error?: string | null
    editing?: EditingCell | null
    /** true → 行首渲染复选框列 + 表头全选(仅当调用方有 insertTarget 时传 true)。 */
    selectable?: boolean
    /** 表的主键列名列表(空/缺省 = 未识别)。 */
    primaryKey?: string[]
    /** 服务端分页的精确总行数(≥0 时头部展示「共 N 条」;null/-1/缺省不展示)。 */
    totalRows?: number | null
    /** 行首「删除该行」能力:hint 返回 null = 可删(title「删除该行」),非空 =
     *  禁用且 title 展示原因;delete 在点击时回调(确认弹窗等逻辑在调用方)。
     *  缺省不渲染删除按钮。 */
    rowDelete?: { hint: (rowIndex: number) => string | null; delete: (rowIndex: number) => void }
    /** IDEA 风格行编辑能力(+/−/✓/✕ 与 pending 行渲染);缺省不渲染按钮组,
     *  其余行为不变。 */
    rowEdit?: ResultRowEdit | null
  }>(),
  { durationMs: null, insertTarget: null, error: null, editing: null, selectable: false, primaryKey: () => [], totalRows: null, rowDelete: undefined, rowEdit: null },
)

const emit = defineEmits<{
  (e: 'cell-dblclick', row: number, col: number): void
  (e: 'edit-commit', value: string | null): void
  (e: 'edit-cancel'): void
}>()

const toast = useToastStore()

// —— 头部状态 ——

// 状态点:ok/fail/none 保留为测试锚定类名,配色走语义 token
// (成功 bg-success / 失败 bg-destructive / 无结果 bg-muted-foreground)。
const dotClass = computed(() => {
  if (props.error) return 'fail bg-destructive'
  if (props.durationMs != null) return 'ok bg-success'
  return 'none bg-muted-foreground/50'
})

const metaText = computed(() => {
  const parts: string[] = []
  if (props.durationMs != null) parts.push(`${Math.round(props.durationMs)} ms`)
  // 服务端分页的精确总数(total_rows ≥ 0):千分位展示;无法计数(-1)或
  // 未启用分页(缺省)时只显示本页行数。
  if (props.totalRows != null && props.totalRows >= 0) {
    parts.push(`共 ${props.totalRows.toLocaleString('en-US')} 条`)
  }
  parts.push(`${props.rows.length} 行`)
  return parts.join(' · ')
})

const expanded = ref(false)

// —— 剪贴板(navigator.clipboard 失败/缺失时降级 execCommand)——

async function copyText(text: string, okMsg: string): Promise<void> {
  let ok = false
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
      ok = true
    }
  } catch {
    ok = false
  }
  if (!ok) {
    const textarea = document.createElement('textarea')
    textarea.value = text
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
  if (ok) toast.show(okMsg)
}

// —— 行选择(勾选行只影响复制 INSERT 的行范围,不参与导出)——

const selected = ref<Set<number>>(new Set())

// 行集变化(重新执行查询/翻页)后旧下标失效,清空选择与矩形选择。
watch(
  () => props.rows,
  () => {
    selected.value = new Set()
    cellAnchor.value = null
    cellEnd.value = null
  },
)

function toggleRow(index: number): void {
  const next = new Set(selected.value)
  if (next.has(index)) next.delete(index)
  else next.add(index)
  selected.value = next
}

const allSelected = computed(() => props.rows.length > 0 && selected.value.size === props.rows.length)

function toggleAll(): void {
  selected.value = allSelected.value ? new Set() : new Set(props.rows.map((_, i) => i))
}

// —— 行编辑(rowEdit 能力由调用方注入,缺省整段不生效) ——————

// 该主体行是否已标记待删:复选框强制勾选并禁用,整行红色删除线。
function isPendingDelete(rowIndex: number): boolean {
  return props.rowEdit?.pendingDeleteRows.includes(rowIndex) ?? false
}

// − 把当前勾选的主体行下标交给调用方(跳过规则/NULL 主键过滤在控制台层)。
function markSelectedForDelete(): void {
  props.rowEdit?.removeSelected([...selected.value])
}

// —— pending 行的行内输入(单元格点击进入,paste/键入都经 applyPaste 回写)——

const pendingCellEdit = ref<{ row: number; col: number } | null>(null)

function openPendingCellEdit(pri: number, pci: number): void {
  pendingCellEdit.value = { row: pri, col: pci }
}

function closePendingCellEdit(): void {
  pendingCellEdit.value = null
}

// 原生 paste:读取 text/plain 解析为 TSV 矩形块,按锚点(pendingRow, col)交给
// 调用方铺进待插入行;不使用 navigator.clipboard.readText(需授权且拿不到事件)。
function onPendingPaste(pri: number, col: number, e: ClipboardEvent): void {
  const text = e.clipboardData?.getData('text/plain')
  if (text == null || text === '') return
  e.preventDefault()
  props.rowEdit?.applyPaste({ pendingRow: pri, col, block: parseTsv(text) })
  closePendingCellEdit()
}

// 键入即时生效:单格以 1×1 块回写(空输入按 NULL,与单元格编辑约定一致)。
function onPendingInput(pri: number, col: number, e: Event): void {
  const value = (e.target as HTMLInputElement).value
  props.rowEdit?.applyPaste({
    pendingRow: pri,
    col,
    block: [[value === '' ? null : value]],
  })
}

// 行集收缩(撤销/提交)后关闭行内输入,避免悬空下标;待删标记全部清空时
// 同步清空勾选(标记期间复选框被强制勾选禁用,残留会误导下一次 −)。
watch(
  () => [props.rowEdit?.pendingNewRows.length ?? 0, props.rowEdit?.pendingDeleteRows.length ?? 0],
  ([, delNow], [, delBefore]) => {
    pendingCellEdit.value = null
    if ((delBefore ?? 0) > 0 && (delNow ?? 0) === 0) selected.value = new Set()
  },
)

// —— 矩形选择与 ⌘C 复制(点击单元格/行号 = 锚点,Shift+点击 = 扩展;无选中
// 不拦截快捷键)。坐标系是「主体行 + pending 行」的合并网格,列只算数据列:
// 行号/复选框/删除按钮列不在网格坐标系里,永不进入选区与复制内容。 ——

const cellAnchor = ref<{ row: number; col: number } | null>(null)
const cellEnd = ref<{ row: number; col: number } | null>(null)

const gridRows = computed<(string | null)[][]>(() => [
  ...props.rows,
  ...(props.rowEdit?.pendingNewRows ?? []),
])

function cellRect(): { r1: number; r2: number; c1: number; c2: number } | null {
  if (!cellAnchor.value || !cellEnd.value) return null
  return {
    r1: Math.min(cellAnchor.value.row, cellEnd.value.row),
    r2: Math.max(cellAnchor.value.row, cellEnd.value.row),
    c1: Math.min(cellAnchor.value.col, cellEnd.value.col),
    c2: Math.max(cellAnchor.value.col, cellEnd.value.col),
  }
}

function inCellSelection(row: number, col: number): boolean {
  const rect = cellRect()
  return rect != null && row >= rect.r1 && row <= rect.r2 && col >= rect.c1 && col <= rect.c2
}

function onCellClick(row: number, col: number, e: MouseEvent): void {
  if (!props.rowEdit) return
  if (e.shiftKey && cellAnchor.value) {
    cellEnd.value = { row, col }
  } else {
    cellAnchor.value = { row, col }
    cellEnd.value = { row, col }
  }
}

// pending 行单击进入行内输入;Shift+点击则并入矩形选择。
function onPendingCellClick(pri: number, col: number, e: MouseEvent): void {
  if (!props.rowEdit) return
  if (e.shiftKey && cellAnchor.value) {
    cellEnd.value = { row: props.rows.length + pri, col }
    return
  }
  openPendingCellEdit(pri, col)
}

// 行号点击 = 整行选区快捷方式(通用能力,不依赖 rowEdit):把矩形选区设为
// 该行全部数据列。Shift+点击另一行号 = 行区间多选,覆盖起止行所有数据列
// (宽度取区间内最宽行;行长短于宽度的行复制时按自身长度切片)。
function onRowNumClick(gridRow: number, e: MouseEvent): void {
  if (e.shiftKey && cellAnchor.value) {
    const r1 = Math.min(cellAnchor.value.row, gridRow)
    const r2 = Math.max(cellAnchor.value.row, gridRow)
    cellEnd.value = { row: gridRow, col: Math.max(0, rowRangeWidth(r1, r2) - 1) }
  } else {
    cellAnchor.value = { row: gridRow, col: 0 }
    cellEnd.value = { row: gridRow, col: Math.max(0, (gridRows.value[gridRow]?.length ?? 0) - 1) }
  }
}

function rowRangeWidth(r1: number, r2: number): number {
  let w = 0
  for (let r = r1; r <= r2; r++) w = Math.max(w, gridRows.value[r]?.length ?? 0)
  return w
}

function onRootKeydown(e: KeyboardEvent): void {
  if (!((e.metaKey || e.ctrlKey) && (e.key === 'c' || e.key === 'C'))) return
  const rect = cellRect()
  if (!rect) return // 无选中:不拦截,放行默认复制行为
  e.preventDefault()
  const block = gridRows.value
    .slice(rect.r1, rect.r2 + 1)
    .map((row) => row.slice(rect.c1, rect.c2 + 1))
  void copyText(buildTsv(block), '已复制 TSV')
}

// document 级 ⌘V:行号选中的 pending 行作为整行粘贴锚点(DataGrip 式「选中
// 行 → 直接粘贴」)。clipboard 文本经 parseTsv 解析:单行只铺锚点行,多行由
// rowEdit.applyPaste 的铺块语义一次追加多条 pending 行。仅 rowEdit 存在且
// enabled 时生效;事件 target 是 INPUT/TEXTAREA 时跳过(pending 单元格 input
// 的原生 paste 是另一条已有路径,二者不得重复触发);选区未锚定 pending 行时
// 不拦截默认行为。
function onDocPaste(e: ClipboardEvent): void {
  const re = props.rowEdit
  if (!re || !re.enabled) return
  const target = e.target as HTMLElement | null
  if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return
  const pri = cellAnchor.value ? cellAnchor.value.row - props.rows.length : -1
  if (pri < 0 || pri >= re.pendingNewRows.length) return
  const text = e.clipboardData?.getData('text/plain')
  if (text == null || text === '') return
  e.preventDefault()
  re.applyPaste({ pendingRow: pri, col: 0, block: parseTsv(text) })
  closePendingCellEdit()
}

// —— INSERT 选项(下拉开关,持久化 localStorage)——

const INSERT_OPTS_KEY = 'dbclient-insert-opts'

function loadInsertOpts(): { includePK: boolean; perRow: boolean } {
  const fallback = { includePK: false, perRow: false }
  try {
    const raw = localStorage.getItem(INSERT_OPTS_KEY)
    if (!raw) return fallback
    const parsed = JSON.parse(raw) as Partial<{ includePK: boolean; perRow: boolean }>
    return { includePK: parsed.includePK === true, perRow: parsed.perRow === true }
  } catch {
    return fallback
  }
}

const initialOpts = loadInsertOpts()
const includePK = ref(initialOpts.includePK)
const perRowOpt = ref(initialOpts.perRow)
const insertOptsOpen = ref(false)

// primaryKey 未识别时「包含主键列」强制视为关闭。
const pkIncluded = computed(() => includePK.value && props.primaryKey.length > 0)
const pkToggleTitle = computed(() => (props.primaryKey.length === 0 ? '未识别到主键列' : undefined))

watch([includePK, perRowOpt], ([inc, per]) => {
  try {
    localStorage.setItem(
      INSERT_OPTS_KEY,
      JSON.stringify({ includePK: inc && props.primaryKey.length > 0, perRow: per }),
    )
  } catch {
    // 持久化失败不影响复制功能。
  }
})

function onCopyInsert(): void {
  if (!props.insertTarget) return
  // 行范围:勾选行优先,未勾选取全部。
  const picked = selected.value.size > 0 ? props.rows.filter((_, i) => selected.value.has(i)) : props.rows
  // 列范围:「包含主键列」关闭时剔除主键列,值按行同步裁剪。
  let cols = props.columns
  let outRows = picked
  if (!pkIncluded.value) {
    const pkSet = new Set(props.primaryKey)
    const keep = props.columns.map((col, i) => ({ col, i })).filter((x) => !pkSet.has(x.col.name))
    if (keep.length !== props.columns.length) {
      cols = keep.map((x) => x.col)
      outRows = picked.map((row) => keep.map((x) => row[x.i] ?? null))
    }
  }
  void copyText(
    buildInsertStatement(props.insertTarget, cols, outRows, 1000, { perRow: perRowOpt.value }),
    '已复制 INSERT 语句',
  )
}

// 点面板外收起 INSERT 选项(与 ExportDropdown 的外部点击关闭一致)。
const insertRoot = ref<HTMLElement | null>(null)

function onDocClick(e: MouseEvent): void {
  if (insertOptsOpen.value && insertRoot.value && !insertRoot.value.contains(e.target as Node)) {
    insertOptsOpen.value = false
  }
}

onMounted(() => {
  document.addEventListener('click', onDocClick)
  document.addEventListener('paste', onDocPaste)
})
onBeforeUnmount(() => {
  document.removeEventListener('click', onDocClick)
  document.removeEventListener('paste', onDocPaste)
})

// 行号列不导出/不复制;null 导出为空单元格。
function exportColumns() {
  return props.columns.map((col, i) => ({
    label: col.name,
    value: (row: (string | null)[]) => row[i] ?? '',
  }))
}

function onCopyCsv(): void {
  // exportCsv 的 BOM 供文件导出让 Excel 识别编码;剪贴板场景去掉。
  void copyText(exportCsv(props.rows, exportColumns()).replace(/^\uFEFF/, ''), '已复制 CSV')
}

function onCopyError(): void {
  void copyText(props.error ?? '', '已复制错误信息')
}

async function onExportCsv(): Promise<void> {
  await saveFile(props.exportName, exportCsv(props.rows, exportColumns()), CSV_MIME)
}

async function onExportJsonl(): Promise<void> {
  const jsonlRows = props.rows.map((row) =>
    Object.fromEntries(props.columns.map((col, i) => [col.name, row[i] ?? null])),
  )
  await saveFile(props.exportName, exportJsonl(jsonlRows), JSONL_MIME)
}

async function onExportXlsx(): Promise<void> {
  try {
    // 分页导出语义与 CSV/JSONL 一致:只导当前已拉取的 rows;工作簿由后端
    // BuildResultXLSX 生成([]byte 经桥传输为 base64,见 utils/export.ts),
    // 经原生保存对话框落盘,失败(如纯浏览器 dev)才回退锚点下载。
    await exportResultXlsx({
      columns: props.columns.map((col) => col.name),
      rows: props.rows,
      sheetName: props.exportName,
      filename: props.exportName,
    })
  } catch (err) {
    toast.show(`导出 XLSX 失败：${err instanceof Error ? err.message : String(err)}`)
  }
}

// —— 单元格编辑 ——

function isEditing(row: number, col: number): boolean {
  return props.editing != null && props.editing.row === row && props.editing.col === col
}

// —— 编辑框尺寸锁定 ——
// 列宽/行高由单元格内容撑出,换成输入框后不再参与布局计算,尺寸会变。双击
// 瞬间记录 td 的实际像素宽高,textarea 以绝对定位浮层覆盖在原单元格上,
// 尺寸与原数据区域完全一致(行高列宽纹丝不动),全部内容在框内滚动查看。
const cellEditSize = ref<{ width: number; height: number } | null>(null)

function onCellDblclick(row: number, col: number, event: MouseEvent): void {
  const td = event.currentTarget as HTMLElement | null
  cellEditSize.value = td ? { width: td.offsetWidth, height: td.offsetHeight } : null
  emit('cell-dblclick', row, col)
}

const editorStyle = computed(() => {
  const s = cellEditSize.value
  return s && s.width > 0 && s.height > 0
    ? { width: `${s.width}px`, height: `${s.height}px` }
    : undefined
})

// 提交后元素随 editing 置空而卸载,部分浏览器会补发 blur → 用标记吞掉,
// 避免提交后紧跟一次多余的 edit-cancel。
let ignoreBlur = false

function onEditCommit(event: Event): void {
  ignoreBlur = true
  emit('edit-commit', (event.target as HTMLTextAreaElement).value)
}

function onEditBlur(): void {
  if (ignoreBlur) {
    ignoreBlur = false
    return
  }
  emit('edit-cancel')
}

watch(
  () => props.editing,
  () => {
    ignoreBlur = false
    if (props.editing == null) cellEditSize.value = null
  },
)

function focusEditor(el: Element | ComponentPublicInstance | null): void {
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) el.focus()
}

// —— 行首删除(能力由调用方注入;确认弹窗等逻辑在控制台层)——

// hint 非 null = 该行不可删,返回值即禁用原因(title)。
function rowDeleteHint(rowIndex: number): string {
  return props.rowDelete?.hint(rowIndex) ?? '删除该行'
}

function rowDeleteDisabled(rowIndex: number): boolean {
  return (props.rowDelete?.hint(rowIndex) ?? null) !== null
}

function onRowDelete(rowIndex: number): void {
  props.rowDelete?.delete(rowIndex)
}
</script>

<template>
  <!-- DBX 皮肤:卡片圆角描边 bg-card(半透明令牌)+ shadow-glass,头部摘要区
       bg-glass-head/60;操作区全部 Button(ghost 小号)。flex:none:结果卡内含
       overflow:auto 的表格,禁收缩后超出部分交给外层容器滚动(见下方注释保留)。 -->
  <div class="flex flex-none flex-col overflow-hidden rounded-lg border border-border bg-card shadow-glass" data-test="result-card" @keydown="onRootKeydown">
    <div class="flex items-center gap-2 border-b border-border bg-glass-head/60 px-3 py-1.5">
      <span class="size-2 shrink-0 rounded-full" :class="dotClass" data-test="result-status-dot"></span>
      <div
        class="stmt min-w-0 flex-1 cursor-pointer font-mono text-xs text-muted-foreground"
        data-test="result-toggle"
        :title="expanded ? '点击收起' : '点击展开全文'"
        @click="expanded = !expanded"
      >
        <span v-if="!expanded" class="stmt-summary block truncate">{{ statement }}</span>
        <pre v-else class="stmt-full m-0 whitespace-pre-wrap break-all text-foreground">{{ statement }}</pre>
      </div>
      <span class="shrink-0 font-mono text-xs tabular-nums whitespace-nowrap text-muted-foreground" data-test="result-meta">{{ metaText }}</span>
      <div class="actions flex shrink-0 items-center gap-1">
        <!-- IDEA 风格行编辑按钮组:仅 rowEdit 存在时渲染;enabled=false
             (生产安全模式等)渲染整组禁用态,disabledHint 作为 title。 -->
        <template v-if="rowEdit">
          <Button
            variant="ghost"
            size="sm"
            class="h-7 w-7 p-0"
            data-test="btn-row-add"
            :disabled="!rowEdit.enabled"
            :title="rowEdit.enabled ? '新增行' : rowEdit.disabledHint"
            @click="rowEdit.addRow()"
          >
            <Plus class="size-3.5" />
          </Button>
          <Button
            variant="ghost"
            size="sm"
            class="h-7 w-7 p-0"
            data-test="btn-row-delete-selected"
            :disabled="!rowEdit.enabled || primaryKey.length === 0"
            :title="!rowEdit.enabled ? rowEdit.disabledHint : primaryKey.length === 0 ? '未识别到主键列,无法定位待删行' : '删除勾选行'"
            @click="markSelectedForDelete"
          >
            <Minus class="size-3.5" />
          </Button>
          <Button
            variant="ghost"
            size="sm"
            class="h-7 w-7 p-0"
            data-test="btn-rows-commit"
            :disabled="!rowEdit.enabled || !rowEdit.canCommit"
            :title="!rowEdit.enabled ? rowEdit.disabledHint : !rowEdit.canCommit ? rowEdit.commitHint : '提交更改'"
            @click="rowEdit.commit()"
          >
            <Check class="size-3.5" />
          </Button>
          <Button
            variant="ghost"
            size="sm"
            class="h-7 w-7 p-0"
            data-test="btn-rows-discard"
            :disabled="!rowEdit.enabled || (rowEdit.pendingNewRows.length === 0 && rowEdit.pendingDeleteRows.length === 0)"
            :title="!rowEdit.enabled ? rowEdit.disabledHint : '撤销未提交更改'"
            @click="rowEdit.discard()"
          >
            <X class="size-3.5" />
          </Button>
        </template>
        <span v-if="selected.size > 0" class="shrink-0 text-xs tabular-nums whitespace-nowrap text-primary" data-test="selected-count">
          已选 {{ selected.size }} 行
        </span>
        <div ref="insertRoot" class="insert-group relative flex">
          <Button
            variant="ghost"
            size="sm"
            class="h-7 rounded-r-none px-2 text-xs"
            data-test="result-copy-insert"
            :disabled="!insertTarget"
            :title="insertTarget ? '复制为 INSERT 语句' : '仅单表查询结果可生成'"
            @click="onCopyInsert"
          >
            复制为 INSERT
          </Button>
          <Button
            variant="ghost"
            size="sm"
            class="h-7 -ml-px rounded-l-none border-l border-border px-1 text-xs"
            data-test="insert-opts"
            :disabled="!insertTarget"
            title="INSERT 选项"
            @click="insertOptsOpen = !insertOptsOpen"
          >
            <ChevronDown class="size-3" />
          </Button>
          <div v-if="insertOptsOpen" class="insert-pop absolute right-0 top-[calc(100%+6px)] z-20 flex min-w-[150px] flex-col gap-0.5 rounded-md border border-border bg-popover p-2 shadow-md" data-test="insert-pop">
            <label class="opt-row flex cursor-pointer items-center justify-between gap-3 px-0.5 py-0.5 text-xs whitespace-nowrap text-foreground">
              <span>包含主键列</span>
              <input
                v-model="includePK"
                type="checkbox"
                data-test="insert-opt-pk"
                :disabled="primaryKey.length === 0"
                :title="pkToggleTitle"
                class="accent-primary disabled:cursor-not-allowed disabled:opacity-45"
              />
            </label>
            <label class="opt-row flex cursor-pointer items-center justify-between gap-3 px-0.5 py-0.5 text-xs whitespace-nowrap text-foreground">
              <span>每行单独 INSERT</span>
              <input v-model="perRowOpt" type="checkbox" data-test="insert-opt-perrow" class="accent-primary" />
            </label>
          </div>
        </div>
        <Button variant="ghost" size="sm" class="h-7 px-2 text-xs" data-test="result-copy-csv" title="复制为 CSV(含表头)" @click="onCopyCsv">
          复制为 CSV
        </Button>
        <Button variant="ghost" size="sm" class="h-7 px-2 text-xs" data-test="result-export-csv" title="导出 CSV 文件" @click="onExportCsv">
          导出 CSV
        </Button>
        <Button variant="ghost" size="sm" class="h-7 px-2 text-xs" data-test="result-export-jsonl" title="导出 JSONL 文件" @click="onExportJsonl">
          导出 JSONL
        </Button>
        <Button variant="ghost" size="sm" class="h-7 px-2 text-xs" data-test="result-export-xlsx" title="导出 XLSX 文件" @click="onExportXlsx">
          导出 XLSX
        </Button>
      </div>
    </div>

    <div v-if="error" class="flex items-start gap-2.5 bg-destructive/10 px-3 py-2.5 font-mono text-xs text-destructive" data-test="result-error">
      <span class="min-w-0 flex-1 whitespace-pre-wrap break-all">{{ error }}</span>
      <Button
        variant="ghost"
        size="sm"
        class="h-6 shrink-0 rounded-sm border border-destructive/40 px-2 text-xs text-destructive hover:text-destructive"
        data-test="result-error-copy"
        @click="onCopyError"
      >
        复制
      </Button>
    </div>
    <div v-else class="max-h-[420px] overflow-auto">
      <table class="w-full border-collapse text-xs" data-test="result-table">
        <thead>
          <tr>
            <th class="rownum sticky top-0 z-[1] w-[34px] min-w-[34px] border-b border-border bg-glass-head px-2 py-1 text-right align-middle font-medium text-muted-foreground">#</th>
            <th v-if="rowDelete" class="row-action sticky top-0 z-[1] w-[34px] min-w-[34px] border-b border-border bg-glass-head px-2 py-1 text-center align-middle font-medium" title="删除该行(按主键定位)"></th>
            <th v-if="selectable" class="checkcell sticky top-0 z-[1] w-[30px] min-w-[30px] border-b border-border bg-glass-head px-2 py-1 text-center align-middle font-medium">
              <input
                type="checkbox"
                data-test="row-check-all"
                :checked="allSelected"
                title="全选/清空"
                class="cursor-pointer align-middle accent-primary"
                @change="toggleAll"
              />
            </th>
            <th
              v-for="(col, ci) in columns"
              :key="ci"
              class="sticky top-0 z-[1] border-b border-border bg-glass-head px-2 py-1 text-left align-middle font-medium whitespace-nowrap text-muted-foreground"
              :title="col.type ? `${col.name}(${col.type})` : col.name"
            >
              <!-- 字段名一行,类型小字第二行,避免类型只在悬浮提示里不可见。 -->
              <span class="col-name block">{{ col.name }}</span>
              <span v-if="col.type" class="col-type block max-w-[340px] truncate font-mono text-[11px] font-normal text-muted-foreground/70" data-test="col-type">{{ col.type }}</span>
            </th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="(row, ri) in rows"
            :key="ri"
            class="group border-b border-border transition-colors last:border-b-0 hover:bg-accent/50"
            :class="{ 'bg-accent/40': selected.has(ri), 'bg-destructive/10': isPendingDelete(ri) }"
            data-test="result-row"
          >
            <!-- 行号点击 = 选中整行(Shift+点击行区间);行号本身不进选区/复制。 -->
            <td
              class="rownum cursor-pointer bg-muted/40 px-2 py-1 text-right align-middle text-muted-foreground"
              data-test="row-num"
              @click="onRowNumClick(ri, $event)"
            >{{ ri + 1 }}</td>
            <!-- 行首删除:危险色小按钮,悬停所在行时显现;禁用原因由调用方 hint 给出。 -->
            <td v-if="rowDelete" class="row-action px-2 py-1 text-center align-middle">
              <button
                type="button"
                class="row-del inline-flex size-5 items-center justify-center rounded-sm border border-destructive/50 bg-transparent text-destructive opacity-0 transition-opacity hover:bg-destructive/10 disabled:pointer-events-none disabled:opacity-40 group-hover:opacity-100"
                data-test="btn-row-delete"
                :disabled="rowDeleteDisabled(ri) || isPendingDelete(ri)"
                :title="isPendingDelete(ri) ? '已标记待删除' : rowDeleteHint(ri)"
                @click="onRowDelete(ri)"
              >
                <X class="size-3" />
              </button>
            </td>
            <td v-if="selectable" class="checkcell px-2 py-1 text-center align-middle">
              <input
                type="checkbox"
                data-test="row-check"
                :checked="isPendingDelete(ri) || selected.has(ri)"
                :disabled="isPendingDelete(ri)"
                :title="isPendingDelete(ri) ? '已标记待删除' : undefined"
                class="cursor-pointer align-middle accent-primary disabled:cursor-not-allowed disabled:opacity-60"
                @change="toggleRow(ri)"
              />
            </td>
            <td
              v-for="(cell, ci) in row"
              :key="ci"
              class="cell max-w-[360px] truncate px-2 py-1 text-left align-middle whitespace-nowrap"
              :class="[
                { 'cell-editing relative': isEditing(ri, ci) },
                isPendingDelete(ri) ? 'line-through decoration-destructive/60 text-destructive/70' : '',
                inCellSelection(ri, ci) ? 'bg-primary/10' : '',
              ]"
              :title="cell == null ? 'NULL' : cell"
              :tabindex="rowEdit ? 0 : undefined"
              data-test="result-cell"
              @click="onCellClick(ri, ci, $event)"
              @dblclick="onCellDblclick(ri, ci, $event)"
            >
              <!-- 编辑输入框:绝对定位浮层,尺寸由双击时记录的 td 像素宽高内联
                   锁定(见 onCellDblclick)——与原数据区域完全一致,行高列宽
                   纹丝不动,全部内容在框内滚动查看。 -->
              <textarea
                v-if="isEditing(ri, ci)"
                :ref="focusEditor"
                class="cell-editor absolute left-0 top-0 m-0 box-border resize-none overflow-auto rounded-[4px] border border-primary/40 bg-popover px-2 py-1 font-mono text-xs leading-normal text-foreground outline-none ring-2 ring-primary/15"
                data-test="result-cell-editor"
                spellcheck="false"
                autocapitalize="off"
                autocorrect="off"
                autocomplete="off"
                :style="editorStyle"
                :value="editing?.draft ?? ''"
                @keydown.enter.prevent="onEditCommit"
                @keydown.esc.prevent="emit('edit-cancel')"
                @blur="onEditBlur"
              />
              <template v-else>{{ cell ?? '' }}</template>
            </td>
          </tr>
          <!-- 待插入行(rowEdit.pendingNewRows):绿色底色,单元格单击进入行内
               输入,粘贴 TSV 矩形/键入经 applyPaste 回写调用方的 pending 状态。 -->
          <tr
            v-for="(prow, pri) in rowEdit?.pendingNewRows ?? []"
            :key="`pending-${pri}`"
            class="group border-b border-border bg-success/10 transition-colors last:border-b-0 hover:bg-accent/50"
            data-test="pending-row"
          >
            <!-- pending 行行号点击:整行选区并成为 ⌘V 整行粘贴的锚点。 -->
            <td
              class="rownum cursor-pointer px-2 py-1 text-right align-middle text-muted-foreground"
              data-test="row-num"
              @click="onRowNumClick(rows.length + pri, $event)"
            >{{ rows.length + pri + 1 }}</td>
            <td v-if="rowDelete" class="row-action"></td>
            <td v-if="selectable" class="checkcell"></td>
            <td
              v-for="(cell, pci) in prow"
              :key="pci"
              class="cell max-w-[360px] cursor-text truncate px-2 py-1 text-left align-middle whitespace-nowrap"
              :class="inCellSelection(rows.length + pri, pci) ? 'bg-primary/10' : ''"
              :title="cell == null ? 'NULL' : cell"
              :tabindex="rowEdit ? 0 : undefined"
              data-test="result-cell"
              @click="onPendingCellClick(pri, pci, $event)"
            >
              <input
                v-if="pendingCellEdit && pendingCellEdit.row === pri && pendingCellEdit.col === pci"
                :ref="focusEditor"
                class="w-full min-w-[60px] rounded-[4px] border border-primary/40 bg-popover px-1.5 py-0.5 font-mono text-xs text-foreground outline-none ring-2 ring-primary/15"
                data-test="pending-cell-input"
                spellcheck="false"
                autocapitalize="off"
                autocorrect="off"
                autocomplete="off"
                :value="prow[pci] ?? ''"
                @paste="onPendingPaste(pri, pci, $event)"
                @input="onPendingInput(pri, pci, $event)"
                @keydown.enter.prevent="closePendingCellEdit"
                @keydown.esc.prevent="closePendingCellEdit"
                @blur="closePendingCellEdit"
              />
              <template v-else>{{ cell ?? '' }}</template>
            </td>
          </tr>
          <tr v-if="rows.length === 0">
            <td class="p-3 text-center text-muted-foreground" :colspan="columns.length + (rowDelete ? 1 : 0) + (selectable ? 2 : 1)" data-test="result-empty">0 行</td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>

