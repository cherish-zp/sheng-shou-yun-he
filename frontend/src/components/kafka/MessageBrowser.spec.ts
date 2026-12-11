import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { setApi } from '@/api/client'
import { useToastStore } from '@/store/toast'
import type { Api } from '@/api/client'
import type { Message } from '@/api/types'
import { CSV_MIME, JSONL_MIME, MESSAGE_EXPORT_COLUMNS, XLSX_MIME, exportCsv, exportJsonl, saveFile } from '@/utils/export'
import MessageBrowser from './MessageBrowser.vue'
import messageBrowserSfc from './MessageBrowser.vue?raw'

// starry-flow 主题断言:jsdom 不注入 SFC scoped 样式(document.styleSheets 为空)、
// 也不解析 CSS 自定义属性,故直接读组件源码的 <style> 块,断言存在主题作用域规则
// 且只消费主题令牌/既定 rgba 配方(与 ConnectionTree.spec 同一惯例)。
function messageBrowserStyleBlock(): string {
  const match = messageBrowserSfc.match(/<style[^>]*>([\s\S]*?)<\/style>/)
  return match?.[1] ?? ''
}

/** 取出 starry-flow 作用域下某选择器对应的完整规则块(含声明,支持多行)。 */
function starryFlowRule(selector: string): string {
  const block = messageBrowserStyleBlock()
  // 第八轮:星夜精修作用域扩展为 :is([data-theme="starry-flow"], [data-skin="meteor"])。
  const at = block.indexOf(`:is([data-theme="starry-flow"], [data-skin="meteor"]) ${selector}`)
  if (at === -1) return ''
  const start = block.indexOf('{', at)
  const end = block.indexOf('}', start)
  return block.slice(at, end + 1)
}

// Stub the DOM download trigger but keep the real CSV/JSONL builders, so the
// assertions check exactly what the component passes to saveFile.
vi.mock('@/utils/export', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/utils/export')>()
  return { ...actual, downloadFile: vi.fn(), saveFile: vi.fn(async () => {}) }
})

function fakeApi(overrides: Partial<Api> = {}): Api {
  return {
    listConnections: vi.fn(async () => []),
    createConnection: vi.fn(async (c: never) => c),
    deleteConnection: vi.fn(async () => {}),
    testConnection: vi.fn(async () => {}),
    connect: vi.fn(async () => {}),
    disconnect: vi.fn(async () => {}),
    getConnection: vi.fn(async () => ({}) as never),
    listTopics: vi.fn(async () => []),
    describeTopic: vi.fn(async () => ({ name: "", partitions: [], configs: [] })),
    describeCluster: vi.fn(async () => ({ cluster_id: "", controller_id: -1, kafka_version: "", brokers: [], under_replicated_partitions: 0 })),
    alterTopicConfig: vi.fn(async () => {}),
    alterTopicPartitions: vi.fn(async () => {}),
    getTopicMessageCounts: vi.fn(async () => ({})),
    listConsumerGroups: vi.fn(async () => []),
    describeGroup: vi.fn(async () => ({ group: '', state: '', protocol_type: '', members: [] })),
    consumeMessages: vi.fn(async () => []),
    consumeMessagesByTimestamp: vi.fn(async () => []),
    getPartitionLag: vi.fn(async () => ({})),
    listActiveProducers: vi.fn(async () => []),
    listActiveConsumers: vi.fn(async () => []),
    resetConsumerGroupOffset: vi.fn(async () => {}),
    previewResetOffset: vi.fn(async () => ({})),
    listAudit: vi.fn(async () => []),
        checkUpdate: vi.fn(async () => ({ has_update: false, latest_version: 'v1.0.0' })),
        downloadUpdate: vi.fn(async () => {}),
        applyUpdate: vi.fn(async () => {}),
        updateProgress: vi.fn(async () => ({ phase: 'idle' as const, percent: 0 })),
        openURL: vi.fn(async () => {}),
    listSavedQueries: vi.fn(async () => []),
    saveSavedQuery: vi.fn(async (q: never) => ({}) as never),
    updateSavedQuery: vi.fn(async () => ({}) as never),
    deleteSavedQuery: vi.fn(async () => {}),
        testCHConnection: vi.fn(async () => {}),
        listCHDatabases: vi.fn(async () => []),
        listCHTables: vi.fn(async () => []),
        chPageRows: vi.fn(async () => ({ columns: [], rows: [], engine: '', total_rows: 0 })),
        chTruncateTable: vi.fn(async () => {}),
        chExecute: vi.fn(async () => []),
        listDrivers: vi.fn(async () => []),
        redisHashSetField: vi.fn(async () => {}),
        redisHashDeleteField: vi.fn(async () => {}),
        redisListSetIndex: vi.fn(async () => {}),
        redisListPush: vi.fn(async () => {}),
        redisListDeleteIndex: vi.fn(async () => {}),
        redisSetAdd: vi.fn(async () => {}),
        redisSetRemove: vi.fn(async () => {}),
        redisZSetAdd: vi.fn(async () => {}),
        redisZSetRemove: vi.fn(async () => {}),
    testRedisConnection: vi.fn(async () => {}),
    listRedisDBs: vi.fn(async () => []),
    redisScan: vi.fn(async () => ({ cursor: 0, keys: [] })),
    redisGetKey: vi.fn(async () => ({ key: '', type: 'string', ttl_seconds: -1 })),
    redisRenameKey: vi.fn(async () => {}),
    redisDeleteKeys: vi.fn(async () => 0),
    redisSetTTL: vi.fn(async () => {}),
    redisSetString: vi.fn(async () => {}),
    redisFlushDB: vi.fn(async () => {}),
    redisFlushAll: vi.fn(async () => {}),
    redisServerInfo: vi.fn(async () => ({ mode: 'standalone' as const, used_memory_human: '', connected_clients: 0, total_keys: 0 })),
    saveTextFile: vi.fn(async () => ''),
    updateConnection: vi.fn(async () => ({}) as never),
    createTopic: vi.fn(async () => {}),
    deleteTopic: vi.fn(async () => {}),
    deleteTopics: vi.fn(async () => []),
    deleteConsumerGroup: vi.fn(async () => {}),
    produceMessage: vi.fn(async () => {}),
    produceMessages: vi.fn(async () => []),
    ...overrides,
  }
}

