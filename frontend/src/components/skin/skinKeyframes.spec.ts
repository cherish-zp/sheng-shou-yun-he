import { describe, expect, it } from 'vitest'
import type { SkinBackdropSpec, SkinBlob, SkinColor, SkinMeteorStreak, SkinNightSky, SkinRing, SkinStarField } from '@/skin/spec'
import {
  baseGradientCss,
  blobBreathKeyframes,
  blobOrbitKeyframes,
  colorToCss,
  fieldMaskCss,
  meteorFlightKeyframes,
  nightSkyLayouts,
  paletteCycleKeyframes,
  ringMorphKeyframes,
  starLayouts,
  vignetteCss,
  type SkinKeyframe,
} from './skinKeyframes'

// —— 工厂（与 spec.ts 同款默认值的最小构造器，供测试装配）——

const col = (r: number, g: number, b: number, a = 1): SkinColor => ({ r, g, b, a })

const orbBlob = (over: Partial<SkinBlob>): SkinBlob => ({
  innerColor: col(0.2, 0.8, 0.4, 0.6),
  midColor: null,
  midLocation: 0.33,
  center: { x: 0.5, y: 0.5 },
  orbitRadius: { x: 0.1, y: 0.07 },
  orbitPeriod: 13,
  orbitDirection: 1,
  orbitPhase: 0.8,
  radius: 0.5,
  squash: 1,
  fromScale: 1,
  toScale: 1.1,
  period: 11,
  phase: 3,
  opacityRange: [0.5, 0.85],
  rotationAmplitude: 0.12,
  inField: false,
  blendScreen: false,
  isFlow: false,
  ...over,
})

const ringFix = (over: Partial<SkinRing>): SkinRing => ({
  conicColors: [col(1, 0, 0), col(0, 1, 0), col(1, 0, 0)],
  startAngleDegrees: 32,
  innerRadius: 0.16,
  outerRadius: 0.56,
  alpha: 0.96,
  maskStops: [0.15, 0.35, 0.52, 0.71],
  rotationDegrees: [-22, 12, 46],
  scaleX: [1.06, 0.95, 1.08],
  scaleY: [0.88, 1.03, 0.86],
  translations: [
    { x: 0, y: 0 },
    { x: -0.02, y: 0.03 },
    { x: 0.01, y: -0.02 },
  ],
  blendScreen: false,
  period: 16,
  phase: 0,
  ...over,
})

// —— 公转轨道：捕影 test_engine_blobPath_isCircularOrbit 的等价契约 ——

describe('blobOrbitKeyframes', () => {
  it('72 采样椭圆轨道覆盖全圆且半径恒定（非两点往返）', () => {
    const kfs = blobOrbitKeyframes(orbBlob({}), 800, 600)
    expect(kfs).not.toBeNull()
    expect(kfs!.length).toBeGreaterThanOrEqual(49) // 72 采样（首尾闭合）
    // 全部采样落在同一椭圆上：到轨道中心距离恒等于 (Rx*W, Ry*H) 椭圆。
    const cx = 0.5 * 800
    const cy = 0.5 * 600
    for (const kf of kfs!) {
      const m = /translate\((-?[\d.]+)px,\s*(-?[\d.]+)px\)/.exec(String(kf.transform))
      expect(m).not.toBeNull()
      const x = Number(m![1]) - cx
      const y = Number(m![2]) - cy
      const norm = Math.hypot(x / (0.1 * 800), y / (0.07 * 600))
      expect(norm).toBeCloseTo(1, 5)
    }
  })

  it('初始角（orbitPhase）决定首帧位置，已在途中', () => {
    const b = orbBlob({ orbitPhase: 0 })
    const kfs = blobOrbitKeyframes(b, 800, 600)!
    const first = /translate\((-?[\d.]+)px,\s*(-?[\d.]+)px\)/.exec(String(kfs[0].transform))!
    expect(Number(first[1]) - 400).toBeCloseTo(0.1 * 800, 5) // θ=0 → +Rx
    expect(Number(first[2]) - 300).toBeCloseTo(0, 5)
  })

  it('反向公转（direction -1）首帧朝 -x 侧推进', () => {
    const kfs = blobOrbitKeyframes(orbBlob({ orbitPhase: 0, orbitDirection: -1 }), 800, 600)!
    const first = /translate\((-?[\d.]+)px,\s*(-?[\d.]+)px\)/.exec(String(kfs[0].transform))!
    const second = /translate\((-?[\d.]+)px,\s*(-?[\d.]+)px\)/.exec(String(kfs[1].transform))!
    // θ 递减 → x 从 +Rx 起向内收（cos 减小）。
    expect(Number(second[1])).toBeLessThan(Number(first[1]))
  })

  it('静驻光斑（无公转）返回 null（无轨道动画）', () => {
    expect(blobOrbitKeyframes(orbBlob({ orbitPeriod: 0 }), 800, 600)).toBeNull()
    expect(blobOrbitKeyframes(orbBlob({ orbitRadius: { x: 0, y: 0 } }), 800, 600)).toBeNull()
  })

  it('正向公转（direction +1）整体流向向下（CSS y 向下，用户契约）', () => {
    // 用户契约:流光应「向下」流。orbitPhase=0 起于 +Rx,正向公转的下半程
    // (θ 0→π)必须 y 递增(CSS y 向下 = 视觉向下),而非向上飘。
    const kfs = blobOrbitKeyframes(orbBlob({ orbitPhase: 0, orbitDirection: 1 }), 800, 600)!
    const yOf = (k: SkinKeyframe): number => {
      const m = /translate\((-?[\d.]+)px,\s*(-?[\d.]+)px\)/.exec(String(k.transform))!
      return Number(m![2])
    }
    // 起点之后一小段:正向公转应向下(y 增),不是向上。
    expect(yOf(kfs[6])).toBeGreaterThan(yOf(kfs[0]))
    expect(yOf(kfs[12])).toBeGreaterThan(yOf(kfs[6]))
  })
})

