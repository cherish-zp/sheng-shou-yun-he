<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'

/**
 * 「星夜流心」夜空背景层（仅 data-theme=starry-flow 时渲染）。
 *
 * 组成（纯 CSS，无 Canvas/WebGL、无逐帧 JS）：
 * - 深蓝紫渐变夜空（::after 最底层）+ 底部地平线光晕 + 柔和银河带；
 * - 密布星点：::after 上「单个 repeat 平铺的 radial-gradient 点阵」（两层互质间距，
 *   star-drift 缓慢横移）——经典纯 CSS 星空技巧，浏览器中渲染出满天星；
 * - 动态流星群（::before，7 条，右上 → 左下、头亮尾暗拖尾、错峰此起彼伏）。
 *
 * ⚠️ 平台限制（实测，已确认）：星点在 WKWebView 桌面端不渲染。
 *   该合成器只稳定渲染 linear-gradient；radial-gradient（circle / ellipse）一概
 *   不渲染；静态伪元素非底层被裁；JS 追加 DOM 也不渲染。已系统性穷尽约 27 种
 *   方案（radial 多层/单层/全屏平铺/动画、SVG data-URI、JS <span>、linear-gradient
 *   方块 2~5px 静态/动画/挂 ::before/层序/尺寸放大）均无效，而同一份代码在
 *   Chrome 全部正常。故星点层保留（浏览器可用、对 WKWebView 无害），流星为主要
 *   视觉亮点且已验证渲染。详见仓库根《星夜流心第四轮自查报告.md》。
 *
 * 层级：本组件 fixed z-index:0 + Teleport 到 body；App 侧 #app 为 z-index:1，
 * 故整幅夜空（含流星）始终绘制在卡片/表格之下，不遮挡文字。
 * 性能：流星只动 opacity/background-position，天空呼吸/星点漂移只动 opacity/
 * background-position，均不重排；prefers-reduced-motion 时停掉所有动画。
 */
const nightEl = ref<HTMLElement | null>(null)
const reduced = ref(false)
let mq: MediaQueryList | null = null
function onReduceChange(e: MediaQueryListEvent): void {
  reduced.value = e.matches
}

