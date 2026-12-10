import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import { setApi } from '@/api/client'
import type { Api } from '@/api/client'
import type { AuditEntry, Connection } from '@/api/types'
import { APP_VERSION } from '@/version'
import { DEFAULT_QUERY_DIR, QUERY_DIR_KEY } from '@/utils/queryDir'
import { useToastStore } from '@/store/toast'
import { useSkinStore } from '@/store/skin'
import { SKIN_LABELS, SKIN_ORDER } from '@/skin/catalog'
import SkinBackdrop from '@/components/skin/SkinBackdrop.vue'
import SettingsPanel from './SettingsPanel.vue'

// SkinBackdrop 渲染器由并行任务实现:按契约 mock 替身(根带 data-test="skin-backdrop",
// props {skin, static}),集成测试只断言接线,不依赖其实现进度。
vi.mock('@/components/skin/SkinBackdrop.vue', () => ({
  default: {
    name: 'SkinBackdrop',
    props: { skin: { type: String, required: true }, static: { type: Boolean, default: false } },
    template: '<div data-test="skin-backdrop" :data-skin="skin"></div>',
  },
}))

const KEY = 'dbclient-theme'

function fakeApi(overrides: Partial<Api> = {}): Api {
  return {
    listConnections: vi.fn(async () => []),
    createConnection: vi.fn(async (c: never) => c),
    deleteConnection: vi.fn(async () => {}),
    testConnection: vi.fn(async () => {}),
    connect: vi.fn(async () => {}),
    disconnect: vi.fn(async () => {}),
    getConnection: vi.fn(async (): Promise<Connection> => ({
      id: 'c1',
      name: 'local',
      type: 'kafka',
      config: { bootstrap_servers: ['localhost:9092'] },
      sort_order: 0,
      created_at: 1,
      updated_at: 1,
    })),
    listTopics: vi.fn(async () => []),
    describeTopic: vi.fn(async () => ({ name: '', partitions: [], configs: [] })),
    describeCluster: vi.fn(async () => ({ cluster_id: '', controller_id: -1, kafka_version: '', brokers: [], under_replicated_partitions: 0 })),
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
    createTopic: vi.fn(async () => {}),
    deleteTopic: vi.fn(async () => {}),
    deleteTopics: vi.fn(async () => []),
    deleteConsumerGroup: vi.fn(async () => {}),
    produceMessage: vi.fn(async () => {}),
    produceMessages: vi.fn(async () => []),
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
    getAppSettings: vi.fn(async () => ({ readonly_mode: false })),
    setAppSettings: vi.fn(async (req: { readonly_mode: boolean }) => ({ readonly_mode: req.readonly_mode })),
    ...overrides,
  }
}

const entry = (overrides: Partial<AuditEntry> = {}): AuditEntry => ({
  id: 1,
  connection_id: 'c1',
  action: 'create_topic',
  target: 'orders',
  result: 'ok',
  detail: '',
  timestamp: 1700000000000,
  ...overrides,
})

function mountPanel(show = true) {
  const wrapper = mount(SettingsPanel, { props: { show } })
  return wrapper
}

// 设置面板改为左侧导航 + 内容区,审计/驱动等内容需先切换对应 tab 才可见。
async function openTab(wrapper: ReturnType<typeof mount>, tab: 'audit' | 'drivers' | 'about'): Promise<void> {
  await wrapper.find(`[data-test="settings-tab-${tab}"]`).trigger('click')
}

