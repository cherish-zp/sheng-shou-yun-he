import { afterEach, describe, expect, it, vi } from 'vitest'
import { mount, type VueWrapper } from '@vue/test-utils'
import TableDataGrid from './TableDataGrid.vue'
import { buildTsv } from '@/utils/tsv'
import { copyTextToClipboard } from '@/utils/clipboard'

// ⌘C 复制经 copyTextToClipboard 写剪贴板:mock 该模块,断言调用参数。
vi.mock('@/utils/clipboard', () => ({ copyTextToClipboard: vi.fn(async () => true) }))
const copyMock = vi.mocked(copyTextToClipboard)

// 两列基础形状:id 为主键列(带 badge),name 普通列。
const cols = [
  { name: 'id', type: 'int', is_in_primary_key: true },
  { name: 'name', type: 'varchar(64)', comment: '名称' },
]
const rows = [
  ['1', 'alice'],
  [null, 'bob'],
]

function baseProps(over: Record<string, unknown> = {}) {
  return {
    testPrefix: 't',
    columns: cols,
    rows,
    loading: false,
    colTitle: (c: { name: string }) => c.name,
    cellTitle: () => '',
    ...over,
  }
}

function bodyRows(w: VueWrapper) {
  return w.findAll('[data-test="t-row"]')
}
function bodyCells(w: VueWrapper, row: number) {
  return bodyRows(w)[row].findAll('[data-test="t-cell"]')
}
function pendingRows(w: VueWrapper) {
  return w.findAll('[data-test="pending-row"]')
}
function pendingCells(w: VueWrapper, row: number) {
  return pendingRows(w)[row].findAll('[data-test="t-cell"]')
}
function checks(w: VueWrapper) {
  return w.findAll('[data-test="row-check"]')
}

// Wails WebView 无 navigator.clipboard.readText 权限:pending 输入框监听原生
// paste 事件读 clipboardData,测试用同构事件注入文本。
function firePaste(el: Element, text: string): void {
  const evt = new Event('paste', { bubbles: true, cancelable: true })
  Object.defineProperty(evt, 'clipboardData', { value: { getData: () => text } })
  el.dispatchEvent(evt)
}

function fireCopy(el: Element, meta = true): void {
  el.dispatchEvent(new KeyboardEvent('keydown', { key: 'c', metaKey: meta, ctrlKey: !meta, bubbles: true, cancelable: true }))
}

afterEach(() => {
  copyMock.mockClear()
  document.body.innerHTML = ''
})

describe('TableDataGrid 向后兼容(不传新增 props)', () => {
  it('不渲染复选框列与 pending 行,现有结构零变化', () => {
    const w = mount(TableDataGrid, { props: baseProps() })
    expect(w.find('[data-test="row-check"]').exists()).toBe(false)
    expect(w.find('[data-test="row-check-all"]').exists()).toBe(false)
    expect(w.find('[data-test="pending-row"]').exists()).toBe(false)
    expect(bodyRows(w)).toHaveLength(2)
    expect(bodyCells(w, 0).map((c) => c.text())).toEqual(['1', 'alice'])
  })

  it('空表仍渲染默认空态行', () => {
    const w = mount(TableDataGrid, { props: baseProps({ rows: [] }) })
    expect(w.find('[data-test="t-grid-empty"]').exists()).toBe(true)
  })

  it('cellSelection 关闭时 ⌘C 不写剪贴板(不拦截默认行为)', async () => {
    const w = mount(TableDataGrid, { props: baseProps(), attachTo: document.body })
    await bodyCells(w, 0)[0].trigger('click')
    fireCopy(bodyCells(w, 0)[0].element)
    await vi.waitFor(() => {
      expect(copyMock).not.toHaveBeenCalled()
    })
    w.unmount()
  })
})

describe('TableDataGrid 玻璃化', () => {
  it('sticky 表头用半透明玻璃底 bg-glass-head,不残留实色 bg-muted(防滚动透字又不挡背景)', () => {
    const w = mount(TableDataGrid, { props: baseProps() })
    const heads = w.findAll('thead th')
    expect(heads.length).toBeGreaterThan(0)
    for (const th of heads) {
      expect(th.classes()).toContain('sticky')
      expect(th.classes()).toContain('bg-glass-head')
      expect(th.classes()).not.toContain('bg-muted')
    }
  })
})

