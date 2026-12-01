import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { DEFAULT_SKIN, isSkinId } from '@/skin/catalog'
import {
  DEFAULT_PREFERENCE,
  RANDOM_SELECTION,
  resolveSkinId,
  sanitizedPool,
  type SkinPreference,
} from '@/skin/preference'

/** localStorage key（对齐捕影 SkinStore.defaultsKey）。 */
export const SKIN_STORAGE_KEY = 'skinPreference'

/** 持久化所需的最小 storage 接口（window.localStorage 子集，便于测试注入）。 */
export type SkinStorage = Pick<Storage, 'getItem' | 'setItem'>

/** 无 window 环境的内存兜底 storage（测试亦可注入等价实现）。 */
function memoryStorage(): SkinStorage {
  const map = new Map<string, string>()
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value)
    },
  }
}

function defaultStorage(): SkinStorage {
  return typeof window !== 'undefined' ? window.localStorage : memoryStorage()
}

/** DEFAULT_PREFERENCE 的深副本（避免共享可变引用）。 */
function freshDefault(): SkinPreference {
  return {
    selection: DEFAULT_PREFERENCE.selection,
    randomPool: [...DEFAULT_PREFERENCE.randomPool],
  }
}

/**
 * 读取持久化偏好（对齐捕影 SkinStore.load 契约）：无数据 / JSON 解析失败 /
 * 字段结构非法（selection 非字符串或 randomPool 非字符串数组）→ DEFAULT_PREFERENCE。
 * selection 为未知皮肤 id 不在此回退——语义回退发生在 resolveSkinId（对齐 Swift：
 * load 只做解码，固定值无效由 resolve 兜底）。
 */
export function loadSkinPreference(storage: SkinStorage): SkinPreference {
  try {
    const raw = storage.getItem(SKIN_STORAGE_KEY)
    if (!raw) return freshDefault()
    const parsed = JSON.parse(raw) as { selection?: unknown; randomPool?: unknown }
    if (
      typeof parsed?.selection !== 'string' ||
      !Array.isArray(parsed?.randomPool) ||
      !parsed.randomPool.every((item) => typeof item === 'string')
    ) {
      return freshDefault()
    }
    return { selection: parsed.selection, randomPool: [...(parsed.randomPool as string[])] }
  } catch {
    return freshDefault()
  }
}

/** 写入持久化偏好（JSON {selection, randomPool}）；写失败（配额/隐私模式）静默。 */
export function saveSkinPreference(preference: SkinPreference, storage: SkinStorage): void {
  try {
    storage.setItem(
      SKIN_STORAGE_KEY,
      JSON.stringify({ selection: preference.selection, randomPool: preference.randomPool }),
    )
  } catch {
    // 配额 / 隐私模式写失败不得破坏换肤流程。
  }
}

/**
 * 皮肤 store 工厂：可注入 storage 与随机源便于测试
 * （默认 window.localStorage / Math.random）。生产入口为 useSkinStore。
 */
export function createSkinStore(storage: SkinStorage = defaultStorage(), random: () => number = Math.random) {
  return defineStore('skin', () => {
    // 持久化偏好（selection + randomPool）。
    const preference = ref<SkinPreference>(loadSkinPreference(storage))
    // 当前生效皮肤（构造时按偏好解析一次；随机模式即在此时滚动一次）。
    const activeSkin = ref<string>(resolveSkinId(preference.value, random))
    // 预览皮肤（外观卡片 hover 实时预览，不落盘）。
    const previewSkin = ref<string | null>(null)

    /** 渲染器消费：预览优先于生效。 */
    const currentSkin = computed(() => previewSkin.value ?? activeSkin.value)
    /** 是否处于「每次打开随机」模式。 */
    const isRandom = computed(() => preference.value.selection === RANDOM_SELECTION)

    /** 持久化当前偏好。 */
    function persist(): void {
      saveSkinPreference(preference.value, storage)
    }

    /** 重新从 storage 加载偏好并按其重新解析生效皮肤（预览清空）。 */
    function load(): void {
      preference.value = loadSkinPreference(storage)
      previewSkin.value = null
      activeSkin.value = resolveSkinId(preference.value, random)
    }

    /** 提交固定皮肤选择：同步 selection 与 activeSkin 并持久化（未知 id 忽略）。 */
    function select(id: string): void {
      if (!isSkinId(id)) return
      preference.value.selection = id
      previewSkin.value = null
      activeSkin.value = id
      persist()
    }

    /**
     * 切换「每次打开随机」：开 → selection=random 并滚动一次生效；
     * 关 → 当前生效皮肤（roll 出的结果）固化为 selection。均持久化。
     */
    function setRandom(on: boolean): void {
      previewSkin.value = null
      if (on) {
        preference.value.selection = RANDOM_SELECTION
        persist()
        rollForSummon()
        return
      }
      preference.value.selection = activeSkin.value
      persist()
    }

    /** 更新随机范围：消毒后存（无效剔除/去重保序/空池回退全目录）。 */
    function setRandomPool(pool: string[]): void {
      preference.value.randomPool = sanitizedPool(pool)
      persist()
    }

    /**
     * 呼出时滚动随机皮肤（仅随机模式）：抽一次，与当前不同才更新
     * activeSkin 并持久化——对齐捕影「呼出时滚动一次，变化才广播」。
     */
    function rollForSummon(): void {
      if (!isRandom.value) return
      const pool = sanitizedPool(preference.value.randomPool)
      const rolled = pool[Math.floor(random() * pool.length)] ?? DEFAULT_SKIN
      if (rolled !== activeSkin.value) {
        activeSkin.value = rolled
        persist()
      }
    }

    /** hover 实时预览（不落盘；重复预览同一皮肤为 no-op；未知 id 忽略）。 */
    function beginPreview(id: string): void {
      if (!isSkinId(id) || previewSkin.value === id) return
      previewSkin.value = id
    }

    /** 结束预览，回落生效皮肤（无预览时为 no-op）。 */
    function endPreview(): void {
      if (previewSkin.value === null) return
      previewSkin.value = null
    }

    return {
      // state
      activeSkin,
      previewSkin,
      preference,
      // getters
      currentSkin,
      isRandom,
      // actions
      select,
      setRandom,
      setRandomPool,
      rollForSummon,
      beginPreview,
      endPreview,
      load,
      persist,
    }
  })
}

/** 生产用皮肤 store（默认持久化到 window.localStorage 的 "skinPreference"）。 */
export const useSkinStore = createSkinStore()
