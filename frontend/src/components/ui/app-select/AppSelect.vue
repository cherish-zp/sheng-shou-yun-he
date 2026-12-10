<script setup lang="ts">
/**
 * AppSelect 自定义下拉框（中后台克制基调）。
 *
 * - Teleport 到 body，避免被表格 overflow 裁剪；
 * - 触发器 hover 边框变主色，箭头 rotate(180deg) 过渡；
 * - 面板展开 opacity 0→1 + translateY(-6px)→0 + scale(.98→1)，200ms，收起对称；
 * - 选项 hover 背景 --ui-option-hover-bg，选中主色文字 + 勾选图标；
 * - 键盘 ↑↓/Enter/Esc/Home/End；点击外部关闭；
 * - 视口下方空间不足自动向上展开。
 * 不写死色值/时长/缓动，一律消费 src/styles/ui-tokens.css 令牌。
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'

interface AppSelectOption {
  label: string
  value: number | string
}

const props = withDefaults(
  defineProps<{
    options: AppSelectOption[]
    modelValue: number | string
    placeholder?: string
    disabled?: boolean
  }>(),
  { placeholder: '请选择', disabled: false },
)

const emit = defineEmits<{ (e: 'update:modelValue', value: number | string): void }>()

const open = ref(false)
const highlighted = ref(0)

const selectedLabel = computed(
  () => props.options.find((o) => o.value === props.modelValue)?.label ?? props.placeholder,
)

function indexOfValue(value: number | string): number {
  const i = props.options.findIndex((o) => o.value === value)
  return i < 0 ? 0 : i
}

// —— 展开/收起 ——

function openPanel(): void {
  if (props.disabled) return
  highlighted.value = indexOfValue(props.modelValue)
  updatePosition() // 同步算一次翻转（jsdom/首帧即正确）
  open.value = true
  nextTickUpdatePosition() // 渲染后再按实际高度校正
}

function closePanel(): void {
  open.value = false
}

function toggle(): void {
  if (open.value) closePanel()
  else openPanel()
}

// —— 视口翻转：下方空间不足则向上 ——

const panelUp = ref(false)
const triggerRef = ref<HTMLElement | null>(null)
/** 面板相对视口的位置（Teleport 到 body，按触发器坐标定位）。 */
const panelPos = ref<{ top: number; left: number; width: number }>({ top: 0, left: 0, width: 0 })

function updatePosition(): void {
  const el = triggerRef.value
  if (!el) return
  const rect = el.getBoundingClientRect()
  const PANEL_H = props.options.length * 32 + 16 // 估算：每项 32px + 上下内边距
  const spaceBelow = window.innerHeight - rect.bottom
  panelUp.value = spaceBelow < PANEL_H + 8 && rect.top > PANEL_H + 8
  panelPos.value = {
    top: panelUp.value ? rect.top - PANEL_H - 6 : rect.bottom + 6,
    left: rect.left,
    width: rect.width,
  }
}

function nextTickUpdatePosition(): void {
  // 面板渲染后按实际高度再校正一次（选项数不同高度不同）。
  requestAnimationFrame(updatePosition)
}

function onSelect(option: AppSelectOption): void {
  emit('update:modelValue', option.value)
  closePanel()
}

function onTriggerKeydown(e: KeyboardEvent): void {
  if (props.disabled) return
  switch (e.key) {
    case 'ArrowDown':
    case 'ArrowUp':
      e.preventDefault()
      if (!open.value) openPanel() // 打开并把高亮置于当前选中项
      // 打开后即按方向推进（含打开当次），符合「↓ 打开并高亮下一项」。
      highlighted.value =
        (highlighted.value + (e.key === 'ArrowDown' ? 1 : -1) + props.options.length) %
        props.options.length
      break
    case 'Home':
      e.preventDefault()
      if (open.value) highlighted.value = 0
      break
    case 'End':
      e.preventDefault()
      if (open.value) highlighted.value = props.options.length - 1
      break
    case 'Enter':
      e.preventDefault()
      if (open.value) {
        const opt = props.options[highlighted.value]
        if (opt) onSelect(opt)
      } else {
        openPanel()
      }
      break
    case 'Escape':
      if (open.value) {
        e.preventDefault()
        closePanel()
      }
      break
  }
}

function onDocumentMousedown(e: MouseEvent): void {
  if (!open.value) return
  const target = e.target as Node
  const root = triggerRef.value?.closest('[data-test="app-select"]')
  const panel = document.querySelector('[data-test="app-select-panel"]')
  if (root?.contains(target) || panel?.contains(target)) return
  closePanel()
}

function onScrollOrResize(): void {
  if (open.value) updatePosition()
}

onMounted(() => {
  document.addEventListener('mousedown', onDocumentMousedown)
  window.addEventListener('scroll', onScrollOrResize, true)
  window.addEventListener('resize', onScrollOrResize)
})

onBeforeUnmount(() => {
  document.removeEventListener('mousedown', onDocumentMousedown)
  window.removeEventListener('scroll', onScrollOrResize, true)
  window.removeEventListener('resize', onScrollOrResize)
})

watch(
  () => props.modelValue,
  () => {
    if (open.value) highlighted.value = indexOfValue(props.modelValue)
  },
)
</script>

