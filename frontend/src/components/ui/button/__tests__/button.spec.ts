import { describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { Button } from '../index'

describe('Button 四级 variant', () => {
  it('primary 使用主色渐变 + hover 阴影 + 白字', () => {
    const cls = mount(Button, { props: { variant: 'primary' } }).attributes('class') ?? ''
    expect(cls).toContain('bg-linear-to-br')
    expect(cls).toContain('--ui-primary-hover')
    expect(cls).toContain('text-white')
    expect(cls).toContain('--ui-shadow-hover')
  })

  it('default 与 outline 为白底描边、hover 边框变主色', () => {
    for (const variant of ['default', 'outline'] as const) {
      const cls = mount(Button, { props: { variant } }).attributes('class') ?? ''
      expect(cls).toContain('--ui-control-bg')
      expect(cls).toContain('--ui-control-border')
      expect(cls).toContain('hover:border-(--ui-control-border-hover)')
    }
  })

  it('text 为透明背景 + hover 浅底；danger 为浅红底红字', () => {
    const text = mount(Button, { props: { variant: 'text' } }).attributes('class') ?? ''
    expect(text).toContain('bg-transparent')
    expect(text).toContain('hover:bg-accent')

    const danger = mount(Button, { props: { variant: 'danger' } }).attributes('class') ?? ''
    expect(danger).toContain('rgb(239_68_68_/_0.10)')
    expect(danger).toContain('text-destructive')
  })

  it('旧名 ghost/destructive 映射到 text/danger（存量用法兼容）', () => {
    const ghost = mount(Button, { props: { variant: 'ghost' } }).attributes('class') ?? ''
    expect(ghost).toContain('bg-transparent')
    const destructive = mount(Button, { props: { variant: 'destructive' } }).attributes('class') ?? ''
    expect(destructive).toContain('rgb(239_68_68_/_0.10)')
  })
})

describe('Button 微动效与尺寸', () => {
  it('base 具备 hover 上浮 / active 按压 / 统一缓动', () => {
    const cls = mount(Button).attributes('class') ?? ''
    expect(cls).toContain('hover:-translate-y-[1px]')
    expect(cls).toContain('active:translate-y-0')
    expect(cls).toContain('active:scale-[0.98]')
    expect(cls).toContain('ease-(--ui-ease)')
    expect(cls).toContain('duration-(--ui-dur-micro)')
  })

  it('三种尺寸分别消费高度令牌', () => {
    expect(mount(Button, { props: { size: 'sm' } }).attributes('class')).toContain('h-(--ui-h-sm)')
    expect(mount(Button).attributes('class')).toContain('h-(--ui-h)')
    expect(mount(Button, { props: { size: 'lg' } }).attributes('class')).toContain('h-(--ui-h-lg)')
  })

  it('圆角消费控件圆角令牌', () => {
    expect(mount(Button).attributes('class')).toContain('rounded-(--ui-radius-control)')
  })
})

describe('Button loading', () => {
  it('loading 时渲染旋转图标并禁用按钮', () => {
    const wrapper = mount(Button, { props: { loading: true }, slots: { default: '保存' } })
    const btn = wrapper.find('button')
    expect(btn.attributes('disabled')).toBeDefined()
    expect(btn.attributes('aria-busy')).toBe('true')
    expect(wrapper.find('svg.animate-spin').exists()).toBe(true)
    expect(wrapper.text()).toContain('保存')
  })

  it('loading 优先于 click：点击不触发监听', async () => {
    const onClick = vi.fn()
    const wrapper = mount(Button, { props: { loading: true }, attrs: { onClick } })
    await wrapper.find('button').trigger('click')
    expect(onClick).not.toHaveBeenCalled()
  })

  it('非 loading 时可正常点击', async () => {
    const onClick = vi.fn()
    const wrapper = mount(Button, { attrs: { onClick } })
    await wrapper.find('button').trigger('click')
    expect(onClick).toHaveBeenCalledTimes(1)
  })
})