// —— 呼吸（缩放+摇摆+透明度同周期） ——

describe('blobBreathKeyframes', () => {
  it('端点携带 scale/rotate/opacity 三元组，振幅对称', () => {
    const kfs = blobBreathKeyframes(orbBlob({ fromScale: 1, toScale: 1.1, rotationAmplitude: 0.14, opacityRange: [0.5, 0.85] }))
    expect(kfs).toHaveLength(2)
    expect(String(kfs[0].transform)).toContain('scale(1)')
    expect(String(kfs[1].transform)).toContain('scale(1.1)')
    expect(String(kfs[0].transform)).toContain('rotate(-0.14rad)')
    expect(String(kfs[1].transform)).toContain('rotate(0.14rad)')
    expect(kfs[0].opacity).toBe(0.5)
    expect(kfs[1].opacity).toBe(0.85)
  })

  it('恒定透明度（上下相等）不产生透明度端点差异', () => {
    const kfs = blobBreathKeyframes(orbBlob({ opacityRange: [0.42, 0.42] }))
    expect(kfs[0].opacity).toBe(0.42)
    expect(kfs[1].opacity).toBe(0.42)
  })
})

// —— 彩环 morph ——

describe('ringMorphKeyframes', () => {
  it('关键帧数与规格点位一致、均匀分布、含起始角', () => {
    const kfs = ringMorphKeyframes(ringFix({}), 800, 600)
    expect(kfs).toHaveLength(3)
    expect(kfs[0].offset).toBe(0)
    expect(kfs[1].offset).toBeCloseTo(0.5, 5)
    expect(kfs[2].offset).toBe(1)
    // 起始角叠加在每个关键帧旋转上。
    expect(String(kfs[0].transform)).toContain('rotate(10deg)') // 32 + (-22)
    expect(String(kfs[2].transform)).toContain('rotate(78deg)') // 32 + 46
  })

  it('平移以画布像素表达（translations 相对面板）', () => {
    const kfs = ringMorphKeyframes(ringFix({}), 800, 600)
    expect(String(kfs[1].transform)).toContain('translate(-16px') // -0.02*800
    expect(String(kfs[1].transform)).toContain('18px') // 0.03*600
  })
})

// —— 流星飞行窗口 ——

