/**
 * 皮肤目录（1:1 对标捕影 Sources/Modules/SkinTheme.swift :6-47）：
 * 9 种背景动效皮肤，rawValue 顺序与捕影 SkinThemeID.allCases 严格一致，
 * 皮肤 = 背景动画（spec.ts 规格）+ 前景调色板的组合包——深底皮肤配亮色文字。
 */

/**
 * 皮肤 id 目录。顺序锁定为捕影目录顺序
 * （SkinThemeTests.test_catalog_nineSkinsMatchingFuyin 契约）：
 * calm/aurora/prismaticFlow/gradient/ribbon/wave/grid/stardust/meteor。
 */
export const SKIN_ORDER: readonly string[] = [
  'calm',
  'aurora',
  'prismaticFlow',
  'gradient',
  'ribbon',
  'wave',
  'grid',
  'stardust',
  'meteor',
]

/** 中文名（逐字对齐 SkinTheme.displayName）。 */
export const SKIN_LABELS: Record<string, string> = {
  calm: '静谧',
  aurora: '极光',
  prismaticFlow: '幻彩流光',
  gradient: '渐变',
  ribbon: '丝带',
  wave: '波浪',
  grid: '网格',
  stardust: '星尘',
  meteor: '流星',
}

/** 默认皮肤 = 极光（捕影 Q2 用户定案，SkinThemeID.default）。 */
export const DEFAULT_SKIN = 'aurora'

/** 皮肤 id 判定（等价 SkinThemeID(rawValue:) 非 nil）。"random" 是选择标记，不是皮肤 id。 */
export function isSkinId(id: string): boolean {
  return SKIN_ORDER.includes(id)
}
