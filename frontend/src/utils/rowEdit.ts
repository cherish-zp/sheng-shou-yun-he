// 数据网格「新行编辑」纯函数(无 Vue 依赖)。列元数据由视图从
// MysqlTableColumn(api/types.ts)映射而来,此处不依赖 api 类型。

// 行编辑列元数据。
export interface RowEditColumn {
  name: string
  nullable: boolean
  hasDefault: boolean // default_value 非 null 即 true
  autoIncrement: boolean // extra 含 auto_increment
  // 列默认值文本(映射自 default_value)。emptyRow 预填需要原值,
  // 仅 hasDefault 布尔值表达不了「预填 default_value」,故在此携带。
  defaultValue: string | null
}

// 生成一条新行:自增列一律 null(由数据库生成);有默认值列预填
// default_value;其余(可空无默认 / NOT NULL 无默认)均 null——
// NOT NULL 无默认由 missingRequiredColumns 在提交前拦截,不在生成时报错。
export function emptyRow(cols: RowEditColumn[]): (string | null)[] {
  return cols.map((c) => {
    if (c.autoIncrement) return null
    if (c.hasDefault) return c.defaultValue
    return null
  })
}

// 返回「NOT NULL 且无默认值且当前值为 null」的列名数组,用于禁用提交
// 按钮并提示缺哪几列。
export function missingRequiredColumns(
  row: (string | null)[],
  cols: RowEditColumn[],
): string[] {
  return cols
    .filter(
      (c, i) => !c.nullable && !c.hasDefault && (row[i] === null || row[i] === undefined),
    )
    .map((c) => c.name)
}

// 把解析出的 TSV 矩形块从 (anchorRow, anchorCol) 锚点铺进 rows:
// 不可变(返回新数组,不改入参);行数不足 anchorRow+block.length 时以
// 全 null 行补齐;块超出网格宽度(已有行集的最大列数)的部分忽略;
// 锚点行原有内容中未被块覆盖的单元格保持原值。
export function applyPaste(
  rows: (string | null)[][],
  anchorRow: number,
  anchorCol: number,
  block: (string | null)[][],
): (string | null)[][] {
  let width = 0
  for (const r of rows) width = Math.max(width, r.length)
  const out: (string | null)[][] = []
  const totalRows = anchorRow + block.length
  for (let r = 0; r < totalRows; r++) {
    const src = r < rows.length ? rows[r] : []
    const blockRow = r - anchorRow
    const rowOut: (string | null)[] = []
    for (let c = 0; c < width; c++) {
      const blockCol = c - anchorCol
      const inBlock =
        blockRow >= 0 &&
        blockCol >= 0 &&
        blockRow < block.length &&
        blockCol < (block[blockRow]?.length ?? 0)
      if (inBlock) {
        rowOut.push(block[blockRow][blockCol])
      } else {
        rowOut.push(c < src.length ? src[c] : null)
      }
    }
    out.push(rowOut)
  }
  return out
}

// 拼主键值展示文本(确认弹窗用):按 pkNames 顺序取 row 对应单元格,
// 以 `列名=值` 格式、", " 连接;null 显示 <null>,主键名不在 columns
// 中显示 ?。
export function primaryKeyValueText(
  pkNames: string[],
  columns: { name: string }[],
  row: (string | null)[],
): string {
  return pkNames
    .map((pk) => {
      const idx = columns.findIndex((c) => c.name === pk)
      if (idx < 0) return `${pk}=?`
      const v = idx < row.length ? row[idx] : null
      return `${pk}=${v === null || v === undefined ? '<null>' : v}`
    })
    .join(', ')
}