describe('meteorFlightKeyframes', () => {
  const m: SkinMeteorStreak = {
    startX: 0.28,
    startY: 0.86,
    length: 0.11,
    angleDegrees: -28,
    cycle: 29,
    delay: 4,
    flightStart: 0.01,
    flightEnd: 0.04,
  }

  it('窗口外透明、窗口内可见（包络）', () => {
    const kfs = meteorFlightKeyframes(m, 800, 600)
    expect(kfs.length).toBeGreaterThanOrEqual(6)
    expect(kfs[0].opacity).toBe(0)
    const inWindow = kfs.filter((k) => (k.offset ?? 0) > 0.012 && (k.offset ?? 0) < 0.038)
    expect(inWindow.length).toBeGreaterThan(0)
    for (const k of inWindow) expect(k.opacity).toBeGreaterThan(0)
    expect(kfs[kfs.length - 1].opacity).toBe(0)
  })

  it('位移沿飞行方向前进（角度 -28° → x 增、y 增，向下坠落）', () => {
    const kfs = meteorFlightKeyframes(m, 800, 600)
    const first = kfs.findIndex((k) => k.opacity !== 0)
    const last = kfs.length - 1 - [...kfs].reverse().findIndex((k) => k.opacity !== 0)
    const fx = /translate\((-?[\d.]+)px/.exec(String(kfs[first].transform))!
    const fy = /,\s*(-?[\d.]+)px\)/.exec(String(kfs[first].transform))!
    const lx = /translate\((-?[\d.]+)px/.exec(String(kfs[last].transform))!
    const ly = /,\s*(-?[\d.]+)px\)/.exec(String(kfs[last].transform))!
    expect(Number(lx[1])).toBeGreaterThan(Number(fx[1]))
    expect(Number(ly[1])).toBeGreaterThan(Number(fy[1])) // 向下坠落
  })
})

// —— 星尘确定性散点 ——

describe('starLayouts', () => {
  const field: SkinStarField = {
    count: 20,
    color: col(0.96, 0.95, 1.0, 0.9),
    glowColor: col(0.66, 0.58, 1.0, 0.35),
    durationRange: [30, 85],
    travel: { x: -1.35, y: -0.95 },
    sizeRange: [1.6, 4.6],
  }

  it('确定性：同一 field 两次生成完全一致', () => {
    expect(starLayouts(field, 800, 600)).toEqual(starLayouts(field, 800, 600))
  })

  it('数量与视星等分层（尺寸覆盖范围、起点在画布内）', () => {
    const stars = starLayouts(field, 800, 600)
    expect(stars).toHaveLength(20)
    const sizes = stars.map((s) => s.sizePx)
    expect(Math.min(...sizes)).toBeGreaterThanOrEqual(1.6)
    expect(Math.max(...sizes)).toBeLessThanOrEqual(4.6)
    for (const s of stars) {
      expect(s.startX).toBeGreaterThan(-0.2)
      expect(s.startX).toBeLessThan(1.2)
      expect(s.durationMs).toBeGreaterThanOrEqual(30_000)
      expect(s.durationMs).toBeLessThanOrEqual(85_000)
    }
  })
})

// —— 夜空星幕（流星皮肤第六轮：90 颗三档星等 + 银河带 + 色温池 + CSS 闪烁）——