describe('TableDataGrid 新行(批量插入)', () => {
  it('pendingRows 渲染在主体行之后并绿色高亮', () => {
    const w = mount(TableDataGrid, { props: baseProps({ pendingRows: [['9', 'new']] }) })
    expect(bodyRows(w)).toHaveLength(2)
    expect(pendingRows(w)).toHaveLength(1)
    const tr = pendingRows(w)[0]
    expect(tr.classes()).toContain('bg-success/10')
    expect(pendingCells(w, 0).map((c) => c.text())).toEqual(['9', 'new'])
  })

  it('空表带 pendingRows 时不渲染默认空态行', () => {
    const w = mount(TableDataGrid, { props: baseProps({ rows: [], pendingRows: [[null, null]] }) })
    expect(w.find('[data-test="t-grid-empty"]').exists()).toBe(false)
    expect(pendingRows(w)).toHaveLength(1)
    expect(pendingCells(w, 0)[0].text()).toBe('NULL')
  })

  it('pending 单元格点击进入行内输入,输入流式 emit pending-cell-edit,回车收起', async () => {
    const w = mount(TableDataGrid, { props: baseProps({ pendingRows: [['9', 'new']] }) })
    await pendingCells(w, 0)[1].trigger('click')
    const input = w.find('[data-test="pending-cell-input"]')
    expect(input.exists()).toBe(true)
    expect((input.element as HTMLInputElement).value).toBe('new')
    await input.setValue('changed')
    expect(w.emitted('pending-cell-edit')).toEqual([[{ row: 0, col: 1, value: 'changed' }]])
    await input.trigger('keydown.enter')
    expect(w.find('[data-test="pending-cell-input"]').exists()).toBe(false)
  })

  it('pending 单元格 paste:parseTsv 矩形按锚点外发并收起输入框', async () => {
    const w = mount(TableDataGrid, { props: baseProps({ pendingRows: [['9', 'new']] }) })
    await pendingCells(w, 0)[0].trigger('click')
    const input = w.find('[data-test="pending-cell-input"]')
    expect(input.exists()).toBe(true)
    firePaste(input.element, 'a\tb\nc\t<null>')
    await vi.waitFor(() => {
      expect(w.emitted('pending-paste')).toEqual([[{ row: 0, col: 0, block: [['a', 'b'], ['c', null]] }]])
    })
    expect(w.find('[data-test="pending-cell-input"]').exists()).toBe(false)
  })
})

describe('TableDataGrid 待删行标记', () => {
  it('pendingDeleteRows 主体行红色底色 + 单元格删除线', () => {
    const w = mount(TableDataGrid, { props: baseProps({ pendingDeleteRows: [1] }) })
    const trs = bodyRows(w)
    expect(trs[0].classes()).not.toContain('bg-destructive/10')
    expect(trs[1].classes()).toContain('bg-destructive/10')
    expect(bodyCells(w, 1)[0].classes()).toContain('line-through')
    expect(bodyCells(w, 0)[0].classes()).not.toContain('line-through')
  })

  it('selectable 渲染行首复选框:勾选变化 emit selection-change', async () => {
    const w = mount(TableDataGrid, { props: baseProps({ selectable: true, selectedRows: [1] }) })
    const boxes = checks(w)
    expect(boxes).toHaveLength(2)
    expect((boxes[0].element as HTMLInputElement).checked).toBe(false)
    expect((boxes[1].element as HTMLInputElement).checked).toBe(true)
    await boxes[0].setValue(true)
    expect(w.emitted('selection-change')?.at(-1)).toEqual([[0, 1]])
    // 受控契约:父级按 emit 回写 selectedRows 后,取消第 2 行勾选只剩第 1 行。
    await w.setProps({ selectedRows: [0, 1] })
    await checks(w)[1].setValue(false)
    expect(w.emitted('selection-change')?.at(-1)).toEqual([[0]])
  })

  it('表头全选/清空', async () => {
    const w = mount(TableDataGrid, { props: baseProps({ selectable: true, selectedRows: [] }) })
    const all = w.find('[data-test="row-check-all"]')
    expect(all.exists()).toBe(true)
    await all.setValue(true)
    expect(w.emitted('selection-change')?.at(-1)).toEqual([[0, 1]])
    // 已全选时点击 = 清空。
    const w2 = mount(TableDataGrid, { props: baseProps({ selectable: true, selectedRows: [0, 1] }) })
    await w2.find('[data-test="row-check-all"]').setValue(false)
    expect(w2.emitted('selection-change')?.at(-1)).toEqual([[]])
  })

  it('待删行复选框强制勾选且禁用(防止再改动)', () => {
    const w = mount(TableDataGrid, { props: baseProps({ selectable: true, selectedRows: [], pendingDeleteRows: [0] }) })
    const boxes = checks(w)
    expect((boxes[0].element as HTMLInputElement).checked).toBe(true)
    expect((boxes[0].element as HTMLInputElement).disabled).toBe(true)
    expect((boxes[1].element as HTMLInputElement).disabled).toBe(false)
  })
})

