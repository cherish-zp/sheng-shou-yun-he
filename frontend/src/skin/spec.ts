/**
 * 皮肤背景规格（1:1 移植自捕影 Sources/Modules/SkinBackdropPlan.swift，规格数值
 * 逐字对齐该文件 :241-587 的 backdropSpec switch）：
 * 统一 blob 引擎——底渐变 + 径向 blob（ease-in-out 往返漂移+缩放）+
 * conic 彩环（旋转形变）+ 装饰层（网格/闪烁星尘/流星群）。
 * 纯逻辑层，渲染器与设置页按规格绘制；所有字段与默认值一一对应 Swift 结构体。
 */

/** sRGB 颜色（0...1 分量），等价 NSColor(srgbRed:green:blue:alpha:)。 */
export interface SkinColor {
  r: number
  g: number
  b: number
  a: number
}

/** 相对坐标点（0...1，y 向上），等价 CGPoint。 */
export interface SkinPoint {
  x: number
  y: number
}

/**
 * 径向光斑（Swift SkinBlob :8-75）：
 * 公转（orbit*）+ 呼吸缩放（fromScale↔toScale，单程 period 秒）+ 摇摆旋转，
 * phase 为负起始相位（秒，>0 表示动画「已在途中」）。
 */
export interface SkinBlob {
  /** 中心色（径向光斑 0 点）。 */
  innerColor: SkinColor
  /** 可选中间色（浮引双段渐变，位置 midLocation）。 */
  midColor: SkinColor | null
  midLocation: number
  /** 轨道中心（相对 0...1）。 */
  center: SkinPoint
  /** 公转轨道半径（相对面板；0 = 静驻）。 */
  orbitRadius: SkinPoint
  /** 公转整圈时长（秒）。0 = 不公转。 */
  orbitPeriod: number
  /** 公转方向：+1 顺时针视觉 / -1 反向。 */
  orbitDirection: number
  /** 公转初始角（弧度）。 */
  orbitPhase: number
  /** 半径（相对 max(宽,高)）。 */
  radius: number
  /** 纵向压扁比例（>1 纵向拉长）。 */
  squash: number
  /** 呼吸缩放往返区间与单程时长（秒）。 */
  fromScale: number
  toScale: number
  period: number
  /** 负起始相位（秒）：>0 表示动画「已在途中」。 */
  phase: number
  /** 透明度区间（上下相等 = 恒定，不挂呼吸动画）。 */
  opacityRange: [number, number]
  /** 摇摆旋转振幅（弧度，0 = 不转）。 */
  rotationAmplitude: number
  /** 是否归入 field 渐隐遮罩容器（边缘消融）。 */
  inField: boolean
  /** 官方 screen 加色混合（流光叠亮不叠脏）。 */
  blendScreen: boolean
  /** 官方「流光团」标记（三团主光，28/36/44s 公转）。 */
  isFlow: boolean
}

/**
 * conic 彩环（Swift SkinRing :81-122）：conic 渐变经径向羽化遮罩成环；
 * 旋转+形变+平移关键帧作用在整环容器上；ease-in-out alternate 往返。
 */
export interface SkinRing {
  /** conic 渐变色（首尾相接）。 */
  conicColors: SkinColor[]
  startAngleDegrees: number
  /** 环容器内/外半径（相对 max 边）。 */
  innerRadius: number
  outerRadius: number
  alpha: number
  /** 径向遮罩四段 stops（透明起→黑→黑→透明止）。 */
  maskStops: number[]
  /** 旋转+形变+平移关键帧（同长度；alternate 往返）。 */
  rotationDegrees: number[]
  scaleX: number[]
  scaleY: number[]
  translations: SkinPoint[]
  /** 丝带环官方 mix-blend-mode: screen。 */
  blendScreen: boolean
  /** 整段 morph 单程时长（秒，alternate 往返）。 */
  period: number
  phase: number
}

/** 流星（Swift SkinMeteorStreak :126-150）：一个周期内只在 flightStart...flightEnd 窗口划过。 */
export interface SkinMeteorStreak {
  /** 起点（相对 0...1）。 */
  startX: number
  startY: number
  /** 长度（相对宽度）。 */
  length: number
  /** 飞行方向（度）。 */
  angleDegrees: number
  /** 整循环时长（秒，含隐没期）。 */
  cycle: number
  /** 负起始相位（秒）。 */
  delay: number
  /** 飞行窗口（占整循环比例）。 */
  flightStart: number
  flightEnd: number
}

