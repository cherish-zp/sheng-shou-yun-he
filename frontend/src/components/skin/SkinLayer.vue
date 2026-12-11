<script setup lang="ts">
/**
 * 单皮肤层树渲染器（捕影 FlowingGlassView.rebuild 的 Web 等价）：
 * 底渐变 → blob（公转锚点 > 压扁 > 呼吸 > 径向渐变体）→ conic 彩环 →
 * 装饰（网格/星尘/流星）→ 调色板轮换组（幻彩流光）→ 暗角。
 * 动画全部走 Web Animations API（Core Animation 的浏览器等价物）：
 * 72 采样轨道关键帧、负 delay 表达「已在途中」、alternate 呼吸；
 * 运行环境不支持 WAAPI（jsdom）或 static 时按 t=0 位相静置。
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { SkinBackdropSpec, SkinBlob } from '@/skin/spec'
import {
  baseGradientCss,
  blobBreathKeyframes,
  blobGradientCss,
  blobOrbitKeyframes,
  blobStaticPose,
  colorToCss,
  fieldMaskCss,
  gridBackgroundCss,
  meteorFlightKeyframes,
  nightSkyLayouts,
  paletteCycleKeyframes,
  ringMaskCss,
  ringMorphKeyframes,
  starFlightKeyframes,
  starLayouts,
  vignetteCss,
  type SkinKeyframe,
} from './skinKeyframes'

const props = defineProps<{ spec: SkinBackdropSpec; static?: boolean }>()

const rootRef = ref<HTMLElement | null>(null)
const size = ref({ w: 0, h: 0 })

let anims: Animation[] = []
let observer: ResizeObserver | null = null
let paused = false

const supportsWAAPI = (): boolean =>
  typeof Element !== 'undefined' && typeof Element.prototype.animate === 'function'

const run = (el: Element, kfs: SkinKeyframe[], opts: { duration: number; delay?: number; alternate?: boolean; easing?: string }): void => {
  if (kfs.length === 0) return
  const frames = kfs.map((k) => {
    const frame: Record<string, string | number> = {}
    if (k.transform !== undefined) frame.transform = k.transform
    if (k.opacity !== undefined) frame.opacity = k.opacity
    if (k.backgroundPosition !== undefined) frame.backgroundPosition = k.backgroundPosition
    if (k.filter !== undefined) frame.filter = k.filter
    return frame
  })
  const anim = el.animate(frames, {
    duration: Math.max(1, opts.duration * 1000),
    delay: Math.round((opts.delay ?? 0) * -1000),
    iterations: Infinity,
    easing: opts.easing ?? 'linear',
    direction: opts.alternate ? 'alternate' : 'normal',
    fill: 'both',
  })
  if (paused) anim.pause()
  anims.push(anim)
}

const measure = (): void => {
  const el = rootRef.value
  if (!el) return
  const rect = el.getBoundingClientRect()
  size.value = { w: rect.width, h: rect.height }
}

const teardown = (): void => {
  for (const a of anims) a.cancel()
  anims = []
}

const rebuild = (): void => {
  teardown()
  measure()
  if (props.static || !supportsWAAPI()) return
  startAnimations()
}

onMounted(() => {
  measure()
  if (typeof ResizeObserver === 'function') {
    observer = new ResizeObserver(() => rebuild())
    if (rootRef.value) observer.observe(rootRef.value)
  }
  rebuild()
})

onBeforeUnmount(() => {
  observer?.disconnect()
  teardown()
})

watch(
  () => props.static,
  () => rebuild(),
)

const startAnimations = (): void => {
  const { w, h } = size.value
  if (w <= 0 || h <= 0) return
  const spec = props.spec
  const root = rootRef.value
  if (!root) return

  // 底色流动（丝带）：第二层底渐变缓慢交叉（alternate 往返）。
  if (spec.baseColorShift) {
    const el = root.querySelector<HTMLElement>('[data-test="skin-base-shift"]')
    if (el) {
      run(
        el,
        [
          { offset: 0, opacity: 0 },
          { offset: 1, opacity: 1 },
        ],
        { duration: spec.baseColorShift.period, alternate: true, easing: 'ease-in-out' },
      )
    }
  }

  // blob：公转（锚点，linear 永续）+ 呼吸（缩放/摇摆/透明度同周期 alternate）。
  // 幻彩流光的流光团会出现在每个调色板组里（querySelectorAll 全部挂动画）。
  spec.blobs.forEach((b, i) => {
    const orbit = blobOrbitKeyframes(b, w, h)
    if (orbit) {
      for (const anchor of Array.from(root.querySelectorAll<HTMLElement>(`[data-anchor-idx="${i}"]`))) {
        run(anchor, orbit, { duration: b.orbitPeriod })
      }
    }
    const breathKfs = blobBreathKeyframes(b)
    for (const breath of Array.from(root.querySelectorAll<HTMLElement>(`[data-breath-idx="${i}"]`))) {
      run(breath, breathKfs, { duration: b.period, delay: b.phase, alternate: true, easing: 'ease-in-out' })
    }
  })

  // 彩环 morph（alternate 往返 + 负 delay 相位）。
  spec.rings.forEach((r, i) => {
    const el = root.querySelector<HTMLElement>(`[data-ring-idx="${i}"]`)
    if (el) run(el, ringMorphKeyframes(r, w, h), { duration: r.period, delay: r.phase, alternate: true, easing: 'ease-in-out' })
  })

  // 调色板轮换（幻彩流光：6 套 × 8s，0.5s 交叉）。
  if (spec.rotatingPalettes) {
    spec.rotatingPalettes.forEach((_, p) => {
      const el = root.querySelector<HTMLElement>(`[data-palette-idx="${p}"]`)
      if (el) run(el, paletteCycleKeyframes(p, spec.rotatingPalettes!.length, 8), { duration: spec.rotatingPalettes!.length * 8 })
    })
  }

  // 装饰层动画。
  if (spec.decoration.kind === 'grid') {
    const el = root.querySelector<HTMLElement>('[data-test="skin-grid"]')
    if (el) {
      const sw = spec.decoration.spacing * w
      const sh = spec.decoration.spacing * h
      run(
        el,
        [
          { offset: 0, backgroundPosition: '0px 0px' },
          { offset: 1, backgroundPosition: `${Math.round(sw * 100) / 100}px ${Math.round(sh * 100) / 100}px` },
        ],
        { duration: spec.decoration.scrollPeriod },
      )
      run(
        el,
        [
          { offset: 0, filter: 'brightness(1)' },
          { offset: 1, filter: 'brightness(1.3)' },
        ],
        { duration: 6, alternate: true, easing: 'ease-in-out' },
      )
    }
  }
  if (spec.decoration.kind === 'stars') {
    starLayouts(spec.decoration.field, w, h).forEach((s, i) => {
      const el = root.querySelector<HTMLElement>(`[data-star-idx="${i}"]`)
      if (!el) return
      run(el, starFlightKeyframes(s, w, h), { duration: s.durationMs / 1000, delay: s.delayMs / 1000 })
    })
  }
  if (spec.decoration.kind === 'meteors' && spec.decoration.cssAnimation !== true) {
    spec.decoration.streaks.forEach((m, i) => {
      const el = root.querySelector<HTMLElement>(`[data-meteor-idx="${i}"]`)
      if (!el) return
      const kfs = meteorFlightKeyframes(m, w, h).map((k) => ({
        ...k,
        // streak 轴向对齐位移方向:位移 dy=-sin(angle)(向下),移动角 = -angle,
        // 故 rotate 取 -angleDegrees,使亮头朝下、尾迹拖在上方(向下坠落观感)。
        transform: `${k.transform} rotate(${-m.angleDegrees}deg)`,
      }))
      run(el, kfs, { duration: m.cycle, delay: m.delay })
    })
  }
}

// 供宿主控制（不可见暂停 / 悬停涌动）。
const setPaused = (p: boolean): void => {
  paused = p
  for (const a of anims) {
    if (p) a.pause()
    else a.play()
  }
}
const setRate = (rate: number): void => {
  for (const a of anims) a.updatePlaybackRate?.(rate)
}
defineExpose({ setPaused, setRate })

// —— 模板数据 ——

const maxDim = computed(() => Math.max(size.value.w, size.value.h))

interface BlobView {
  /** spec.blobs 原始下标（动画挂点查询用）。 */
  orig: number
  size: number
  gradient: string
  blendScreen: boolean
  squash: number
  pose: { x: number; y: number; scale: number; opacity: number }
}

