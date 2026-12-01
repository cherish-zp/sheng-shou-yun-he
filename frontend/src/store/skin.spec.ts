import { beforeEach, describe, expect, it } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { DEFAULT_SKIN, SKIN_ORDER } from '@/skin/catalog'
import { DEFAULT_PREFERENCE } from '@/skin/preference'
import { SKIN_STORAGE_KEY, createSkinStore, useSkinStore, type SkinStorage } from './skin'

/** Map 兜底 fake storage（注入式测试用，隔离 window.localStorage）。 */
function fakeStorage(initial: Record<string, string> = {}): SkinStorage & { dump: () => Record<string, string> } {
  const map = new Map(Object.entries(initial))
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value)
    },
    dump: () => Object.fromEntries(map),
  }
}

describe('skin store（捕影 SkinStore 契约）', () => {
  beforeEach(() => {
    localStorage.clear()
    setActivePinia(createPinia())
  })

  it('无持久化数据时以默认偏好启动：极光生效、全目录池、非随机', () => {
    const store = useSkinStore()
    expect(store.preference).toEqual(DEFAULT_PREFERENCE)
    expect(store.preference.selection).toBe('aurora')
    expect(store.preference.randomPool).toHaveLength(9)
    expect(store.activeSkin).toBe(DEFAULT_SKIN)
    expect(store.currentSkin).toBe(DEFAULT_SKIN)
    expect(store.previewSkin).toBeNull()
    expect(store.isRandom).toBe(false)
  })

  it('select 同步 selection 与 activeSkin 并持久化 JSON {selection, randomPool}', () => {
    const store = useSkinStore()
    store.select('wave')
    expect(store.preference.selection).toBe('wave')
    expect(store.activeSkin).toBe('wave')
    expect(store.currentSkin).toBe('wave')
    expect(JSON.parse(localStorage.getItem(SKIN_STORAGE_KEY) as string)).toEqual({
      selection: 'wave',
      randomPool: [...SKIN_ORDER],
    })
  })

  it('select 忽略未知 id（含 random 标记——随机模式须走 setRandom）', () => {
    const store = useSkinStore()
    store.select('no-such-skin')
    expect(store.preference.selection).toBe('aurora')
    expect(store.activeSkin).toBe('aurora')
    store.select('random')
    expect(store.isRandom).toBe(false)
    expect(store.preference.selection).toBe('aurora')
  })

  it('预览：hover 即时生效、不落盘，endPreview 回落生效皮肤', () => {
    const store = useSkinStore()
    store.select('wave')
    const persisted = localStorage.getItem(SKIN_STORAGE_KEY)
    store.beginPreview('grid')
    expect(store.currentSkin).toBe('grid')
    expect(store.activeSkin).toBe('wave')
    expect(localStorage.getItem(SKIN_STORAGE_KEY), '预览不落盘').toBe(persisted)
    store.beginPreview('grid')
    expect(store.currentSkin).toBe('grid')
    store.endPreview()
    expect(store.previewSkin).toBeNull()
    expect(store.currentSkin).toBe('wave')
    store.endPreview()
    expect(store.currentSkin).toBe('wave')
  })

  it('setRandom(true)：selection=random、滚动一次生效并持久化', () => {
    const store = useSkinStore()
    store.setRandom(true)
    expect(store.isRandom).toBe(true)
    expect(store.preference.selection).toBe('random')
    expect(SKIN_ORDER.includes(store.activeSkin), '滚动结果必须是目录内皮肤').toBe(true)
    expect(JSON.parse(localStorage.getItem(SKIN_STORAGE_KEY) as string).selection).toBe('random')
  })

  it('setRandom(false)：当前生效（roll 出的结果）固化为 selection 并持久化', () => {
    const store = useSkinStore()
    store.select('grid')
    store.setRandom(true)
    store.setRandom(false)
    expect(store.isRandom).toBe(false)
    expect(store.preference.selection).toBe(store.activeSkin)
    const saved = JSON.parse(localStorage.getItem(SKIN_STORAGE_KEY) as string)
    expect(saved.selection).toBe(store.activeSkin)
    // 固化后模拟重启，还原同一张生效皮肤。
    setActivePinia(createPinia())
    const revived = useSkinStore()
    expect(revived.activeSkin).toBe(store.activeSkin)
  })

  it('setRandomPool：消毒后存（无效剔除、去重保序、空池回退全目录）', () => {
    const store = useSkinStore()
    store.setRandomPool(['wave', 'nope', 'wave', 'grid'])
    expect(store.preference.randomPool).toEqual(['wave', 'grid'])
    expect(JSON.parse(localStorage.getItem(SKIN_STORAGE_KEY) as string).randomPool).toEqual(['wave', 'grid'])
    store.setRandomPool([])
    expect(store.preference.randomPool).toEqual([...SKIN_ORDER])
  })

  it('rollForSummon：仅随机模式滚动；变化才更新 activeSkin（注入随机源验证）', () => {
    const storage = fakeStorage()
    // 随机源恒返 0.99：全 9 池 → floor(0.99*9)=8 → meteor。
    const UseStore = createSkinStore(storage, () => 0.99)
    const store = UseStore()
    store.select('grid')
    // 非随机模式：滚动应为 no-op。
    store.rollForSummon()
    expect(store.activeSkin).toBe('grid')

    // 开随机并滚动：0.99 → meteor ≠ grid → 生效变更并持久化。
    store.setRandom(true)
    expect(store.preference.selection).toBe('random')
    expect(store.activeSkin).toBe('meteor')

    // 与当前相同则不更新：池限 [meteor]，滚动仍得 meteor → 保持。
    store.setRandomPool(['meteor'])
    store.rollForSummon()
    expect(store.activeSkin).toBe('meteor')
  })

  it('构造时随机模式即按随机源滚动一次生效皮肤', () => {
    const storage = fakeStorage({
      [SKIN_STORAGE_KEY]: JSON.stringify({ selection: 'random', randomPool: ['aurora', 'wave'] }),
    })
    // 0.99 → floor(0.99*2)=1 → wave。
    const UseStore = createSkinStore(storage, () => 0.99)
    const store = UseStore()
    expect(store.isRandom).toBe(true)
    expect(store.activeSkin).toBe('wave')
    expect(store.currentSkin).toBe('wave')
  })

  it('持久化 roundtrip：save 后新实例 load 还原同一偏好（load(save(p)) == p）', () => {
    // 捕影 test_persistence_roundTrip。
    const storage = fakeStorage()
    const UseStoreA = createSkinStore(storage, () => 0.5)
    const first = UseStoreA()
    first.select('wave')
    first.setRandomPool(['aurora', 'grid'])

    // 模拟重启：全新 pinia + 全新 store 实例。
    setActivePinia(createPinia())
    const UseStoreB = createSkinStore(storage, () => 0.5)
    const second = UseStoreB()
    expect(second.preference).toEqual({ selection: 'wave', randomPool: ['aurora', 'grid'] })
    expect(second.activeSkin).toBe('wave')
  })

  it('持久化：空存储 → DEFAULT_PREFERENCE（极光 + 全池）', () => {
    // 捕影 test_persistence_defaultWhenEmpty。
    const store = useSkinStore()
    expect(store.preference).toEqual(DEFAULT_PREFERENCE)
    expect(store.preference.selection).toBe('aurora')
    expect(store.preference.randomPool).toHaveLength(9)
    expect(store.activeSkin).toBe('aurora')
  })

  it('持久化：损坏 JSON → DEFAULT_PREFERENCE', () => {
    // 捕影 test_persistence_corruptDataFallsBackToDefault。
    localStorage.setItem(SKIN_STORAGE_KEY, 'not json at all')
    const store = useSkinStore()
    expect(store.preference).toEqual(DEFAULT_PREFERENCE)
    expect(store.activeSkin).toBe(DEFAULT_SKIN)
  })

  it('持久化：字段非法（selection/randomPool 类型不符）→ DEFAULT_PREFERENCE', () => {
    localStorage.setItem(SKIN_STORAGE_KEY, JSON.stringify({ selection: 42, randomPool: 'nope' }))
    const store = useSkinStore()
    expect(store.preference).toEqual(DEFAULT_PREFERENCE)
    expect(store.activeSkin).toBe('aurora')

    setActivePinia(createPinia())
    localStorage.setItem(SKIN_STORAGE_KEY, JSON.stringify({ selection: 'wave', randomPool: [1, 2] }))
    const second = useSkinStore()
    expect(second.preference).toEqual(DEFAULT_PREFERENCE)
  })

  it('selection 为未知皮肤 id：偏好原样保留，解析回退极光', () => {
    localStorage.setItem(SKIN_STORAGE_KEY, JSON.stringify({ selection: 'no-such-skin', randomPool: ['aurora'] }))
    const store = useSkinStore()
    expect(store.preference.selection).toBe('no-such-skin')
    expect(store.activeSkin).toBe('aurora')
    expect(store.currentSkin).toBe('aurora')
  })

  it('注入 storage：换肤只写入注入实现，不触碰 window.localStorage', () => {
    const storage = fakeStorage()
    const UseStore = createSkinStore(storage, () => 0)
    const store = UseStore()
    store.select('prismaticFlow')
    const saved = JSON.parse(storage.dump()[SKIN_STORAGE_KEY] as string)
    expect(saved.selection).toBe('prismaticFlow')
    expect(localStorage.getItem(SKIN_STORAGE_KEY), '不得写入默认 storage').toBeNull()
  })

  it('load() 重新读取 storage 并按其重新解析生效皮肤', () => {
    const storage = fakeStorage()
    const UseStore = createSkinStore(storage, () => 0)
    const store = UseStore()
    store.select('grid')
    // 外部直接改写持久化数据（模拟另一窗口同步）后重载。
    storage.setItem(SKIN_STORAGE_KEY, JSON.stringify({ selection: 'meteor', randomPool: ['meteor'] }))
    store.load()
    expect(store.preference).toEqual({ selection: 'meteor', randomPool: ['meteor'] })
    expect(store.activeSkin).toBe('meteor')
    expect(store.previewSkin).toBeNull()
  })

  it('load() 读到损坏数据时回退默认偏好', () => {
    const storage = fakeStorage({ [SKIN_STORAGE_KEY]: 'broken{' })
    const UseStore = createSkinStore(storage, () => 0)
    const store = UseStore()
    store.select('wave')
    storage.setItem(SKIN_STORAGE_KEY, 'broken{')
    store.load()
    expect(store.preference).toEqual(DEFAULT_PREFERENCE)
    expect(store.activeSkin).toBe('aurora')
  })
})
