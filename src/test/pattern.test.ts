import { describe, expect, it } from 'vitest'
import { analyzePattern, computeSingleRow, flattenRow, MAX_REPEAT_COUNT } from '../domain/pattern'
import { buildNestedLace, buildSixStitchCheck, makeRow, repeat, stitch } from '../domain/examples'
import { chartColumns, displaySymbol, faceForRow } from '../domain/stitches'
import type { FlatOp, Pattern, PatternNode } from '../domain/types'

function patternOf(castOn: number, rows: PatternNode[][]): Pattern {
  return {
    id: 'p',
    name: 'test',
    revision: 1,
    castOn,
    rows: rows.map((nodes, i) => makeRow(nodes, `row ${i + 1}`)),
    createdAt: '',
    updatedAt: '',
  }
}

describe('stitch arithmetic', () => {
  it('6 针校验行 K [YO,D]x2 K 消耗 6 产出 6', () => {
    const analysis = analyzePattern(buildSixStitchCheck())
    const row = analysis.rows[0]
    expect(row.oldCount).toBe(6)
    expect(row.consumedTotal).toBe(6)
    expect(row.producedCount).toBe(6)
    expect(row.remainingOld).toBe(0)
    expect(row.ok).toBe(true)
    expect(analysis.rows[1].oldCount).toBe(6)
    expect(analysis.rows[1].ok).toBe(true)
    expect(analysis.valid).toBe(true)
  })

  it('挂针消耗 0 产出 1，并针消耗 2 产出 1', () => {
    const result = flattenRow(makeRow([stitch('YO'), stitch('D')]), 0)
    expect(result.flat.ops[0]).toMatchObject({ kind: 'YO', consume: 0, produce: 1, consumedStart: 0, consumedEnd: 0 })
    expect(result.flat.ops[1]).toMatchObject({ kind: 'D', consume: 2, produce: 1, consumedStart: 0, consumedEnd: 1 })
    expect(result.flat.consumedTotal).toBe(2)
    expect(result.flat.producedTotal).toBe(2)
  })

  it('记录每个操作消耗的旧针范围', () => {
    const row = computeSingleRow(makeRow([stitch('K'), stitch('YO'), stitch('D')]), 0, 3)
    expect(row.ops.map((op) => [op.kind, op.consumedStart, op.consumedEnd])).toEqual([
      ['K', 0, 0],
      ['YO', 1, 1],
      ['D', 1, 2],
    ])
  })

  it('缺针：并针越过可用旧针时报 overrun', () => {
    const analysis = analyzePattern(patternOf(1, [[stitch('K'), stitch('D')]]))
    const row = analysis.rows[0]
    expect(row.overrun).not.toBeNull()
    expect(row.overrun?.flatIndex).toBe(1)
    expect(row.overrun?.needed).toBe(2)
    expect(row.overrun?.available).toBe(0)
    expect(analysis.valid).toBe(false)
    expect(row.issues.some((i) => i.code === 'overrun')).toBe(true)
  })

  it('挂针不能掩盖越界：先并针再挂针仍然报缺针', () => {
    const analysis = analyzePattern(patternOf(1, [[stitch('D'), stitch('YO')]]))
    const row = analysis.rows[0]
    expect(row.overrun?.flatIndex).toBe(0)
    expect(analysis.valid).toBe(false)
  })

  it('剩针：消耗不足上一行产出时报 remaining', () => {
    const analysis = analyzePattern(patternOf(4, [[stitch('K'), stitch('K')]]))
    expect(analysis.rows[0].remainingOld).toBe(2)
    expect(analysis.rows[0].issues.some((i) => i.code === 'remaining')).toBe(true)
    expect(analysis.valid).toBe(false)
  })

  it('下一行的旧针数等于上一行产出，否则逐行报错', () => {
    const analysis = analyzePattern(
      patternOf(4, [
        [stitch('K'), stitch('K'), stitch('K'), stitch('K')], // 4 in, 4 out
        [stitch('K'), stitch('K')], // 4 in but consumes 2 -> remaining
      ]),
    )
    expect(analysis.rows[0].ok).toBe(true)
    expect(analysis.rows[1].oldCount).toBe(4)
    expect(analysis.rows[1].issues.some((i) => i.code === 'remaining')).toBe(true)
  })
})

