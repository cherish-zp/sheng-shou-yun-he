import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { setApi, WailsApi } from '@/api/client'
import type { Api } from '@/api/client'
import type { Connection, RedisConfigShape } from '@/api/types'
import { CSV_MIME, saveFile } from '@/utils/export'
import { formatBytes } from '@/utils/bytes'
import { formatCount } from '@/utils/format'
import { useConnectionsStore } from '@/store/connections'
import { useToastStore } from '@/store/toast'
import * as App from '../../../wailsjs/go/backend/App'
import ConnectionTree from './ConnectionTree.vue'

// Stub the DOM download trigger but keep the real CSV builders, so the
// assertions check exactly what the component passes to saveFile.
vi.mock('@/utils/export', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/utils/export')>()
  return { ...actual, downloadFile: vi.fn(), saveFile: vi.fn(async () => {}) }
})

// wailsjs 绑定层 mock:仅替换 ES 模板/监控相关导出,其余保持原样。
// EsClusterStats 绑定尚未由 wails generate 生成,mock 工厂补齐该导出名,
// 以锁定 client 侧形状断言的调用名。
vi.mock('../../../wailsjs/go/backend/App', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../wailsjs/go/backend/App')>()
  return {
    ...actual,
    ListEsTemplates: vi.fn(),
    GetEsTemplate: vi.fn(),
    PutEsTemplate: vi.fn(),
    DeleteEsTemplate: vi.fn(),
    EsClusterStats: vi.fn(),
  }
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

const conn = (id: string, type: Connection['type'] = 'kafka'): Connection => ({
  id, name: `conn-${id}`, type,
  config: { bootstrap_servers: ['h:1'] }, sort_order: 0, created_at: 1, updated_at: 1,
})

// starry-flow 主题断言:jsdom 不注入 SFC scoped 样式(document.styleSheets 为空)、
// 也不解析 CSS 自定义属性,故直接读组件源码的 <style> 块,断言存在主题作用域规则
// 且只消费主题令牌(不写死色值)。
import connectionTreeSfc from './ConnectionTree.vue?raw'

function connectionTreeStyleBlock(): string {
  const match = connectionTreeSfc.match(/<style[^>]*>([\s\S]*?)<\/style>/)
  return match?.[1] ?? ''
}

function starryFlowRule(selector: string): string | undefined {
  return connectionTreeStyleBlock()
    .split('\n')
    .find((line) => line.includes('[data-theme="starry-flow"]') && line.includes(selector))
    ?.trim()
}

async function expand(wrapper: VueWrapper, index = 0): Promise<void> {
  await wrapper.findAll('[data-test="conn-caret"]')[index].trigger('click')
  await vi.waitFor(() => {
    expect((wrapper.find('[data-test="tree-loading"]').exists() || true)).toBe(true)
  })
}

async function switchSection(wrapper: VueWrapper, key: string): Promise<void> {
  await wrapper.find(`[data-test="section-tab-${key}"]`).trigger('click')
}

// The ConfirmDialog teleports to <body>, so it is queried on document.body
// rather than inside the tree wrapper.
function confirmDialog(): HTMLElement | null {
  return document.body.querySelector('[data-test="confirm-dialog"]')
}
function clickConfirmDialog(testId: string): void {
  document.body.querySelector(`[data-test="${testId}"]`)?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
}

// 连接行的低频操作(编辑/删除/健康等)收敛在右键菜单,行内仅保留 ↑↓ 排序
// 微调按钮:右键 conn-row 打开菜单(teleport 到 body),再从 document.body
// 点击菜单项(与 ConfirmDialog 同一查询惯例)。
async function openConnMenu(wrapper: VueWrapper, name: string): Promise<void> {
  const row = wrapper.findAll('[data-test="conn-row"]').find((n) => n.text().includes(name))
  if (!row) throw new Error(`conn-row not found: ${name}`)
  await row.trigger('contextmenu', { clientX: 10, clientY: 10 })
  await vi.waitFor(() => {
    expect(document.body.querySelector('[data-test="context-menu"]')).not.toBeNull()
  })
}

function clickCtxItem(key: string): void {
  (document.body.querySelector(`[data-test="context-item-${key}"]`) as HTMLElement).click()
}

describe('ConnectionTree', () => {
  let api: Api
  beforeEach(() => {
    setActivePinia(createPinia())
    api = fakeApi()
    setApi(api)
  })

  it('renders connection names, friendly type labels and the new button', () => {
    const wrapper = mount(ConnectionTree, { props: { connections: [conn('a'), { ...conn('m'), type: 'mysql' }] } })
    expect(wrapper.findAll('[data-test="connection"]')).toHaveLength(2)
    expect(wrapper.find('[data-test="tree-empty"]').exists()).toBe(false)
    expect(wrapper.findAll('[data-test="conn-type"]').map((n) => n.text())).toEqual(['Kafka', 'MySQL'])
  })

  it('shows an empty state when there are no connections', () => {
    const wrapper = mount(ConnectionTree, { props: { connections: [] } })
    expect(wrapper.find('[data-test="tree-empty"]').exists()).toBe(true)
  })

  it('loads topics and groups when expanded', async () => {
    ;(api.listTopics as ReturnType<typeof vi.fn>).mockResolvedValue([{ name: 'user-log', partitions: [{ id: 0, leader: 0, replicas: [], isr: [] }] }])
    ;(api.listConsumerGroups as ReturnType<typeof vi.fn>).mockResolvedValue([{ name: 'grp-1', state: 'Stable', topics: {} }])
    const wrapper = mount(ConnectionTree, { props: { connections: [conn('a')] } })
    await wrapper.find('[data-test="conn-caret"]').trigger('click')
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="tree-loading"]').exists()).toBe(false)
    })
    expect(wrapper.findAll('[data-test="topic-name"]').map((n) => n.text())).toEqual(['user-log'])
    await switchSection(wrapper, 'consumers')
    expect(wrapper.findAll('[data-test="group-node"] .leaf-name').map((n) => n.text())).toEqual(['grp-1'])
    expect(api.listTopics).toHaveBeenCalledWith('a')
  })

  it('expands by clicking anywhere on the connection row (name)', async () => {
    ;(api.listTopics as ReturnType<typeof vi.fn>).mockResolvedValue([{ name: 'user-log', partitions: [] }])
    ;(api.listConsumerGroups as ReturnType<typeof vi.fn>).mockResolvedValue([])
    const wrapper = mount(ConnectionTree, { props: { connections: [conn('a')] } })
    expect(wrapper.find('[data-test="conn-caret"]').classes()).not.toContain('open')
    await wrapper.find('[data-test="conn-name"]').trigger('click')
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="topic-node"]').exists()).toBe(true)
    })
    expect(wrapper.find('[data-test="conn-caret"]').classes()).toContain('open')
  })

  // --- 选中指示条 + 分组折叠高度过渡 ---

  it('renders a left selection indicator on the connection row that widens when expanded', async () => {
    ;(api.listTopics as ReturnType<typeof vi.fn>).mockResolvedValue([{ name: 'user-log', partitions: [] }])
    ;(api.listConsumerGroups as ReturnType<typeof vi.fn>).mockResolvedValue([])
    const wrapper = mount(ConnectionTree, { props: { connections: [conn('a')] } })
    const bar = () => wrapper.find('[data-test="conn-row"] [data-test="conn-active-bar"]')
    // 未选中:指示条存在但处于 0 宽(无 on 类)。
    expect(bar().exists()).toBe(true)
    expect(bar().classes()).not.toContain('on')
    await wrapper.find('[data-test="conn-caret"]').trigger('click')
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="topic-node"]').exists()).toBe(true)
    })
    // 选中(展开/激活)后指示条进入 3px 宽(on 类 → --ui-primary)。
    expect(bar().classes()).toContain('on')
  })

  it('marks the currently browsed topic with a left selection indicator', async () => {
    ;(api.listTopics as ReturnType<typeof vi.fn>).mockResolvedValue([
      { name: 'user-log', partitions: [] },
      { name: 'order-db', partitions: [] },
    ])
    ;(api.listConsumerGroups as ReturnType<typeof vi.fn>).mockResolvedValue([])
    const wrapper = mount(ConnectionTree, { props: { connections: [conn('a')] } })
    await expand(wrapper)
    await vi.waitFor(() => {
      expect(wrapper.findAll('[data-test="topic-node"]').length).toBe(2)
    })
    const barOf = (i: number) => wrapper.findAll('[data-test="topic-node"]')[i].find('[data-test="topic-active-bar"]')
    expect(barOf(0).exists()).toBe(true)
    expect(barOf(0).classes()).not.toContain('on')
    // 双击打开该 Topic → 标记为当前浏览,指示条点亮。
    await wrapper.findAll('[data-test="topic-node"]')[0].trigger('dblclick')
    expect(wrapper.emitted('open-topic')?.[0]).toEqual(['a', 'user-log', []])
    expect(barOf(0).classes()).toContain('on')
    expect(barOf(1).classes()).not.toContain('on')
  })

  // --- starry-flow 暗色主题:选中指示条改金色、数字徽标改星空冷色 ---
  // 主题令牌在 src/styles/theme-starry-flow.css,组件只消费变量不写死色值。

  it('uses the gold accent for the active indicator under the starry-flow theme', () => {
    // 连接行与 Topic 行共用 .tree-indicator.on,主题作用域下统一改 --accent-gold。
    const rule = starryFlowRule('.tree-indicator.on')
    expect(rule).toBeDefined()
    expect(rule).toContain('background: var(--accent-gold)')
    // 宽度过渡(0→3px)仍由基础规则承载,主题覆盖只改颜色、不动宽度/时长。
    const base = connectionTreeStyleBlock()
    expect(base).toContain('.tree-indicator {')
    expect(base).toContain('width: 0;')
    expect(base).toMatch(/\.tree-indicator\.on\s*\{\s*width: 3px;/)
    expect(rule).not.toContain('width')
  })

  it('styles the topic message-count badge with the starry-flow cold blue', () => {
    // Topic 行右侧的 retained 计数徽标:--accent-blue-dim 底 + --accent-blue 文字。
    const rule = starryFlowRule('.leaf-count')
    expect(rule).toBeDefined()
    expect(rule).toContain('background: var(--accent-blue-dim)')
    expect(rule).toContain('color: var(--accent-blue)')
  })

  it('folds the subtree with a height transition and settles to the visible/unmounted final state', async () => {
    ;(api.listTopics as ReturnType<typeof vi.fn>).mockResolvedValue([{ name: 'user-log', partitions: [] }])
    ;(api.listConsumerGroups as ReturnType<typeof vi.fn>).mockResolvedValue([])
    const wrapper = mount(ConnectionTree, { props: { connections: [conn('a')] } })
    await wrapper.find('[data-test="conn-caret"]').trigger('click')
    // 展开过渡结束态:子列表最终可见(不被折叠壳裁剪)。
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="topic-node"]').exists()).toBe(true)
    })
    // 收起过渡结束态:子列表最终随 v-if 卸载。
    await wrapper.find('[data-test="conn-caret"]').trigger('click')
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="topic-node"]').exists()).toBe(false)
    })
  })

  it('删除连接 via the context menu does not collapse the row', async () => {
    ;(api.listTopics as ReturnType<typeof vi.fn>).mockResolvedValue([{ name: 'user-log', partitions: [] }])
    ;(api.listConsumerGroups as ReturnType<typeof vi.fn>).mockResolvedValue([])
    const wrapper = mount(ConnectionTree, { props: { connections: [conn('a')] } })
    await wrapper.find('[data-test="conn-name"]').trigger('click')
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="topic-node"]').exists()).toBe(true)
    })
    await openConnMenu(wrapper, 'conn-a')
    clickCtxItem('conn-delete')
    await new Promise((r) => setTimeout(r, 0))
    expect(wrapper.emitted('delete')?.[0]).toEqual(['a'])
    expect(wrapper.find('[data-test="conn-caret"]').classes()).toContain('open')
  })

  it('labels the connection menu delete entry 删除连接 as a danger item', async () => {
    const wrapper = mount(ConnectionTree, { props: { connections: [conn('a')] } })
    await openConnMenu(wrapper, 'conn-a')
    const del = document.body.querySelector('[data-test="context-item-conn-delete"]')
    expect(del?.textContent).toBe('删除连接')
    expect(del?.classList.contains('danger')).toBe(true)
  })

  it('emits edit-connection with the connection from the context menu without toggling the row', async () => {
    const wrapper = mount(ConnectionTree, { props: { connections: [conn('a')] } })
    await openConnMenu(wrapper, 'conn-a')
    clickCtxItem('conn-edit')
    await new Promise((r) => setTimeout(r, 0))
    expect(wrapper.emitted('edit-connection')?.[0]).toEqual([conn('a')])
    // 右键与菜单点击均不触发行展开。
    expect(wrapper.find('[data-test="conn-caret"]').classes()).not.toContain('open')
  })

  it('shows an unsupported message for unknown types', async () => {
    // es 等已知类型均已支持;此处用一个未知类型验证兜底分支。
    const wrapper = mount(ConnectionTree, { props: { connections: [conn('x', 'oracle' as Connection['type'])] } })
    await wrapper.find('[data-test="conn-name"]').trigger('click')
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="type-unsupported"]').exists()).toBe(true)
    })
    expect(wrapper.find('[data-test="type-unsupported"]').text()).toContain('oracle')
  })

  it('filters topics with fuzzy search', async () => {
    ;(api.listTopics as ReturnType<typeof vi.fn>).mockResolvedValue([
      { name: 'user-log', partitions: [] },
      { name: 'order-db', partitions: [] },
      { name: 'user-events', partitions: [] },
    ])
    ;(api.listConsumerGroups as ReturnType<typeof vi.fn>).mockResolvedValue([])
    const wrapper = mount(ConnectionTree, { props: { connections: [conn('a')] } })
    await expand(wrapper)
    await wrapper.find('[data-test="topic-search"]').setValue('usr')
    expect(wrapper.findAll('[data-test="topic-name"]').map((n) => n.text())).toEqual(['user-log', 'user-events'])
    await wrapper.find('[data-test="topic-search"]').setValue('od')
    expect(wrapper.findAll('[data-test="topic-name"]').map((n) => n.text())).toEqual(['order-db'])
  })

  it('filters consumer groups with fuzzy search', async () => {
    ;(api.listTopics as ReturnType<typeof vi.fn>).mockResolvedValue([])
    ;(api.listConsumerGroups as ReturnType<typeof vi.fn>).mockResolvedValue([
      { name: 'grp-1', state: 'Stable', topics: {} },
      { name: 'group_forensics_document_wait', state: 'Empty', topics: {} },
      { name: 'console-consumer-123', state: 'Empty', topics: {} },
    ])
    const wrapper = mount(ConnectionTree, { props: { connections: [conn('a')] } })
    await expand(wrapper)
    await switchSection(wrapper, 'consumers')
    expect(wrapper.findAll('[data-test="group-node"]')).toHaveLength(3)
    await wrapper.find('[data-test="group-search"]').setValue('grp')
    expect(wrapper.findAll('[data-test="group-node"] .leaf-name').map((n) => n.text())).toEqual(['grp-1', 'group_forensics_document_wait'])
    await wrapper.find('[data-test="group-search"]').setValue('grp-1')
    expect(wrapper.findAll('[data-test="group-node"] .leaf-name').map((n) => n.text())).toEqual(['grp-1'])
  })

  it('shows a no-match message when the consumer group search has no results', async () => {
    ;(api.listTopics as ReturnType<typeof vi.fn>).mockResolvedValue([])
    ;(api.listConsumerGroups as ReturnType<typeof vi.fn>).mockResolvedValue([
      { name: 'grp-1', state: 'Stable', topics: {} },
    ])
    const wrapper = mount(ConnectionTree, { props: { connections: [conn('a')] } })
    await expand(wrapper)
    await switchSection(wrapper, 'consumers')
    await wrapper.find('[data-test="group-search"]').setValue('zzz')
    expect(wrapper.findAll('[data-test="group-node"]')).toHaveLength(0)
    expect(wrapper.find('[data-test="group-empty"]').text()).toBe('无匹配 Consumer')
  })

  it('keeps the consumer group search input case-sensitive (no autocapitalize)', async () => {
    ;(api.listTopics as ReturnType<typeof vi.fn>).mockResolvedValue([])
    ;(api.listConsumerGroups as ReturnType<typeof vi.fn>).mockResolvedValue([])
    const wrapper = mount(ConnectionTree, { props: { connections: [conn('a')] } })
    await expand(wrapper)
    await switchSection(wrapper, 'consumers')
    const search = wrapper.find('[data-test="group-search"]')
    expect(search.attributes('autocapitalize')).toBe('off')
    expect(search.attributes('autocorrect')).toBe('off')
    expect(search.attributes('autocomplete')).toBe('off')
    expect(search.attributes('spellcheck')).toBe('false')
  })

  it('excludes far-apart subsequence matches and ranks the substring match first', async () => {
    ;(api.listTopics as ReturnType<typeof vi.fn>).mockResolvedValue([
      { name: 'activeInfoResult', partitions: [] },
      { name: 'ods_illegal_tyqresult', partitions: [] },
      { name: 'aaa_test_bbb', partitions: [] },
      { name: 'test_01', partitions: [] },
    ])
    ;(api.listConsumerGroups as ReturnType<typeof vi.fn>).mockResolvedValue([])
    const wrapper = mount(ConnectionTree, { props: { connections: [conn('a')] } })
    await expand(wrapper)
    await wrapper.find('[data-test="topic-search"]').setValue('test')
    expect(wrapper.findAll('[data-test="topic-name"]').map((n) => n.text())).toEqual(['test_01', 'aaa_test_bbb'])
  })

  it('shows a no-match message when search has no results', async () => {
    ;(api.listTopics as ReturnType<typeof vi.fn>).mockResolvedValue([{ name: 'user-log', partitions: [] }])
    ;(api.listConsumerGroups as ReturnType<typeof vi.fn>).mockResolvedValue([])
    const wrapper = mount(ConnectionTree, { props: { connections: [conn('a')] } })
    await expand(wrapper)
    await wrapper.find('[data-test="topic-search"]').setValue('zzz')
    expect(wrapper.findAll('[data-test="topic-node"]')).toHaveLength(0)
    expect(wrapper.find('[data-test="topic-empty"]').text()).toBe('无匹配 Topic')
    await wrapper.find('[data-test="topic-search"]').setValue('')
    await vi.waitFor(() => {
      expect(wrapper.findAll('[data-test="topic-name"]')).toHaveLength(1)
    })
  })

  it('emits open-topic on topic double click', async () => {
    ;(api.listTopics as ReturnType<typeof vi.fn>).mockResolvedValue([{ name: 'user-log', partitions: [] }])
    ;(api.listConsumerGroups as ReturnType<typeof vi.fn>).mockResolvedValue([])
    const wrapper = mount(ConnectionTree, { props: { connections: [conn('a')] } })
    await wrapper.find('[data-test="conn-caret"]').trigger('click')
    await vi.waitFor(() => {
      expect(wrapper.findAll('[data-test="topic-node"]').length).toBe(1)
    })
    await wrapper.find('[data-test="topic-node"]').trigger('dblclick')
    expect(wrapper.emitted('open-topic')?.[0]).toEqual(['a', 'user-log', []])
  })

  it('does not open the topic tab when double-clicking the multi-select checkbox', async () => {
    ;(api.listTopics as ReturnType<typeof vi.fn>).mockResolvedValue([{ name: 'user-log', partitions: [] }])
    ;(api.listConsumerGroups as ReturnType<typeof vi.fn>).mockResolvedValue([])
    const wrapper = mount(ConnectionTree, { props: { connections: [conn('a')] } })
    await expand(wrapper)
    await wrapper.find('[data-test="select-mode-toggle"]').trigger('click')
    const check = wrapper.find('[data-test="topic-check-user-log"]')
    expect(check.exists()).toBe(true)
    await check.trigger('dblclick')
    expect(wrapper.emitted('open-topic')).toBeUndefined()
  })

  it('emits open-group on group double click', async () => {
    ;(api.listTopics as ReturnType<typeof vi.fn>).mockResolvedValue([])
    ;(api.listConsumerGroups as ReturnType<typeof vi.fn>).mockResolvedValue([{ name: 'grp-1', state: 'Empty', topics: {} }])
    const wrapper = mount(ConnectionTree, { props: { connections: [conn('a')] } })
    await wrapper.find('[data-test="conn-caret"]').trigger('click')
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="tree-loading"]').exists()).toBe(false)
    })
    await switchSection(wrapper, 'consumers')
    await vi.waitFor(() => {
      expect(wrapper.findAll('[data-test="group-node"]').length).toBe(1)
    })
    await wrapper.find('[data-test="group-node"]').trigger('dblclick')
    expect(wrapper.emitted('open-group')?.[0]).toEqual(['a', 'grp-1'])
  })

  it('shows a Lag 总览 entry for an expanded kafka connection and emits open-lag on click', async () => {
    ;(api.listTopics as ReturnType<typeof vi.fn>).mockResolvedValue([])
    ;(api.listConsumerGroups as ReturnType<typeof vi.fn>).mockResolvedValue([])
    const wrapper = mount(ConnectionTree, { props: { connections: [conn('a')] } })
    expect(wrapper.find('[data-test="btn-open-lag"]').exists()).toBe(false)
    await expand(wrapper)
    const entry = wrapper.find('[data-test="btn-open-lag"]')
    expect(entry.exists()).toBe(true)
    expect(entry.text()).toContain('Lag 总览')
    await entry.trigger('click')
    expect(wrapper.emitted('open-lag')?.[0]).toEqual(['a'])
  })

  it('opens the topic detail drawer from the info button', async () => {
    ;(api.listTopics as ReturnType<typeof vi.fn>).mockResolvedValue([{ name: 'user-log', partitions: [] }])
    ;(api.listConsumerGroups as ReturnType<typeof vi.fn>).mockResolvedValue([])
    ;(api.describeTopic as ReturnType<typeof vi.fn>).mockResolvedValue({ name: 'user-log', partitions: [], configs: [] })
    const wrapper = mount(ConnectionTree, { props: { connections: [conn('a')] } })
    await expand(wrapper)
    expect(wrapper.find('[data-test="btn-topic-info"]').exists()).toBe(true)
    await wrapper.find('[data-test="btn-topic-info"]').trigger('click')
    expect(api.describeTopic).toHaveBeenCalledWith('a', 'user-log')
    // The drawer closes again and stays closed. The drawer teleports to body,
    // so its close button lives outside the wrapper's element tree.
    ;(document.body.querySelector('[data-test="drawer-close"]') as HTMLElement).click()
    await vi.waitFor(() => {
      expect(document.body.querySelector('[data-test="topic-detail-drawer"]')).toBeNull()
    })
    await wrapper.find('[data-test="btn-topic-info"]').trigger('click')
    await vi.waitFor(() => {
      expect(api.describeTopic).toHaveBeenCalledTimes(2)
    })
  })

  it('renders the topic info entry as an inline svg icon instead of a text glyph', async () => {
    ;(api.listTopics as ReturnType<typeof vi.fn>).mockResolvedValue([{ name: 'user-log', partitions: [] }])
    ;(api.listConsumerGroups as ReturnType<typeof vi.fn>).mockResolvedValue([])
    const wrapper = mount(ConnectionTree, { props: { connections: [conn('a')] } })
    await expand(wrapper)
    const btn = wrapper.find('[data-test="btn-topic-info"]')
    expect(btn.exists()).toBe(true)
    // A crafted stroke icon scales crisply and matches the tree's caret style;
    // the bare ℹ character renders tiny and inconsistent across platforms.
    expect(btn.find('svg').exists()).toBe(true)
    expect(btn.text()).not.toContain('ℹ')
  })

  it('shows the retained message count badge for each topic after expanding', async () => {
    ;(api.listTopics as ReturnType<typeof vi.fn>).mockResolvedValue([
      { name: 'user-log', partitions: [] },
      { name: 'order-db', partitions: [] },
    ])
    ;(api.listConsumerGroups as ReturnType<typeof vi.fn>).mockResolvedValue([])
    ;(api.getTopicMessageCounts as ReturnType<typeof vi.fn>).mockResolvedValue({
      'user-log': { retained: 1200000, total: 4500000 },
      'order-db': { retained: 356, total: 356 },
    })
    const wrapper = mount(ConnectionTree, { props: { connections: [conn('a')] } })
    await expand(wrapper)
    // The badge shows the retained (within-retention) count, abbreviated.
    await vi.waitFor(() => {
      const badges = wrapper.findAll('[data-test="topic-count"]').map((b) => b.text())
      expect(badges).toContain('1.2M')
      expect(badges).toContain('356')
    })
    expect(api.getTopicMessageCounts).toHaveBeenCalledWith('a', ['user-log', 'order-db'])
  })

  it('hides the badge when counts are unavailable', async () => {
    ;(api.listTopics as ReturnType<typeof vi.fn>).mockResolvedValue([{ name: 'user-log', partitions: [] }])
    ;(api.listConsumerGroups as ReturnType<typeof vi.fn>).mockResolvedValue([])
    ;(api.getTopicMessageCounts as ReturnType<typeof vi.fn>).mockRejectedValue(new Error('boom'))
    const wrapper = mount(ConnectionTree, { props: { connections: [conn('a')] } })
    await expand(wrapper)
    await vi.waitFor(() => {
      expect(api.getTopicMessageCounts).toHaveBeenCalled()
    })
    await new Promise((r) => setTimeout(r, 0))
    expect(wrapper.find('[data-test="topic-count"]').exists()).toBe(false)
  })

  it('refetches message counts from the toolbar refresh button', async () => {
    ;(api.listTopics as ReturnType<typeof vi.fn>).mockResolvedValue([{ name: 'user-log', partitions: [] }])
    ;(api.listConsumerGroups as ReturnType<typeof vi.fn>).mockResolvedValue([])
    ;(api.getTopicMessageCounts as ReturnType<typeof vi.fn>).mockResolvedValue({})
    const wrapper = mount(ConnectionTree, { props: { connections: [conn('a')] } })
    await expand(wrapper)
    await vi.waitFor(() => {
      expect(api.getTopicMessageCounts).toHaveBeenCalledTimes(1)
    })
    await wrapper.find('[data-test="btn-refresh-counts"]').trigger('click')
    await vi.waitFor(() => {
      expect(api.getTopicMessageCounts).toHaveBeenCalledTimes(2)
    })
  })

  it('opens the reset-offset dialog with the topic fixed from the topic context menu', async () => {
    ;(api.listTopics as ReturnType<typeof vi.fn>).mockResolvedValue([{ name: 'user-log', partitions: [] }])
    ;(api.listConsumerGroups as ReturnType<typeof vi.fn>).mockResolvedValue([{ name: 'grp-1', state: 'Empty', topics: {} }])
    const wrapper = mount(ConnectionTree, { props: { connections: [conn('a')] } })
    await expand(wrapper)
    await wrapper.find('[data-test="topic-node"]').trigger('contextmenu', { clientX: 120, clientY: 90 })
    ;(document.body.querySelector('[data-test="context-item-reset-offset"]') as HTMLElement).click()
    await vi.waitFor(() => {
      expect(document.body.querySelector('[data-test="reset-offset-dialog"]')).not.toBeNull()
    })
    // The topic is fixed to the right-clicked one.
    const topicSelect = document.body.querySelector('[data-test="select-reset-topic"]') as HTMLSelectElement
    expect(topicSelect.value).toBe('user-log')
    expect(topicSelect.disabled).toBe(true)
    void wrapper
  })

  it('opens the reset-offset dialog with the group prefilled from the group context menu', async () => {
    ;(api.listTopics as ReturnType<typeof vi.fn>).mockResolvedValue([])
    ;(api.listConsumerGroups as ReturnType<typeof vi.fn>).mockResolvedValue([{ name: 'grp-1', state: 'Empty', topics: { 'user-log': [] } }])
    const wrapper = mount(ConnectionTree, { props: { connections: [conn('a')] } })
    await expand(wrapper)
    await switchSection(wrapper, 'consumers')
    await wrapper.find('[data-test="group-node"]').trigger('contextmenu', { clientX: 120, clientY: 90 })
    ;(document.body.querySelector('[data-test="context-item-reset-offset-group"]') as HTMLElement).click()
    await vi.waitFor(() => {
      expect(document.body.querySelector('[data-test="reset-offset-dialog"]')).not.toBeNull()
    })
    const groupSelect = document.body.querySelector('[data-test="select-reset-group"]') as HTMLSelectElement
    expect(groupSelect.value).toBe('grp-1')
    void wrapper
  })

  it('opens a topic context menu on right-click and emits open-topic from 打开消息浏览', async () => {
    ;(api.listTopics as ReturnType<typeof vi.fn>).mockResolvedValue([{ name: 'user-log', partitions: [] }])
    ;(api.listConsumerGroups as ReturnType<typeof vi.fn>).mockResolvedValue([])
    const wrapper = mount(ConnectionTree, { props: { connections: [conn('a')] } })
    await expand(wrapper)
    expect(document.body.querySelector('[data-test="context-menu"]')).toBeNull()
    await wrapper.find('[data-test="topic-node"]').trigger('contextmenu', { clientX: 120, clientY: 90 })
    const menu = document.body.querySelector('[data-test="context-menu"]')
    expect(menu).not.toBeNull()
    // 打开消息浏览 is the same action as double-clicking the node.
    ;(document.body.querySelector('[data-test="context-item-browse"]') as HTMLElement).click()
    await new Promise((r) => setTimeout(r, 0))
    expect(wrapper.emitted('open-topic')?.[0]).toEqual(['a', 'user-log', []])
    await vi.waitFor(() => {
      expect(document.body.querySelector('[data-test="context-menu"]')).toBeNull()
    })
  })

  it('opens the drawer directly in edit mode from the 编辑配置 menu item', async () => {
    ;(api.listTopics as ReturnType<typeof vi.fn>).mockResolvedValue([{ name: 'user-log', partitions: [] }])
    ;(api.listConsumerGroups as ReturnType<typeof vi.fn>).mockResolvedValue([])
    ;(api.describeTopic as ReturnType<typeof vi.fn>).mockResolvedValue({
      name: 'user-log',
      partitions: [],
      configs: [{ key: 'retention.ms', value: '604800000' }],
    })
    const wrapper = mount(ConnectionTree, { props: { connections: [conn('a')] } })
    await expand(wrapper)
    await wrapper.find('[data-test="topic-node"]').trigger('contextmenu', { clientX: 120, clientY: 90 })
    ;(document.body.querySelector('[data-test="context-item-edit-config"]') as HTMLElement).click()
    // The drawer teleports to body; edit mode shows inputs, not the read-only values.
    await vi.waitFor(() => {
      const input = document.body.querySelector('[data-test="cfg-input"]') as HTMLInputElement | null
      expect(input).not.toBeNull()
      expect(input?.value).toBe('604800000')
    })
  })

  it('expands partitions from the 扩充分区 menu item and reloads the tree', async () => {
    ;(api.listTopics as ReturnType<typeof vi.fn>).mockResolvedValue([{ name: 'user-log', partitions: [{ id: 0, leader: 1, replicas: [1], isr: [1] }] }])
    ;(api.listConsumerGroups as ReturnType<typeof vi.fn>).mockResolvedValue([])
    const alter = (api.alterTopicPartitions as ReturnType<typeof vi.fn>).mockResolvedValue(undefined)
    const wrapper = mount(ConnectionTree, { props: { connections: [conn('a')] } })
    await expand(wrapper)
    const callsBefore = (api.listTopics as ReturnType<typeof vi.fn>).mock.calls.length
    await wrapper.find('[data-test="topic-node"]').trigger('contextmenu', { clientX: 120, clientY: 90 })
    ;(document.body.querySelector('[data-test="context-item-expand"]') as HTMLElement).click()
    // The prompt is prefilled with the current partition count.
    await vi.waitFor(() => {
      const input = document.body.querySelector('[data-test="prompt-input"]') as HTMLInputElement | null
      expect(input).not.toBeNull()
      expect(input?.value).toBe('1')
    })
    const input = document.body.querySelector('[data-test="prompt-input"]') as HTMLInputElement
    input.value = '3'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    ;(document.body.querySelector('[data-test="prompt-confirm"]') as HTMLElement).click()
    await vi.waitFor(() => {
      expect(alter).toHaveBeenCalledWith({ connection_id: 'a', topic: 'user-log', partitions: 3 })
    })
    // The tree reloads so the new partition count shows up.
    await vi.waitFor(() => {
      expect((api.listTopics as ReturnType<typeof vi.fn>).mock.calls.length).toBeGreaterThan(callsBefore)
    })
  })

  it('lists redis DBs for a redis connection and emits open-redis-keys on dblclick', async () => {
    ;(api.listTopics as ReturnType<typeof vi.fn>).mockResolvedValue([])
    ;(api.listConsumerGroups as ReturnType<typeof vi.fn>).mockResolvedValue([])
    ;(api.listRedisDBs as ReturnType<typeof vi.fn>).mockResolvedValue([
      { index: 0, keys: 5 },
      { index: 1, keys: 0 },
    ])
    const redisConn = (): Connection => ({
      id: 'r1', name: 'redis-local', type: 'redis',
      config: { addr: 'h:6379' } as RedisConfigShape, sort_order: 0, created_at: 1, updated_at: 1,
    })
    const wrapper = mount(ConnectionTree, { props: { connections: [redisConn()] } })
    await expand(wrapper)
    await vi.waitFor(() => {
      expect(wrapper.findAll('[data-test="redis-db-node"]')).toHaveLength(2)
    })
    expect(wrapper.findAll('[data-test="redis-db-node"]')[0].text()).toContain('DB0')
    expect(wrapper.findAll('[data-test="redis-db-node"]')[0].text()).toContain('5')
    await wrapper.findAll('[data-test="redis-db-node"]')[0].trigger('dblclick')
    expect(wrapper.emitted('open-redis-keys')?.[0]).toEqual(['r1', 0])
  })

  it('opens a group context menu on right-click and emits open-group from 打开消费组', async () => {
    ;(api.listTopics as ReturnType<typeof vi.fn>).mockResolvedValue([])
    ;(api.listConsumerGroups as ReturnType<typeof vi.fn>).mockResolvedValue([{ name: 'grp-1', state: 'Empty', topics: {} }])
    const wrapper = mount(ConnectionTree, { props: { connections: [conn('a')] } })
    await expand(wrapper)
    await switchSection(wrapper, 'consumers')
    await wrapper.find('[data-test="group-node"]').trigger('contextmenu', { clientX: 120, clientY: 90 })
    expect(document.body.querySelector('[data-test="context-menu"]')).not.toBeNull()
    ;(document.body.querySelector('[data-test="context-item-open-group"]') as HTMLElement).click()
    await new Promise((r) => setTimeout(r, 0))
    expect(wrapper.emitted('open-group')?.[0]).toEqual(['a', 'grp-1'])
  })

  it('deletes a topic from the context menu through the confirm dialog', async () => {
    ;(api.listTopics as ReturnType<typeof vi.fn>).mockResolvedValue([{ name: 'user-log', partitions: [] }])
    ;(api.listConsumerGroups as ReturnType<typeof vi.fn>).mockResolvedValue([])
    const wrapper = mount(ConnectionTree, { props: { connections: [conn('a')] } })
    await expand(wrapper)
    await wrapper.find('[data-test="topic-node"]').trigger('contextmenu', { clientX: 120, clientY: 90 })
    ;(document.body.querySelector('[data-test="context-item-delete"]') as HTMLElement).click()
    await vi.waitFor(() => {
      expect(confirmDialog()).not.toBeNull()
    })
    clickConfirmDialog('confirm-dialog-ok')
    await vi.waitFor(() => {
      expect(api.deleteTopic).toHaveBeenCalledWith({ connection_id: 'a', topic: 'user-log' })
    })
  })

  it('emits open-health from the connection context menu and does not render a drawer itself', async () => {
    const wrapper = mount(ConnectionTree, { props: { connections: [conn('a')] } })
    await openConnMenu(wrapper, 'conn-a')
    expect(document.body.querySelector('[data-test="context-item-conn-health"]')?.textContent).toBe('集群健康')
    clickCtxItem('conn-health')
    await new Promise((r) => setTimeout(r, 0))
    expect(wrapper.emitted('open-health')?.[0]).toEqual(['a'])
  })

  it('hides the cluster health entry for non-kafka connections', async () => {
    const wrapper = mount(ConnectionTree, { props: { connections: [conn('m', 'mysql')] } })
    await openConnMenu(wrapper, 'conn-m')
    expect(document.body.querySelector('[data-test="context-item-conn-health"]')).toBeNull()
  })

  it('opens and closes the topic creation form from the Topics header', async () => {
    ;(api.listTopics as ReturnType<typeof vi.fn>).mockResolvedValue([{ name: 'user-log', partitions: [] }])
    ;(api.listConsumerGroups as ReturnType<typeof vi.fn>).mockResolvedValue([])
    const wrapper = mount(ConnectionTree, { props: { connections: [conn('a')] } })
    await expand(wrapper)
    expect(wrapper.find('[data-test="create-form"]').exists()).toBe(false)
    await wrapper.find('[data-test="btn-create-object"]').trigger('click')
    expect(wrapper.find('[data-test="create-form"]').exists()).toBe(true)
    await wrapper.find('[data-test="btn-create-cancel"]').trigger('click')
    expect(wrapper.find('[data-test="create-form"]').exists()).toBe(false)
  })

  it('opens the create form when clicking anywhere on the Topics header row', async () => {
    ;(api.listTopics as ReturnType<typeof vi.fn>).mockResolvedValue([{ name: 'user-log', partitions: [] }])
    ;(api.listConsumerGroups as ReturnType<typeof vi.fn>).mockResolvedValue([])
    const wrapper = mount(ConnectionTree, { props: { connections: [conn('a')] } })
    await expand(wrapper)
    expect(wrapper.find('[data-test="create-form"]').exists()).toBe(false)
    const header = wrapper.find('[data-test="object-group"]')
    expect(header.attributes('role')).toBe('button')
    await header.trigger('click')
    expect(wrapper.find('[data-test="create-form"]').exists()).toBe(true)
  })

  it('toggles the create form off when the Topics header row is clicked again', async () => {
    ;(api.listTopics as ReturnType<typeof vi.fn>).mockResolvedValue([{ name: 'user-log', partitions: [] }])
    ;(api.listConsumerGroups as ReturnType<typeof vi.fn>).mockResolvedValue([])
    const wrapper = mount(ConnectionTree, { props: { connections: [conn('a')] } })
    await expand(wrapper)
    await wrapper.find('[data-test="object-group"]').trigger('click')
    expect(wrapper.find('[data-test="create-form"]').exists()).toBe(true)
    await wrapper.find('[data-test="object-group"]').trigger('click')
    expect(wrapper.find('[data-test="create-form"]').exists()).toBe(false)
  })

  it('renders the create form directly under the Topics header so it stays visible with many topics', async () => {
    ;(api.listTopics as ReturnType<typeof vi.fn>).mockResolvedValue([
      { name: 'aaa', partitions: [] },
      { name: 'bbb', partitions: [] },
      { name: 'ccc', partitions: [] },
    ])
    ;(api.listConsumerGroups as ReturnType<typeof vi.fn>).mockResolvedValue([])
    const wrapper = mount(ConnectionTree, { props: { connections: [conn('a')] } })
    await expand(wrapper)
    await wrapper.find('[data-test="btn-create-object"]').trigger('click')
    const form = wrapper.find('[data-test="create-form"]').element
    const topics = wrapper.findAll('[data-test="topic-node"]').map((n) => n.element)
    expect(topics.length).toBe(3)
    for (const t of topics) {
      // The form must precede every topic node, not be buried at the bottom of the list.
      expect(form.compareDocumentPosition(t) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    }
  })

  it('keeps the topic name input case-sensitive (no autocapitalize on macOS WebKit)', async () => {
    ;(api.listTopics as ReturnType<typeof vi.fn>).mockResolvedValue([{ name: 'user-log', partitions: [] }])
    ;(api.listConsumerGroups as ReturnType<typeof vi.fn>).mockResolvedValue([])
    const wrapper = mount(ConnectionTree, { props: { connections: [conn('a')] } })
    await expand(wrapper)
    await wrapper.find('[data-test="btn-create-object"]').trigger('click')
    const input = wrapper.find('[data-test="create-name"]')
    expect(input.attributes('autocapitalize')).toBe('off')
    expect(input.attributes('autocorrect')).toBe('off')
    expect(input.attributes('autocomplete')).toBe('off')
    expect(input.attributes('spellcheck')).toBe('false')
  })

  it('keeps the fuzzy topic search input case-sensitive (no autocapitalize)', async () => {
    ;(api.listTopics as ReturnType<typeof vi.fn>).mockResolvedValue([{ name: 'user-log', partitions: [] }])
    ;(api.listConsumerGroups as ReturnType<typeof vi.fn>).mockResolvedValue([])
    const wrapper = mount(ConnectionTree, { props: { connections: [conn('a')] } })
    await expand(wrapper)
    const search = wrapper.find('[data-test="topic-search"]')
    expect(search.attributes('autocapitalize')).toBe('off')
    expect(search.attributes('autocorrect')).toBe('off')
    expect(search.attributes('autocomplete')).toBe('off')
    expect(search.attributes('spellcheck')).toBe('false')
  })

  it('creates a topic and reloads the topic list', async () => {
    const listTopics = api.listTopics as ReturnType<typeof vi.fn>
    listTopics
      .mockResolvedValueOnce([{ name: 'user-log', partitions: [] }])
      .mockResolvedValueOnce([
        { name: 'user-log', partitions: [] },
        { name: 'brand-new', partitions: [] },
      ])
    ;(api.listConsumerGroups as ReturnType<typeof vi.fn>).mockResolvedValue([])
    ;(api.createTopic as ReturnType<typeof vi.fn>).mockResolvedValue(undefined)
    const wrapper = mount(ConnectionTree, { props: { connections: [conn('a')] } })
    await expand(wrapper)
    await wrapper.find('[data-test="btn-create-object"]').trigger('click')
    await wrapper.find('[data-test="create-name"]').setValue('brand-new')
    await wrapper.find('[data-test="create-partitions"]').setValue(3)
    await wrapper.find('[data-test="create-replication"]').setValue(1)
    await wrapper.find('[data-test="btn-create-submit"]').trigger('click')
    await vi.waitFor(() => {
      expect(api.createTopic).toHaveBeenCalledWith({
        connection_id: 'a',
        topic: 'brand-new',
        partitions: 3,
        replication_factor: 1,
      })
    })
    await vi.waitFor(() => {
      expect(wrapper.findAll('[data-test="topic-name"]').map((n) => n.text())).toContain('brand-new')
    })
    expect(wrapper.find('[data-test="create-form"]').exists()).toBe(false)
  })

  it('rejects an empty topic name without calling the api', async () => {
    ;(api.listTopics as ReturnType<typeof vi.fn>).mockResolvedValue([])
    ;(api.listConsumerGroups as ReturnType<typeof vi.fn>).mockResolvedValue([])
    const wrapper = mount(ConnectionTree, { props: { connections: [conn('a')] } })
    await expand(wrapper)
    await wrapper.find('[data-test="btn-create-object"]').trigger('click')
    await wrapper.find('[data-test="btn-create-submit"]').trigger('click')
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="create-error"]').text()).toContain('不能为空')
    })
    expect(api.createTopic).not.toHaveBeenCalled()
  })

  it('deletes a topic after confirmation and reloads', async () => {
    ;(api.listTopics as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce([{ name: 'user-log', partitions: [] }])
      .mockResolvedValueOnce([])
    ;(api.listConsumerGroups as ReturnType<typeof vi.fn>).mockResolvedValue([])
    ;(api.deleteTopic as ReturnType<typeof vi.fn>).mockResolvedValue(undefined)
    const wrapper = mount(ConnectionTree, { props: { connections: [conn('a')] } })
    await expand(wrapper)
    await wrapper.find('[data-test="btn-delete-topic"]').trigger('click')
    expect(confirmDialog()).not.toBeNull()
    expect(confirmDialog()?.textContent).toContain('user-log')
    clickConfirmDialog('confirm-dialog-ok')
    await vi.waitFor(() => {
      expect(api.deleteTopic).toHaveBeenCalledWith({ connection_id: 'a', topic: 'user-log' })
    })
    await vi.waitFor(() => {
      expect(wrapper.findAll('[data-test="topic-node"]')).toHaveLength(0)
    })
  })

  it('on topic delete failure toasts the error and refreshes the list instead of the exclusive banner', async () => {
    // 删除超时=结果未知:服务端可能已删完。失败必须 1) toast 反馈(可自助
    // 刷新确认) 2) 重新拉取列表 3) 不设排他 tree-error——否则整棵树内容被
    // 一行错误替换,表现为「卡在错误显示上」。
    ;(api.listTopics as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce([{ name: 'user-log', partitions: [] }])
      .mockResolvedValueOnce([{ name: 'user-log', partitions: [] }])
    ;(api.listConsumerGroups as ReturnType<typeof vi.fn>).mockResolvedValue([])
    ;(api.deleteTopic as ReturnType<typeof vi.fn>).mockRejectedValue(
      new Error('delete topic: context deadline exceeded'),
    )
    const wrapper = mount(ConnectionTree, { props: { connections: [conn('a')] } })
    await expand(wrapper)
    await wrapper.find('[data-test="btn-delete-topic"]').trigger('click')
    clickConfirmDialog('confirm-dialog-ok')
    await vi.waitFor(() => {
      expect(useToastStore().message).toContain('context deadline exceeded')
    })
    // 失败后列表被重新拉取(listTopics 第二次调用)且仍显示该 topic。
    await vi.waitFor(() => {
      expect(wrapper.findAll('[data-test="topic-node"]').length).toBeGreaterThan(0)
    })
    expect((api.listTopics as ReturnType<typeof vi.fn>).mock.calls.length).toBe(2)
    expect(wrapper.find('[data-test="tree-error"]').exists()).toBe(false)
  })

  it('teleports the delete confirmation to body so it escapes the sidebar', async () => {
    ;(api.listTopics as ReturnType<typeof vi.fn>).mockResolvedValue([{ name: 'user-log', partitions: [] }])
    ;(api.listConsumerGroups as ReturnType<typeof vi.fn>).mockResolvedValue([])
    const wrapper = mount(ConnectionTree, { props: { connections: [conn('a')] } })
    await expand(wrapper)
    await wrapper.find('[data-test="btn-delete-topic"]').trigger('click')
    const inBody = document.body.querySelector('[data-test="confirm-dialog"]')
    expect(inBody).not.toBeNull()
    expect(inBody?.textContent).toContain('user-log')
  })

  it('skips deletion when confirmation is declined', async () => {
    ;(api.listTopics as ReturnType<typeof vi.fn>).mockResolvedValue([{ name: 'user-log', partitions: [] }])
    ;(api.listConsumerGroups as ReturnType<typeof vi.fn>).mockResolvedValue([])
    const wrapper = mount(ConnectionTree, { props: { connections: [conn('a')] } })
    await expand(wrapper)
    await wrapper.find('[data-test="btn-delete-topic"]').trigger('click')
    expect(confirmDialog()).not.toBeNull()
    clickConfirmDialog('confirm-dialog-cancel')
    expect(api.deleteTopic).not.toHaveBeenCalled()
    await vi.waitFor(() => {
      expect(confirmDialog()).toBeNull()
    })
  })

  it('deletes a consumer group after confirmation and reloads', async () => {
    ;(api.listTopics as ReturnType<typeof vi.fn>).mockResolvedValue([])
    ;(api.listConsumerGroups as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce([{ name: 'grp-1', state: 'Empty', topics: {} }])
      .mockResolvedValueOnce([])
    ;(api.deleteConsumerGroup as ReturnType<typeof vi.fn>).mockResolvedValue(undefined)
    const wrapper = mount(ConnectionTree, { props: { connections: [conn('a')] } })
    await expand(wrapper)
    await switchSection(wrapper, 'consumers')
    expect(wrapper.find('[data-test="btn-delete-group"]').exists()).toBe(true)
    await wrapper.find('[data-test="btn-delete-group"]').trigger('click')
    expect(confirmDialog()?.textContent).toContain('grp-1')
    clickConfirmDialog('confirm-dialog-ok')
    await vi.waitFor(() => {
      expect(api.deleteConsumerGroup).toHaveBeenCalledWith({ connection_id: 'a', group: 'grp-1' })
    })
    await vi.waitFor(() => {
      expect(wrapper.findAll('[data-test="group-node"]')).toHaveLength(0)
    })
  })

  it('shows a delete button for each consumer group', async () => {
    ;(api.listTopics as ReturnType<typeof vi.fn>).mockResolvedValue([])
    ;(api.listConsumerGroups as ReturnType<typeof vi.fn>).mockResolvedValue([
      { name: 'grp-1', state: 'Stable', topics: {} },
      { name: 'grp-2', state: 'Stable', topics: {} },
    ])
    const wrapper = mount(ConnectionTree, { props: { connections: [conn('a')] } })
    await expand(wrapper)
    await switchSection(wrapper, 'consumers')
    expect(wrapper.findAll('[data-test="btn-delete-group"]')).toHaveLength(2)
  })

  it('emits delete from the context menu and new', async () => {
    const wrapper = mount(ConnectionTree, { props: { connections: [conn('a')] } })
    await openConnMenu(wrapper, 'conn-a')
    clickCtxItem('conn-delete')
    await new Promise((r) => setTimeout(r, 0))
    expect(wrapper.emitted('delete')?.[0]).toEqual(['a'])
    await wrapper.find('[data-test="btn-new"]').trigger('click')
    expect(wrapper.emitted('new')).toBeTruthy()
  })
  it('shows a segmented control with counts after expanding', async () => {
    ;(api.listTopics as ReturnType<typeof vi.fn>).mockResolvedValue([
      { name: 'user-log', partitions: [] },
      { name: 'order-db', partitions: [] },
    ])
    ;(api.listConsumerGroups as ReturnType<typeof vi.fn>).mockResolvedValue([
      { name: 'grp-1', state: 'Stable', topics: {} },
      { name: 'grp-2', state: 'Stable', topics: {} },
      { name: 'grp-3', state: 'Empty', topics: {} },
    ])
    const wrapper = mount(ConnectionTree, { props: { connections: [conn('a')] } })
    await expand(wrapper)
    const topicsTab = wrapper.find('[data-test="section-tab-topics"]')
    const consumersTab = wrapper.find('[data-test="section-tab-consumers"]')
    expect(topicsTab.find('.segmented-label').text()).toBe('Topics')
    expect(topicsTab.find('.segmented-count').text()).toBe('2')
    expect(consumersTab.find('.segmented-label').text()).toBe('Consumers')
    expect(consumersTab.find('.segmented-count').text()).toBe('3')
  })

  it('defaults to the topics section and switches to consumers', async () => {
    ;(api.listTopics as ReturnType<typeof vi.fn>).mockResolvedValue([{ name: 'user-log', partitions: [] }])
    ;(api.listConsumerGroups as ReturnType<typeof vi.fn>).mockResolvedValue([{ name: 'grp-1', state: 'Stable', topics: {} }])
    const wrapper = mount(ConnectionTree, { props: { connections: [conn('a')] } })
    await expand(wrapper)
    expect(wrapper.findAll('[data-test="topic-node"]')).toHaveLength(1)
    expect(wrapper.findAll('[data-test="group-node"]')).toHaveLength(0)
    await switchSection(wrapper, 'consumers')
    expect(wrapper.findAll('[data-test="group-node"]')).toHaveLength(1)
    expect(wrapper.findAll('[data-test="topic-node"]')).toHaveLength(0)
    expect(wrapper.find('[data-test="section-tab-consumers"]').classes()).toContain('active')
    await switchSection(wrapper, 'topics')
    expect(wrapper.findAll('[data-test="topic-node"]')).toHaveLength(1)
    expect(wrapper.findAll('[data-test="group-node"]')).toHaveLength(0)
  })

  it('renders a status dot and no inline action buttons for each connection', () => {
    const wrapper = mount(ConnectionTree, { props: { connections: [conn('a')] } })
    expect(wrapper.findAll('[data-test="conn-status-dot"]')).toHaveLength(1)
    // 行内操作(连接/健康/监控/编辑/删除)已全部收敛进右键菜单,行内仅剩
    // 展开箭头 + 状态点 + 名称 + 类型徽标,不再渲染任何按钮。
    expect(wrapper.find('[data-test="btn-connect"]').exists()).toBe(false)
    expect(wrapper.find('[data-test="btn-cluster-health"]').exists()).toBe(false)
    expect(wrapper.find('[data-test="btn-es-monitor"]').exists()).toBe(false)
    expect(wrapper.find('[data-test="btn-edit-connection"]').exists()).toBe(false)
    expect(wrapper.find('[data-test="btn-delete"]').exists()).toBe(false)
  })

  it('shows the type-specific color class on the dot when connected', () => {
    const store = useConnectionsStore()
    store.setStatus('a', 'connected')
    store.setStatus('m', 'connected')
    const wrapper = mount(ConnectionTree, {
      props: { connections: [conn('a'), { ...conn('m'), type: 'es' }] },
    })
    const dots = wrapper.findAll('[data-test="conn-status-dot"]')
    expect(dots[0].classes()).toContain('conn-status-kafka')
    expect(dots[1].classes()).toContain('conn-status-es')
    expect(dots[0].attributes('data-status')).toBe('connected')
  })

  it('marks the dot as error when the connection status is error', () => {
    const store = useConnectionsStore()
    store.setStatus('a', 'error')
    const wrapper = mount(ConnectionTree, { props: { connections: [conn('a')] } })
    const dot = wrapper.find('[data-test="conn-status-dot"]')
    expect(dot.attributes('data-status')).toBe('error')
    expect(dot.classes()).toContain('conn-status-error')
  })

  it('connects a disconnected connection via the context menu 打开连接', async () => {
    const store = useConnectionsStore()
    const wrapper = mount(ConnectionTree, { props: { connections: [conn('a')] } })
    await openConnMenu(wrapper, 'conn-a')
    expect(document.body.querySelector('[data-test="context-item-conn-toggle"]')?.textContent).toBe('打开连接')
    clickCtxItem('conn-toggle')
    await vi.waitFor(() => {
      expect(api.connect).toHaveBeenCalledWith('a')
    })
    await vi.waitFor(() => {
      expect(store.statusById['a']).toBe('connected')
    })
  })

  it('disconnects a connected connection via the context menu 断开连接', async () => {
    const store = useConnectionsStore()
    store.setStatus('a', 'connected')
    const wrapper = mount(ConnectionTree, { props: { connections: [conn('a')] } })
    await openConnMenu(wrapper, 'conn-a')
    // 已连接时首项文案切换为「断开连接」。
    expect(document.body.querySelector('[data-test="context-item-conn-toggle"]')?.textContent).toBe('断开连接')
    clickCtxItem('conn-toggle')
    await vi.waitFor(() => {
      expect(api.disconnect).toHaveBeenCalledWith('a')
    })
    await vi.waitFor(() => {
      expect(store.statusById['a']).toBe('disconnected')
    })
  })

  it('does not expand the row on right-click', async () => {
    const wrapper = mount(ConnectionTree, { props: { connections: [conn('a')] } })
    await openConnMenu(wrapper, 'conn-a')
    expect(wrapper.find('[data-test="conn-caret"]').classes()).not.toContain('open')
  })

  // --- 连接右键菜单结构(行内按钮收敛后的专项回归锁) ---

  it('kafka 连接菜单:打开连接/集群健康/分隔线/编辑/删除,且无集群监控', async () => {
    const wrapper = mount(ConnectionTree, { props: { connections: [conn('a')] } })
    await openConnMenu(wrapper, 'conn-a')
    const menu = document.body.querySelector('[data-test="context-menu"]') as HTMLElement
    // 顺序固定:类型专属项与编辑/删除之间以分隔线分组。
    const tests = Array.from(menu.children).map((n) => n.getAttribute('data-test'))
    expect(tests).toEqual([
      'context-item-conn-toggle',
      'context-item-conn-health',
      'context-separator',
      'context-item-conn-edit',
      'context-item-conn-delete',
    ])
    const labels = Array.from(menu.querySelectorAll('.context-item')).map((n) => n.textContent)
    expect(labels).toEqual(['打开连接', '集群健康', '编辑连接', '删除连接'])
    // kafka 不渲染 es 专属的集群监控。
    expect(document.body.querySelector('[data-test="context-item-conn-es-monitor"]')).toBeNull()
  })

  it('es 连接菜单:含集群监控、无集群健康', async () => {
    const api2 = fakeApi({ listEsIndices: vi.fn(async () => []) })
    setApi(api2)
    const wrapper = mount(ConnectionTree, { props: { connections: [esConn('es')] } })
    await openConnMenu(wrapper, 'conn-es')
    const menu = document.body.querySelector('[data-test="context-menu"]') as HTMLElement
    const tests = Array.from(menu.children).map((n) => n.getAttribute('data-test'))
    expect(tests).toEqual([
      'context-item-conn-toggle',
      'context-item-conn-es-monitor',
      'context-separator',
      'context-item-conn-edit',
      'context-item-conn-delete',
    ])
    expect(document.body.querySelector('[data-test="context-item-conn-health"]')).toBeNull()
  })

  it('mysql 连接菜单:无类型专属项,仅 打开连接/分隔线/编辑/删除', async () => {
    const wrapper = mount(ConnectionTree, { props: { connections: [conn('m', 'mysql')] } })
    await openConnMenu(wrapper, 'conn-m')
    const menu = document.body.querySelector('[data-test="context-menu"]') as HTMLElement
    const tests = Array.from(menu.children).map((n) => n.getAttribute('data-test'))
    expect(tests).toEqual([
      'context-item-conn-toggle',
      'context-separator',
      'context-item-conn-edit',
      'context-item-conn-delete',
    ])
    expect(document.body.querySelector('[data-test="context-item-conn-health"]')).toBeNull()
    expect(document.body.querySelector('[data-test="context-item-conn-es-monitor"]')).toBeNull()
  })

  it('marks a connection connected after a successful expand load', async () => {
    ;(api.listTopics as ReturnType<typeof vi.fn>).mockResolvedValue([{ name: 'user-log', partitions: [] }])
    ;(api.listConsumerGroups as ReturnType<typeof vi.fn>).mockResolvedValue([])
    const store = useConnectionsStore()
    const wrapper = mount(ConnectionTree, { props: { connections: [conn('a')] } })
    await wrapper.find('[data-test="conn-caret"]').trigger('click')
    await vi.waitFor(() => {
      expect(store.statusById['a']).toBe('connected')
    })
  })

  it('marks a connection as error when the expand load fails', async () => {
    ;(api.listTopics as ReturnType<typeof vi.fn>).mockRejectedValue(new Error('boom'))
    ;(api.listConsumerGroups as ReturnType<typeof vi.fn>).mockResolvedValue([])
    const store = useConnectionsStore()
    const wrapper = mount(ConnectionTree, { props: { connections: [conn('a')] } })
    await wrapper.find('[data-test="conn-caret"]').trigger('click')
    await vi.waitFor(() => {
      expect(store.statusById['a']).toBe('error')
    })
  })

  it('toggles multi-select mode showing checkboxes and batch controls', async () => {
    ;(api.listTopics as ReturnType<typeof vi.fn>).mockResolvedValue([
      { name: 't1', partitions: [] },
      { name: 't2', partitions: [] },
    ])
    ;(api.listConsumerGroups as ReturnType<typeof vi.fn>).mockResolvedValue([])
    const wrapper = mount(ConnectionTree, { props: { connections: [conn('a')] } })
    await expand(wrapper)
    expect(wrapper.find('[data-test="topic-check-t1"]').exists()).toBe(false)
    expect(wrapper.find('[data-test="select-all-topics"]').exists()).toBe(false)
    expect(wrapper.find('[data-test="batch-delete-topics"]').exists()).toBe(false)

    await wrapper.find('[data-test="select-mode-toggle"]').trigger('click')
    expect(wrapper.find('[data-test="topic-check-t1"]').exists()).toBe(true)
    expect(wrapper.find('[data-test="topic-check-t2"]').exists()).toBe(true)
    expect(wrapper.find('[data-test="select-all-topics"]').exists()).toBe(true)
    expect(wrapper.find('[data-test="batch-delete-topics"]').exists()).toBe(true)

    await wrapper.find('[data-test="select-mode-toggle"]').trigger('click')
    expect(wrapper.find('[data-test="topic-check-t1"]').exists()).toBe(false)
    expect(wrapper.find('[data-test="select-all-topics"]').exists()).toBe(false)
    expect(wrapper.find('[data-test="batch-delete-topics"]').exists()).toBe(false)
  })

  it('selects all topics and reflects the count on the delete button', async () => {
    ;(api.listTopics as ReturnType<typeof vi.fn>).mockResolvedValue([
      { name: 't1', partitions: [] },
      { name: 't2', partitions: [] },
      { name: 't3', partitions: [] },
    ])
    ;(api.listConsumerGroups as ReturnType<typeof vi.fn>).mockResolvedValue([])
    const wrapper = mount(ConnectionTree, { props: { connections: [conn('a')] } })
    await expand(wrapper)
    await wrapper.find('[data-test="select-mode-toggle"]').trigger('click')

    const del = wrapper.find('[data-test="batch-delete-topics"]')
    expect((del.element as HTMLButtonElement).disabled).toBe(true)
    expect(del.text()).toContain('删除(0)')

    await wrapper.find('[data-test="select-all-topics"]').trigger('click')
    const delAll = wrapper.find('[data-test="batch-delete-topics"]')
    expect(delAll.text()).toContain('删除(3)')
    expect((delAll.element as HTMLButtonElement).disabled).toBe(false)

    await wrapper.find('[data-test="topic-check-t1"]').trigger('click')
    expect(wrapper.find('[data-test="batch-delete-topics"]').text()).toContain('删除(2)')
  })

  it('batch deletes after confirmation and shows per-topic feedback', async () => {
    ;(api.listTopics as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce([
        { name: 't1', partitions: [] },
        { name: 't2', partitions: [] },
        { name: 't3', partitions: [] },
      ])
      .mockResolvedValue([{ name: 't3', partitions: [] }])
    ;(api.listConsumerGroups as ReturnType<typeof vi.fn>).mockResolvedValue([])
    ;(api.deleteTopics as ReturnType<typeof vi.fn>).mockResolvedValue([
      { name: 't1', error: '' },
      { name: 't2', error: 'UNKNOWN_TOPIC_OR_PARTITION' },
    ])
    const wrapper = mount(ConnectionTree, { props: { connections: [conn('a')] } })
    await expand(wrapper)
    await wrapper.find('[data-test="select-mode-toggle"]').trigger('click')
    await wrapper.find('[data-test="topic-check-t1"]').trigger('click')
    await wrapper.find('[data-test="topic-check-t2"]').trigger('click')
    await wrapper.find('[data-test="batch-delete-topics"]').trigger('click')

    expect(confirmDialog()).not.toBeNull()
    expect(confirmDialog()?.textContent).toContain('2 个 Topic')

    clickConfirmDialog('confirm-dialog-ok')
    await vi.waitFor(() => {
      expect(api.deleteTopics).toHaveBeenCalledWith({ connection_id: 'a', names: ['t1', 't2'] })
    })
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="batch-delete-summary"]').text()).toContain('成功 1 / 失败 1')
    })
    const failures = wrapper.find('[data-test="batch-delete-failures"]')
    expect(failures.text()).toContain('t2')
    expect(failures.text()).toContain('UNKNOWN_TOPIC_OR_PARTITION')
    // The tree refreshed (only t3 remains) and the selection was cleared.
    await vi.waitFor(() => {
      expect(wrapper.findAll('[data-test="topic-name"]').map((n) => n.text())).toEqual(['t3'])
    })
    expect(wrapper.find('[data-test="batch-delete-topics"]').text()).toContain('删除(0)')
  })

  it('skips feedback and reload when the connection collapses before the batch delete finishes', async () => {
    ;(api.listTopics as ReturnType<typeof vi.fn>).mockResolvedValue([
      { name: 't1', partitions: [] },
      { name: 't2', partitions: [] },
    ])
    ;(api.listConsumerGroups as ReturnType<typeof vi.fn>).mockResolvedValue([])
    let resolveDelete!: (v: { name: string; error: string }[]) => void
    ;(api.deleteTopics as ReturnType<typeof vi.fn>).mockImplementation(
      () =>
        new Promise((res) => {
          resolveDelete = res
        }),
    )
    const wrapper = mount(ConnectionTree, { props: { connections: [conn('a')] } })
    await expand(wrapper)
    await wrapper.find('[data-test="select-mode-toggle"]').trigger('click')
    await wrapper.find('[data-test="topic-check-t1"]').trigger('click')
    await wrapper.find('[data-test="batch-delete-topics"]').trigger('click')
    clickConfirmDialog('confirm-dialog-ok')
    await vi.waitFor(() => {
      expect(api.deleteTopics).toHaveBeenCalledWith({ connection_id: 'a', names: ['t1'] })
    })
    // 删除在途时折叠连接：完成回调应跳过反馈与 reload。
    await wrapper.find('[data-test="conn-caret"]').trigger('click')
    expect(wrapper.find('[data-test="conn-caret"]').classes()).not.toContain('open')
    resolveDelete([{ name: 't1', error: '' }])
    await flushPromises()
    // 跳过 reload：展开时那次加载是唯一的 listTopics 调用。
    expect(vi.mocked(api.listTopics).mock.calls.length).toBe(1)
    // 重新展开后也不出现残留的删除反馈。
    await wrapper.find('[data-test="conn-caret"]').trigger('click')
    await vi.waitFor(() => {
      expect(wrapper.findAll('[data-test="topic-node"]')).toHaveLength(2)
    })
    expect(wrapper.find('[data-test="batch-delete-summary"]').exists()).toBe(false)
  })

  it('skips batch deletion when confirmation is declined', async () => {
    ;(api.listTopics as ReturnType<typeof vi.fn>).mockResolvedValue([
      { name: 't1', partitions: [] },
      { name: 't2', partitions: [] },
    ])
    ;(api.listConsumerGroups as ReturnType<typeof vi.fn>).mockResolvedValue([])
    const wrapper = mount(ConnectionTree, { props: { connections: [conn('a')] } })
    await expand(wrapper)
    await wrapper.find('[data-test="select-mode-toggle"]').trigger('click')
    await wrapper.find('[data-test="select-all-topics"]').trigger('click')
    await wrapper.find('[data-test="batch-delete-topics"]').trigger('click')
    expect(confirmDialog()).not.toBeNull()
    clickConfirmDialog('confirm-dialog-cancel')
    expect(api.deleteTopics).not.toHaveBeenCalled()
    await vi.waitFor(() => {
      expect(confirmDialog()).toBeNull()
    })
    // The selection survives a declined confirmation.
    expect(wrapper.find('[data-test="batch-delete-topics"]').text()).toContain('删除(2)')
  })

  it('clears the selection when leaving multi-select mode', async () => {
    ;(api.listTopics as ReturnType<typeof vi.fn>).mockResolvedValue([
      { name: 't1', partitions: [] },
      { name: 't2', partitions: [] },
    ])
    ;(api.listConsumerGroups as ReturnType<typeof vi.fn>).mockResolvedValue([])
    const wrapper = mount(ConnectionTree, { props: { connections: [conn('a')] } })
    await expand(wrapper)
    await wrapper.find('[data-test="select-mode-toggle"]').trigger('click')
    await wrapper.find('[data-test="select-all-topics"]').trigger('click')
    expect(wrapper.find('[data-test="batch-delete-topics"]').text()).toContain('删除(2)')
    await wrapper.find('[data-test="select-mode-toggle"]').trigger('click')
    await wrapper.find('[data-test="select-mode-toggle"]').trigger('click')
    expect(wrapper.find('[data-test="batch-delete-topics"]').text()).toContain('删除(0)')
  })

  it('select-all only picks the topics left visible by the search filter', async () => {
    ;(api.listTopics as ReturnType<typeof vi.fn>).mockResolvedValue([
      { name: 'user-log', partitions: [] },
      { name: 'user-events', partitions: [] },
      { name: 'order-db', partitions: [] },
    ])
    ;(api.listConsumerGroups as ReturnType<typeof vi.fn>).mockResolvedValue([])
    const wrapper = mount(ConnectionTree, { props: { connections: [conn('a')] } })
    await expand(wrapper)
    await wrapper.find('[data-test="topic-search"]').setValue('user')
    await wrapper.find('[data-test="select-mode-toggle"]').trigger('click')
    await wrapper.find('[data-test="select-all-topics"]').trigger('click')
    expect(wrapper.find('[data-test="batch-delete-topics"]').text()).toContain('删除(2)')
    expect(api.deleteTopics).not.toHaveBeenCalled()
  })

  it('exports the full topic list as CSV even when the search filter matches nothing', async () => {
    ;(api.listTopics as ReturnType<typeof vi.fn>).mockResolvedValue([
      { name: 't1', partitions: [{ id: 0, leader: 0, replicas: [], isr: [] }] },
      { name: 't2', partitions: [{ id: 0, leader: 0, replicas: [], isr: [] }, { id: 1, leader: 0, replicas: [], isr: [] }, { id: 2, leader: 0, replicas: [], isr: [] }] },
    ])
    ;(api.listConsumerGroups as ReturnType<typeof vi.fn>).mockResolvedValue([])
    const wrapper = mount(ConnectionTree, { props: { connections: [conn('a')] } })
    await expand(wrapper)
    await wrapper.find('[data-test="topic-search"]').setValue('zzz')
    expect(wrapper.findAll('[data-test="topic-node"]')).toHaveLength(0)

    await wrapper.find('[data-test="export-topics"]').trigger('click')
    expect(vi.mocked(saveFile)).toHaveBeenCalledTimes(1)
    expect(vi.mocked(saveFile)).toHaveBeenCalledWith(
      'topics-conn-a',
      expect.stringContaining('topic,partitions'),
      CSV_MIME,
    )
    const csv = vi.mocked(saveFile).mock.calls[0][1]
    expect(csv).toContain('t1,1')
    expect(csv).toContain('t2,3')
  })

  it('shows redis and clickhouse in the type metadata table', () => {
    const ch = { ...conn('ch'), type: 'clickhouse' as const }
    const rd = { ...conn('rd'), type: 'redis' as const }
    const wrapper = mount(ConnectionTree, { props: { connections: [ch, rd] } })
    expect(wrapper.findAll('[data-test="conn-type"]').map((n) => n.text())).toEqual(['ClickHouse', 'Redis'])
  })

  it('shows the TiDB label for a tidb connection', () => {
    const wrapper = mount(ConnectionTree, { props: { connections: [{ ...conn('t'), type: 'tidb' as const }] } })
    expect(wrapper.findAll('[data-test="conn-type"]').map((n) => n.text())).toEqual(['TiDB'])
  })

  const mysqlConn = (id: string, type: 'mysql' | 'tidb' = 'mysql'): Connection => ({
    id, name: `conn-${id}`, type,
    config: { host: 'h.internal', port: 3306, username: 'app', password: '', database: '', tls_mode: 'disabled' },
    sort_order: 0, created_at: 1, updated_at: 1,
  })

  it('lists mysql databases when a mysql connection expands', async () => {
    const api2 = fakeApi({
      listMysqlDatabases: vi.fn(async () => ['default', 'shop']),
    })
    setApi(api2)
    const wrapper = mount(ConnectionTree, { props: { connections: [mysqlConn('my')] } })
    await wrapper.find('[data-test="conn-caret"]').trigger('click')
    await vi.waitFor(() => {
      expect(wrapper.findAll('[data-test="mysql-db-node"]')).toHaveLength(2)
    })
    expect(api2.listMysqlDatabases).toHaveBeenCalledWith('my')
    expect(api2.listTopics).not.toHaveBeenCalled()
    expect(wrapper.findAll('[data-test="mysql-db-name"]').map((n) => n.text())).toEqual(['default', 'shop'])
  })

  it('expands a tidb connection into databases like mysql', async () => {
    const api2 = fakeApi({
      listMysqlDatabases: vi.fn(async () => ['app']),
    })
    setApi(api2)
    const wrapper = mount(ConnectionTree, { props: { connections: [mysqlConn('t', 'tidb')] } })
    await wrapper.find('[data-test="conn-caret"]').trigger('click')
    await vi.waitFor(() => {
      expect(wrapper.findAll('[data-test="mysql-db-node"]')).toHaveLength(1)
    })
    expect(api2.listMysqlDatabases).toHaveBeenCalledWith('t')
    expect(api2.listTopics).not.toHaveBeenCalled()
  })

  it('lazily loads mysql tables when a database node expands', async () => {
    const api2 = fakeApi({
      listMysqlDatabases: vi.fn(async () => ['shop']),
      listMysqlTables: vi.fn(async () => [{ name: 'users', engine: 'InnoDB', table_rows: 12 }]),
    })
    setApi(api2)
    const wrapper = mount(ConnectionTree, { props: { connections: [mysqlConn('my')] } })
    await wrapper.find('[data-test="conn-caret"]').trigger('click')
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="mysql-db-node"]').exists()).toBe(true)
    })
    // 展开连接只拉数据库,表在数据库节点展开时才懒加载。
    expect(api2.listMysqlTables).not.toHaveBeenCalled()
    await wrapper.find('[data-test="mysql-db-node"]').trigger('click')
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="mysql-table-node"]').exists()).toBe(true)
    })
    expect(api2.listMysqlTables).toHaveBeenCalledWith({ connection_id: 'my', database: 'shop' })
    expect(wrapper.find('[data-test="mysql-table-name"]').text()).toBe('users')
    expect(wrapper.find('[data-test="mysql-table-engine"]').text()).toBe('InnoDB')
    // 近似行数徽标(table_rows 非 null 时显示)。
    expect(wrapper.find('[data-test="mysql-table-rows"]').text()).toBe(formatBytes(12))
  })

  it('emits open-mysql-table with connection, database and table on table node double click', async () => {
    const api2 = fakeApi({
      listMysqlDatabases: vi.fn(async () => ['shop']),
      listMysqlTables: vi.fn(async () => [{ name: 'users', engine: 'InnoDB', table_rows: null }]),
    })
    setApi(api2)
    const wrapper = mount(ConnectionTree, { props: { connections: [mysqlConn('my')] } })
    await wrapper.find('[data-test="conn-caret"]').trigger('click')
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="mysql-db-node"]').exists()).toBe(true)
    })
    await wrapper.find('[data-test="mysql-db-node"]').trigger('click')
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="mysql-table-node"]').exists()).toBe(true)
    })
    // table_rows 为 null(引擎无法给出近似行数)时不渲染行数徽标。
    expect(wrapper.find('[data-test="mysql-table-rows"]').exists()).toBe(false)
    await wrapper.find('[data-test="mysql-table-node"]').trigger('dblclick')
    expect(wrapper.emitted('open-mysql-table')?.[0]).toEqual(['my', 'shop', 'users'])
  })

  it('fuzzy filters mysql tables inside an expanded database', async () => {
    const api2 = fakeApi({
      listMysqlDatabases: vi.fn(async () => ['shop']),
      listMysqlTables: vi.fn(async () => [
        { name: 'user_events', engine: 'InnoDB', table_rows: 10 },
        { name: 'order_events', engine: 'InnoDB', table_rows: 20 },
        { name: 'dim_date', engine: 'MyISAM', table_rows: null },
      ]),
    })
    setApi(api2)
    const wrapper = mount(ConnectionTree, { props: { connections: [mysqlConn('my')] } })
    await wrapper.find('[data-test="conn-caret"]').trigger('click')
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="mysql-db-node"]').exists()).toBe(true)
    })
    await wrapper.find('[data-test="mysql-db-node"]').trigger('click')
    await vi.waitFor(() => {
      expect(wrapper.findAll('[data-test="mysql-table-node"]')).toHaveLength(3)
    })
    // 未过滤时计数徽标显示表总数,过滤后显示「可见/总数」。
    expect(wrapper.find('[data-test="mysql-db-count"]').text()).toBe('3')
    await wrapper.find('[data-test="mysql-table-filter"]').setValue('events')
    await vi.waitFor(() => {
      expect(wrapper.findAll('[data-test="mysql-table-node"]')).toHaveLength(2)
    })
    expect(wrapper.findAll('[data-test="mysql-table-name"]').map((n) => n.text())).toEqual(['user_events', 'order_events'])
    expect(wrapper.find('[data-test="mysql-db-count"]').text()).toBe('2/3')
    // 过滤后的表节点仍可双击打开。
    await wrapper.findAll('[data-test="mysql-table-node"]')[0].trigger('dblclick')
    expect(wrapper.emitted('open-mysql-table')?.[0]).toEqual(['my', 'shop', 'user_events'])
  })

  it('marks the mysql connection as error and shows the message when listing databases fails', async () => {
    const api2 = fakeApi({
      listMysqlDatabases: vi.fn(async () => {
        throw new Error('dial tcp 127.0.0.1:3306 failed')
      }),
    })
    setApi(api2)
    const store = useConnectionsStore()
    const wrapper = mount(ConnectionTree, { props: { connections: [mysqlConn('my')] } })
    await wrapper.find('[data-test="conn-caret"]').trigger('click')
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="tree-error"]').text()).toBe('dial tcp 127.0.0.1:3306 failed')
      expect(store.statusById['my']).toBe('error')
    })
  })

  it('shows the error when lazy loading mysql tables fails', async () => {
    const api2 = fakeApi({
      listMysqlDatabases: vi.fn(async () => ['shop']),
      listMysqlTables: vi.fn(async () => {
        throw new Error('table load failed')
      }),
    })
    setApi(api2)
    const wrapper = mount(ConnectionTree, { props: { connections: [mysqlConn('my')] } })
    await wrapper.find('[data-test="conn-caret"]').trigger('click')
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="mysql-db-node"]').exists()).toBe(true)
    })
    await wrapper.find('[data-test="mysql-db-node"]').trigger('click')
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="tree-error"]').text()).toBe('table load failed')
    })
  })

  it('shows the empty hint when a mysql database has no tables', async () => {
    const api2 = fakeApi({
      listMysqlDatabases: vi.fn(async () => ['shop']),
      listMysqlTables: vi.fn(async () => []),
    })
    setApi(api2)
    const wrapper = mount(ConnectionTree, { props: { connections: [mysqlConn('my')] } })
    await wrapper.find('[data-test="conn-caret"]').trigger('click')
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="mysql-db-node"]').exists()).toBe(true)
    })
    await wrapper.find('[data-test="mysql-db-node"]').trigger('click')
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="mysql-table-empty"]').text()).toBe('（无表）')
    })
  })

  async function expandOneMysqlTable(wrapper: VueWrapper): Promise<void> {
    await wrapper.find('[data-test="conn-caret"]').trigger('click')
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="mysql-db-node"]').exists()).toBe(true)
    })
    await wrapper.find('[data-test="mysql-db-node"]').trigger('click')
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="mysql-table-node"]').exists()).toBe(true)
    })
  }

  it('shows the five mysql table context menu items on right-click', async () => {
    setApi(fakeApi({
      listMysqlDatabases: vi.fn(async () => ['shop']),
      listMysqlTables: vi.fn(async () => [{ name: 'users', engine: 'InnoDB', table_rows: 3 }]),
    }))
    const wrapper = mount(ConnectionTree, { props: { connections: [mysqlConn('my')] } })
    await expandOneMysqlTable(wrapper)
    expect(document.body.querySelector('[data-test="context-menu"]')).toBeNull()
    await wrapper.find('[data-test="mysql-table-node"]').trigger('contextmenu', { clientX: 10, clientY: 20 })
    const keys = Array.from(document.body.querySelectorAll('[data-test^="context-item-"]')).map((n) => n.getAttribute('data-test'))
    expect(keys).toEqual([
      'context-item-open-mysql-table',
      'context-item-mysql-edit-columns',
      'context-item-mysql-export',
      'context-item-mysql-truncate',
      'context-item-mysql-drop',
    ])
  })

  it('drops a mysql table from the context menu after confirmation and refetches the table list', async () => {
    const mysqlDropTable = vi.fn(async () => {})
    const listMysqlTables = vi
      .fn()
      .mockResolvedValueOnce([{ name: 'users', engine: 'InnoDB', table_rows: 1 }, { name: 'orders', engine: 'InnoDB', table_rows: 2 }])
      .mockResolvedValue([{ name: 'orders', engine: 'InnoDB', table_rows: 2 }])
    setApi(fakeApi({ listMysqlDatabases: vi.fn(async () => ['shop']), listMysqlTables, mysqlDropTable }))
    const wrapper = mount(ConnectionTree, { props: { connections: [mysqlConn('my')] } })
    await expandOneMysqlTable(wrapper)
    expect(wrapper.findAll('[data-test="mysql-table-node"]')).toHaveLength(2)
    await wrapper.findAll('[data-test="mysql-table-node"]')[0].trigger('contextmenu', { clientX: 10, clientY: 20 })
    ;(document.body.querySelector('[data-test="context-item-mysql-drop"]') as HTMLElement).click()
    await vi.waitFor(() => {
      expect(confirmDialog()).not.toBeNull()
    })
    // 危险确认文案含 db.table 与「不可恢复」。
    expect(confirmDialog()?.textContent).toContain('shop.users')
    expect(confirmDialog()?.textContent).toContain('不可恢复')
    clickConfirmDialog('confirm-dialog-ok')
    await vi.waitFor(() => {
      expect(mysqlDropTable).toHaveBeenCalledWith({ connection_id: 'my', database: 'shop', table: 'users' })
    })
    // 删除后重拉该库表清单,被删表消失。
    await vi.waitFor(() => {
      expect(wrapper.findAll('[data-test="mysql-table-name"]').map((n) => n.text())).toEqual(['orders'])
    })
    expect(listMysqlTables).toHaveBeenCalledTimes(2)
  })

  it('truncates a mysql table from the context menu after confirmation and refetches the table list', async () => {
    const mysqlTruncateTable = vi.fn(async () => {})
    const listMysqlTables = vi.fn(async () => [{ name: 'users', engine: 'InnoDB', table_rows: 1 }])
    setApi(fakeApi({ listMysqlDatabases: vi.fn(async () => ['shop']), listMysqlTables, mysqlTruncateTable }))
    const wrapper = mount(ConnectionTree, { props: { connections: [mysqlConn('my')] } })
    await expandOneMysqlTable(wrapper)
    await wrapper.find('[data-test="mysql-table-node"]').trigger('contextmenu', { clientX: 10, clientY: 20 })
    ;(document.body.querySelector('[data-test="context-item-mysql-truncate"]') as HTMLElement).click()
    await vi.waitFor(() => {
      expect(confirmDialog()).not.toBeNull()
    })
    expect(confirmDialog()?.textContent).toContain('shop.users')
    expect(confirmDialog()?.textContent).toContain('清空')
    clickConfirmDialog('confirm-dialog-ok')
    await vi.waitFor(() => {
      expect(mysqlTruncateTable).toHaveBeenCalledWith({ connection_id: 'my', database: 'shop', table: 'users' })
    })
    await vi.waitFor(() => {
      expect(listMysqlTables).toHaveBeenCalledTimes(2)
    })
  })

  it('opens the export dialog from the 导出表 menu and exports via mysqlExportTable and saveFile', async () => {
    localStorage.clear()
    const mysqlExportTable = vi.fn(async () => ({ filename: 'users_20260928.sql', content: 'CREATE TABLE `users` (`id` int);' }))
    setApi(fakeApi({
      listMysqlDatabases: vi.fn(async () => ['shop']),
      listMysqlTables: vi.fn(async () => [{ name: 'users', engine: 'InnoDB', table_rows: 1 }]),
      mysqlExportTable,
    }))
    const wrapper = mount(ConnectionTree, { props: { connections: [mysqlConn('my')] } })
    await expandOneMysqlTable(wrapper)
    await wrapper.find('[data-test="mysql-table-node"]').trigger('contextmenu', { clientX: 10, clientY: 20 })
    ;(document.body.querySelector('[data-test="context-item-mysql-export"]') as HTMLElement).click()
    // 菜单点击只打开选项弹窗,不直接发起导出;弹窗内展示 db.table。
    await vi.waitFor(() => {
      expect(document.body.querySelector('[data-test="mysql-export-dialog"]')).not.toBeNull()
    })
    expect(document.body.querySelector('[data-test="mysql-export-dialog"]')?.textContent).toContain('shop.users')
    expect(mysqlExportTable).not.toHaveBeenCalled()
    ;(document.body.querySelector('[data-test="btn-export-confirm"]') as HTMLElement).click()
    await vi.waitFor(() => {
      expect(mysqlExportTable).toHaveBeenCalledWith({
        connection_id: 'my',
        database: 'shop',
        table: 'users',
        include_ddl: true,
        include_data: true,
        insert_per_row: false,
        drop_table_if_exists: false,
        strip_auto_increment: false,
        include_create_db: false,
      })
    })
    await vi.waitFor(() => {
      expect(vi.mocked(saveFile)).toHaveBeenCalledWith('users_20260928.sql', 'CREATE TABLE `users` (`id` int);', 'application/sql')
    })
  })

  it('opens the structure dialog from the 编辑表字段 menu item', async () => {
    const mysqlTableColumns = vi.fn(async () => ({ columns: [], ddl: '' }))
    setApi(fakeApi({
      listMysqlDatabases: vi.fn(async () => ['shop']),
      listMysqlTables: vi.fn(async () => [{ name: 'users', engine: 'InnoDB', table_rows: 1 }]),
      mysqlTableColumns,
    }))
    const wrapper = mount(ConnectionTree, { props: { connections: [mysqlConn('my')] } })
    await expandOneMysqlTable(wrapper)
    expect(document.body.querySelector('[data-test="mysql-structure-dialog"]')).toBeNull()
    await wrapper.find('[data-test="mysql-table-node"]').trigger('contextmenu', { clientX: 10, clientY: 20 })
    ;(document.body.querySelector('[data-test="context-item-mysql-edit-columns"]') as HTMLElement).click()
    await vi.waitFor(() => {
      expect(document.body.querySelector('[data-test="mysql-structure-dialog"]')).not.toBeNull()
    })
    expect(mysqlTableColumns).toHaveBeenCalledWith({ connection_id: 'my', database: 'shop', table: 'users' })
  })

  // --- Hive 二级树(与 MySQL 同构:库 → 表,懒加载 + 模糊过滤 + 右键菜单) ---

  const hiveConn = (id: string): Connection => ({
    id, name: `conn-${id}`, type: 'hive',
    config: { host: 'h.internal', port: 10000, auth_mode: 'nosasl' } as Connection['config'],
    sort_order: 0, created_at: 1, updated_at: 1,
  })

  async function expandOneHiveTable(wrapper: VueWrapper): Promise<void> {
    await wrapper.find('[data-test="conn-caret"]').trigger('click')
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="hive-db-node"]').exists()).toBe(true)
    })
    await wrapper.find('[data-test="hive-db-node"]').trigger('click')
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="hive-table-node"]').exists()).toBe(true)
    })
  }

  it('shows the Hive label with its bee icon for a hive connection', () => {
    const wrapper = mount(ConnectionTree, { props: { connections: [hiveConn('hv')] } })
    expect(wrapper.findAll('[data-test="conn-type"]').map((n) => n.text())).toEqual(['Hive'])
    // 类型徽标走 hive 专属样式类。
    expect(wrapper.find('[data-test="conn-type"]').classes()).toContain('conn-type-hive')
  })

  it('lists hive databases when a hive connection expands', async () => {
    const api2 = fakeApi({
      listHiveDatabases: vi.fn(async () => ['default', 'ods']),
    })
    setApi(api2)
    const wrapper = mount(ConnectionTree, { props: { connections: [hiveConn('hv')] } })
    await wrapper.find('[data-test="conn-caret"]').trigger('click')
    await vi.waitFor(() => {
      expect(wrapper.findAll('[data-test="hive-db-node"]')).toHaveLength(2)
    })
    expect(api2.listHiveDatabases).toHaveBeenCalledWith('hv')
    expect(api2.listTopics).not.toHaveBeenCalled()
    expect(wrapper.findAll('[data-test="hive-db-name"]').map((n) => n.text())).toEqual(['default', 'ods'])
  })

  it('lazily loads hive tables when a database node expands and emits open-hive-table on double click', async () => {
    const api2 = fakeApi({
      listHiveDatabases: vi.fn(async () => ['ods']),
      listHiveTables: vi.fn(async () => [{ name: 'events' }, { name: 'users' }]),
    })
    setApi(api2)
    const wrapper = mount(ConnectionTree, { props: { connections: [hiveConn('hv')] } })
    await wrapper.find('[data-test="conn-caret"]').trigger('click')
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="hive-db-node"]').exists()).toBe(true)
    })
    // 展开连接只拉数据库,表在数据库节点展开时才懒加载。
    expect(api2.listHiveTables).not.toHaveBeenCalled()
    await wrapper.find('[data-test="hive-db-node"]').trigger('click')
    await vi.waitFor(() => {
      expect(wrapper.findAll('[data-test="hive-table-node"]')).toHaveLength(2)
    })
    expect(api2.listHiveTables).toHaveBeenCalledWith({ connection_id: 'hv', database: 'ods' })
    expect(wrapper.findAll('[data-test="hive-table-name"]').map((n) => n.text())).toEqual(['events', 'users'])
    // 库节点出现表计数徽标;表节点无引擎/行数徽标(HiveTableInfo 仅名称)。
    expect(wrapper.find('[data-test="hive-db-count"]').text()).toBe('2')
    expect(wrapper.find('[data-test="hive-table-engine"]').exists()).toBe(false)
    // 双击表节点打开表。
    await wrapper.findAll('[data-test="hive-table-node"]')[0].trigger('dblclick')
    expect(wrapper.emitted('open-hive-table')?.[0]).toEqual(['hv', 'ods', 'events'])
  })

  it('fuzzy filters hive tables inside an expanded database', async () => {
    const api2 = fakeApi({
      listHiveDatabases: vi.fn(async () => ['ods']),
      listHiveTables: vi.fn(async () => [{ name: 'user_events' }, { name: 'order_events' }, { name: 'dim_date' }]),
    })
    setApi(api2)
    const wrapper = mount(ConnectionTree, { props: { connections: [hiveConn('hv')] } })
    await expandOneHiveTable(wrapper)
    // 未过滤时计数徽标显示表总数,过滤后显示「可见/总数」。
    expect(wrapper.find('[data-test="hive-db-count"]').text()).toBe('3')
    await wrapper.find('[data-test="hive-table-filter"]').setValue('events')
    await vi.waitFor(() => {
      expect(wrapper.findAll('[data-test="hive-table-node"]')).toHaveLength(2)
    })
    expect(wrapper.findAll('[data-test="hive-table-name"]').map((n) => n.text())).toEqual(['user_events', 'order_events'])
    expect(wrapper.find('[data-test="hive-db-count"]').text()).toBe('2/3')
    // 清空恢复全部。
    await wrapper.find('[data-test="hive-table-filter"]').setValue('')
    await vi.waitFor(() => {
      expect(wrapper.findAll('[data-test="hive-table-node"]')).toHaveLength(3)
    })
  })

  it('shows the empty hint when a hive database has no tables', async () => {
    const api2 = fakeApi({
      listHiveDatabases: vi.fn(async () => ['ods']),
      listHiveTables: vi.fn(async () => []),
    })
    setApi(api2)
    const wrapper = mount(ConnectionTree, { props: { connections: [hiveConn('hv')] } })
    await wrapper.find('[data-test="conn-caret"]').trigger('click')
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="hive-db-node"]').exists()).toBe(true)
    })
    await wrapper.find('[data-test="hive-db-node"]').trigger('click')
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="hive-table-empty"]').text()).toBe('（无表）')
    })
  })

  it('shows the five hive table context menu items on right-click', async () => {
    setApi(fakeApi({
      listHiveDatabases: vi.fn(async () => ['ods']),
      listHiveTables: vi.fn(async () => [{ name: 'events' }]),
    }))
    const wrapper = mount(ConnectionTree, { props: { connections: [hiveConn('hv')] } })
    await expandOneHiveTable(wrapper)
    expect(document.body.querySelector('[data-test="context-menu"]')).toBeNull()
    await wrapper.find('[data-test="hive-table-node"]').trigger('contextmenu', { clientX: 10, clientY: 20 })
    const keys = Array.from(document.body.querySelectorAll('[data-test^="context-item-"]')).map((n) => n.getAttribute('data-test'))
    expect(keys).toEqual([
      'context-item-open-hive-table',
      'context-item-hive-edit-columns',
      'context-item-hive-export',
      'context-item-hive-truncate',
      'context-item-hive-drop',
    ])
  })

  it('drops a hive table from the context menu after confirmation and refetches the table list', async () => {
    const hiveDropTable = vi.fn(async () => {})
    const listHiveTables = vi
      .fn()
      .mockResolvedValueOnce([{ name: 'events' }, { name: 'users' }])
      .mockResolvedValue([{ name: 'users' }])
    setApi(fakeApi({ listHiveDatabases: vi.fn(async () => ['ods']), listHiveTables, hiveDropTable }))
    const wrapper = mount(ConnectionTree, { props: { connections: [hiveConn('hv')] } })
    await expandOneHiveTable(wrapper)
    expect(wrapper.findAll('[data-test="hive-table-node"]')).toHaveLength(2)
    await wrapper.findAll('[data-test="hive-table-node"]')[0].trigger('contextmenu', { clientX: 10, clientY: 20 })
    ;(document.body.querySelector('[data-test="context-item-hive-drop"]') as HTMLElement).click()
    await vi.waitFor(() => {
      expect(confirmDialog()).not.toBeNull()
    })
    // 危险确认文案含 db.table 与「不可恢复」。
    expect(confirmDialog()?.textContent).toContain('ods.events')
    expect(confirmDialog()?.textContent).toContain('不可恢复')
    clickConfirmDialog('confirm-dialog-ok')
    await vi.waitFor(() => {
      expect(hiveDropTable).toHaveBeenCalledWith({ connection_id: 'hv', database: 'ods', table: 'events' })
    })
    // 删除后重拉该库表清单,被删表消失。
    await vi.waitFor(() => {
      expect(wrapper.findAll('[data-test="hive-table-name"]').map((n) => n.text())).toEqual(['users'])
    })
    expect(listHiveTables).toHaveBeenCalledTimes(2)
  })

  it('truncates a managed hive table from the context menu after confirmation and refetches', async () => {
    const hiveTruncateTable = vi.fn(async () => {})
    const listHiveTables = vi.fn(async () => [{ name: 'events' }])
    setApi(fakeApi({
      listHiveDatabases: vi.fn(async () => ['ods']),
      listHiveTables,
      hiveTruncateTable,
      // 截断守卫:先探测表类型(MANAGED_TABLE 放行)。
      hiveTableColumns: vi.fn(async () => ({
        columns: [], partition_columns: [], transactional: false, primary_key: [], ddl: '', table_type: 'MANAGED_TABLE',
      })),
    }))
    const wrapper = mount(ConnectionTree, { props: { connections: [hiveConn('hv')] } })
    await expandOneHiveTable(wrapper)
    await wrapper.find('[data-test="hive-table-node"]').trigger('contextmenu', { clientX: 10, clientY: 20 })
    ;(document.body.querySelector('[data-test="context-item-hive-truncate"]') as HTMLElement).click()
    await vi.waitFor(() => {
      expect(confirmDialog()).not.toBeNull()
    })
    expect(confirmDialog()?.textContent).toContain('ods.events')
    expect(confirmDialog()?.textContent).toContain('清空')
    clickConfirmDialog('confirm-dialog-ok')
    await vi.waitFor(() => {
      expect(hiveTruncateTable).toHaveBeenCalledWith({ connection_id: 'hv', database: 'ods', table: 'events' })
    })
    await vi.waitFor(() => {
      expect(listHiveTables).toHaveBeenCalledTimes(2)
    })
  })

  it('blocks truncating a non-managed hive table with a hint instead of the confirm dialog', async () => {
    const hiveTruncateTable = vi.fn(async () => {})
    setApi(fakeApi({
      listHiveDatabases: vi.fn(async () => ['ods']),
      listHiveTables: vi.fn(async () => [{ name: 'ext_events' }]),
      hiveTruncateTable,
      // 外部表:守卫拦截,仅 toast 提示。
      hiveTableColumns: vi.fn(async () => ({
        columns: [], partition_columns: [], transactional: false, primary_key: [], ddl: '', table_type: 'EXTERNAL_TABLE',
      })),
    }))
    const wrapper = mount(ConnectionTree, { props: { connections: [hiveConn('hv')] } })
    await expandOneHiveTable(wrapper)
    await wrapper.find('[data-test="hive-table-node"]').trigger('contextmenu', { clientX: 10, clientY: 20 })
    ;(document.body.querySelector('[data-test="context-item-hive-truncate"]') as HTMLElement).click()
    await vi.waitFor(() => {
      expect(useToastStore().message).toContain('仅内部表(MANAGED_TABLE)支持清空')
    })
    // 不弹确认、不发截断请求。
    expect(confirmDialog()).toBeNull()
    expect(hiveTruncateTable).not.toHaveBeenCalled()
  })

  it('opens the structure dialog from the 编辑表字段 menu item for a hive table', async () => {
    const hiveTableColumns = vi.fn(async () => ({
      columns: [], partition_columns: [], transactional: false, primary_key: [], ddl: '', table_type: 'MANAGED_TABLE',
    }))
    setApi(fakeApi({
      listHiveDatabases: vi.fn(async () => ['ods']),
      listHiveTables: vi.fn(async () => [{ name: 'events' }]),
      hiveTableColumns,
    }))
    const wrapper = mount(ConnectionTree, { props: { connections: [hiveConn('hv')] } })
    await expandOneHiveTable(wrapper)
    expect(document.body.querySelector('[data-test="hive-structure-dialog"]')).toBeNull()
    await wrapper.find('[data-test="hive-table-node"]').trigger('contextmenu', { clientX: 10, clientY: 20 })
    ;(document.body.querySelector('[data-test="context-item-hive-edit-columns"]') as HTMLElement).click()
    await vi.waitFor(() => {
      expect(document.body.querySelector('[data-test="hive-structure-dialog"]')).not.toBeNull()
    })
    expect(hiveTableColumns).toHaveBeenCalledWith({ connection_id: 'hv', database: 'ods', table: 'events' })
  })

  it('exports a hive table structure via hiveExportTable and saveFile', async () => {
    const hiveExportTable = vi.fn(async () => ({ filename: 'events_20261003.sql', content: 'CREATE TABLE `events` (`id` bigint);' }))
    setApi(fakeApi({
      listHiveDatabases: vi.fn(async () => ['ods']),
      listHiveTables: vi.fn(async () => [{ name: 'events' }]),
      hiveExportTable,
    }))
    const wrapper = mount(ConnectionTree, { props: { connections: [hiveConn('hv')] } })
    await expandOneHiveTable(wrapper)
    await wrapper.find('[data-test="hive-table-node"]').trigger('contextmenu', { clientX: 10, clientY: 20 })
    ;(document.body.querySelector('[data-test="context-item-hive-export"]') as HTMLElement).click()
    await vi.waitFor(() => {
      expect(hiveExportTable).toHaveBeenCalledWith({ connection_id: 'hv', database: 'ods', table: 'events' })
    })
    await vi.waitFor(() => {
      expect(vi.mocked(saveFile)).toHaveBeenCalledWith('events_20261003.sql', 'CREATE TABLE `events` (`id` bigint);', 'application/sql')
    })
  })

  it('marks the hive connection as error and shows the message when listing databases fails', async () => {
    const api2 = fakeApi({
      listHiveDatabases: vi.fn(async () => {
        throw new Error('dial tcp 127.0.0.1:10000 failed')
      }),
    })
    setApi(api2)
    const store = useConnectionsStore()
    const wrapper = mount(ConnectionTree, { props: { connections: [hiveConn('hv')] } })
    await wrapper.find('[data-test="conn-caret"]').trigger('click')
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="tree-error"]').text()).toBe('dial tcp 127.0.0.1:10000 failed')
      expect(store.statusById['hv']).toBe('error')
    })
  })

  it('lists clickhouse databases when a clickhouse connection expands', async () => {
    ;(api.listCHDatabases as ReturnType<typeof vi.fn>).mockResolvedValue(['default', 'logs'])
    const ch = { ...conn('ch'), type: 'clickhouse' as const }
    const wrapper = mount(ConnectionTree, { props: { connections: [ch] } })
    await wrapper.find('[data-test="conn-caret"]').trigger('click')
    await vi.waitFor(() => {
      expect(wrapper.findAll('[data-test="ch-db-node"]')).toHaveLength(2)
    })
    expect(api.listCHDatabases).toHaveBeenCalledWith('ch')
    expect(api.listTopics).not.toHaveBeenCalled()
    expect(wrapper.findAll('[data-test="ch-db-name"]').map((n) => n.text())).toEqual(['default', 'logs'])
  })

  it('lazily loads tables with engine and row badges when a database node expands', async () => {
    ;(api.listCHDatabases as ReturnType<typeof vi.fn>).mockResolvedValue(['default'])
    ;(api.listCHTables as ReturnType<typeof vi.fn>).mockResolvedValue([
      { name: 'events', engine: 'MergeTree', total_rows: 2048 },
    ])
    const ch = { ...conn('ch'), type: 'clickhouse' as const }
    const wrapper = mount(ConnectionTree, { props: { connections: [ch] } })
    await wrapper.find('[data-test="conn-caret"]').trigger('click')
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="ch-db-node"]').exists()).toBe(true)
    })
    // 展开连接只拉数据库,表在数据库节点展开时才懒加载。
    expect(api.listCHTables).not.toHaveBeenCalled()
    await wrapper.find('[data-test="ch-db-node"]').trigger('click')
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="ch-table-node"]').exists()).toBe(true)
    })
    expect(api.listCHTables).toHaveBeenCalledWith({ connection_id: 'ch', database: 'default', show_system: false })
    expect(wrapper.find('[data-test="ch-table-name"]').text()).toBe('events')
    expect(wrapper.find('[data-test="ch-table-engine"]').text()).toBe('MergeTree')
    expect(wrapper.find('[data-test="ch-table-rows"]').text()).toBe(formatBytes(2048))
  })

  it('emits open-ch-table with database and table on table node double click', async () => {
    ;(api.listCHDatabases as ReturnType<typeof vi.fn>).mockResolvedValue(['default'])
    ;(api.listCHTables as ReturnType<typeof vi.fn>).mockResolvedValue([
      { name: 'events', engine: 'MergeTree', total_rows: 0 },
    ])
    const ch = { ...conn('ch'), type: 'clickhouse' as const }
    const wrapper = mount(ConnectionTree, { props: { connections: [ch] } })
    await wrapper.find('[data-test="conn-caret"]').trigger('click')
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="ch-db-node"]').exists()).toBe(true)
    })
    await wrapper.find('[data-test="ch-db-node"]').trigger('click')
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="ch-table-node"]').exists()).toBe(true)
    })
    await wrapper.find('[data-test="ch-table-node"]').trigger('dblclick')
    expect(wrapper.emitted('open-ch-table')?.[0]).toEqual(['ch', 'default', 'events'])
  })

  it('embeds a fuzzy filter above the CH table list inside an expanded database', async () => {
    ;(api.listCHDatabases as ReturnType<typeof vi.fn>).mockResolvedValue(['default'])
    ;(api.listCHTables as ReturnType<typeof vi.fn>).mockResolvedValue([
      { name: 'user_events', engine: 'MergeTree', total_rows: 10 },
      { name: 'order_events', engine: 'MergeTree', total_rows: 20 },
      { name: 'dim_date', engine: 'Dictionary', total_rows: 0 },
    ])
    const ch = { ...conn('ch'), type: 'clickhouse' as const }
    const wrapper = mount(ConnectionTree, { props: { connections: [ch] } })
    await wrapper.find('[data-test="conn-caret"]').trigger('click')
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="ch-db-node"]').exists()).toBe(true)
    })
    await wrapper.find('[data-test="ch-db-node"]').trigger('click')
    await vi.waitFor(() => {
      expect(wrapper.findAll('[data-test="ch-table-node"]')).toHaveLength(3)
    })
    // 未过滤时计数徽标显示表总数。
    expect(wrapper.find('[data-test="ch-db-count"]').text()).toBe('3')
    const filter = wrapper.find('[data-test="ch-table-filter"]')
    expect(filter.exists()).toBe(true)
    // 输入即本地模糊过滤。
    await filter.setValue('events')
    await vi.waitFor(() => {
      expect(wrapper.findAll('[data-test="ch-table-node"]')).toHaveLength(2)
    })
    expect(wrapper.findAll('[data-test="ch-table-name"]').map((n) => n.text())).toEqual(['user_events', 'order_events'])
    // 计数徽标随过滤更新为「可见/总数」。
    expect(wrapper.find('[data-test="ch-db-count"]').text()).toBe('2/3')
    // 过滤后的表节点仍可双击打开。
    await wrapper.findAll('[data-test="ch-table-node"]')[0].trigger('dblclick')
    expect(wrapper.emitted('open-ch-table')?.[0]).toEqual(['ch', 'default', 'user_events'])
    // 清空恢复全部。
    await filter.setValue('')
    await vi.waitFor(() => {
      expect(wrapper.findAll('[data-test="ch-table-node"]')).toHaveLength(3)
    })
    expect(wrapper.find('[data-test="ch-db-count"]').text()).toBe('3')
  })

  it('shows a no-match hint when the CH table filter matches nothing', async () => {
    ;(api.listCHDatabases as ReturnType<typeof vi.fn>).mockResolvedValue(['default'])
    ;(api.listCHTables as ReturnType<typeof vi.fn>).mockResolvedValue([
      { name: 'events', engine: 'MergeTree', total_rows: 1 },
    ])
    const ch = { ...conn('ch'), type: 'clickhouse' as const }
    const wrapper = mount(ConnectionTree, { props: { connections: [ch] } })
    await wrapper.find('[data-test="conn-caret"]').trigger('click')
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="ch-db-node"]').exists()).toBe(true)
    })
    await wrapper.find('[data-test="ch-db-node"]').trigger('click')
    await vi.waitFor(() => {
      expect(wrapper.findAll('[data-test="ch-table-node"]')).toHaveLength(1)
    })
    await wrapper.find('[data-test="ch-table-filter"]').setValue('zzz')
    await vi.waitFor(() => {
      expect(wrapper.findAll('[data-test="ch-table-node"]')).toHaveLength(0)
      expect(wrapper.find('[data-test="ch-table-empty"]').text()).toBe('无匹配表')
    })
  })

  const esConn = (id: string): Connection => ({
    id, name: `conn-${id}`, type: 'es',
    config: { hosts: ['127.0.0.1:9200'], username: '', password: '', api_key: '', auth_mode: 'none', tls_mode: 'disabled' },
    sort_order: 0, created_at: 1, updated_at: 1,
  })

  it('lists es indices with doc-count badges when an es connection expands', async () => {
    const api2 = fakeApi({
      listEsIndices: vi.fn(async () => [
        { name: 'user-logs', docs_count: 1234, store_size_bytes: 4096 },
        { name: 'orders', docs_count: 0, store_size_bytes: 0 },
      ]),
    })
    setApi(api2)
    const wrapper = mount(ConnectionTree, { props: { connections: [esConn('es')] } })
    await wrapper.find('[data-test="conn-caret"]').trigger('click')
    await vi.waitFor(() => {
      expect(wrapper.findAll('[data-test="es-index-node"]')).toHaveLength(2)
    })
    // 后端已过滤系统索引,树直接展示;不得走 kafka 分支。
    expect(api2.listEsIndices).toHaveBeenCalledWith('es')
    expect(api2.listTopics).not.toHaveBeenCalled()
    expect(wrapper.findAll('[data-test="es-index-name"]').map((n) => n.text())).toEqual(['user-logs', 'orders'])
    // 文档数徽标。
    expect(wrapper.findAll('[data-test="es-index-docs"]').map((n) => n.text())).toEqual([formatCount(1234), formatCount(0)])
  })

  it('emits open-es-index with connection and index on index node double click', async () => {
    const api2 = fakeApi({
      listEsIndices: vi.fn(async () => [{ name: 'user-logs', docs_count: 5, store_size_bytes: 1 }]),
    })
    setApi(api2)
    const wrapper = mount(ConnectionTree, { props: { connections: [esConn('es')] } })
    await wrapper.find('[data-test="conn-caret"]').trigger('click')
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="es-index-node"]').exists()).toBe(true)
    })
    await wrapper.find('[data-test="es-index-node"]').trigger('dblclick')
    expect(wrapper.emitted('open-es-index')?.[0]).toEqual(['es', 'user-logs'])
  })

  it('marks the es connection as error when listing indices fails', async () => {
    const api2 = fakeApi({
      listEsIndices: vi.fn(async () => {
        throw new Error('connection refused')
      }),
    })
    setApi(api2)
    const store = useConnectionsStore()
    const wrapper = mount(ConnectionTree, { props: { connections: [esConn('es')] } })
    await wrapper.find('[data-test="conn-caret"]').trigger('click')
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="tree-error"]').text()).toBe('connection refused')
      expect(store.statusById['es']).toBe('error')
    })
  })

  it('shows the empty hint when an es connection has no indices', async () => {
    const api2 = fakeApi({ listEsIndices: vi.fn(async () => []) })
    setApi(api2)
    const wrapper = mount(ConnectionTree, { props: { connections: [esConn('es')] } })
    await wrapper.find('[data-test="conn-caret"]').trigger('click')
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="es-index-empty"]').text()).toBe('（无索引）')
    })
  })

  it('fuzzy filters es indices above the list and shows the count badge', async () => {
    const api2 = fakeApi({
      listEsIndices: vi.fn(async () => [
        { name: 'user-logs-2024', docs_count: 10, store_size_bytes: 1 },
        { name: 'order-logs', docs_count: 20, store_size_bytes: 2 },
        { name: 'payments', docs_count: 30, store_size_bytes: 3 },
      ]),
    })
    setApi(api2)
    const wrapper = mount(ConnectionTree, { props: { connections: [esConn('es')] } })
    await wrapper.find('[data-test="conn-caret"]').trigger('click')
    await vi.waitFor(() => {
      expect(wrapper.findAll('[data-test="es-index-node"]')).toHaveLength(3)
    })
    const filter = wrapper.find('[data-test="es-index-filter"]')
    expect(filter.exists()).toBe(true)
    expect(filter.attributes('placeholder')).toBe('筛选索引')
    expect(filter.attributes('autocapitalize')).toBe('off')
    expect(filter.attributes('autocomplete')).toBe('off')
    // 未过滤时计数徽标显示索引总数。
    expect(wrapper.find('[data-test="es-index-count"]').text()).toBe('3')
    await filter.setValue('logs')
    await vi.waitFor(() => {
      expect(wrapper.findAll('[data-test="es-index-node"]')).toHaveLength(2)
    })
    // 模糊命中按相关度排序,不含 payments。
    expect(wrapper.findAll('[data-test="es-index-name"]').map((n) => n.text())).toEqual(['user-logs-2024', 'order-logs'])
    // 过滤中计数徽标显示「可见/总数」。
    expect(wrapper.find('[data-test="es-index-count"]').text()).toBe('2/3')
    // 过滤后的索引节点仍可双击打开。
    await wrapper.findAll('[data-test="es-index-node"]')[0].trigger('dblclick')
    expect(wrapper.emitted('open-es-index')?.[0]).toEqual(['es', 'user-logs-2024'])
  })

  it('shows a no-match hint when the es index filter matches nothing', async () => {
    const api2 = fakeApi({
      listEsIndices: vi.fn(async () => [{ name: 'user-logs', docs_count: 1, store_size_bytes: 1 }]),
    })
    setApi(api2)
    const wrapper = mount(ConnectionTree, { props: { connections: [esConn('es')] } })
    await wrapper.find('[data-test="conn-caret"]').trigger('click')
    await vi.waitFor(() => {
      expect(wrapper.findAll('[data-test="es-index-node"]')).toHaveLength(1)
    })
    await wrapper.find('[data-test="es-index-filter"]').setValue('zzz')
    await vi.waitFor(() => {
      expect(wrapper.findAll('[data-test="es-index-node"]')).toHaveLength(0)
      expect(wrapper.find('[data-test="es-index-empty"]').text()).toBe('无匹配索引')
    })
    expect(wrapper.find('[data-test="es-index-count"]').text()).toBe('0/1')
  })

  it('restores the full es index list after clearing the filter', async () => {
    const api2 = fakeApi({
      listEsIndices: vi.fn(async () => [
        { name: 'user-logs', docs_count: 10, store_size_bytes: 1 },
        { name: 'payments', docs_count: 20, store_size_bytes: 2 },
      ]),
    })
    setApi(api2)
    const wrapper = mount(ConnectionTree, { props: { connections: [esConn('es')] } })
    await wrapper.find('[data-test="conn-caret"]').trigger('click')
    await vi.waitFor(() => {
      expect(wrapper.findAll('[data-test="es-index-node"]')).toHaveLength(2)
    })
    const filter = wrapper.find('[data-test="es-index-filter"]')
    await filter.setValue('user')
    await vi.waitFor(() => {
      expect(wrapper.findAll('[data-test="es-index-node"]')).toHaveLength(1)
    })
    await filter.setValue('')
    await vi.waitFor(() => {
      expect(wrapper.findAll('[data-test="es-index-name"]').map((n) => n.text())).toEqual(['user-logs', 'payments'])
    })
    // 清空后计数徽标恢复为总数。
    expect(wrapper.find('[data-test="es-index-count"]').text()).toBe('2')
  })

  it('matches the es index filter case-insensitively', async () => {
    const api2 = fakeApi({
      listEsIndices: vi.fn(async () => [
        { name: 'UserLogs', docs_count: 1, store_size_bytes: 1 },
        { name: 'payments', docs_count: 2, store_size_bytes: 2 },
      ]),
    })
    setApi(api2)
    const wrapper = mount(ConnectionTree, { props: { connections: [esConn('es')] } })
    await wrapper.find('[data-test="conn-caret"]').trigger('click')
    await vi.waitFor(() => {
      expect(wrapper.findAll('[data-test="es-index-node"]')).toHaveLength(2)
    })
    await wrapper.find('[data-test="es-index-filter"]').setValue('USERLOGS')
    await vi.waitFor(() => {
      expect(wrapper.findAll('[data-test="es-index-name"]').map((n) => n.text())).toEqual(['UserLogs'])
    })
  })

  it('shows the es segmented tabs and defaults to the indices section', async () => {
    const api2 = fakeApi({
      listEsIndices: vi.fn(async () => [{ name: 'user-logs', docs_count: 1, store_size_bytes: 1 }]),
    })
    setApi(api2)
    const wrapper = mount(ConnectionTree, { props: { connections: [esConn('es')] } })
    expect(wrapper.find('[data-test="section-tab-es-indices"]').exists()).toBe(false)
    await wrapper.find('[data-test="conn-caret"]').trigger('click')
    await vi.waitFor(() => {
      expect(wrapper.findAll('[data-test="es-index-node"]')).toHaveLength(1)
    })
    const indicesTab = wrapper.find('[data-test="section-tab-es-indices"]')
    const templatesTab = wrapper.find('[data-test="section-tab-es-templates"]')
    expect(indicesTab.text()).toContain('索引')
    expect(templatesTab.text()).toContain('索引模板')
    // 默认激活「索引」分区。
    expect(indicesTab.classes()).toContain('active')
    expect(templatesTab.classes()).not.toContain('active')
  })

  it('switches es sections exclusively and renders the indices area only while es-indices is active', async () => {
    const api2 = fakeApi({
      listEsIndices: vi.fn(async () => [{ name: 'user-logs', docs_count: 1, store_size_bytes: 1 }]),
    })
    setApi(api2)
    const wrapper = mount(ConnectionTree, { props: { connections: [esConn('es')] } })
    await wrapper.find('[data-test="conn-caret"]').trigger('click')
    await vi.waitFor(() => {
      expect(wrapper.findAll('[data-test="es-index-node"]')).toHaveLength(1)
    })
    await wrapper.find('[data-test="section-tab-es-templates"]').trigger('click')
    expect(wrapper.find('[data-test="section-tab-es-templates"]').classes()).toContain('active')
    expect(wrapper.find('[data-test="section-tab-es-indices"]').classes()).not.toContain('active')
    // 索引分区内容(筛选框/列表/计数徽标)只在该分区激活时渲染。
    expect(wrapper.find('[data-test="es-index-filter"]').exists()).toBe(false)
    expect(wrapper.findAll('[data-test="es-index-node"]')).toHaveLength(0)
    expect(wrapper.find('[data-test="es-index-count"]').exists()).toBe(false)
    await wrapper.find('[data-test="section-tab-es-indices"]').trigger('click')
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="es-index-node"]').exists()).toBe(true)
    })
    expect(wrapper.find('[data-test="es-index-filter"]').exists()).toBe(true)
    expect(wrapper.find('[data-test="section-tab-es-indices"]').classes()).toContain('active')
    expect(wrapper.find('[data-test="section-tab-es-templates"]').classes()).not.toContain('active')
  })

  it('ES 连接右键菜单含集群监控项,点击 emit open-es-monitor', async () => {
    const api2 = fakeApi({ listEsIndices: vi.fn(async () => []) })
    setApi(api2)
    const wrapper = mount(ConnectionTree, { props: { connections: [esConn('es')] } })
    // 菜单在连接行右键打开,无需展开。
    await openConnMenu(wrapper, 'conn-es')
    const item = document.body.querySelector('[data-test="context-item-conn-es-monitor"]')
    expect(item?.textContent).toBe('集群监控')
    ;(item as HTMLElement).click()
    await new Promise((r) => setTimeout(r, 0))
    // 事件名与参数一字不差:open-es-monitor + 连接 id(Layout 由并行方接线)。
    expect(wrapper.emitted('open-es-monitor')?.[0]).toEqual(['es'])
  })

  it('does not render the es monitor entry for kafka connections', async () => {
    ;(api.listTopics as ReturnType<typeof vi.fn>).mockResolvedValue([])
    ;(api.listConsumerGroups as ReturnType<typeof vi.fn>).mockResolvedValue([])
    const wrapper = mount(ConnectionTree, { props: { connections: [conn('a')] } })
    await openConnMenu(wrapper, 'conn-a')
    expect(document.body.querySelector('[data-test="context-item-conn-es-monitor"]')).toBeNull()
    // kafka 连接的类型专属项是集群健康。
    expect(document.body.querySelector('[data-test="context-item-conn-health"]')).not.toBeNull()
  })

  it('lazily loads and renders es templates with order badges when the templates section activates', async () => {
    const listEsTemplates = vi.fn(async () => [
      { name: 'tpl-logs', order: 1 },
      { name: 'tpl-metrics', order: 100 },
    ])
    setApi(fakeApi({ listEsIndices: vi.fn(async () => []), listEsTemplates }))
    const wrapper = mount(ConnectionTree, { props: { connections: [esConn('es')] } })
    await wrapper.find('[data-test="conn-caret"]').trigger('click')
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="es-index-empty"]').exists()).toBe(true)
    })
    // 展开连接只拉索引;模板清单在首次切到「索引模板」分区时才拉取。
    expect(listEsTemplates).not.toHaveBeenCalled()
    await wrapper.find('[data-test="section-tab-es-templates"]').trigger('click')
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="es-template-item-tpl-logs"]').exists()).toBe(true)
    })
    expect(listEsTemplates).toHaveBeenCalledTimes(1)
    expect(listEsTemplates).toHaveBeenCalledWith('es')
    expect(wrapper.find('[data-test="es-template-item-tpl-logs"] .leaf-name').text()).toBe('tpl-logs')
    expect(wrapper.find('[data-test="es-template-item-tpl-metrics"]').exists()).toBe(true)
    // order 徽标显示模板合并顺序。
    expect(wrapper.find('[data-test="es-template-item-tpl-metrics"] [data-test="es-template-order"]').text()).toBe('100')
  })

  it('emits open-es-template with the template name on item click', async () => {
    const listEsTemplates = vi.fn(async () => [{ name: 'tpl-logs', order: 1 }])
    setApi(fakeApi({ listEsIndices: vi.fn(async () => []), listEsTemplates }))
    const wrapper = mount(ConnectionTree, { props: { connections: [esConn('es')] } })
    await wrapper.find('[data-test="conn-caret"]').trigger('click')
    await wrapper.find('[data-test="section-tab-es-templates"]').trigger('click')
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="es-template-item-tpl-logs"]').exists()).toBe(true)
    })
    // 单击即打开该模板(事件名与参数一字不差:open-es-template + 连接 id + 名称)。
    await wrapper.find('[data-test="es-template-item-tpl-logs"]').trigger('click')
    expect(wrapper.emitted('open-es-template')?.[0]).toEqual(['es', 'tpl-logs'])
  })

  it('emits open-es-template-create when the templates header row is clicked', async () => {
    const listEsTemplates = vi.fn(async () => [{ name: 'tpl-logs', order: 1 }])
    setApi(fakeApi({ listEsIndices: vi.fn(async () => []), listEsTemplates }))
    const wrapper = mount(ConnectionTree, { props: { connections: [esConn('es')] } })
    await wrapper.find('[data-test="conn-caret"]').trigger('click')
    await wrapper.find('[data-test="section-tab-es-templates"]').trigger('click')
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="es-template-item-tpl-logs"]').exists()).toBe(true)
    })
    const header = wrapper.find('[data-test="es-templates-header"]')
    expect(header.text()).toContain('索引模板')
    await header.trigger('click')
    expect(wrapper.emitted('open-es-template-create')?.[0]).toEqual(['es'])
  })

  it('shows an error message inside the templates section when listing templates fails', async () => {
    const listEsTemplates = vi.fn(async () => {
      throw new Error('templates boom')
    })
    setApi(fakeApi({ listEsIndices: vi.fn(async () => []), listEsTemplates }))
    const wrapper = mount(ConnectionTree, { props: { connections: [esConn('es')] } })
    await wrapper.find('[data-test="conn-caret"]').trigger('click')
    await wrapper.find('[data-test="section-tab-es-templates"]').trigger('click')
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="es-templates-error"]').text()).toBe('templates boom')
    })
    // 模板加载失败不得冒泡成分区外的连接级错误。
    expect(wrapper.find('[data-test="tree-error"]').exists()).toBe(false)
  })

  it('shows the no-template hint when the connection has no templates', async () => {
    const listEsTemplates = vi.fn(async () => [])
    setApi(fakeApi({ listEsIndices: vi.fn(async () => []), listEsTemplates }))
    const wrapper = mount(ConnectionTree, { props: { connections: [esConn('es')] } })
    await wrapper.find('[data-test="conn-caret"]').trigger('click')
    await wrapper.find('[data-test="section-tab-es-templates"]').trigger('click')
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="es-templates-empty"]').text()).toBe('（无模板）')
    })
  })

  it('shows a loading hint while templates are being fetched', async () => {
    let resolveList!: (v: { name: string; order: number }[]) => void
    const listEsTemplates = vi.fn(
      () => new Promise<{ name: string; order: number }[]>((res) => { resolveList = res }),
    )
    setApi(fakeApi({ listEsIndices: vi.fn(async () => []), listEsTemplates }))
    const wrapper = mount(ConnectionTree, { props: { connections: [esConn('es')] } })
    await wrapper.find('[data-test="conn-caret"]').trigger('click')
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="es-index-empty"]').exists()).toBe(true)
    })
    await wrapper.find('[data-test="section-tab-es-templates"]').trigger('click')
    expect(wrapper.find('[data-test="es-templates-loading"]').text()).toBe('加载中…')
    resolveList([{ name: 'tpl-logs', order: 1 }])
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="es-template-item-tpl-logs"]').exists()).toBe(true)
    })
    expect(wrapper.find('[data-test="es-templates-loading"]').exists()).toBe(false)
  })

  it('refetches templates when the templates section is reactivated or the connection re-expands', async () => {
    const listEsTemplates = vi.fn(async () => [{ name: 'tpl-logs', order: 1 }])
    setApi(fakeApi({ listEsIndices: vi.fn(async () => []), listEsTemplates }))
    const wrapper = mount(ConnectionTree, { props: { connections: [esConn('es')] } })
    await wrapper.find('[data-test="conn-caret"]').trigger('click')
    await wrapper.find('[data-test="section-tab-es-templates"]').trigger('click')
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="es-template-item-tpl-logs"]').exists()).toBe(true)
    })
    expect(listEsTemplates).toHaveBeenCalledTimes(1)
    // 切走再切回:再次激活重拉。
    await wrapper.find('[data-test="section-tab-es-indices"]').trigger('click')
    await wrapper.find('[data-test="section-tab-es-templates"]').trigger('click')
    await vi.waitFor(() => {
      expect(listEsTemplates).toHaveBeenCalledTimes(2)
    })
    // 折叠再展开(分区状态保留为模板):分区重新挂载同样重拉。
    await wrapper.find('[data-test="conn-caret"]').trigger('click')
    await wrapper.find('[data-test="conn-caret"]').trigger('click')
    await vi.waitFor(() => {
      expect(listEsTemplates).toHaveBeenCalledTimes(3)
    })
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="es-template-item-tpl-logs"]').exists()).toBe(true)
    })
  })

  // --- ES 分区内的新建/删除/修改(索引与模板) ---

  it('opens the es index create form from the 索引 header and closes it again', async () => {
    const api2 = fakeApi({
      listEsIndices: vi.fn(async () => [{ name: 'user-logs', docs_count: 1, store_size_bytes: 1 }]),
    })
    setApi(api2)
    const wrapper = mount(ConnectionTree, { props: { connections: [esConn('es')] } })
    await wrapper.find('[data-test="conn-caret"]').trigger('click')
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="es-index-node"]').exists()).toBe(true)
    })
    expect(wrapper.find('[data-test="es-create-form"]').exists()).toBe(false)
    // 索引分区标题照抄 kafka group-label creatable:整行为按钮、带 ＋ 角标。
    const header = wrapper.find('[data-test="es-indices-header"]')
    expect(header.text()).toContain('索引')
    expect(header.find('.group-add').exists()).toBe(true)
    expect(header.element.tagName).toBe('BUTTON')
    await header.trigger('click')
    expect(wrapper.find('[data-test="es-create-form"]').exists()).toBe(true)
    await wrapper.find('[data-test="btn-es-create-cancel"]').trigger('click')
    expect(wrapper.find('[data-test="es-create-form"]').exists()).toBe(false)
  })

  it('defaults es create shards/replicas to 1 and disables submit while the name is empty', async () => {
    const esCreateIndex = vi.fn(async () => {})
    const api2 = fakeApi({ listEsIndices: vi.fn(async () => []), esCreateIndex })
    setApi(api2)
    const wrapper = mount(ConnectionTree, { props: { connections: [esConn('es')] } })
    await wrapper.find('[data-test="conn-caret"]').trigger('click')
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="es-index-empty"]').exists()).toBe(true)
    })
    await wrapper.find('[data-test="es-indices-header"]').trigger('click')
    expect((wrapper.find('[data-test="es-create-shards"]').element as HTMLInputElement).value).toBe('1')
    expect((wrapper.find('[data-test="es-create-replicas"]').element as HTMLInputElement).value).toBe('1')
    // 空名时创建按钮禁用(校验前置,而非提交后报错)。
    expect((wrapper.find('[data-test="btn-es-create-submit"]').element as HTMLButtonElement).disabled).toBe(true)
    await wrapper.find('[data-test="es-create-index"]').setValue('brand-new')
    expect((wrapper.find('[data-test="btn-es-create-submit"]').element as HTMLButtonElement).disabled).toBe(false)
    expect(esCreateIndex).not.toHaveBeenCalled()
  })

  it('creates an es index with the entered shards/replicas, reloads the list and clears the form', async () => {
    const esCreateIndex = vi.fn(async () => {})
    const listEsIndices = vi.fn()
      .mockResolvedValueOnce([{ name: 'user-logs', docs_count: 1, store_size_bytes: 1 }])
      .mockResolvedValue([
        { name: 'user-logs', docs_count: 1, store_size_bytes: 1 },
        { name: 'brand-new', docs_count: 0, store_size_bytes: 0 },
      ])
    setApi(fakeApi({ listEsIndices, esCreateIndex }))
    const wrapper = mount(ConnectionTree, { props: { connections: [esConn('es')] } })
    await wrapper.find('[data-test="conn-caret"]').trigger('click')
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="es-index-node"]').exists()).toBe(true)
    })
    await wrapper.find('[data-test="es-indices-header"]').trigger('click')
    await wrapper.find('[data-test="es-create-index"]').setValue('brand-new')
    await wrapper.find('[data-test="es-create-shards"]').setValue(3)
    await wrapper.find('[data-test="es-create-replicas"]').setValue(2)
    await wrapper.find('[data-test="btn-es-create-submit"]').trigger('click')
    await vi.waitFor(() => {
      expect(esCreateIndex).toHaveBeenCalledWith({ connection_id: 'es', index: 'brand-new', shards: 3, replicas: 2 })
    })
    // 创建成功后重拉索引列表,新索引出现在树中。
    await vi.waitFor(() => {
      expect(wrapper.findAll('[data-test="es-index-name"]').map((n) => n.text())).toContain('brand-new')
    })
    // 表单保留但已清空,便于连续创建。
    expect(wrapper.find('[data-test="es-create-form"]').exists()).toBe(true)
    expect((wrapper.find('[data-test="es-create-index"]').element as HTMLInputElement).value).toBe('')
  })

  it('shows the es index create failure inside the create form', async () => {
    const esCreateIndex = vi.fn(async () => {
      throw new Error('resource_already_exists_exception')
    })
    const api2 = fakeApi({
      listEsIndices: vi.fn(async () => [{ name: 'user-logs', docs_count: 1, store_size_bytes: 1 }]),
      esCreateIndex,
    })
    setApi(api2)
    const wrapper = mount(ConnectionTree, { props: { connections: [esConn('es')] } })
    await wrapper.find('[data-test="conn-caret"]').trigger('click')
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="es-index-node"]').exists()).toBe(true)
    })
    await wrapper.find('[data-test="es-indices-header"]').trigger('click')
    await wrapper.find('[data-test="es-create-index"]').setValue('user-logs')
    await wrapper.find('[data-test="btn-es-create-submit"]').trigger('click')
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="es-create-error"]').text()).toContain('resource_already_exists_exception')
    })
    // 失败时表单保留,便于改名重试。
    expect(wrapper.find('[data-test="es-create-form"]').exists()).toBe(true)
  })

  it('opens an es index context menu on right-click and emits open-es-index from 打开索引', async () => {
    const api2 = fakeApi({
      listEsIndices: vi.fn(async () => [{ name: 'user-logs', docs_count: 1, store_size_bytes: 1 }]),
    })
    setApi(api2)
    const wrapper = mount(ConnectionTree, { props: { connections: [esConn('es')] } })
    await wrapper.find('[data-test="conn-caret"]').trigger('click')
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="es-index-node"]').exists()).toBe(true)
    })
    await wrapper.find('[data-test="es-index-node"]').trigger('contextmenu', { clientX: 120, clientY: 90 })
    const menu = document.body.querySelector('[data-test="context-menu"]')
    expect(menu).not.toBeNull()
    // 打开索引 is the same action as double-clicking the node.
    ;(document.body.querySelector('[data-test="context-item-open-es-index"]') as HTMLElement).click()
    await new Promise((r) => setTimeout(r, 0))
    expect(wrapper.emitted('open-es-index')?.[0]).toEqual(['es', 'user-logs'])
  })

  it('updates index replicas from 修改设置… and reloads the index list', async () => {
    const esUpdateIndexSettings = vi.fn(async () => {})
    const listEsIndices = vi.fn(async () => [{ name: 'user-logs', docs_count: 1, store_size_bytes: 1 }])
    setApi(fakeApi({ listEsIndices, esUpdateIndexSettings }))
    const wrapper = mount(ConnectionTree, { props: { connections: [esConn('es')] } })
    await wrapper.find('[data-test="conn-caret"]').trigger('click')
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="es-index-node"]').exists()).toBe(true)
    })
    const callsBefore = listEsIndices.mock.calls.length
    await wrapper.find('[data-test="es-index-node"]').trigger('contextmenu', { clientX: 120, clientY: 90 })
    ;(document.body.querySelector('[data-test="context-item-es-settings"]') as HTMLElement).click()
    await vi.waitFor(() => {
      expect(document.body.querySelector('[data-test="es-settings-dialog"]')).not.toBeNull()
    })
    const input = document.body.querySelector('[data-test="es-settings-replicas"]') as HTMLInputElement
    expect(input).not.toBeNull()
    input.value = '2'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    ;(document.body.querySelector('[data-test="es-settings-submit"]') as HTMLElement).click()
    await vi.waitFor(() => {
      expect(esUpdateIndexSettings).toHaveBeenCalledWith({
        connection_id: 'es',
        index: 'user-logs',
        settings_json: '{"number_of_replicas":2}',
      })
    })
    // 成功后关闭弹窗并刷新索引列表。
    await vi.waitFor(() => {
      expect(document.body.querySelector('[data-test="es-settings-dialog"]')).toBeNull()
    })
    await vi.waitFor(() => {
      expect(listEsIndices.mock.calls.length).toBeGreaterThan(callsBefore)
    })
  })

  it('shows the settings error inside the dialog when the update fails', async () => {
    const esUpdateIndexSettings = vi.fn(async () => {
      throw new Error('cluster_block_exception')
    })
    setApi(fakeApi({
      listEsIndices: vi.fn(async () => [{ name: 'user-logs', docs_count: 1, store_size_bytes: 1 }]),
      esUpdateIndexSettings,
    }))
    const wrapper = mount(ConnectionTree, { props: { connections: [esConn('es')] } })
    await wrapper.find('[data-test="conn-caret"]').trigger('click')
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="es-index-node"]').exists()).toBe(true)
    })
    await wrapper.find('[data-test="es-index-node"]').trigger('contextmenu', { clientX: 120, clientY: 90 })
    ;(document.body.querySelector('[data-test="context-item-es-settings"]') as HTMLElement).click()
    await vi.waitFor(() => {
      expect(document.body.querySelector('[data-test="es-settings-dialog"]')).not.toBeNull()
    })
    const input = document.body.querySelector('[data-test="es-settings-replicas"]') as HTMLInputElement
    input.value = '2'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    ;(document.body.querySelector('[data-test="es-settings-submit"]') as HTMLElement).click()
    await vi.waitFor(() => {
      expect(document.body.querySelector('[data-test="es-settings-error"]')?.textContent).toContain('cluster_block_exception')
    })
    // 失败时弹窗保留,便于重试。
    expect(document.body.querySelector('[data-test="es-settings-dialog"]')).not.toBeNull()
  })

  it('deletes an es index from the context menu after confirmation and reloads', async () => {
    const esDeleteIndex = vi.fn(async () => {})
    const listEsIndices = vi.fn()
      .mockResolvedValueOnce([{ name: 'user-logs', docs_count: 1, store_size_bytes: 1 }])
      .mockResolvedValue([])
    setApi(fakeApi({ listEsIndices, esDeleteIndex }))
    const wrapper = mount(ConnectionTree, { props: { connections: [esConn('es')] } })
    await wrapper.find('[data-test="conn-caret"]').trigger('click')
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="es-index-node"]').exists()).toBe(true)
    })
    await wrapper.find('[data-test="es-index-node"]').trigger('contextmenu', { clientX: 120, clientY: 90 })
    ;(document.body.querySelector('[data-test="context-item-delete-es-index"]') as HTMLElement).click()
    await vi.waitFor(() => {
      expect(confirmDialog()).not.toBeNull()
    })
    // 危险确认文案含索引名与「不可恢复」。
    expect(confirmDialog()?.textContent).toContain('user-logs')
    expect(confirmDialog()?.textContent).toContain('不可恢复')
    clickConfirmDialog('confirm-dialog-ok')
    await vi.waitFor(() => {
      expect(esDeleteIndex).toHaveBeenCalledWith({ connection_id: 'es', index: 'user-logs' })
    })
    // 删除后重拉索引列表,被删索引自然消失。
    await vi.waitFor(() => {
      expect(wrapper.findAll('[data-test="es-index-node"]')).toHaveLength(0)
    })
  })

  it('emits open-es-template from the template context menu 编辑模板', async () => {
    const listEsTemplates = vi.fn(async () => [{ name: 'tpl-logs', order: 1 }])
    setApi(fakeApi({ listEsIndices: vi.fn(async () => []), listEsTemplates }))
    const wrapper = mount(ConnectionTree, { props: { connections: [esConn('es')] } })
    await wrapper.find('[data-test="conn-caret"]').trigger('click')
    await wrapper.find('[data-test="section-tab-es-templates"]').trigger('click')
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="es-template-item-tpl-logs"]').exists()).toBe(true)
    })
    await wrapper.find('[data-test="es-template-item-tpl-logs"]').trigger('contextmenu', { clientX: 10, clientY: 20 })
    ;(document.body.querySelector('[data-test="context-item-es-edit-template"]') as HTMLElement).click()
    await new Promise((r) => setTimeout(r, 0))
    expect(wrapper.emitted('open-es-template')?.[0]).toEqual(['es', 'tpl-logs'])
  })

  it('deletes an es template from the context menu after confirmation and refetches the list', async () => {
    const esDeleteTemplate = vi.fn(async () => {})
    const listEsTemplates = vi.fn(async () => [{ name: 'tpl-logs', order: 1 }])
    setApi(fakeApi({ listEsIndices: vi.fn(async () => []), esDeleteTemplate, listEsTemplates }))
    const wrapper = mount(ConnectionTree, { props: { connections: [esConn('es')] } })
    await wrapper.find('[data-test="conn-caret"]').trigger('click')
    await wrapper.find('[data-test="section-tab-es-templates"]').trigger('click')
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="es-template-item-tpl-logs"]').exists()).toBe(true)
    })
    const fetchesBefore = listEsTemplates.mock.calls.length
    await wrapper.find('[data-test="es-template-item-tpl-logs"]').trigger('contextmenu', { clientX: 10, clientY: 20 })
    ;(document.body.querySelector('[data-test="context-item-delete-es-template"]') as HTMLElement).click()
    await vi.waitFor(() => {
      expect(confirmDialog()).not.toBeNull()
    })
    expect(confirmDialog()?.textContent).toContain('tpl-logs')
    clickConfirmDialog('confirm-dialog-ok')
    await vi.waitFor(() => {
      expect(esDeleteTemplate).toHaveBeenCalledWith({ connection_id: 'es', name: 'tpl-logs' })
    })
    // 删除后重拉模板清单。
    await vi.waitFor(() => {
      expect(listEsTemplates.mock.calls.length).toBeGreaterThan(fetchesBefore)
    })
  })

  // --- 连接排序:hover ↑↓ 微调按钮 / 右键菜单上移下移 / 原生拖拽 ---

  it('renders hover move buttons for every connection row', () => {
    const wrapper = mount(ConnectionTree, { props: { connections: [conn('a'), conn('b'), conn('c')] } })
    expect(wrapper.findAll('[data-test="btn-move-up"]')).toHaveLength(3)
    expect(wrapper.findAll('[data-test="btn-move-down"]')).toHaveLength(3)
  })

  it('disables the move buttons at the list boundaries', () => {
    const wrapper = mount(ConnectionTree, { props: { connections: [conn('a'), conn('b'), conn('c')] } })
    const rows = wrapper.findAll('[data-test="connection"]')
    expect(rows[0].find('[data-test="btn-move-up"]').attributes('disabled')).toBeDefined()
    expect(rows[0].find('[data-test="btn-move-down"]').attributes('disabled')).toBeUndefined()
    expect(rows[2].find('[data-test="btn-move-up"]').attributes('disabled')).toBeUndefined()
    expect(rows[2].find('[data-test="btn-move-down"]').attributes('disabled')).toBeDefined()
  })

  it('emits reorder on move-up without toggling the row (click.stop)', async () => {
    const wrapper = mount(ConnectionTree, { props: { connections: [conn('a'), conn('b'), conn('c')] } })
    const rows = wrapper.findAll('[data-test="connection"]')
    await rows[1].find('[data-test="btn-move-up"]').trigger('click')
    expect(wrapper.emitted('reorder')?.[0]).toEqual([['b', 'a', 'c']])
    // click.stop:不触发行点击展开(否则会调 listTopics)。
    expect(api.listTopics).not.toHaveBeenCalled()
  })

  it('emits reorder on move-down', async () => {
    const wrapper = mount(ConnectionTree, { props: { connections: [conn('a'), conn('b'), conn('c')] } })
    const rows = wrapper.findAll('[data-test="connection"]')
    await rows[1].find('[data-test="btn-move-down"]').trigger('click')
    expect(wrapper.emitted('reorder')?.[0]).toEqual([['a', 'c', 'b']])
  })

  it('offers 上移/下移 in the connection context menu and emits reorder', async () => {
    const wrapper = mount(ConnectionTree, { props: { connections: [conn('a'), conn('b'), conn('c')] } })
    await openConnMenu(wrapper, 'conn-b')
    expect(document.body.querySelector('[data-test="context-item-move-up"]')).not.toBeNull()
    expect(document.body.querySelector('[data-test="context-item-move-down"]')).not.toBeNull()
    clickCtxItem('move-up')
    expect(wrapper.emitted('reorder')?.[0]).toEqual([['b', 'a', 'c']])
  })

  it('omits the move-up entry for the first connection in the context menu', async () => {
    const wrapper = mount(ConnectionTree, { props: { connections: [conn('a'), conn('b')] } })
    await openConnMenu(wrapper, 'conn-a')
    expect(document.body.querySelector('[data-test="context-item-move-up"]')).toBeNull()
    expect(document.body.querySelector('[data-test="context-item-move-down"]')).not.toBeNull()
  })

  it('omits the move-down entry for the last connection in the context menu', async () => {
    const wrapper = mount(ConnectionTree, { props: { connections: [conn('a'), conn('b')] } })
    await openConnMenu(wrapper, 'conn-b')
    expect(document.body.querySelector('[data-test="context-item-move-down"]')).toBeNull()
    expect(document.body.querySelector('[data-test="context-item-move-up"]')).not.toBeNull()
  })

  it('omits both move entries for a single connection', async () => {
    const wrapper = mount(ConnectionTree, { props: { connections: [conn('a')] } })
    await openConnMenu(wrapper, 'conn-a')
    expect(document.body.querySelector('[data-test="context-item-move-up"]')).toBeNull()
    expect(document.body.querySelector('[data-test="context-item-move-down"]')).toBeNull()
  })

  it('drags a connection row onto another row and emits the new order', async () => {
    const wrapper = mount(ConnectionTree, { props: { connections: [conn('a'), conn('b'), conn('c')] } })
    const rows = wrapper.findAll('[data-test="conn-row"]')
    const setData = vi.fn()
    await rows[0].trigger('dragstart', { dataTransfer: { setData, effectAllowed: '', dropEffect: '' } })
    expect(setData).toHaveBeenCalledWith('text/plain', 'a')
    // 悬停在行 c 下半部(jsdom 无几何信息,clientY>中点)→ 插入其后。
    await rows[2].trigger('dragover', { clientY: 10, dataTransfer: { dropEffect: '' } })
    await rows[2].trigger('drop', { dataTransfer: { getData: vi.fn(() => 'a') } })
    expect(wrapper.emitted('reorder')?.[0]).toEqual([['b', 'c', 'a']])
  })

  it('marks the insertion point while hovering and clears it on dragend', async () => {
    const wrapper = mount(ConnectionTree, { props: { connections: [conn('a'), conn('b'), conn('c')] } })
    const rows = wrapper.findAll('[data-test="conn-row"]')
    await rows[0].trigger('dragstart', { dataTransfer: { setData: vi.fn(), effectAllowed: '', dropEffect: '' } })
    await rows[2].trigger('dragover', { clientY: 0, dataTransfer: { dropEffect: '' } })
    expect(rows[2].classes()).toContain('drop-before')
    await rows[0].trigger('dragend')
    expect(rows[2].classes()).not.toContain('drop-before')
  })

  it('does not emit reorder when dropping onto itself', async () => {
    const wrapper = mount(ConnectionTree, { props: { connections: [conn('a'), conn('b')] } })
    const rows = wrapper.findAll('[data-test="conn-row"]')
    await rows[0].trigger('dragstart', { dataTransfer: { setData: vi.fn(), effectAllowed: '', dropEffect: '' } })
    await rows[0].trigger('dragover', { clientY: 10, dataTransfer: { dropEffect: '' } })
    expect(rows[0].classes()).not.toContain('drop-after')
    await rows[0].trigger('drop', { dataTransfer: { getData: vi.fn(() => 'a') } })
    expect(wrapper.emitted('reorder')).toBeUndefined()
  })

  it('renders a rounded letter badge with the brand letter per type', () => {
    const wrapper = mount(ConnectionTree, {
      props: { connections: [conn('k'), { ...conn('m'), type: 'mysql' }, { ...conn('r'), type: 'redis' }, { ...conn('h'), type: 'hive' }] },
    })
    const badges = wrapper.findAll('[data-test="conn-type-badge"]')
    expect(badges.map((b) => b.text())).toEqual(['K', 'M', 'R', 'H'])
    // 品牌色经类型 class 接 CSS 变量(亮暗主题在 styles.css 各自取值)。
    expect(badges[0].classes()).toContain('type-badge-kafka')
    expect(badges[1].classes()).toContain('type-badge-mysql')
    expect(badges[3].classes()).toContain('type-badge-hive')
  })

  it('falls back to the capitalized first letter for unknown types', () => {
    const wrapper = mount(ConnectionTree, { props: { connections: [{ ...conn('x'), type: 'weird' as Connection['type'] }] } })
    expect(wrapper.find('[data-test="conn-type-badge"]').text()).toBe('W')
  })
})

