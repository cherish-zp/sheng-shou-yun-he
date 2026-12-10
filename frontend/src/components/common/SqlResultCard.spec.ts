import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { nextTick } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import { CSV_MIME, JSONL_MIME, XLSX_MIME } from '@/utils/export'
import { setApi, type Api } from '@/api/client'
import { type InsertTarget } from '@/utils/insertSql'
import { useToastStore } from '@/store/toast'
import SqlResultCard from './SqlResultCard.vue'

// saveFile 打到后端/Wails,这里 mock 掉只断言参数;exportCsv/exportJsonl 用真实实现。
const saveFileMock = vi.hoisted(() => vi.fn())
vi.mock('@/utils/export', async () => {
  const actual = await vi.importActual<typeof import('@/utils/export')>('@/utils/export')
  return { ...actual, saveFile: saveFileMock }
})

const baseProps = {
  statement: 'SELECT * FROM t WHERE x = 1',
  durationMs: 12 as number | null,
  columns: [
    { name: 'id', type: 'Int32' },
    { name: 'name' },
  ],
  rows: [
    ['1', 'a'],
    [null, "O'Brien"],
  ] as (string | null)[][],
  insertTarget: { database: 'db1', table: 't1' } as InsertTarget | null,
  exportName: 'query-result',
}

function mountCard(overrides: Record<string, unknown> = {}): VueWrapper {
  const pinia = createPinia()
  setActivePinia(pinia)
  return mount(SqlResultCard, {
    props: { ...baseProps, ...overrides },
    global: { plugins: [pinia] },
  })
}

// jsdom 没有剪贴板,按用例注入/移除。
function useClipboard(writeText?: ReturnType<typeof vi.fn>): void {
  Object.defineProperty(navigator, 'clipboard', {
    value: writeText ? { writeText } : undefined,
    configurable: true,
  })
}

const execCommandMock = vi.fn(() => true)

beforeEach(() => {
  saveFileMock.mockReset()
  useClipboard(undefined)
  execCommandMock.mockClear()
  localStorage.removeItem('dbclient-insert-opts')
  Object.defineProperty(document, 'execCommand', {
    value: execCommandMock,
    configurable: true,
    writable: true,
  })
})

