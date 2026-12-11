<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { useBrowseStore } from '@/store/browse'
import type { MessageQuery } from '@/store/browse'
import { useToastStore } from '@/store/toast'
import { OffsetEarliest, OffsetLatest } from '@/api/types'
import type { Message } from '@/api/types'
import { getApi } from '@/api/client'
import { formatTime, truncateCell } from '@/utils/format'
import { renderJsonView } from '@/utils/jsonview'
import type { JsonView } from '@/utils/jsonview'
import { CSV_MIME, JSONL_MIME, MESSAGE_EXPORT_COLUMNS, exportCsv, exportJsonl, exportResultXlsx, saveFile } from '@/utils/export'
import ExportDropdown from '@/components/common/ExportDropdown.vue'
import { AppSelect } from '@/components/ui/app-select'
import { AppInputNumber } from '@/components/ui/app-input-number'
import MessageDetailDrawer from './MessageDetailDrawer.vue'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ArrowRightToLine, ChevronDown, ChevronRight, Search, Send } from 'lucide-vue-next'

const props = withDefaults(
  defineProps<{
    tabId: string
    connectionId: string
    topic: string
    partitions: number[]
    refreshRequest?: number
  }>(),
  { refreshRequest: 0 },
)
const emit = defineEmits<{ (e: 'open-producer'): void }>()

const store = useBrowseStore()
const toast = useToastStore()
const st = computed(() => store.stateFor(props.tabId))

// 单元格空值:(empty) 占位需按禁用文字 + 斜体呈现(暗色可读性)。
function isEmptyCell(v: string | null | undefined): boolean {
  return v == null || v === ''
}

// 表头暗色专用:吸顶 + 不透明面层底 + 次级文字 12px/500,全部消费主题令牌。
// 底色走 var 钩子 --msg-head-bg(默认回落 --bg-surface),starry-flow 主题下由
// scoped 规则把该钩子赋值为更实的深蓝面层(防吸顶时下方内容透字)+ backdrop blur。
const headerStyle = {
  background: 'var(--msg-head-bg, var(--bg-surface))',
  color: 'var(--text-secondary)',
  fontSize: '12px',
  fontWeight: '500',
}

// 行底色:不透明 --bg-base(不透出光晕);偶数行叠极淡白底;定位行变 hover 面
// 层并带左侧 2px 金色指示条。hover 过渡走 .browse-row 的令牌化 transition。
function rowStyle(index: number, isTargetRow: boolean): Record<string, string> {
  const style: Record<string, string> = {
    background: index % 2 === 1 ? 'color-mix(in srgb, rgb(255 255 255) 2%, var(--bg-base))' : 'var(--bg-base)',
    transition: 'background-color var(--dur-fast) var(--ease)',
  }
  if (isTargetRow) {
    style.background = 'var(--bg-hover)'
    style.boxShadow = 'inset 2px 0 0 var(--accent-gold)'
  }
  return style
}

// (empty) 占位:禁用文字 + 斜体,弱化但不丢可读性。
const emptyCellStyle = {
  fontStyle: 'italic',
  color: 'var(--text-disabled)',
}

const mode = ref<'earliest' | 'latest' | 'timestamp'>('earliest')
const partition = ref(-1)
const limit = ref(500)
const timestampMs = ref<number | null>(null)
const startTime = ref('')
const endTime = ref('')
const detailOpen = ref(false)

// 筛选输入聚焦态:聚焦时给所在字段包裹层加金色 ring(focus-within 的等价实现,
// 用 focus/blur 跟踪,避免改动共用 ui Input 组件)。
const timestampFocused = ref(false)
const startFocused = ref(false)
const endFocused = ref(false)
const jumpFocused = ref(false)

const partitionOptions = computed(() => [
  { label: 'All', value: -1 },
  ...props.partitions.map((p) => ({ label: String(p), value: p })),
])

// 起点下拉选项(AppSelect 数据源)。
const modeOptions = [
  { label: '最早 Earliest', value: 'earliest' },
  { label: '最新 Latest', value: 'latest' },
  { label: '指定时间戳', value: 'timestamp' },
]

// looseToNumber 与 v-model.number 同语义:不可解析时保留原串。
function looseToNumber(v: string): number | string {
  const n = Number.parseFloat(v)
  return Number.isNaN(n) ? v : n
}