/** 闪烁星尘（Swift SkinStarField :156-175）：匀速单向穿越全画布，闪烁独立于移动。 */
export interface SkinStarField {
  count: number
  color: SkinColor
  /** 辉光色（官方紫晕）。 */
  glowColor: SkinColor
  /** 穿越时长范围（秒，per-star 分层——视差）。 */
  durationRange: [number, number]
  /** 穿越向量（相对面板；量级 ≥1.2 画布）。 */
  travel: SkinPoint
  /** 星点尺寸范围（pt，视星等分层）。 */
  sizeRange: [number, number]
}

/**
 * 夜空星幕档位（流星皮肤第六轮「星夜流心」视觉）：微/中/亮三星等分层——
 * 大小与亮度强相关（大星亮、小星暗），闪烁概率随时长分层（微星少闪慢闪、
 * 亮星多闪快闪），动画为纯 CSS keyframes（twinkle/twinkleSoft）。
 */
export interface SkinNightTier {
  /** 档位星数。 */
  count: number
  /** 尺寸区间（px）。 */
  sizeRange: [number, number]
  /** 基础透明度区间（大星亮、小星暗）。 */
  opacityRange: [number, number]
  /** 辉光：none 无 / soft 微弱 / glow 明显（box-shadow 画法）。 */
  glow: 'none' | 'soft' | 'glow'
  /** 闪烁概率（0...1，确定性散布按比例取样）。 */
  twinkleChance: number
  /** 闪烁动画名（亮星带缩放，其余仅透明度）。 */
  twinkleKind: 'twinkle' | 'twinkleSoft'
  /** 闪烁时长区间（秒）。 */
  twinkleRange: [number, number]
}

/**
 * 夜空星幕（流星皮肤的满天星）：三档星等 + 银河带聚集 + 色温池。
 * 由 nightSkyLayouts 确定性生成（黄金比例低差异序列，同参必同出）。
 */
export interface SkinNightSky {
  tiers: { micro: SkinNightTier; mid: SkinNightTier; bright: SkinNightTier }
  /** 银河带：带内星占比、中心线 top% = a + b×left%（左上→右下斜带）、散布半宽（%）。 */
  band: { ratio: number; center: [number, number]; spread: number }
  /** 色温池（重复项表达权重：白多、蓝/暖/紫少），确定性取样。 */
  palette: string[]
}

/** 装饰层（Swift SkinDecoration :177-184 的 TS 判别联合等价）。 */
export type SkinDecoration =
  | { kind: 'none' }
  | { kind: 'grid'; lineColor: SkinColor; spacing: number; scrollPeriod: number }
  | { kind: 'stars'; field: SkinStarField }
  /**
   * 流星装饰可携带星幕背景：流星皮肤是夜空主题，需流星与满天星并存——
   * 判别联合是单选，星幕经可选 nightSky 附着在 meteors 分支上
   * （SkinNightSky：三档星等 + 银河带 + 色温池，纯 CSS 闪烁）。
   * cssAnimation: true 时流星改走纯 CSS keyframes（meteor-fall，WKWebView
   * 实测可见的画法）而非 WAAPI——仅流星皮肤使用，prismaticFlow 保持 WAAPI。
   * horizonGlow: true 时渲染贯穿整窗底部的地平线光晕（径向 + blur + 呼吸）。
   */
  | {
      kind: 'meteors'
      streaks: SkinMeteorStreak[]
      nightSky?: SkinNightSky | null
      cssAnimation?: boolean
      horizonGlow?: boolean
    }

/** 底渐变轴向（Swift SkinGradientAxis）。diagonal 左下→右上；vertical 下→上。 */
export type SkinGradientAxis = 'diagonal' | 'vertical'

/** 底渐变颜色流动（Swift BaseColorShift :203-209）：底色缓慢往返变化。 */
export interface SkinBaseColorShift {
  toColors: SkinColor[]
  period: number
}

/** field 渐隐遮罩（Swift FieldMask :214-220）：黑区起点 + 渐隐带宽（相对半径）。 */
export interface SkinFieldMask {
  inner: number
  fade: number
}

/** 皮肤背景规格（Swift SkinBackdropSpec :193-239）。 */
export interface SkinBackdropSpec {
  /** 底渐变色标（自上而下/自左下而上随 baseAxis）。 */
  baseColors: SkinColor[]
  baseAxis: SkinGradientAxis
  blobs: SkinBlob[]
  rings: SkinRing[]
  decoration: SkinDecoration
  /** 调色板轮换（幻彩流光：blob 颜色按套轮换淡入淡出）。 */
  rotatingPalettes: SkinColor[][] | null
  baseColorShift: SkinBaseColorShift | null
  fieldMask: SkinFieldMask | null
  /** 上下暗角五段色标（官方 art:after）。 */
  vignette: SkinColor[] | null
}

// ---- 工厂：默认值逐字对齐 Swift init 默认参数 ----