const blobView = (b: SkinBlob, orig: number): BlobView => ({
  orig,
  size: b.radius * 2 * maxDim.value,
  gradient: blobGradientCss(b),
  blendScreen: b.blendScreen,
  squash: b.squash,
  pose: blobStaticPose(b, size.value.w, size.value.h),
})

// 幻彩流光：流光团由调色板组渲染，不再重复进 base/field。
const plainBlobs = computed(() =>
  props.spec.blobs.filter((b) => !b.inField && !(props.spec.rotatingPalettes && b.isFlow)),
)
const fieldBlobsSpec = computed(() =>
  props.spec.rotatingPalettes ? [] : props.spec.blobs.filter((b) => b.inField),
)

const baseBlobs = computed(() => plainBlobs.value.map((b) => blobView(b, props.spec.blobs.indexOf(b))))
const fieldBlobs = computed(() => fieldBlobsSpec.value.map((b) => blobView(b, props.spec.blobs.indexOf(b))))

const fieldMaskStyle = computed(() => {
  if (!props.spec.fieldMask) return undefined
  const css = fieldMaskCss(props.spec.fieldMask)
  return { maskImage: css, WebkitMaskImage: css }
})

const ringViews = computed(() =>
  props.spec.rings.map((r, i) => {
    const d = r.outerRadius * 2 * maxDim.value
    const css = ringMaskCss(r)
    return {
      idx: i,
      d,
      bg: `conic-gradient(${r.conicColors.map((c) => colorToCss(c)).join(', ')})`,
      maskCss: css,
      alpha: r.alpha,
      blendScreen: r.blendScreen,
      pose: ringMorphKeyframes(r, size.value.w, size.value.h)[0]?.transform ?? '',
    }
  }),
)

