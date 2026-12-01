import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { useSkinStore } from '@/store/skin'
import { useSkinBootstrap } from './useSkinBootstrap'

/** 随机模式偏好(池含两张皮肤,roll 结果可枚举)。 */
const RANDOM_PREF = JSON.stringify({ selection: 'random', randomPool: ['aurora', 'meteor'] })

describe('useSkinBootstrap', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    localStorage.clear()
  })

  it('加载偏好并按随机模式抽一次且落库', () => {
    localStorage.setItem('skinPreference', RANDOM_PREF)
    // 用方法级 spy 而非 spyOn(Math.random):createSkinStore 默认参数在模块加载时
    // 捕获了 Math.random 的函数引用,spyOn 的属性替换会被绕过。
    const store = useSkinStore()
    const loadSpy = vi.spyOn(store, 'load')
    const rollSpy = vi.spyOn(store, 'rollForSummon')
    useSkinBootstrap()
    expect(loadSpy).toHaveBeenCalledTimes(1)
    expect(rollSpy).toHaveBeenCalledTimes(1)
    // 抽取结果落在勾选范围内;偏好保持随机模式且落库内容未被启动破坏
    // (rollForSummon 的 persist 写回同构 JSON,store 单测已覆盖 persist 触发)。
    expect(store.isRandom).toBe(true)
    expect(store.preference.randomPool).toContain(store.currentSkin)
    expect(JSON.parse(localStorage.getItem('skinPreference') as string)).toEqual({
      selection: 'random',
      randomPool: ['aurora', 'meteor'],
    })
  })

  it('非随机模式只加载不抽卡', () => {
    localStorage.setItem('skinPreference', JSON.stringify({ selection: 'calm', randomPool: [] }))
    const store = useSkinStore()
    const rollSpy = vi.spyOn(store, 'rollForSummon')
    useSkinBootstrap()
    expect(rollSpy).not.toHaveBeenCalled()
    expect(store.currentSkin).toBe('calm')
    expect(store.isRandom).toBe(false)
  })
})