const c = (r: number, g: number, b: number, a: number): SkinColor => ({ r, g, b, a })
const pt = (x: number, y: number): SkinPoint => ({ x, y })

type BlobInput = Partial<SkinBlob> & Pick<SkinBlob, 'innerColor' | 'radius' | 'period'>
const blob = (b: BlobInput): SkinBlob => ({
  midColor: null,
  midLocation: 0.33,
  center: pt(0.5, 0.5),
  orbitRadius: pt(0, 0),
  orbitPeriod: 0,
  orbitDirection: 1,
  orbitPhase: 0,
  squash: 1,
  fromScale: 1,
  toScale: 1.08,
  phase: 0,
  opacityRange: [0.55, 0.9],
  rotationAmplitude: 0,
  inField: false,
  blendScreen: false,
  isFlow: false,
  ...b,
})

type RingInput = Pick<
  SkinRing,
  | 'conicColors'
  | 'startAngleDegrees'
  | 'innerRadius'
  | 'outerRadius'
  | 'alpha'
  | 'maskStops'
  | 'rotationDegrees'
  | 'scaleX'
  | 'scaleY'
  | 'period'
> &
  Partial<Pick<SkinRing, 'translations' | 'blendScreen' | 'phase'>>
const ring = (r: RingInput): SkinRing => ({
  translations: r.translations ?? r.rotationDegrees.map(() => pt(0, 0)),
  blendScreen: false,
  phase: 0,
  ...r,
})

type MeteorInput = Pick<SkinMeteorStreak, 'startX' | 'startY' | 'length' | 'angleDegrees' | 'cycle'> &
  Partial<Pick<SkinMeteorStreak, 'delay' | 'flightStart' | 'flightEnd'>>
const meteor = (m: MeteorInput): SkinMeteorStreak => ({
  delay: 0,
  flightStart: 0.42,
  flightEnd: 0.7,
  ...m,
})

interface SpecInput {
  baseColors: SkinColor[]
  blobs: SkinBlob[]
  rings?: SkinRing[]
  decoration?: SkinDecoration
  rotatingPalettes?: SkinColor[][] | null
  baseColorShift?: SkinBaseColorShift | null
  fieldMask?: SkinFieldMask | null
  vignette?: SkinColor[] | null
  baseAxis?: SkinGradientAxis
}
const spec = (s: SpecInput): SkinBackdropSpec => ({
  baseAxis: 'diagonal',
  rings: [],
  decoration: { kind: 'none' },
  rotatingPalettes: null,
  baseColorShift: null,
  fieldMask: null,
  vignette: null,
  ...s,
})

/**
 * 9 种皮肤背景规格（SKIN_SPECS[id]），数值逐字移植自
 * SkinBackdropPlan.swift :241-587 backdropSpec switch（含逐行注释语义）。
 */
