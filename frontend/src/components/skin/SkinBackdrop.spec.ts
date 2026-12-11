import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import SkinBackdrop from './SkinBackdrop.vue'
import { SKIN_SPECS } from '@/skin/spec'

const mountBackdrop = (props: Record<string, unknown> = {}): ReturnType<typeof mount> =>
  mount(SkinBackdrop, { props: { skin: 'calm', ...props }, attachTo: document.body })

const blobCount = (wrapper: ReturnType<typeof mount>): number =>
  wrapper.findAll('[data-test="skin-blob"]').length

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  document.body.innerHTML = ''
})

describe('SkinBackdrop 结构渲染', () => {
  it('9 种皮肤全部可渲染：底渐变层 + 至少一个光斑', () => {
    for (const id of Object.keys(SKIN_SPECS)) {
      const w = mountBackdrop({ skin: id })
      expect(w.find('[data-test="skin-base"]').exists()).toBe(true)
      expect(blobCount(w)).toBeGreaterThanOrEqual(1)
      w.unmount()
    }
  })

  it('未知皮肤回退默认（aurora = 3 光斑）', () => {
    const w = mountBackdrop({ skin: 'no-such-skin' })
    expect(blobCount(w)).toBe(SKIN_SPECS.aurora.blobs.length)
  })

  it('暗角与 field 遮罩按规格出现（prismaticFlow：遮罩挂调色板组）', () => {
    const w = mountBackdrop({ skin: 'prismaticFlow' })
    expect(w.find('[data-test="skin-vignette"]').exists()).toBe(true)
    // 流光团由调色板组渲染（6 套轮换），field 渐隐遮罩随组下发。
    expect(w.find('[data-test="skin-field"]').exists()).toBe(false) // 独立 field 容器仅非调色板皮肤使用
    const group = w.find('[data-palette-idx="0"]')
    expect(group.exists()).toBe(true)
    expect(group.attributes('style')).toContain('mask-image')
  })

  it('blob 径向渐变与 screen 混合按规格（prismaticFlow 流光团）', () => {
    const w = mountBackdrop({ skin: 'prismaticFlow' })
    const blobs = w.findAll('[data-test="skin-blob"]')
    // screen 混合数 = 流光团 3 × 调色板 6 套（每组一份着色副本）。
    const screened = blobs.filter((b) => (b.element as HTMLElement).style.mixBlendMode === 'screen')
    const flowCount = SKIN_SPECS.prismaticFlow.blobs.filter((b) => b.blendScreen).length
    expect(screened.length).toBe(flowCount * SKIN_SPECS.prismaticFlow.rotatingPalettes!.length)
    // blob 体是叶子节点：径向渐变直接内联在 style 上。
    expect((blobs[0].element as HTMLElement).style.background).toContain('radial-gradient')
  })

  it('装饰层：网格/星尘/流星各就位且数量对齐规格', () => {
    const grid = mountBackdrop({ skin: 'grid' })
    expect(grid.find('[data-test="skin-grid"]').exists()).toBe(true)
    expect(grid.find('[data-test="skin-grid"]').attributes('style')).toContain('repeating-linear-gradient')

    const stars = mountBackdrop({ skin: 'stardust' })
    expect(stars.findAll('[data-test="skin-star"]').length).toBe(20)

    const meteors = mountBackdrop({ skin: 'meteor' })
    expect(meteors.findAll('[data-test="skin-meteor"]').length).toBe(8)
    // 流星皮肤是夜空主题（第八轮）：100 颗三档星等 + 银河带的满天星。
    expect(meteors.findAll('[data-test="skin-star"]').length).toBe(100)
    // 流星为纯 CSS keyframes（WKWebView 已验证可见的画法）：每条内联
    // meteor-fall 动画（时长/延迟随 streaks 错峰），位移+透明度不动布局。
    // 第八轮：飞程按视口宽换算（--meteor-dx/dy CSS 变量），宽窗也能
    // 从右栏一路飞到左栏（jsdom 量宽 0 → 0px，仅断言变量已下发）。
    const first = meteors.findAll('[data-test="skin-meteor"]')[0]
    expect((first.element as HTMLElement).style.animation).toContain('meteor-fall')
    expect((first.element as HTMLElement).style.getPropertyValue('--meteor-dx')).not.toBe('')
    expect((first.element as HTMLElement).style.getPropertyValue('--meteor-dy')).not.toBe('')
    // 地平线光晕：贯穿整窗底部的径向光晕（呼吸动画），流星皮肤专属——
    // 径向渐变/blur/呼吸全挂在 .skin-horizon-glow 类上（非内联）。
    const glow = meteors.find('[data-test="skin-horizon-glow"]')
    expect(glow.exists()).toBe(true)
    expect(glow.classes()).toContain('skin-horizon-glow')
  })

  it('静态缩略模式：根带 static 类、blob 静置在 t=0 位相', () => {
    const w = mountBackdrop({ skin: 'aurora', static: true })
    expect(w.find('[data-test="skin-backdrop"]').classes()).toContain('skin-backdrop--static')
    const anchors = w.findAll('[data-test="skin-blob-anchor"]')
    expect(anchors.length).toBe(3)
  })
})

