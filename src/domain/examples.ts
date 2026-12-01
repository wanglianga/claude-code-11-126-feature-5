import type { Pattern, PatternNode, PatternRow, StitchKind } from './types'
import { genId, nowIso } from './util'

export function stitch(kind: StitchKind): PatternNode {
  return { type: 'stitch', id: genId('st'), kind }
}

export function repeat(count: number, children: PatternNode[], label?: string): PatternNode {
  return { type: 'repeat', id: genId('rp'), count, label, children }
}

export function makeRow(nodes: PatternNode[], note?: string): PatternRow {
  return { id: genId('row'), nodes, note }
}

/**
 * Example 1 — the 6-stitch check row:
 *   K, [YO, D] ×2, K  → consumes 1 + 2×2 + 1 = 6, produces 1 + 2×1 + 1 = 6.
 */
export function buildSixStitchCheck(): Pattern {
  return {
    id: genId('pat'),
    name: '6 针校验花边',
    revision: 1,
    castOn: 6,
    rows: [
      makeRow(
        [stitch('K'), repeat(2, [stitch('YO'), stitch('D')], '花眼'), stitch('K')],
        '第 1 行：K，[YO,D]×2，K —— 消耗 6、产出 6',
      ),
      makeRow(
        [stitch('P'), stitch('K'), stitch('YO'), stitch('K'), stitch('D'), stitch('K')],
        '第 2 行：P,K,YO,K,D,K —— 消耗 6、产出 6',
      ),
    ],
    createdAt: nowIso(),
    updatedAt: nowIso(),
  }
}

/**
 * Example 2 — nested lace border used for the locator demo.
 *
 * Row 0: K, [ A ×2 ] , K   where A = K, [YO,D]×3, P
 *   A consumes 1 + 3×2 + 1 = 8, and since each YO is balanced by a D,
 *   A produces 1 + 3×2 + 1 = 8. Row 0 = 1 + 2×8 + 1 = 18 (consume = produce).
 *
 * Row 1: P, [ B ×2 ] , P   where B = P, [D,YO]×3, K
 *   B consumes 1 + 3×2 + 1 = 8 and produces 8. Row 1 = 18 (consume = produce).
 *
 * The inner repeat appears 6 times per row (outer ×2 · inner ×3), so the
 * locator can jump to the last inner repetition (外层 #2 › 内层 #3) and step back.
 */
export function buildNestedLace(): Pattern {
  const outerA = repeat(
    2,
    [stitch('K'), repeat(3, [stitch('YO'), stitch('D')], '内层花眼'), stitch('P')],
    '外层花边 A',
  )
  const outerB = repeat(
    2,
    [stitch('P'), repeat(3, [stitch('D'), stitch('YO')], '内层回花'), stitch('K')],
    '外层花边 B',
  )
  return {
    id: genId('pat'),
    name: '嵌套花边（定位演示）',
    revision: 1,
    castOn: 18,
    rows: [
      makeRow(
        [stitch('K'), outerA, stitch('K')],
        '第 1 行：K，外层 A×2（每段含内层花眼×3），K —— 消耗 18、产出 18',
      ),
      makeRow(
        [stitch('P'), outerB, stitch('P')],
        '第 2 行：P，外层 B×2（每段含内层回花×3），P —— 消耗 18、产出 18',
      ),
    ],
    createdAt: nowIso(),
    updatedAt: nowIso(),
  }
}

export function buildBlankPattern(): Pattern {
  return {
    id: genId('pat'),
    name: '未命名花边',
    revision: 1,
    castOn: 8,
    rows: [makeRow([stitch('K'), stitch('K')], '第 1 行')],
    createdAt: nowIso(),
    updatedAt: nowIso(),
  }
}

export const EXAMPLE_BUILDERS = {
  six: buildSixStitchCheck,
  nested: buildNestedLace,
  blank: buildBlankPattern,
} as const

export type ExampleKey = keyof typeof EXAMPLE_BUILDERS