export const SKIN_SPECS: Record<string, SkinBackdropSpec> = {
  calm: spec({
    // 静谧：近黑底 + 左侧品红辉光 + 右上微紫蓝（官方卡语义，nebula 公转呼吸）
    baseColors: [c(0.02, 0.02, 0.028, 1), c(0.04, 0.03, 0.07, 1)],
    blobs: [
      blob({
        innerColor: c(0.78, 0.1, 0.55, 0.55),
        center: pt(0.16, 0.74),
        orbitRadius: pt(0.07, 0.05),
        orbitPeriod: 22,
        orbitPhase: 0.4,
        radius: 0.52,
        toScale: 1.1,
        period: 16,
        phase: 2,
        opacityRange: [0.75, 1.0],
        rotationAmplitude: 0.14,
      }),
      blob({
        innerColor: c(0.35, 0.25, 0.9, 0.3),
        center: pt(0.72, 0.64),
        orbitRadius: pt(0.06, 0.06),
        orbitPeriod: 26,
        orbitDirection: -1,
        orbitPhase: 2.2,
        radius: 0.44,
        toScale: 1.08,
        period: 19,
        phase: 6,
        opacityRange: [0.7, 1.0],
        rotationAmplitude: -0.1,
      }),
    ],
  }),

  aurora: spec({
    // 极光：青绿幕帘绕中心缓慢公转（垂落摆动 = 椭圆长轴旋转 + 公转错相）
    baseColors: [c(0.008, 0.028, 0.02, 1), c(0.016, 0.062, 0.045, 1)],
    blobs: [
      blob({
        innerColor: c(0.22, 0.86, 0.44, 0.62),
        midColor: c(0.1, 0.6, 0.42, 0.3),
        midLocation: 0.45,
        center: pt(0.58, 0.4),
        orbitRadius: pt(0.1, 0.07),
        orbitPeriod: 13,
        orbitPhase: 0.8,
        radius: 0.62,
        squash: 0.62,
        toScale: 1.1,
        period: 11,
        phase: 3,
        opacityRange: [0.5, 0.85],
        rotationAmplitude: 0.12,
      }),
      blob({
        innerColor: c(0.14, 0.74, 0.58, 0.5),
        center: pt(0.24, 0.24),
        orbitRadius: pt(0.08, 0.06),
        orbitPeriod: 16,
        orbitDirection: -1,
        orbitPhase: 2.6,
        radius: 0.5,
        squash: 0.7,
        toScale: 1.12,
        period: 14,
        phase: 7.5,
        opacityRange: [0.4, 0.7],
        rotationAmplitude: -0.1,
      }),
      blob({
        innerColor: c(0.36, 0.92, 0.55, 0.3),
        center: pt(0.84, 0.66),
        orbitRadius: pt(0.06, 0.09),
        orbitPeriod: 11,
        orbitPhase: 4.4,
        radius: 0.34,
        toScale: 1.15,
        period: 9,
        phase: 1.2,
        opacityRange: [0.28, 0.55],
      }),
    ],
  }),

  prismaticFlow: spec({
    // 幻彩流光（官方 WebGL 流场着色器 1:1）：三团流光绕面板中心公转
    // （28/36/44s，第三团反向）+ screen 加色 + 双静态光晕 + 双 conic 彩环 + 稀疏流星
    blobs: [
      // 官方静态光晕（halo，不公转只呼吸）
      blob({
        innerColor: c(0.471, 0.408, 0.902, 0.22),
        center: pt(0.5, 1.0),
        radius: 0.6,
        toScale: 1.08,
        period: 19,
        phase: 5,
        opacityRange: [0.8, 1.0],
      }),
      blob({
        innerColor: c(0.431, 0.322, 0.745, 0.16),
        center: pt(0.18, 0.22),
        radius: 0.5,
        toScale: 1.06,
        period: 21,
        phase: 9,
        opacityRange: [0.75, 1.0],
      }),
      blob({
        innerColor: c(0.275, 0.431, 0.824, 0.16),
        center: pt(0.82, 0.3),
        radius: 0.48,
        toScale: 1.06,
        period: 23,
        phase: 14,
        opacityRange: [0.75, 1.0],
      }),
      // 官方三团流光（flow，绕面板中心公转）
      blob({
        innerColor: c(0.545, 0.467, 0.882, 0.42),
        orbitRadius: pt(0.3, 0.14),
        orbitPeriod: 28,
        orbitPhase: 0.26,
        radius: 0.6,
        squash: 1.75,
        toScale: 1.06,
        period: 13,
        phase: 3,
        opacityRange: [0.42, 0.42],
        inField: true,
        blendScreen: true,
        isFlow: true,
      }),
      blob({
        innerColor: c(0.376, 0.592, 0.894, 0.4),
        orbitRadius: pt(0.26, 0.12),
        orbitPeriod: 36,
        orbitPhase: 1.3,
        radius: 0.54,
        squash: 1.7,
        toScale: 1.05,
        period: 16,
        phase: 8,
        opacityRange: [0.4, 0.4],
        inField: true,
        blendScreen: true,
        isFlow: true,
      }),
      blob({
        innerColor: c(0.925, 0.588, 1.0, 0.2),
        orbitRadius: pt(0.28, 0.1),
        orbitPeriod: 44,
        orbitDirection: -1,
        orbitPhase: 3.6,
        radius: 0.66,
        toScale: 1.08,
        period: 20,
        phase: 12,
        opacityRange: [0.2, 0.2],
        inField: true,
        blendScreen: true,
        isFlow: true,
      }),
    ],
    rings: [
      ring({
        // 光谱环：官方七色闭环（首=尾）
        conicColors: [
          c(0.063, 0.886, 1.0, 1), // #10e2ff
          c(0.09, 0.349, 1.0, 1), // #1759ff
          c(0.475, 0.22, 1.0, 1), // #7938ff
          c(1.0, 0.055, 0.718, 1), // #ff0eb7
          c(1.0, 0.235, 0.412, 1), // #ff3c69
          c(1.0, 0.608, 0.184, 1), // #ff9b2f
          c(1.0, 0.843, 0.502, 1), // #ffd780
          c(0.063, 0.886, 1.0, 1), // 闭环
        ],
        startAngleDegrees: 32,
        innerRadius: 0.16,
        outerRadius: 0.56,
        alpha: 0.96,
        maskStops: [0.15, 0.35, 0.52, 0.71],
        rotationDegrees: [-22, 12, 46],
        scaleX: [1.06, 0.95, 1.08],
        scaleY: [0.88, 1.03, 0.86],
        translations: [pt(0, 0), pt(-0.02, 0.03), pt(0.01, -0.02)],
        period: 16, // 官方 16s alternate
      }),
      ring({
        // 丝带环：官方细环带 + mix-blend-mode: screen
        conicColors: [
          c(0.039, 0.812, 1.0, 1), // #0acfff
          c(0.204, 0.345, 1.0, 1), // #3458ff
          c(0.659, 0.184, 1.0, 1), // #a82fff
          c(1.0, 0.259, 0.808, 1), // #ff42ce
          c(1.0, 0.427, 0.2, 1), // #ff6d33
          c(1.0, 0.769, 0.412, 1), // #ffc469
          c(0.039, 0.812, 1.0, 1), // 闭环
        ],
        startAngleDegrees: 194,
        innerRadius: 0.46,
        outerRadius: 0.62,
        alpha: 1,
        maskStops: [0.49, 0.54, 0.59, 0.65],
        rotationDegrees: [-30, 16],
        scaleX: [1.08, 0.94],
        scaleY: [0.74, 0.92],
        translations: [pt(0, 0), pt(0.05, -0.03)],
        blendScreen: true,
        period: 12, // 官方 12s alternate
        phase: 4,
      }),
    ],
    decoration: {
      kind: 'meteors',
      streaks: [
        // 官方稀疏流星：29-43s 循环，仅 4% 时间可见
        meteor({ startX: 0.28, startY: 0.86, length: 0.11, angleDegrees: -28, cycle: 29, delay: 4, flightStart: 0.01, flightEnd: 0.04 }),
        meteor({ startX: 0.17, startY: 0.62, length: 0.11, angleDegrees: -28, cycle: 37, delay: 15, flightStart: 0.01, flightEnd: 0.04 }),
        meteor({ startX: 0.48, startY: 0.91, length: 0.11, angleDegrees: -28, cycle: 43, delay: 26, flightStart: 0.01, flightEnd: 0.04 }),
      ],
    },
    rotatingPalettes: [
      // 官方三团流光色（着色器同源）
      [c(0.545, 0.467, 0.882, 0.42), c(0.376, 0.592, 0.894, 0.4), c(0.925, 0.588, 1.0, 0.2)],
      // 琥珀
      [c(0.95, 0.6, 0.2, 0.5), c(0.9, 0.35, 0.25, 0.45), c(0.98, 0.8, 0.4, 0.3)],
      // 碧礁
      [c(0.1, 0.75, 0.6, 0.5), c(0.15, 0.6, 0.8, 0.45), c(0.4, 0.9, 0.7, 0.3)],
      // 晚霞
      [c(0.95, 0.35, 0.5, 0.5), c(0.85, 0.45, 0.25, 0.45), c(0.7, 0.3, 0.7, 0.3)],
      // 深海
      [c(0.1, 0.35, 0.8, 0.5), c(0.15, 0.55, 0.75, 0.45), c(0.3, 0.4, 0.95, 0.3)],
      // 花绽
      [c(0.9, 0.4, 0.75, 0.5), c(0.95, 0.55, 0.55, 0.45), c(0.75, 0.4, 0.9, 0.3)],
    ],
    fieldMask: { inner: 0.4, fade: 0.32 }, // 官方黑 40%→72% 渐隐
    vignette: [
      // 官方 art:after 上下暗角（面板等比弱化）
      c(0.031, 0.028, 0.086, 0.55),
      c(0.031, 0.028, 0.086, 0.42),
      c(0.031, 0.028, 0.086, 0.15),
      c(0.031, 0.028, 0.086, 0.0),
      c(0.031, 0.028, 0.086, 0.6),
    ],
    baseColors: [c(0.031, 0.028, 0.086, 1), c(0.043, 0.059, 0.133, 1)], // #080716 / #0b0f22
  }),

  gradient: spec({
    // 渐变：暖色光团反向公转 + 柔光呼吸
    baseColors: [c(0.16, 0.05, 0.08, 1), c(0.28, 0.11, 0.11, 1)],
    blobs: [
      blob({
        innerColor: c(1.0, 0.522, 0.157, 0.5),
        midColor: c(1.0, 0.141, 0.494, 0.4),
        center: pt(0.72, 0.66),
        orbitRadius: pt(0.1, 0.07),
        orbitPeriod: 18,
        orbitPhase: 1.1,
        radius: 0.5,
        toScale: 0.88,
        period: 16,
        phase: 4,
        opacityRange: [0.4, 0.6],
      }),
      blob({
        innerColor: c(0.95, 0.72, 0.55, 0.35),
        center: pt(0.25, 0.35),
        orbitRadius: pt(0.09, 0.08),
        orbitPeriod: 24,
        orbitDirection: -1,
        orbitPhase: 3.0,
        radius: 0.45,
        toScale: 1.1,
        period: 20,
        phase: 9,
        opacityRange: [0.35, 0.55],
      }),
    ],
  }),

  ribbon: spec({
    // 丝带·绸缎质感（丝绸配方调研）：中饱和深底 + 缎面高光带沿丝带
    // 缓慢流动（光泽随角度流动 8-20s）+ 同色系阴影晕 + 底色颜色流动
    baseColors: [c(0.52, 0.16, 0.45, 1), c(0.4, 0.13, 0.52, 1)], // 深粉紫 / 深紫
    blobs: [
      // 缎面高光带（宽而柔的冷白粉长条——光泽载体，沿丝带流动）
      blob({
        innerColor: c(1.0, 0.88, 0.95, 0.8),
        center: pt(0.38, 0.6),
        orbitRadius: pt(0.14, 0.08),
        orbitPeriod: 9,
        orbitPhase: 0.8,
        radius: 0.55,
        squash: 0.28,
        toScale: 1.08,
        period: 10,
        phase: 2,
        opacityRange: [0.65, 0.85],
        rotationAmplitude: 0.35,
      }),
      // 第二光泽带：错相位反向（绸面多处反光）
      blob({
        innerColor: c(0.95, 0.8, 0.98, 0.7),
        center: pt(0.68, 0.3),
        orbitRadius: pt(0.11, 0.09),
        orbitPeriod: 12,
        orbitDirection: -1,
        orbitPhase: 2.6,
        radius: 0.48,
        squash: 0.32,
        toScale: 1.1,
        period: 12,
        phase: 7,
        opacityRange: [0.55, 0.8],
        rotationAmplitude: -0.3,
      }),
      // 阴影晕（同色系加深，亮面/哑面对比）
      blob({
        innerColor: c(0.24, 0.06, 0.2, 0.45),
        center: pt(0.2, 0.2),
        orbitRadius: pt(0.06, 0.05),
        orbitPeriod: 22,
        orbitDirection: -1,
        orbitPhase: 3.4,
        radius: 0.5,
        toScale: 1.1,
        period: 20,
        phase: 9,
        opacityRange: [0.4, 0.6],
      }),
    ],
    baseColorShift: {
      // 底色流动：深粉紫 ↔ 亮紫粉，缓慢往返（丝绸感灵魂）
      toColors: [c(0.62, 0.26, 0.6, 1), c(0.5, 0.2, 0.66, 1)],
      period: 16,
    },
  }),

  wave: spec({
    // 波浪：青色光团上下主导公转（纵向轨道大、横向小 = 起伏感），错相
    baseColors: [c(0.02, 0.16, 0.23, 1), c(0.03, 0.28, 0.37, 1)],
    blobs: [
      blob({
        innerColor: c(0.102, 0.847, 1.0, 0.55),
        midColor: c(0.153, 0.384, 1.0, 0.4),
        center: pt(0.25, 0.5),
        orbitRadius: pt(0.04, 0.12),
        orbitPeriod: 9,
        orbitPhase: 0.3,
        radius: 0.42,
        toScale: 1.17,
        period: 10,
        phase: 1,
        opacityRange: [0.45, 0.7],
      }),
      blob({
        innerColor: c(0.15, 0.7, 0.9, 0.5),
        center: pt(0.55, 0.4),
        orbitRadius: pt(0.05, 0.1),
        orbitPeriod: 12,
        orbitDirection: -1,
        orbitPhase: 2.1,
        radius: 0.4,
        toScale: 1.1,
        period: 13,
        phase: 5,
        opacityRange: [0.4, 0.65],
      }),
      blob({
        innerColor: c(0.3, 0.9, 0.85, 0.45),
        center: pt(0.82, 0.5),
        orbitRadius: pt(0.04, 0.09),
        orbitPeriod: 14,
        orbitPhase: 4.2,
        radius: 0.36,
        toScale: 1.12,
        period: 12,
        phase: 8,
        opacityRange: [0.35, 0.6],
      }),
    ],
  }),

  grid: spec({
    // 网格：深紫底 + 光晕公转漂移（官方 halo 漂移语义）
    baseColors: [c(0.031, 0.028, 0.086, 1), c(0.09, 0.063, 0.2, 1)],
    blobs: [
      blob({
        innerColor: c(0.22, 0.13, 0.38, 0.5),
        center: pt(0.2, 0.3),
        orbitRadius: pt(0.08, 0.06),
        orbitPeriod: 16,
        orbitPhase: 1.6,
        radius: 0.5,
        toScale: 1.08,
        period: 14,
        phase: 2,
        opacityRange: [0.5, 0.85],
      }),
      blob({
        innerColor: c(0.35, 0.24, 0.8, 0.3),
        center: pt(0.75, 0.65),
        orbitRadius: pt(0.06, 0.06),
        orbitPeriod: 20,
        orbitDirection: -1,
        orbitPhase: 3.9,
        radius: 0.42,
        toScale: 1.1,
        period: 17,
        phase: 7,
        opacityRange: [0.4, 0.7],
      }),
    ],
    decoration: {
      kind: 'grid',
      lineColor: c(0.55, 0.42, 1.0, 0.3),
      spacing: 0.07,
      scrollPeriod: 5.0,
    },
  }),

  stardust: spec({
    // 星尘：靛紫光晕公转 + 闪烁星尘（紫晕辉光）
    baseColors: [c(0.031, 0.028, 0.086, 1), c(0.22, 0.13, 0.38, 1)],
    blobs: [
      blob({
        innerColor: c(0.42, 0.33, 0.9, 0.45),
        center: pt(0.3, 0.55),
        orbitRadius: pt(0.08, 0.05),
        orbitPeriod: 16,
        orbitPhase: 2.0,
        radius: 0.45,
        toScale: 1.1,
        period: 14,
        phase: 3,
        opacityRange: [0.35, 0.55],
      }),
      blob({
        innerColor: c(0.55, 0.4, 0.95, 0.4),
        center: pt(0.74, 0.3),
        orbitRadius: pt(0.06, 0.06),
        orbitPeriod: 19,
        orbitDirection: -1,
        orbitPhase: 4.1,
        radius: 0.38,
        toScale: 1.12,
        period: 17,
        phase: 9,
        opacityRange: [0.3, 0.5],
      }),
    ],
    decoration: {
      kind: 'stars',
      field: {
        count: 20,
        color: c(0.96, 0.95, 1.0, 0.9),
        glowColor: c(0.66, 0.58, 1.0, 0.35),
        durationRange: [30, 85],
        travel: pt(-1.35, -0.95),
        sizeRange: [1.6, 4.6], // 星等分层：亮星 4.6pt
      },
    },
  }),

  meteor: spec({
    // 流星·草地仰视（用户验收）：真实夜空是深蓝而非黑——
    // 地平线 #1d3468（大气厚、散射亮）→ 天顶 #0a1230，垂直渐变下亮上暗；
    // 银河带乳白微光斜跨 + 地平线蓝白辉光 + 高层夜雾 + 6 条错峰流星
    baseColors: [c(0.114, 0.204, 0.408, 1), c(0.039, 0.071, 0.188, 1)], // #1d3468 地平线 / #0a1230 天顶
    blobs: [
      // 银河微光带：横宽纵窄的斜带（压扁+旋转 34°），居中天区不侵天顶
      blob({
        innerColor: c(0.72, 0.76, 0.92, 0.08),
        center: pt(0.38, 0.5),
        orbitRadius: pt(0.03, 0.03),
        orbitPeriod: 30,
        orbitPhase: 1.2,
        radius: 0.55,
        squash: 0.35,
        toScale: 1.06,
        period: 26,
        phase: 4,
        opacityRange: [0.8, 1.0],
        rotationAmplitude: 0.6,
      }),
      // 地平线蓝白辉光（大气亮带，贴底横带）
      blob({
        innerColor: c(0.28, 0.46, 0.85, 0.4),
        center: pt(0.5, 0.06),
        radius: 0.55,
        squash: 0.5,
        toScale: 1.08,
        period: 20,
        phase: 6,
        opacityRange: [0.7, 0.95],
      }),
      // 高层夜雾微光（缓慢公转，给天空层次，不侵天顶）
      blob({
        innerColor: c(0.16, 0.26, 0.58, 0.3),
        center: pt(0.32, 0.45),
        orbitRadius: pt(0.08, 0.05),
        orbitPeriod: 20,
        orbitPhase: 2.4,
        radius: 0.38,
        toScale: 1.1,
        period: 18,
        phase: 5,
        opacityRange: [0.5, 0.8],
      }),
    ],
    decoration: {
      kind: 'meteors',
      // 8 条错峰流星（第六轮：右上→左下 -35°，纯 CSS keyframes 渲染）——
      // 起点分布在右上半区（top 5%~40%、left 50%~100%），时长 4.5~8s、
      // 延迟 0~5.5s 各不相同，此起彼伏。地平线光晕贯穿整窗底部（呼吸）。
      cssAnimation: true,
      horizonGlow: true,
      streaks: [
        meteor({ startX: 0.85, startY: 0.95, length: 0.13, angleDegrees: -35, cycle: 5, delay: 0 }),
        meteor({ startX: 0.7, startY: 0.85, length: 0.1, angleDegrees: -35, cycle: 6.5, delay: 1.8 }),
        meteor({ startX: 0.95, startY: 0.92, length: 0.15, angleDegrees: -35, cycle: 4.5, delay: 3.2 }),
        meteor({ startX: 0.6, startY: 0.75, length: 0.08, angleDegrees: -35, cycle: 7, delay: 0.8 }),
        meteor({ startX: 0.9, startY: 0.65, length: 0.12, angleDegrees: -35, cycle: 5.5, delay: 4.5 }),
        meteor({ startX: 0.5, startY: 0.88, length: 0.09, angleDegrees: -35, cycle: 8, delay: 2.5 }),
        meteor({ startX: 0.78, startY: 0.6, length: 0.12, angleDegrees: -35, cycle: 6, delay: 5.5 }),
        meteor({ startX: 1.0, startY: 0.8, length: 0.11, angleDegrees: -35, cycle: 7.5, delay: 3.8 }),
      ],
      // 满天星（第八轮加量）：100 颗三档星等（微 66/中 24/亮 10，
      // 大星亮小星暗）+ 银河带聚集（40% 星沿左上→右下斜带散布）+ 色温池
      // （白为主、冷蓝/暖白/淡紫少量）+ ~30% 星 CSS 闪烁（亮星多闪快闪）。
      nightSky: {
        tiers: {
          micro: { count: 66, sizeRange: [1, 1], opacityRange: [0.25, 0.5], glow: 'none', twinkleChance: 0.1, twinkleKind: 'twinkleSoft', twinkleRange: [5, 9] },
          mid: { count: 24, sizeRange: [1.5, 1.5], opacityRange: [0.5, 0.8], glow: 'soft', twinkleChance: 0.3, twinkleKind: 'twinkleSoft', twinkleRange: [3, 6] },
          bright: { count: 10, sizeRange: [2, 2.5], opacityRange: [0.85, 1], glow: 'glow', twinkleChance: 0.6, twinkleKind: 'twinkle', twinkleRange: [2, 4] },
        },
        band: { ratio: 0.4, center: [15, 55], spread: 18 },
        palette: [
          '#ffffff', '#ffffff', '#ffffff', '#ffffff', '#ffffff', '#ffffff', '#ffffff',
          '#ffffff', '#ffffff', '#ffffff', '#ffffff', '#ffffff', '#ffffff', '#ffffff',
          '#dbe4ff', '#dbe4ff', '#dbe4ff',
          '#fff4e0', '#fff4e0',
          '#e8dcff',
        ],
      },
    },
    baseAxis: 'vertical', // 下（地平线亮）→ 上（天顶深）
  }),
}

