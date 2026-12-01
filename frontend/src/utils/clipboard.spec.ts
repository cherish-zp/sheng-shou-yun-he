import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { copyTextToClipboard } from './clipboard'

// 降级路径依赖 document.execCommand 与 body 挂载,jsdom 提供支持。
describe('copyTextToClipboard', () => {
  beforeEach(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: vi.fn().mockResolvedValue(undefined) },
    })
  })

  afterEach(() => {
    vi.restoreAllMocks()
    document.body.innerHTML = ''
  })

  it('navigator.clipboard 可用时直接写入成功', async () => {
    await expect(copyTextToClipboard('a\tb')).resolves.toBe(true)
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith('a\tb')
  })

  it('navigator.clipboard 写入失败时降级 execCommand 并成功', async () => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: vi.fn().mockRejectedValue(new Error('denied')) },
    })
    // jsdom 未实现 execCommand,以可写属性注入替身。
    const exec = vi.fn().mockReturnValue(true)
    Object.defineProperty(document, 'execCommand', { configurable: true, value: exec })
    await expect(copyTextToClipboard('x')).resolves.toBe(true)
    expect(exec).toHaveBeenCalledWith('copy')
    // 降级 textarea 必须清理,不残留 DOM。
    expect(document.querySelectorAll('textarea')).toHaveLength(0)
  })

  it('两条路径都失败时返回 false 不抛错', async () => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {} })
    const exec = vi.fn().mockImplementation(() => {
      throw new Error('unsupported')
    })
    Object.defineProperty(document, 'execCommand', { configurable: true, value: exec })
    await expect(copyTextToClipboard('x')).resolves.toBe(false)
  })
})
