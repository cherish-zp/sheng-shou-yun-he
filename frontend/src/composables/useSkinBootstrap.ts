/**
 * 皮肤启动引导(App setup 内同步调用,先于首渲染):
 * 1. load() 同步重读 localStorage 偏好并按其解析生效皮肤(store 构造时已读
 *    一次,load 保证读到的是最新落盘值;同步执行保证首帧即生效皮肤,无闪烁);
 * 2. 「每次打开随机」模式对齐捕影「打开面板时抽一张」:rollForSummon() 抽
 *    一次并落库(与当前不同才 persist,语义在 store 内);
 * 3. 生效皮肤(含预览)同步到根元素 data-skin 属性——主题 CSS 的流星视觉
 *    作用域据此从 [data-theme="starry-flow"] 扩展到 [data-skin="meteor"]
 *    (第六轮「星夜流心」:换肤即时切换玻璃胶囊/竖条等细节样式)。
 */
import { watch } from 'vue'
import { useSkinStore } from '@/store/skin'

export function useSkinBootstrap(): void {
  const store = useSkinStore()
  store.load()
  if (store.isRandom) {
    store.rollForSummon()
  }
  const applySkinAttr = (skin: string): void => {
    document.documentElement.setAttribute('data-skin', skin)
  }
  applySkinAttr(store.currentSkin)
  watch(
    () => store.currentSkin,
    applySkinAttr,
  )
}