/**
 * 皮肤面层合成 alpha：皮肤底渐变均值色以该透明度叠在主题 --background 上后，
 * 与 --foreground 的 WCAG 对比度须 ≥0.35（见 spec.spec.ts 对比度契约）。
 * 0.85 下 9 皮肤 × 3 主题（:root/.dark/pink）全部达标。
 */
export const SURFACE_ALPHA = 0.85

/**
 * 合成流动速率（捕影 SkinBackdropPlanTests.flowRate 公式逐字移植）：
 * 5 秒合成变化速率 = Σ(公转弦位移 × 主色 alpha)，占面板比例。
 * 下限 0.02：人眼可感知（太低 = 打开后看不出在流 = 呆板）；
 * 上限 0.5：缓缓（太快太狂 = 廉价动感）。
 */
export function flowRate(s: SkinBackdropSpec, windowSeconds = 5): number {
  let sum = 0
  for (const b of s.blobs) {
    if (b.orbitPeriod <= 0) continue
    const theta = (2 * Math.PI * windowSeconds) / b.orbitPeriod
    const rMean = (b.orbitRadius.x + b.orbitRadius.y) / 2
    const displacement = 2 * rMean * Math.sin(theta / 2)
    sum += displacement * b.innerColor.a
  }
  return sum
}

/** 底渐变均值色：色标逐通道算术平均（对比度契约的「皮肤底色」）。 */
export function averageBaseColor(s: SkinBackdropSpec): SkinColor {
  const n = s.baseColors.length
  if (n === 0) return { r: 0, g: 0, b: 0, a: 1 }
  let r = 0
  let g = 0
  let b = 0
  let a = 0
  for (const col of s.baseColors) {
    r += col.r
    g += col.g
    b += col.b
    a += col.a
  }
  return { r: r / n, g: g / n, b: b / n, a: a / n }
}

/** 加权亮度（捕影丝带公式：0.299/0.587/0.114，输入 0...1 sRGB 分量）。 */
export function specLuminance(color: SkinColor): number {
  return color.r * 0.299 + color.g * 0.587 + color.b * 0.114
}
