import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import AppInputNumber from './AppInputNumber.vue'

type W = ReturnType<typeof mountInputNumber>

function mountInputNumber(props: Record<string, unknown> = {}) {
  return mount(AppInputNumber, {
    props: { modelValue: 500, ...props },
  })
}

const input = (w: W) => w.find('[data-test="app-input-number-input"]')
const increment = (w: W) => w.find('[data-test="app-input-number-increment"]')
const decrement = (w: W) => w.find('[data-test="app-input-number-decrement"]')

/** 取第 n 次 update:modelValue 的载荷（默认首次）。 */
function emittedAt(w: W, n = 0): unknown {
  const e = w.emitted('update:modelValue')
  return e?.[n]?.[0]
}

describe('AppInputNumber 渲染', () => {
  it('渲染主输入框并显示当前值', () => {
    const w = mountInputNumber({ modelValue: 500 })
    expect(input(w).exists()).toBe(true)
    expect((input(w).element as HTMLInputElement).value).toBe('500')
  })

  it('渲染上/下两个步进按钮', () => {
    const w = mountInputNumber()
    expect(increment(w).exists()).toBe(true)
    expect(decrement(w).exists()).toBe(true)
  })

  it('去掉原生 number 箭头（appearance:none / 隐藏 webkit spin button）', () => {
    const w = mountInputNumber()
    const el = input(w).element as HTMLInputElement
    expect(el.getAttribute('type')).toBe('text')
    expect(el.getAttribute('inputmode')).toBe('numeric')
    // 类里带 appearance-none，样式层再用 ::-webkit-* 隐藏原生步进箭头。
    expect(input(w).classes().join(' ')).toContain('appearance-none')
  })

  it('dataTest prop 覆盖根与内部元素的 data-test 前缀', () => {
    const w = mountInputNumber({ dataTest: 'filter-limit' })
    expect(w.find('[data-test="filter-limit"]').exists()).toBe(true)
    expect(w.find('[data-test="filter-limit-input"]').exists()).toBe(true)
    expect(w.find('[data-test="filter-limit-increment"]').exists()).toBe(true)
    expect(w.find('[data-test="filter-limit-decrement"]').exists()).toBe(true)
  })
})

describe('AppInputNumber 步进', () => {
  it('点击上步进 = modelValue + step，并 emit', async () => {
    const w = mountInputNumber({ modelValue: 500, step: 1 })
    await increment(w).trigger('click')
    expect(emittedAt(w)).toBe(501)
  })

  it('点击下步进 = modelValue - step，并 emit', async () => {
    const w = mountInputNumber({ modelValue: 500, step: 1 })
    await decrement(w).trigger('click')
    expect(emittedAt(w)).toBe(499)
  })

  it('自定义 step 生效', async () => {
    const w = mountInputNumber({ modelValue: 500, step: 100 })
    await increment(w).trigger('click')
    expect(emittedAt(w)).toBe(600)
    // 内部回显串已变 600，再点下步进从 600 退回 500。
    await decrement(w).trigger('click')
    expect(emittedAt(w, 1)).toBe(500)
  })

  it('父级回写 modelValue 后以最新值为基准连续步进', async () => {
    const w = mountInputNumber({ modelValue: 500, step: 100 })
    await increment(w).trigger('click')
    await w.setProps({ modelValue: 600 })
    await increment(w).trigger('click')
    expect(emittedAt(w, 1)).toBe(700)
  })

  it('步进后输入框回填新值', async () => {
    const w = mountInputNumber({ modelValue: 10, step: 5 })
    await increment(w).trigger('click')
    expect((input(w).element as HTMLInputElement).value).toBe('15')
  })
})

describe('AppInputNumber clamp 边界', () => {
  it('连续下步进不越过 min', async () => {
    const w = mountInputNumber({ modelValue: 2, min: 1 })
    await decrement(w).trigger('click')
    expect(emittedAt(w, 0)).toBe(1)
    await decrement(w).trigger('click')
    expect(emittedAt(w, 1)).toBe(1)
  })

  it('连续上步进不越过 max', async () => {
    const w = mountInputNumber({ modelValue: 9999, max: 10000 })
    await increment(w).trigger('click')
    expect(emittedAt(w, 0)).toBe(10000)
    await increment(w).trigger('click')
    expect(emittedAt(w, 1)).toBe(10000)
  })

  it('min 与 max 同时提供时双向 clamp', async () => {
    const w = mountInputNumber({ modelValue: 10, min: 1, max: 11, step: 5 })
    await increment(w).trigger('click')
    expect(emittedAt(w, 0)).toBe(11)
    await decrement(w).trigger('click')
    await decrement(w).trigger('click')
    expect(emittedAt(w, 1)).toBe(6)
    expect(emittedAt(w, 2)).toBe(1)
  })
})

describe('AppInputNumber 直接键入', () => {
  it('键入合法数字 emit 解析后的数值', async () => {
    const w = mountInputNumber({ modelValue: 500 })
    await input(w).setValue('250')
    expect(emittedAt(w)).toBe(250)
  })

  it('键入小数/前导空白等宽松解析', async () => {
    const w = mountInputNumber({ modelValue: 1 })
    await input(w).setValue(' 3.5 ')
    expect(emittedAt(w)).toBe(3.5)
  })

  it('非法输入不 emit 也不崩溃（宽松转换）', async () => {
    const w = mountInputNumber({ modelValue: 500 })
    await input(w).setValue('abc')
    expect(w.emitted('update:modelValue')).toBeUndefined()
    // 输入框保留用户原始串，不强制清空。
    expect((input(w).element as HTMLInputElement).value).toBe('abc')
  })

  it('清空输入框不崩溃、不 emit', async () => {
    const w = mountInputNumber({ modelValue: 500 })
    await input(w).setValue('')
    expect(w.emitted('update:modelValue')).toBeUndefined()
  })

  it('modelValue 变化时输入框跟随回填', async () => {
    const w = mountInputNumber({ modelValue: 500 })
    await w.setProps({ modelValue: 777 })
    expect((input(w).element as HTMLInputElement).value).toBe('777')
  })
})

describe('AppInputNumber disabled', () => {
  it('disabled 时点击步进不 emit', async () => {
    const w = mountInputNumber({ modelValue: 500, disabled: true })
    await increment(w).trigger('click')
    await decrement(w).trigger('click')
    expect(w.emitted('update:modelValue')).toBeUndefined()
  })

  it('disabled 时输入框与按钮均为禁用态', () => {
    const w = mountInputNumber({ disabled: true })
    expect((input(w).element as HTMLInputElement).disabled).toBe(true)
    expect((increment(w).element as HTMLButtonElement).disabled).toBe(true)
    expect((decrement(w).element as HTMLButtonElement).disabled).toBe(true)
  })
})