describe('SqlResultCard', () => {
  it('头部渲染:语句摘要、时长与行数、成功状态点', () => {
    const wrapper = mountCard()
    expect(wrapper.find('[data-test="result-card"]').exists()).toBe(true)
    expect(wrapper.find('[data-test="result-toggle"]').text()).toContain('SELECT * FROM t WHERE x = 1')
    expect(wrapper.find('[data-test="result-meta"]').text()).toBe('12 ms · 2 行')
    expect(wrapper.find('[data-test="result-status-dot"].ok').exists()).toBe(true)
  })

  it('无时长/有错误时的状态点与 meta', () => {
    const wrapper = mountCard({ durationMs: null })
    expect(wrapper.find('[data-test="result-meta"]').text()).toBe('2 行')
    expect(wrapper.find('[data-test="result-status-dot"].none').exists()).toBe(true)
    const failed = mountCard({ error: 'boom' })
    expect(failed.find('[data-test="result-status-dot"].fail').exists()).toBe(true)
  })

  it('点击语句摘要展开全文,再次点击收起', async () => {
    const wrapper = mountCard()
    await wrapper.find('[data-test="result-toggle"]').trigger('click')
    expect(wrapper.find('.stmt-full').text()).toBe('SELECT * FROM t WHERE x = 1')
    await wrapper.find('[data-test="result-toggle"]').trigger('click')
    expect(wrapper.find('.stmt-full').exists()).toBe(false)
  })

  it('错误结果:渲染错误卡(等宽文本 + 复制),不渲染表格', async () => {
    useClipboard(vi.fn(async () => undefined))
    const wrapper = mountCard({ error: 'Syntax error near FROM' })
    const errorCard = wrapper.find('[data-test="result-error"]')
    expect(errorCard.exists()).toBe(true)
    expect(errorCard.text()).toContain('Syntax error near FROM')
    expect(wrapper.find('[data-test="result-table"]').exists()).toBe(false)
    await wrapper.find('[data-test="result-error-copy"]').trigger('click')
    await flushPromises()
    expect(navigator.clipboard?.writeText).toHaveBeenCalledWith('Syntax error near FROM')
    expect(useToastStore().message).toBe('已复制错误信息')
  })

  it('复制为 INSERT:写入剪贴板并 toast', async () => {
    const writeText = vi.fn(async () => undefined)
    useClipboard(writeText)
    const wrapper = mountCard()
    await wrapper.find('[data-test="result-copy-insert"]').trigger('click')
    await flushPromises()
    expect(writeText).toHaveBeenCalledWith(
      "INSERT INTO `db1`.`t1` (`id`, `name`) VALUES\n(1, 'a'), (NULL, 'O''Brien');",
    )
    expect(useToastStore().message).toBe('已复制 INSERT 语句')
  })

  it('无 insertTarget:复制为 INSERT 禁用并提示仅单表可生成,点击不复制', async () => {
    const writeText = vi.fn(async () => undefined)
    useClipboard(writeText)
    const wrapper = mountCard({ insertTarget: null })
    const btn = wrapper.find('[data-test="result-copy-insert"]')
    expect(btn.attributes('disabled')).toBeDefined()
    expect(btn.attributes('title')).toBe('仅单表查询结果可生成')
    await btn.trigger('click')
    await flushPromises()
    expect(writeText).not.toHaveBeenCalled()
  })

  it('复制为 CSV:含表头与全部行,不带 BOM', async () => {
    const writeText = vi.fn(async () => undefined)
    useClipboard(writeText)
    const wrapper = mountCard()
    await wrapper.find('[data-test="result-copy-csv"]').trigger('click')
    await flushPromises()
    // null → 空单元格;csvField 仅对含逗号/引号/换行的字段加引号。
    expect(writeText).toHaveBeenCalledWith("id,name\n1,a\n,O'Brien")
    expect(useToastStore().message).toBe('已复制 CSV')
  })

  it('clipboard.writeText 失败 → 降级 execCommand,仍 toast', async () => {
    const writeText = vi.fn(async () => {
      throw new Error('denied')
    })
    useClipboard(writeText)
    const wrapper = mountCard()
    await wrapper.find('[data-test="result-copy-csv"]').trigger('click')
    await flushPromises()
    expect(execCommandMock).toHaveBeenCalledWith('copy')
    expect(useToastStore().message).toBe('已复制 CSV')
  })

  it('无 clipboard API → 直接走 execCommand 降级', async () => {
    const wrapper = mountCard()
    await wrapper.find('[data-test="result-copy-csv"]').trigger('click')
    await flushPromises()
    expect(execCommandMock).toHaveBeenCalledWith('copy')
    expect(useToastStore().message).toBe('已复制 CSV')
  })

  it('导出 CSV:saveFile(exportName, 带 BOM 的 CSV, text/csv)', async () => {
    const wrapper = mountCard()
    await wrapper.find('[data-test="result-export-csv"]').trigger('click')
    await flushPromises()
    expect(saveFileMock).toHaveBeenCalledTimes(1)
    expect(saveFileMock).toHaveBeenCalledWith('query-result', "\uFEFFid,name\n1,a\n,O'Brien", CSV_MIME)
  })

  it('导出 JSONL:saveFile(exportName, 列名对象逐行 JSON, application/x-ndjson),null 保留', async () => {
    const wrapper = mountCard()
    await wrapper.find('[data-test="result-export-jsonl"]').trigger('click')
    await flushPromises()
    const expected = [
      { id: '1', name: 'a' },
      { id: null, name: "O'Brien" },
    ]
      .map((o) => JSON.stringify(o))
      .join('\n')
    expect(saveFileMock).toHaveBeenCalledWith('query-result', expected, JSONL_MIME)
  })

  it('导出 XLSX:buildResultXLSX(列名/行/表名) 后 saveBinaryFile(exportName, base64, xlsx mime),null 行原样上送', async () => {
    // 'ABC' 的 base64;[]byte 绑定经 Wails JSON 传输为 base64 字符串。
    const buildXlsx = vi.fn(async () => 'QUJD')
    const saveBinary = vi.fn(async () => '/tmp/out.xlsx')
    setApi({ buildResultXLSX: buildXlsx, saveBinaryFile: saveBinary } as unknown as Api)
    const wrapper = mountCard()
    await wrapper.find('[data-test="result-export-xlsx"]').trigger('click')
    await flushPromises()
    // Blob/下载在 jsdom 不可断言,断言到两次 API 调用为止;rows 只含当前
    // 已拉取的行(分页导出语义与 CSV 相同)。
    expect(buildXlsx).toHaveBeenCalledTimes(1)
    expect(buildXlsx).toHaveBeenCalledWith({
      columns: ['id', 'name'],
      rows: [
        ['1', 'a'],
        [null, "O'Brien"],
      ],
      sheet_name: 'query-result',
    })
    expect(saveBinary).toHaveBeenCalledTimes(1)
    expect(saveBinary).toHaveBeenCalledWith({
      filename: 'query-result',
      content_base64: 'QUJD',
      mime: XLSX_MIME,
    })
    // 保存走后端二进制对话框,不经过文本版 saveFile。
    expect(saveFileMock).not.toHaveBeenCalled()
  })

  it('导出 XLSX 失败(buildResultXLSX 拒绝):toast 提示,不触发保存', async () => {
    setApi({
      buildResultXLSX: vi.fn(async () => {
        throw new Error('boom')
      }),
    } as unknown as Api)
    const wrapper = mountCard()
    await wrapper.find('[data-test="result-export-xlsx"]').trigger('click')
    await flushPromises()
    expect(useToastStore().message).toContain('导出 XLSX 失败')
  })

  it('表格:行号 1 起、单元格悬浮全文、NULL 显示为空', () => {
    const wrapper = mountCard()
    const rows = wrapper.findAll('[data-test="result-row"]')
    expect(rows).toHaveLength(2)
    const cells0 = rows[0].findAll('td')
    expect(cells0[0].text()).toBe('1') // # 行号列
    expect(cells0[1].text()).toBe('1')
    expect(cells0[1].attributes('title')).toBe('1')
    const cells1 = rows[1].findAll('td')
    expect(cells1[1].text()).toBe('')
    expect(cells1[1].attributes('title')).toBe('NULL')
    expect(cells1[2].text()).toBe("O'Brien")
  })

  it('空行集:显示「0 行」,meta 为 0 行', () => {
    const wrapper = mountCard({ rows: [] })
    expect(wrapper.find('[data-test="result-empty"]').text()).toBe('0 行')
    expect(wrapper.find('[data-test="result-meta"]').text()).toBe('12 ms · 0 行')
  })

  it('表头:字段类型在字段名下方第二行展示,无类型的列不展示', () => {
    const wrapper = mountCard()
    const heads = wrapper.findAll('thead th')
    expect(heads[1].text()).toContain('id')
    expect(heads[1].find('[data-test="col-type"]').text()).toBe('Int32')
    expect(heads[2].text()).toContain('name')
    expect(heads[2].find('[data-test="col-type"]').exists()).toBe(false)
  })

  it('玻璃化:sticky 表头用半透明玻璃底 bg-glass-head,不残留实色 bg-muted', () => {
    const wrapper = mountCard()
    const heads = wrapper.findAll('thead th')
    expect(heads.length).toBeGreaterThan(0)
    for (const th of heads) {
      expect(th.classes()).toContain('sticky')
      expect(th.classes()).toContain('bg-glass-head')
      expect(th.classes()).not.toContain('bg-muted')
    }
    // 卡片包裹层带玻璃阴影。
    expect(wrapper.find('[data-test="result-card"]').classes()).toContain('shadow-glass')
  })

  it('单元格双击 emit cell-dblclick(row, col)', async () => {
    const wrapper = mountCard()
    const row1 = wrapper.findAll('[data-test="result-row"]')[1]
    await row1.findAll('td')[1].trigger('dblclick')
    expect(wrapper.emitted('cell-dblclick')?.[0]).toEqual([1, 0])
  })

  it('编辑态:匹配单元格渲染 input,回车提交原样值', async () => {
    const wrapper = mountCard({ editing: { row: 1, col: 1, draft: " new draft " } })
    const input = wrapper.find('[data-test="result-cell-editor"]')
    expect(input.exists()).toBe(true)
    expect((input.element as HTMLInputElement).value).toBe(' new draft ')
    await input.trigger('keydown.enter')
    expect(wrapper.emitted('edit-commit')?.[0]).toEqual([' new draft '])
  })

  it('编辑态:Esc 与 blur 均 emit edit-cancel,非匹配单元格无输入框', async () => {
    const wrapper = mountCard({ editing: { row: 0, col: 0, draft: 'x' } })
    const input = wrapper.find('[data-test="result-cell-editor"]')
    await input.trigger('keydown.esc')
    expect(wrapper.emitted('edit-cancel')).toHaveLength(1)
    await input.trigger('blur')
    expect(wrapper.emitted('edit-cancel')).toHaveLength(2)
  })

  it('编辑态:仅匹配的单元格渲染输入框', () => {
    const wrapper = mountCard({ editing: { row: 0, col: 0, draft: 'x' } })
    expect(wrapper.findAll('[data-test="result-cell-editor"]')).toHaveLength(1)
    expect(wrapper.find('[data-test="result-row"] [data-test="result-cell-editor"]').exists()).toBe(true)
  })

  // 回归:编辑框是覆盖在原单元格上的 textarea 浮层——td 进入编辑态时转为
  // relative,textarea 尺寸由双击瞬间记录的 td 像素宽高内联锁定(行高列宽
  // 纹丝不动),jsdom 下测量值为 0 则不注入内联尺寸。
  it('编辑态:渲染 textarea 浮层,td 转 relative 且双击走记录尺寸的路径', async () => {
    const wrapper = mountCard({ editing: { row: 0, col: 1, draft: 'new value' } })
    const editor = wrapper.find('[data-test="result-cell-editor"]')
    expect(editor.element.tagName).toBe('TEXTAREA')
    const row0 = wrapper.findAll('[data-test="result-row"]')[0]
    const editingTd = row0.findAll('td').find((td) => td.classes().includes('cell-editing'))
    expect(editingTd).toBeDefined()
    expect(editingTd!.classes()).toContain('cell-editing')
    // 双击路径(记录尺寸后 emit)。
    await row0.findAll('td')[2].trigger('dblclick')
    expect(wrapper.emitted('cell-dblclick')?.length).toBeGreaterThan(0)
  })
})

