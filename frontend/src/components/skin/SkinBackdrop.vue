<script setup lang="ts">
/**
 * 皮肤背景渲染器（捕影 FlowingGlassView 宿主语义的 Web 等价）：
 * - 换肤交叉过渡：旧层 0.35s 淡出后移除、新层 0.25s 淡入，禁止瞬切；
 * - 页面隐藏即暂停（visibilitychange），恢复即续播（相位不丢）；
 * - prefers-reduced-motion → 静态渲染（t=0 位相）；
 * - 悬停涌动：指针掠过加速 1.6 倍，0.9s 无动作回落（0.25s 节流可重入）；
 *   经 updatePlaybackRate 保相位变速，等价捕影 container.speed。
 * props.static 为设置页缩略模式：t=0 帧、无动画、无行为监听。
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { DEFAULT_SKIN } from '@/skin/catalog'
import { SKIN_SPECS } from '@/skin/spec'
import SkinLayer from './SkinLayer.vue'

const props = defineProps<{ skin: string; static?: boolean }>()

// —— 换肤交叉过渡 ——

interface Layer {
  key: number
  skinId: string
  leaving: boolean
}
let seq = 0
const layers = ref<Layer[]>([{ key: ++seq, skinId: props.skin, leaving: false }])
let removeTimer: ReturnType<typeof setTimeout> | null = null

watch(
  () => props.skin,
  (next, prev) => {
    if (!prev || next === prev) return
    if (props.static) {
      layers.value = [{ key: ++seq, skinId: next, leaving: false }]
      return
    }
    const kept = layers.value.filter((l) => !l.leaving).map((l) => ({ ...l, leaving: true }))
    const leavingKeys = kept.filter((l) => l.leaving).map((l) => l.key)
    layers.value = [...kept, { key: ++seq, skinId: next, leaving: false }]
    if (removeTimer) clearTimeout(removeTimer)
    removeTimer = setTimeout(() => {
      layers.value = layers.value.filter((l) => !leavingKeys.includes(l.key))
    }, 360)
  },
  { immediate: false },
)

onMounted(() => {
  document.addEventListener('visibilitychange', onVisibility)
  // 涌动监听挂 document（对齐捕影的 App 级本地事件监视器）：背景层在内容
  // 之下，根元素几乎收不到鼠标；document 级才能在指针掠过任意界面时涌动。
  document.addEventListener('mousemove', onMouseMove)
  const mq = typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-reduced-motion: reduce)') : null
  if (mq) {
    reduced.value = mq.matches
    mq.addEventListener?.('change', onReduceChange)
    reduceMq = mq
  }
})

onBeforeUnmount(() => {
  document.removeEventListener('visibilitychange', onVisibility)
  document.removeEventListener('mousemove', onMouseMove)
  reduceMq?.removeEventListener?.('change', onReduceChange)
  if (removeTimer) clearTimeout(removeTimer)
  if (surgeTimer) clearTimeout(surgeTimer)
})

// —— 行为：暂停 / 减弱动态 / 悬停涌动 ——

const hidden = ref(false)
const reduced = ref(false)
let reduceMq: MediaQueryList | null = null

const isStatic = computed(() => props.static === true || reduced.value)
const paused = computed(() => hidden.value && !isStatic.value)

function onVisibility(): void {
  hidden.value = document.hidden
}
function onReduceChange(e: MediaQueryListEvent): void {
  reduced.value = e.matches
}

// 涌动经 updatePlaybackRate 保相位变速；CSS 变量供纯 CSS 动画同步（兜底）。
const surge = ref(false)
let surgeTimer: ReturnType<typeof setTimeout> | null = null
let lastSurgeAt = 0

function onMouseMove(): void {
  if (isStatic.value) return
  const now = Date.now()
  if (now - lastSurgeAt < 250) return // 节流：0.25s 内重入忽略
  lastSurgeAt = now
  surge.value = true
  applyRate(1.6)
  if (surgeTimer) clearTimeout(surgeTimer)
  surgeTimer = setTimeout(() => {
    surge.value = false
    applyRate(1)
  }, 900)
}

const layerRefs = ref<InstanceType<typeof SkinLayer>[]>([])

function applyRate(rate: number): void {
  for (const l of layerRefs.value) l?.setRate?.(rate)
}

watch(paused, (p) => {
  for (const l of layerRefs.value) l?.setPaused?.(p)
})

const specFor = (id: string) => SKIN_SPECS[id] ?? SKIN_SPECS[DEFAULT_SKIN]
</script>

<template>
  <div
    data-test="skin-backdrop"
    class="skin-backdrop pointer-events-none absolute inset-0 overflow-hidden"
    :class="{
      'skin-backdrop--paused': paused,
      'skin-backdrop--static': isStatic,
      'skin-backdrop--surge': surge,
    }"
    :style="{ '--skin-speed': surge ? '1.6' : '1' }"
  >
    <SkinLayer
      v-for="l in layers"
      :key="l.key"
      ref="layerRefs"
      :spec="specFor(l.skinId)"
      :static="isStatic"
      :data-test="l.leaving ? 'backdrop-old' : 'backdrop-new'"
      :class="l.leaving ? 'skin-layer--leaving' : 'skin-layer--entering'"
    />
  </div>
</template>

<style>
/* 换肤交叉过渡：旧层 0.35s 淡出、新层 0.25s 淡入（捕影 apply(skin:) 语义）。 */
.skin-layer--leaving {
  opacity: 0;
  transition: opacity 0.35s ease-out;
}
.skin-layer--entering {
  opacity: 1;
  transition: opacity 0.25s ease-in;
}
/* 不可见暂停：WAAPI 由 setPaused 控制，此类兜底纯 CSS 动画。 */
.skin-backdrop--paused,
.skin-backdrop--paused * {
  animation-play-state: paused !important;
}
/* 减弱动态效果：全部动画静止（静态渲染由 static prop 承担）。 */
.skin-backdrop--static,
.skin-backdrop--static * {
  animation: none !important;
}
</style>
