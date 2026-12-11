/**
 * 皮肤渲染的纯计算层：把 SKIN_SPECS 规格换算成 CSS 值与 Web Animations API
 * 关键帧（1:1 对应捕影 FlowingGlassView 的 Core Animation 语言）。
 * 纯函数、零 DOM 依赖——单测直接断言关键帧几何（对齐捕影
 * test_engine_blobPath_isCircularOrbit 的「72 采样整圆轨道」契约）。
 */
import type {
  SkinBackdropSpec,
  SkinBlob,
  SkinColor,
  SkinFieldMask,
  SkinMeteorStreak,
  SkinNightSky,
  SkinNightTier,
  SkinRing,
  SkinStarField,
} from '@/skin/spec'

export interface SkinKeyframe {
  offset?: number
  transform?: string
  opacity?: number
  /** 网格滚动用 backgroundPosition。 */
  backgroundPosition?: string
  /** 网格亮度脉动用 filter。 */
  filter?: string
}

/** sRGB(0...1) → CSS rgba() 文本。 */
export function colorToCss(c: SkinColor): string {
  const to255 = (v: number): number => Math.round(Math.min(1, Math.max(0, v)) * 255)
  return `rgba(${to255(c.r)}, ${to255(c.g)}, ${to255(c.b)}, ${Number(c.a.toFixed(3))})`
}

/** 底渐变 CSS：diagonal 左下→右上；vertical 下→上（下亮上暗，meteor 夜空语义）。 */
export function baseGradientCss(spec: Pick<SkinBackdropSpec, 'baseColors' | 'baseAxis'>): string {
  const stops = spec.baseColors.map((c) => colorToCss(c)).join(', ')
  return spec.baseAxis === 'vertical' ? `linear-gradient(to top, ${stops})` : `linear-gradient(to top right, ${stops})`
}

/** field 渐隐遮罩：黑区 inner 起、inner+fade 止（相对半径 %）。 */
export function fieldMaskCss(mask: SkinFieldMask): string {
  const inner = Math.round(mask.inner * 100)
  const outer = Math.round((mask.inner + mask.fade) * 100)
  return `radial-gradient(closest-side, black ${inner}%, transparent ${outer}%)`
}

/** 上下暗角：五段色标自上而下。 */
export function vignetteCss(stops: SkinColor[]): string {
  return `linear-gradient(to bottom, ${stops.map((c) => colorToCss(c)).join(', ')})`
}

/** blob 径向渐变：inner → (mid @ midLocation) → 透明边缘。 */
export function blobGradientCss(b: SkinBlob): string {
  const mid = b.midColor
    ? `, ${colorToCss(b.midColor)} ${Math.round(b.midLocation * 100)}%`
    : ''
  return `radial-gradient(closest-side, ${colorToCss(b.innerColor)}${mid}, transparent 100%)`
}

/** 环带径向遮罩：maskStops 四段（透明起→黑→黑→透明止），映射到元素半径 0..1。 */
export function ringMaskCss(r: SkinRing): string {
  const [a, b, c, d] = r.maskStops
  // stops 以外半径为 1 归一（环容器直径 = outerRadius*2）。
  const norm = (v: number): number => Math.round((v / r.outerRadius) * 100)
  return `radial-gradient(closest-side, transparent ${norm(a)}%, black ${norm(b)}%, black ${norm(c)}%, transparent ${norm(d)}%)`
}

/** 网格装饰的 background-image（横竖两组 repeating 线）。 */
export function gridBackgroundCss(lineColor: SkinColor): string {
  const line = colorToCss(lineColor)
  return (
    `repeating-linear-gradient(0deg, ${line} 0px, ${line} 1px, transparent 1px, transparent 100%), ` +
    `repeating-linear-gradient(90deg, ${line} 0px, ${line} 1px, transparent 1px, transparent 100%)`
  )
}

/** 星等分层确定性散点（黄金比例二维低差异序列，输入相同输出必相同）。 */
export interface StarLayout {
  startX: number
  startY: number
  sizePx: number
  durationMs: number
  twinkleMs: number
  delayMs: number
  /** 穿越位移（px，按画布换算）。 */
  dxPx: number
  dyPx: number
  /** 基础透明度（视星等分层）。 */
  baseOpacity: number
}

