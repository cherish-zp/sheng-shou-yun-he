import { describe, expect, it } from 'vitest'
import { DEFAULT_SKIN, SKIN_LABELS, SKIN_ORDER, isSkinId } from './catalog'

describe('皮肤目录', () => {
  it('目录顺序锁定：9 种皮肤与捕影浮引一致', () => {
    // 捕影 SkinThemeTests.test_catalog_nineSkinsMatchingFuyin：
    // SkinThemeID.allCases.rawValue 顺序必须逐项一致。
    expect([...SKIN_ORDER]).toEqual([
      'calm',
      'aurora',
      'prismaticFlow',
      'gradient',
      'ribbon',
      'wave',
      'grid',
      'stardust',
      'meteor',
    ])
  })

  it('中文名逐字对齐且不重复', () => {
    // 捕影 test_catalog_displayNamesNonEmptyAndUnique + SkinTheme.displayName 逐字移植。
    const names = SKIN_ORDER.map((id) => SKIN_LABELS[id])
    expect(names).toEqual(['静谧', '极光', '幻彩流光', '渐变', '丝带', '波浪', '网格', '星尘', '流星'])
    expect(new Set(names).size, '展示名不得重复').toBe(names.length)
  })

  it('默认皮肤 = 极光（捕影 Q2 用户定案）', () => {
    // 捕影 SkinThemeTests.test_default_isAurora。
    expect(DEFAULT_SKIN).toBe('aurora')
    expect(SKIN_LABELS[DEFAULT_SKIN]).toBe('极光')
  })

  it('目录标签覆盖完整：每个 id 都有中文名且无多余键', () => {
    for (const id of SKIN_ORDER) {
      expect(SKIN_LABELS[id], `皮肤 ${id} 缺少中文名`).toBeTruthy()
    }
    expect(Object.keys(SKIN_LABELS).sort()).toEqual([...SKIN_ORDER].sort())
  })

  it('isSkinId 判定目录成员（random 是选择标记不是皮肤 id）', () => {
    expect(isSkinId('aurora')).toBe(true)
    expect(isSkinId('prismaticFlow')).toBe(true)
    expect(isSkinId('nope')).toBe(false)
    expect(isSkinId('random')).toBe(false)
    expect(isSkinId('')).toBe(false)
  })
})
