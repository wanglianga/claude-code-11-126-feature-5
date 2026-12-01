import type {
  FlatOp,
  Pattern,
  PatternAnalysis,
  PatternIssue,
  PatternNode,
  PatternRow,
  RepeatOccurrence,
  RepeatStep,
  RowComputation,
  RowFace,
  RowFlatten,
  StitchKind,
} from './types'
import { faceForRow, STITCH_SPEC } from './stitches'
import { hashString } from './util'

export const MAX_EXPANDED_OPS = 4000
export const MAX_REPEAT_COUNT = 99
export const MAX_DEPTH = 8

export interface FlattenResult {
  nodes: PatternNode[]
  flat: RowFlatten
  /** Structural problems (bad counts / depth / size) found before consumption checks. */
  structural: PatternIssue[]
}

interface WalkCtx {
  path: RepeatStep[]
  nextConsumed: number
  ops: FlatOp[]
  occurrences: RepeatOccurrence[]
  overflow: boolean
  storedStitches: number
  repeatNodes: number
  maxDepth: number
  structural: PatternIssue[]
  rowIndex: number
  fatalOverflow: boolean
}

/** Count leaf stitches and repeat nodes in a node tree (the "stored" representation). */
export function countStored(nodes: PatternNode[]): { stitches: number; repeats: number } {
  let stitches = 0
  let repeats = 0
  for (const node of nodes) {
    if (node.type === 'stitch') {
      stitches += 1
    } else {
      repeats += 1
      const inner = countStored(node.children)
      stitches += inner.stitches
      repeats += inner.repeats
    }
  }
  return { stitches, repeats }
}

export function depthOf(nodes: PatternNode[], base = 0): number {
  let depth = base
  for (const node of nodes) {
    if (node.type === 'repeat') {
      depth = Math.max(depth, depthOf(node.children, base + 1))
    }
  }
  return depth
}

/**
 * Flatten a row's node tree into working-order operations.
 *
 * Repeat counts are bounded (MAX_REPEAT_COUNT) and expanded size is bounded
 * (MAX_EXPANDED_OPS) so that a malformed pattern can never loop forever. When a
 * count is invalid we clamp it to a safe value and continue so the rest of the row
 * can still be previewed, but we record an error.
 */
export function flattenRow(row: PatternRow, rowIndex: number): FlattenResult {
  const ctx: WalkCtx = {
    path: [],
    nextConsumed: 0,
    ops: [],
    occurrences: [],
    overflow: false,
    storedStitches: 0,
    repeatNodes: 0,
    maxDepth: 0,
    structural: [],
    rowIndex,
    fatalOverflow: false,
  }

  walk(row.nodes, ctx)

  return {
    nodes: row.nodes,
    structural: ctx.structural,
    flat: {
      ops: ctx.ops,
      occurrences: ctx.occurrences,
      consumedTotal: ctx.nextConsumed,
      producedTotal: ctx.ops.reduce((sum, op) => sum + op.produce, 0),
      storedStitches: ctx.storedStitches,
      repeatNodes: ctx.repeatNodes,
      maxDepth: ctx.maxDepth,
      overflow: ctx.overflow,
    },
  }
}

function walk(nodes: PatternNode[], ctx: WalkCtx): void {
  for (const node of nodes) {
    if (node.type === 'stitch') {
      pushStitch(node.id, node.kind, ctx)
      continue
    }

    ctx.repeatNodes += 1
    ctx.maxDepth = Math.max(ctx.maxDepth, ctx.path.length + 1)

    let count = node.count
    if (!Number.isFinite(count) || !Number.isInteger(count) || count < 1) {
      ctx.structural.push({
        code: 'repeat-invalid',
        severity: 'error',
        rowIndex: ctx.rowIndex,
        nodeId: node.id,
        message: `重复次数 ${formatCount(node.count)} 无效，必须是不小于 1 的整数（已按 1 次预览）`,
      })
      count = 1
    } else if (count > MAX_REPEAT_COUNT) {
      ctx.structural.push({
        code: 'repeat-invalid',
        severity: 'error',
        rowIndex: ctx.rowIndex,
        nodeId: node.id,
        message: `重复次数 ${count} 超过上限 ${MAX_REPEAT_COUNT}（已按 ${MAX_REPEAT_COUNT} 次预览）`,
      })
      count = MAX_REPEAT_COUNT
    }

    if (ctx.path.length + 1 > MAX_DEPTH) {
      ctx.structural.push({
        code: 'too-deep',
        severity: 'error',
        rowIndex: ctx.rowIndex,
        nodeId: node.id,
        message: `重复嵌套超过 ${MAX_DEPTH} 层（已跳过该层内部）`,
      })
      continue
    }

    const hasEmptyChild = node.children.length === 0
    if (hasEmptyChild) {
      ctx.structural.push({
        code: 'empty-row',
        severity: 'error',
        rowIndex: ctx.rowIndex,
        nodeId: node.id,
        message: '重复段为空，不产生任何针',
      })
      continue
    }

    for (let i = 0; i < count; i += 1) {
      const step: RepeatStep = {
        repeatId: node.id,
        label: node.label,
        count,
        repeatIndex: i,
        depth: ctx.path.length + 1,
      }
      const beforeOps = ctx.ops.length
      const beforeConsumed = ctx.nextConsumed
      const parentPath = ctx.path

      const occ: RepeatOccurrence = {
        repeatId: node.id,
        label: node.label,
        count,
        repeatIndex: i,
        depth: ctx.path.length + 1,
        firstFlatIndex: beforeOps,
        opCount: 0,
        firstConsumed: beforeConsumed,
        consumedCount: 0,
        parentPath: parentPath.slice(),
      }
      ctx.occurrences.push(occ)

      ctx.path = [...parentPath, step]
      walk(node.children, ctx)
      ctx.path = parentPath

      // Update the occurrence we captured directly: nested occurrences are
      // appended after it, so indexing by length would target the wrong object.
      occ.opCount = ctx.ops.length - beforeOps
      occ.consumedCount = ctx.nextConsumed - beforeConsumed
    }
  }
}

