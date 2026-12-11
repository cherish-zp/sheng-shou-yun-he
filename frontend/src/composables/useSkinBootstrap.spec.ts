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

  // --- data-skin DOM 同步(第六轮「星夜流心」视觉) ------------------------------
  // 生效皮肤写到 documentElement 的 data-skin 属性:主题 CSS 的流星视觉作用域
  // 从 [data-theme="starry-flow"] 扩展到 [data-skin="meteor"],换肤即时切换。
  it('启动即把生效皮肤写到根元素 data-skin 属性', () => {
    localStorage.setItem('skinPreference', JSON.stringify({ selection: 'meteor', randomPool: [] }))
    const store = useSkinStore()
    useSkinBootstrap()
    expect(document.documentElement.getAttribute('data-skin')).toBe('meteor')
  })

  it('换肤后 data-skin 跟随更新', async () => {
    localStorage.setItem('skinPreference', JSON.stringify({ selection: 'calm', randomPool: [] }))
    const store = useSkinStore()
    useSkinBootstrap()
    expect(document.documentElement.getAttribute('data-skin')).toBe('calm')
    store.select('meteor')
    await Promise.resolve()
    expect(document.documentElement.getAttribute('data-skin')).toBe('meteor')
  })

  it('未知皮肤 id 不落 data-skin(安全兜底)', () => {
    localStorage.setItem('skinPreference', JSON.stringify({ selection: 'no-such', randomPool: [] }))
    const store = useSkinStore()
    useSkinBootstrap()
    // resolveSkinId 对未知 id 回退默认(aurora),落库的是回退后的生效值。
    expect(document.documentElement.getAttribute('data-skin')).toBe('aurora')
  })
})