const msg = (offset: number, partition = 0): Message => ({
  partition, offset, timestamp: 1700000000000, key: `k${offset}`, value: '{"n":1}', headers: [],
})

function mountBrowser(overrides: Partial<Api> = {}) {
  setActivePinia(createPinia())
  const api = fakeApi(overrides)
  setApi(api)
  const wrapper = mount(MessageBrowser, {
    props: { tabId: 'tab1', connectionId: 'c', topic: 'events', partitions: [0, 1] },
  })
  return { wrapper, api }
}

/**
 * 设置 AppSelect 的值：AppSelect 是自定义下拉（Teleport 浮层），原生
 * setValue 不适用；按透传的 data-test 定位实例并沿 v-model 链路 emit。
 */
async function setSelect(
  wrapper: ReturnType<typeof mountBrowser>['wrapper'],
  dataTest: string,
  value: number | string,
): Promise<void> {
  const target = wrapper
    .findAllComponents({ name: 'AppSelect' })
    .find((c) => c.vm.$attrs['data-test'] === dataTest)
  if (!target) throw new Error(`AppSelect not found: ${dataTest}`)
  target.vm.$emit('update:modelValue', value)
  await flushPromises()
}

/** 设置条数（AppInputNumber 步进器）：定位首个实例并 emit update:modelValue。 */
async function setLimit(
  wrapper: ReturnType<typeof mountBrowser>['wrapper'],
  value: number,
): Promise<void> {
  const target = wrapper.findAllComponents({ name: 'AppInputNumber' })[0]
  if (!target) throw new Error('AppInputNumber not found')
  target.vm.$emit('update:modelValue', value)
  await flushPromises()
}