describe('nightSkyLayouts', () => {
  const SKY: SkinNightSky = {
    tiers: {
      micro: { count: 60, sizeRange: [1, 1], opacityRange: [0.25, 0.5], glow: 'none', twinkleChance: 0.1, twinkleKind: 'twinkleSoft', twinkleRange: [5, 9] },
      mid: { count: 22, sizeRange: [1.5, 1.5], opacityRange: [0.5, 0.8], glow: 'soft', twinkleChance: 0.3, twinkleKind: 'twinkleSoft', twinkleRange: [3, 6] },
      bright: { count: 8, sizeRange: [2, 2.5], opacityRange: [0.85, 1], glow: 'glow', twinkleChance: 0.6, twinkleKind: 'twinkle', twinkleRange: [2, 4] },
    },
    band: { ratio: 0.4, center: [15, 55], spread: 18 },
    // 色温池：重复项表达权重（白 14/20、冷蓝 3/20、暖白 2/20、淡紫 1/20）。
    palette: [
      '#ffffff', '#ffffff', '#ffffff', '#ffffff', '#ffffff', '#ffffff', '#ffffff',
      '#ffffff', '#ffffff', '#ffffff', '#ffffff', '#ffffff', '#ffffff', '#ffffff',
      '#dbe4ff', '#dbe4ff', '#dbe4ff',
      '#fff4e0', '#fff4e0',
      '#e8dcff',
    ],
  }
  const stars = nightSkyLayouts(SKY)

  it('数量 = 三档之和（60 微 + 22 中 + 8 亮 = 90）', () => {
    expect(stars).toHaveLength(90)
  })

  it('确定性：同一 sky 两次生成完全一致', () => {
    expect(nightSkyLayouts(SKY)).toEqual(nightSkyLayouts(SKY))
  })

  it('三档星等：微星 1px 暗、中星 1.5px 中亮带微光晕、亮星 2~2.5px 最亮带明显光晕', () => {
    const micro = stars.slice(0, 60)
    const mid = stars.slice(60, 82)
    const bright = stars.slice(82)
    for (const s of micro) {
      expect(s.sizePx).toBe(1)
      expect(s.opacity).toBeGreaterThanOrEqual(0.25)
      expect(s.opacity).toBeLessThanOrEqual(0.5)
      expect(s.boxShadow).toBe('none')
    }
    for (const s of mid) {
      expect(s.sizePx).toBe(1.5)
      expect(s.opacity).toBeGreaterThanOrEqual(0.5)
      expect(s.opacity).toBeLessThanOrEqual(0.8)
      expect(s.boxShadow).toContain('rgba')
    }
    for (const s of bright) {
      expect(s.sizePx).toBeGreaterThanOrEqual(2)
      expect(s.sizePx).toBeLessThanOrEqual(2.5)
      expect(s.opacity).toBeGreaterThanOrEqual(0.85)
      expect(s.opacity).toBeLessThanOrEqual(1)
      expect(s.boxShadow).toContain(',')
      expect(s.boxShadow).toContain('rgba')
    }
  })

  it('亮星光晕为面状辉光（0 0 6px + 0 0 16px 双层）：点状星经 backdrop-blur 后 2D 高斯能量扩散（~100 倍面积、峰值剩 1-2%）会被毛玻璃完全抹除；光晕扩到 16px 视觉实体后透过 12px blur 仍成柔光斑（第八轮栏玻璃透星根因修复）', () => {
    const bright = stars.slice(82)
    for (const s of bright) {
      expect(s.boxShadow).toContain('0 0 6px')
      expect(s.boxShadow).toContain('0 0 16px')
    }
  })

  it('位置域：left/top 均在 0~100%', () => {
    for (const s of stars) {
      expect(s.leftPct).toBeGreaterThanOrEqual(0)
      expect(s.leftPct).toBeLessThanOrEqual(100)
      expect(s.topPct).toBeGreaterThanOrEqual(0)
      expect(s.topPct).toBeLessThanOrEqual(100)
    }
  })

  it('银河带聚集：带内（|top - (15 + 0.55×left)| ≤ 18）星数显著高于均匀基线', () => {
    const inBand = stars.filter((s) => Math.abs(s.topPct - (15 + 0.55 * s.leftPct)) <= 18).length
    // 均匀撒点时带区域（约 40% 面积）期望 ≈ 36 颗；银河带 40% 星强制入带
    // 后应 ≥ 45 颗，目测可见带状聚集感。
    expect(inBand).toBeGreaterThanOrEqual(45)
  })

  it('闪烁比例按档位：微星 10%、中星 30%、亮星 60%（总计约 17 颗）', () => {
    const twinkleCount = (arr: typeof stars): number => arr.filter((s) => s.animation !== 'none').length
    expect(twinkleCount(stars.slice(0, 60))).toBeLessThanOrEqual(60 * 0.1 + 1)
    expect(twinkleCount(stars.slice(60, 82))).toBeGreaterThanOrEqual(22 * 0.3 - 1)
    expect(twinkleCount(stars.slice(82))).toBeGreaterThanOrEqual(8 * 0.6 - 1)
    expect(twinkleCount(stars)).toBeGreaterThanOrEqual(15)
    expect(twinkleCount(stars)).toBeLessThanOrEqual(20)
  })

  it('闪烁动画：亮星用 twinkle（缩放）、微/中星用 twinkleSoft，时长在档位区间', () => {
    const twinkling = stars.filter((s) => s.animation !== 'none')
    for (const s of twinkling) {
      const m = /^(twinkle|twinkleSoft) ([\d.]+)s ease-in-out ([\d.]+)s infinite$/.exec(s.animation)
      expect(m, `动画格式不合法：${s.animation}`).not.toBeNull()
      const dur = Number(m![2])
      if (s.sizePx >= 2) {
        expect(m![1]).toBe('twinkle')
        expect(dur).toBeGreaterThanOrEqual(2)
        expect(dur).toBeLessThanOrEqual(4)
      } else if (s.sizePx === 1.5) {
        expect(m![1]).toBe('twinkleSoft')
        expect(dur).toBeGreaterThanOrEqual(3)
        expect(dur).toBeLessThanOrEqual(6)
      } else {
        expect(m![1]).toBe('twinkleSoft')
        expect(dur).toBeGreaterThanOrEqual(5)
        expect(dur).toBeLessThanOrEqual(9)
      }
    }
  })

  it('色温微变化：白为主（≥60），冷蓝/暖白/淡紫各占少数', () => {
    const white = stars.filter((s) => s.color === '#ffffff').length
    const blue = stars.filter((s) => s.color === '#dbe4ff').length
    const warm = stars.filter((s) => s.color === '#fff4e0').length
    const purple = stars.filter((s) => s.color === '#e8dcff').length
    expect(white).toBeGreaterThanOrEqual(60)
    expect(blue).toBeGreaterThanOrEqual(10)
    expect(warm).toBeGreaterThanOrEqual(5)
    expect(purple).toBeGreaterThanOrEqual(2)
    expect(white + blue + warm + purple).toBe(90)
  })
})

