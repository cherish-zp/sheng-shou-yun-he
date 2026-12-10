import { beforeEach, describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import type { Connection } from '@/api/types'
import { useConnectionsStore } from '@/store/connections'
import { APP_VERSION } from '@/version'
import StatusBar from './StatusBar.vue'

const conn = (id: string): Connection => ({
  id, name: `conn-${id}`, type: 'kafka',
  config: { bootstrap_servers: ['h:1'] }, sort_order: 0, created_at: 1, updated_at: 1,
})

describe('StatusBar', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  it('shows the app version so users can verify which build is running', () => {
    const wrapper = mount(StatusBar)
    const version = wrapper.find('[data-test="status-version"]').text()
    expect(version).toMatch(/^v\d+\.\d+\.\d+/)
    expect(version).toBe(`v${APP_VERSION}`)
  })

  it('shows the author signature right after the version', () => {
    const wrapper = mount(StatusBar)
    const author = wrapper.find('[data-test="status-author"]')
    expect(author.exists()).toBe(true)
    expect(author.text()).toBe('By Mr Zp')
    const version = wrapper.find('[data-test="status-version"]')
    // 作者署名必须排在版本号之后（DOM 顺序）
    expect(
      version.element.compareDocumentPosition(author.element) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
  })

  it('renders zero counts and no error segment for an empty store', () => {
    const wrapper = mount(StatusBar)
    expect(wrapper.find('[data-test="status-bar"]').exists()).toBe(true)
    expect(wrapper.find('[data-test="status-count"]').text()).toBe('连接 0 · 在线 0')
    expect(wrapper.find('[data-test="status-error"]').exists()).toBe(false)
  })

  it('counts every connection but only connected ones as online', () => {
    const store = useConnectionsStore()
    store.connections.push(conn('a'), conn('b'), conn('c'), conn('d'))
    store.setStatus('a', 'connected')
    store.setStatus('b', 'error')
    store.setStatus('c', 'unknown')
    store.setStatus('d', 'disconnected')
    const wrapper = mount(StatusBar)
    expect(wrapper.find('[data-test="status-count"]').text()).toBe('连接 4 · 在线 1')
    expect(wrapper.find('[data-test="status-error"]').exists()).toBe(false)
  })

  it('shows the latest error only while the store error is set', async () => {
    const store = useConnectionsStore()
    const wrapper = mount(StatusBar)
    store.error = 'boom'
    await nextTick()
    expect(wrapper.find('[data-test="status-error"]').text()).toBe('最近错误：boom')
    store.error = null
    await nextTick()
    expect(wrapper.find('[data-test="status-error"]').exists()).toBe(false)
  })

  it('live-updates counts and online when the store changes after mount', async () => {
    const store = useConnectionsStore()
    store.connections.push(conn('a'))
    const wrapper = mount(StatusBar)
    expect(wrapper.find('[data-test="status-count"]').text()).toBe('连接 1 · 在线 0')
    store.setStatus('a', 'connected')
    store.connections.push(conn('b'))
    store.setStatus('b', 'connecting')
    await nextTick()
    expect(wrapper.find('[data-test="status-count"]').text()).toBe('连接 2 · 在线 1')
    expect(wrapper.find('[data-test="status-error"]').exists()).toBe(false)
  })

  // --- 生产安全模式(只读)标识 ---------------------------------------------------

  it('hides the readonly badge by default and shows it only when readonly is passed', async () => {
    const wrapper = mount(StatusBar)
    expect(wrapper.find('[data-test="status-readonly"]').exists()).toBe(false)
    const readonlyWrapper = mount(StatusBar, { props: { readonly: true } })
    const badge = readonlyWrapper.find('[data-test="status-readonly"]')
    expect(badge.exists()).toBe(true)
    expect(badge.text()).toBe('只读')
  })

  // --- 「星夜流心」暗色主题适配 -------------------------------------------------
  // jsdom 不套用外部样式表,主题令牌的实际取值无法在测试中求值;这里断言主题作用域
  // 所依赖的稳定 class 钩子与指示点元素。真正的取色(--bg-surface/--accent-gold)、
  // pulse 动画与缓动时长都写在组件 scoped 样式的 [data-theme="starry-flow"] 块内,
  // 不影响其余主题。

  it('exposes the status-bar hook class the starry-flow theme scopes its surface/border/text tokens to', () => {
    const wrapper = mount(StatusBar)
    expect(wrapper.find('[data-test="status-bar"]').classes()).toContain('status-bar')
  })

  it('renders an online indicator dot carrying the gold pulse animation class', () => {
    const store = useConnectionsStore()
    store.connections.push(conn('a'))
    store.setStatus('a', 'connected')
    const wrapper = mount(StatusBar)
    const dot = wrapper.find('[data-test="status-online-dot"]')
    expect(dot.exists()).toBe(true)
    // online-dot 类在星夜流心主题下承担「金色圆点 + 2s pulse(opacity 0.4→1)」。
    expect(dot.classes()).toContain('online-dot')
    // 指示点位于「在线 N」计数之前,同处计数 span 内(DOM 包含关系)。
    expect(wrapper.find('[data-test="status-count"]').element.contains(dot.element)).toBe(true)
  })
})
