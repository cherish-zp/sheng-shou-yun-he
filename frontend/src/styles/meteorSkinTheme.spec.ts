import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * meteor 皮肤换装契约（第八轮补全）：皮肤此前只换背景动画，主题令牌
 * （按钮/输入框/弹层/表格/栏底色）仍随 data-theme（浅色主题下白底刺眼、
 * 白面层把星空盖住）。本契约锁定「meteor 皮肤挂进星夜令牌体系」：
 * 与 starry-flow 主题共用 :is([data-theme="starry-flow"], [data-skin="meteor"])
 * 作用域（data-skin 由 useSkinBootstrap 同步到根元素）。
 *
 * CSS 级联无法在 jsdom 断言，按项目先例（spec.spec.ts 硬编码 tokens.css 值）
 * 采用文件文本契约：防止误删换装挂载点导致浅色主题 + meteor 回到白底观感。
 */

// vitest 可能从 frontend/ 或仓库根启动：探测含 src/styles 的根，任何 cwd 下稳定。
const root = ['.', 'frontend'].map((d) => resolve(process.cwd(), d)).find((d) => existsSync(resolve(d, 'src/styles/theme-starry-flow.css'))) ?? process.cwd()
const read = (rel: string): string => readFileSync(resolve(root, rel), 'utf-8')
const THEME = 'src/styles/theme-starry-flow.css'
const SCOPE = ':is([data-theme="starry-flow"], [data-skin="meteor"])'

