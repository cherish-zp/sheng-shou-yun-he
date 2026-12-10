<script setup lang="ts">
import { computed } from 'vue'
import { useConnectionsStore } from '@/store/connections'
import { APP_VERSION } from '@/version'
import { Badge } from '@/components/ui/badge'

// 生产安全模式(全局只读)标识:状态由 Layout 加载 App 设置后传入,开启时
// 在状态栏展示「只读」Badge,提醒当前所有写操作已被后端全局拒绝。
const props = defineProps<{ readonly?: boolean }>()

// The bottom status bar reads the reactive connections store directly, so
// counts and the latest error update in place whenever the store changes —
// no manual refresh and no data-source-specific logic (works for Kafka and
// future MySQL/ES backends alike).
const store = useConnectionsStore()

// total counts every saved connection; online only counts connections whose
// status is exactly 'connected' — 'connecting' and other transient states are
// neither online nor offline.
const total = computed(() => store.connections.length)
const online = computed(() => Object.values(store.statusById).filter((s) => s === 'connected').length)
</script>

<template>
  <!-- DBX 化:flat 底(bg-muted/30)+ 语义 token 文字,数字列用 tabular-nums
       对齐;错误消息截断展示,版本/署名恒定不换行。status-bar 为星夜流心主题
       作用域钩子(scoped 样式据此重绘底色/上边框/文字色);online-dot 为「在线」
       金色 pulse 指示点,仅在星夜流心主题下着色 + 动画(见文件末 scoped 样式),
       不影响其余主题。 -->
  <footer
    class="status-bar flex flex-none items-center justify-between gap-4 border-t border-glass-border bg-muted/30 px-4 py-1 text-xs text-muted-foreground"
    data-test="status-bar"
  >
    <span class="tabular-nums whitespace-nowrap" data-test="status-count">连接 {{ total }} · 在线 <span class="online-dot" data-test="status-online-dot"></span>{{ online }}</span>
    <span class="flex min-w-0 items-center gap-2">
      <span v-if="store.error" class="min-w-0 truncate text-destructive" data-test="status-error">最近错误：{{ store.error }}</span>
      <Badge v-if="props.readonly" variant="destructive" class="px-1.5 py-0 text-[10px]" data-test="status-readonly">只读</Badge>
      <span class="tabular-nums whitespace-nowrap text-muted-foreground/70" data-test="status-version">v{{ APP_VERSION }}</span>
      <span class="whitespace-nowrap text-muted-foreground/70" data-test="status-author">By Mr Zp</span>
    </span>
  </footer>
</template>

<style scoped>
/* 「星夜流心」暗色主题适配:仅在该主题作用域下生效,只消费主题令牌、不写死
   色值/时长,其余主题保持原 bg-muted/30 + glass-border 外观不变。
   - 底色/上边框/文字色:覆盖默认的 bg-muted/30、border-glass-border、
     text-muted-foreground(本 scoped 选择器带 data-v,优先级高于 Tailwind 工具类);
   - online-dot:金色圆点 + 2s pulse(opacity 0.4→1 循环),缓动走 --ease。 */
[data-theme="starry-flow"] .status-bar {
  background: var(--bg-surface);
  border-top-color: var(--border-subtle);
  color: var(--text-secondary);
}

[data-theme="starry-flow"] .online-dot {
  display: inline-block;
  width: 6px;
  height: 6px;
  margin-right: 3px;
  border-radius: 9999px;
  background: var(--accent-gold);
  vertical-align: middle;
  animation: status-online-pulse 2s var(--ease) infinite;
}

@keyframes status-online-pulse {
  0%,
  100% {
    opacity: 0.4;
  }
  50% {
    opacity: 1;
  }
}
</style>
