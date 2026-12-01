// 数据网格复制/粘贴用的 TSV 序列化与解析(纯函数,无 Vue 依赖)。
//
// 约定:行以 \n 连接、单元格以 \t 分隔;null 序列化为裸 <null> 字面量;
// 值恰好等于 "<null>" 的字符串单元格加双引号包裹消歧(解析时带引号的
// 还原为字符串、裸 <null> 还原为 null);含 \t、\n 或 " 的单元格按 CSV
// 约定加引号并把内部 " 双写。往返满足 parseTsv(buildTsv(rows)) 深度等
// 于 rows。已知退化限制(规格使然):序列化结果为空文本的行集(如 [[]]
// 或 [['']])build 后得到空串,而空串输入按约定解析为 [],无法往返。

const NULL_TOKEN = '<null>'

// 单元格是否需要引号包裹:含分隔符、换行、引号,按 CSV 约定处理。
// 单独的 \r 不加引号——解析只把 \r\n 当行尾,裸 \r 原样保留,往返无损。
function needsQuoting(value: string): boolean {
  return /["\t\n]/.test(value)
}

function encodeCell(value: string | null): string {
  if (value === null) return NULL_TOKEN
  if (value === NULL_TOKEN) return `"${NULL_TOKEN}"`
  if (needsQuoting(value)) return `"${value.replace(/"/g, '""')}"`
  return value
}

export function buildTsv(rows: (string | null)[][]): string {
  return rows.map((row) => row.map(encodeCell).join('\t')).join('\n')
}

export function parseTsv(text: string): (string | null)[][] {
  if (text === '') return []
  // 结尾的行终止符(\n 或 \r\n,可重复)整体剥掉:末尾单个换行不产生空行,
  // 多余换行也容忍。引号内的换行不受影响——文本以引号结尾时不会被剥。
  let end = text.length
  while (end > 0 && text[end - 1] === '\n') {
    end--
    if (end > 0 && text[end - 1] === '\r') end--
  }
  if (end === 0) return []
  const rows: (string | null)[][] = []
  let row: (string | null)[] = []
  let i = 0

  const finishRow = () => {
    rows.push(row)
    row = []
  }
  // 单元格结束后的游标推进:\t 进入下一格;行尾(\n 或 \r\n)结束本行;
  // 游标到 end 则收尾。返回是否还有待解析的内容(下一格或下一行)。
  const advanceAfterCell = (): boolean => {
    if (i < end && text[i] === '\t') {
      i++
      return true
    }
    if (i < end && text[i] === '\r' && text[i + 1] === '\n') {
      i += 2
      finishRow()
      return i < end
    }
    if (i < end && text[i] === '\n') {
      i++
      finishRow()
      return i < end
    }
    finishRow()
    return false
  }

  let more = i < end
  while (more) {
    if (text[i] === '"') {
      // 带引号单元格:引号内可含 \t/\n/\r\n,双写引号还原为单个 "。
      // 带引号的一律还原为字符串(哪怕内容是 <null>)——这正是消歧手段。
      i++
      let buf = ''
      while (i < end) {
        if (text[i] === '"') {
          if (text[i + 1] === '"') {
            buf += '"'
            i += 2
          } else {
            i++
            break
          }
        } else {
          buf += text[i]
          i++
        }
      }
      // 容错:闭合引号后到分隔符之间的残余字符原样拼接(正常输出不会有)。
      while (
        i < end &&
        text[i] !== '\t' &&
        text[i] !== '\n' &&
        !(text[i] === '\r' && text[i + 1] === '\n')
      ) {
        buf += text[i]
        i++
      }
      row.push(buf)
    } else {
      // 裸单元格:读到 \t、\n 或 \r\n 为止;裸 <null> 还原为 null。
      let buf = ''
      while (
        i < end &&
        text[i] !== '\t' &&
        text[i] !== '\n' &&
        !(text[i] === '\r' && text[i + 1] === '\n')
      ) {
        buf += text[i]
        i++
      }
      row.push(buf === NULL_TOKEN ? null : buf)
    }
    more = advanceAfterCell()
  }
  return rows
}