export function starLayouts(field: SkinStarField, width: number, height: number): StarLayout[] {
  const out: StarLayout[] = []
  const [dMin, dMax] = field.durationRange
  const [sMin, sMax] = field.sizeRange
  for (let i = 0; i < field.count; i++) {
    // 黄金比例低差异散点：确定、均匀、不重合。
    const x = frac(i * 0.6180339887 + 0.07)
    const y = frac(i * 0.7548776662 + 0.31)
    const t = (i % 5) / 4 // 星等分层：5 档
    const sizePx = sMin + (sMax - sMin) * (t / 4 + 0.08)
    const durationMs = (dMin + (dMax - dMin) * frac(i * 0.4198)) * 1000
    out.push({
      startX: x,
      startY: y,
      sizePx: Math.round(sizePx * 100) / 100,
      durationMs: Math.round(durationMs),
      twinkleMs: 1800 + (i % 5) * 700,
      delayMs: -Math.round(frac(i * 0.271) * durationMs),
      dxPx: Math.round(field.travel.x * width),
      dyPx: Math.round(field.travel.y * height),
      baseOpacity: 0.45 + 0.55 * (t / 4),
    })
  }
  return out
}

const frac = (v: number): number => v - Math.floor(v)

/** 夜空星点视图（流星皮肤第六轮：百分比定位 + 内联 CSS 闪烁动画，零测量依赖）。 */
export interface NightStarView {
  /** 定位（0...100%）。 */
  leftPct: number
  topPct: number
  /** 尺寸（px）。 */
  sizePx: number
  /** 基础透明度（大星亮、小星暗；闪烁动画期间被关键帧接管）。 */
  opacity: number
  /** 色温池取样（白为主、蓝/暖/紫少量）。 */
  color: string
  /** box-shadow 辉光（none / soft / glow）。 */
  boxShadow: string
  /** 内联 CSS animation（'none' = 不闪）。 */
  animation: string
}

/**
 * 夜空星幕确定性生成（流星皮肤第六轮「星夜流心」）：
 * - 三档星等（微/中/亮）逐档连排，大小与亮度强相关；
 * - 银河带：band.ratio 比例的星聚在中心线 ±spread 斜带内，其余纯随机；
 * - 闪烁：按档位 twinkleChance 确定性取样，亮星 twinkle（缩放）、
 *   微/中星 twinkleSoft（仅透明度），时长/延迟取档位区间；
 * - 全部用黄金比例低差异序列模拟随机——同参必同出，可单测可复现。
 */
export function nightSkyLayouts(sky: SkinNightSky): NightStarView[] {
  const { tiers, band, palette } = sky
  const tierList: SkinNightTier[] = [tiers.micro, tiers.mid, tiers.bright]
  const total = tierList.reduce((sum, t) => sum + t.count, 0)
  const shadows: Record<SkinNightTier['glow'], string> = {
    none: 'none',
    soft: '0 0 2px rgba(255,255,255,0.4)',
    // 第八轮:亮星光晕扩成面状双层辉光(6px 核心 + 16px 外晕,视觉实体 ~24px)——
    // 点状星经 12px backdrop-blur 的 2D 高斯扩散(~100 倍面积)会被毛玻璃完全
    // 抹除;面状辉光透过后仍成柔光斑,左/右栏毛玻璃后「隐约透出」。
    glow: '0 0 6px rgba(255,255,255,0.9), 0 0 16px rgba(180,200,255,0.45)',
  }
  const out: NightStarView[] = []
  for (let i = 0; i < total; i++) {
    // 档位：前段微星、中段中星、尾段亮星（连排，测试可按区间断言）。
    let tier = tiers.micro
    let idx = i
    for (const t of tierList) {
      if (idx < t.count) {
        tier = t
        break
      }
      idx -= t.count
    }
    // 各维度独立乘子的低差异伪随机（避免同 i 各维度相关）。
    const uLeft = frac(i * 0.6180339887 + 0.13)
    const uTop = frac(i * 0.7548776662 + 0.37)
    const uBand = frac(i * 0.4198437565 + 0.71)
    const uFine = frac(i * 0.5698402909 + 0.29)
    const uTw = frac(i * 0.3248477925 + 0.61)
    const uDur = frac(i * 0.2360679775 + 0.83)
    const uColor = frac(i * 0.3819660113 + 0.47)

    let left = uLeft * 100
    let top = uTop * 100
    if (uBand < band.ratio) {
      // 银河带：中心线 top = a + b×left%，上下 ±spread 散布（钳到画布）。
      const centerTop = band.center[0] + (left / 100) * band.center[1]
      top = centerTop + (uFine - 0.5) * 2 * band.spread
      top = Math.max(0, Math.min(100, top))
    }

    const [sMin, sMax] = tier.sizeRange
    const sizePx = Math.round((sMin + (sMax - sMin) * uFine) * 100) / 100
    const [oMin, oMax] = tier.opacityRange
    const opacity = Math.round((oMin + (oMax - oMin) * uFine) * 1000) / 1000
    const color = palette[Math.min(palette.length - 1, Math.floor(uColor * palette.length))]

    let animation = 'none'
    if (uTw < tier.twinkleChance) {
      const [tMin, tMax] = tier.twinkleRange
      const dur = Math.round((tMin + (tMax - tMin) * uDur) * 100) / 100
      const delay = Math.round(uFine * 400) / 100
      animation = `${tier.twinkleKind} ${dur}s ease-in-out ${delay}s infinite`
    }
    out.push({
      leftPct: Math.round(left * 1000) / 1000,
      topPct: Math.round(top * 1000) / 1000,
      sizePx,
      opacity,
      color,
      boxShadow: shadows[tier.glow],
      animation,
    })
  }
  return out
}