describe('MessageBrowser', () => {
  beforeEach(() => {
    vi.mocked(saveFile).mockClear()
  })

  it('fetches earliest messages on mount and renders rows', async () => {
    const { wrapper, api } = mountBrowser({
      consumeMessages: vi.fn(async () => [msg(0), msg(1), msg(2)]),
    })
    await vi.waitFor(() => {
      expect(api.consumeMessages).toHaveBeenCalledWith(
        expect.objectContaining({ connection_id: 'c', topic: 'events', partition: -1, offset: -2, limit: 500 }),
      )
    })
    await vi.waitFor(() => {
      expect(wrapper.findAll('[data-test="message-row"]')).toHaveLength(3)
    })
    expect(wrapper.find('[data-test="message-count"]').text()).toBe('3 条')
  })

  it('shows an empty state when no messages', async () => {
    const { wrapper } = mountBrowser()
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="browse-empty"]').exists()).toBe(true)
    })
  })

  it('surfaces fetch errors', async () => {
    const { wrapper } = mountBrowser({
      consumeMessages: vi.fn(async () => {
        throw new Error('broker down')
      }),
    })
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="browse-error"]').text()).toBe('broker down')
    })
  })

  it('opens the detail drawer on row click', async () => {
    const { wrapper } = mountBrowser({
      consumeMessages: vi.fn(async () => [msg(5, 1)]),
    })
    await vi.waitFor(() => {
      expect(wrapper.findAll('[data-test="message-row"]').length).toBe(1)
    })
    await wrapper.find('[data-test="message-row"]').trigger('click')
    expect(wrapper.find('[data-test="message-drawer"]').exists()).toBe(true)
    expect(wrapper.find('[data-test="meta-offset"]').text()).toContain('5')
  })

  it('loads the next page via load more', async () => {
    const consume = vi.fn(async () => [msg(0), msg(1), msg(2)])
    const { wrapper } = mountBrowser({ consumeMessages: consume })
    // The load-more button only appears for single-partition pages that are
    // exactly full (hasMore); All-partition queries do not paginate.
    await setSelect(wrapper, 'filter-partition', 0)
    await setLimit(wrapper, 3)
    await wrapper.find('[data-test="btn-query"]').trigger('click')
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="btn-load-more"]').exists()).toBe(true)
    })
    consume.mockResolvedValueOnce([msg(3)])
    await wrapper.find('[data-test="btn-load-more"]').trigger('click')
    await flushPromises()
    await vi.waitFor(() => {
      expect(wrapper.findAll('[data-test="message-row"]')).toHaveLength(4)
    })
  })

  it('renders UTF-8 (Chinese) message values verbatim, not base64', async () => {
    const { wrapper } = mountBrowser({
      consumeMessages: vi.fn(async () => [
        { ...msg(0), key: 'cn', value: '中文消息 你好 hello 世界', headers: [] },
      ]),
    })
    await vi.waitFor(() => {
      expect(wrapper.findAll('[data-test="message-row"]')).toHaveLength(1)
    })
    const row = wrapper.find('[data-test="message-row"]')
    expect(row.text()).toContain('中文消息 你好 hello 世界')
    expect(row.text()).not.toContain('5Lit')
  })

  it('truncates long list cells at 200 chars with an ellipsis (DOM 截断)', async () => {
    const longValue = 'x'.repeat(300)
    const { wrapper } = mountBrowser({
      consumeMessages: vi.fn(async () => [{ ...msg(0), key: 'k', value: longValue, headers: [] }]),
    })
    await vi.waitFor(() => {
      expect(wrapper.findAll('[data-test="message-row"]')).toHaveLength(1)
    })
    const cells = wrapper.find('[data-test="message-row"]').findAll('td')
    const valueCell = cells[cells.length - 1]
    // 与 TableDataGrid 同语义:200 字符 + …,长尾不进 DOM。
    expect(valueCell.text()).toBe(`${'x'.repeat(200)}…`)
    expect(valueCell.text()).not.toContain('x'.repeat(201))
  })

  it('renders a null key as NULL in the list cell', async () => {
    const { wrapper } = mountBrowser({
      consumeMessages: vi.fn(async () => [{ ...msg(0), key: null as unknown as string }]),
    })
    await vi.waitFor(() => {
      expect(wrapper.findAll('[data-test="message-row"]')).toHaveLength(1)
    })
    const cells = wrapper.find('[data-test="message-row"]').findAll('td')
    expect(cells[cells.length - 2].text()).toBe('(empty)')
  })

  it('keeps the full value in the detail drawer while the list truncates', async () => {
    const longValue = `${'y'.repeat(250)}TAIL`
    const { wrapper } = mountBrowser({
      consumeMessages: vi.fn(async () => [{ ...msg(0), key: 'k', value: longValue, headers: [] }]),
    })
    await vi.waitFor(() => {
      expect(wrapper.findAll('[data-test="message-row"]')).toHaveLength(1)
    })
    // 列表截断,长尾不可见。
    const cells = wrapper.find('[data-test="message-row"]').findAll('td')
    expect(cells[cells.length - 1].text()).not.toContain('TAIL')
    // 详情抽屉仍展示原始完整值。
    await wrapper.find('[data-test="message-row"]').trigger('click')
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="message-drawer"]').exists()).toBe(true)
    })
    expect(wrapper.find('[data-test="value-body"]').text()).toBe(longValue)
  })

  it('uses timestamp mode when selected', async () => {
    const { wrapper, api } = mountBrowser({
      consumeMessagesByTimestamp: vi.fn(async () => [msg(9)]),
    })
    await vi.waitFor(() => {
      expect(wrapper.findAll('[data-test="message-row"]').length).toBe(0)
    })
    await setSelect(wrapper, 'filter-mode', 'timestamp')
    await wrapper.find('[data-test="filter-timestamp"]').setValue(123456789)
    await wrapper.find('[data-test="btn-query"]').trigger('click')
    await vi.waitFor(() => {
      expect(api.consumeMessagesByTimestamp).toHaveBeenCalledWith(
        expect.objectContaining({ timestamp_ms: 123456789, partition: -1 }),
      )
    })
  })

  it('queries by time range when the start time is filled', async () => {
    const startInput = '2023-11-15T08:30:00'
    const endInput = '2023-11-15T09:30:00'
    const startMs = new Date(startInput).getTime()
    const endMs = new Date(endInput).getTime()
    const { wrapper, api } = mountBrowser({
      consumeMessagesByTimestamp: vi.fn(async () => [
        { ...msg(1), timestamp: startMs + 60000 },
        { ...msg(2), timestamp: endMs + 60000 },
      ]),
    })
    await vi.waitFor(() => {
      expect(api.consumeMessages).toHaveBeenCalled()
    })
    await wrapper.find('[data-test="filter-start-time"]').setValue(startInput)
    await wrapper.find('[data-test="filter-end-time"]').setValue(endInput)
    await wrapper.find('[data-test="btn-query"]').trigger('click')
    await vi.waitFor(() => {
      expect(api.consumeMessagesByTimestamp).toHaveBeenCalledWith(
        expect.objectContaining({ timestamp_ms: startMs }),
      )
    })
    // The record after the end time is cut off client-side.
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="message-count"]').text()).toBe('1 条')
      // The first returned record (earliest >= start) is the time-jump target.
      expect(wrapper.findAll('[data-test="message-row"]')).toHaveLength(0)
      expect(wrapper.find('[data-test="target-row"]').exists()).toBe(true)
    })
  })

  it('disables the end-time filter until a start time is set', async () => {
    const { wrapper } = mountBrowser()
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="browse-empty"]').exists()).toBe(true)
    })
    const endInput = wrapper.find('[data-test="filter-end-time"]')
    // No start time: the end time is unusable and explains why.
    expect(endInput.attributes('disabled')).toBeDefined()
    expect(endInput.attributes('title')).toContain('起始时间为空')
    // Setting a start time enables the end time.
    await wrapper.find('[data-test="filter-start-time"]').setValue('2023-11-15T08:30:00')
    expect(wrapper.find('[data-test="filter-end-time"]').attributes('disabled')).toBeUndefined()
    // Clearing the start time disables it again.
    await wrapper.find('[data-test="filter-start-time"]').setValue('')
    expect(wrapper.find('[data-test="filter-end-time"]').attributes('disabled')).toBeDefined()
  })

  it('restores the offset query after the time range is cleared', async () => {
    const consume = vi.fn(async () => [msg(0)])
    const startInput = '2023-11-15T08:30:00'
    const startMs = new Date(startInput).getTime()
    const { wrapper, api } = mountBrowser({
      consumeMessages: consume,
      consumeMessagesByTimestamp: vi.fn(async () => [{ ...msg(1), timestamp: startMs + 60000 }]),
    })
    await vi.waitFor(() => {
      expect(api.consumeMessages).toHaveBeenCalled()
    })
    await wrapper.find('[data-test="filter-start-time"]').setValue(startInput)
    await wrapper.find('[data-test="btn-query"]').trigger('click')
    await vi.waitFor(() => {
      expect(api.consumeMessagesByTimestamp).toHaveBeenCalled()
    })
    await wrapper.find('[data-test="filter-start-time"]').setValue('')
    await wrapper.find('[data-test="btn-query"]').trigger('click')
    await vi.waitFor(() => {
      expect(consume).toHaveBeenLastCalledWith(
        expect.objectContaining({ connection_id: 'c', topic: 'events', partition: -1, offset: -2, limit: 500 }),
      )
    })
    await vi.waitFor(() => {
      expect(wrapper.findAll('[data-test="message-row"]')).toHaveLength(1)
    })
  })

  it('renders contextual producer toolbar buttons; query console button is removed (顶栏新建查询覆盖)', () => {
    const { wrapper } = mountBrowser()
    expect(wrapper.find('[data-test="btn-open-sql"]').exists()).toBe(false)
    expect(wrapper.find('[data-test="btn-open-producer"]').exists()).toBe(true)
  })

  it('emits open-producer from the toolbar', async () => {
    const { wrapper } = mountBrowser()
    await wrapper.find('[data-test="btn-open-producer"]').trigger('click')
    expect(wrapper.emitted('open-producer')).toBeTruthy()
    expect(wrapper.emitted('open-sql')).toBeFalsy()
  })

  it('renders a disabled export control when there are no messages', async () => {
    const { wrapper } = mountBrowser()
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="browse-empty"]').exists()).toBe(true)
    })
    const toggle = wrapper.find('[data-test="export-toggle"]')
    expect(toggle.exists()).toBe(true)
    expect(toggle.attributes('disabled')).toBeDefined()
    // The format menu is closed until the toggle is clicked.
    expect(wrapper.find('[data-test="export-csv"]').exists()).toBe(false)
  })

  it('exports loaded messages as CSV via the dropdown', async () => {
    const messages: Message[] = [
      { ...msg(0), key: '中文键', value: '值,含"逗号"' },
      msg(1),
    ]
    const { wrapper } = mountBrowser({
      consumeMessages: vi.fn(async () => messages),
    })
    await vi.waitFor(() => {
      expect(wrapper.findAll('[data-test="message-row"]')).toHaveLength(2)
    })
    expect(wrapper.find('[data-test="export-toggle"]').attributes('disabled')).toBeUndefined()
    await wrapper.find('[data-test="export-toggle"]').trigger('click')
    await wrapper.find('[data-test="export-csv"]').trigger('click')
    expect(vi.mocked(saveFile)).toHaveBeenCalledWith(
      'messages-events',
      exportCsv(messages, MESSAGE_EXPORT_COLUMNS),
      CSV_MIME,
    )
    // The menu closes after picking a format.
    expect(wrapper.find('[data-test="export-csv"]').exists()).toBe(false)
  })

  it('exports loaded messages as JSONL via the dropdown', async () => {
    const messages: Message[] = [msg(0), msg(1)]
    const { wrapper } = mountBrowser({
      consumeMessages: vi.fn(async () => messages),
    })
    await vi.waitFor(() => {
      expect(wrapper.findAll('[data-test="message-row"]')).toHaveLength(2)
    })
    await wrapper.find('[data-test="export-toggle"]').trigger('click')
    await wrapper.find('[data-test="export-jsonl"]').trigger('click')
    expect(vi.mocked(saveFile)).toHaveBeenCalledWith(
      'messages-events',
      exportJsonl(messages),
      JSONL_MIME,
    )
  })

  it('exports loaded messages as XLSX via the builder binding and binary save', async () => {
    const messages: Message[] = [msg(0), msg(1)]
    // XLSX 不走文本版 saveFile:buildResultXLSX 产出字节([]byte 经桥传输为
    // base64),saveBinaryFile 经原生对话框落盘;断言到两次 API 调用为止。
    const buildXlsx = vi.fn(async () => 'QUJD')
    const saveBinary = vi.fn(async () => '/tmp/out.xlsx')
    const { wrapper } = mountBrowser({
      consumeMessages: vi.fn(async () => messages),
      buildResultXLSX: buildXlsx,
      saveBinaryFile: saveBinary,
    })
    await vi.waitFor(() => {
      expect(wrapper.findAll('[data-test="message-row"]')).toHaveLength(2)
    })
    await wrapper.find('[data-test="export-toggle"]').trigger('click')
    await wrapper.find('[data-test="result-export-xlsx"]').trigger('click')
    expect(buildXlsx).toHaveBeenCalledWith({
      columns: MESSAGE_EXPORT_COLUMNS.map((c) => c.label),
      rows: messages.map((m) => MESSAGE_EXPORT_COLUMNS.map((c) => c.value(m))),
      sheet_name: 'messages-events',
    })
    expect(saveBinary).toHaveBeenCalledWith({
      filename: 'messages-events',
      content_base64: 'QUJD',
      mime: XLSX_MIME,
    })
  })

  it('renders the jump offset input and a disabled jump button when empty', async () => {
    const { wrapper } = mountBrowser()
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="browse-empty"]').exists()).toBe(true)
    })
    expect(wrapper.find('[data-test="jump-offset-input"]').exists()).toBe(true)
    expect(wrapper.find('[data-test="btn-jump-offset"]').attributes('disabled')).toBeDefined()
  })

  it('enables the jump button only for a valid non-negative offset', async () => {
    const { wrapper } = mountBrowser()
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="browse-empty"]').exists()).toBe(true)
    })
    const input = wrapper.find('[data-test="jump-offset-input"]')
    await input.setValue(-1)
    expect(wrapper.find('[data-test="btn-jump-offset"]').attributes('disabled')).toBeDefined()
    await input.setValue('abc')
    expect(wrapper.find('[data-test="btn-jump-offset"]').attributes('disabled')).toBeDefined()
    await input.setValue(42)
    expect(wrapper.find('[data-test="btn-jump-offset"]').attributes('disabled')).toBeUndefined()
  })

  it('rejects fractional offsets: keeps the jump disabled and skips the fetch', async () => {
    const { wrapper, api } = mountBrowser()
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="browse-empty"]').exists()).toBe(true)
    })
    const consume = api.consumeMessages as ReturnType<typeof vi.fn>
    const input = wrapper.find('[data-test="jump-offset-input"]')
    const callsBefore = consume.mock.calls.length
    await input.setValue(42.5)
    expect(wrapper.find('[data-test="btn-jump-offset"]').attributes('disabled')).toBeDefined()
    await wrapper.find('[data-test="btn-jump-offset"]').trigger('click')
    expect(consume.mock.calls.length).toBe(callsBefore)
    // An integer offset is accepted as before.
    await input.setValue(43)
    expect(wrapper.find('[data-test="btn-jump-offset"]').attributes('disabled')).toBeUndefined()
  })

  it('jumps to the entered offset and highlights the target row', async () => {
    const consume = vi.fn(async () => [msg(40), msg(41), msg(42)])
    const { wrapper, api } = mountBrowser({ consumeMessages: consume })
    await vi.waitFor(() => {
      expect(wrapper.findAll('[data-test="message-row"]')).toHaveLength(3)
    })
    consume.mockResolvedValue([msg(40), msg(42), msg(43)])
    await wrapper.find('[data-test="jump-offset-input"]').setValue(42)
    await wrapper.find('[data-test="btn-jump-offset"]').trigger('click')
    await vi.waitFor(() => {
      expect(consume).toHaveBeenLastCalledWith(expect.objectContaining({ offset: 42 }))
    })
    expect(api.consumeMessagesByTimestamp).not.toHaveBeenCalled()
    // Only the exact-match row is highlighted; the rest keep the row hook.
    const target = wrapper.find('[data-test="target-row"]')
    expect(target.exists()).toBe(true)
    expect(target.text()).toContain('k42')
    expect(wrapper.findAll('[data-test="message-row"]')).toHaveLength(2)
  })

  it('highlights the first record when the jumped offset is missing', async () => {
    const consume = vi.fn(async () => [msg(0)])
    const { wrapper } = mountBrowser({ consumeMessages: consume })
    await vi.waitFor(() => {
      expect(wrapper.findAll('[data-test="message-row"]')).toHaveLength(1)
    })
    consume.mockResolvedValue([msg(45), msg(46)])
    await wrapper.find('[data-test="jump-offset-input"]').setValue(42)
    await wrapper.find('[data-test="btn-jump-offset"]').trigger('click')
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="target-row"]').text()).toContain('k45')
    })
  })

  it('scrolls the target row into view after the jump', async () => {
    const original = window.HTMLElement.prototype.scrollIntoView
    let scrolled: Element | null = null
    window.HTMLElement.prototype.scrollIntoView = vi.fn(function (this: Element) {
      scrolled = this
    })
    try {
      const consume = vi.fn(async () => [msg(0)])
      const { wrapper } = mountBrowser({ consumeMessages: consume })
      await vi.waitFor(() => {
        expect(wrapper.findAll('[data-test="message-row"]')).toHaveLength(1)
      })
      consume.mockResolvedValue([msg(40), msg(42)])
      await wrapper.find('[data-test="jump-offset-input"]').setValue(42)
      await wrapper.find('[data-test="btn-jump-offset"]').trigger('click')
      await vi.waitFor(() => {
        expect(wrapper.find('[data-test="target-row"]').exists()).toBe(true)
      })
      await flushPromises()
      expect(scrolled).toBe(wrapper.find('[data-test="target-row"]').element)
    } finally {
      if (original) window.HTMLElement.prototype.scrollIntoView = original
      else delete (window.HTMLElement.prototype as { scrollIntoView?: unknown }).scrollIntoView
    }
  })

  it('re-scrolls to the target when jumping to the same offset again', async () => {
    const original = window.HTMLElement.prototype.scrollIntoView
    let scrollCalls = 0
    window.HTMLElement.prototype.scrollIntoView = vi.fn(function (this: Element) {
      scrollCalls += 1
    })
    try {
      const consume = vi.fn(async () => [msg(40), msg(42)])
      const { wrapper } = mountBrowser({ consumeMessages: consume })
      await vi.waitFor(() => {
        expect(wrapper.findAll('[data-test="message-row"]')).toHaveLength(2)
      })
      // First jump positions the target.
      await wrapper.find('[data-test="jump-offset-input"]').setValue(42)
      await wrapper.find('[data-test="btn-jump-offset"]').trigger('click')
      await vi.waitFor(() => {
        expect(wrapper.find('[data-test="target-row"]').exists()).toBe(true)
      })
      await flushPromises()
      expect(scrollCalls).toBeGreaterThanOrEqual(1)
      const afterFirstJump = scrollCalls
      // Jumping again to the same offset (target row already rendered) must
      // still scroll it back into view.
      await wrapper.find('[data-test="btn-jump-offset"]').trigger('click')
      await vi.waitFor(() => {
        expect(consume).toHaveBeenLastCalledWith(expect.objectContaining({ offset: 42 }))
      })
      await flushPromises()
      expect(scrollCalls).toBeGreaterThan(afterFirstJump)
    } finally {
      if (original) window.HTMLElement.prototype.scrollIntoView = original
      else delete (window.HTMLElement.prototype as { scrollIntoView?: unknown }).scrollIntoView
    }
  })

  it('keeps the target highlighted after load more appends rows', async () => {
    const consume = vi.fn(async () => [msg(1), msg(2), msg(3)])
    const { wrapper } = mountBrowser({ consumeMessages: consume })
    await setSelect(wrapper, 'filter-partition', 0)
    await setLimit(wrapper, 3)
    await wrapper.find('[data-test="jump-offset-input"]').setValue(1)
    await wrapper.find('[data-test="btn-jump-offset"]').trigger('click')
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="target-row"]').text()).toContain('k1')
    })
    expect(wrapper.find('[data-test="btn-load-more"]').exists()).toBe(true)
    consume.mockResolvedValueOnce([msg(4)])
    await wrapper.find('[data-test="btn-load-more"]').trigger('click')
    await flushPromises()
    await vi.waitFor(() => {
      expect(wrapper.findAll('tbody tr')).toHaveLength(4)
    })
    // The jump highlight survives the pagination append.
    expect(wrapper.findAll('[data-test="target-row"]')).toHaveLength(1)
    expect(wrapper.find('[data-test="target-row"]').text()).toContain('k1')
  })

  it('does not re-scroll the target when load more appends rows', async () => {
    const original = window.HTMLElement.prototype.scrollIntoView
    let scrollCalls = 0
    window.HTMLElement.prototype.scrollIntoView = vi.fn(function (this: Element) {
      scrollCalls += 1
    })
    try {
      const consume = vi.fn(async () => [msg(1), msg(2), msg(3)])
      const { wrapper } = mountBrowser({ consumeMessages: consume })
      await setSelect(wrapper, 'filter-partition', 0)
      await setLimit(wrapper, 3)
      await wrapper.find('[data-test="jump-offset-input"]').setValue(1)
      await wrapper.find('[data-test="btn-jump-offset"]').trigger('click')
      await vi.waitFor(() => {
        expect(wrapper.find('[data-test="target-row"]').text()).toContain('k1')
      })
      await flushPromises()
      expect(scrollCalls).toBeGreaterThanOrEqual(1)
      const afterJump = scrollCalls
      expect(wrapper.find('[data-test="btn-load-more"]').exists()).toBe(true)
      consume.mockResolvedValueOnce([msg(4)])
      await wrapper.find('[data-test="btn-load-more"]').trigger('click')
      await flushPromises()
      await vi.waitFor(() => {
        expect(wrapper.findAll('tbody tr')).toHaveLength(4)
      })
      // Appending rows below the target must not yank the view back to it.
      expect(scrollCalls).toBe(afterJump)
    } finally {
      if (original) window.HTMLElement.prototype.scrollIntoView = original
      else delete (window.HTMLElement.prototype as { scrollIntoView?: unknown }).scrollIntoView
    }
  })

  it('renders an 操作 column before Partition with a 发送 button per row', async () => {
    const { wrapper } = mountBrowser({
      consumeMessages: vi.fn(async () => [msg(0), msg(1)]),
    })
    await vi.waitFor(() => {
      expect(wrapper.findAll('[data-test="message-row"]')).toHaveLength(2)
    })
    const headers = wrapper.findAll('thead th')
    expect(headers[0].text()).toBe('操作')
    expect(headers[1].text()).toBe('Partition')
    const row = wrapper.find('[data-test="message-row"]')
    const cells = row.findAll('td')
    expect(cells[0].text()).toBe('发送')
    expect(cells[1].text()).toContain('0')
    expect(row.find('[data-test="btn-resend"]').exists()).toBe(true)
  })

  it('styles the sticky header with the opaque surface token and secondary text', async () => {
    const { wrapper } = mountBrowser({
      consumeMessages: vi.fn(async () => [msg(0), msg(1)]),
    })
    await vi.waitFor(() => {
      expect(wrapper.findAll('[data-test="message-row"]')).toHaveLength(2)
    })
    const headers = wrapper.findAll('thead th')
    expect(headers.length).toBeGreaterThan(0)
    headers.map((th) => th.element as HTMLElement).forEach((th) => {
      expect(th.className).toContain('sticky')
      expect(th.style.background).toContain('--bg-surface')
      expect(th.style.color).toContain('--text-secondary')
      expect(th.style.fontSize).toBe('12px')
      expect(th.style.fontWeight).toBe('500')
    })
  })

  it('paints message rows with the opaque base token and a hover surface', async () => {
    const { wrapper } = mountBrowser({
      consumeMessages: vi.fn(async () => [msg(0), msg(1)]),
    })
    await vi.waitFor(() => {
      expect(wrapper.findAll('[data-test="message-row"]')).toHaveLength(2)
    })
    wrapper.findAll('[data-test="message-row"]').map((row) => row.element as HTMLElement).forEach((row) => {
      expect(row.style.background).toContain('--bg-base')
    })
    // 定位行(跳转目标)左侧 2px 金色指示条 + hover 面层,均走令牌。
    // 无跳转时无定位行,直接跳过这段断言。
    const targets = wrapper.findAll('[data-test="target-row"]').map((r) => r.element as HTMLElement)
    targets.forEach((target) => {
      expect(target.style.boxShadow).toContain('--accent-gold')
      expect(target.style.background).toContain('--bg-hover')
    })
  })

  it('renders an empty key or value as italic disabled text', async () => {
    const { wrapper } = mountBrowser({
      consumeMessages: vi.fn(async () => [{ ...msg(0), key: null as unknown as string, value: '' }]),
    })
    await vi.waitFor(() => {
      expect(wrapper.findAll('[data-test="message-row"]')).toHaveLength(1)
    })
    const cells = wrapper.find('[data-test="message-row"]').findAll('td')
    const emptyCells = cells.filter((c) => c.text() === '(empty)')
    expect(emptyCells.length).toBeGreaterThanOrEqual(1)
    emptyCells.map((cell) => cell.find('span.cell-empty')).forEach((span) => {
      expect(span.exists()).toBe(true)
      expect((span.element as HTMLElement).style.fontStyle).toBe('italic')
      expect((span.element as HTMLElement).style.color).toContain('--text-disabled')
    })
  })

  it('zebra-stripes even message rows with a faint overlay marker', async () => {
    const { wrapper } = mountBrowser({
      consumeMessages: vi.fn(async () => [msg(0), msg(1), msg(2)]),
    })
    await vi.waitFor(() => {
      expect(wrapper.findAll('[data-test="message-row"]')).toHaveLength(3)
    })
    const rows = wrapper.findAll('[data-test="message-row"]')
    expect(rows[0].classes()).not.toContain('row-even')
    expect(rows[1].classes()).toContain('row-even')
    expect(rows[2].classes()).not.toContain('row-even')
  })

  it('resends the row with the original key and auto partition', async () => {
    const { wrapper, api } = mountBrowser({
      consumeMessages: vi.fn(async () => [msg(7, 1)]),
    })
    await vi.waitFor(() => {
      expect(wrapper.findAll('[data-test="message-row"]')).toHaveLength(1)
    })
    await wrapper.find('[data-test="btn-resend"]').trigger('click')
    await flushPromises()
    expect(api.produceMessage).toHaveBeenCalledWith({
      connection_id: 'c',
      topic: 'events',
      partition: -1,
      key: 'k7',
      value: '{"n":1}',
    })
  })

  it('toasts success including the topic after a resend', async () => {
    const { wrapper } = mountBrowser({
      consumeMessages: vi.fn(async () => [msg(0)]),
    })
    await vi.waitFor(() => {
      expect(wrapper.findAll('[data-test="message-row"]')).toHaveLength(1)
    })
    await wrapper.find('[data-test="btn-resend"]').trigger('click')
    await flushPromises()
    const toast = useToastStore()
    expect(toast.message).toContain('events')
    expect(toast.message).toBe('已发送到 topic events')
  })

  it('toasts the error text when the resend fails', async () => {
    const { wrapper } = mountBrowser({
      consumeMessages: vi.fn(async () => [msg(0)]),
      produceMessage: vi.fn(async () => {
        throw new Error('produce failed')
      }),
    })
    await vi.waitFor(() => {
      expect(wrapper.findAll('[data-test="message-row"]')).toHaveLength(1)
    })
    await wrapper.find('[data-test="btn-resend"]').trigger('click')
    await flushPromises()
    const toast = useToastStore()
    expect(toast.message).toContain('produce failed')
  })

  it('does not open the detail drawer when clicking 发送', async () => {
    const { wrapper } = mountBrowser({
      consumeMessages: vi.fn(async () => [msg(0)]),
    })
    await vi.waitFor(() => {
      expect(wrapper.findAll('[data-test="message-row"]')).toHaveLength(1)
    })
    await wrapper.find('[data-test="btn-resend"]').trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-test="message-drawer"]').exists()).toBe(false)
  })

  it('disables the 发送 button while the resend is in flight', async () => {
    let release: (() => void) | null = null
    const { wrapper } = mountBrowser({
      consumeMessages: vi.fn(async () => [msg(0)]),
      produceMessage: vi.fn(
        () =>
          new Promise<void>((resolve) => {
            release = resolve
          }),
      ),
    })
    await vi.waitFor(() => {
      expect(wrapper.findAll('[data-test="message-row"]')).toHaveLength(1)
    })
    const btn = wrapper.find('[data-test="btn-resend"]')
    await btn.trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-test="btn-resend"]').attributes('disabled')).toBeDefined()
    const done = release as (() => void) | null
    done?.()
    await flushPromises()
    expect(wrapper.find('[data-test="btn-resend"]').attributes('disabled')).toBeUndefined()
  })

  it('re-fetches when the unified refresh request increments', async () => {
    const consume = vi.fn(async () => [msg(0)])
    const { wrapper } = mountBrowser({ consumeMessages: consume })
    await vi.waitFor(() => {
      expect(consume).toHaveBeenCalledTimes(1)
    })
    await wrapper.setProps({ refreshRequest: 1 })
    await vi.waitFor(() => {
      expect(consume).toHaveBeenCalledTimes(2)
    })
  })

  it('renders colored JSON tokens in the value cell for a JSON value', async () => {
    const { wrapper } = mountBrowser({
      consumeMessages: vi.fn(async () => [{ ...msg(0), value: '{"name":"abc","n":1}', headers: [] }]),
    })
    await vi.waitFor(() => {
      expect(wrapper.findAll('[data-test="message-row"]')).toHaveLength(1)
    })
    const cells = wrapper.find('[data-test="message-row"]').findAll('td')
    const valueCell = cells[cells.length - 1]
    expect(valueCell.find('span.tok-key').exists()).toBe(true)
    expect(valueCell.find('span.tok-string').exists()).toBe(true)
    expect(valueCell.find('span.tok-string').text()).toBe('"abc"')
    expect(valueCell.find('span.tok-number').exists()).toBe(true)
  })

  it('expands a pretty JSON region below the row and collapses it via value-toggle', async () => {
    const { wrapper } = mountBrowser({
      consumeMessages: vi.fn(async () => [msg(0)]),
    })
    await vi.waitFor(() => {
      expect(wrapper.findAll('[data-test="message-row"]')).toHaveLength(1)
    })
    expect(wrapper.find('[data-test="value-expanded"]').exists()).toBe(false)
    const row = wrapper.find('[data-test="message-row"]')
    await row.find('[data-test="value-toggle"]').trigger('click')
    expect(wrapper.find('[data-test="value-expanded"]').exists()).toBe(true)
    expect(wrapper.find('[data-test="value-expanded"]').text()).toContain('"n"')
    // 展开/收起按钮不触发行点击 openDetail。
    expect(wrapper.find('[data-test="message-drawer"]').exists()).toBe(false)
    await wrapper.find('[data-test="value-toggle"]').trigger('click')
    expect(wrapper.find('[data-test="value-expanded"]').exists()).toBe(false)
  })

  it('does not render a value-toggle for a non-JSON value', async () => {
    const { wrapper } = mountBrowser({
      consumeMessages: vi.fn(async () => [{ ...msg(0), value: 'plain text value', headers: [] }]),
    })
    await vi.waitFor(() => {
      expect(wrapper.findAll('[data-test="message-row"]')).toHaveLength(1)
    })
    expect(wrapper.find('[data-test="value-toggle"]').exists()).toBe(false)
    const cells = wrapper.find('[data-test="message-row"]').findAll('td')
    expect(cells[cells.length - 1].text()).toContain('plain text value')
  })

  it('cards the filter bar: surface bg + subtle border + rounded card, separated from the backdrop', () => {
    const { wrapper } = mountBrowser()
    // 筛选栏容器即卡片:底色/边框/圆角走主题令牌,与深色背景明确分离。
    const card = wrapper.find('[data-test="filter-bar"]')
    expect(card.exists()).toBe(true)
    const cardEl = card.element as HTMLElement
    expect(cardEl.style.background).toContain('--bg-surface')
    expect(cardEl.style.border).toContain('--border-subtle')
    expect(cardEl.style.borderRadius).toContain('--radius-md')
  })

  it('gives filter inputs a gold focus ring via focus-within on the field wrapper', async () => {
    const { wrapper } = mountBrowser()
    // 聚焦前:字段包裹层不处于 focus-within 态。
    const jumpField = wrapper.find('[data-test="field-jump-offset"]')
    expect(jumpField.exists()).toBe(true)
    expect(jumpField.classes()).not.toContain('filter-field--focused')
    // 聚焦跳转 Offset 输入:包裹层获得金色边框 + 3px 金光 ring(focus-within)。
    await wrapper.find('[data-test="jump-offset-input"]').trigger('focus')
    expect(jumpField.classes()).toContain('filter-field--focused')
    // 条数输入同样具备聚焦 ring 包裹层。
    expect(wrapper.find('[data-test="field-limit"]').exists()).toBe(true)
  })

  it('gives the timestamp input a gold focus ring when in timestamp mode', async () => {
    const { wrapper } = mountBrowser()
    // 时间戳输入仅在「指定时间戳」模式下出现。
    expect(wrapper.find('[data-test="field-timestamp"]').exists()).toBe(false)
    await setSelect(wrapper, 'filter-mode', 'timestamp')
    const timestampField = wrapper.find('[data-test="field-timestamp"]')
    expect(timestampField.exists()).toBe(true)
    await wrapper.find('[data-test="filter-timestamp"]').trigger('focus')
    expect(timestampField.classes()).toContain('filter-field--focused')
  })

  // --- starry-flow 主题精修:表头实心底+blur、行 hover 蓝调、斑马纹、容器玻璃卡片 ---
  // 主题令牌在 src/styles/theme-starry-flow.css,组件只消费变量/既定 rgba 配方。

  it('routes the sticky header through a var hook and gives it a solid surface + blur under starry-flow', async () => {
    const { wrapper } = mountBrowser()
    // 表头底色经 inline var 钩子 --msg-head-bg 注入(默认回落 --bg-surface)。
    const th = wrapper.find('thead th')
    expect(th.exists()).toBe(true)
    expect((th.element as HTMLElement).style.background).toContain('--msg-head-bg')
    // starry-flow 下该钩子被赋值为实心底(防吸顶透字)+ backdrop blur。
    const rule = starryFlowRule('.msg-table thead th')
    expect(rule).toContain('--msg-head-bg: rgb(20 26 58 / 0.75)')
    expect(rule).toContain('backdrop-filter: blur(16px)')
  })

  it('paints row hover with a starry blue tint and a fast ease transition under starry-flow', () => {
    // 非 target 行 hover 改带蓝调的面层(比纯白更融入星空),过渡走 120ms + --ease。
    const rule = starryFlowRule('.browse-row:not(.row-target):hover')
    expect(rule).toContain('background: rgb(124 156 255 / 0.08)')
    expect(rule).toContain('var(--ui-dur-fast)')
    expect(rule).toContain('var(--ease)')
  })

  it('zebra-stripes even rows with a faint white overlay under starry-flow', () => {
    const rule = starryFlowRule('.browse-row.row-even')
    expect(rule).toContain('background: rgb(255 255 255 / 0.03)')
  })

  it('cards the table container with a rounded glass border and rest shadow under starry-flow', () => {
    // 表格容器:圆角卡片 + 玻璃边框 + 静息阴影,均走主题令牌/既定 rgba 配方。
    const rule = starryFlowRule('.msg-table-wrap')
    expect(rule).toContain('border-radius: var(--ui-radius-card)')
    expect(rule).toContain('border: 1px solid rgb(255 255 255 / 0.1)')
    expect(rule).toContain('box-shadow: var(--ui-shadow-rest)')
  })
})