// 夜空星幕（流星皮肤第六轮）：三档星等 + 银河带 + 色温池，百分比定位 +
// 内联 CSS 闪烁（twinkle/twinkleSoft），不依赖画布测量、不走 WAAPI。
const nightStars = computed(() => {
  if (props.spec.decoration.kind !== 'meteors') return []
  return props.spec.decoration.nightSky ? nightSkyLayouts(props.spec.decoration.nightSky) : []
})

// 星尘（stardust 皮肤）保持 WAAPI 穿越语义。
const stars = computed(() => {
  if (props.spec.decoration.kind !== 'stars') return []
  const field = props.spec.decoration.field
  return starLayouts(field, size.value.w, size.value.h).map((s, i) => ({
    idx: i,
    size: s.sizePx,
    x: s.startX * size.value.w,
    y: s.startY * size.value.h,
    color: colorToCss(field.color),
    glow: colorToCss(field.glowColor),
  }))
})

const meteors = computed(() => {
  if (props.spec.decoration.kind !== 'meteors') return []
  const css = props.spec.decoration.cssAnimation === true
  return props.spec.decoration.streaks.map((m, i) => {
    const x = m.startX * size.value.w
    const y = (1 - m.startY) * size.value.h
    return {
      idx: i,
      css,
      len: m.length * size.value.w,
      // CSS 模式：百分比定位（零测量依赖）+ 内联 meteor-fall 动画（错峰时长/延迟）。
      leftPct: Math.round(m.startX * 1000) / 10,
      topPct: Math.round((1 - m.startY) * 1000) / 10,
      anim: `meteor-fall ${m.cycle}s linear ${m.delay}s infinite`,
      // 第八轮：飞程按视口宽换算（-35° 斜向左下，tan35°≈0.700）——固定
      // -700px 在宽窗飞不完全程；CSS 变量下发到元素，keyframes 内消费。
      dxPx: Math.round(-0.92 * size.value.w * 100) / 100,
      dyPx: Math.round(0.644 * size.value.w * 100) / 100,
      x,
      y,
      angle: -m.angleDegrees,
      pose: `translate(${Math.round(x * 100) / 100}px, ${Math.round(y * 100) / 100}px) rotate(${-m.angleDegrees}deg)`,
    }
  })
})