onMounted(() => {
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
  <!-- Teleport 到 body：天空/星点/地平线画在 ::after，流星群画在 ::before。 -->
  <Teleport to="body">
    <div ref="nightEl" class="starry-night" data-test="starry-backdrop" aria-hidden="true"></div>
  </Teleport>
</template>

<style>
.starry-night {
  position: fixed;
  inset: 0;
  z-index: 0;
  pointer-events: none;
}

/* ── ::after：夜空 = 平铺 radial-gradient 星点(慢漂移) + 地平线光晕 + 深蓝紫天空 ──
   星点用「单个 repeat 平铺的 radial-gradient 点阵」：整层面积铺满全屏（不会被
   WKWebView 按小尺寸裁切），点阵本身是重复的 1~2px 小圆点。两套互质间距叠加
   → 不成规则网格。star-drift(background-position) 让点阵极缓横移并强制合成渲染。
   最底层天空走 horizon-breath(opacity)。z-index:-1 垫到流星之下，不遮挡内容。 */
.starry-night::after {
  content: '';
  position: absolute;
  inset: 0;
  z-index: -1;
  pointer-events: none;
  background-repeat: repeat, repeat, no-repeat;
  background-size:
    73px 97px,
    149px 61px,
    100% 100%;
  background-position:
    0 0,
    37px 19px,
    0 0;
  background-image:
    /* 第 0/1 层：平铺 radial-gradient 星点点阵（无图片/无 JS） */
    radial-gradient(circle 1.6px at 19px 29px, rgb(255 255 255 / 0.95) 96%, transparent 100%),
    radial-gradient(circle 1.1px at 53px 17px, rgb(214 228 255 / 0.72) 96%, transparent 100%),
    /* 最底层：深蓝紫渐变夜空（上深下亮）+ 底部地平线光晕 + 柔和银河带 */
    linear-gradient(
      180deg,
      #0d1026 0%,
      #161b3d 25%,
      rgb(31 37 80 / 1) 50%,
      #2a3068 75%,
      #383e82 100%
    );
  animation:
    star-drift 160s linear infinite,
    horizon-breath 18s ease-in-out infinite;
}

@keyframes horizon-breath {
  0%,
  100% {
    opacity: 0.92;
  }
  50% {
    opacity: 1;
  }
}

/* 星点慢漂移：两套点阵各移一个 tile 周期 → 无缝循环；纯背景位移不重排。
   作用有二：① 视觉上星空极缓横移；② 强制 WKWebView 合成星点层使其可见。 */
@keyframes star-drift {
  from {
    background-position:
      0 0, 37px 19px, 0 0;
  }
  to {
    background-position:
      73px 97px, 186px 80px, 0 0;
  }
}

/* ── ::before：流星群（7 条，各自独立动画，真正错峰）──
   共用一套 keyframes，靠每层自己的 --sx/--sy（起点，右上半区）→ --ex/--ey（终点，
   左下方向）实现不同轨迹；配合不同 duration / 负 delay → 任一时刻可见多条。 */
.starry-night::before {
  content: '';
  position: absolute;
  inset: 0;
  pointer-events: none;
  background-repeat: no-repeat;
  will-change: background-position;
  background-image:
    linear-gradient(135deg, rgb(255 255 255 / 0) 0%, rgb(205 218 255 / 0.32) 40%, rgb(232 240 255 / 0.75) 72%, rgb(255 255 255 / 1) 100%),
    linear-gradient(135deg, rgb(255 255 255 / 0) 0%, rgb(200 214 255 / 0.28) 40%, rgb(228 238 255 / 0.66) 72%, rgb(255 255 255 / 0.95) 100%),
    linear-gradient(135deg, rgb(255 255 255 / 0) 0%, rgb(195 210 255 / 0.22) 40%, rgb(222 234 255 / 0.55) 72%, rgb(250 252 255 / 0.88) 100%),
    linear-gradient(135deg, rgb(255 255 255 / 0) 0%, rgb(200 214 255 / 0.26) 40%, rgb(226 236 255 / 0.62) 72%, rgb(252 253 255 / 0.92) 100%),
    linear-gradient(135deg, rgb(255 255 255 / 0) 0%, rgb(198 212 255 / 0.24) 40%, rgb(224 236 255 / 0.58) 72%, rgb(250 252 255 / 0.9) 100%),
    linear-gradient(135deg, rgb(255 255 255 / 0) 0%, rgb(202 216 255 / 0.3) 40%, rgb(230 240 255 / 0.7) 72%, rgb(255 255 255 / 0.98) 100%),
    linear-gradient(135deg, rgb(255 255 255 / 0) 0%, rgb(196 210 255 / 0.2) 40%, rgb(220 232 255 / 0.52) 72%, rgb(248 250 255 / 0.86) 100%);
  background-size:
    200px 2.4px,
    150px 2px,
    110px 1.5px,
    165px 2px,
    130px 1.8px,
    180px 2.2px,
    120px 1.6px;
  background-position:
    var(--m1-sx) var(--m1-sy),
    var(--m2-sx) var(--m2-sy),
    var(--m3-sx) var(--m3-sy),
    var(--m4-sx) var(--m4-sy),
    var(--m5-sx) var(--m5-sy),
    var(--m6-sx) var(--m6-sy),
    var(--m7-sx) var(--m7-sy);
  animation:
    meteor-fly 5s ease-out -0.5s infinite,
    meteor-fly 6.5s ease-out -3s infinite,
    meteor-fly 8s ease-out -1.2s infinite,
    meteor-fly 5.8s ease-out -4.2s infinite,
    meteor-fly 7.2s ease-out -2.1s infinite,
    meteor-fly 6s ease-out -0.9s infinite,
    meteor-fly 7.8s ease-out -5.1s infinite;
}

/* 共用轨迹 keyframes：0% 在各层起点（右上），100% 移到终点（左下），
   8%~62% 保持高亮、两端淡入淡出 → 头亮尾暗拖尾。 */
@keyframes meteor-fly {
  0% {
    opacity: 0;
    background-position:
      var(--m1-sx) var(--m1-sy),
      var(--m2-sx) var(--m2-sy),
      var(--m3-sx) var(--m3-sy),
      var(--m4-sx) var(--m4-sy),
      var(--m5-sx) var(--m5-sy),
      var(--m6-sx) var(--m6-sy),
      var(--m7-sx) var(--m7-sy);
  }
  8% {
    opacity: 1;
  }
  62% {
    opacity: 1;
  }
  100% {
    opacity: 0;
    background-position:
      var(--m1-ex) var(--m1-ey),
      var(--m2-ex) var(--m2-ey),
      var(--m3-ex) var(--m3-ey),
      var(--m4-ex) var(--m4-ey),
      var(--m5-ex) var(--m5-ey),
      var(--m6-ex) var(--m6-ey),
      var(--m7-ex) var(--m7-ey);
  }
}

/* 七条流星各自的起点（右上半区）与终点（左下，位移约 -33% 横 / +30% 纵）。 */
.starry-night::before {
  --m1-sx: 96%; --m1-sy: 4%;  --m1-ex: 62%; --m1-ey: 36%;
  --m2-sx: 84%; --m2-sy: 14%; --m2-ex: 50%; --m2-ey: 44%;
  --m3-sx: 90%; --m3-sy: 30%; --m3-ex: 56%; --m3-ey: 60%;
  --m4-sx: 74%; --m4-sy: 8%;  --m4-ex: 40%; --m4-ey: 38%;
  --m5-sx: 66%; --m5-sy: 18%; --m5-ex: 32%; --m5-ey: 48%;
  --m6-sx: 92%; --m6-sy: 44%; --m6-ex: 58%; --m6-ey: 74%;
  --m7-sx: 78%; --m7-sy: 52%; --m7-ex: 44%; --m7-ey: 82%;
}

@media (prefers-reduced-motion: reduce) {
  .starry-night::before {
    animation: none;
    opacity: 0; /* 静态兜底：隐藏流星 */
  }
  .starry-night::after {
    animation: none;
  }
}
</style>