describe('SqlResultCard — 行选择与 INSERT 选项', () => {
  // 三列数据,首列 id 为主键,便于断言主键列剥离。
  const pkBase = {
    columns: [
      { name: 'id', type: 'Int32' },
      { name: 'name' },
      { name: 'ts', type: 'String' },
    ],
    rows: [
      ['1', 'a', 'x'],
      ['2', 'b', 'y'],
      ['3', 'c', 'z'],
    ] as (string | null)[][],
    insertTarget: { database: 'db1', table: 't1' } as InsertTarget | null,
    selectable: true,
    primaryKey: ['id'],
  }

  function checkedOf(wrapper: VueWrapper, test: string): number {
    return wrapper
      .findAll(`[data-test="${test}"]`)
      .filter((c) => (c.element as HTMLInputElement).checked).length
  }

  it('默认不可选:不渲染行复选框、全选框与已选计数', () => {
    const wrapper = mountCard()
    expect(wrapper.find('[data-test="row-check-all"]').exists()).toBe(false)
    expect(wrapper.find('[data-test="row-check"]').exists()).toBe(false)
    expect(wrapper.find('[data-test="selected-count"]').exists()).toBe(false)
  })

  it('selectable:表头全选框位于 # 列后,每行一个复选框', () => {
    const wrapper = mountCard(pkBase)
    const headCells = wrapper.find('thead tr').findAll('th')
    expect(headCells[0].text()).toBe('#')
    expect(headCells[1].find('[data-test="row-check-all"]').exists()).toBe(true)
    expect(wrapper.findAll('[data-test="row-check"]')).toHaveLength(3)
  })

  it('勾选单行:已选计数显示「已选 N 行」;取消勾选后隐藏', async () => {
    const wrapper = mountCard(pkBase)
    const checks = wrapper.findAll('[data-test="row-check"]')
    await checks[0].setValue()
    expect(checkedOf(wrapper, 'row-check')).toBe(1)
    const count = wrapper.find('[data-test="selected-count"]')
    expect(count.exists()).toBe(true)
    expect(count.text()).toBe('已选 1 行')
    await checks[0].setValue(false)
    expect(wrapper.find('[data-test="selected-count"]').exists()).toBe(false)
  })

  it('表头全选框:勾选全选,再点清空', async () => {
    const wrapper = mountCard(pkBase)
    const all = wrapper.find('[data-test="row-check-all"]')
    await all.setValue()
    expect(checkedOf(wrapper, 'row-check')).toBe(3)
    expect(wrapper.find('[data-test="selected-count"]').text()).toBe('已选 3 行')
    await all.setValue(false)
    expect(checkedOf(wrapper, 'row-check')).toBe(0)
    expect(wrapper.find('[data-test="selected-count"]').exists()).toBe(false)
  })

  it('rows 变化清空已选', async () => {
    const wrapper = mountCard(pkBase)
    await wrapper.findAll('[data-test="row-check"]')[0].setValue()
    expect(wrapper.find('[data-test="selected-count"]').exists()).toBe(true)
    await wrapper.setProps({ rows: [['9', 'z', 'w']] as (string | null)[][] })
    expect(wrapper.find('[data-test="selected-count"]').exists()).toBe(false)
    expect(checkedOf(wrapper, 'row-check')).toBe(0)
  })

  it('复制 INSERT:默认剔除主键列(列与值同步裁剪)', async () => {
    const writeText = vi.fn(async () => undefined)
    useClipboard(writeText)
    const wrapper = mountCard(pkBase)
    await wrapper.find('[data-test="result-copy-insert"]').trigger('click')
    await flushPromises()
    expect(writeText).toHaveBeenCalledWith(
      "INSERT INTO `db1`.`t1` (`name`, `ts`) VALUES\n('a', 'x'), ('b', 'y'), ('c', 'z');",
    )
  })

  it('复制 INSERT:勾选行后仅复制勾选行(仍剔除主键列)', async () => {
    const writeText = vi.fn(async () => undefined)
    useClipboard(writeText)
    const wrapper = mountCard(pkBase)
    const checks = wrapper.findAll('[data-test="row-check"]')
    await checks[0].setValue()
    await checks[2].setValue()
    await wrapper.find('[data-test="result-copy-insert"]').trigger('click')
    await flushPromises()
    expect(writeText).toHaveBeenCalledWith(
      "INSERT INTO `db1`.`t1` (`name`, `ts`) VALUES\n('a', 'x'), ('c', 'z');",
    )
  })

  it('点下拉箭头展开选项面板(两个开关),再点收起', async () => {
    const wrapper = mountCard(pkBase)
    expect(wrapper.find('[data-test="insert-opt-pk"]').exists()).toBe(false)
    await wrapper.find('[data-test="insert-opts"]').trigger('click')
    expect(wrapper.find('[data-test="insert-opt-pk"]').exists()).toBe(true)
    expect(wrapper.find('[data-test="insert-opt-perrow"]').exists()).toBe(true)
    await wrapper.find('[data-test="insert-opts"]').trigger('click')
    expect(wrapper.find('[data-test="insert-opt-pk"]').exists()).toBe(false)
  })

  it('选项「包含主键列」开启后复制包含主键列', async () => {
    const writeText = vi.fn(async () => undefined)
    useClipboard(writeText)
    const wrapper = mountCard(pkBase)
    await wrapper.find('[data-test="insert-opts"]').trigger('click')
    await wrapper.find('[data-test="insert-opt-pk"]').setValue()
    await wrapper.find('[data-test="result-copy-insert"]').trigger('click')
    await flushPromises()
    expect(writeText).toHaveBeenCalledWith(
      "INSERT INTO `db1`.`t1` (`id`, `name`, `ts`) VALUES\n(1, 'a', 'x'), (2, 'b', 'y'), (3, 'c', 'z');",
    )
  })

  it('选项「每行单独 INSERT」开启后按每行一条语句复制', async () => {
    const writeText = vi.fn(async () => undefined)
    useClipboard(writeText)
    const wrapper = mountCard(pkBase)
    await wrapper.find('[data-test="insert-opts"]').trigger('click')
    await wrapper.find('[data-test="insert-opt-perrow"]').setValue()
    await wrapper.find('[data-test="result-copy-insert"]').trigger('click')
    await flushPromises()
    expect(writeText).toHaveBeenCalledWith(
      [
        "INSERT INTO `db1`.`t1` (`name`, `ts`) VALUES ('a', 'x');",
        "INSERT INTO `db1`.`t1` (`name`, `ts`) VALUES ('b', 'y');",
        "INSERT INTO `db1`.`t1` (`name`, `ts`) VALUES ('c', 'z');",
      ].join('\n'),
    )
  })

  it('选项持久化 localStorage,重挂载后保留', async () => {
    const wrapper = mountCard(pkBase)
    await wrapper.find('[data-test="insert-opts"]').trigger('click')
    await wrapper.find('[data-test="insert-opt-perrow"]').setValue()
    expect(JSON.parse(localStorage.getItem('dbclient-insert-opts') ?? '')).toEqual({
      includePK: false,
      perRow: true,
    })
    const again = mountCard(pkBase)
    await again.find('[data-test="insert-opts"]').trigger('click')
    expect((again.find('[data-test="insert-opt-perrow"]').element as HTMLInputElement).checked).toBe(true)
    expect((again.find('[data-test="insert-opt-pk"]').element as HTMLInputElement).checked).toBe(false)
  })

  it('primaryKey 为空:主键开关禁用并提示「未识别到主键列」,复制包含全部列', async () => {
    const writeText = vi.fn(async () => undefined)
    useClipboard(writeText)
    const wrapper = mountCard({ ...pkBase, primaryKey: [] })
    await wrapper.find('[data-test="insert-opts"]').trigger('click')
    const pkToggle = wrapper.find('[data-test="insert-opt-pk"]')
    expect(pkToggle.attributes('disabled')).toBeDefined()
    expect(pkToggle.attributes('title')).toBe('未识别到主键列')
    await wrapper.find('[data-test="result-copy-insert"]').trigger('click')
    await flushPromises()
    expect(writeText).toHaveBeenCalledWith(
      "INSERT INTO `db1`.`t1` (`id`, `name`, `ts`) VALUES\n(1, 'a', 'x'), (2, 'b', 'y'), (3, 'c', 'z');",
    )
  })

  it('勾选与选项不影响导出:CSV 仍为全部数据列(无行号/勾选列)', async () => {
    const wrapper = mountCard(pkBase)
    await wrapper.findAll('[data-test="row-check"]')[0].setValue()
    await wrapper.find('[data-test="result-export-csv"]').trigger('click')
    await flushPromises()
    expect(saveFileMock).toHaveBeenCalledWith(
      'query-result',
      '\uFEFFid,name,ts\n1,a,x\n2,b,y\n3,c,z',
      CSV_MIME,
    )
  })
})