/**
 * blob 公转轨道关键帧：72 采样整圆（首尾闭合），覆盖全圆、永不回头——
 * 捕影 blobPath 契约的逐字移植。返回 null = 静驻（无公转）。
 */
export function blobOrbitKeyframes(b: SkinBlob, width: number, height: number): SkinKeyframe[] | null {
  if (b.orbitPeriod <= 0 || (b.orbitRadius.x === 0 && b.orbitRadius.y === 0)) return null
  const cx = b.center.x * width
  const cy = (1 - b.center.y) * height // 规格 y 向上，CSS y 向下
  const rx = b.orbitRadius.x * width
  const ry = b.orbitRadius.y * height
  const samples = 72
  const kfs: SkinKeyframe[] = []
  for (let i = 0; i <= samples; i++) {
    const t = i / samples
    const theta = b.orbitPhase + (b.orbitDirection >= 0 ? 1 : -1) * 2 * Math.PI * t
    const x = cx + rx * Math.cos(theta)
    // CSS y 向下:取 +sin 让正向公转的下半程视觉向下流(用户契约)。
    const y = cy + ry * Math.sin(theta)
    kfs.push({ offset: t, transform: `translate(${round2(x)}px, ${round2(y)}px)` })
  }
  return kfs
}

/**
 * blob 呼吸关键帧：缩放 + 摇摆旋转 + 透明度共用同一周期与相位
 * （Swift SkinBlob 单 period/phase 驱动三元组的语义）。
 */
export function blobBreathKeyframes(b: SkinBlob): SkinKeyframe[] {
  const amp = b.rotationAmplitude
  return [
    {
      offset: 0,
      transform: `scale(${b.fromScale}) rotate(${round2(-amp)}rad)`,
      opacity: b.opacityRange[0],
    },
    {
      offset: 1,
      transform: `scale(${b.toScale}) rotate(${round2(amp)}rad)`,
      opacity: b.opacityRange[1],
    },
  ]
}

/** 静态 t=0 帧的 blob 状态（缩略图/减弱动态/不支持 WAAPI 的兜底）。 */
export function blobStaticPose(b: SkinBlob, width: number, height: number): { x: number; y: number; scale: number; opacity: number } {
  const cx = b.center.x * width
  const cy = (1 - b.center.y) * height
  const rx = b.orbitRadius.x * width
  const ry = b.orbitRadius.y * height
  return {
    x: cx + rx * Math.cos(b.orbitPhase),
    y: cy + ry * Math.sin(b.orbitPhase),
    scale: b.fromScale,
    opacity: b.opacityRange[0],
  }
}

/** 彩环 morph 关键帧：规格点位均匀分布，起始角叠加（alternate 往返由调用方声明）。 */
export function ringMorphKeyframes(r: SkinRing, width: number, height: number): SkinKeyframe[] {
  const n = r.rotationDegrees.length
  const kfs: SkinKeyframe[] = []
  for (let i = 0; i < n; i++) {
    const deg = r.startAngleDegrees + r.rotationDegrees[i]
    const tx = r.translations[i].x * width
    const ty = r.translations[i].y * height
    kfs.push({
      offset: n === 1 ? 0 : i / (n - 1),
      transform: `rotate(${round2(deg)}deg) scale(${r.scaleX[i]}, ${r.scaleY[i]}) translate(${round2(tx)}px, ${round2(ty)}px)`,
    })
  }
  return kfs
}

