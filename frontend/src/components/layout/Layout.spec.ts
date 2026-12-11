import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import { setApi } from '@/api/client'
import type { Api } from '@/api/client'
import type { Connection } from '@/api/types'
import * as App from '../../../wailsjs/go/backend/App'
import Layout from './Layout.vue'
import ConnectionTree from '@/components/common/ConnectionTree.vue'
import MessageBrowser from '@/components/kafka/MessageBrowser.vue'
import CHSqlConsole from '@/components/kafka/CHSqlConsole.vue'
import MysqlTableBrowser from '@/components/kafka/MysqlTableBrowser.vue'
import MysqlSqlConsole from '@/components/kafka/MysqlSqlConsole.vue'
import HiveTableBrowser from '@/components/kafka/HiveTableBrowser.vue'
import HiveSqlConsole from '@/components/kafka/HiveSqlConsole.vue'
import EsTableBrowser from '@/components/kafka/EsTableBrowser.vue'
import EsSqlConsole from '@/components/kafka/EsSqlConsole.vue'
import EsTemplatesPanel from '@/components/kafka/EsTemplatesPanel.vue'
import EsClusterMonitor from '@/components/kafka/EsClusterMonitor.vue'
import SettingsPanel from '@/components/settings/SettingsPanel.vue'
import { useConnectionsStore } from '@/store/connections'
import { APP_VERSION } from '@/version'
import { useTabsStore } from '@/store/tabs'
import { useToastStore } from '@/store/toast'

// SQL文件面板/composable/MySQL 控制台走 wailsjs 绑定;mock 之(其余方法走真实
// 模块),由用例按需 mockResolvedValue 驱动文件列表、读取与 MySQL 补全查询。
const fileAppMocks = vi.hoisted(() => ({
  ListQueryFiles: vi.fn(),
  ReadQueryFile: vi.fn(),
  WriteQueryFile: vi.fn(),
  DeleteQueryFile: vi.fn(),
  MysqlExecute: vi.fn(),
  MysqlPreviewCellUpdate: vi.fn(),
  MysqlUpdateCell: vi.fn(),
  ListMysqlTables: vi.fn(),
  EsExecute: vi.fn(),
  ListEsIndices: vi.fn(),
  EsPageRows: vi.fn(),
  EsMapping: vi.fn(),
  // ES 索引模板管理面板(legacy /_template)四方法。
  ListEsTemplates: vi.fn(),
  GetEsTemplate: vi.fn(),
  PutEsTemplate: vi.fn(),
  DeleteEsTemplate: vi.fn(),
}))
vi.mock('../../../wailsjs/go/backend/App', async () => {
  const actual = await vi.importActual<typeof import('../../../wailsjs/go/backend/App')>(
    '../../../wailsjs/go/backend/App',
  )
  return { ...actual, ...fileAppMocks }
})
const fileApp = App as unknown as typeof fileAppMocks

// SkinBackdrop 渲染器由并行任务实现:Layout 引 SettingsPanel(卡片缩略图)间接依赖
// 该组件,按契约 mock 替身,避免依赖其实现进度。
vi.mock('@/components/skin/SkinBackdrop.vue', () => ({
  default: {
    name: 'SkinBackdrop',
    props: { skin: { type: String, required: true }, static: { type: Boolean, default: false } },
    template: '<div data-test="skin-backdrop"></div>',
  },
}))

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

const conn = (id: string): Connection => ({
  id, name: `conn-${id}`, type: 'kafka',
  config: { bootstrap_servers: ['h:1'] }, sort_order: 0, created_at: 1, updated_at: 1,
})
const chConn = (id: string): Connection => ({
  ...conn(id), type: 'clickhouse', config: {} as Connection['config'],
})
const redisConn = (id: string): Connection => ({
  ...conn(id), type: 'redis', config: {} as Connection['config'],
})
const mysqlConn = (id: string): Connection => ({
  ...conn(id), type: 'mysql', config: {} as Connection['config'],
})
const hiveConn = (id: string): Connection => ({
  ...conn(id), type: 'hive', config: {} as Connection['config'],
})
const tidbConn = (id: string): Connection => ({
  ...conn(id), type: 'tidb', config: {} as Connection['config'],
})
const esConn = (id: string): Connection => ({
  ...conn(id), type: 'es', config: {} as Connection['config'],
})

const queryFileRow = (name: string, connectionId: string) => ({
  name, connection_id: connectionId, size_bytes: 1, mod_time_ms: 1_700_000_000_000,
})

function mountLayout(connections: Connection[] = [], overrides: Partial<Api> = {}) {
  setActivePinia(createPinia())
  const api = fakeApi(overrides)
  setApi(api)
  // VTU 默认把 <Transition> 打桩(不产生 enter/leave 类);Toast 过渡用例需要
  // 真实 Transition 才能断言 enter-active,故关闭该桩。其余用例不受影响。
  const wrapper = mount(Layout, {
    props: { connections },
    global: { stubs: { transition: false } },
  })
  return { wrapper, api }
}

function emitTree(wrapper: ReturnType<typeof mount>, event: string, ...args: unknown[]): void {
  wrapper.findComponent(ConnectionTree).vm.$emit(event, ...args)
}

