<script setup lang="ts">
import { Button } from '@/components/ui/button'

const props = withDefaults(
  defineProps<{
    show: boolean
    message: string
    confirmText?: string
    danger?: boolean
    /** true 时禁用确认按钮(如删除条件命中多行、定位不唯一的危险兜底)。 */
    confirmDisabled?: boolean
  }>(),
  { confirmText: '删除', danger: true, confirmDisabled: false },
)
const emit = defineEmits<{ (e: 'confirm'): void; (e: 'cancel'): void }>()

function close(): void {
  emit('cancel')
}

// 禁用态兜底:合成事件/重复触发绕过原生 disabled 时也不 emit confirm。
function onConfirm(): void {
  if (props.confirmDisabled) return
  emit('confirm')
}
</script>

<template>
  <!-- Teleport to <body>: the sidebar uses backdrop-filter, which would
       otherwise become the containing block for position:fixed and confine
       the dialog to the scrolled sidebar box. Teleporting keeps the dialog
       viewport-centered no matter where the delete action was triggered. -->
  <Teleport to="body">
    <!-- <Transition> 落在根 v-if 上:遮罩即时出现,面板用后代选择器做淡入 +
         scale(.96→1) + 上浮,240ms。enter/leave 类加在根节点,避免嵌套
         Transition 触发 appear(初始挂载不走 enter)。 -->
    <Transition name="dialog">
      <div v-if="show" class="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 backdrop-blur-[2px]" data-test="confirm-dialog" @click.self="close">
        <div class="dialog-panel flex w-[380px] max-w-[calc(100vw-48px)] flex-col overflow-hidden rounded-lg border border-glass-border bg-background/80 text-foreground shadow-glass backdrop-blur-xl backdrop-saturate-150">
          <div class="flex items-center justify-between border-b border-border px-[18px] py-3.5">
            <span class="text-sm font-semibold">确认操作</span>
            <button class="rounded-md p-0.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground" type="button" data-test="confirm-dialog-close" @click="close">✕</button>
          </div>
          <div class="px-[18px] py-[18px]">
            <p class="m-0 whitespace-pre-wrap break-all text-[13px] leading-relaxed" data-test="confirm-dialog-message">{{ message }}</p>
          </div>
          <div class="flex justify-end gap-2 px-[18px] pb-4">
            <Button variant="outline" type="button" data-test="confirm-dialog-cancel" @click="close">取消</Button>
            <!-- danger 类保留:既有 spec 以 classList.contains('danger') 断言确认按钮样式。 -->
            <Button
              :variant="props.danger ? 'destructive' : 'default'"
              :class="{ danger: props.danger }"
              type="button"
              data-test="confirm-dialog-ok"
              :disabled="props.confirmDisabled"
              @click="onConfirm"
            >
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