function onTimestampInput(e: Event): void {
  timestampMs.value = looseToNumber((e.target as HTMLInputElement).value) as number | null
}

function onStartTimeInput(e: Event): void {
  startTime.value = (e.target as HTMLInputElement).value
}

function onEndTimeInput(e: Event): void {
  endTime.value = (e.target as HTMLInputElement).value
}

function onJumpOffsetInput(e: Event): void {
  // 非法输入(非数字/负数/小数)一律回退为空串,jumpValid 据此禁用跳转按钮。
  const n = Number.parseFloat((e.target as HTMLInputElement).value)
  jumpOffsetInput.value = Number.isNaN(n) ? '' : n
}

// dtToMs converts a datetime-local value ('') to unix ms; empty input = unset.
function dtToMs(v: string): number | null {
  if (!v) return null
  const ms = new Date(v).getTime()
  return Number.isFinite(ms) ? ms : null
}

function buildQuery(): Partial<MessageQuery> {
  const q: Partial<MessageQuery> = { partition: partition.value, limit: limit.value }
  const startMs = dtToMs(startTime.value)
  if (startMs != null) {
    // A filled start time takes precedence over the 起点 mode select.
    q.offset = OffsetEarliest
    q.timestampMs = startMs
    q.endTimeMs = dtToMs(endTime.value)
    return q
  }
  q.endTimeMs = null
  if (mode.value === 'earliest') {
    q.offset = OffsetEarliest
    q.timestampMs = null
  } else if (mode.value === 'latest') {
    q.offset = OffsetLatest
    q.timestampMs = null
  } else {
    q.offset = OffsetEarliest
    q.timestampMs = timestampMs.value ?? Date.now()
  }
  return q
}

async function runQuery(): Promise<void> {
  await store.fetch(props.tabId, props.connectionId, props.topic, buildQuery())
}

async function loadMore(): Promise<void> {
  await store.fetchMore(props.tabId, props.connectionId, props.topic)
}

// Offset jump: fetch one batch starting at the entered offset and highlight
// the record at that offset. The 时间戳跳转 entry is the existing 起始时间
// input — a time query highlights its first returned record (see targetKey).
const jumpOffsetInput = ref<number | ''>('')
const jumpValid = computed(
  () => typeof jumpOffsetInput.value === 'number' && Number.isInteger(jumpOffsetInput.value) && jumpOffsetInput.value >= 0,
)

async function jumpToOffset(): Promise<void> {
  const offset = jumpOffsetInput.value
  if (typeof offset !== 'number' || !Number.isInteger(offset) || offset < 0) return
  await store.jumpToOffset(props.tabId, props.connectionId, props.topic, offset, {
    partition: partition.value,
    limit: limit.value,
  })
}

// targetKey identifies the highlighted jump-target row; null = no highlight.
const targetKey = computed(() => store.targetKey(props.tabId))

function isTarget(m: Message): boolean {
  return targetKey.value === `${m.partition}:${m.offset}`
}

// Scroll the jump-target row into view whenever the target changes or a jump
// completes. The second part of the key (scrollRequest) makes a repeat jump to
// the same offset re-scroll even though the resolved target key is unchanged.
// Concatenating into a primitive string compares by value, so pagination
// appends that leave the target untouched do not re-trigger a scroll. The
// optional call keeps environments without scrollIntoView (jsdom) safe; the
// highlight itself survives load-more appends without re-scrolling.
const tableWrap = ref<HTMLElement | null>(null)

watch(
  () => `${targetKey.value}|${st.value.scrollRequest}`,
  async () => {
    const key = targetKey.value
    if (!key) return
    await nextTick()
    tableWrap.value?.querySelector('[data-test="target-row"]')?.scrollIntoView?.({ block: 'center' })
  },
)

function openDetail(m: Message): void {
  store.select(props.tabId, m)
  detailOpen.value = true
}

function closeDetail(): void {
  detailOpen.value = false
  store.select(props.tabId, null)
}

// Value 列 JSON 高亮 + 折叠展开:每条消息预解析一次 JSON 视图(单行截断着色 +
// 展开后的 pretty 全量复用同一份 token),展开状态按行 offset 记录在 Set 里。
function rowKey(m: Message): string {
  return `${m.partition}:${m.offset}`
}