function pushStitch(nodeId: string, kind: StitchKind, ctx: WalkCtx): void {
  const spec = STITCH_SPEC[kind]
  if (spec.consume === 0) {
    // YO always produces. Record it even if the row has already overrun earlier;
    // overrun is detected at the actual consuming operation, never masked by YO.
    ctx.storedStitches += 1
    ctx.ops.push({
      key: `${nodeId}@${ctx.ops.length}`,
      nodeId,
      kind,
      flatIndex: ctx.ops.length,
      consume: 0,
      produce: spec.produce,
      consumedStart: ctx.nextConsumed,
      consumedEnd: ctx.nextConsumed,
      path: ctx.path.slice(),
    })
    return
  }

  const start = ctx.nextConsumed
  ctx.nextConsumed += spec.consume
  ctx.storedStitches += 1
  ctx.ops.push({
    key: `${nodeId}@${ctx.ops.length}`,
    nodeId,
    kind,
    flatIndex: ctx.ops.length,
    consume: spec.consume,
    produce: spec.produce,
    consumedStart: start,
    consumedEnd: ctx.nextConsumed - 1,
    path: ctx.path.slice(),
  })

  if (ctx.ops.length > MAX_EXPANDED_OPS) {
    ctx.overflow = true
    ctx.fatalOverflow = true
  }
}

function formatCount(count: number): string {
  if (Number.isNaN(count)) return 'NaN'
  return String(count)
}

/**
 * Analyze a whole pattern: stitch-count bookkeeping for every row, plus the
 * require/consume/remaining checks against each row's incoming old-stitch count.
 *
 * Invariant enforced per row: sum of consumed old stitches must equal the
 * previous row's produced count (or cast-on for row 0). Under-consumption and
 * over-consumption are both errors.
 */
export function analyzePattern(pattern: Pattern): PatternAnalysis {
  const issues: PatternIssue[] = []
  const rows: RowComputation[] = []

  const castOn = pattern.castOn
  if (!Number.isInteger(castOn) || castOn < 1) {
    issues.push({
      code: 'cast-on-invalid',
      severity: 'error',
      rowIndex: null,
      message: `起针数 ${castOn} 无效，必须是正整数`,
    })
  }

  if (pattern.rows.length === 0) {
    issues.push({
      code: 'no-rows',
      severity: 'error',
      rowIndex: null,
      message: '花样还没有任何行',
    })
  }

  let oldCount = Number.isFinite(castOn) && castOn > 0 ? Math.floor(castOn) : 0

  pattern.rows.forEach((row, rowIndex) => {
    const face: RowFace = faceForRow(rowIndex)
    const result = flattenRow(row, rowIndex)
    const computed = computeRow(pattern, row, rowIndex, face, oldCount, result)
    rows.push(computed)
    issues.push(...computed.issues)
    // The next row works the OUTWARD count as old stitches; if this row is
    // invalid, keep the nominal produced count so later diagnostics stay sane.
    oldCount = computed.producedCount
  })

  let totalExpanded = 0
  let totalStoredStitches = 0
  let totalRepeatNodes = 0
  for (const row of rows) {
    totalExpanded += row.expandedCount
    totalStoredStitches += row.storedStitches
    totalRepeatNodes += row.repeatNodes
  }

  const valid = issues.every((issue) => issue.severity !== 'error')
  return {
    rows,
    issues,
    valid,
    totalExpanded,
    totalStoredStitches,
    totalRepeatNodes,
    castOn,
  }
}

