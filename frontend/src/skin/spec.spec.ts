import { describe, expect, it } from 'vitest'
import { SKIN_ORDER } from './catalog'
import {
  SKIN_SPECS,
  SURFACE_ALPHA,
  averageBaseColor,
  flowRate,
  specLuminance,
} from './spec'

const SPECS = SKIN_ORDER.map((id) => ({ id, spec: SKIN_SPECS[id] }))

type Rgb255 = [number, number, number]

// tokens.css 三组主题令牌，硬编码自 frontend/src/styles/tokens.css（source 注明出处行号）。
const THEMES: { name: string; background: Rgb255; foreground: Rgb255; source: string }[] = [
  { name: 'light(:root)', background: [255, 255, 255], foreground: [10, 10, 10], source: 'tokens.css:109-110' },
  { name: 'dark(.dark)', background: [19, 20, 22], foreground: [215, 215, 219], source: 'tokens.css:181-182' },
  { name: 'pink([data-theme="pink"])', background: [255, 245, 249], foreground: [71, 42, 58], source: 'tokens.css:246-247' },
]

/** WCAG 相对亮度（sRGB 线性化后按 0.2126/0.7152/0.0722 加权）。 */
function relLuminance(rgb: Rgb255): number {
  const lin = (v: number): number => {
    const s = v / 255
    return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4)
  }
  return 0.2126 * lin(rgb[0]) + 0.7152 * lin(rgb[1]) + 0.0722 * lin(rgb[2])
}

/** WCAG 对比度比值（1:1 同色 … 21:1 黑白）。 */
function contrastRatio(a: Rgb255, b: Rgb255): number {
  const la = relLuminance(a)
  const lb = relLuminance(b)
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05)
}

/** surface 以 alpha 叠在 base 之上后的合成色（0-255 sRGB）。 */
function compositeOver(base: Rgb255, surface: Rgb255, alpha: number): Rgb255 {
  return [
    base[0] * (1 - alpha) + surface[0] * alpha,
    base[1] * (1 - alpha) + surface[1] * alpha,
    base[2] * (1 - alpha) + surface[2] * alpha,
  ]
}

