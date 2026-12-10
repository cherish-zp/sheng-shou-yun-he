<script setup lang="ts">
import { nextTick, ref, watch } from 'vue'
import { Button } from '@/components/ui/button'

const props = withDefaults(
  defineProps<{
    show: boolean
    title: string
    label: string
    value?: string | number
    confirmText?: string
    hint?: string
  }>(),
  { value: '', confirmText: '确认', hint: '' },
)

const emit = defineEmits<{
  (e: 'confirm', value: string): void
  (e: 'cancel'): void
}>()

const draft = ref('')
const inputEl = ref<HTMLInputElement | null>(null)

watch(
  () => props.show,
  (show) => {
    if (show) {
      draft.value = String(props.value ?? '')
      // Autofocus after the teleported dialog mounts so typing can start
      // immediately.
      void nextTick(() => inputEl.value?.focus())
    }
  },
  { immediate: true },
)

const canConfirm = (): boolean => draft.value.trim().length > 0

function confirm(): void {
  if (!canConfirm()) return
  emit('confirm', draft.value.trim())
}

function onKeydown(e: KeyboardEvent): void {
  if (e.key === 'Enter') confirm()
  if (e.key === 'Escape') emit('cancel')
}
</script>

<template>
  <Teleport to="body">
    <!-- 遮罩不负责关闭(与设置面板同一规范):仅按钮与 Esc 取消。
         <Transition> 落在根 v-if 上,面板用后代选择器做淡入 + scale(.96→1) +
         上浮,240ms;避免嵌套 Transition 触发 appear(初始挂载不走 enter)。 -->
    <Transition name="dialog">
      <div v-if="show" class="fixed inset-0 z-[1200] flex items-center justify-center bg-black/50" data-test="prompt-overlay">
        <div
          class="dialog-panel flex w-[320px] max-w-[calc(100vw-48px)] flex-col gap-3 rounded-lg border border-glass-border bg-background/80 p-4 text-foreground shadow-glass backdrop-blur-xl backdrop-saturate-150"
          data-test="prompt-dialog"
        >
          <div class="text-sm font-semibold" data-test="prompt-title">{{ title }}</div>
          <label class="flex flex-col gap-1">
            <span class="text-xs text-muted-foreground">{{ label }}</span>
            <input
              ref="inputEl"
              v-model="draft"
              class="w-full rounded-md border border-input bg-transparent px-3 py-1.5 font-mono text-[13px] shadow-xs outline-none transition-[color,box-shadow] placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
              type="text"
              data-test="prompt-input"
              autocapitalize="off"
              autocorrect="off"
              autocomplete="off"
              spellcheck="false"
              @keydown="onKeydown"
            />
          </label>
          <div v-if="hint" class="text-xs text-muted-foreground/70" data-test="prompt-hint">{{ hint }}</div>
          <div class="flex justify-end gap-2">
            <Button variant="outline" size="sm" class="h-8" type="button" data-test="prompt-cancel" @click="emit('cancel')">取消</Button>
            <Button size="sm" class="h-8" type="button" data-test="prompt-confirm" :disabled="!canConfirm()" @click="confirm">
              {{ confirmText }}
            </Button>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
/* 弹窗面板进出场:遮罩淡入 + 面板 scale(.96→1) + 上浮,240ms --ui-ease。
   enter/leave 类加在根(遮罩)节点,面板(.dialog-panel)与遮罩各自消费令牌时长/缓动。 */
.dialog-enter-active,
.dialog-leave-active {
  transition: opacity var(--ui-dur-slow) var(--ui-ease);
}
.dialog-enter-active .dialog-panel,
.dialog-leave-active .dialog-panel {
  transition:
    opacity var(--ui-dur-slow) var(--ui-ease),
    transform var(--ui-dur-slow) var(--ui-ease);
}
.dialog-enter-from,
.dialog-leave-to {
  opacity: 0;
}
.dialog-enter-from .dialog-panel,
.dialog-leave-to .dialog-panel {
  opacity: 0;
  transform: translateY(8px) scale(0.96);
}
</style>