<template>
  <div class="app-select relative inline-flex w-full" data-test="app-select">
    <button
      ref="triggerRef"
      type="button"
      data-test="app-select-trigger"
      :disabled="disabled"
      class="app-select-trigger"
      :class="{ 'app-select-trigger--open': open, 'app-select-trigger--disabled': disabled }"
      aria-haspopup="listbox"
      :aria-expanded="open"
      @click="toggle"
      @keydown="onTriggerKeydown"
    >
      <span class="app-select-value">{{ selectedLabel }}</span>
      <svg
        class="app-select-arrow"
        :class="{ 'app-select-arrow--open': open }"
        viewBox="0 0 20 20"
        fill="none"
        stroke="currentColor"
        stroke-width="1.6"
        aria-hidden="true"
      >
        <path d="M6 8l4 4 4-4" stroke-linecap="round" stroke-linejoin="round" />
      </svg>
    </button>

    <Teleport to="body">
      <Transition name="app-select">
        <div
          v-if="open"
          data-test="app-select-root"
          class="app-select-root"
          :style="{ top: `${panelPos.top}px`, left: `${panelPos.left}px`, width: `${panelPos.width}px` }"
        >
          <div
            data-test="app-select-panel"
            class="app-select-panel"
            :class="{ 'app-select-panel--up': panelUp }"
            role="listbox"
          >
            <div
              v-for="(opt, i) in options"
              :key="String(opt.value)"
              data-test="app-select-option"
              role="option"
              :aria-selected="opt.value === modelValue"
              :data-selected="opt.value === modelValue ? 'true' : 'false'"
              :data-highlighted="i === highlighted ? 'true' : 'false'"
              class="app-select-option"
              :class="{
                'app-select-option--selected': opt.value === modelValue,
                'app-select-option--highlighted': i === highlighted,
              }"
              @click="onSelect(opt)"
              @mousemove="highlighted = i"
            >
              <span class="app-select-option-label">{{ opt.label }}</span>
              <svg
                v-if="opt.value === modelValue"
                data-test="app-select-check"
                class="app-select-check"
                viewBox="0 0 20 20"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                aria-hidden="true"
              >
                <path d="M5 10l3.5 3.5L15 6" stroke-linecap="round" stroke-linejoin="round" />
              </svg>
            </div>
          </div>
        </div>
      </Transition>
    </Teleport>
  </div>
</template>

<style>
/* 触发器：hover 边框变主色；禁用态降透明。 */
.app-select-trigger {
  display: inline-flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  width: 100%;
  height: var(--ui-h);
  padding: 0 10px;
  background: var(--ui-control-bg);
  border: 1px solid var(--ui-control-border);
  border-radius: var(--ui-radius-control);
  color: var(--ui-control-text);
  font-size: 13px;
  text-align: left;
  box-shadow: var(--ui-shadow-rest);
  transition:
    border-color var(--ui-dur) var(--ui-ease),
    box-shadow var(--ui-dur) var(--ui-ease);
  cursor: pointer;
}
.app-select-trigger:hover:not(:disabled),
.app-select-trigger--open {
  border-color: var(--ui-control-border-hover);
  box-shadow: var(--ui-ring);
}
.app-select-trigger--disabled {
  opacity: 0.55;
  cursor: not-allowed;
}
.app-select-value {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.app-select-arrow {
  flex: none;
  width: 16px;
  height: 16px;
  color: var(--ui-control-text-muted);
  transition: transform var(--ui-dur) var(--ui-ease);
}
.app-select-arrow--open {
  transform: rotate(180deg);
}

/* 浮层根（Teleport 到 body）：fixed 覆盖视口但不拦截指针，位置由内联
   top/left（触发器坐标）提供，panel 相对它定位。 */
.app-select-root {
  position: fixed;
  inset: 0;
  pointer-events: none;
  z-index: 1200;
}

/* 浮层面板：展开 opacity 0→1 + translateY(-6px)→0 + scale(.98→1)，200ms。 */
.app-select-panel {
  position: absolute;
  top: 0;
  left: 0;
  min-width: 100%;
  max-height: 260px;
  overflow-y: auto;
  padding: 6px;
  background: var(--ui-overlay-bg);
  border: 1px solid var(--ui-control-border);
  border-radius: var(--ui-radius-overlay);
  box-shadow: var(--ui-shadow-popup);
  pointer-events: auto;
}
.app-select-panel--up {
  top: auto;
  bottom: 0;
}

/* 进出场过渡（收起同样有过渡，不得瞬间消失）。 */
.app-select-enter-active,
.app-select-leave-active {
  transition:
    opacity var(--ui-dur) var(--ui-ease),
    transform var(--ui-dur) var(--ui-ease);
}
.app-select-enter-from,
.app-select-leave-to {
  opacity: 0;
  transform: translateY(-6px) scale(0.98);
}
.app-select-enter-to,
.app-select-leave-from {
  opacity: 1;
  transform: translateY(0) scale(1);
}

/* 选项：hover 背景 --ui-option-hover-bg，选中主色文字 + 勾选。 */
.app-select-option {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding: 6px 8px;
  border-radius: var(--ui-radius-control);
  color: var(--ui-control-text);
  font-size: 13px;
  cursor: pointer;
  transition: background-color var(--ui-dur-fast) var(--ui-ease);
}
.app-select-option:hover,
.app-select-option--highlighted {
  background-color: var(--ui-option-hover-bg);
}
.app-select-option--selected {
  color: var(--ui-primary);
  font-weight: 500;
}
.app-select-check {
  flex: none;
  width: 16px;
  height: 16px;
  color: var(--ui-primary);
}
</style>