describe('repeats', () => {
  it('展开嵌套重复，记录层级和每次重复的位置', () => {
    const inner = repeat(3, [stitch('YO'), stitch('D')], '内层')
    const outer = repeat(2, [stitch('K'), inner], '外层')
    const flat = flattenRow(makeRow([stitch('K'), outer]), 0)
    // K(1) + outer[ K, inner(3 x [YO,D]) ] x2 => 1 + 2*(1+6) = 15 ops
    expect(flat.flat.ops).toHaveLength(15)
    const occurrences = flat.flat.occurrences
    const innerOcc = occurrences.filter((o) => o.repeatId === inner.id)
    expect(innerOcc).toHaveLength(6)
    expect(innerOcc[5].repeatIndex).toBe(2)
    expect(innerOcc[5].depth).toBe(2)
    const lastInnerOp = flat.flat.ops.find(
      (op) => op.flatIndex === innerOcc[5].firstFlatIndex,
    )
    expect(lastInnerOp?.path.map((s) => s.depth)).toEqual([1, 2])
    expect(lastInnerOp?.path[1].repeatIndex).toBe(2)
  })

  it('拒绝非法重复次数（0、负数、小数）', () => {
    for (const count of [0, -2, 1.5]) {
      const flat = flattenRow(makeRow([repeat(count, [stitch('K')])]), 0)
      expect(flat.structural.some((i) => i.code === 'repeat-invalid')).toBe(true)
    }
  })

  it('重复次数有上限，不允许无限循环', () => {
    const flat = flattenRow(makeRow([repeat(MAX_REPEAT_COUNT + 1, [stitch('K')])]), 0)
    expect(flat.structural.some((i) => i.code === 'repeat-invalid')).toBe(true)
    expect(flat.flat.ops.length).toBe(MAX_REPEAT_COUNT)
  })

  it('嵌套定位示例：末次内重复可定位并退回', () => {
    const analysis = analyzePattern(buildNestedLace())
    expect(analysis.valid).toBe(true)
    const row = analysis.rows[0]
    const innerOcc = row.occurrences.filter((o) => o.label === '内层花眼')
    expect(innerOcc).toHaveLength(6)
    const lastInner = innerOcc[5]
    expect(lastInner.repeatIndex).toBe(2)
    expect(lastInner.depth).toBe(2)
    const first = row.ops[lastInner.firstFlatIndex]
    expect(first.path[0].repeatIndex).toBe(1)
    expect(first.path[1].repeatIndex).toBe(2)
  })
})

describe('display + reading direction', () => {
  it('正面行从右往左读，反面行从左往右读', () => {
    expect(faceForRow(0)).toBe('RS')
    expect(faceForRow(1)).toBe('WS')
    const ops = flattenRow(makeRow([stitch('K'), stitch('P')]), 0).flat.ops
    // workspace layout: RS shown reversed so the reader starts at the near edge
    const rs = chartColumns(ops, 'RS', 'workspace')
    expect(rs.map((o) => o.flatIndex)).toEqual([1, 0])
    const ws = chartColumns(ops, 'WS', 'workspace')
    expect(ws.map((o) => o.flatIndex)).toEqual([0, 1])
  })

  it('反面 K 显示上针符号，反面 P 显示下针符号，文字保持实际针法', () => {
    expect(displaySymbol('RS', 'K')).toBe('knit')
    expect(displaySymbol('WS', 'K')).toBe('purl')
    expect(displaySymbol('RS', 'P')).toBe('purl')
    expect(displaySymbol('WS', 'P')).toBe('knit')
    expect(displaySymbol('RS', 'YO')).toBe('yo')
    expect(displaySymbol('WS', 'D')).toBe('dec')
  })
})

describe('chart consumption mapping', () => {
  it('每个操作都有消耗旧针范围，并针跨两格', () => {
    const row = computeSingleRow(makeRow([stitch('K'), stitch('YO'), stitch('D')]), 0, 3)
    const byKind = new Map<string, FlatOp>()
    row.ops.forEach((op) => byKind.set(op.kind, op))
    expect(byKind.get('K')?.consumedStart).toBe(0)
    expect(byKind.get('K')?.consumedEnd).toBe(0)
    expect(byKind.get('YO')?.consume).toBe(0)
    expect(byKind.get('D')?.consumedStart).toBe(1)
    expect(byKind.get('D')?.consumedEnd).toBe(2)
  })
})