const valueViews = computed(() => {
  const map = new Map<string, JsonView>()
  for (const m of st.value.messages) {
    map.set(rowKey(m), renderJsonView(m.value ?? ''))
  }
  return map
})

function viewFor(m: Message): JsonView {
  return valueViews.value.get(rowKey(m)) ?? { ok: false, text: m.value ?? '', tokens: [] }
}

const expandedRows = ref<Set<string>>(new Set())

function isExpanded(m: Message): boolean {
  return expandedRows.value.has(rowKey(m))
}

function toggleValue(m: Message): void {
  const next = new Set(expandedRows.value)
  if (next.has(rowKey(m))) next.delete(rowKey(m))
  else next.add(rowKey(m))
  expandedRows.value = next
}

// Resend replays a browsed record onto the topic with its original key and an
// automatic partition (-1). resendingKey guards the in-flight row so a slow
// produce cannot be double-submitted; the button re-enables once it settles.
const resendingKey = ref<string | null>(null)

async function resend(m: Message): Promise<void> {
  const key = `${m.partition}:${m.offset}`
  resendingKey.value = key
  try {
    await getApi().produceMessage({
      connection_id: props.connectionId,
      topic: props.topic,
      partition: -1,
      key: m.key,
      value: m.value,
    })
    toast.show(`已发送到 topic ${props.topic}`)
  } catch (e) {
    toast.show(e instanceof Error ? e.message : String(e))
  } finally {
    resendingKey.value = null
  }
}

// exportAs stores the loaded messages in the picked format — CSV/JSONL via
// the native save dialog, XLSX via the backend builder binding + binary save
// dialog. The dropdown component owns its open state and outside-click
// closing.
function exportAs(format: 'csv' | 'jsonl' | 'xlsx'): void {
  if (format === 'csv') {
    void saveFile(`messages-${props.topic}`, exportCsv(st.value.messages, MESSAGE_EXPORT_COLUMNS), CSV_MIME)
  } else if (format === 'jsonl') {
    void saveFile(`messages-${props.topic}`, exportJsonl(st.value.messages), JSONL_MIME)
  } else {
    // 与 CSV 同语义:只导当前已拉取的消息;sheet 名复用文件名,由后端清洗。
    void exportResultXlsx({
      columns: MESSAGE_EXPORT_COLUMNS.map((c) => c.label),
      rows: st.value.messages.map((m) => MESSAGE_EXPORT_COLUMNS.map((c) => c.value(m))),
      sheetName: `messages-${props.topic}`,
      filename: `messages-${props.topic}`,
    })
  }
}

watch(
  () => [props.connectionId, props.topic],
  () => runQuery(),
)

// Unified refresh: Layout bumps refreshRequest (topbar button / tab context
// menu) and each data panel re-runs its own fetch path. The watcher only
// fires on increments, so mount keeps its single initial runQuery.
watch(
  () => props.refreshRequest,
  () => {
    if (props.refreshRequest > 0) void runQuery()
  },
)

onMounted(runQuery)
</script>

