import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import HomeView from './HomeView.vue'

describe('HomeView', () => {
  it('renders a welcome message', () => {
    const wrapper = mount(HomeView)
    expect(wrapper.find('[data-test="home-view"]').exists()).toBe(true)
    expect(wrapper.find('[data-test="home-title"]').text()).toContain('多数据源')
  })

  it('不再渲染「新建连接」按钮(与左上角连接树入口重复)', () => {
    const wrapper = mount(HomeView)
    expect(wrapper.find('[data-test="home-new"]').exists()).toBe(false)
    expect(wrapper.emitted('new')).toBeFalsy()
  })

  it('以功能卡片展示已有能力', () => {
    const wrapper = mount(HomeView)
    const cards = wrapper.findAll('[data-test="feature-card"]')
    expect(cards.length).toBeGreaterThanOrEqual(6)
    const text = wrapper.text()
    // 覆盖当前已上线的核心能力,文案不得落后于实现。
    for (const keyword of ['Kafka', 'ClickHouse', 'Redis', 'SQL', '消费组', '单元格']) {
      expect(text).toContain(keyword)
    }
    // 每张卡片都有标题与描述。
    for (const card of cards) {
      expect(card.find('[data-test="feature-title"]').text()).not.toBe('')
      expect(card.find('[data-test="feature-desc"]').text()).not.toBe('')
    }
  })

  it('副标题说明八类数据源,徽标条与亮点卡片齐备', () => {
    const wrapper = mount(HomeView)
    expect(wrapper.text()).toContain('八类数据源')
    // 数据源徽标条:8 个,含 Hive。
    const badges = wrapper.findAll('[data-test="home-source-badge"]')
    expect(badges).toHaveLength(8)
    expect(badges.map((b) => b.text()).join(',')).toContain('Hive')
    // 不再有「后续将扩展」一类未完成承诺。
    expect(wrapper.text()).not.toContain('后续将扩展')
  })

  it('starry-flow 主题:功能卡片为玻璃卡、标题为渐变文字、数据源为玻璃胶囊', () => {
    const wrapper = mount(HomeView)
    // 功能卡片:挂玻璃卡类(背景/边框/backdrop-filter 与 hover 上浮均由该类承载)。
    const cards = wrapper.findAll('[data-test="feature-card"]')
    expect(cards.length).toBeGreaterThan(0)
    for (const card of cards) {
      expect(card.classes()).toContain('glass-card')
    }
    // 标题:渐变文字类。
    expect(wrapper.find('[data-test="home-title"]').classes()).toContain('title-gradient')
    // 数据源胶囊:玻璃胶囊类。
    const badges = wrapper.findAll('[data-test="home-source-badge"]')
    expect(badges.length).toBeGreaterThan(0)
    for (const badge of badges) {
      expect(badge.classes()).toContain('glass-badge')
    }
  })
})
