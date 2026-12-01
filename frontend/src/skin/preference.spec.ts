import { describe, expect, it } from 'vitest'
import { DEFAULT_SKIN, SKIN_ORDER } from './catalog'
import {
  DEFAULT_PREFERENCE,
  RANDOM_SELECTION,
  isRandom,
  resolveSkinId,
  sanitizedPool,
  type SkinPreference,
} from './preference'

const pref = (selection: string, randomPool: string[]): SkinPreference => ({ selection, randomPool })

describe('皮肤偏好与解析（捕影 SkinPlan 语义）', () => {
  it('默认偏好：极光 + 随机范围为全目录', () => {
    // 捕影 SkinPreference.default（Q2 用户定案：默认极光）。
    expect(DEFAULT_PREFERENCE.selection).toBe(DEFAULT_SKIN)
    expect(DEFAULT_PREFERENCE.selection).toBe('aurora')
    expect(DEFAULT_PREFERENCE.randomPool).toEqual([...SKIN_ORDER])
    expect(DEFAULT_PREFERENCE.randomPool).toHaveLength(9)
  })

  it('固定选择直取且不消耗随机源', () => {
    // 捕影 test_resolve_fixedSelection。
    let calls = 0
    const resolved = resolveSkinId(pref('grid', []), () => {
      calls += 1
      return 0
    })
    expect(resolved).toBe('grid')
    expect(calls, '固定选择不得走随机源').toBe(0)
  })

  it('随机选择从消毒后池抽取且恰好调用一次随机源', () => {
    // 捕影 test_resolve_randomPicksFromPool（随机源决定池内下标：floor(random*len)）。
    let calls = 0
    const p = pref(RANDOM_SELECTION, ['aurora', 'wave'])
    expect(resolveSkinId(p, () => { calls += 1; return 0.99 })).toBe('wave')
    expect(calls, '随机选择必须走随机源').toBe(1)
    expect(resolveSkinId(p, () => 0)).toBe('aurora')
  })

  it('随机池含无效项时先消毒再抽取', () => {
    const p = pref(RANDOM_SELECTION, ['nope', 'aurora', 'nope'])
    expect(resolveSkinId(p, () => 0.99)).toBe('aurora')
  })

  it('随机池消毒后为空（全无效）回退全目录抽取', () => {
    const p = pref(RANDOM_SELECTION, ['bad'])
    const resolved = resolveSkinId(p, () => 0)
    expect([...SKIN_ORDER]).toContain(resolved)
  })

  it('固定选择为未知皮肤时回退默认（极光）', () => {
    // 捕影 test_resolve_invalidFixedFallsBackToDefault。
    expect(resolveSkinId(pref('no-such-skin', []), () => 0)).toBe('aurora')
    expect(resolveSkinId(pref('', []), () => 0)).toBe('aurora')
  })

  it('随机池消毒：无效剔除、去重保序', () => {
    // 捕影 test_sanitizedPool。
    expect(sanitizedPool(['aurora', 'nope', 'aurora', 'wave'])).toEqual(['aurora', 'wave'])
  })

  it('随机池消毒：空池与全无效回退全目录且不外泄目录引用', () => {
    expect(sanitizedPool([])).toEqual([...SKIN_ORDER])
    expect(sanitizedPool(['bad'])).toEqual([...SKIN_ORDER])
    // 回退结果必须是副本，污染它不得影响目录常量。
    const fallback = sanitizedPool([])
    expect(fallback).not.toBe(SKIN_ORDER)
    fallback.shift()
    expect(SKIN_ORDER).toHaveLength(9)
  })

  it('isRandom 判定随机模式', () => {
    expect(isRandom(pref('random', []))).toBe(true)
    expect(isRandom(pref('aurora', []))).toBe(false)
    expect(isRandom(DEFAULT_PREFERENCE)).toBe(false)
  })
})