describe('SkinBackdrop 换肤交叉过渡', () => {
  it('换肤瞬间新旧容器并存，0.35s 后旧容器移除', async () => {
    const w = mountBackdrop({ skin: 'aurora' })
    await vi.advanceTimersByTimeAsync(0)
    await w.setProps({ skin: 'calm' })
    await vi.advanceTimersByTimeAsync(0)
    expect(w.find('[data-test="backdrop-old"]').exists()).toBe(true)
    expect(w.find('[data-test="backdrop-new"]').exists()).toBe(true)
    expect(w.find('[data-test="backdrop-old"]').classes()).toContain('skin-layer--leaving')
    await vi.advanceTimersByTimeAsync(400)
    expect(w.find('[data-test="backdrop-old"]').exists()).toBe(false)
    expect(w.find('[data-test="backdrop-new"]').exists()).toBe(true)
    w.unmount()
  })

  it('同值不再触发过渡', async () => {
    const w = mountBackdrop({ skin: 'aurora' })
    await vi.advanceTimersByTimeAsync(0)
    await w.setProps({ skin: 'aurora' })
    await vi.advanceTimersByTimeAsync(0)
    expect(w.find('[data-test="backdrop-old"]').exists()).toBe(false)
    w.unmount()
  })
})

describe('SkinBackdrop 行为契约', () => {
  it('页面隐藏暂停、恢复播放（paused 类）', async () => {
    const w = mountBackdrop({ skin: 'calm' })
    Object.defineProperty(document, 'hidden', { configurable: true, value: true })
    document.dispatchEvent(new Event('visibilitychange'))
    await vi.advanceTimersByTimeAsync(0)
    expect(w.find('[data-test="skin-backdrop"]').classes()).toContain('skin-backdrop--paused')
    Object.defineProperty(document, 'hidden', { configurable: true, value: false })
    document.dispatchEvent(new Event('visibilitychange'))
    await vi.advanceTimersByTimeAsync(0)
    expect(w.find('[data-test="skin-backdrop"]').classes()).not.toContain('skin-backdrop--paused')
    w.unmount()
  })

  it('prefers-reduced-motion 命中 → 静态渲染（static 类）', async () => {
    vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({
      matches: true,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }))
    const w = mountBackdrop({ skin: 'calm' })
    await vi.advanceTimersByTimeAsync(0)
    expect(w.find('[data-test="skin-backdrop"]').classes()).toContain('skin-backdrop--static')
    w.unmount()
  })

  it('悬停涌动：--skin-speed 升至 1.6，0.9s 无动作回落 1；250ms 内重入被节流', async () => {
    const w = mountBackdrop({ skin: 'calm' })
    const root = w.find('[data-test="skin-backdrop"]')
    const move = (): void => {
      // 监听在 document（App 级涌动），事件必须冒泡才能到达。
      root.element.dispatchEvent(new Event('mousemove', { bubbles: true }))
    }
    move()
    await vi.advanceTimersByTimeAsync(0)
    expect((root.element as HTMLElement).style.getPropertyValue('--skin-speed')).toBe('1.6')
    move() // 0ms 内重入 → 节流
    await vi.advanceTimersByTimeAsync(500)
    move() // ≥250ms → 重入成功，计时器重置
    await vi.advanceTimersByTimeAsync(600) // 距首次 1100ms，但距第二次 600ms
    expect((root.element as HTMLElement).style.getPropertyValue('--skin-speed')).toBe('1.6')
    await vi.advanceTimersByTimeAsync(400) // 距第二次 1000ms
    expect((root.element as HTMLElement).style.getPropertyValue('--skin-speed')).toBe('1')
    w.unmount()
  })
})
