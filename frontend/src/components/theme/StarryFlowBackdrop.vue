<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'

/**
 * 「星夜流心」夜空背景层（仅 data-theme=starry-flow 时渲染）。
 *
 * 整幅夜空贯穿整个应用窗口，三个分栏是浮在上面的玻璃板。组成：
 * - .cosmos-gradient：深蓝紫渐变夜空底色；
 * - .starfield：JS onMounted 灌 80 颗 <span class="star">（真实 DOM 子元素，
 *   约 8 颗 twinkle 闪烁）——不用 radial-gradient，M1 WKWebView 可靠渲染；
 * - .meteor-layer：8 条纯 CSS 流星（transform 位移 + opacity，右上 → 左下、
 *   头亮尾暗拖尾、错峰此起彼伏）；
 * - .horizon-glow：底部地平线光晕（radial-gradient + blur，呼吸）。
 *
 * 层级：本组件 position:fixed z-index:0 + Teleport 到 body；App 侧 #app 为
 * z-index:1，故整幅夜空始终绘制在卡片/表格之下，不遮挡文字。
 *
 * 性能（M1 专项）：流星只动 transform/opacity，加 will-change + translateZ(0)
 * 强制合成层；禁止动 width/height/top/left（不重排）。星点 twinkle 只动
 * opacity/transform。prefers-reduced-motion 时停掉所有动画。
 */
const starRef = ref<HTMLElement | null>(null)

/** 播种 80 颗星点：近大远小、亮度错落，约 10% 加 twinkle。只设样式不触发布局。 */
function seedStars(): void {
  const container = starRef.value
  if (!container) return

  const frag = document.createDocumentFragment()
  const COUNT = 80

  for (let i = 0; i < COUNT; i++) {
    const star = document.createElement('span')

    const left = Math.random() * 100
    const top = Math.random() * 100
    const r = Math.random()
    let size: number
    let color: string
    let shadow: string
    if (r < 0.7) {
      size = 1
      color = 'rgba(255,255,255,0.8)'
      shadow = 'none'
    } else if (r < 0.9) {
      size = 1.5
      color = '#dbe4ff'
      shadow = 'none'
    } else {
      size = 2.5
      color = '#ffffff'
      shadow = '0 0 4px rgba(255,255,255,0.8)'
    }

    const opacity = 0.3 + Math.random() * 0.7
    const twinkle = Math.random() < 0.1
    const dur = (3 + Math.random() * 4).toFixed(2)
    const delay = (Math.random() * 3).toFixed(2)

    star.className = 'star'
    star.style.cssText = `
      position: absolute;
      left: ${left}%;
      top: ${top}%;
      width: ${size}px;
      height: ${size}px;
      border-radius: 50%;
      background: ${color};
      opacity: ${opacity};
      box-shadow: ${shadow};
      ${twinkle ? `animation: twinkle ${dur}s ease-in-out ${delay}s infinite;` : ''}
    `
    frag.appendChild(star)
  }
  container.appendChild(frag)
}

const reduced = ref(false)
let mq: MediaQueryList | null = null
function onReduceChange(e: MediaQueryListEvent): void {
  reduced.value = e.matches
}

onMounted(() => {
  seedStars()
  const q = typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-reduced-motion: reduce)') : null
  if (q) {
    reduced.value = q.matches
    q.addEventListener?.('change', onReduceChange)
    mq = q
  }
})
onBeforeUnmount(() => {
  mq?.removeEventListener?.('change', onReduceChange)
})
</script>

<template>
  <!-- Teleport 到 body：整幅夜空 fixed 铺满，z-index:0 垫在 #app(z-index:1) 之下。 -->
  <Teleport to="body">
    <div class="cosmos-bg" data-test="starry-backdrop" aria-hidden="true">
      <div class="cosmos-gradient"></div>
      <div ref="starRef" class="starfield"></div>
      <div class="meteor-layer">
        <div class="meteor"></div>
        <div class="meteor"></div>
        <div class="meteor"></div>
        <div class="meteor"></div>
        <div class="meteor"></div>
        <div class="meteor"></div>
        <div class="meteor"></div>
        <div class="meteor"></div>
      </div>
      <div class="horizon-glow"></div>
    </div>
  </Teleport>
