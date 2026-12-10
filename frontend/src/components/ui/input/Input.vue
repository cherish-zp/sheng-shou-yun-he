<script setup lang="ts">
import type { HTMLAttributes } from 'vue'
import { cn } from '@/lib/utils'

defineOptions({ inheritAttrs: false })

const props = defineProps<{ class?: HTMLAttributes['class'] }>()
</script>

<template>
  <input
    data-slot="input"
    v-bind="$attrs"
    :class="cn(
      'file:text-foreground placeholder:text-muted-foreground selection:bg-primary selection:text-primary-foreground dark:bg-input/30 border-input flex h-9 w-full min-w-0 rounded-md border bg-background/40 px-3 py-1 text-base shadow-xs transition-[color,box-shadow,border-color] outline-none [transition-duration:var(--ui-dur)] [transition-timing-function:var(--ui-ease)] file:inline-flex file:h-7 file:border-0 file:bg-transparent file:text-sm file:font-medium disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50 md:text-sm',
      // 聚焦：主色边框 + 3px 半透明主色 ring（消费 --ui-primary / --ui-ring 令牌，不写死色值）。
      'focus-visible:border-[color:var(--ui-primary)] focus-visible:[box-shadow:var(--ui-ring)]',
      'aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 aria-invalid:border-destructive',
      props.class,
    )"
  >
</template>