describe('SqlResultCard — 服务端分页总数', () => {
  it('totalRows ≥ 0 时头部显示「共 N 条」(千分位)', () => {
    const wrapper = mountCard({ totalRows: 12345, rows: [['1', 'a']] })
    expect(wrapper.find('[data-test="result-meta"]').text()).toBe('12 ms · 共 12,345 条 · 1 行')
    wrapper.unmount()
  })

  it('totalRows 为 -1(无法计数)或缺省(未启用分页)时展示不变', () => {
    const neg = mountCard({ totalRows: -1 })
    expect(neg.find('[data-test="result-meta"]').text()).toBe('12 ms · 2 行')
    neg.unmount()
    const none = mountCard()
    expect(none.find('[data-test="result-meta"]').text()).toBe('12 ms · 2 行')
    none.unmount()
  })
})

describe('SqlResultCard — 行首删除按钮', () => {
  const deleteBase = {
    columns: [
      { name: 'id', type: 'Int32' },
      { name: 'name' },
    ],
    rows: [
      ['1', 'a'],
      ['2', 'b'],
    ] as (string | null)[][],
  }

  it('不传 rowDelete:不渲染删除按钮', () => {
    const wrapper = mountCard(deleteBase)
    expect(wrapper.find('[data-test="btn-row-delete"]').exists()).toBe(false)
    expect(wrapper.find('.row-action').exists()).toBe(false)
  })

  it('传 rowDelete 且 hint 为 null:每行渲染可删按钮,title 为「删除该行」,点击回调 delete(行下标)', async () => {
    const del = vi.fn()
    const wrapper = mountCard({ ...deleteBase, rowDelete: { hint: () => null, delete: del } })
    const btns = wrapper.findAll('[data-test="btn-row-delete"]')
    expect(btns).toHaveLength(2)
    expect(btns[0].attributes('disabled')).toBeUndefined()
    expect(btns[0].attributes('title')).toBe('删除该行')
    await btns[1].trigger('click')
    expect(del).toHaveBeenCalledTimes(1)
    expect(del).toHaveBeenCalledWith(1)
  })

  it('hint 非空:按钮禁用且 title 展示原因,点击不回调', async () => {
    const del = vi.fn()
    const wrapper = mountCard({
      ...deleteBase,
      rowDelete: { hint: (i: number) => (i === 0 ? '该表无主键' : null), delete: del },
    })
    const btns = wrapper.findAll('[data-test="btn-row-delete"]')
    expect(btns[0].attributes('disabled')).toBeDefined()
    expect(btns[0].attributes('title')).toBe('该表无主键')
    await btns[0].trigger('click')
    expect(del).not.toHaveBeenCalled()
    // 同一卡片内 hint 为 null 的行仍可删。
    expect(btns[1].attributes('disabled')).toBeUndefined()
    await btns[1].trigger('click')
    expect(del).toHaveBeenCalledWith(1)
  })

  it('按钮列位于行号列之后,行内单元格下标不受影响', () => {
    const wrapper = mountCard({ ...deleteBase, rowDelete: { hint: () => null, delete: vi.fn() } })
    const headCells = wrapper.find('thead tr').findAll('th')
    expect(headCells[0].text()).toBe('#')
    expect(headCells[1].classes()).toContain('row-action')
    expect(headCells[2].text()).toContain('id')
    const firstRowCells = wrapper.findAll('[data-test="result-row"]')[0].findAll('td')
    expect(firstRowCells[0].text()).toBe('1') // 行号
    expect(firstRowCells[1].classes()).toContain('row-action')
    expect(firstRowCells[2].text()).toBe('1') // id 数据列
  })
})