describe('meteor 皮肤星夜换装契约', () => {
  it('星夜令牌块挂载 meteor 皮肤：:root 作用域含 data-skin="meteor"', () => {
    const css = read(THEME)
    expect(css).toContain(':root:is([data-theme="starry-flow"], [data-skin="meteor"])')
  })

  it('换装令牌覆盖关键面：根透明（星空透出）/星空蓝主按钮/深蓝侧栏/深蓝弹层', () => {
    const css = read(THEME)
    expect(css).toContain('--background: transparent')
    expect(css).toContain('--primary: #7c9cff')
    expect(css).toContain('--sidebar: var(--bg-surface)')
    expect(css).toContain('--popover: var(--bg-elevated)')
  })

  it('控件令牌换装契约：--ui-control-* 不随语义令牌联动，星夜下必须深蓝玻璃底+亮字（否则 default/outline 按钮白底刺眼、ghost 按钮深字叠深底不可读）', () => {
    const css = read(THEME)
    expect(css).toContain('--ui-control-bg: rgb(30 38 78 / 0.55)')
    expect(css).toContain('--ui-control-border: rgb(255 255 255 / 0.14)')
    expect(css).toContain('--ui-control-text: var(--text-primary)')
    expect(css).toContain('--ui-control-text-muted: var(--text-tertiary)')
    // 浅色默认白底不得残留于星夜令牌块。
    expect(css).not.toContain('--ui-control-bg: #ffffff')
  })

  it('玻璃降密契约：--glass-blur 为 blur(12px)——24px 模糊核对点状星物理抹除，星夜体系内所有玻璃统一降密', () => {
    const css = read(THEME)
    expect(css).toMatch(/--glass-blur:\s*blur\(12px\)/)
    expect(css).not.toMatch(/--glass-blur:\s*blur\(24px\)/)
  })

  it('面层覆盖（根透明/侧栏玻璃/顶栏/底栏深色玻璃）挂双作用域', () => {
    const css = read(THEME)
    // :root 块之外的组件规则统一 :is(...) 前缀（.layout/.sidebar/header/footer）。
    const componentRules = css.split(':root:is(').slice(1).join(':root:is(')
    void componentRules
    expect(css).toContain(`${SCOPE} .layout`)
    expect(css).toContain(`${SCOPE} .sidebar,`)
    expect(css).toContain(`${SCOPE} header[style*="--wails-draggable"]`)
    expect(css).toContain(`${SCOPE} footer.status-bar`)
  })

  it('主题精修组件全部挂双作用域：消息表格/SQL 文件栏/状态栏', () => {
    expect(read('src/components/kafka/MessageBrowser.vue')).toContain('[data-skin="meteor"]')
    expect(read('src/components/layout/QueryFilesPanel.vue')).toContain('[data-skin="meteor"]')
    expect(read('src/components/layout/StatusBar.vue')).toContain('[data-skin="meteor"]')
  })

  // --- 第九轮:左右栏与中间区同观感 + 流心分割线 ---------------------------------

  /** 取 css 中从某选择器起始到收尾大括号的规则块文本（找不到返回 ''）。 */
  function ruleBlock(css: string, startMarker: string): string {
    const at = css.indexOf(startMarker)
    if (at === -1) return ''
    const end = css.indexOf('}', at)
    return css.slice(at, end + 1)
  }

  it('左右栏透明化契约：与中间区同观感——零面层/零 blur/边框让位流心/text-shadow 可读性兜底', () => {
    const css = read(THEME)
    const block = ruleBlock(css, `${SCOPE} .sidebar,`)
    expect(block, 'sidebar/files-sidebar 星夜规则块存在').not.toBe('')
    expect(block).toContain('background: transparent')
    expect(block).toContain('backdrop-filter: none')
    expect(block).toContain('-webkit-backdrop-filter: none')
    expect(block).toContain('border-color: transparent')
    expect(block).toContain('text-shadow: 0 1px 2px rgb(0 0 0 / 0.5)')
  })

  it('SQL 文件栏内层面板透明化（.files-panel 不再叠 --bg-surface）', () => {
    const css = read('src/components/layout/QueryFilesPanel.vue')
    const block = ruleBlock(css, `${SCOPE} .files-panel`)
    expect(block).not.toBe('')
    expect(block).toContain('background: transparent')
  })

  it('流心分割线契约：2px 竖轨 + 亮头尾迹向下循环（transform 合成器动画、双线错峰、hover/拖拽增亮）', () => {
    const css = read(THEME)
    // 亮头在下、尾迹拖上（向下流动观感）的渐变配方挂在 ::after。
    const streak = ruleBlock(css, `${SCOPE} .sidebar-resizer::after,`)
    expect(streak).not.toBe('')
    expect(streak).toContain('width: 2px')
    expect(streak).toContain('box-shadow: 0 0 10px rgb(124 156 255 / 0.6)')
    expect(streak).toContain('animation: resizer-streak-fall')
    // 双线错峰（右栏负延迟）——独立规则块。
    expect(css).toMatch(/\.files-resizer::after \{\s*animation-delay: -2\.2s;/)
    // 关键帧只动 transform（translateY 无缝循环），不动 top/height。
    const kfs = css.slice(css.indexOf('@keyframes resizer-streak-fall'))
    expect(kfs).toContain('translateY(-100%)')
    expect(kfs).toContain('translateY(100%)')
    // hover 与拖拽中增亮。
    expect(css).toContain(`${SCOPE} .sidebar-resizer:hover::after,`)
    expect(css).toContain(`${SCOPE} .layout.resizing .sidebar-resizer::after,`)
  })

  // --- 第九轮补丁:弹窗浮层令牌化 ----------------------------------------------
  // 换装把 --background 设为 transparent(星空透过三栏),而弹窗卡片用面层令牌
  // bg-background → 全透明不可读。弹窗必须用浮层令牌 bg-popover(--bg-elevated
  // 深蓝 0.88 高不透明保可读,与命令面板/下拉菜单同语言);遮罩统一补轻 blur 聚焦。

  /** 弹窗文件清单(卡片底色契约对象)。 */
  const DIALOG_FILES = [
    'src/components/settings/SettingsPanel.vue',
    'src/components/connection/NewConnectionModal.vue',
    'src/components/common/ConfirmDialog.vue',
    'src/components/docs/DocsDialog.vue',
    'src/components/layout/UpdateDialog.vue',
    'src/components/kafka/ProducerPanel.vue',
  ]

  it('全部弹窗卡片改用浮层令牌 bg-popover(不再有 bg-background/80 透明卡片)', () => {
    for (const rel of DIALOG_FILES) {
      const text = read(rel)
      expect(text, `${rel} 不得再用 bg-background/80 透明卡片`).not.toContain('bg-background/80')
      expect(text, `${rel} 卡片应挂浮层令牌 bg-popover`).toContain('bg-popover')
    }
    // 设置弹窗主卡片原本是裸 bg-background(transparent 全透的直接元凶)。
    const settings = read(DIALOG_FILES[0]!)
    expect(settings).not.toContain('border-border bg-background text-foreground')
    // ES 索引设置弹窗(挂 ConnectionTree)同步浮层化。
    expect(read('src/components/common/ConnectionTree.vue')).toContain('es-settings-modal')
    expect(read('src/components/common/ConnectionTree.vue')).toMatch(/es-settings-modal[^>]*bg-popover/)
  })

  it('设置弹窗内部的面层引用同步浮层化(皮肤缩略图标签 bg-background/60)', () => {
    const settings = read(DIALOG_FILES[0]!)
    expect(settings).not.toContain('bg-background/60')
  })

  it('全部弹窗遮罩统一轻 blur 聚焦(bg-black/50 遮罩带 backdrop-blur-[2px])', () => {
    for (const rel of DIALOG_FILES) {
      const text = read(rel)
      expect(text, `${rel} 遮罩应带 backdrop-blur-[2px]`).toMatch(
        /fixed inset-0[^"<>]*bg-black\/50[^"<>]*backdrop-blur-\[2px\]|fixed inset-0[^"<>]*backdrop-blur-\[2px\][^"<>]*bg-black\/50/,
      )
    }
  })
})
