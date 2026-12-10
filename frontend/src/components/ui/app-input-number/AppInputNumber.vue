<script setup lang="ts">
/**
 * AppInputNumber 数字步进器（用于 Kafka「条数」limit 等）。
 *
 * - 左侧主输入框：去掉原生 number 箭头（appearance:none + 隐藏 webkit spin button），
 *   可直接键入，宽松数字解析，非法输入不崩溃、不强制清空；
 * - 右侧上/下两个步进按钮：点击 = modelValue ± step，clamp 到 [min,max]；
 *   hover 背景 --ui-option-hover-bg（slate-100）；
 * - 聚焦 ring / 主色边框 / 圆角 / 高度一律消费 src/styles/ui-tokens.css 令牌。
 * 不写死色值/时长/缓动。
 */
import { computed, ref, watch } from 'vue'
import { ChevronDown, ChevronUp } from 'lucide-vue-next'

const props = withDefaults(
  defineProps<{
    modelValue: number
    min?: number
    max?: number
    step?: number
    disabled?: boolean
    dataTest?: string
  }>(),
  { min: undefined, max: undefined, step: 1, disabled: false, dataTest: 'app-input-number' },
)

const emit = defineEmits<{ (e: 'update:modelValue', value: number): void }>()

/** 输入框回显串：跟随 modelValue，但允许自由键入（含清空/非法中间态）。 */
const raw = ref<string>(String(props.modelValue))

const testId = computed(() => props.dataTest)

/** 宽松数字解析：空白容忍，不可解析返回 null（调用方据此不 emit、不清空）。 */
function parseLoose(v: string): number | null {
  const t = v.trim()
  if (t === '') return null
  const n = Number(t)
  return Number.isFinite(n) ? n : null
}

function clamp(n: number): number {
  let out = n
  if (typeof props.min === 'number') out = Math.max(props.min, out)
  if (typeof props.max === 'number') out = Math.min(props.max, out)
  return out
}

/** 当前有效数值：优先取输入框回显串，取不到退回 modelValue。 */
function currentValue(): number {
  return parseLoose(raw.value) ?? props.modelValue
}

function onInput(e: Event): void {
  const el = e.target as HTMLInputElement
  raw.value = el.value
  const parsed = parseLoose(el.value)
  if (parsed === null) return // 非法/空：保留原串，不 emit
  emit('update:modelValue', parsed)
}

/** 步进：base ± step 后 clamp 到 [min,max]，回填输入框并 emit。 */
function stepBy(direction: 1 | -1): void {
  if (props.disabled) return
  const next = clamp(currentValue() + direction * props.step)
  raw.value = String(next)
  emit('update:modelValue', next)
}

// 外部 modelValue 变化时回填；仅当输入框当前串与目标值不一致时才覆盖，
// 避免键入过程中被受控值反复打断。
watch(
  () => props.modelValue,
  (v) => {
    if (parseLoose(raw.value) !== v) raw.value = String(v)
  },
)
</script>

<template>
  <div class="app-input-number" :class="{ 'app-input-number--disabled': disabled }" :data-test="testId">
    <input
      class="app-input-number-input appearance-none"
      type="text"
      inputmode="numeric"
      :value="raw"
      :disabled="disabled"
      :min="typeof min === 'number' ? min : undefined"
      :max="typeof max === 'number' ? max : undefined"
      :aria-label="'数值输入'"
      :data-test="`${testId}-input`"
      @input="onInput"
    >
    <div class="app-input-number-steps">
      <button
        type="button"
        class="app-input-number-step"
        :disabled="disabled"
        :aria-label="'增加'"
        :data-test="`${testId}-increment`"
        @click="stepBy(1)"
      >
        <ChevronUp class="app-input-number-step-icon" />
      </button>
      <button
        type="button"
        class="app-input-number-step"
        :disabled="disabled"
        :aria-label="'减少'"
        :data-test="`${testId}-decrement`"
        @click="stepBy(-1)"
      >
        <ChevronDown class="app-input-number-step-icon" />
      </button>
    </div>
  </div>
</template>

<style>
/* 外壳：高度 --ui-h，圆角 --ui-radius-control，聚焦时主色边框 + --ui-ring。 */
.app-input-number {
  display: inline-flex;
  align-items: stretch;
  width: 100%;
  height: var(--ui-h);
  background: var(--ui-control-bg);
  border: 1px solid var(--ui-control-border);
  border-radius: var(--ui-radius-control);
  box-shadow: var(--ui-shadow-rest);
  overflow: hidden;
  transition:
    border-color var(--ui-dur) var(--ui-ease),
    box-shadow var(--ui-dur) var(--ui-ease);
}
.app-input-number:focus-within {
  border-color: var(--ui-control-border-hover);
  box-shadow: var(--ui-ring);
}
.app-input-number--disabled {
  opacity: 0.55;
}

/* 左侧输入框：去掉原生 number 箭头。 */
.app-input-number-input {
  flex: 1 1 auto;
  min-width: 0;
  height: 100%;
  padding: 0 10px;
  border: 0;
  outline: none;
  background: transparent;
  color: var(--ui-control-text);
  font-size: 13px;
  -moz-appearance: textfield;
  appearance: none;
}
.app-input-number-input::-webkit-outer-spin-button,
.app-input-number-input::-webkit-inner-spin-button {
  -webkit-appearance: none;
  margin: 0;
}
.app-input-number-input:disabled {
  cursor: not-allowed;
}

/* 右侧步进按钮列：上下两个，hover 背景 slate-100。 */
.app-input-number-steps {
  flex: none;
  display: flex;
  flex-direction: column;
  width: 26px;
  border-left: 1px solid var(--ui-control-border);
}
.app-input-number-step {
  flex: 1 1 0;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--ui-control-text-muted);
  cursor: pointer;
  transition: background-color var(--ui-dur-fast) var(--ui-ease);
}
.app-input-number-step:hover:not(:disabled) {
  background-color: var(--ui-option-hover-bg);
  color: var(--ui-control-text);
}
.app-input-number-step:disabled {
  cursor: not-allowed;
}
.app-input-number-step-icon {
  width: 13px;
  height: 13px;
}
</style>