// —— 调色板轮换（幻彩流光 6 套 × 8s） ——

describe('paletteCycleKeyframes', () => {
  it('每套在自己 8s 槽位内可见、槽位外透明（含 0.5s 交叉）', () => {
    // index 0 槽位从周期 0 开始；offset 1 ≡ 下一周期 0 点（回绕淡入终点，
    // 与 offset 0 同一瞬间），槽位上界断言豁免该回绕端点。
    const kfs = paletteCycleKeyframes(0, 6, 8)
    const visible = kfs.filter((k) => (k.opacity ?? 0) === 1).map((k) => k.offset ?? 0)
    expect(visible.length).toBeGreaterThanOrEqual(2)
    const open = visible.filter((v) => v < 1)
    expect(Math.max(...open)).toBeLessThan(1 / 6 + 0.01)
    expect(visible).toContain(1) // 回绕端点全可见
    // 第 2 套的可见区从 1/6 起、1/3 前收束。
    const kfs1 = paletteCycleKeyframes(1, 6, 8)
    const vis1 = kfs1.filter((k) => (k.opacity ?? 0) === 1).map((k) => k.offset ?? 0)
    expect(Math.min(...vis1)).toBeCloseTo(1 / 6, 3)
    expect(Math.max(...vis1)).toBeLessThan(2 / 6 + 0.01)
  })
})

// —— CSS 文本辅助 ——

describe('css helpers', () => {
  it('colorToCss 输出 rgba 0-255 域', () => {
    expect(colorToCss(col(1, 0, 0.5, 0.4))).toBe('rgba(255, 0, 128, 0.4)')
  })

  it('底渐变轴向：diagonal 左下→右上、vertical 下→上（下亮上暗）', () => {
    const spec = { baseColors: [col(0.1, 0.1, 0.1), col(0.9, 0.9, 0.9)] } as SkinBackdropSpec
    expect(baseGradientCss(spec)).toContain('to top right')
    expect(baseGradientCss({ ...spec, baseAxis: 'vertical' })).toContain('to top')
    // 首色标在渐变起点。
    expect(baseGradientCss(spec).indexOf('rgba(26, 26, 26')).toBeLessThan(
      baseGradientCss(spec).indexOf('rgba(230, 230, 230'),
    )
  })

  it('field 遮罩按 inner/fade 生成径向 mask', () => {
    const css = fieldMaskCss({ inner: 0.4, fade: 0.32 })
    expect(css).toContain('radial-gradient')
    expect(css).toContain('40%')
    expect(css).toContain('72%')
  })

  it('暗角五段色标自上而下', () => {
    const css = vignetteCss([col(0, 0, 0, 0.55), col(0, 0, 0, 0.42), col(0, 0, 0, 0.15), col(0, 0, 0, 0), col(0, 0, 0, 0.6)])
    expect(css).toContain('to bottom')
    expect(css.match(/rgba\(0, 0, 0, 0\.55\)/)).not.toBeNull()
    expect(css.match(/rgba\(0, 0, 0, 0\.6\)/)).not.toBeNull()
  })
})