function computeRow(
  _pattern: Pattern,
  row: PatternRow,
  rowIndex: number,
  face: RowFace,
  oldCount: number,
  result: FlattenResult,
): RowComputation {
  const issues: PatternIssue[] = [...result.structural]

  if (result.flat.overflow) {
    issues.push({
      code: 'overflow',
      severity: 'error',
      rowIndex,
      message: `展开后操作数超过上限 ${MAX_EXPANDED_OPS}，请减少重复次数或嵌套层数`,
    })
  }

  if (result.flat.ops.length === 0) {
    issues.push({
      code: 'empty-row',
      severity: 'error',
      rowIndex,
      message: '这一行没有任何操作',
    })
  }

  if (result.flat.ops.length > 0 && result.flat.producedTotal === 0) {
    issues.push({
      code: 'zero-output',
      severity: 'error',
      rowIndex,
      message: '这一行不产生新针，下一行将无针可织',
    })
  }

  if (issues.length === 0 || result.structural.length === 0) {
    // consumption check still runs against clamped counts so overruns are visible
  }

  const overrun = findOverrun(result.flat.ops, oldCount)
  if (overrun) {
    issues.push({
      code: 'overrun',
      severity: 'error',
      rowIndex,
      flatIndex: overrun.flatIndex,
      path: overrun.path,
      message:
        `缺针：第 ${overrun.flatIndex + 1} 个操作 ${overrun.kind} 需要 ${overrun.needed} 根旧针，` +
        `但上一行只提供 ${oldCount} 根，此时只剩 ${overrun.available} 根（挂针不消耗旧针，无法弥补）`,
    })
  } else if (
    !result.flat.overflow &&
    result.structural.length === 0 &&
    result.flat.consumedTotal < oldCount
  ) {
    issues.push({
      code: 'remaining',
      severity: 'error',
      rowIndex,
      message: `剩针：本行只消耗 ${result.flat.consumedTotal} 根旧针，还差 ${oldCount - result.flat.consumedTotal} 根没有处理`,
    })
  }

  const remainingOld = Math.max(0, oldCount - result.flat.consumedTotal)

  return {
    rowIndex,
    rowId: row.id,
    face,
    note: row.note,
    oldCount,
    ops: result.flat.ops,
    occurrences: result.flat.occurrences,
    producedCount: result.flat.producedTotal,
    consumedTotal: result.flat.consumedTotal,
    remainingOld,
    overrun,
    expandedCount: result.flat.ops.length,
    storedStitches: result.flat.storedStitches,
    repeatNodes: result.flat.repeatNodes,
    maxDepth: result.flat.maxDepth,
    overflow: result.flat.overflow,
    issues,
    ok: issues.every((issue) => issue.severity !== 'error'),
  }
}

/** Find the first consuming op that exceeds the row's old-stitch budget. */
export function findOverrun(
  ops: FlatOp[],
  oldCount: number,
): RowComputation['overrun'] {
  let consumed = 0
  for (const op of ops) {
    if (op.consume === 0) continue
    const available = oldCount - consumed
    if (op.consume > available) {
      return {
        flatIndex: op.flatIndex,
        path: op.path,
        kind: op.kind,
        needed: op.consume,
        available: Math.max(0, available),
      }
    }
    consumed += op.consume
  }
  return null
}

/** True when the row as a whole balances. Used by the guided session to gate turning. */
export function rowBalances(row: RowComputation): boolean {
  return row.consumedTotal === row.oldCount && !row.overrun
}

/** Convenience row-level helper for a single row given its incoming old-stitch count. */
export function computeSingleRow(
  row: PatternRow,
  rowIndex: number,
  oldCount: number,
): RowComputation {
  const face = faceForRow(rowIndex)
  const fakePattern: Pattern = {
    id: 'local',
    name: 'local',
    revision: 0,
    castOn: oldCount,
    rows: [row],
    createdAt: '',
    updatedAt: '',
  }
  return computeRow(fakePattern, row, rowIndex, face, oldCount, flattenRow(row, rowIndex))
}

export function fingerprintPattern(pattern: Pattern): string {
  // Only the knitting instructions matter for freeze staleness: cast-on plus the
  // row node trees. Names, notes and revision counters are metadata and must not
  // make a locked session look outdated.
  return hashString(
    JSON.stringify({
      castOn: pattern.castOn,
      rows: pattern.rows.map((row) => row.nodes),
    }),
  )
}