<template>
  <div class="flex h-full flex-col text-foreground" data-test="message-browser">
    <div
      class="filter-bar flex flex-wrap items-end gap-3"
      data-test="filter-bar"
      :style="{
        background: 'var(--bg-surface)',
        border: '1px solid var(--border-subtle)',
        borderRadius: 'var(--radius-md)',
      }"
    >
      <label class="filter-field flex flex-col gap-1" data-test="field-partition">
        <span class="filter-label">分区</span>
        <AppSelect v-model="partition" :options="partitionOptions" data-test="filter-partition" />
      </label>
      <label class="filter-field flex flex-col gap-1" data-test="field-mode">
        <span class="filter-label">起点</span>
        <AppSelect v-model="mode" :options="modeOptions" data-test="filter-mode" />
      </label>
      <label v-if="mode === 'timestamp'" class="filter-field flex flex-col gap-1" data-test="field-timestamp" :class="timestampFocused ? 'filter-field--focused' : ''">
        <span class="filter-label">时间戳(ms)</span>
        <Input
          :value="timestampMs"
          data-test="filter-timestamp"
          type="number"
          class="h-8 w-[150px] text-[13px]"
          placeholder="毫秒时间戳"
          @input="onTimestampInput"
          @focus="timestampFocused = true"
          @blur="timestampFocused = false"
        />
      </label>
      <label class="filter-field flex flex-col gap-1" data-test="field-start-time" :class="startFocused ? 'filter-field--focused' : ''">
        <span class="filter-label">起始时间</span>
        <Input :value="startTime" data-test="filter-start-time" type="datetime-local" class="h-8 w-[190px] text-[13px]" @input="onStartTimeInput" @focus="startFocused = true" @blur="startFocused = false" />
      </label>
      <label class="filter-field flex flex-col gap-1" data-test="field-end-time" :class="endFocused ? 'filter-field--focused' : ''">
        <span class="filter-label">结束时间</span>
        <Input
          :value="endTime"
          data-test="filter-end-time"
          type="datetime-local"
          class="h-8 w-[190px] text-[13px]"
          :disabled="!startTime"
          :title="startTime ? undefined : '起始时间为空时结束时间无效'"
          @input="onEndTimeInput"
          @focus="endFocused = true"
          @blur="endFocused = false"
        />
      </label>
      <label class="filter-field flex flex-col gap-1" data-test="field-limit">
        <span class="filter-label">条数</span>
        <AppInputNumber
          v-model="limit"
          data-test="filter-limit"
          :min="1"
          :max="10000"
          :step="1"
          class="w-[84px]"
        />
      </label>
      <label class="filter-field flex flex-col gap-1" data-test="field-jump-offset" :class="jumpFocused ? 'filter-field--focused' : ''">
        <span class="filter-label">跳转 Offset</span>
        <Input
          :value="jumpOffsetInput"
          data-test="jump-offset-input"
          type="number"
          min="0"
          class="h-8 w-[130px] text-[13px]"
          placeholder="输入 offset"
          @input="onJumpOffsetInput"
          @focus="jumpFocused = true"
          @blur="jumpFocused = false"
        />
      </label>
      <Button variant="ghost" size="sm" type="button" data-test="btn-jump-offset" :disabled="!jumpValid || st.loading" @click="jumpToOffset">
        <ArrowRightToLine />
        跳转
      </Button>
      <Button variant="default" size="sm" type="button" data-test="btn-query" :disabled="st.loading" @click="runQuery">
        <Search />
        {{ st.loading ? '查询中…' : '查询' }}
      </Button>
      <div class="ml-auto flex items-end gap-2">
        <Button variant="outline" size="sm" type="button" data-test="btn-open-producer" @click="emit('open-producer')">
          <Send />
          生产消息
        </Button>
        <ExportDropdown :disabled="st.messages.length === 0" @export="exportAs" />
      </div>
    </div>

    <div v-if="st.error" class="bg-destructive/10 px-4 py-2 text-[13px] text-destructive" data-test="browse-error">{{ st.error }}</div>

    <div ref="tableWrap" class="msg-table-wrap min-h-0 flex-1 overflow-auto bg-card shadow-glass" data-test="browse-table">
      <table class="msg-table w-full border-collapse text-[13px]">
        <thead>
          <tr>
            <th class="sticky top-0 z-[1] border-b border-border px-3 py-2 text-left" :style="headerStyle">操作</th>
            <th class="sticky top-0 z-[1] border-b border-border px-3 py-2 text-left" :style="headerStyle">Partition</th>
            <th class="sticky top-0 z-[1] border-b border-border px-3 py-2 text-left" :style="headerStyle">Offset</th>
            <th class="sticky top-0 z-[1] border-b border-border px-3 py-2 text-left" :style="headerStyle">Timestamp</th>
            <th class="sticky top-0 z-[1] border-b border-border px-3 py-2 text-left" :style="headerStyle">Key</th>
            <th class="sticky top-0 z-[1] border-b border-border px-3 py-2 text-left" :style="headerStyle">Value</th>
          </tr>
        </thead>
        <tbody>
          <template v-for="(m, index) in st.messages" :key="`${m.partition}:${m.offset}`">
            <tr
              class="browse-row cursor-pointer border-b border-border"
              :class="[isTarget(m) ? 'row-target' : '', index % 2 === 1 ? 'row-even' : '']"
              :style="rowStyle(index, isTarget(m))"
              :data-test="isTarget(m) ? 'target-row' : 'message-row'"
              @click="openDetail(m)"
            >
              <td class="px-3 py-1.5">
                <Button
                  variant="outline"
                  size="sm"
                  type="button"
                  class="h-6 px-2 text-[11px]"
                  data-test="btn-resend"
                  :disabled="resendingKey === `${m.partition}:${m.offset}`"
                  @click.stop="resend(m)"
                >
                  发送
                </Button>
              </td>
              <td class="px-3 py-1.5 tabular-nums">{{ m.partition }}</td>
              <td class="px-3 py-1.5 font-mono tabular-nums">{{ m.offset }}</td>
              <td class="whitespace-nowrap px-3 py-1.5 font-mono tabular-nums">{{ formatTime(m.timestamp) }}</td>
              <td class="max-w-[320px] truncate px-3 py-1.5 font-mono"><span v-if="isEmptyCell(m.key)" class="cell-empty" :style="emptyCellStyle">{{ truncateCell(m.key) }}</span><template v-else>{{ truncateCell(m.key) }}</template></td>
              <td class="max-w-[320px] px-3 py-1.5">
                <div class="flex items-center gap-1">
                  <div class="min-w-0 flex-1 truncate font-mono">
                    <template v-if="viewFor(m).ok"><span v-for="(t, i) in viewFor(m).tokens" :key="i" :class="'tok-' + t.type">{{ t.text }}</span></template>
                    <span v-else-if="isEmptyCell(m.value)" class="cell-empty" :style="emptyCellStyle">{{ truncateCell(m.value) }}</span>
                    <template v-else>{{ truncateCell(m.value) }}</template>
                  </div>
                  <button
                    v-if="viewFor(m).ok"
                    type="button"
                    class="flex-none cursor-pointer rounded p-0.5 text-muted-foreground transition-colors hover:bg-accent/60 hover:text-foreground"
                    data-test="value-toggle"
                    :aria-expanded="isExpanded(m)"
                    title="展开/收起 JSON"
                    @click.stop="toggleValue(m)"
                  >
                    <ChevronDown v-if="isExpanded(m)" class="h-3.5 w-3.5" />
                    <ChevronRight v-else class="h-3.5 w-3.5" />
                  </button>
                </div>
              </td>
            </tr>
            <tr v-if="isExpanded(m)" class="border-b border-border last:border-b-0">
              <td colspan="6" class="bg-muted/30 px-3 py-2">
                <Transition name="value-expand">
                  <pre
                    v-if="isExpanded(m)"
                    class="max-h-[320px] overflow-auto whitespace-pre-wrap break-all rounded-md border border-border bg-card/60 p-2.5 font-mono text-[12px] leading-relaxed text-foreground"
                    data-test="value-expanded"
                  ><span v-for="(t, i) in viewFor(m).tokens" :key="i" :class="'tok-' + t.type">{{ t.text }}</span></pre>
                </Transition>
              </td>
            </tr>
          </template>
          <tr v-if="st.messages.length === 0 && !st.loading">
            <td colspan="6" class="px-3 py-6 text-center text-muted-foreground" data-test="browse-empty">暂无消息</td>
          </tr>
        </tbody>
      </table>
    </div>

    <div class="flex items-center gap-3 border-t border-border bg-muted/50 px-4 py-2">
      <Button
        v-if="st.hasMore"
        variant="ghost"
        size="sm"
        type="button"
        data-test="btn-load-more"
        :disabled="st.loading"
        @click="loadMore"
      >
        <ChevronDown />
        {{ st.loading ? '加载中…' : '加载更多' }}
      </Button>
      <span class="text-xs tabular-nums text-muted-foreground" data-test="message-count">{{ st.messages.length }} 条</span>
    </div>

    <MessageDetailDrawer :message="st.selected" :show="detailOpen" @close="closeDetail" />
  </div>