describe('TableDataGrid 单元格选区与 ⌘C 复制', () => {
  it('点击=锚点,Shift+点击=扩展,选区可视高亮,⌘C 经 buildTsv 写剪贴板', async () => {
    const w = mount(TableDataGrid, { props: baseProps({ cellSelection: true }), attachTo: document.body })
    await bodyCells(w, 0)[0].trigger('click')
    expect(bodyCells(w, 0)[0].classes()).toContain('cell-selected')
    await bodyCells(w, 1)[1].trigger('click', { shiftKey: true })
    for (const td of [bodyCells(w, 0)[0], bodyCells(w, 0)[1], bodyCells(w, 1)[0], bodyCells(w, 1)[1]]) {
      expect(td.classes()).toContain('cell-selected')
    }
    fireCopy(bodyCells(w, 1)[1].element)
    await vi.waitFor(() => {
      expect(copyMock).toHaveBeenCalledWith(buildTsv([rows[0], rows[1]]))
    })
    w.unmount()
  })

  it('单格选中 ⌘C 只复制该格;无选区时不写剪贴板', async () => {
    const w = mount(TableDataGrid, { props: baseProps({ cellSelection: true }), attachTo: document.body })
    // 无选区:不拦截。
    fireCopy(bodyCells(w, 0)[0].element)
    await vi.waitFor(() => {
      expect(copyMock).not.toHaveBeenCalled()
    })
    await bodyCells(w, 1)[0].trigger('click')
    fireCopy(bodyCells(w, 1)[0].element)
    await vi.waitFor(() => {
      expect(copyMock).toHaveBeenCalledWith(buildTsv([[null]]))
    })
    w.unmount()
  })

  it('选区可扩展进 pending 行,⌘C 覆盖 pending 行值;Shift+点击不开编辑器', async () => {
    const w = mount(TableDataGrid, {
      props: baseProps({ cellSelection: true, pendingRows: [['9', 'new']] }),
      attachTo: document.body,
    })
    await bodyCells(w, 1)[0].trigger('click')
    await pendingCells(w, 0)[1].trigger('click', { shiftKey: true })
    expect(w.find('[data-test="pending-cell-input"]').exists()).toBe(false)
    fireCopy(pendingCells(w, 0)[1].element)
    await vi.waitFor(() => {
      expect(copyMock).toHaveBeenCalledWith(buildTsv([rows[1], ['9', 'new']]))
    })
    w.unmount()
  })

  it('编辑输入框内 ⌘C 不被拦截(保留原生复制)', async () => {
    const w = mount(TableDataGrid, {
      props: baseProps({ cellSelection: true, pendingRows: [['9', 'new']] }),
      attachTo: document.body,
    })
    await pendingCells(w, 0)[0].trigger('click')
    const input = w.find('[data-test="pending-cell-input"]')
    expect(input.exists()).toBe(true)
    fireCopy(input.element)
    await vi.waitFor(() => {
      expect(copyMock).not.toHaveBeenCalled()
    })
    w.unmount()
  })
})