describe('SqlResultCard — 行编辑(+/−/✓/✕)', () => {
  const editBase = {
    columns: [
      { name: 'id', type: 'int' },
      { name: 'name', type: 'varchar' },
    ],
    rows: [
      ['1', 'a'],
      ['2', 'b'],
    ] as (string | null)[][],
    selectable: true,
    primaryKey: ['id'],
    insertTarget: { database: 'db1', table: 't1' } as InsertTarget | null,
  }

  // rowEdit 能力桩:每个回调都是 spy,断言卡片只在正确的时机调用它们。
  function rowEditStub(overrides: Record<string, unknown> = {}): Record<string, unknown> {
    return {
      enabled: true,
      disabledHint: '生产安全模式下禁止修改数据',
      pendingNewRows: [] as (string | null)[][],
      pendingDeleteRows: [] as number[],
      canCommit: false,
      commitHint: '没有待提交的更改',
      addRow: vi.fn(),
      removeSelected: vi.fn(),
      commit: vi.fn(),
      discard: vi.fn(),
      applyPaste: vi.fn(),
      ...overrides,
    }
  }

  function pasteEvent(text: string): Event {
    const evt = new Event('paste', { bubbles: true, cancelable: true })
    Object.defineProperty(evt, 'clipboardData', { value: { getData: () => text } })
    return evt
  }

  it('未传 rowEdit:不渲染行编辑按钮组,⌘C 不拦截剪贴板', async () => {
    const writeText = vi.fn(async () => undefined)
    useClipboard(writeText)
    const wrapper = mountCard(editBase)
    expect(wrapper.find('[data-test="btn-row-add"]').exists()).toBe(false)
    expect(wrapper.find('[data-test="btn-row-delete-selected"]').exists()).toBe(false)
    expect(wrapper.find('[data-test="btn-rows-commit"]').exists()).toBe(false)
    expect(wrapper.find('[data-test="btn-rows-discard"]').exists()).toBe(false)
    await wrapper.find('[data-test="result-card"]').trigger('keydown', { key: 'c', metaKey: true })
    await flushPromises()
    expect(writeText).not.toHaveBeenCalled()
  })

  it('传入 rowEdit:渲染四个图标按钮,点击回调对应能力', async () => {
    const re = rowEditStub({ pendingNewRows: [[null, null]] })
    const wrapper = mountCard({ ...editBase, rowEdit: re })
    expect(wrapper.find('[data-test="btn-row-add"]').attributes('disabled')).toBeUndefined()
    expect(wrapper.find('[data-test="btn-row-delete-selected"]').attributes('disabled')).toBeUndefined()
    expect(wrapper.find('[data-test="btn-rows-discard"]').attributes('disabled')).toBeUndefined()
    await wrapper.find('[data-test="btn-row-add"]').trigger('click')
    expect(re.addRow).toHaveBeenCalledTimes(1)
    await wrapper.find('[data-test="btn-rows-discard"]').trigger('click')
    expect(re.discard).toHaveBeenCalledTimes(1)
  })

  it('enabled=false:全部按钮禁用且 title 为 disabledHint,点击不回调', async () => {
    const re = rowEditStub({ enabled: false })
    const wrapper = mountCard({ ...editBase, rowEdit: re })
    for (const t of ['btn-row-add', 'btn-row-delete-selected', 'btn-rows-commit', 'btn-rows-discard']) {
      const btn = wrapper.find(`[data-test="${t}"]`)
      expect(btn.attributes('disabled')).toBeDefined()
      expect(btn.attributes('title')).toBe('生产安全模式下禁止修改数据')
      await btn.trigger('click')
    }
    expect(re.addRow).not.toHaveBeenCalled()
    expect(re.removeSelected).not.toHaveBeenCalled()
    expect(re.commit).not.toHaveBeenCalled()
    expect(re.discard).not.toHaveBeenCalled()
  })

  it('− 按钮:无主键时禁用并提示,有勾选行时回调 removeSelected(勾选下标)', async () => {
    const re = rowEditStub()
    const noPk = mountCard({ ...editBase, primaryKey: [], rowEdit: re })
    const minus = noPk.find('[data-test="btn-row-delete-selected"]')
    expect(minus.attributes('disabled')).toBeDefined()
    expect(minus.attributes('title')).toContain('主键')
    noPk.unmount()

    const wrapper = mountCard({ ...editBase, rowEdit: re })
    await wrapper.findAll('[data-test="row-check"]')[1].setValue()
    await wrapper.find('[data-test="btn-row-delete-selected"]').trigger('click')
    expect(re.removeSelected).toHaveBeenCalledWith([1])
  })

  it('✓ 按钮:canCommit=false 禁用且 title=commitHint;canCommit=true 点击回调 commit', async () => {
    const re = rowEditStub({ canCommit: false, commitHint: '缺少必填列: id' })
    const wrapper = mountCard({ ...editBase, rowEdit: re })
    const commit = wrapper.find('[data-test="btn-rows-commit"]')
    expect(commit.attributes('disabled')).toBeDefined()
    expect(commit.attributes('title')).toBe('缺少必填列: id')
    await commit.trigger('click')
    expect(re.commit).not.toHaveBeenCalled()

    const re2 = rowEditStub({ canCommit: true })
    const ok = mountCard({ ...editBase, rowEdit: re2 })
    await ok.find('[data-test="btn-rows-commit"]').trigger('click')
    expect(re2.commit).toHaveBeenCalledTimes(1)
  })

  it('pendingNewRows 渲染为主体行后的绿色待插入行,行号接续', () => {
    const re = rowEditStub({ pendingNewRows: [[null, 'n/a']] })
    const wrapper = mountCard({ ...editBase, rowEdit: re })
    const pend = wrapper.findAll('[data-test="pending-row"]')
    expect(pend).toHaveLength(1)
    expect(pend[0].classes().join(' ')).toContain('bg-success')
    const tds = pend[0].findAll('td')
    expect(tds[0].text()).toBe('3') // 行号接续主体 2 行
    expect(tds.at(-1)!.text()).toBe('n/a')
  })

  it('pendingDeleteRows:主体行红色删除线,复选框强制勾选并禁用,未标记行不受影响', () => {
    const re = rowEditStub({ pendingDeleteRows: [1] })
    const wrapper = mountCard({ ...editBase, rowEdit: re })
    const rows = wrapper.findAll('[data-test="result-row"]')
    expect(rows[1].classes().join(' ')).toContain('bg-destructive')
    expect(rows[1].findAll('td').at(-1)!.classes().join(' ')).toContain('line-through')
    const check = rows[1].find('[data-test="row-check"]')
    expect((check.element as HTMLInputElement).checked).toBe(true)
    expect(check.attributes('disabled')).toBeDefined()
    expect((rows[0].find('[data-test="row-check"]').element as HTMLInputElement).disabled).toBe(false)
  })

  it('pending 行单元格点击进入行内输入,粘贴 TSV 矩形按锚点列回调 applyPaste', async () => {
    const re = rowEditStub({ pendingNewRows: [['a', null]] })
    const wrapper = mountCard({ ...editBase, rowEdit: re })
    const pend = wrapper.find('[data-test="pending-row"]')
    const cells = pend.findAll('[data-test="result-cell"]')
    await cells[1].trigger('click')
    const input = pend.find('[data-test="pending-cell-input"]')
    expect(input.exists()).toBe(true)
    ;(input.element as HTMLInputElement).dispatchEvent(pasteEvent('x\t<null>\n'))
    await nextTick()
    expect(re.applyPaste).toHaveBeenCalledWith({ pendingRow: 0, col: 1, block: [['x', null]] })
    // 粘贴后关闭行内输入。
    expect(pend.find('[data-test="pending-cell-input"]').exists()).toBe(false)
  })

  it('pending 输入框键入即时更新:以 1×1 块回调 applyPaste,空值映射 null', async () => {
    const re = rowEditStub({ pendingNewRows: [[null, null]] })
    const wrapper = mountCard({ ...editBase, rowEdit: re })
    await wrapper.find('[data-test="pending-row"]').findAll('[data-test="result-cell"]')[0].trigger('click')
    const input = wrapper.find('[data-test="pending-cell-input"]')
    await input.setValue('hello')
    expect(re.applyPaste).toHaveBeenCalledWith({ pendingRow: 0, col: 0, block: [['hello']] })
    await input.setValue('')
    expect(re.applyPaste).toHaveBeenLastCalledWith({ pendingRow: 0, col: 0, block: [[null]] })
  })

  it('点击(锚点)+Shift 点击(扩展)选中矩形,⌘C 经 buildTsv 写剪贴板', async () => {
    const writeText = vi.fn(async () => undefined)
    useClipboard(writeText)
    const wrapper = mountCard({ ...editBase, rowEdit: rowEditStub() })
    const cells0 = wrapper.findAll('[data-test="result-row"]')[0].findAll('[data-test="result-cell"]')
    await cells0[0].trigger('click')
    await cells0[1].trigger('click', { shiftKey: true })
    await wrapper.find('[data-test="result-card"]').trigger('keydown', { key: 'c', metaKey: true })
    await flushPromises()
    expect(writeText).toHaveBeenCalledWith('1\ta')
    expect(useToastStore().message).toBe('已复制 TSV')
  })

  it('无选中时 ⌘C 不拦截(剪贴板不被写入)', async () => {
    const writeText = vi.fn(async () => undefined)
    useClipboard(writeText)
    const wrapper = mountCard({ ...editBase, rowEdit: rowEditStub() })
    await wrapper.find('[data-test="result-card"]').trigger('keydown', { key: 'c', metaKey: true })
    await flushPromises()
    expect(writeText).not.toHaveBeenCalled()
  })

  // —— DataGrip 式整行操作流:点击行号 = 选中整行;pending 行行号 = 粘贴锚点 ——

  it('点击主体行行号:该行全部数据列进入选区高亮,⌘C 复制整行数据列 TSV(行号不入内)', async () => {
    const writeText = vi.fn(async () => undefined)
    useClipboard(writeText)
    const rows = [['1', 'a'], [null, "O'Brien"]] as (string | null)[][]
    const wrapper = mountCard({ ...editBase, rows, rowEdit: rowEditStub() })
    await wrapper.findAll('[data-test="result-row"]')[1].find('[data-test="row-num"]').trigger('click')
    for (const c of wrapper.findAll('[data-test="result-row"]')[1].findAll('[data-test="result-cell"]')) {
      expect(c.classes()).toContain('bg-primary/10')
    }
    for (const c of wrapper.findAll('[data-test="result-row"]')[0].findAll('[data-test="result-cell"]')) {
      expect(c.classes()).not.toContain('bg-primary/10')
    }
    await wrapper.find('[data-test="result-card"]').trigger('keydown', { key: 'c', metaKey: true })
    await flushPromises()
    // 整行数据列 TSV:null → <null>;行号数字不在复制文本里。
    expect(writeText).toHaveBeenCalledWith("<null>\tO'Brien")
    expect(useToastStore().message).toBe('已复制 TSV')
    wrapper.unmount()
  })

  it('Shift+点击两行号:行区间选区(起止行全部数据列)并整体复制', async () => {
    const writeText = vi.fn(async () => undefined)
    useClipboard(writeText)
    const rows = [['1', 'a'], [null, "O'Brien"]] as (string | null)[][]
    const wrapper = mountCard({ ...editBase, rows, rowEdit: rowEditStub() })
    const rownum = (i: number) => wrapper.findAll('[data-test="result-row"]')[i].find('[data-test="row-num"]')
    await rownum(0).trigger('click')
    await rownum(1).trigger('click', { shiftKey: true })
    for (const row of wrapper.findAll('[data-test="result-row"]')) {
      for (const c of row.findAll('[data-test="result-cell"]')) {
        expect(c.classes()).toContain('bg-primary/10')
      }
    }
    await wrapper.find('[data-test="result-card"]').trigger('keydown', { key: 'c', metaKey: true })
    await flushPromises()
    expect(writeText).toHaveBeenCalledWith("1\ta\n<null>\tO'Brien")
    wrapper.unmount()
  })

  it('点击 pending 行行号:pending 行整行高亮并成为粘贴锚点,document paste 多行 TSV 一次铺多条,单行只铺锚点行', async () => {
    const re = rowEditStub({ pendingNewRows: [[null, null]] })
    const wrapper = mountCard({ ...editBase, rowEdit: re })
    await wrapper.find('[data-test="pending-row"]').find('[data-test="row-num"]').trigger('click')
    for (const c of wrapper.find('[data-test="pending-row"]').findAll('[data-test="result-cell"]')) {
      expect(c.classes()).toContain('bg-primary/10')
    }
    const evt = new Event('paste', { bubbles: true, cancelable: true })
    Object.defineProperty(evt, 'clipboardData', { value: { getData: () => 'x\ty\nz\tw' } })
    document.dispatchEvent(evt)
    await nextTick()
    expect(re.applyPaste).toHaveBeenCalledTimes(1)
    expect(re.applyPaste).toHaveBeenCalledWith({ pendingRow: 0, col: 0, block: [['x', 'y'], ['z', 'w']] })
    expect(evt.defaultPrevented).toBe(true)
    // 单行 TSV 只铺锚点行(1×2 块,<null> 还原为 null)。
    const single = new Event('paste', { bubbles: true, cancelable: true })
    Object.defineProperty(single, 'clipboardData', { value: { getData: () => 'q\t<null>' } })
    document.dispatchEvent(single)
    await nextTick()
    expect(re.applyPaste).toHaveBeenLastCalledWith({ pendingRow: 0, col: 0, block: [['q', null]] })
    wrapper.unmount()
  })

  it('document paste 的 target 是 INPUT 时跳过(input 自身路径唯一),不拦截默认行为', async () => {
    const re = rowEditStub({ pendingNewRows: [[null, null]] })
    const wrapper = mountCard({ ...editBase, rowEdit: re })
    await wrapper.find('[data-test="pending-row"]').find('[data-test="row-num"]').trigger('click')
    const input = document.createElement('input')
    document.body.appendChild(input)
    const evt = new Event('paste', { bubbles: true, cancelable: true })
    Object.defineProperty(evt, 'clipboardData', { value: { getData: () => 'x\ty' } })
    input.dispatchEvent(evt)
    await nextTick()
    expect(re.applyPaste).not.toHaveBeenCalled()
    expect(evt.defaultPrevented).toBe(false)
    input.remove()
    wrapper.unmount()
  })

  it('未传 rowEdit:行号点击仍整行选区+⌘C 复制(通用能力),document paste 不生效', async () => {
    const writeText = vi.fn(async () => undefined)
    useClipboard(writeText)
    const wrapper = mountCard(editBase)
    await wrapper.findAll('[data-test="result-row"]')[0].find('[data-test="row-num"]').trigger('click')
    for (const c of wrapper.findAll('[data-test="result-row"]')[0].findAll('[data-test="result-cell"]')) {
      expect(c.classes()).toContain('bg-primary/10')
    }
    await wrapper.find('[data-test="result-card"]').trigger('keydown', { key: 'c', metaKey: true })
    await flushPromises()
    expect(writeText).toHaveBeenCalledWith('1\ta')
    // 未选中 pending 行(此处无 rowEdit):document paste 不拦截默认行为。
    const evt = new Event('paste', { bubbles: true, cancelable: true })
    Object.defineProperty(evt, 'clipboardData', { value: { getData: () => 'x\ty' } })
    document.dispatchEvent(evt)
    await nextTick()
    expect(evt.defaultPrevented).toBe(false)
    wrapper.unmount()
  })
})