describe('SettingsPanel', () => {
  let api: Api
  beforeEach(() => {
    // 组件内使用 useToastStore(检查更新结果提示),mount 需要活跃 pinia。
    setActivePinia(createPinia())
    localStorage.clear()
    document.documentElement.removeAttribute('data-theme')
    api = fakeApi()
    setApi(api)
  })

  it('renders nothing when hidden', () => {
    const wrapper = mountPanel(false)
    expect(wrapper.find('[data-test="settings-panel"]').exists()).toBe(false)
  })

  it('defaults to pink theme and applies it on mount', () => {
    mountPanel()
    expect(document.documentElement.getAttribute('data-theme')).toBe('pink')
    expect(localStorage.getItem(KEY)).toBe('pink')
  })

  it('switching to light persists and applies the theme', async () => {
    const wrapper = mountPanel()
    await wrapper.find('[data-test="select-theme"]').setValue('light')
    expect(document.documentElement.getAttribute('data-theme')).toBe('light')
    expect(localStorage.getItem(KEY)).toBe('light')
  })

  it('switching back to pink from a stored dark theme persists and applies', async () => {
    localStorage.setItem(KEY, 'dark')
    const wrapper = mountPanel()
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark')
    await wrapper.find('[data-test="select-theme"]').setValue('pink')
    expect(document.documentElement.getAttribute('data-theme')).toBe('pink')
    expect(localStorage.getItem(KEY)).toBe('pink')
  })

  it('reads a previously stored theme', () => {
    localStorage.setItem(KEY, 'light')
    const wrapper = mountPanel()
    expect((wrapper.find('[data-test="select-theme"]').element as HTMLSelectElement).value).toBe('light')
    expect(document.documentElement.getAttribute('data-theme')).toBe('light')
  })

  it('emits close', async () => {
    const wrapper = mountPanel()
    await wrapper.find('[data-test="modal-close"]').trigger('click')
    expect(wrapper.emitted('close')).toBeTruthy()
  })

  // --- 左侧导航 + 内容区(macOS 系统设置风格) --------------------------------

  it('defaults to the generic tab with the four nav items and the theme select', () => {
    const wrapper = mountPanel()
    expect(wrapper.find('[data-test="settings-nav"]').exists()).toBe(true)
    for (const id of ['settings-tab-generic', 'settings-tab-audit', 'settings-tab-drivers', 'settings-tab-about']) {
      expect(wrapper.find(`[data-test="${id}"]`).exists()).toBe(true)
    }
    expect(wrapper.find('[data-test="settings-tab-content"]').exists()).toBe(true)
    expect(wrapper.find('[data-test="select-theme"]').exists()).toBe(true)
    expect(wrapper.find('[data-test="drivers-section"]').exists()).toBe(false)
    expect(wrapper.find('[data-test="audit-section"]').exists()).toBe(false)
  })

  it('switches to the audit tab and hides the theme select', async () => {
    const wrapper = mountPanel()
    await openTab(wrapper, 'audit')
    expect(wrapper.find('[data-test="audit-section"]').exists()).toBe(true)
    expect(wrapper.find('[data-test="select-theme"]').exists()).toBe(false)
  })

  it('switches to the drivers tab and shows the drivers section', async () => {
    const wrapper = mountPanel()
    await openTab(wrapper, 'drivers')
    expect(wrapper.find('[data-test="drivers-section"]').exists()).toBe(true)
    expect(wrapper.find('[data-test="select-theme"]').exists()).toBe(false)
  })

  it('shows version, author and a check-update button on the about tab and emits check-update', async () => {
    ;(api.checkUpdate as ReturnType<typeof vi.fn>).mockResolvedValue({
      has_update: true,
      latest_version: 'v9.9.9',
      download_url: 'http://x/mac.zip',
    })
    const wrapper = mountPanel()
    await openTab(wrapper, 'about')
    const content = wrapper.find('[data-test="settings-tab-content"]')
    expect(content.text()).toContain(APP_VERSION)
    expect(content.text()).toContain('By Mr Zp')
    const btn = wrapper.find('[data-test="btn-about-check"]')
    expect(btn.exists()).toBe(true)
    expect(content.text()).toContain('将在 Gitee 检查最新版本')
    await btn.trigger('click')
    await vi.waitFor(() => {
      expect(wrapper.emitted('check-update')).toBeTruthy()
    })
  })

  // --- 关于 tab:手动检查更新 ----------------------------------------------------

  it('手动检查调用 checkUpdate 并携带当前版本', async () => {
    const wrapper = mountPanel()
    await openTab(wrapper, 'about')
    await wrapper.find('[data-test="btn-about-check"]').trigger('click')
    await vi.waitFor(() => {
      expect(api.checkUpdate).toHaveBeenCalledWith({ current_version: APP_VERSION })
    })
  })

  it('已是最新时 toast 提示且不打开更新弹窗', async () => {
    ;(api.checkUpdate as ReturnType<typeof vi.fn>).mockResolvedValue({
      has_update: false,
      latest_version: 'v1.7.1',
    })
    const wrapper = mountPanel()
    await openTab(wrapper, 'about')
    await wrapper.find('[data-test="btn-about-check"]').trigger('click')
    const toast = useToastStore()
    await vi.waitFor(() => {
      expect(toast.message).toBe('当前已是最新版本 v1.7.1')
    })
    expect(wrapper.emitted('check-update')).toBeFalsy()
  })

  it('发现新版本时 emit check-update 打开弹窗,命中忽略的版本也不例外', async () => {
    localStorage.setItem('update.ignoredVersion', 'v9.9.9')
    ;(api.checkUpdate as ReturnType<typeof vi.fn>).mockResolvedValue({
      has_update: true,
      latest_version: 'v9.9.9',
      download_url: 'http://x/mac.zip',
    })
    const wrapper = mountPanel()
    await openTab(wrapper, 'about')
    await wrapper.find('[data-test="btn-about-check"]').trigger('click')
    // 手动检查不受「忽略此版本」限制:仍打开更新弹窗。
    await vi.waitFor(() => {
      expect(wrapper.emitted('check-update')).toBeTruthy()
    })
  })

  it('检查期间按钮禁用,结束后恢复', async () => {
    let resolve!: (v: { has_update: boolean; latest_version: string }) => void
    ;(api.checkUpdate as ReturnType<typeof vi.fn>).mockImplementation(
      () =>
        new Promise((r) => {
          resolve = r as typeof resolve
        }),
    )
    const wrapper = mountPanel()
    await openTab(wrapper, 'about')
    await wrapper.find('[data-test="btn-about-check"]').trigger('click')
    await nextTick()
    expect(wrapper.find('[data-test="btn-about-check"]').attributes('disabled')).toBeDefined()
    resolve({ has_update: false, latest_version: 'v1.7.1' })
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="btn-about-check"]').attributes('disabled')).toBeUndefined()
    })
  })

  it('检查失败时 toast 提示错误', async () => {
    ;(api.checkUpdate as ReturnType<typeof vi.fn>).mockRejectedValue(new Error('network down'))
    const wrapper = mountPanel()
    await openTab(wrapper, 'about')
    await wrapper.find('[data-test="btn-about-check"]').trigger('click')
    const toast = useToastStore()
    await vi.waitFor(() => {
      expect(toast.message).toContain('检查更新失败')
      expect(toast.message).toContain('network down')
    })
    expect(wrapper.emitted('check-update')).toBeFalsy()
  })

  it('does not close when the backdrop is clicked', async () => {
    const wrapper = mountPanel()
    await wrapper.find('[data-test="settings-panel"]').trigger('click')
    expect(wrapper.emitted('close')).toBeFalsy()
  })

  it('loads the audit list on mount and renders one row per entry', async () => {
    ;(api.listAudit as ReturnType<typeof vi.fn>).mockResolvedValue([
      entry({ action: 'create_connection', target: 'local', result: 'ok' }),
      entry({ id: 2, action: 'delete_topic', target: 'orders', result: 'error', detail: 'unknown topic', timestamp: 1700000001000 }),
    ])
    const wrapper = mountPanel()
    await openTab(wrapper, 'audit')
    await vi.waitFor(() => {
      expect(api.listAudit).toHaveBeenCalledWith(200)
    })
    await vi.waitFor(() => {
      expect(wrapper.findAll('[data-test="audit-row"]')).toHaveLength(2)
    })
    const rows = wrapper.findAll('[data-test="audit-row"]')
    // Action labels are localized.
    expect(rows[0].text()).toContain('新建连接')
    expect(rows[1].text()).toContain('删除 Topic')
    // Targets and results render.
    expect(rows[0].text()).toContain('local')
    expect(rows[0].text()).toContain('成功')
    expect(rows[1].text()).toContain('失败')
    expect(rows[1].text()).toContain('unknown topic')
    // Timestamps are formatted (not the raw epoch).
    expect(rows[0].find('[data-test="audit-time"]').text()).not.toBe('1700000000000')
  })

  it('renders the audit table with localized action labels and unknown fallback', async () => {
    ;(api.listAudit as ReturnType<typeof vi.fn>).mockResolvedValue([
      entry({ action: 'reset_group_offset', target: 'grp/t', detail: 'earliest' }),
      entry({ id: 2, action: 'mystery_op', target: 'x', result: 'error' }),
    ])
    const wrapper = mountPanel()
    await openTab(wrapper, 'audit')
    await vi.waitFor(() => {
      expect(wrapper.findAll('[data-test="audit-row"]')).toHaveLength(2)
    })
    const rows = wrapper.findAll('[data-test="audit-row"]')
    expect(rows[0].text()).toContain('重置消费组位移')
    // Unknown actions fall back to the raw action string.
    expect(rows[1].text()).toContain('mystery_op')
  })

  it('shows an empty state when no audit entries exist', async () => {
    ;(api.listAudit as ReturnType<typeof vi.fn>).mockResolvedValue([])
    const wrapper = mountPanel()
    await openTab(wrapper, 'audit')
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="audit-empty"]').exists()).toBe(true)
    })
    expect(wrapper.find('[data-test="audit-table"]').exists()).toBe(false)
  })

  it('re-fetches the audit list when the refresh button is clicked', async () => {
    ;(api.listAudit as ReturnType<typeof vi.fn>).mockResolvedValue([entry()])
    const wrapper = mountPanel()
    await openTab(wrapper, 'audit')
    await vi.waitFor(() => {
      expect(api.listAudit).toHaveBeenCalledTimes(1)
    })
    await wrapper.find('[data-test="audit-refresh"]').trigger('click')
    await vi.waitFor(() => {
      expect(api.listAudit).toHaveBeenCalledTimes(2)
    })
  })

  it('surfaces audit load errors in a banner', async () => {
    ;(api.listAudit as ReturnType<typeof vi.fn>).mockRejectedValue(new Error('disk full'))
    const wrapper = mountPanel()
    await openTab(wrapper, 'audit')
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="audit-error"]').text()).toContain('disk full')
    })
  })

  it('renders the drivers section from ListDrivers with path placeholders', async () => {
    ;(api.listDrivers as ReturnType<typeof vi.fn>).mockResolvedValue([
      { name: 'Kafka', library: 'franz-go', version: 'v1.23.0', default_port: 9092, description: 'Kafka 原生客户端' },
      { name: 'Redis', library: 'go-redis', version: 'v9.22.0', default_port: 6379, description: 'Redis 原生客户端' },
    ])
    const wrapper = mountPanel()
    await openTab(wrapper, 'drivers')
    await vi.waitFor(() => {
      expect(wrapper.findAll('[data-test="driver-row"]')).toHaveLength(2)
    })
    expect(api.listDrivers).toHaveBeenCalled()
    const rows = wrapper.findAll('[data-test="driver-row"]')
    expect(rows).toHaveLength(2)
    expect(rows[0].text()).toContain('Kafka')
    expect(rows[0].text()).toContain('franz-go')
    expect(rows[0].text()).toContain('v1.23.0')
    expect(rows[0].text()).toContain('9092')
    expect(rows[1].text()).toContain('go-redis')
    expect(wrapper.find('[data-test="drivers-hint"]').text()).toContain('驱动为内置原生实现,无需外部路径')
    const pathInput = rows[0].find('[data-test="driver-path"]')
    expect((pathInput.element as HTMLInputElement).placeholder).toBe('外部驱动路径(预留)')
    expect((pathInput.element as HTMLInputElement).disabled).toBe(true)
  })

  it('falls back to the built-in driver constants when ListDrivers fails', async () => {
    ;(api.listDrivers as ReturnType<typeof vi.fn>).mockRejectedValue(new Error('binding not generated'))
    const wrapper = mountPanel()
    await openTab(wrapper, 'drivers')
    await vi.waitFor(() => {
      expect(wrapper.findAll('[data-test="driver-row"]')).toHaveLength(8)
    })
    const texts = wrapper.findAll('[data-test="driver-row"]').map((r) => r.text())
    expect(texts[0]).toContain('franz-go')
    expect(texts[0]).toContain('9092')
    expect(texts[1]).toContain('go-sql-driver/mysql')
    expect(texts[1]).toContain('3306')
    // Hive 已入清单(gohive,端口 10000)。
    const hive = texts.find((t) => t.includes('gohive'))
    expect(hive).toBeDefined()
    expect(hive).toContain('10000')
  })

  // --- 通用 tab:查询文件目录 ---------------------------------------------------

  it('shows the query dir section with the default dir when localStorage is empty', () => {
    const wrapper = mountPanel()
    expect(wrapper.find('[data-test="query-dir-section"]').exists()).toBe(true)
    const input = wrapper.find('[data-test="input-query-dir"]')
    expect(input.exists()).toBe(true)
    expect((input.element as HTMLInputElement).value).toBe(DEFAULT_QUERY_DIR)
    // 说明文字与恢复默认按钮齐备。
    expect(wrapper.find('[data-test="query-dir-section"]').text()).toContain('查询文件目录')
    expect(wrapper.find('[data-test="query-dir-section"]').text()).toContain('SQL 控制台的保存查询将存放为 .sql 文件')
    expect(wrapper.find('[data-test="btn-query-dir-reset"]').exists()).toBe(true)
  })

  it('persists query dir input changes to localStorage immediately', async () => {
    const wrapper = mountPanel()
    await wrapper.find('[data-test="input-query-dir"]').setValue('/tmp/my-queries')
    expect(localStorage.getItem(QUERY_DIR_KEY)).toBe('/tmp/my-queries')
  })

  it('removes the localStorage key when the query dir input is cleared', async () => {
    localStorage.setItem(QUERY_DIR_KEY, '/tmp/my-queries')
    const wrapper = mountPanel()
    expect((wrapper.find('[data-test="input-query-dir"]').element as HTMLInputElement).value).toBe('/tmp/my-queries')
    await wrapper.find('[data-test="input-query-dir"]').setValue('')
    expect(localStorage.getItem(QUERY_DIR_KEY)).toBeNull()
  })

  it('resets the query dir to the default via the reset button', async () => {
    localStorage.setItem(QUERY_DIR_KEY, '/tmp/my-queries')
    const wrapper = mountPanel()
    await wrapper.find('[data-test="btn-query-dir-reset"]').trigger('click')
    expect((wrapper.find('[data-test="input-query-dir"]').element as HTMLInputElement).value).toBe(DEFAULT_QUERY_DIR)
    expect(localStorage.getItem(QUERY_DIR_KEY)).toBe(DEFAULT_QUERY_DIR)
  })

  // --- 通用 tab:生产安全模式(全局只读) --------------------------------------

  it('shows the readonly section with the switch reflecting the backend state', async () => {
    ;(api.getAppSettings as ReturnType<typeof vi.fn>).mockResolvedValue({ readonly_mode: false })
    const wrapper = mountPanel()
    await vi.waitFor(() => {
      expect(api.getAppSettings).toHaveBeenCalled()
    })
    const section = wrapper.find('[data-test="readonly-section"]')
    expect(section.exists()).toBe(true)
    expect(section.text()).toContain('生产安全')
    // 关闭态:无警示文案。
    expect(wrapper.find('[data-test="settings-readonly"]').exists()).toBe(true)
    expect(wrapper.find('[data-test="readonly-warning"]').exists()).toBe(false)
  })

  it('turning the switch on persists readonly_mode and shows the global warning', async () => {
    ;(api.getAppSettings as ReturnType<typeof vi.fn>).mockResolvedValue({ readonly_mode: false })
    ;(api.setAppSettings as ReturnType<typeof vi.fn>).mockImplementation(async (req: { readonly_mode: boolean }) => ({ readonly_mode: req.readonly_mode }))
    const wrapper = mountPanel()
    await vi.waitFor(() => {
      expect(api.getAppSettings).toHaveBeenCalled()
    })
    // 等待加载态结束(开关从 disabled 变为可用)再点击。
    await vi.waitFor(() => {
      expect((wrapper.find('[data-test="settings-readonly"]').element as HTMLButtonElement).disabled).toBe(false)
    })
    await wrapper.find('[data-test="settings-readonly"]').trigger('click')
    await vi.waitFor(() => {
      expect(api.setAppSettings).toHaveBeenCalledWith({ readonly_mode: true })
    })
    // 后端确认开启后展示全局警示文案。
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="readonly-warning"]').text()).toContain('写操作已被全局拒绝')
    })
  })

  it('renders the switch as on when the backend already has readonly mode enabled', async () => {
    ;(api.getAppSettings as ReturnType<typeof vi.fn>).mockResolvedValue({ readonly_mode: true })
    const wrapper = mountPanel()
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="readonly-warning"]').exists()).toBe(true)
    })
    expect(wrapper.find('[data-test="readonly-warning"]').text()).toContain('写操作已被全局拒绝')
  })

  it('reverts the switch and toasts when saving fails', async () => {
    ;(api.getAppSettings as ReturnType<typeof vi.fn>).mockResolvedValue({ readonly_mode: false })
    ;(api.setAppSettings as ReturnType<typeof vi.fn>).mockRejectedValue(new Error('disk full'))
    const wrapper = mountPanel()
    await vi.waitFor(() => {
      expect(api.getAppSettings).toHaveBeenCalled()
    })
    await vi.waitFor(() => {
      expect((wrapper.find('[data-test="settings-readonly"]').element as HTMLButtonElement).disabled).toBe(false)
    })
    await wrapper.find('[data-test="settings-readonly"]').trigger('click')
    await vi.waitFor(() => {
      expect(api.setAppSettings).toHaveBeenCalledWith({ readonly_mode: true })
    })
    const toast = useToastStore()
    await vi.waitFor(() => {
      expect(toast.message).toContain('保存生产安全模式失败')
      expect(toast.message).toContain('disk full')
    })
    // 保存失败:回拨为关闭,不展示警示文案。
    expect(wrapper.find('[data-test="readonly-warning"]').exists()).toBe(false)
  })

  // --- 外观 tab:皮肤选择 --------------------------------------------------------

  it('导航在「通用」之后出现「外观」分组', () => {
    const wrapper = mountPanel()
    const nav = wrapper.find('[data-test="settings-nav"]')
    const appearance = nav.find('[data-test="nav-appearance"]')
    expect(appearance.exists()).toBe(true)
    expect(appearance.text()).toContain('外观')
    // 分组顺序:紧跟通用之后(要求在 generic 后插入 appearance)。
    const labels = nav.findAll('button').map((b) => b.text())
    expect(labels[0]).toContain('通用')
    expect(labels[1]).toContain('外观')
  })

  it('外观页渲染 9 张皮肤卡片,名称与目录一致,默认选中极光(2px accent 描边)', async () => {
    const wrapper = mountPanel()
    await wrapper.find('[data-test="nav-appearance"]').trigger('click')
    const cards = wrapper.findAll('[data-test="skin-card"]')
    expect(cards).toHaveLength(9)
    expect(cards.map((c) => c.attributes('data-skin'))).toEqual([...SKIN_ORDER])
    expect(cards.map((c) => c.text())).toEqual(SKIN_ORDER.map((id) => SKIN_LABELS[id]))
    // 默认皮肤 = 极光:选中卡片带高可见 primary 环 + 发光(非低对比 accent 环)。
    const aurora = wrapper.find('[data-test="skin-card"][data-skin="aurora"]')
    expect(aurora.classes()).toContain('ring-2')
    expect(aurora.classes()).toContain('ring-primary')
    expect(aurora.classes()).toContain('shadow-glow')
    // 其余卡片不带描边。
    const calm = wrapper.find('[data-test="skin-card"][data-skin="calm"]')
    expect(calm.classes()).not.toContain('ring-2')
    // 每张卡片上部缩略图:SkinBackdrop 静态渲染,skin 与卡片一致。
    const thumbs = wrapper.findAllComponents(SkinBackdrop)
    expect(thumbs).toHaveLength(9)
    for (const [i, thumb] of thumbs.entries()) {
      expect(thumb.props('skin')).toBe(SKIN_ORDER[i])
      expect(thumb.props('static')).toBe(true)
    }
  })

  it('点击卡片固化选择并关闭随机模式', async () => {
    localStorage.setItem('skinPreference', JSON.stringify({ selection: 'random', randomPool: ['aurora', 'meteor'] }))
    const wrapper = mountPanel()
    await wrapper.find('[data-test="nav-appearance"]').trigger('click')
    const store = useSkinStore()
    expect(store.isRandom).toBe(true)
    await wrapper.find('[data-test="skin-card"][data-skin="meteor"]').trigger('click')
    // selection 即变非 random(随机开启时点卡片 = 固化选择并关闭随机)。
    expect(store.isRandom).toBe(false)
    expect(store.currentSkin).toBe('meteor')
    expect(JSON.parse(localStorage.getItem('skinPreference') as string)).toEqual({
      selection: 'meteor',
      randomPool: ['aurora', 'meteor'],
    })
  })

  it('随机开启后出现 ✓ 角标,点角标增删随机池且不触发选择', async () => {
    const wrapper = mountPanel()
    await wrapper.find('[data-test="nav-appearance"]').trigger('click')
    // 非随机模式:无角标。
    expect(wrapper.find('[data-test="skin-card-badge"]').exists()).toBe(false)
    // 开启随机(默认池 = 全目录)。
    await wrapper.find('[data-test="random-switch"]').trigger('click')
    const store = useSkinStore()
    expect(store.isRandom).toBe(true)
    const inPoolBadges = wrapper.findAll('[data-test="skin-card-badge"]')
    expect(inPoolBadges).toHaveLength(9)
    for (const badge of inPoolBadges) expect(badge.classes()).toContain('bg-success')
    // 点 aurora 角标:移出池,badge 切为 0.35 透明次级色;selection 仍 random(未触发 select)。
    const auroraCard = wrapper.find('[data-test="skin-card"][data-skin="aurora"]')
    const auroraBadge = auroraCard.find('[data-test="skin-card-badge"]')
    await auroraBadge.trigger('click')
    expect(JSON.parse(localStorage.getItem('skinPreference') as string)).toEqual({
      selection: 'random',
      randomPool: SKIN_ORDER.filter((id) => id !== 'aurora'),
    })
    expect(auroraBadge.classes()).not.toContain('bg-success')
    // 0.35 透明次级色 = bg-muted-foreground/35(toContain 对数组按元素等值比较)。
    expect(auroraBadge.classes()).toContain('bg-muted-foreground/35')
    // 再点:加回池。
    await auroraBadge.trigger('click')
    expect(JSON.parse(localStorage.getItem('skinPreference') as string).randomPool).toHaveLength(9)
    expect(store.isRandom).toBe(true)
  })

  it('hover 卡片实时预览,移开回落生效皮肤', async () => {
    const wrapper = mountPanel()
    await wrapper.find('[data-test="nav-appearance"]').trigger('click')
    const store = useSkinStore()
    expect(store.currentSkin).toBe('aurora')
    await wrapper.find('[data-test="skin-card"][data-skin="meteor"]').trigger('mouseenter')
    expect(store.currentSkin).toBe('meteor')
    await wrapper.find('[data-test="skin-card"][data-skin="meteor"]').trigger('mouseleave')
    expect(store.currentSkin).toBe('aurora')
  })

  it('随机 Switch 关闭时把当前生效皮肤固化为选择', async () => {
    localStorage.setItem('skinPreference', JSON.stringify({ selection: 'random', randomPool: ['aurora', 'meteor'] }))
    const wrapper = mountPanel()
    await wrapper.find('[data-test="nav-appearance"]').trigger('click')
    const store = useSkinStore()
    expect(store.isRandom).toBe(true)
    await wrapper.find('[data-test="random-switch"]').trigger('click')
    expect(store.isRandom).toBe(false)
    // 关闭时 roll 出的生效皮肤固化为 selection(随机值,断言其在勾选范围内)。
    expect(['aurora', 'meteor']).toContain(store.currentSkin)
    expect(JSON.parse(localStorage.getItem('skinPreference') as string).selection).toBe(store.currentSkin)
  })

  it('外观页文案逐字对齐捕影(唯一偏离:「面板」改「应用」——本应用为常驻主窗口)', async () => {
    const wrapper = mountPanel()
    await wrapper.find('[data-test="nav-appearance"]').trigger('click')
    const pane = wrapper.find('[data-test="appearance-section"]')
    expect(pane.text()).toContain('皮肤')
    expect(pane.text()).toContain('全部窗口实时生效；指针悬停卡片可预览。皮肤为动态背景，面板不可见时自动暂停动画。')
    expect(pane.text()).toContain('每次打开随机')
    expect(pane.text()).toContain('打开应用时从勾选范围随机抽一张')
    expect(pane.text()).toContain('关闭时使用选中的皮肤')
  })
})