/**
 * 流星飞行关键帧：整循环内仅 flightStart..flightEnd 窗口可见（快速淡入淡出），
 * 位移沿 angleDegrees 前进 length*画布宽。
 */
export function meteorFlightKeyframes(m: SkinMeteorStreak, width: number, height: number): SkinKeyframe[] {
  const rad = (m.angleDegrees * Math.PI) / 180
  const dist = m.length * width
  const startX = m.startX * width
  const startY = (1 - m.startY) * height
  const dx = Math.cos(rad) * dist
  // CSS y 向下:取 -sin 让流星向下坠落(用户契约:流光向下)。
  const dy = -Math.sin(rad) * dist
  const at = (o: number, opacity: number): SkinKeyframe => {
    const p = Math.min(1, Math.max(0, (o - m.flightStart) / Math.max(1e-6, m.flightEnd - m.flightStart)))
    return {
      offset: o,
      transform: `translate(${round2(startX + dx * p)}px, ${round2(startY + dy * p)}px)`,
      opacity,
    }
  }
  const s = m.flightStart
  const e = m.flightEnd
  const w = e - s
  return [
    { offset: 0, transform: `translate(${round2(startX)}px, ${round2(startY)}px)`, opacity: 0 },
    at(Math.max(0, s - 0.004), 0),
    at(s + w * 0.15, 1),
    at(s + w * 0.7, 1),
    at(e, 0),
    { offset: 1, transform: `translate(${round2(startX + dx)}px, ${round2(startY + dy)}px)`, opacity: 0 },
  ]
}

/** 星尘穿越关键帧：单向匀速（起终点在画布外延）+ 闪烁叠加。 */
export function starFlightKeyframes(s: StarLayout, width: number, height: number): SkinKeyframe[] {
  const samples = 24
  const kfs: SkinKeyframe[] = []
  for (let i = 0; i <= samples; i++) {
    const t = i / samples
    const x = s.startX * width + s.dxPx * t
    const y = s.startY * height + s.dyPx * t
    const tw = 0.65 + 0.35 * Math.sin(t * Math.PI * 6)
    kfs.push({
      offset: t,
      transform: `translate(${round2(x)}px, ${round2(y)}px)`,
      opacity: Math.round(s.baseOpacity * tw * 1000) / 1000,
    })
  }
  return kfs
}

/** 调色板轮换（幻彩流光）：第 index 套在 slot 秒槽位可见，0.5s 交叉在槽位起点完成淡入、终点开始淡出。 */
export function paletteCycleKeyframes(index: number, count: number, slotSeconds: number): SkinKeyframe[] {
  const total = count * slotSeconds
  const fade = 0.5
  const at = (sec: number): number => Math.min(1, Math.max(0, sec / total))
  const start = index * slotSeconds
  const end = start + slotSeconds
  const o = (v: number): number => Math.round(v * 10000) / 10000
  const kfs: SkinKeyframe[] = []
  // 周期头：index 0 的淡入跨上一次周期末尾（-fade → 0），其余套在头尾保持透明。
  kfs.push({ offset: 0, opacity: start - fade <= 0 ? 1 : 0 })
  if (start - fade > 0) kfs.push({ offset: o(at(start - fade)), opacity: 0 })
  kfs.push({ offset: o(at(start)), opacity: 1 })
  kfs.push({ offset: o(at(end)), opacity: 1 })
  // 淡出：末套的 end+fade 越界周期 → 在 offset 1 收于 0（把画面交给 index 0 的回绕淡入）。
  if (end + fade < total) kfs.push({ offset: o(at(end + fade)), opacity: 0 })
  if (start - fade <= 0) {
    // index 0：周期末尾 0.5s 重新淡入（回绕交叉）。
    if (total - fade > 0) kfs.push({ offset: o(at(total - fade)), opacity: 0 })
    kfs.push({ offset: 1, opacity: 1 })
  } else {
    kfs.push({ offset: 1, opacity: 0 })
  }
  return kfs.sort((a, b) => (a.offset ?? 0) - (b.offset ?? 0))
}

const round2 = (v: number): number => Math.round(v * 10000) / 10000