// --- client 层:ES 模板/监控 API 必须路由到正确的 wailsjs 绑定 ---
// 用户 bug 回归锁:此前 Api/WailsApi 从未声明 listEsTemplates,树的「索引模板」
// 分区经形状断言可选链调用永远拿到 undefined,界面恒显「(无模板)」。
describe('client ES template & cluster-stats bindings', () => {
  it('routes WailsApi es template and monitor calls to the generated wailsjs bindings', async () => {
    const api = new WailsApi()
    vi.mocked(App.ListEsTemplates).mockResolvedValue([{ name: 'tpl-logs', order: 1 }])
    vi.mocked(App.GetEsTemplate).mockResolvedValue({ template_json: '{"index_patterns":["log-*"]}' })
    vi.mocked(App.PutEsTemplate).mockResolvedValue(undefined)
    vi.mocked(App.DeleteEsTemplate).mockResolvedValue(undefined)
    // EsClusterStats 绑定尚未生成,wailsjs 模块类型暂无该导出,经形状断言取 mock。
    const esClusterStats = (App as unknown as { EsClusterStats: ReturnType<typeof vi.fn> }).EsClusterStats
    esClusterStats.mockResolvedValue({ cluster_name: 'demo', status: 'green' })

    await expect(api.listEsTemplates?.('es')).resolves.toEqual([{ name: 'tpl-logs', order: 1 }])
    expect(App.ListEsTemplates).toHaveBeenCalledWith('es')
    await expect(api.getEsTemplate?.({ connection_id: 'es', name: 'tpl-logs' }))
      .resolves.toEqual({ template_json: '{"index_patterns":["log-*"]}' })
    expect(App.GetEsTemplate).toHaveBeenCalledWith({ connection_id: 'es', name: 'tpl-logs' })
    await expect(api.putEsTemplate?.({ connection_id: 'es', name: 'tpl-logs', template_json: '{"index_patterns":["log-*"]}' }))
      .resolves.toBeUndefined()
    expect(App.PutEsTemplate).toHaveBeenCalledWith({ connection_id: 'es', name: 'tpl-logs', template_json: '{"index_patterns":["log-*"]}' })
    await expect(api.esDeleteTemplate?.({ connection_id: 'es', name: 'tpl-logs' })).resolves.toBeUndefined()
    expect(App.DeleteEsTemplate).toHaveBeenCalledWith({ connection_id: 'es', name: 'tpl-logs' })
    await expect(api.esClusterStats?.({ connection_id: 'es' })).resolves.toEqual({ cluster_name: 'demo', status: 'green' })
    expect(esClusterStats).toHaveBeenCalledWith({ connection_id: 'es' })
  })
})