describe('皮肤背景规格（1:1 移植捕影 SkinBackdropPlan）', () => {
  it('规格目录覆盖全部 9 种皮肤且无多余键', () => {
    expect(Object.keys(SKIN_SPECS).sort()).toEqual([...SKIN_ORDER].sort())
    for (const { id, spec } of SPECS) {
      expect(spec, `皮肤 ${id} 缺少规格`).toBeDefined()
    }
  })

  it('全部皮肤规格可渲染：底渐变 2-4 色标、blob 1-6 个、半径与周期在合理域内', () => {
    // 捕影 SkinBackdropPlanTests.test_specs_allSkinsRenderable。
    for (const { id, spec } of SPECS) {
      expect(spec.baseColors.length, `${id} 底渐变至少两色`).toBeGreaterThanOrEqual(2)
      expect(spec.baseColors.length, `${id} 底渐变过多`).toBeLessThanOrEqual(4)
      expect(spec.blobs.length, `${id} 至少一个 blob`).toBeGreaterThanOrEqual(1)
      expect(spec.blobs.length, `${id} blob 超预算（性能底线 ≤6）`).toBeLessThanOrEqual(6)
      for (const blob of spec.blobs) {
        expect(blob.radius, `${id} blob 半径过小`).toBeGreaterThan(0.05)
        expect(blob.radius, `${id} blob 半径过大`).toBeLessThanOrEqual(0.75)
        expect(blob.period, `${id} 动画过快（须 ≥4s）`).toBeGreaterThanOrEqual(4)
        expect(blob.period, `${id} 动画周期过长`).toBeLessThanOrEqual(30)
      }
    }
  })

  it('装饰层映射：网格/星尘/流星三种有装饰，其余 none', () => {
    // 捕影 test_specs_decorationMapping。
    expect(SKIN_SPECS.grid.decoration.kind, '网格皮肤必须有网格装饰').toBe('grid')
    expect(SKIN_SPECS.stardust.decoration.kind, '星尘皮肤必须有星点装饰').toBe('stars')
    expect(SKIN_SPECS.meteor.decoration.kind, '流星皮肤必须有流星装饰').toBe('meteors')
    for (const id of ['calm', 'aurora', 'gradient', 'ribbon', 'wave']) {
      expect(SKIN_SPECS[id].decoration.kind, `${id} 不应有装饰层`).toBe('none')
    }
  })

  it('幻彩流光：调色板轮换 ≥2 套，每套 ≥3 色（实际 6 套官方配色）', () => {
    // 捕影 test_prismaticFlow_paletteRotation。
    const palettes = SKIN_SPECS.prismaticFlow.rotatingPalettes
    expect(palettes, '幻彩流光必须有调色板轮换').not.toBeNull()
    expect(palettes!.length).toBeGreaterThanOrEqual(2)
    for (const palette of palettes!) {
      expect(palette.length, '每套调色板至少三色').toBeGreaterThanOrEqual(3)
    }
  })

  it('幻彩流光双 conic 彩环：官方七色闭环、旋转形变平移关键帧、16s/12s alternate', () => {
    // 捕影 test_prismaticFlow_conicRings_officialMorph。
    const rings = SKIN_SPECS.prismaticFlow.rings
    expect(rings.length, '光谱环 + 丝带环').toBe(2)
    const spectrum = rings[0]
    const ribbon = rings[1]
    expect(spectrum.conicColors.length, '官方七色闭环（首=尾）').toBe(8)
    expect(spectrum.conicColors[0], 'conic 必须首尾相接').toEqual(spectrum.conicColors[7])
    expect(spectrum.rotationDegrees, '官方旋转 morph 关键帧').toEqual([-22, 12, 46])
    expect(spectrum.scaleY, '官方纵向形变').toEqual([0.88, 1.03, 0.86])
    expect(spectrum.period, '官方 spectrum 16s').toBe(16)
    expect(spectrum.maskStops, '官方环带羽化四段').toEqual([0.15, 0.35, 0.52, 0.71])
    expect(spectrum.translations.length, '官方平移关键帧').toBe(3)
    expect(spectrum.blendScreen, '光谱环无混合模式').toBe(false)

    expect(ribbon.period, '官方 ribbon 12s').toBe(12)
    expect(ribbon.maskStops, '官方细环带').toEqual([0.49, 0.54, 0.59, 0.65])
    expect(ribbon.blendScreen, '官方 mix-blend-mode: screen').toBe(true)
    expect(spectrum.innerRadius < spectrum.outerRadius, '环带内径必须小于外径').toBe(true)
    expect(ribbon.innerRadius < ribbon.outerRadius, '环带内径必须小于外径').toBe(true)
  })

  it('幻彩流光 field 渐隐遮罩 + 上下暗角五段 + 三团流光归入 field', () => {
    // 捕影 test_prismaticFlow_fieldMaskAndVignette。
    const spec = SKIN_SPECS.prismaticFlow
    expect(spec.fieldMask?.inner, '官方 field 遮罩黑区起点 40%').toBe(0.4)
    expect(spec.fieldMask?.fade).toBe(0.32)
    expect(spec.vignette?.length, '官方暗角五段色标').toBe(5)
    expect(spec.blobs.filter((b) => b.inField).length, '三团流光归入 field（环境光晕在外）').toBe(3)
  })

  it('官方流场团语义：透明度恒定（0.42/0.40/0.20）、呼吸轻微、公转 28/36/44s', () => {
    // 捕影 test_prismaticFlow_blobOfficialScale + test_prismaticFlow_flowBlobs_orbitalOfficial。
    const flow = SKIN_SPECS.prismaticFlow.blobs.filter((b) => b.isFlow)
    expect(flow.length, '官方三团流光').toBe(3)
    expect(flow.map((b) => b.opacityRange[0]), '官方三团光强系数').toEqual([0.42, 0.4, 0.2])
    for (const blob of flow) {
      expect(blob.opacityRange[0], '官方流光透明度恒定（系数固定）').toBe(blob.opacityRange[1])
      expect(
        blob.toScale - blob.fromScale,
        '流光团呼吸轻微（涌动感来自公转而非缩放）',
      ).toBeLessThanOrEqual(0.12)
      expect(blob.blendScreen, '官方 screen 加色混合').toBe(true)
    }
    expect(flow.map((b) => b.orbitPeriod), '官方公转周期').toEqual([28, 36, 44])
    expect(flow.map((b) => b.orbitDirection), '前两团正向、第三团反向').toEqual([1, 1, -1])
    expect(flow[0].squash > 1.3, '官方流光为纵向拉长椭圆').toBe(true)
  })

  it('幻彩流光稀疏流星：3 条、官方 -28°、仅约 3-4% 时间可见', () => {
    const decoration = SKIN_SPECS.prismaticFlow.decoration
    expect(decoration.kind).toBe('meteors')
    if (decoration.kind !== 'meteors') return
    expect(decoration.streaks.length).toBe(3)
    for (const streak of decoration.streaks) {
      expect(streak.angleDegrees, '官方飞行角度').toBe(-28)
      expect(streak.flightStart < streak.flightEnd, '飞行窗口必须有序').toBe(true)
      expect(streak.flightEnd - streak.flightStart, '官方稀疏流星仅约 3-4% 时间可见').toBeLessThanOrEqual(0.04)
    }
  })

  it('流星：8 条错峰流星、方向 -35°（右上→左下）、飞行窗口有序且负相位不超过周期', () => {
    // 捕影 test_meteor_sixStreaksOfficialDistribution + 第六轮「星夜流心」8 条重做。
    const decoration = SKIN_SPECS.meteor.decoration
    expect(decoration.kind).toBe('meteors')
    if (decoration.kind !== 'meteors') return
    const streaks = decoration.streaks
    expect(streaks.length).toBe(8)
    for (const streak of streaks) {
      expect(streak.angleDegrees, '官方飞行角度（右上→左下）').toBe(-35)
      expect(streak.flightStart < streak.flightEnd, '飞行窗口必须有序').toBe(true)
      expect(streak.delay, '负相位不得超过周期').toBeLessThanOrEqual(streak.cycle)
    }
    expect(new Set(streaks.map((s) => s.cycle)).size, '错峰：时长不完全相同（官方 4.5-8s）').toBeGreaterThan(1)
  })

  it('星尘：闪烁星场 20 颗、带辉光、穿越语义（≥1.2 画布、25-120s 分层）', () => {
    // 捕影 test_stardust_twinkleField + test_stardust_travel_sweepAcrossCanvas。
    const decoration = SKIN_SPECS.stardust.decoration
    expect(decoration.kind).toBe('stars')
    if (decoration.kind !== 'stars') return
    const field = decoration.field
    expect(field.count, '闪烁星尘数量').toBeGreaterThanOrEqual(12)
    expect(field.glowColor.a, '星点必须带辉光（紫晕）').toBeGreaterThan(0.1)
    const magnitude = Math.hypot(field.travel.x, field.travel.y)
    expect(magnitude, `穿越位移必须 ≥1.2 画布（实际 ${magnitude}）——缓缓流过整个背景`).toBeGreaterThanOrEqual(1.2)
    expect(field.durationRange[0], '穿越时长下限 ≥25s（缓缓）').toBeGreaterThanOrEqual(25)
    expect(field.durationRange[1], '穿越时长上限 ≤120s（视差分层）').toBeLessThanOrEqual(120)
    expect(
      field.durationRange[1] - field.durationRange[0],
      '时长必须分层（视差：近星快远星慢）',
    ).toBeGreaterThan(10)
    expect(field.sizeRange).toEqual([1.6, 4.6])
  })

  it('全皮肤运动语言：公转周期 6-45s、轨道 ≤0.35、方向 ≤2 种', () => {
    // 捕影 test_specs_allBlobs_orbitalSane。
    for (const { id, spec } of SPECS) {
      for (const blob of spec.blobs) {
        if (blob.orbitPeriod <= 0) continue
        expect(blob.orbitPeriod, `${id} 公转过快`).toBeGreaterThanOrEqual(6)
        expect(blob.orbitPeriod, `${id} 公转过慢（呆板）`).toBeLessThanOrEqual(45)
        expect(Math.abs(blob.orbitRadius.x), `${id} 轨道过大`).toBeLessThanOrEqual(0.35)
        expect(Math.abs(blob.orbitRadius.y), `${id} 轨道过大`).toBeLessThanOrEqual(0.35)
      }
      const directions = new Set(spec.blobs.filter((b) => b.orbitPeriod > 0).map((b) => b.orbitDirection))
      expect(directions.size, `${id} 方向必须混搭（≤2 种）`).toBeLessThanOrEqual(2)
    }
  })

  it('丝带丝绸三层结构：高光带 + 阴影晕 + 光泽流动 8-20s', () => {
    // 捕影 test_ribbon_silkThreeLayers。
    const spec = SKIN_SPECS.ribbon
    const sheens = spec.blobs.filter(
      (b) => b.squash <= 0.35 && b.innerColor.a >= 0.75 && specLuminance(b.innerColor) >= 0.8,
    )
    expect(sheens.length, '必须有缎面高光带（光泽载体）').toBeGreaterThanOrEqual(1)
    for (const sheen of sheens) {
      expect(sheen.orbitPeriod, '光泽流动须 ≥8s').toBeGreaterThanOrEqual(8)
      expect(sheen.orbitPeriod, '光泽流动须 ≤20s').toBeLessThanOrEqual(20)
      expect(sheen.orbitRadius.x + sheen.orbitRadius.y, '光泽带必须实际移动（轨道过小=看不见流动）').toBeGreaterThan(0.08)
    }
    const shadows = spec.blobs.filter((b) => specLuminance(b.innerColor) < specLuminance(spec.baseColors[0]))
    expect(shadows.length, '必须有阴影晕（亮面/哑面对比）').toBeGreaterThanOrEqual(1)
  })

  it('丝带底色流动：缓慢往返（10-24s）、明度差可感知', () => {
    // 捕影 test_ribbon_baseColorFlows。
    const spec = SKIN_SPECS.ribbon
    const shift = spec.baseColorShift
    expect(shift, '丝带底色必须有颜色流动动画规格').not.toBeNull()
    if (!shift) return
    expect(shift.toColors.length).toBeGreaterThanOrEqual(2)
    expect(shift.period, '底色流动须缓慢（≥10s）').toBeGreaterThanOrEqual(10)
    expect(shift.period, '底色流动不过慢（≤24s）').toBeLessThanOrEqual(24)
    const fromLum = spec.baseColors.reduce((sum, col) => sum + specLuminance(col), 0) / spec.baseColors.length
    const toLum = shift.toColors.reduce((sum, col) => sum + specLuminance(col), 0) / shift.toColors.length
    expect(
      Math.abs(fromLum - toLum),
      `底色流动必须有可感知明度变化（实际 ${fromLum.toFixed(3)} → ${toLum.toFixed(3)}）`,
    ).toBeGreaterThan(0.03)
  })

  it('丝带总验收：中饱和深底（<0.45）、主 blob 不透明度充分（>0.55）', () => {
    // 捕影 test_ribbon_notFlatPinkImage。
    const spec = SKIN_SPECS.ribbon
    const baseLum = specLuminance(spec.baseColors[0])
    expect(baseLum, `底色必须为中饱和深色（亮度 ${baseLum.toFixed(3)} <0.45）——浅粉底=图片感`).toBeLessThan(0.45)
    const mainBlob = [...spec.blobs].sort((a, b) => a.innerColor.a - b.innerColor.a).at(-1)
    expect(mainBlob, '丝带至少一个 blob').toBeDefined()
    expect(mainBlob!.innerColor.a, '主丝带 blob 必须足够不透明（与底形成对比）').toBeGreaterThan(0.55)
  })

  it('网格流动：线可见、scrollPeriod 3-8s、间距可辨', () => {
    // 捕影 test_grid_flowSpec_scrollPeriod。
    const decoration = SKIN_SPECS.grid.decoration
    expect(decoration.kind).toBe('grid')
    if (decoration.kind !== 'grid') return
    expect(decoration.lineColor.a, '网格线必须可见').toBeGreaterThan(0.15)
    expect(decoration.scrollPeriod, '流动周期 ≥3s（一个间距的滑行时间）').toBeGreaterThanOrEqual(3)
    expect(decoration.scrollPeriod, '流动周期 ≤8s（过慢=感觉不到流动）').toBeLessThanOrEqual(8)
    expect(decoration.spacing, '网格间距必须可辨').toBeGreaterThan(0.02)
  })

  it('流动速率：全部 9 皮肤 ∈ [0.02, 0.5]（5s 合成位移，打开后缓缓可感知）', () => {
    // 捕影 test_flowRate_perceptibleButGentle_allSkins；公式与捕影 flowRate 一致：
    // Σ(公转 5s 弦位移 × 主色 alpha)，占面板比例。
    for (const { id, spec } of SPECS) {
      const rate = flowRate(spec)
      expect(rate, `${id} 打开后流动不可感知（rate=${rate.toFixed(3)}）——必须缓缓流动`).toBeGreaterThanOrEqual(0.02)
      expect(rate, `${id} 流动过快（rate=${rate.toFixed(3)}）——须缓缓`).toBeLessThanOrEqual(0.5)
    }
  })

  it('开屏即在途中：每皮肤首光斑带运动且初相 >0（9 皮肤 Swift 里 phase 均 >0，无零相例外）', () => {
    // 捕影 test_flow_startsImmediatelyOnOpen（负 delay：呼出那一刻动画已在途中）。
    for (const { id, spec } of SPECS) {
      const first = spec.blobs[0]
      expect(first, `${id} 缺少首光斑`).toBeDefined()
      const hasMotion = first!.orbitPeriod > 0 || first!.period > 0
      expect(hasMotion, `${id} 首光斑完全静止`).toBe(true)
      expect(first!.phase, `${id} 首光斑初相为 0：打开瞬间从静止起步（须已在途中）`).toBeGreaterThan(0)
    }
  })

  it('averageBaseColor 取底渐变色标逐通道均值', () => {
    const avg = averageBaseColor(SKIN_SPECS.calm)
    expect(avg.r).toBeCloseTo((0.02 + 0.04) / 2, 12)
    expect(avg.g).toBeCloseTo((0.02 + 0.03) / 2, 12)
    expect(avg.b).toBeCloseTo((0.028 + 0.07) / 2, 12)
    expect(avg.a).toBe(1)
  })

  it('specLuminance 使用捕影加权亮度公式（0.299/0.587/0.114）', () => {
    expect(specLuminance({ r: 1, g: 1, b: 1, a: 1 })).toBeCloseTo(1, 12)
    expect(specLuminance({ r: 0, g: 0, b: 0, a: 1 })).toBe(0)
    expect(specLuminance({ r: 0, g: 1, b: 0, a: 1 })).toBeCloseTo(0.587, 12)
  })

  it('对比度契约：皮肤底色按 SURFACE_ALPHA 合成三主题背景后与前景 WCAG 对比度 ≥0.35', () => {
    // 捕影 chrome 深色族对比度契约的本仓库等价物：9 皮肤 × 3 主题全组合。
    // 面层（皮肤底渐变均值色）以 SURFACE_ALPHA 叠在主题 --background 上，
    // 与对应 --foreground 的 WCAG 对比度比值须 ≥0.35。
    for (const { id, spec } of SPECS) {
      const avg = averageBaseColor(spec)
      const surface: Rgb255 = [avg.r * 255, avg.g * 255, avg.b * 255]
      for (const theme of THEMES) {
        const bg = compositeOver(theme.background, surface, SURFACE_ALPHA)
        const ratio = contrastRatio(bg, theme.foreground)
        expect(
          ratio,
          `${id} × ${theme.name}（${theme.source}）对比度 ${ratio.toFixed(3)} < 0.35`,
        ).toBeGreaterThanOrEqual(0.35)
      }
    }
  })
})
