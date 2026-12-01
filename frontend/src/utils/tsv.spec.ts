import { describe, expect, it } from 'vitest'
import { buildTsv, parseTsv } from './tsv'

describe('buildTsv', () => {
  it('以 \t 分隔单元格、\n 连接行', () => {
    expect(buildTsv([['a', 'b'], ['c', 'd']])).toBe('a\tb\nc\td')
  })
  it('null 输出裸 <null> 字面量', () => {
    expect(buildTsv([[null, 'x']])).toBe('<null>\tx')
  })
  it('值恰好为 "<null>" 的字符串单元格加引号消歧', () => {
    expect(buildTsv([['<null>']])).toBe('"<null>"')
    // 与真 null 同场对比:裸的才是 null
    expect(buildTsv([[null, '<null>']])).toBe('<null>\t"<null>"')
  })
  it('含 \\t、\\n、引号的单元格按 CSV 约定加引号且内部引号双写', () => {
    expect(buildTsv([['a\tb']])).toBe('"a\tb"')
    expect(buildTsv([['a\nb']])).toBe('"a\nb"')
    expect(buildTsv([['say "hi"']])).toBe('"say ""hi"""')
  })
  it('空串单元格不加引号原样输出', () => {
    expect(buildTsv([['', 'x']])).toBe('\tx')
  })
})

describe('parseTsv', () => {
  it('基本行列解析', () => {
    expect(parseTsv('a\tb\nc\td')).toEqual([['a', 'b'], ['c', 'd']])
  })
  it('单行单格无 \\t', () => {
    expect(parseTsv('hello')).toEqual([['hello']])
  })
  it('裸 <null> 还原为 null,带引号的 "<null>" 还原为字符串', () => {
    expect(parseTsv('<null>\t"<null>"')).toEqual([[null, '<null>']])
  })
  it('带引号单元格可含 \\t、\\n 与双写的引号', () => {
    expect(parseTsv('"a\tb"')).toEqual([['a\tb']])
    expect(parseTsv('"a\nb"')).toEqual([['a\nb']])
    expect(parseTsv('"say ""hi"""')).toEqual([['say "hi"']])
  })
  it('容忍 \\r\\n 行尾', () => {
    expect(parseTsv('a\tb\r\nc\td\r\n')).toEqual([['a', 'b'], ['c', 'd']])
  })
  it('结尾单个换行不产生空行,多余换行也容忍', () => {
    expect(parseTsv('a\n')).toEqual([['a']])
    expect(parseTsv('a\n\n\n')).toEqual([['a']])
    expect(parseTsv('a\nb')).toEqual([['a'], ['b']])
  })
  it('空串输入返回 []', () => {
    expect(parseTsv('')).toEqual([])
  })
  it('行内空单元格还原为空串而非 null', () => {
    expect(parseTsv('\t')).toEqual([['', '']])
  })
})

describe('buildTsv/parseTsv 往返无损', () => {
  // property 风格的多组固定用例:覆盖 null、"<null>" 字面串、\t/\n/引号、空串。
  // 注:序列化结果为空文本的退化行集(如 [[]]、[['']])不可往返——build 得到
  // 空串,而空串输入按规格解析为 [],故此类用例不列入。
  const cases: (string | null)[][][] = [
    [],
    [[null]],
    [['<null>']],
    [[null, '<null>', 'null', '']],
    [['a\tb', 'c\nd', 'e"f', 'g""h']],
    [['<null>', 'x\t<null>\n<null>', '"quoted"', null]],
    [
      ['id', 'name', 'note'],
      ['1', 'alice', 'hello\tworld'],
      [null, 'bob', null],
      ['3', '<null>', 'line1\nline2'],
    ],
    [['中文值', '带\t制表', '带\n换行', '带"引号', null, '<null>']],
    [['\r 单独回车', '正常']],
  ]
  it.each(cases.map((c) => [JSON.stringify(c), c] as const))(
    'roundtrip %s',
    (_, rows) => {
      expect(parseTsv(buildTsv(rows))).toEqual(rows)
    },
  )
})