</template>

<style scoped>
/* 筛选栏卡片化:内边距走卡片内距,底色/边框/圆角由 template :style 消费主题令牌。 */
.filter-bar {
  padding: 12px 16px;
}

/* 消息行:不透明底(--bg-base,不透出光晕),hover 变 --bg-hover,时长/缓动走令牌。 */
.browse-row {
  background: var(--bg-base);
  transition: background-color var(--dur-fast) var(--ease);
}
.browse-row:hover {
  background: var(--bg-hover);
}
/* 斑马纹:偶数行叠极淡白底(不写死色值,直接用 rgb 叠加层语义)。 */
.browse-row.row-even {
  background: color-mix(in srgb, #fff 2%, var(--bg-base));
}
.browse-row.row-even:hover {
  background: var(--bg-hover);
}
/* 选中/定位行:左侧 2px 金色指示条 + hover 面层。 */
.browse-row.row-target,
.browse-row.row-target:hover {
  background: var(--bg-hover);
  box-shadow: inset 2px 0 0 var(--accent-gold);
}

/* (empty) 占位:禁用文字 + 斜体,弱化但不丢可读性。 */
.cell-empty {
  font-style: italic;
  color: var(--text-disabled);
}

/* 筛选栏 label 文案:12px + --text-secondary(对比度 ≥ 4.5:1,消费主题令牌)。 */
.filter-label {
  font-size: 12px;
  line-height: 1.4;
  color: var(--text-secondary);
}

/* 聚焦字段:边框变暖金 + 3px 金光 ring(focus-within 语义,不写死色值)。 */
.filter-field {
  border-radius: var(--ui-radius-control);
  transition: box-shadow var(--dur-fast) var(--ease);
}
.filter-field--focused {
  box-shadow: 0 0 0 3px var(--accent-gold-soft);
}
.filter-field--focused :deep(input[data-slot="input"]) {
  border-color: var(--accent-gold);
}

/* JSON 语法高亮调色板:与 MessageDetailDrawer 同语义,沿用 tokens.css 的
   --json-* 主题变量(无独立语义 token,不写死色值)。 */
.tok-key { color: var(--json-key); }
.tok-string { color: var(--json-string); }
.tok-number { color: var(--json-number); }
.tok-boolean { color: var(--json-boolean); }
.tok-null { color: var(--json-null); }

/* 折叠区 height/opacity 过渡:height 走 max-height(cap),opacity 同步淡入淡出,
   时长/缓动走设计令牌。 */
.value-expand-enter-active,
.value-expand-leave-active {
  transition:
    max-height var(--ui-dur) var(--ui-ease),
    opacity var(--ui-dur) var(--ui-ease);
}
.value-expand-enter-from,
.value-expand-leave-to {
  max-height: 0;
  opacity: 0;
}
.value-expand-enter-to,
.value-expand-leave-from {
  max-height: 360px;
  opacity: 1;
}

/* —— starry-flow 暗色主题精修(星夜流心):只消费主题令牌/既定 rgba 配方,
   作用域 :is([data-theme="starry-flow"], [data-skin="meteor"]) 保证其他主题走上面的基础规则。 —— */

/* 表头:把 inline var 钩子 --msg-head-bg 赋值为更实的深蓝面层,吸顶时下方内容
   不透字;叠加 backdrop blur 让夜空柔化透出。th 非 fixed 弹层祖先,可安全加 blur。 */
:is([data-theme="starry-flow"], [data-skin="meteor"]) .msg-table thead th {
  --msg-head-bg: rgb(20 26 58 / 0.75);
  backdrop-filter: blur(16px);
  -webkit-backdrop-filter: blur(16px);
}

/* 行 hover:改带蓝调的面层(比纯白更融入星空),过渡走 120ms(--ui-dur-fast)+ --ease。
   行底色由 inline :style(rowStyle)下发,!important 仅用于让 hover 态能越过 inline
   background 生效;target 行保持金色指示条语义,不参与蓝调 hover。 */
:is([data-theme="starry-flow"], [data-skin="meteor"]) .browse-row:not(.row-target):hover {
  background: rgb(124 156 255 / 0.08) !important;
  transition: background-color var(--ui-dur-fast) var(--ease) !important;
}

/* 斑马纹:偶数行叠极淡白底。 */
:is([data-theme="starry-flow"], [data-skin="meteor"]) .browse-row.row-even {
  background: rgb(255 255 255 / 0.03) !important;
}

/* 表格容器:圆角玻璃卡片 + 玻璃边框 + 静息阴影,与星空卡片体系一致。 */
:is([data-theme="starry-flow"], [data-skin="meteor"]) .msg-table-wrap {
  border-radius: var(--ui-radius-card);
  border: 1px solid rgb(255 255 255 / 0.1);
  box-shadow: var(--ui-shadow-rest);
}
</style>