const paletteGroups = computed(() => {
  const palettes = props.spec.rotatingPalettes
  if (!palettes) return null
  const flows = props.spec.blobs.filter((b) => b.isFlow)
  return palettes.map((colors, p) => ({
    idx: p,
    dim: p === 0 ? undefined : '0',
    blobs: flows.map((b, i) => blobView({ ...b, innerColor: colors[i % colors.length] }, props.spec.blobs.indexOf(b))),
  }))
})

const hasPalettes = computed(() => paletteGroups.value !== null)
</script>

<template>
  <div ref="rootRef" class="skin-layer absolute inset-0 overflow-hidden">
    <!-- 底渐变（+ 丝带底色流动层） -->
    <div class="absolute inset-0" data-test="skin-base" :style="{ background: baseGradientCss(spec) }"></div>
    <div
      v-if="spec.baseColorShift"
      data-test="skin-base-shift"
      class="absolute inset-0"
      :style="{ background: baseGradientCss({ baseColors: spec.baseColorShift.toColors, baseAxis: spec.baseAxis }) }"
    ></div>

    <!-- 光斑：公转锚点 > 压扁 > 呼吸 > 径向渐变体 -->
    <template v-for="b in baseBlobs" :key="`b${b.orig}`">
      <div
        :data-anchor-idx="b.orig"
        data-test="skin-blob-anchor"
        class="absolute left-0 top-0 will-change-transform"
        :style="size.w > 0 ? { transform: `translate(${b.pose.x}px, ${b.pose.y}px)` } : undefined"
      >
        <div :style="{ transform: `scaleY(${b.squash})` }">
          <div
            :data-breath-idx="b.orig"
            class="will-change-transform"
            :style="size.w === 0 ? { transform: `scale(${b.pose.scale})`, opacity: b.pose.opacity } : { opacity: b.pose.opacity }"
          >
            <div
              data-test="skin-blob"
              class="rounded-full will-change-transform"
              :style="{
                width: `${b.size}px`,
                height: `${b.size}px`,
                marginLeft: `${-b.size / 2}px`,
                marginTop: `${-b.size / 2}px`,
                background: b.gradient,
                mixBlendMode: b.blendScreen ? 'screen' : undefined,
              }"
            ></div>
          </div>
        </div>
      </div>
    </template>

    <!-- field 渐隐遮罩容器（边缘消融） -->
    <div v-if="fieldMaskStyle && fieldBlobs.length" data-test="skin-field" class="absolute inset-0" :style="fieldMaskStyle">
      <template v-for="b in fieldBlobs" :key="`f${b.orig}`">
        <div
          :data-anchor-idx="b.orig"
          data-test="skin-blob-anchor"
          class="absolute left-0 top-0 will-change-transform"
          :style="size.w > 0 ? { transform: `translate(${b.pose.x}px, ${b.pose.y}px)` } : undefined"
        >
          <div :style="{ transform: `scaleY(${b.squash})` }">
            <div
              :data-breath-idx="b.orig"
              class="will-change-transform"
              :style="size.w === 0 ? { transform: `scale(${b.pose.scale})`, opacity: b.pose.opacity } : { opacity: b.pose.opacity }"
            >
              <div
                data-test="skin-blob"
                class="rounded-full will-change-transform"
                :style="{
                  width: `${b.size}px`,
                  height: `${b.size}px`,
                  marginLeft: `${-b.size / 2}px`,
                  marginTop: `${-b.size / 2}px`,
                  background: b.gradient,
                  mixBlendMode: b.blendScreen ? 'screen' : undefined,
                }"
              ></div>
            </div>
          </div>
        </div>
      </template>
    </div>

    <!-- conic 彩环 -->
    <div
      v-for="r in ringViews"
      :key="`r${r.idx}`"
      :data-ring-idx="r.idx"
      data-test="skin-ring"
      class="absolute left-1/2 top-1/2 will-change-transform"
      :style="{
        width: `${r.d}px`,
        height: `${r.d}px`,
        marginLeft: `${-r.d / 2}px`,
        marginTop: `${-r.d / 2}px`,
        background: r.bg,
        opacity: r.alpha,
        maskImage: r.maskCss,
        WebkitMaskImage: r.maskCss,
        mixBlendMode: r.blendScreen ? 'screen' : undefined,
        transform: size.w > 0 ? r.pose : undefined,
      }"
    ></div>

    <!-- 调色板轮换组（幻彩流光：仅流光团按套着色，field 遮罩同源） -->
    <template v-if="hasPalettes">
      <div
        v-for="g in paletteGroups"
        :key="`p${g!.idx}`"
        :data-palette-idx="g!.idx"
        class="absolute inset-0"
        :style="{ ...fieldMaskStyle, opacity: g!.dim }"
      >
        <div
          v-for="b in g!.blobs"
          :key="`pb${b.orig}`"
          :data-anchor-idx="b.orig"
          class="absolute left-0 top-0 will-change-transform"
          :style="size.w > 0 ? { transform: `translate(${b.pose.x}px, ${b.pose.y}px)` } : undefined"
        >
          <div :style="{ transform: `scaleY(${b.squash})` }">
            <div
              :data-breath-idx="b.orig"
              class="will-change-transform"
              :style="size.w === 0 ? { transform: `scale(${b.pose.scale})`, opacity: b.pose.opacity } : { opacity: b.pose.opacity }"
            >
              <div
                data-test="skin-blob"
                class="rounded-full will-change-transform"
                :style="{
                  width: `${b.size}px`,
                  height: `${b.size}px`,
                  marginLeft: `${-b.size / 2}px`,
                  marginTop: `${-b.size / 2}px`,
                  background: b.gradient,
                  mixBlendMode: b.blendScreen ? 'screen' : undefined,
                }"
              ></div>
            </div>
          </div>
        </div>
      </div>
    </template>

    <!-- 装饰：网格（匀速平移一个间距无缝回绕，动画挂载时注入） -->
    <div
      v-if="spec.decoration.kind === 'grid'"
      data-test="skin-grid"
      class="absolute inset-0"
      :style="{ backgroundImage: gridBackgroundCss(spec.decoration.lineColor), backgroundSize: `${spec.decoration.spacing * 100}% ${spec.decoration.spacing * 100}%` }"
    ></div>

    <!-- 装饰：夜空星幕（流星皮肤第六轮：90 颗三档星等 + 银河带 + CSS 闪烁） -->
    <template v-if="nightStars.length > 0">
      <span
        v-for="(s, i) in nightStars"
        :key="`n${i}`"
        data-test="skin-star"
        class="night-star absolute rounded-full will-change-[opacity,transform]"
        :style="{
          left: `${s.leftPct}%`,
          top: `${s.topPct}%`,
          width: `${s.sizePx}px`,
          height: `${s.sizePx}px`,
          background: s.color,
          opacity: s.opacity,
          boxShadow: s.boxShadow === 'none' ? undefined : s.boxShadow,
          animation: s.animation === 'none' ? undefined : s.animation,
        }"
      ></span>
    </template>

    <!-- 装饰：星尘（单向匀速穿越，起终点在画布外） -->
    <template v-if="spec.decoration.kind === 'stars'">
      <div
        v-for="s in stars"
        :key="`s${s.idx}`"
        :data-star-idx="s.idx"
        data-test="skin-star"
        class="absolute left-0 top-0 rounded-full"
        :style="{
          width: `${s.size}px`,
          height: `${s.size}px`,
          background: s.color,
          boxShadow: `0 0 4px 1px ${s.glow}`,
          transform: `translate(${s.x}px, ${s.y}px)`,
        }"
      ></div>
    </template>

    <!-- 装饰：地平线光晕（流星皮肤第六轮：贯穿整窗底部的径向光晕 + 呼吸） -->
    <div v-if="spec.decoration.kind === 'meteors' && spec.decoration.horizonGlow" class="skin-horizon-glow" data-test="skin-horizon-glow"></div>

    <!-- 装饰：流星。CSS 模式（流星皮肤第六轮）：纯 CSS keyframes——右上→左下
         （-35°）拖尾渐隐、错峰此起彼伏，WKWebView 实测可见的画法；其余皮肤
         走 WAAPI（px 位相 + run() 挂关键帧）。 -->
    <template v-if="spec.decoration.kind === 'meteors'">
      <div
        v-for="m in meteors"
        :key="`m${m.idx}`"
        :data-meteor-idx="m.idx"
        data-test="skin-meteor"
        class="skin-meteor-css absolute"
        :style="m.css
          ? { left: `${m.leftPct}%`, top: `${m.topPct}%`, width: `${m.len}px`, animation: m.anim, '--meteor-dx': `${m.dxPx}px`, '--meteor-dy': `${m.dyPx}px` }
          : { width: `${m.len}px`, transformOrigin: '0 0', transform: m.pose }"
      ></div>
    </template>

    <!-- 上下暗角 -->
    <div v-if="spec.vignette" data-test="skin-vignette" class="absolute inset-0" :style="{ background: vignetteCss(spec.vignette) }"></div>
  </div>
