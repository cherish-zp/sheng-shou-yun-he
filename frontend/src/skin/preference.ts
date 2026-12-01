/**
 * 皮肤偏好与解析（1:1 对齐捕影 Sources/Modules/SkinBackdropPlan.swift :593-633
 * SkinPreference / SkinPlan）：selection 为皮肤 id 或「随机」标记；
 * randomPool 为参与随机的皮肤集合。
 */
import { DEFAULT_SKIN, SKIN_ORDER } from './catalog'

/** 「随机」选择标记（Swift SkinPreference.randomSelection）。 */
export const RANDOM_SELECTION = 'random'

/** 皮肤偏好（Swift SkinPreference :593-610）。 */
export interface SkinPreference {
  /** 皮肤 id 或 RANDOM_SELECTION。 */
  selection: string
  /** 参与随机的皮肤 id 列表（可为任意原始值，使用前经 sanitizedPool 消毒）。 */
  randomPool: string[]
}

/** 默认：极光 + 随机范围为全目录（Swift SkinPreference.default）。 */
export const DEFAULT_PREFERENCE: SkinPreference = {
  selection: DEFAULT_SKIN,
  randomPool: [...SKIN_ORDER],
}

/** 是否处于「每次打开随机」模式。 */
export function isRandom(pref: SkinPreference): boolean {
  return pref.selection === RANDOM_SELECTION
}

/**
 * 解析当前皮肤 id（Swift SkinPlan.resolve 语义）：
 * 固定选择直取（未知 id 回退默认极光）；随机从消毒后池按注入随机源抽取。
 * random 返回 [0,1) 浮点，池内下标 = floor(random * pool.length)，恰好调用一次。
 */
export function resolveSkinId(pref: SkinPreference, random: () => number): string {
  if (pref.selection !== RANDOM_SELECTION) {
    return SKIN_ORDER.includes(pref.selection) ? pref.selection : DEFAULT_SKIN
  }
  const pool = sanitizedPool(pref.randomPool)
  const rolled = pool[Math.floor(random() * pool.length)]
  return rolled ?? DEFAULT_SKIN
}

/**
 * 随机池消毒（Swift SkinPlan.sanitizedPool 语义）：无效剔除、去重保序；
 * 空池/全无效回退全目录。返回新数组，不外泄目录常量引用。
 */
export function sanitizedPool(pool: string[]): string[] {
  const seen = new Set<string>()
  const result: string[] = []
  for (const item of pool) {
    if (!SKIN_ORDER.includes(item) || seen.has(item)) continue
    seen.add(item)
    result.push(item)
  }
  return result.length > 0 ? result : [...SKIN_ORDER]
}