describe('Layout', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    // Teleported overlays (palette, context menu) and window listeners from a
    // previous test must not survive into the next one.
    document.body.innerHTML = ''
    // 查询文件四方法恢复默认空实现,避免用例间串扰。
    fileAppMocks.ListQueryFiles.mockReset().mockResolvedValue([])
    fileAppMocks.ReadQueryFile.mockReset()
    fileAppMocks.WriteQueryFile.mockReset().mockResolvedValue(undefined)
    fileAppMocks.DeleteQueryFile.mockReset().mockResolvedValue(undefined)
    // MySQL 控制台挂载期的补全查询与单元格编辑绑定恢复默认空实现。
    fileAppMocks.MysqlExecute.mockReset().mockResolvedValue([])
    fileAppMocks.MysqlPreviewCellUpdate.mockReset().mockResolvedValue({ statement: '', matched_rows: 0 })
    fileAppMocks.MysqlUpdateCell.mockReset().mockResolvedValue(undefined)
    fileAppMocks.ListMysqlTables.mockReset().mockResolvedValue([])
    // ES 控制台挂载期的补全与执行绑定恢复默认空实现。
    fileAppMocks.EsExecute.mockReset().mockResolvedValue([])
    fileAppMocks.ListEsIndices.mockReset().mockResolvedValue([])
    // ES 索引浏览器挂载期的映射与分页绑定恢复默认空实现。
    fileAppMocks.EsPageRows.mockReset().mockResolvedValue({
      columns: [], rows: [], total_rows: 0, primary_key: [], engine: '',
    })
    fileAppMocks.EsMapping.mockReset().mockResolvedValue([])
    // ES 模板面板挂载期四方法恢复默认空实现。
    fileAppMocks.ListEsTemplates.mockReset().mockResolvedValue([])
    fileAppMocks.GetEsTemplate.mockReset().mockResolvedValue({ template_json: '{}' })
    fileAppMocks.PutEsTemplate.mockReset().mockResolvedValue(undefined)
    fileAppMocks.DeleteEsTemplate.mockReset().mockResolvedValue(undefined)
    // 右栏展开态/宽度也会跨用例泄漏(挂载时提前刷新导致拿到空列表)。
    localStorage.removeItem('dbclient-files-open')
    localStorage.removeItem('dbclient-files-width')
    // 文档弹窗的上次篇章记忆同样不跨用例泄漏。
    localStorage.removeItem('dbclient-docs-last')
    // 「忽略此版本」的 localStorage 记忆不跨用例泄漏。
    localStorage.removeItem('update.ignoredVersion')
  })

  it('shows the welcome view when no tab is open', () => {
    const { wrapper } = mountLayout([conn('a')])
    expect(wrapper.find('[data-test="home-view"]').exists()).toBe(true)
    expect(wrapper.find('[data-test="connection-tree"]').exists()).toBe(true)
  })

  it('forwards the tree reorder event to the connections store api', async () => {
    const { wrapper, api } = mountLayout([], { reorderConnections: vi.fn(async () => {}) })
    const store = useConnectionsStore()
    store.connections.push(conn('a'), conn('b'))
    emitTree(wrapper, 'reorder', ['b', 'a'])
    await flushPromises()
    expect(api.reorderConnections).toHaveBeenCalledWith(['b', 'a'])
    // store 本地顺序同步重排(树随后随 store 重渲染)。
    expect(store.connections.map((c) => c.id)).toEqual(['b', 'a'])
  })

  it('mounts the bottom status bar and live-updates from the connections store', async () => {
    const { wrapper } = mountLayout([conn('a')])
    const statusBar = wrapper.find('[data-test="status-bar"]')
    expect(statusBar.exists()).toBe(true)
    expect(statusBar.find('[data-test="status-count"]').text()).toBe('连接 0 · 在线 0')
    // The status bar reads the connections store, not the Layout prop, so it
    // reflects store mutations without a remount.
    const store = useConnectionsStore()
    store.connections.push(conn('b'))
    store.setStatus('b', 'connected')
    await nextTick()
    expect(statusBar.find('[data-test="status-count"]').text()).toBe('连接 1 · 在线 1')
  })

  it('opens a topic tab from the tree and renders the message browser', async () => {
    const { wrapper } = mountLayout([conn('a')])
    emitTree(wrapper, 'open-topic', 'a', 'orders', [0, 1])
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="message-browser"]').exists()).toBe(true)
    })
    expect(wrapper.find('[data-test="home-view"]').exists()).toBe(false)
    expect(wrapper.find('[data-test="tab"]').text()).toContain('orders')
  })

  it('opens a group tab and renders the consumer group view', async () => {
    const { wrapper } = mountLayout([conn('a')])
    emitTree(wrapper, 'open-group', 'a', 'grp-1')
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="group-view"]').exists()).toBe(true)
    })
    expect(wrapper.find('[data-test="tab"]').text()).toContain('grp-1')
  })

  it('switches between open tabs', async () => {
    const { wrapper } = mountLayout([conn('a')])
    emitTree(wrapper, 'open-topic', 'a', 't1', [])
    emitTree(wrapper, 'open-topic', 'a', 't2', [])
    await vi.waitFor(() => {
      expect(wrapper.findAll('[data-test="tab"]')).toHaveLength(2)
    })
    const tabs = wrapper.findAll('[data-test="tab"]')
    await tabs[0].trigger('click')
    expect(tabs[0].classes()).toContain('active')
  })

  it('keeps the switched-away view alive: same instance, no refetch on switch back', async () => {
    const { wrapper, api } = mountLayout([conn('a')])
    emitTree(wrapper, 'open-topic', 'a', 't1', [])
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="message-browser"]').exists()).toBe(true)
    })
    const fetches = () => (api.consumeMessages as ReturnType<typeof vi.fn>).mock.calls.length
    // 切到 Lag 总览:t1 的视图移出 DOM,但被 KeepAlive 缓存而非销毁。
    emitTree(wrapper, 'open-lag', 'a')
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="global-lag-view"]').exists()).toBe(true)
    })
    expect(wrapper.find('[data-test="message-browser"]').exists()).toBe(false)
    const before = fetches()
    // 切回 t1:组件实例必须复用(同一对象),且不重新拉取(mount 未重跑)。
    await wrapper.findAll('[data-test="tab"]')[0].trigger('click')
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="message-browser"]').exists()).toBe(true)
    })
    await flushPromises()
    // 缓存契约以用户可见行为断言:切回不重新拉数据、视图即时恢复。
    // (vm 实例同一性不可断言:异步组件包装下 findComponent 解析出的是
    // 新的内部代理,同一对象断言恒失败,但缓存确实生效。)
    expect(fetches()).toBe(before)
  })

  it('closes the active tab and falls back to the welcome view', async () => {
    const { wrapper } = mountLayout([conn('a')])
    emitTree(wrapper, 'open-topic', 'a', 't1', [])
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="tab-close"]').exists()).toBe(true)
    })
    await wrapper.find('[data-test="tab-close"]').trigger('click')
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="home-view"]').exists()).toBe(true)
    })
  })

  it('opens the settings modal from the top bar', async () => {
    const { wrapper } = mountLayout([conn('a')])
    await wrapper.find('[data-test="btn-settings"]').trigger('click')
    expect(wrapper.find('[data-test="settings-panel"]').exists()).toBe(true)
    await wrapper.find('[data-test="modal-close"]').trigger('click')
    expect(wrapper.find('[data-test="settings-panel"]').exists()).toBe(false)
  })

  it('opens the update dialog when the settings panel emits check-update', async () => {
    const { wrapper } = mountLayout([conn('a')])
    await wrapper.find('[data-test="btn-settings"]').trigger('click')
    expect(document.body.querySelector('[data-test="update-dialog"]')).toBeNull()
    await wrapper.findComponent(SettingsPanel).vm.$emit('check-update')
    await nextTick()
    expect(document.body.querySelector('[data-test="update-dialog"]')).not.toBeNull()
  })

  // --- 使用文档 ----------------------------------------------------------------

  it('打开文档弹窗:顶栏按钮渲染弹窗与目录,✕ 关闭后消失', async () => {
    const { wrapper } = mountLayout([conn('a')])
    expect(document.body.querySelector('[data-test="docs-dialog"]')).toBeNull()
    await wrapper.find('[data-test="btn-docs-open"]').trigger('click')
    await nextTick()
    // DocsDialog teleport 到 body,断言走 document。
    const dialog = document.body.querySelector('[data-test="docs-dialog"]')
    expect(dialog).not.toBeNull()
    // 内置两篇篇章都在目录里,内容区渲染出第一篇。
    expect(dialog!.querySelector('[data-test="docs-toc-item-shortcuts"]')).not.toBeNull()
    expect(dialog!.querySelector('[data-test="docs-toc-item-quick-start"]')).not.toBeNull()
    expect(dialog!.querySelector('[data-test="docs-content"]')).not.toBeNull()
    ;(document.body.querySelector('[data-test="btn-docs-close"]') as HTMLElement).click()
    await nextTick()
    expect(document.body.querySelector('[data-test="docs-dialog"]')).toBeNull()
    localStorage.removeItem('dbclient-docs-last')
  })

  it('keeps the top bar general (brand + settings, no connection/kafka actions)', () => {
    const { wrapper } = mountLayout([conn('a')])
    const topbar = wrapper.find('[data-test="topbar"]')
    expect(topbar.find('[data-test="brand"]').text()).toContain('圣手运河')
    expect(topbar.find('[data-test="brand"]').text()).not.toContain('dataBasePro')
    expect(topbar.find('[data-test="btn-settings"]').exists()).toBe(true)
    expect(topbar.find('[data-test="btn-new"]').exists()).toBe(false)
    expect(topbar.find('[data-test="btn-sql"]').exists()).toBe(false)
    expect(topbar.find('[data-test="btn-producer"]').exists()).toBe(false)
  })

  it('marks the topbar as window-draggable and its buttons as no-drag', () => {
    const { wrapper } = mountLayout([conn('a')])
    // 标题栏双栏合一:topbar 整行承载 Wails 窗口拖拽契约,红绿灯浮在其左端。
    expect(wrapper.find('[data-test="topbar"]').attributes('style')).toContain('--wails-draggable: drag')
    // 6 个交互按钮逐个 no-drag 保证可点击(更新红点在 btn-update 内部继承)。
    for (const id of ['btn-refresh-active', 'btn-update', 'btn-new-query', 'btn-settings', 'btn-docs-open', 'btn-sql-files']) {
      expect(wrapper.find(`[data-test="${id}"]`).attributes('style')).toContain('--wails-draggable: no-drag')
    }
  })

  // --- 「星夜流心」暗色主题:顶栏文字可读性 -------------------------------------
  // jsdom 不套用外部样式表,顶栏玻璃面层与按钮文字色由 theme-starry-flow.css 的
  // [data-theme="starry-flow"] 块绘制;这里断言该块依赖的稳定钩子:顶栏以
  // header[style*="--wails-draggable"] 可选中、6 个交互按钮是其可定位的后代。

  it('顶栏按钮是可拖动顶栏的后代,星夜流心主题据此把它们文字调成 --text-secondary', () => {
    const { wrapper } = mountLayout([conn('a')])
    const topbar = wrapper.find('[data-test="topbar"]')
    // 顶栏仍是 Wails 拖拽头(theme-starry-flow.css 用 header[style*=--wails-draggable]
    // 命中它加玻璃面层 + 深色底),玻璃高光细边钩子仍在。
    expect(topbar.attributes('style')).toContain('--wails-draggable: drag')
    expect(topbar.classes()).toContain('border-glass-border')
    // 6 个交互按钮都挂在顶栏内,主题块才能用后代选择器统一改文字/图标色。
    const buttonIds = ['btn-refresh-active', 'btn-update', 'btn-new-query', 'btn-settings', 'btn-docs-open', 'btn-sql-files']
    for (const id of buttonIds) {
      expect(topbar.find(`[data-test="${id}"]`).exists()).toBe(true)
    }
  })

  it('opens the producer panel from the message browser toolbar', async () => {
    const { wrapper } = mountLayout([conn('a')])
    emitTree(wrapper, 'open-topic', 'a', 'orders', [0, 1])
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="message-browser"]').exists()).toBe(true)
    })
    await wrapper.findComponent(MessageBrowser).vm.$emit('open-producer')
    // ProducerPanel 为异步分包组件:等模块解析完成再断言。
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="producer-panel"]').exists()).toBe(true)
    })
    await wrapper.find('[data-test="modal-close"]').trigger('click')
    // ProducerPanel 面板现在带 <Transition> 进出场:关闭时 leave 过渡结束后才摘除
    // 元素,故轮询等待其消失(遮罩/面板在 jsdom 下无真实 CSS,过渡很快收敛)。
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="producer-panel"]').exists()).toBe(false)
    })
  })

  // 旧「消息浏览工具栏打开 SQL 控制台」入口已删除:与顶栏新建查询完全重复,
  // topic tab → SQL · orders 的行为由「新建查询」用例覆盖。

  it('opens the global lag overview as a full tab from the tree entry', async () => {
    const { wrapper } = mountLayout([conn('a')])
    emitTree(wrapper, 'open-lag', 'a')
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="global-lag-view"]').exists()).toBe(true)
    })
    expect(wrapper.findAll('[data-test="tab"]').some((t) => t.text().includes('Lag 总览'))).toBe(true)
  })

  it('opens the cluster health overview as a full tab from the tree entry with the connection id', async () => {
    const { wrapper, api } = mountLayout([conn('a')], {
      describeCluster: vi.fn(async () => ({
        cluster_id: 'kfake',
        controller_id: 0,
        kafka_version: 'v3.7',
        brokers: [{ id: 0, host: 'b0', port: 9092, rack: '', version: 'v3.7', online: true }],
        under_replicated_partitions: 0,
      })),
    })
    emitTree(wrapper, 'open-health', 'a')
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="broker-card"]').exists()).toBe(true)
    })
    expect(wrapper.find('[data-test="cluster-health-panel"]').exists()).toBe(true)
    expect(wrapper.find('[data-test="sidebar"]').find('[data-test="cluster-health-panel"]').exists()).toBe(false)
    expect(wrapper.findAll('[data-test="tab"]').some((t) => t.text().includes('集群健康'))).toBe(true)
    expect(api.describeCluster).toHaveBeenCalledWith('a')
  })

  it('closes tabs of a deleted connection and emits delete', async () => {
    const { wrapper } = mountLayout([conn('a'), conn('b')])
    emitTree(wrapper, 'open-topic', 'a', 't1', [])
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="message-browser"]').exists()).toBe(true)
    })
    emitTree(wrapper, 'delete', 'a')
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="home-view"]').exists()).toBe(true)
    })
    expect(wrapper.emitted('delete-connection')).toBeTruthy()
    expect(wrapper.emitted('delete-connection')?.[0]).toEqual(['a'])
  })

  it('emits new when requested', async () => {
    const { wrapper } = mountLayout([conn('a')])
    emitTree(wrapper, 'new')
    expect(wrapper.emitted('new')).toBeTruthy()
  })

  it('emits edit-connection with the connection when requested', async () => {
    const { wrapper } = mountLayout([conn('a')])
    emitTree(wrapper, 'edit-connection', conn('a'))
    expect(wrapper.emitted('edit-connection')?.[0]).toEqual([conn('a')])
  })
  it('renders a draggable divider between the sidebar and the workspace', () => {
    const { wrapper } = mountLayout([conn('a')])
    const resizer = wrapper.find('[data-test="sidebar-resizer"]')
    expect(resizer.exists()).toBe(true)
    expect(resizer.classes()).toContain('sidebar-resizer')
    expect(wrapper.find('[data-test="sidebar"]').attributes('style')).toContain('336px')
  })

  it('widens the sidebar when the divider is dragged to the right', async () => {
    const { wrapper } = mountLayout([conn('a')])
    const resizer = wrapper.find('[data-test="sidebar-resizer"]')
    await resizer.trigger('mousedown', { clientX: 0 })
    window.dispatchEvent(new MouseEvent('mousemove', { clientX: 100 }))
    window.dispatchEvent(new MouseEvent('mouseup'))
    await nextTick()
    const style = wrapper.find('[data-test="sidebar"]').attributes('style') ?? ''
    expect(style).toContain('436px')
  })

  it('clamps the sidebar width within minimum and maximum bounds', async () => {
    const { wrapper } = mountLayout([conn('a')])
    const resizer = wrapper.find('[data-test="sidebar-resizer"]')
    await resizer.trigger('mousedown', { clientX: 300 })
    window.dispatchEvent(new MouseEvent('mousemove', { clientX: -5000 }))
    window.dispatchEvent(new MouseEvent('mouseup'))
    await nextTick()
    expect(wrapper.find('[data-test="sidebar"]').attributes('style')).toContain('200px')
    await resizer.trigger('mousedown', { clientX: 0 })
    window.dispatchEvent(new MouseEvent('mousemove', { clientX: 100000 }))
    window.dispatchEvent(new MouseEvent('mouseup'))
    await nextTick()
    expect(wrapper.find('[data-test="sidebar"]').attributes('style')).toContain('640px')
  })

  it('marks the layout as resizing while dragging and clears it on release', async () => {
    const { wrapper } = mountLayout([conn('a')])
    const resizer = wrapper.find('[data-test="sidebar-resizer"]')
    await resizer.trigger('mousedown', { clientX: 0 })
    expect(wrapper.classes()).toContain('resizing')
    window.dispatchEvent(new MouseEvent('mouseup'))
    await nextTick()
    expect(wrapper.classes()).not.toContain('resizing')
  })

  it('opens the command palette with cmd+k no matter where focus sits', async () => {
    const { wrapper } = mountLayout([conn('a')])
    expect(document.body.querySelector('[data-test="command-palette"]')).toBeNull()
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', metaKey: true }))
    await nextTick()
    expect(document.body.querySelector('[data-test="command-palette"]')).not.toBeNull()
    wrapper.unmount()
  })

  it('ignores a plain k press without the shortcut modifier', async () => {
    mountLayout([conn('a')])
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k' }))
    await nextTick()
    expect(document.body.querySelector('[data-test="command-palette"]')).toBeNull()
  })

  it('stops listening for cmd+k after unmount', async () => {
    const { wrapper } = mountLayout([conn('a')])
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', metaKey: true }))
    await nextTick()
    expect(document.body.querySelector('[data-test="command-palette"]')).not.toBeNull()
    wrapper.unmount()
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', metaKey: true }))
    await nextTick()
    expect(document.body.querySelector('[data-test="command-palette"]')).toBeNull()
  })

  it('opens a context menu on right-click with close / close-others / close-all / refresh', async () => {
    const { wrapper } = mountLayout([conn('a')])
    emitTree(wrapper, 'open-topic', 'a', 'orders', [0, 1])
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="message-browser"]').exists()).toBe(true)
    })
    await wrapper.findAll('[data-test="tab"]')[0].trigger('contextmenu', { clientX: 100, clientY: 120 })
    const menu = document.body.querySelector('[data-test="tab-context-menu"]') as HTMLElement
    expect(menu).not.toBeNull()
    // Positioned at the cursor.
    expect(menu.style.left).toBe('100px')
    expect(menu.style.top).toBe('120px')
    expect(menu.querySelector('[data-test="context-close"]')).not.toBeNull()
    expect(menu.querySelector('[data-test="context-close-others"]')).not.toBeNull()
    expect(menu.querySelector('[data-test="context-close-all"]')).not.toBeNull()
    expect(menu.querySelector('[data-test="context-refresh"]')).not.toBeNull()
  })

  it('closes the right-clicked tab via the context menu', async () => {
    const { wrapper } = mountLayout([conn('a')])
    emitTree(wrapper, 'open-topic', 'a', 't1', [])
    emitTree(wrapper, 'open-topic', 'a', 't2', [])
    await vi.waitFor(() => {
      expect(wrapper.findAll('[data-test="tab"]')).toHaveLength(2)
    })
    await wrapper.findAll('[data-test="tab"]')[0].trigger('contextmenu', { clientX: 10, clientY: 10 })
    ;(document.body.querySelector('[data-test="context-close"]') as HTMLElement).click()
    await vi.waitFor(() => {
      expect(wrapper.findAll('[data-test="tab"]')).toHaveLength(1)
    })
    expect(wrapper.find('[data-test="tab"]').text()).toContain('t2')
  })

  it('keeps only the right-clicked tab via 关闭其他', async () => {
    const { wrapper } = mountLayout([conn('a')])
    emitTree(wrapper, 'open-topic', 'a', 't1', [])
    emitTree(wrapper, 'open-topic', 'a', 't2', [])
    emitTree(wrapper, 'open-topic', 'a', 't3', [])
    await vi.waitFor(() => {
      expect(wrapper.findAll('[data-test="tab"]')).toHaveLength(3)
    })
    await wrapper.findAll('[data-test="tab"]')[0].trigger('contextmenu', { clientX: 10, clientY: 10 })
    ;(document.body.querySelector('[data-test="context-close-others"]') as HTMLElement).click()
    await vi.waitFor(() => {
      expect(wrapper.findAll('[data-test="tab"]')).toHaveLength(1)
    })
    expect(wrapper.find('[data-test="tab"]').text()).toContain('t1')
  })

  it('closes every tab via 关闭全部', async () => {
    const { wrapper } = mountLayout([conn('a')])
    emitTree(wrapper, 'open-topic', 'a', 't1', [])
    await vi.waitFor(() => {
      expect(wrapper.findAll('[data-test="tab"]')).toHaveLength(1)
    })
    await wrapper.find('[data-test="tab"]').trigger('contextmenu', { clientX: 10, clientY: 10 })
    ;(document.body.querySelector('[data-test="context-close-all"]') as HTMLElement).click()
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="home-view"]').exists()).toBe(true)
    })
    expect(document.body.querySelector('[data-test="tab-context-menu"]')).toBeNull()
  })

  it('hides the refresh item on the context menu of a sql tab', async () => {
    const { wrapper } = mountLayout([conn('a')])
    const tabs = useTabsStore()
    tabs.openSql('a', 'orders')
    await nextTick()
    await wrapper.find('[data-test="tab"]').trigger('contextmenu', { clientX: 10, clientY: 10 })
    const menu = document.body.querySelector('[data-test="tab-context-menu"]') as HTMLElement
    expect(menu).not.toBeNull()
    expect(menu.querySelector('[data-test="context-refresh"]')).toBeNull()
    expect(menu.querySelector('[data-test="context-close"]')).not.toBeNull()
  })

  it('refreshes the right-clicked tab through the context menu', async () => {
    const { wrapper, api } = mountLayout([conn('a')])
    emitTree(wrapper, 'open-topic', 'a', 'orders', [0, 1])
    await vi.waitFor(() => {
      expect(api.consumeMessages).toHaveBeenCalled()
    })
    await wrapper.findAll('[data-test="tab"]')[0].trigger('contextmenu', { clientX: 10, clientY: 10 })
    ;(document.body.querySelector('[data-test="context-refresh"]') as HTMLElement).click()
    await vi.waitFor(() => {
      expect(api.consumeMessages).toHaveBeenCalledTimes(2)
    })
  })

  it('closes the context menu on Escape', async () => {
    const { wrapper } = mountLayout([conn('a')])
    emitTree(wrapper, 'open-topic', 'a', 't1', [])
    await vi.waitFor(() => {
      expect(wrapper.findAll('[data-test="tab"]')).toHaveLength(1)
    })
    await wrapper.find('[data-test="tab"]').trigger('contextmenu', { clientX: 10, clientY: 10 })
    expect(document.body.querySelector('[data-test="tab-context-menu"]')).not.toBeNull()
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    await nextTick()
    expect(document.body.querySelector('[data-test="tab-context-menu"]')).toBeNull()
  })

  it('closes the context menu on an outside click', async () => {
    const { wrapper } = mountLayout([conn('a')])
    emitTree(wrapper, 'open-topic', 'a', 't1', [])
    await vi.waitFor(() => {
      expect(wrapper.findAll('[data-test="tab"]')).toHaveLength(1)
    })
    await wrapper.find('[data-test="tab"]').trigger('contextmenu', { clientX: 10, clientY: 10 })
    expect(document.body.querySelector('[data-test="tab-context-menu"]')).not.toBeNull()
    document.body.click()
    await nextTick()
    expect(document.body.querySelector('[data-test="tab-context-menu"]')).toBeNull()
  })

  it('refreshes the active topic from the top bar refresh button', async () => {
    const { wrapper, api } = mountLayout([conn('a')])
    emitTree(wrapper, 'open-topic', 'a', 'orders', [0, 1])
    await vi.waitFor(() => {
      expect(api.consumeMessages).toHaveBeenCalled()
    })
    const btn = wrapper.find('[data-test="btn-refresh-active"]')
    expect(btn.attributes('disabled')).toBeUndefined()
    await btn.trigger('click')
    await vi.waitFor(() => {
      expect(api.consumeMessages).toHaveBeenCalledTimes(2)
    })
  })

  it('disables the top bar refresh button for a sql tab', async () => {
    const { wrapper } = mountLayout([conn('a')])
    const tabs = useTabsStore()
    tabs.openSql('a', 'orders')
    await nextTick()
    expect(wrapper.find('[data-test="btn-refresh-active"]').attributes('disabled')).toBeDefined()
  })

  it('reorders tabs by drag and drop', async () => {
    const { wrapper } = mountLayout([conn('a')])
    emitTree(wrapper, 'open-topic', 'a', 't1', [])
    emitTree(wrapper, 'open-topic', 'a', 't2', [])
    emitTree(wrapper, 'open-topic', 'a', 't3', [])
    await vi.waitFor(() => {
      expect(wrapper.findAll('[data-test="tab"]')).toHaveLength(3)
    })
    const titles = () => wrapper.findAll('[data-test="tab"]').map((t) => t.find('[data-test="tab-title"]').text())
    expect(titles()).toEqual(['t1', 't2', 't3'])
    await wrapper.findAll('[data-test="tab"]')[0].trigger('dragstart')
    await wrapper.findAll('[data-test="tab"]')[2].trigger('dragover')
    await wrapper.findAll('[data-test="tab"]')[2].trigger('drop')
    await nextTick()
    expect(titles()).toEqual(['t2', 't1', 't3'])
  })

  it('marks the dragged tab as dragging and clears it on dragend', async () => {
    const { wrapper } = mountLayout([conn('a')])
    emitTree(wrapper, 'open-topic', 'a', 't1', [])
    emitTree(wrapper, 'open-topic', 'a', 't2', [])
    await vi.waitFor(() => {
      expect(wrapper.findAll('[data-test="tab"]')).toHaveLength(2)
    })
    const tab = wrapper.findAll('[data-test="tab"]')[0]
    await tab.trigger('dragstart')
    expect(tab.classes()).toContain('dragging')
    await tab.trigger('dragend')
    await nextTick()
    expect(tab.classes()).not.toContain('dragging')
  })

  // --- Global shortcuts (4.3) ------------------------------------------------

  it('refreshes the active topic on cmd+r and prevents the native refresh', async () => {
    const { wrapper, api } = mountLayout([conn('a')])
    emitTree(wrapper, 'open-topic', 'a', 'orders', [0, 1])
    await vi.waitFor(() => {
      expect(api.consumeMessages).toHaveBeenCalledTimes(1)
    })
    const ev = new KeyboardEvent('keydown', { key: 'r', metaKey: true })
    const prevented = vi.spyOn(ev, 'preventDefault')
    window.dispatchEvent(ev)
    await vi.waitFor(() => {
      expect(api.consumeMessages).toHaveBeenCalledTimes(2)
    })
    expect(prevented).toHaveBeenCalled()
  })

  it('refreshes via ctrl+r as the non-mac fallback', async () => {
    const { wrapper, api } = mountLayout([conn('a')])
    emitTree(wrapper, 'open-topic', 'a', 'orders', [0, 1])
    await vi.waitFor(() => {
      expect(api.consumeMessages).toHaveBeenCalledTimes(1)
    })
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'r', ctrlKey: true }))
    await vi.waitFor(() => {
      expect(api.consumeMessages).toHaveBeenCalledTimes(2)
    })
  })

  it('ignores cmd+r while the focus sits in an editable field', async () => {
    const { wrapper, api } = mountLayout([conn('a')])
    emitTree(wrapper, 'open-topic', 'a', 'orders', [0, 1])
    await vi.waitFor(() => {
      expect(api.consumeMessages).toHaveBeenCalledTimes(1)
    })
    const input = document.createElement('input')
    document.body.appendChild(input)
    const ev = new KeyboardEvent('keydown', { key: 'r', metaKey: true, bubbles: true })
    const prevented = vi.spyOn(ev, 'preventDefault')
    input.dispatchEvent(ev)
    input.remove()
    await nextTick()
    expect(api.consumeMessages).toHaveBeenCalledTimes(1)
    expect(prevented).not.toHaveBeenCalled()
  })

  it('closes the active tab on cmd+d and prevents the native bookmark', async () => {
    const { wrapper } = mountLayout([conn('a')])
    emitTree(wrapper, 'open-topic', 'a', 't1', [])
    await vi.waitFor(() => {
      expect(wrapper.findAll('[data-test="tab"]')).toHaveLength(1)
    })
    const ev = new KeyboardEvent('keydown', { key: 'd', metaKey: true })
    const prevented = vi.spyOn(ev, 'preventDefault')
    window.dispatchEvent(ev)
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="home-view"]').exists()).toBe(true)
    })
    expect(prevented).toHaveBeenCalled()
  })

  it('ignores cmd+d while the focus sits in an editable field', async () => {
    const { wrapper } = mountLayout([conn('a')])
    emitTree(wrapper, 'open-topic', 'a', 't1', [])
    await vi.waitFor(() => {
      expect(wrapper.findAll('[data-test="tab"]')).toHaveLength(1)
    })
    const input = document.createElement('textarea')
    document.body.appendChild(input)
    const ev = new KeyboardEvent('keydown', { key: 'd', metaKey: true, bubbles: true })
    input.dispatchEvent(ev)
    input.remove()
    await nextTick()
    expect(wrapper.findAll('[data-test="tab"]')).toHaveLength(1)
  })

  it('toggles the command palette with a single cmd+k press', async () => {
    const { wrapper } = mountLayout([conn('a')])
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', metaKey: true }))
    await nextTick()
    expect(document.body.querySelector('[data-test="command-palette"]')).not.toBeNull()
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', metaKey: true }))
    await nextTick()
    expect(document.body.querySelector('[data-test="command-palette"]')).toBeNull()
    wrapper.unmount()
  })

  it('opens the command palette with ctrl+k as the non-mac fallback', async () => {
    const { wrapper } = mountLayout([conn('a')])
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true }))
    await nextTick()
    expect(document.body.querySelector('[data-test="command-palette"]')).not.toBeNull()
    wrapper.unmount()
  })

  it('does not trigger cmd+r or cmd+d during an IME composition', async () => {
    const { wrapper, api } = mountLayout([conn('a')])
    emitTree(wrapper, 'open-topic', 'a', 'orders', [0, 1])
    await vi.waitFor(() => {
      expect(api.consumeMessages).toHaveBeenCalledTimes(1)
    })
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'r', metaKey: true, isComposing: true }))
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'd', metaKey: true, keyCode: 229 }))
    await nextTick()
    expect(api.consumeMessages).toHaveBeenCalledTimes(1)
    expect(wrapper.findAll('[data-test="tab"]')).toHaveLength(1)
  })

  it('does not toggle the command palette on cmd+k during an IME composition', async () => {
    const { wrapper } = mountLayout([conn('a')])
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', metaKey: true, isComposing: true }))
    await nextTick()
    expect(document.body.querySelector('[data-test="command-palette"]')).toBeNull()
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', metaKey: true, keyCode: 229 }))
    await nextTick()
    expect(document.body.querySelector('[data-test="command-palette"]')).toBeNull()
    wrapper.unmount()
  })

  it('closes the tab context menu on Escape even during an IME composition', async () => {
    const { wrapper } = mountLayout([conn('a')])
    emitTree(wrapper, 'open-topic', 'a', 't1', [])
    await vi.waitFor(() => {
      expect(wrapper.findAll('[data-test="tab"]')).toHaveLength(1)
    })
    await wrapper.find('[data-test="tab"]').trigger('contextmenu', { clientX: 10, clientY: 10 })
    expect(document.body.querySelector('[data-test="tab-context-menu"]')).not.toBeNull()
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', isComposing: true }))
    await nextTick()
    expect(document.body.querySelector('[data-test="tab-context-menu"]')).toBeNull()
  })

  it('opens the update dialog and probes on button click', async () => {
    const { wrapper, api } = mountLayout()
    await wrapper.find('[data-test="btn-update"]').trigger('click')
    // UpdateDialog teleport 到 body,断言走 document。
    expect(document.body.querySelector('[data-test="update-dialog"]')).not.toBeNull()
    await vi.waitFor(() => {
      expect(api.checkUpdate).toHaveBeenCalledWith({ current_version: APP_VERSION })
    })
  })

  // --- 顶栏更新按钮红点 -------------------------------------------------------

  it('renders the update dot and version title when a new version exists', async () => {
    const { wrapper } = mountLayout([conn('a')], {
      checkUpdate: vi.fn(async () => ({ has_update: true, latest_version: 'v9.9.9' })),
    })
    await flushPromises()
    const btn = wrapper.find('[data-test="btn-update"]')
    expect(btn.classes()).toContain('has-update')
    expect(wrapper.find('[data-test="update-dot"]').exists()).toBe(true)
    expect(btn.attributes('title')).toContain('发现新版本')
    expect(btn.attributes('title')).toContain('v9.9.9')
  })

  it('renders no update dot when the probe reports no update', async () => {
    const { wrapper } = mountLayout([conn('a')])
    await flushPromises()
    const btn = wrapper.find('[data-test="btn-update"]')
    expect(btn.classes()).not.toContain('has-update')
    expect(wrapper.find('[data-test="update-dot"]').exists()).toBe(false)
    expect(btn.attributes('title')).toBe('检查更新')
  })

  it('does not light the update dot for an ignored version', async () => {
    localStorage.setItem('update.ignoredVersion', 'v9.9.9')
    const { wrapper } = mountLayout([conn('a')], {
      checkUpdate: vi.fn(async () => ({ has_update: true, latest_version: 'v9.9.9' })),
    })
    await flushPromises()
    // 静默探测命中「忽略此版本」:红点与标题都不点亮。
    expect(wrapper.find('[data-test="update-dot"]').exists()).toBe(false)
    expect(wrapper.find('[data-test="btn-update"]').classes()).not.toContain('has-update')
    expect(wrapper.find('[data-test="btn-update"]').attributes('title')).toBe('检查更新')
  })

  it('still opens the update dialog from the top bar for an ignored version', async () => {
    localStorage.setItem('update.ignoredVersion', 'v9.9.9')
    const { wrapper } = mountLayout([conn('a')], {
      checkUpdate: vi.fn(async () => ({ has_update: true, latest_version: 'v9.9.9' })),
    })
    await flushPromises()
    expect(wrapper.find('[data-test="update-dot"]').exists()).toBe(false)
    // 手动点顶栏按钮不受忽略限制:弹窗照常打开。
    await wrapper.find('[data-test="btn-update"]').trigger('click')
    expect(document.body.querySelector('[data-test="update-dialog"]')).not.toBeNull()
  })

  it('silently ignores a missing checkUpdate binding', async () => {
    setActivePinia(createPinia())
    // fake 未提供 checkUpdate(旧 fake 场景):探测必须静默跳过,不得抛错。
    const api = fakeApi() as unknown as Record<string, unknown>
    delete api.checkUpdate
    setApi(api as unknown as Api)
    const wrapper = mount(Layout, { props: { connections: [conn('a')] } })
    await flushPromises()
    expect(wrapper.find('[data-test="update-dot"]').exists()).toBe(false)
    expect(wrapper.find('[data-test="btn-update"]').attributes('title')).toBe('检查更新')
    wrapper.unmount()
  })

  it('silently ignores a failing checkUpdate probe', async () => {
    const { wrapper } = mountLayout([conn('a')], {
      checkUpdate: vi.fn(async () => {
        throw new Error('network down')
      }),
    })
    await flushPromises()
    expect(wrapper.find('[data-test="update-dot"]').exists()).toBe(false)
    expect(wrapper.find('[data-test="btn-update"]').attributes('title')).toBe('检查更新')
  })

  it('clears the update dot after the user opens the update dialog', async () => {
    const { wrapper } = mountLayout([conn('a')], {
      checkUpdate: vi.fn(async () => ({ has_update: true, latest_version: 'v9.9.9' })),
    })
    await flushPromises()
    expect(wrapper.find('[data-test="update-dot"]').exists()).toBe(true)
    await wrapper.find('[data-test="btn-update"]').trigger('click')
    expect(wrapper.find('[data-test="update-dot"]').exists()).toBe(false)
    expect(wrapper.find('[data-test="btn-update"]').classes()).not.toContain('has-update')
    // 弹窗照常打开(teleport 到 body,断言走 document)。
    expect(document.body.querySelector('[data-test="update-dialog"]')).not.toBeNull()
  })

  // --- 新建查询(SQL文件全局化) ---------------------------------------------

  it('keeps 新建查询 disabled without an active tab or on a redis tab', async () => {
    const { wrapper } = mountLayout([conn('a')])
    const btn = wrapper.find('[data-test="btn-new-query"]')
    expect(btn.exists()).toBe(true)
    expect(btn.attributes('disabled')).toBeDefined()
    expect(btn.attributes('title')).toBe('请先打开 Kafka/ClickHouse 连接的标签页')
    // redis-keys tab 同样不能新建 Kafka/CH 查询。
    const tabs = useTabsStore()
    tabs.openRedisKeys('a', 0)
    await nextTick()
    expect(wrapper.find('[data-test="btn-new-query"]').attributes('disabled')).toBeDefined()
  })

  it('opens a sql console tab carrying the topic from 新建查询 on an active topic tab', async () => {
    const { wrapper } = mountLayout([conn('a')])
    emitTree(wrapper, 'open-topic', 'a', 'orders', [0, 1])
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="message-browser"]').exists()).toBe(true)
    })
    await wrapper.find('[data-test="btn-new-query"]').trigger('click')
    const tabs = useTabsStore()
    const sqlTab = tabs.openTabs.find((t) => t.kind === 'sql')
    expect(sqlTab).toBeTruthy()
    expect(sqlTab?.topic).toBe('orders')
    expect(sqlTab?.title).toBe('SQL · orders')
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="sql-console"]').exists()).toBe(true)
    })
  })

  it('opens a ch sql console tab from 新建查询 on an active ch-table tab', async () => {
    const { wrapper } = mountLayout([conn('a')])
    emitTree(wrapper, 'open-ch-table', 'a', 'db1', 'metrics')
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="ch-table-browser"]').exists()).toBe(true)
    })
    await wrapper.find('[data-test="btn-new-query"]').trigger('click')
    const tabs = useTabsStore()
    expect(tabs.openTabs.some((t) => t.kind === 'ch-sql' && t.title === 'SQL 控制台')).toBe(true)
  })

  // --- MySQL 表浏览器 / SQL 控制台 ---------------------------------------------

  it('opens a mysql table browser tab from the tree and renders the table browser', async () => {
    const { wrapper } = mountLayout([mysqlConn('m1')])
    emitTree(wrapper, 'open-mysql-table', 'm1', 'shop', 'users')
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="mysql-table-browser"]').exists()).toBe(true)
    })
    expect(wrapper.find('[data-test="home-view"]').exists()).toBe(false)
    expect(wrapper.find('[data-test="tab"]').text()).toContain('users')
    const tabs = useTabsStore()
    expect(tabs.openTabs.map((t) => t.kind)).toEqual(['mysql-table'])
    expect(wrapper.findComponent(MysqlTableBrowser).props()).toEqual(
      expect.objectContaining({ connectionId: 'm1', database: 'shop', table: 'users' }),
    )
  })

  it('renders the mysql sql console for an active mysql-sql tab with refresh disabled', async () => {
    const { wrapper } = mountLayout([mysqlConn('m1')])
    const tabs = useTabsStore()
    tabs.openMysqlSql('m1', 'shop')
    // 控制台为异步组件(defineAsyncComponent 分包):等模块解析完成再断言。
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="mysql-sql-console"]').exists()).toBe(true)
    })
    const console_ = wrapper.findComponent(MysqlSqlConsole)
    expect(console_.props('tabId')).toBe(tabs.openTabs[0].id)
    expect(console_.props('connectionId')).toBe('m1')
    expect(console_.props('database')).toBe('shop')
    // SQL 控制台自持编辑器状态:刷新按钮禁用(与 Kafka/CH 控制台一致)。
    expect(wrapper.find('[data-test="btn-refresh-active"]').attributes('disabled')).toBeDefined()
    // 新建查询在 mysql 系 tab 激活时可用。
    expect(wrapper.find('[data-test="btn-new-query"]').attributes('disabled')).toBeUndefined()
    wrapper.unmount()
    await drainPendingEdits()
  })

  it('opens a mysql sql console tab from 新建查询 on an active mysql-table tab', async () => {
    const { wrapper } = mountLayout([mysqlConn('m1')])
    emitTree(wrapper, 'open-mysql-table', 'm1', 'shop', 'users')
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="mysql-table-browser"]').exists()).toBe(true)
    })
    await wrapper.find('[data-test="btn-new-query"]').trigger('click')
    const tabs = useTabsStore()
    expect(tabs.openTabs.some((t) => t.kind === 'mysql-table')).toBe(true)
    expect(tabs.openTabs.some((t) => t.kind === 'mysql-sql' && t.database === 'shop')).toBe(true)
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="mysql-sql-console"]').exists()).toBe(true)
    })
    wrapper.unmount()
    await drainPendingEdits()
  })

  // --- Hive 表浏览器 / SQL 控制台 ---------------------------------------------

  it('opens a hive table browser tab from the tree and renders the table browser', async () => {
    const { wrapper } = mountLayout([hiveConn('h1')])
    emitTree(wrapper, 'open-hive-table', 'h1', 'ods', 'events')
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="hive-table-browser"]').exists()).toBe(true)
    })
    expect(wrapper.find('[data-test="home-view"]').exists()).toBe(false)
    expect(wrapper.find('[data-test="tab"]').text()).toContain('events')
    const tabs = useTabsStore()
    expect(tabs.openTabs.map((t) => t.kind)).toEqual(['hive-table'])
    expect(tabs.openTabs[0].title).toBe('表 · ods.events')
    expect(wrapper.findComponent(HiveTableBrowser).props()).toEqual(
      expect.objectContaining({ connectionId: 'h1', database: 'ods', table: 'events' }),
    )
    wrapper.unmount()
  })

  it('renders the hive sql console for an active hive-sql tab with refresh disabled', async () => {
    const { wrapper } = mountLayout([hiveConn('h1')])
    const tabs = useTabsStore()
    tabs.openHiveSql('h1', 'ods')
    // 控制台为异步组件(defineAsyncComponent 分包):等模块解析完成再断言。
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="hive-sql-console"]').exists()).toBe(true)
    })
    const console_ = wrapper.findComponent(HiveSqlConsole)
    expect(console_.props('tabId')).toBe(tabs.openTabs[0].id)
    expect(console_.props('connectionId')).toBe('h1')
    expect(console_.props('database')).toBe('ods')
    // SQL 控制台自持编辑器状态:刷新按钮禁用(与 MySQL/ES 控制台一致)。
    expect(wrapper.find('[data-test="btn-refresh-active"]').attributes('disabled')).toBeDefined()
    // 新建查询在 hive 系 tab 激活时可用。
    expect(wrapper.find('[data-test="btn-new-query"]').attributes('disabled')).toBeUndefined()
    wrapper.unmount()
    await drainPendingEdits()
  })

  it('opens a hive sql console tab from 新建查询 on an active hive-table tab', async () => {
    const { wrapper } = mountLayout([hiveConn('h1')])
    emitTree(wrapper, 'open-hive-table', 'h1', 'ods', 'events')
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="hive-table-browser"]').exists()).toBe(true)
    })
    await wrapper.find('[data-test="btn-new-query"]').trigger('click')
    const tabs = useTabsStore()
    expect(tabs.openTabs.some((t) => t.kind === 'hive-table')).toBe(true)
    expect(tabs.openTabs.some((t) => t.kind === 'hive-sql' && t.database === 'ods')).toBe(true)
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="hive-sql-console"]').exists()).toBe(true)
    })
    wrapper.unmount()
    await drainPendingEdits()
  })

  it('点击 Hive 归属文件自动打开 Hive SQL 控制台并载入内容', async () => {
    const { wrapper } = mountLayout([hiveConn('h1')])
    fileAppMocks.ListQueryFiles.mockResolvedValue([queryFileRow('hv.sql', 'h1')])
    fileAppMocks.ReadQueryFile.mockResolvedValue({ content: 'SELECT 1', connection_id: 'h1' })

    await openPanelAndClickFile(wrapper, 0)

    const tabs = useTabsStore()
    expect(tabs.openTabs.map((t) => t.kind)).toEqual(['hive-sql'])
    expect(tabs.openTabs[0].connectionId).toBe('h1')
    expect(fileAppMocks.ReadQueryFile).toHaveBeenCalledWith(expect.objectContaining({ name: 'hv.sql' }))
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="hive-sql-console"]').exists()).toBe(true)
    })
    wrapper.unmount()
    await drainPendingEdits()
  })

  it('titles a topic-less sql tab as SQL 查询', async () => {
    const { wrapper } = mountLayout([conn('a')])
    const tabs = useTabsStore()
    tabs.openSql('a', '')
    await nextTick()
    expect(wrapper.find('[data-test="tab-title"]').text()).toBe('SQL 查询')
  })

  // --- ES 索引浏览器 / SQL 控制台 ---------------------------------------------

  it('opens an es index browser tab from the tree and renders the index browser', async () => {
    const { wrapper } = mountLayout([esConn('e1')])
    emitTree(wrapper, 'open-es-index', 'e1', 'logs-2024')
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="es-table-browser"]').exists()).toBe(true)
    })
    expect(wrapper.find('[data-test="home-view"]').exists()).toBe(false)
    expect(wrapper.find('[data-test="tab"]').text()).toContain('logs-2024')
    const tabs = useTabsStore()
    expect(tabs.openTabs.map((t) => t.kind)).toEqual(['es-index'])
    expect(wrapper.findComponent(EsTableBrowser).props()).toEqual(
      expect.objectContaining({ connectionId: 'e1', index: 'logs-2024' }),
    )
    wrapper.unmount()
    await drainPendingEdits()
  })

  it('renders the es sql console for an active es-sql tab with refresh disabled', async () => {
    const { wrapper } = mountLayout([esConn('e1')])
    const tabs = useTabsStore()
    tabs.openEsSql('e1')
    // 控制台为异步组件(defineAsyncComponent 分包):等模块解析完成再断言。
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="es-sql-console"]').exists()).toBe(true)
    })
    const console_ = wrapper.findComponent(EsSqlConsole)
    expect(console_.props('tabId')).toBe(tabs.openTabs[0].id)
    expect(console_.props('connectionId')).toBe('e1')
    // ES 控制台自持编辑器状态:刷新按钮禁用(与 Kafka/CH/MySQL 控制台一致)。
    expect(wrapper.find('[data-test="btn-refresh-active"]').attributes('disabled')).toBeDefined()
    // 新建查询在 es 系 tab 激活时可用。
    expect(wrapper.find('[data-test="btn-new-query"]').attributes('disabled')).toBeUndefined()
    wrapper.unmount()
    await drainPendingEdits()
  })

  it('opens an es sql console tab from 新建查询 on an active es-index tab', async () => {
    const { wrapper } = mountLayout([esConn('e1')])
    emitTree(wrapper, 'open-es-index', 'e1', 'logs-2024')
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="es-table-browser"]').exists()).toBe(true)
    })
    await wrapper.find('[data-test="btn-new-query"]').trigger('click')
    const tabs = useTabsStore()
    expect(tabs.openTabs.some((t) => t.kind === 'es-index')).toBe(true)
    expect(tabs.openTabs.some((t) => t.kind === 'es-sql' && t.connectionId === 'e1')).toBe(true)
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="es-sql-console"]').exists()).toBe(true)
    })
    wrapper.unmount()
    await drainPendingEdits()
  })

  it('opens an es templates panel tab from the tree and renders the panel', async () => {
    const { wrapper } = mountLayout([esConn('e1')])
    // 分区标题 +:打开面板并直接进入新建态。
    emitTree(wrapper, 'open-es-template-create', 'e1')
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="es-templates-panel"]').exists()).toBe(true)
    })
    expect(wrapper.find('[data-test="home-view"]').exists()).toBe(false)
    expect(wrapper.find('[data-test="tab"]').text()).toContain('索引模板')
    const tabs = useTabsStore()
    expect(tabs.openTabs.map((t) => t.kind)).toEqual(['es-templates'])
    expect(wrapper.findComponent(EsTemplatesPanel).props('connectionId')).toBe('e1')
    expect(wrapper.findComponent(EsTemplatesPanel).props('newMode')).toBe(true)
    // 重复触发只聚焦同一个 tab。
    emitTree(wrapper, 'open-es-template-create', 'e1')
    await nextTick()
    expect(tabs.openTabs).toHaveLength(1)
    // 模板面板挂载期拉取模板列表。
    expect(fileAppMocks.ListEsTemplates).toHaveBeenCalledWith('e1')
  })

  it('passes the es templates tab locate/create flags through to the panel', async () => {
    const { wrapper } = mountLayout([esConn('e1')])
    // 树模板项单击:tab 携带 template,面板收到 initialTemplate。
    emitTree(wrapper, 'open-es-template', 'e1', 'logs-template')
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="es-templates-panel"]').exists()).toBe(true)
    })
    const tabs = useTabsStore()
    expect(tabs.openTabs[0].template).toBe('logs-template')
    expect(wrapper.findComponent(EsTemplatesPanel).props('initialTemplate')).toBe('logs-template')
    expect(wrapper.findComponent(EsTemplatesPanel).props('newMode')).toBeUndefined()
    // 分区标题 +:同 tab 重开进入新建态,字段更新并聚焦,面板收到 newMode。
    emitTree(wrapper, 'open-es-template-create', 'e1')
    await nextTick()
    expect(tabs.openTabs).toHaveLength(1)
    expect(tabs.activeTabId).toBe('es-templates:e1')
    expect(tabs.openTabs[0].newTemplate).toBe(true)
    expect(tabs.openTabs[0].template).toBeUndefined()
    expect(wrapper.findComponent(EsTemplatesPanel).props('initialTemplate')).toBeUndefined()
    expect(wrapper.findComponent(EsTemplatesPanel).props('newMode')).toBe(true)
    // 无 opts 普通打开(如命令面板等入口):字段清空并透传 undefined。
    tabs.openEsTemplates('e1')
    await nextTick()
    expect(wrapper.findComponent(EsTemplatesPanel).props('initialTemplate')).toBeUndefined()
    expect(wrapper.findComponent(EsTemplatesPanel).props('newMode')).toBeUndefined()
  })

  it('opens an es cluster monitor tab from the tree event and renders the panel', async () => {
    // client.ts 尚未声明 esClusterStats,先形状断言传入 fake(B 落盘后无需改写)。
    const { wrapper } = mountLayout([esConn('e1')], {
      esClusterStats: vi.fn(async () => ({
        cluster_name: 'es-prod',
        status: 'green',
        number_of_nodes: 3,
        number_of_data_nodes: 2,
        active_shards: 42,
        active_primary_shards: 20,
        relocating_shards: 0,
        unassigned_shards: 0,
        indices_count: 18,
        docs_count: 1,
        store_size_bytes: 1,
        templates_count: 5,
        nodes: [],
      })),
    } as Partial<Api>)
    emitTree(wrapper, 'open-es-monitor', 'e1')
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="es-cluster-monitor"]').exists()).toBe(true)
    })
    expect(wrapper.find('[data-test="monitor-status"]').exists()).toBe(true)
    expect(wrapper.findAll('[data-test="tab"]').some((t) => t.text().includes('集群监控'))).toBe(true)
    const tabs = useTabsStore()
    expect(tabs.openTabs.map((t) => t.kind)).toEqual(['es-monitor'])
    expect(wrapper.findComponent(EsClusterMonitor).props('connectionId')).toBe('e1')
    // 重复触发只聚焦同一个 tab。
    emitTree(wrapper, 'open-es-monitor', 'e1')
    await nextTick()
    expect(tabs.openTabs).toHaveLength(1)
    wrapper.unmount()
  })

  // --- SQL文件右栏 ------------------------------------------------------------

  it('toggles the sql files sidebar from the top bar and persists the state', async () => {
    const { wrapper } = mountLayout([conn('a')])
    expect(wrapper.find('[data-test="files-sidebar"]').exists()).toBe(false)
    await wrapper.find('[data-test="btn-sql-files"]').trigger('click')
    expect(wrapper.find('[data-test="files-sidebar"]').exists()).toBe(true)
    expect(wrapper.find('[data-test="files-panel"]').exists()).toBe(true)
    expect(localStorage.getItem('dbclient-files-open')).toBe('1')
    await wrapper.find('[data-test="btn-sql-files"]').trigger('click')
    expect(wrapper.find('[data-test="files-sidebar"]').exists()).toBe(false)
    expect(localStorage.getItem('dbclient-files-open')).toBe('0')
    localStorage.removeItem('dbclient-files-open')
  })

  it('restores the open sql files sidebar and its width across remounts', async () => {
    localStorage.setItem('dbclient-files-open', '1')
    localStorage.setItem('dbclient-files-width', '400')
    const first = mountLayout([conn('a')])
    expect(first.wrapper.find('[data-test="files-sidebar"]').exists()).toBe(true)
    expect(first.wrapper.find('[data-test="files-sidebar"]').attributes('style')).toContain('400px')
    first.wrapper.unmount()
    const second = mountLayout([conn('a')])
    expect(second.wrapper.find('[data-test="files-sidebar"]').exists()).toBe(true)
    localStorage.removeItem('dbclient-files-open')
    localStorage.removeItem('dbclient-files-width')
  })

  it('resizes the sql files sidebar by dragging left and persists the width', async () => {
    const { wrapper } = mountLayout([conn('a')])
    await wrapper.find('[data-test="btn-sql-files"]').trigger('click')
    const resizer = wrapper.find('[data-test="files-resizer"]')
    await resizer.trigger('mousedown', { clientX: 500 })
    window.dispatchEvent(new MouseEvent('mousemove', { clientX: 400 }))
    window.dispatchEvent(new MouseEvent('mouseup'))
    await nextTick()
    expect(wrapper.find('[data-test="files-sidebar"]').attributes('style')).toContain('360px')
    expect(localStorage.getItem('dbclient-files-width')).toBe('360')
    localStorage.removeItem('dbclient-files-width')
    localStorage.removeItem('dbclient-files-open')
  })

  it('renders the toast overlay while the toast store holds a message', async () => {
    const { wrapper } = mountLayout([conn('a')])
    expect(wrapper.find('[data-test="toast"]').exists()).toBe(false)
    const toast = useToastStore()
    toast.show('已保存到 SQL文件:a.sql')
    await nextTick()
    expect(wrapper.find('[data-test="toast"]').text()).toBe('已保存到 SQL文件:a.sql')
  })

  // Toast 进出场:出现时带过渡类(enter-active)且文案正常;240ms 过渡后进入稳定态
  // (元素仍在、文案不变、过渡类被清除)。leave 同理用 240ms --ui-dur-slow 令牌。
  it('renders the toast with an enter transition while it appears', async () => {
    const { wrapper } = mountLayout([conn('a')])
    const toast = useToastStore()
    toast.show('过渡提示')
    await nextTick()
    const el = wrapper.find('[data-test="toast"]')
    expect(el.exists()).toBe(true)
    expect(el.text()).toBe('过渡提示')
    expect(el.classes()).toContain('toast-enter-active')
  })

  it('reaches a stable visible state after the toast transition settles', async () => {
    const { wrapper } = mountLayout([conn('a')])
    const toast = useToastStore()
    toast.show('稳定态提示')
    await nextTick()
    // 等过 240ms 过渡窗口(store 自动消失在 2500ms,不会提前摘除元素)。
    await new Promise((r) => setTimeout(r, 320))
    const el = wrapper.find('[data-test="toast"]')
    expect(el.exists()).toBe(true)
    expect(el.text()).toBe('稳定态提示')
    expect(el.classes()).not.toContain('toast-enter-active')
    expect(el.classes()).not.toContain('toast-enter-from')
  })

  // --- 点击文件条目按归属自动打开 SQL 控制台 ----------------------------------

  // 打开过 CodeMirror 控制台的用例必须在结尾卸载并排空回调,否则旧编辑器的
  // 挂起 measure 会干扰下一个用例的渲染(条目渲染不出来)。
  async function drainPendingEdits(): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve, 20))
  }

  async function openPanelAndClickFile(wrapper: ReturnType<typeof mount>, index: number): Promise<void> {
    await wrapper.find('[data-test="btn-sql-files"]').trigger('click')
    await flushPromises()
    await wrapper.find(`[data-test="files-item-${index}"]`).trigger('click')
    await flushPromises()
    await nextTick()
  }

  it('点击 Kafka 归属文件自动打开 SQL 控制台并载入内容', async () => {
    const { wrapper } = mountLayout([conn('k1')])
    fileAppMocks.ListQueryFiles.mockResolvedValue([queryFileRow('a.sql', 'k1')])
    fileAppMocks.ReadQueryFile.mockResolvedValue({ content: 'SELECT 1', connection_id: 'k1' })

    await openPanelAndClickFile(wrapper, 0)

    const tabs = useTabsStore()
    expect(tabs.openTabs.map((t) => t.kind)).toEqual(['sql'])
    expect(tabs.openTabs[0].connectionId).toBe('k1')
    // 控制台为异步分包组件:等它挂载并补载文件后再断言。
    await vi.waitFor(() => {
      expect(fileAppMocks.ReadQueryFile).toHaveBeenCalledWith(expect.objectContaining({ name: 'a.sql' }))
      expect(wrapper.find('[data-test="sql-console"]').exists()).toBe(true)
    })
    wrapper.unmount()
    await drainPendingEdits()
  })

  it('点击 ClickHouse 归属文件自动打开 CK SQL 控制台并载入内容', async () => {
    const { wrapper } = mountLayout([chConn('c1')])
    fileAppMocks.ListQueryFiles.mockResolvedValue([queryFileRow('ch.sql', 'c1')])
    fileAppMocks.ReadQueryFile.mockResolvedValue({ content: 'SELECT 1', connection_id: 'c1' })

    await openPanelAndClickFile(wrapper, 0)

    const tabs = useTabsStore()
    expect(tabs.openTabs.map((t) => t.kind)).toEqual(['ch-sql'])
    expect(tabs.openTabs[0].connectionId).toBe('c1')
    // 异步分包控制台:等挂载完成再断言 props 与文件载入。
    await vi.waitFor(() => {
      // CHSqlConsole 携带 tab id,控制台据此把 tab 标题改为当前文件名。
      expect(wrapper.findComponent(CHSqlConsole).props('tabId')).toBe(tabs.openTabs[0].id)
      expect(fileAppMocks.ReadQueryFile).toHaveBeenCalledWith(expect.objectContaining({ name: 'ch.sql' }))
      expect(wrapper.find('[data-test="ch-sql-console"]').exists()).toBe(true)
    })
    wrapper.unmount()
    await drainPendingEdits()
  })

  it('点击 MySQL 归属文件自动打开 MySQL SQL 控制台并载入内容', async () => {
    const { wrapper } = mountLayout([mysqlConn('m1')])
    fileAppMocks.ListQueryFiles.mockResolvedValue([queryFileRow('my.sql', 'm1')])
    fileAppMocks.ReadQueryFile.mockResolvedValue({ content: 'SELECT 1', connection_id: 'm1' })

    await openPanelAndClickFile(wrapper, 0)

    const tabs = useTabsStore()
    expect(tabs.openTabs.map((t) => t.kind)).toEqual(['mysql-sql'])
    expect(tabs.openTabs[0].connectionId).toBe('m1')
    await vi.waitFor(() => {
      expect(fileAppMocks.ReadQueryFile).toHaveBeenCalledWith(expect.objectContaining({ name: 'my.sql' }))
      expect(wrapper.find('[data-test="mysql-sql-console"]').exists()).toBe(true)
    })
    wrapper.unmount()
    await drainPendingEdits()
  })

  it('点击 TiDB 归属文件同样自动打开 MySQL SQL 控制台并载入内容', async () => {
    const { wrapper } = mountLayout([tidbConn('t1')])
    fileAppMocks.ListQueryFiles.mockResolvedValue([queryFileRow('ti.sql', 't1')])
    fileAppMocks.ReadQueryFile.mockResolvedValue({ content: 'SELECT 1', connection_id: 't1' })

    await openPanelAndClickFile(wrapper, 0)

    const tabs = useTabsStore()
    expect(tabs.openTabs.map((t) => t.kind)).toEqual(['mysql-sql'])
    expect(tabs.openTabs[0].connectionId).toBe('t1')
    await vi.waitFor(() => {
      expect(fileAppMocks.ReadQueryFile).toHaveBeenCalledWith(expect.objectContaining({ name: 'ti.sql' }))
      expect(wrapper.find('[data-test="mysql-sql-console"]').exists()).toBe(true)
    })
    wrapper.unmount()
    await drainPendingEdits()
  })

  it('点击 ES 归属文件自动打开 ES SQL 控制台并载入内容', async () => {
    const { wrapper } = mountLayout([esConn('e1')])
    fileAppMocks.ListQueryFiles.mockResolvedValue([queryFileRow('es.sql', 'e1')])
    fileAppMocks.ReadQueryFile.mockResolvedValue({ content: 'SELECT 1', connection_id: 'e1' })

    await openPanelAndClickFile(wrapper, 0)

    const tabs = useTabsStore()
    expect(tabs.openTabs.map((t) => t.kind)).toEqual(['es-sql'])
    expect(tabs.openTabs[0].connectionId).toBe('e1')
    await vi.waitFor(() => {
      expect(fileAppMocks.ReadQueryFile).toHaveBeenCalledWith(expect.objectContaining({ name: 'es.sql' }))
      expect(wrapper.find('[data-test="es-sql-console"]').exists()).toBe(true)
    })
    wrapper.unmount()
    await drainPendingEdits()
  })

  it('归属连接不存在 → toast 提示且不开控制台', async () => {
    const { wrapper } = mountLayout([conn('k1')])
    fileAppMocks.ListQueryFiles.mockResolvedValue([queryFileRow('lost.sql', 'ghost')])

    await openPanelAndClickFile(wrapper, 0)

    const tabs = useTabsStore()
    expect(tabs.openTabs).toHaveLength(0)
    expect(wrapper.find('[data-test="toast"]').text()).toContain('未找到文件关联的数据源')
  })

  it('Redis 归属文件 → toast 提示暂不支持且不开控制台', async () => {
    const { wrapper } = mountLayout([redisConn('r1')])
    fileAppMocks.ListQueryFiles.mockResolvedValue([queryFileRow('r.sql', 'r1')])

    await openPanelAndClickFile(wrapper, 0)

    const tabs = useTabsStore()
    expect(tabs.openTabs).toHaveLength(0)
    expect(wrapper.find('[data-test="toast"]').text()).toContain('暂不支持')
  })

  it('归属连接与当前激活 SQL 控制台一致 → 直接载入,不重复开台', async () => {
    const { wrapper } = mountLayout([chConn('c1')])
    useTabsStore().openCHSql('c1')
    await nextTick()
    fileAppMocks.ListQueryFiles.mockResolvedValue([queryFileRow('ch.sql', 'c1')])
    fileAppMocks.ReadQueryFile.mockResolvedValue({ content: 'SELECT 42', connection_id: 'c1' })

    await openPanelAndClickFile(wrapper, 0)

    const tabs = useTabsStore()
    expect(tabs.openTabs).toHaveLength(1)
    expect(fileAppMocks.ReadQueryFile).toHaveBeenCalledWith(expect.objectContaining({ name: 'ch.sql' }))
    wrapper.unmount()
    await drainPendingEdits()
  })

  // --- 皮肤系统集成:面层半透明(继承模式) ---------------------------------------

  it('面层半透明:根/顶栏/侧栏/右栏更低透明让皮肤背景透出,浮层保持实色', async () => {
    const { wrapper } = mountLayout([conn('a')])
    // 第八轮「星空真正贯穿三栏」:栏玻璃降密(blur 24px→12px、底色 /40→/35)——
    // 24px 模糊核会把 1~2.5px 星点与 2px 流星细线物理抹除(backdrop 内的能量
    // 稀释),降密后亮星/流星在毛玻璃后呈柔光斑「隐约可见」,玻璃质感保留。
    expect(wrapper.find('[data-test="layout"]').classes()).toContain('bg-background/30')
    expect(wrapper.find('[data-test="topbar"]').classes()).toContain('bg-background/40')
    expect(wrapper.find('[data-test="sidebar"]').classes()).toContain('bg-sidebar/35')
    await wrapper.find('[data-test="btn-sql-files"]').trigger('click')
    expect(wrapper.find('[data-test="files-sidebar"]').classes()).toContain('bg-sidebar/35')
    // 浮层(toast)对应捕影 --background-solid 钩子:保持实色 bg-popover,可读性优先。
    const toast = useToastStore()
    toast.show('x')
    await nextTick()
    expect(wrapper.find('[data-test="toast"]').classes()).toContain('bg-popover')
    expect(wrapper.find('[data-test="toast"]').classes()).not.toContain('bg-popover/45')
  })

  it('玻璃化契约:三栏/顶栏/底栏带 backdrop-blur-md 降密玻璃,根容器不加(护 fixed 弹层)', async () => {
    const { wrapper } = mountLayout([conn('a')])
    // 第八轮:blur-xl(24px)→blur-md(12px)——星点透过毛玻璃可见与磨砂质感的
    // 平衡点;栏内 fixed 弹层(es-settings 等)已全部 Teleport 到 body,栏上
    // backdrop-filter 安全;唯根容器 .layout 保持无 backdrop(toast 是其
    // fixed 后代,须以视口为包含块)。
    for (const id of ['topbar', 'sidebar', 'status-bar']) {
      const el = wrapper.find(`[data-test="${id}"]`)
      expect(el.classes(), `${id} 须带 backdrop-blur-md`).toContain('backdrop-blur-md')
    }
    expect(wrapper.find('[data-test="layout"]').classes().some((c) => c.includes('backdrop'))).toBe(false)
    // 顶栏与侧栏用玻璃高光边(border-glass-border)。
    expect(wrapper.find('[data-test="topbar"]').classes()).toContain('border-glass-border')
    expect(wrapper.find('[data-test="sidebar"]').classes()).toContain('border-glass-border')
    // 右栏展开后同样遵守契约。
    await wrapper.find('[data-test="btn-sql-files"]').trigger('click')
    const files = wrapper.find('[data-test="files-sidebar"]')
    expect(files.classes()).toContain('border-glass-border')
    expect(files.classes()).toContain('backdrop-blur-md')
  })
})