</template>

<style>
/* 夜空星幕（流星皮肤第六轮）：闪烁动画只动 opacity/transform（合成器加速）。
   亮星 twinkle 带缩放，微/中星 twinkleSoft 仅透明度——错开节奏防同步晃眼。 */
.night-star {
  pointer-events: none;
}
@keyframes twinkle {
  0%,
  100% {
    opacity: 0.2;
    transform: scale(0.85);
  }
  50% {
    opacity: 1;
    transform: scale(1.15);
  }
}
@keyframes twinkleSoft {
  0%,
  100% {
    opacity: 0.35;
  }
  50% {
    opacity: 0.9;
  }
}

/* 流星（CSS 模式）：头亮尾暗拖尾渐变 + 双层辉光，右上→左下（-35°）。
   飞程经 --meteor-dx/dy 按视口宽内联下发（第八轮：宽窗也能从右栏飞到
   左栏，固定 -700px 在 >1500px 窗口飞不完全程）；只动 transform/opacity
   不重排；时长/延迟由 streaks 内联（错峰此起彼伏）。WAAPI 模式复用底样式，
   仅 transform-origin 被内联 0 0 覆盖。 */
.skin-meteor-css {
  position: absolute;
  height: 2px;
  border-radius: 2px;
  background: linear-gradient(
    90deg,
    rgb(255 255 255 / 0) 0%,
    rgb(200 215 255 / 0.2) 30%,
    rgb(230 240 255 / 0.6) 65%,
    rgb(255 255 255 / 1) 100%
  );
  box-shadow:
    0 0 6px rgb(180 200 255 / 0.7),
    0 0 14px rgb(140 170 255 / 0.35);
  transform-origin: right center;
  opacity: 0;
  will-change: transform, opacity;
  pointer-events: none;
}
@keyframes meteor-fall {
  0% {
    opacity: 0;
    transform: translate(0, 0) rotate(-35deg);
  }
  10% {
    opacity: 1;
  }
  75% {
    opacity: 1;
  }
  100% {
    opacity: 0;
    transform: translate(var(--meteor-dx, -700px), var(--meteor-dy, 490px)) rotate(-35deg);
  }
}

/* 地平线光晕：贯穿整窗底部的径向光晕（ellipse 收拢成光源），
   blur 羽化 + 18s 呼吸；只动 opacity 不重排。第八轮：max-width 解除
   1600px 上限——宽屏窗口光晕同样从左到右贯穿，不被收窄。 */
.skin-horizon-glow {
  position: absolute;
  left: 50%;
  bottom: -200px;
  transform: translateX(-50%);
  width: 100%;
  height: 400px;
  background: radial-gradient(
    ellipse 45% 60% at 50% 100%,
    rgb(170 190 255 / 0.45) 0%,
    rgb(150 170 255 / 0.25) 30%,
    rgb(130 150 255 / 0.1) 55%,
    transparent 75%
  );
  filter: blur(40px);
  animation: horizon-breath 18s ease-in-out infinite;
  pointer-events: none;
}
@keyframes horizon-breath {
  0%,
  100% {
    opacity: 0.75;
  }
  50% {
    opacity: 1;
  }
}
</style>