describe('PostgreSQL 数据库 → schema → relation 树', () => {
  const pgConn = (id: string): Connection => ({
    id, name: `conn-${id}`, type: 'postgres',
    config: { host: 'h', port: 5432, username: 'u', password: '', database: 'postgres', tls_mode: 'disable' },
    sort_order: 0, created_at: 1, updated_at: 1,
  })

  function fakePg(overrides: Partial<Api> = {}): Api {
    return fakeApi({
      listPostgresDatabases: vi.fn(async () => ['shop']),
      listPostgresSchemas: vi.fn(async () => ['public', 'app']),
      listPostgresTables: vi.fn(async () => [
        { schema: 'public', relation: 'users', relation_type: 'table' as const, relation_kind: 'table' as const },
        { schema: 'public', relation: 'user_view', relation_type: 'view' as const, relation_kind: 'view' as const },
      ]),
      ...overrides,
    })
  }

  it('展开连接时列出数据库', async () => {
    const api2 = fakePg()
    setApi(api2)
    const wrapper = mount(ConnectionTree, { props: { connections: [pgConn('pg')] } })
    await wrapper.find('[data-test="conn-caret"]').trigger('click')
    await vi.waitFor(() => {
      expect(wrapper.findAll('[data-test="pg-db-node"]')).toHaveLength(1)
    })
    expect(api2.listPostgresDatabases).toHaveBeenCalledWith('pg')
    expect(wrapper.find('[data-test="pg-db-name"]').text()).toBe('shop')
  })

  it('展开数据库节点时懒加载 schema 清单', async () => {
    const api2 = fakePg()
    setApi(api2)
    const wrapper = mount(ConnectionTree, { props: { connections: [pgConn('pg')] } })
    await wrapper.find('[data-test="conn-caret"]').trigger('click')
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="pg-db-node"]').exists()).toBe(true)
    })
    expect(api2.listPostgresSchemas).not.toHaveBeenCalled()
    await wrapper.find('[data-test="pg-db-node"]').trigger('click')
    await vi.waitFor(() => {
      expect(wrapper.findAll('[data-test="pg-schema-node"]')).toHaveLength(2)
    })
    expect(api2.listPostgresSchemas).toHaveBeenCalledWith({ connection_id: 'pg', database: 'shop' })
    expect(wrapper.findAll('[data-test="pg-schema-name"]').map((n) => n.text())).toEqual(['public', 'app'])
  })

  it('展开 schema 节点时懒加载 relation 并按类型标注', async () => {
    const api2 = fakePg()
    setApi(api2)
    const wrapper = mount(ConnectionTree, { props: { connections: [pgConn('pg')] } })
    await wrapper.find('[data-test="conn-caret"]').trigger('click')
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="pg-db-node"]').exists()).toBe(true)
    })
    await wrapper.find('[data-test="pg-db-node"]').trigger('click')
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="pg-schema-node"]').exists()).toBe(true)
    })
    expect(api2.listPostgresTables).not.toHaveBeenCalled()
    await wrapper.findAll('[data-test="pg-schema-node"]')[0].trigger('click')
    await vi.waitFor(() => {
      expect(wrapper.findAll('[data-test="pg-relation-node"]')).toHaveLength(2)
    })
    expect(api2.listPostgresTables).toHaveBeenCalledWith({ connection_id: 'pg', database: 'shop', schema: 'public' })
    expect(wrapper.findAll('[data-test="pg-relation-name"]').map((n) => n.text())).toEqual(['users', 'user_view'])
    expect(wrapper.findAll('[data-test="pg-relation-type"]').map((n) => n.text())).toEqual(['table', 'view'])
  })

  it('双击 relation 节点触发 open-postgres-table', async () => {
    const api2 = fakePg()
    setApi(api2)
    const wrapper = mount(ConnectionTree, { props: { connections: [pgConn('pg')] } })
    await wrapper.find('[data-test="conn-caret"]').trigger('click')
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="pg-db-node"]').exists()).toBe(true)
    })
    await wrapper.find('[data-test="pg-db-node"]').trigger('click')
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="pg-schema-node"]').exists()).toBe(true)
    })
    await wrapper.findAll('[data-test="pg-schema-node"]')[0].trigger('click')
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="pg-relation-node"]').exists()).toBe(true)
    })
    await wrapper.find('[data-test="pg-relation-node"]').trigger('dblclick')
    expect(wrapper.emitted('open-postgres-table')?.[0]).toEqual(['pg', 'shop', 'public', 'users', 'table'])
  })

  it('relation 节点支持键盘打开:role/tabindex 与 Enter/Space 触发', async () => {
    const api2 = fakePg()
    setApi(api2)
    const wrapper = mount(ConnectionTree, { props: { connections: [pgConn('pg')] } })
    await wrapper.find('[data-test="conn-caret"]').trigger('click')
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="pg-db-node"]').exists()).toBe(true)
    })
    await wrapper.find('[data-test="pg-db-node"]').trigger('click')
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="pg-schema-node"]').exists()).toBe(true)
    })
    await wrapper.findAll('[data-test="pg-schema-node"]')[0].trigger('click')
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="pg-relation-node"]').exists()).toBe(true)
    })
    const node = wrapper.find('[data-test="pg-relation-node"]')
    expect(node.attributes('role')).toBe('button')
    expect(node.attributes('tabindex')).toBe('0')
    await node.trigger('keydown.enter')
    expect(wrapper.emitted('open-postgres-table')?.[0]).toEqual(['pg', 'shop', 'public', 'users', 'table'])
    await node.trigger('keydown.space')
    expect(wrapper.emitted('open-postgres-table')?.[1]).toEqual(['pg', 'shop', 'public', 'users', 'table'])
  })

})
