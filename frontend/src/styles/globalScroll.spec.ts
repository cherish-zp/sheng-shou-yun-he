import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * 全局滚动锁定契约（bug 修复）：body 此前无 overflow: hidden 与
 * overscroll-behavior，WKWebView 的 macOS 弹性滚动允许整页拖动——星夜换装
 * 后 body 背景变 transparent，「连接 20 · 在线 1」状态栏下方一拖即把整页
 * 下拉（露底位移）。契约锁定 body 滚动锁定配方，防止回归。
 *
 * CSS 级联无法在 jsdom 断言，按项目先例采用文件文本契约。
 */

// vitest 可能从 frontend/ 或仓库根启动：探测含 src/styles 的根，任何 cwd 下稳定。
const root = ['.', 'frontend'].map((d) => resolve(process.cwd(), d)).find((d) => existsSync(resolve(d, 'src/styles/globals.css'))) ?? process.cwd()
const read = (rel: string): string => readFileSync(resolve(root, rel), 'utf-8')

describe('全局滚动锁定契约', () => {
  it('body 滚动锁定：overflow hidden + overscroll-behavior none（禁整页弹性下拉）', () => {
    const css = read('src/styles/globals.css')
    const at = css.indexOf('body {')
    expect(at, 'globals.css 存在 body 规则块').toBeGreaterThanOrEqual(0)
    const block = css.slice(at, css.indexOf('}', at) + 1)
    expect(block).toContain('overflow: hidden')
    expect(block).toContain('overscroll-behavior: none')
  })
})
