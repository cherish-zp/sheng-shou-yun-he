import { describe, expect, it } from 'vitest'
import {
  applyPaste,
  emptyRow,
  missingRequiredColumns,
  primaryKeyValueText,
  type RowEditColumn,
} from './rowEdit'

function col(overrides: Partial<RowEditColumn> & { name: string }): RowEditColumn {
  return {
    nullable: true,
    hasDefault: false,
    autoIncrement: false,
    defaultValue: null,
    ...overrides,
  }
}

describe('emptyRow', () => {
  it('有默认值的列预填 default_value', () => {
    const cols = [
      col({ name: 'status', hasDefault: true, defaultValue: 'active' }),
      col({ name: 'score', hasDefault: true, defaultValue: '0' }),
    ]
    expect(emptyRow(cols)).toEqual(['active', '0'])
  })
  it('自增列填 null(即使携带默认值元数据)', () => {
    const cols = [
      col({ name: 'id', autoIncrement: true, hasDefault: true, defaultValue: '1' }),
    ]
    expect(emptyRow(cols)).toEqual([null])
  })
  it('可空无默认与 NOT NULL 无默认均填 null,不在此报错', () => {
    const cols = [
      col({ name: 'note', nullable: true }),
      col({ name: 'must', nullable: false }),
    ]
    expect(emptyRow(cols)).toEqual([null, null])
  })
})

describe('missingRequiredColumns', () => {
  const cols = [
    col({ name: 'id', autoIncrement: true }),
    col({ name: 'tenant', nullable: false }),
    col({ name: 'created', nullable: false, hasDefault: true, defaultValue: 'NOW()' }),
    col({ name: 'note', nullable: true }),
  ]
  it('返回 NOT NULL 且无默认且当前值为 null 的列名', () => {
    expect(missingRequiredColumns([null, null, null, null], cols)).toEqual(['tenant'])
  })
  it('NOT NULL 无默认列已填值则不缺', () => {
    expect(missingRequiredColumns([null, 'acme', null, null], cols)).toEqual([])
  })
  it('NOT NULL 有默认列即使值为 null 也不缺', () => {
    const only = [col({ name: 'created', nullable: false, hasDefault: true })]
    expect(missingRequiredColumns([null], only)).toEqual([])
  })
  it('可空列值为 null 不缺', () => {
    const only = [col({ name: 'note', nullable: true })]
    expect(missingRequiredColumns([null], only)).toEqual([])
  })
})

describe('applyPaste', () => {
  it('从非 (0,0) 锚点铺入,锚点左侧与未覆盖格保留原值', () => {
    const rows = [
      ['a', 'b', 'c'],
      ['d', 'e', 'f'],
    ]
    const out = applyPaste(rows, 1, 1, [['X', 'Y']])
    expect(out).toEqual([
      ['a', 'b', 'c'],
      ['d', 'X', 'Y'],
    ])
  })
  it('块超出已有行数时以全 null 行补齐', () => {
    const rows = [['a']]
    const out = applyPaste(rows, 0, 0, [['1'], ['2'], ['3']])
    expect(out).toEqual([['1'], ['2'], ['3']])
    expect(applyPaste(rows, 1, 0, [['p'], ['q']])).toEqual([['a'], ['p'], ['q']])
  })
  it('补齐的新行在块覆盖之外为 null', () => {
    const rows = [['a', 'b']]
    const out = applyPaste(rows, 1, 1, [['X']])
    // 新行宽度与网格一致(2 列),第 0 列块未覆盖 → null
    expect(out).toEqual([['a', 'b'], [null, 'X']])
  })
  it('块超出网格宽度的部分忽略,不越界加列', () => {
    const rows = [['a', 'b']]
    const out = applyPaste(rows, 0, 0, [['1', '2', '3', '4']])
    expect(out).toEqual([['1', '2']])
  })
  it('锚点行右侧块未覆盖的格保留原值', () => {
    const rows = [['a', 'b', 'c']]
    const out = applyPaste(rows, 0, 0, [['X']])
    expect(out).toEqual([['X', 'b', 'c']])
  })
  it('不可变:返回新数组且入参不被修改', () => {
    const rows = [
      ['a', 'b'],
      ['c', 'd'],
    ]
    const block = [['X', 'Y']]
    const rowsSnapshot = JSON.parse(JSON.stringify(rows))
    const out = applyPaste(rows, 0, 1, block)
    expect(rows).toEqual(rowsSnapshot)
    expect(block).toEqual([['X', 'Y']])
    expect(out).not.toBe(rows)
    expect(out[0]).not.toBe(rows[0])
  })
})

describe('primaryKeyValueText', () => {
  const columns = [{ name: 'id' }, { name: 'tenant' }, { name: 'note' }]
  it('按 pkNames 顺序以 列名=值 格式、", " 连接', () => {
    expect(primaryKeyValueText(['tenant', 'id'], columns, ['1', 'it', 'x'])).toBe(
      'tenant=it, id=1',
    )
  })
  it('null 值显示 <null>', () => {
    expect(primaryKeyValueText(['id'], columns, [null, 'it', 'x'])).toBe('id=<null>')
  })
  it('主键不在 columns 中显示 ?', () => {
    expect(primaryKeyValueText(['org'], columns, ['1', 'it', 'x'])).toBe('org=?')
    expect(primaryKeyValueText(['id', 'org'], columns, ['1', 'it', 'x'])).toBe(
      'id=1, org=?',
    )
  })
  it('空主键列表返回空串', () => {
    expect(primaryKeyValueText([], columns, ['1'])).toBe('')
  })
})