</template>

<style>
/* ── 背景层容器：fixed 铺满整窗，z-index:0 垫底 ── */
.cosmos-bg {
  position: fixed;
  inset: 0;
  z-index: 0;
  pointer-events: none;
  overflow: hidden;
}

/* 深蓝紫渐变夜空底色 */
.cosmos-gradient {
  position: absolute;
  inset: 0;
  background: linear-gradient(
    180deg,
    #0a0e27 0%,
    #101638 35%,
    #1a2350 65%,
    #2a3a6e 100%
  );
}

/* ── 星点：JS 灌 80 颗 <span class="star"> 进此容器 ── */
.starfield {
  position: absolute;
  inset: 0;
  overflow: hidden;
}
@keyframes twinkle {
  0%,
  100% {
    opacity: 0.3;
    transform: scale(0.8);
  }
  50% {
    opacity: 1;
    transform: scale(1.2);
  }
}

/* ── 流星层：8 条纯 CSS 流星 ── */
.meteor-layer {
  position: absolute;
  inset: 0;
  overflow: hidden;
}

.meteor {
  position: absolute;
  height: 2px;
  border-radius: 2px;
  background: linear-gradient(
    90deg,
    rgb(255 255 255 / 0) 0%,
    rgb(200 215 255 / 0.25) 35%,
    rgb(230 240 255 / 0.65) 70%,
    rgb(255 255 255 / 1) 100%
  );
  box-shadow:
    0 0 6px rgb(180 200 255 / 0.7),
    0 0 14px rgb(140 170 255 / 0.35);
  transform-origin: right center;
  opacity: 0;
  will-change: transform, opacity;
  pointer-events: none;
  animation: meteor-fall 6s linear infinite;
}

/* 方向：右上 → 左下（rotate -35° + 向左下位移 700px/490px）*/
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
    transform: translate(-700px, 490px) rotate(-35deg);
  }
}

/* 8 条流星：位置、尺寸、时间错开 → 此起彼伏 */
.meteor:nth-child(1) { top: 5%; left: 85%; width: 160px; height: 2px; animation-duration: 5s; animation-delay: 0s; }
.meteor:nth-child(2) { top: 15%; left: 70%; width: 120px; height: 1.5px; animation-duration: 6.5s; animation-delay: 1.8s; }
.meteor:nth-child(3) { top: 8%; left: 95%; width: 180px; height: 2.5px; animation-duration: 4.5s; animation-delay: 3.2s; }
.meteor:nth-child(4) { top: 25%; left: 60%; width: 100px; height: 1.5px; animation-duration: 7s; animation-delay: 0.8s; }
.meteor:nth-child(5) { top: 35%; left: 90%; width: 140px; height: 2px; animation-duration: 5.5s; animation-delay: 4.5s; }
.meteor:nth-child(6) { top: 12%; left: 50%; width: 110px; height: 1.5px; animation-duration: 8s; animation-delay: 2.5s; }
.meteor:nth-child(7) { top: 40%; left: 78%; width: 150px; height: 2px; animation-duration: 6s; animation-delay: 5.5s; }
.meteor:nth-child(8) { top: 20%; left: 100%; width: 130px; height: 2px; animation-duration: 7.5s; animation-delay: 3.8s; }

/* ── 地平线光晕：贯穿整窗底部，呼吸 ── */
.horizon-glow {
  position: absolute;
  left: 50%;
  bottom: -200px;
  transform: translateX(-50%);
  width: 100vw;
  max-width: 1600px;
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

@media (prefers-reduced-motion: reduce) {
  .meteor,
  .horizon-glow,
  .star {
    animation: none !important;
  }
  .meteor {
    opacity: 0;
  }
}
</style>
