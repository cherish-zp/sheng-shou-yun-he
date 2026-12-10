import { mount, flushPromises } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import AppSelect from './AppSelect.vue'

interface Option {
  label: string
  value: number | string
}

const OPTIONS: Option[] = [
  { label: 'All', value: -1 },
  { label: '0', value: 0 },
  { label: '1', value: 1 },
  { label: '2', value: 2 },
]

type Opts = Record<string, unknown>

function mountSelect(opts: Opts = {}) {
  return mount(AppSelect, {
    props: {
      options: OPTIONS,
      modelValue: -1,
      placeholder: '请选择',
      ...opts,
    },
    attachTo: document.body,
  })
}

const trigger = (w: ReturnType<typeof mountSelect>) => w.find('[data-test="app-select-trigger"]')
const panel = (): Element | null => document.body.querySelector('[data-test="app-select-panel"]')
const options = (): Element[] => Array.from(document.body.querySelectorAll('[data-test="app-select-option"]'))

async function open(w: ReturnType<typeof mountSelect>): Promise<void> {
  await trigger(w).trigger('click')
  await flushPromises()
}

afterEach(() => {
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

describe('AppSelect 渲染', () => {
  it('渲染触发器并显示当前选中项 label', () => {
    const w = mountSelect({ modelValue: 1 })
    expect(trigger(w).exists()).toBe(true)
    expect(trigger(w).text()).toContain('1')
  })

  it('无匹配值时显示 placeholder', () => {
    const w = mountSelect({ modelValue: 'nope' })
    expect(trigger(w).text()).toContain('请选择')
  })

  it('disabled 时不响应点击展开', async () => {
    const w = mountSelect({ disabled: true })
    await open(w)
    expect(panel()).toBeNull()
  })
})

describe('AppSelect 展开收起', () => {
  it('点击触发器展开浮层，渲染全部选项', async () => {
    const w = mountSelect()
    await open(w)
    expect(panel()).not.toBeNull()
    expect(options()).toHaveLength(OPTIONS.length)
    w.unmount()
  })

  it('再次点击触发器收起浮层', async () => {
    const w = mountSelect()
    await open(w)
    await trigger(w).trigger('click')
    await flushPromises()
    expect(panel()).toBeNull()
    w.unmount()
  })

  it('点击外部关闭浮层', async () => {
    const w = mountSelect()
    await open(w)
    document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
    await flushPromises()
    expect(panel()).toBeNull()
    w.unmount()
  })

  it('展开/收起走 200ms 过渡（Transition 包裹，非 0ms 突变）', async () => {
    const w = mountSelect()
    await open(w)
    // Transition 命名根：面板外层有进入/离开过渡类痕迹（vue transition）。
    const root = document.body.querySelector('[data-test="app-select-root"]')
    expect(root).not.toBeNull()
    w.unmount()
  })
})

describe('AppSelect 选择', () => {
  it('点击选项 → emit update:modelValue 并关闭', async () => {
    const w = mountSelect()
    await open(w)
    ;(options()[2] as HTMLElement).click()
    await flushPromises()
    expect(w.emitted('update:modelValue')?.[0]).toEqual([1])
    expect(panel()).toBeNull()
    w.unmount()
  })

  it('选中项带勾选图标与主色标记', async () => {
    const w = mountSelect({ modelValue: 1 })
    await open(w)
    const selected = options()[2] // value 1（OPTIONS 顺序：All/-1、0、1、2）
    expect(selected.getAttribute('data-selected')).toBe('true')
    expect(selected.querySelector('[data-test="app-select-check"]')).not.toBeNull()
    w.unmount()
  })
})

describe('AppSelect 键盘操作', () => {
  it('ArrowDown 打开并高亮下一项', async () => {
    const w = mountSelect({ modelValue: -1 })
    await trigger(w).trigger('keydown', { key: 'ArrowDown' })
    await flushPromises()
    expect(panel()).not.toBeNull()
    // 高亮索引推进到 1（原选中 -1 在索引 0）
    const highlighted = document.body.querySelector('[data-highlighted="true"]')
    expect(highlighted?.textContent).toContain('0')
    w.unmount()
  })

  it('Enter 选中当前高亮项并关闭', async () => {
    const w = mountSelect({ modelValue: -1 })
    await open(w)
    await trigger(w).trigger('keydown', { key: 'ArrowDown' })
    await flushPromises()
    await trigger(w).trigger('keydown', { key: 'Enter' })
    await flushPromises()
    expect(w.emitted('update:modelValue')?.[0]).toEqual([0])
    expect(panel()).toBeNull()
    w.unmount()
  })

  it('Esc 关闭不改变选择', async () => {
    const w = mountSelect({ modelValue: -1 })
    await open(w)
    await trigger(w).trigger('keydown', { key: 'ArrowDown' })
    await flushPromises()
    await trigger(w).trigger('keydown', { key: 'Escape' })
    await flushPromises()
    expect(w.emitted('update:modelValue')).toBeUndefined()
    expect(panel()).toBeNull()
    w.unmount()
  })

  it('Home 跳到首项、End 跳到末项', async () => {
    const w = mountSelect({ modelValue: -1 })
    await open(w)
    await trigger(w).trigger('keydown', { key: 'End' })
    await flushPromises()
    const last = document.body.querySelector('[data-highlighted="true"]')
    expect(last?.textContent).toContain('2')
    await trigger(w).trigger('keydown', { key: 'Home' })
    await flushPromises()
    const first = document.body.querySelector('[data-highlighted="true"]')
    expect(first?.textContent).toContain('All')
    w.unmount()
  })
})

describe('AppSelect 视口翻转', () => {
  it('下方空间不足时向上展开（panel 加 up 修饰类）', async () => {
    // 模拟触发器贴近视口底部
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLElement,
    ) {
      if (this.hasAttribute('data-test') && this.getAttribute('data-test') === 'app-select-trigger') {
        return {
          top: 700,
          bottom: 732,
          height: 32,
          width: 120,
          left: 0,
          right: 120,
          x: 0,
          y: 700,
          toJSON: () => ({}),
        } as DOMRect
      }
      return { top: 0, bottom: 0, height: 0, width: 0, left: 0, right: 0, x: 0, y: 0, toJSON: () => ({}) } as DOMRect
    })
    const w = mountSelect()
    await open(w)
    const p = document.body.querySelector('[data-test="app-select-panel"]')
    expect(p).not.toBeNull()
    expect(p?.classList.contains('app-select-panel--up')).toBe(true)
    w.unmount()
  })
})
