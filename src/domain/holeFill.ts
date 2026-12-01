import type { Pattern, PatternNode, PatternRow, StitchKind } from './types'
import { genId, nowIso } from './util'

/**
 * Single-row lace hole synthesis.
 *
 * The designer places eyelet holes at gaps between old stitches. Every hole adds
 * one yarn-over (YO, +1 stitch); to keep the row balanced each hole must be paired
 * with exactly one right-leaning decrease D(i, i+1) over two adjacent old stitches
 * (−1 stitch). Old stitches are numbered 1..N in working order; gap j sits *after*
 * old stitch j (gap 0 before the first stitch, gap N after the last). Pairing hole
 * at gap j with D(i, i+1) costs |j − i| and is only allowed when:
 *   - |j − i| ≤ maxDistance,
 *   - neither old stitch i nor i+1 is protected,
 *   - no two D's share an old stitch (their start positions differ by ≥ 2),
 *   - the gap *inside* D (gap i) does not itself hold a hole,
 * and we minimise the total pairing distance. Ties are broken by the
 * lexicographically smallest i-sequence taken in hole order.
 */

export type HoleMethod = 'candidates' | 'window'

export interface HoleFillInput {
  oldCount: number
  holes: number[]
  protectedStitches: number[]
  maxDistance: number
}

export interface HoleFillProblem {
  oldCount: number
  holes: number[]
  holesSet: Set<number>
  protected: number[]
  protectedSet: Set<number>
  maxDistance: number
  issues: string[]
  valid: boolean
}

export interface HoleCandidate {
  hole: number
  /** Start of the decrease; D consumes old stitches start and start+1 (1-based). */
  start: number
  distance: number
}

export interface CandidateInspection extends HoleCandidate {
  eligible: boolean
  reason?: 'internal-hole' | 'protected'
}

export interface HolePair {
  hole: number
  start: number
  distance: number
}

export interface GenOp {
  kind: StitchKind
  flatIndex: number
  consume: number
  produce: number
  /** 0-based old-stitch index range (like FlatOp). */
  consumedStart: number
  consumedEnd: number
  /** Gap index of the eyelet for a YO op. */
  hole?: number
  /** 1-based D start for a D op. */
  pairStart?: number
  /** 1-based protected old stitch consumed by a plain K. */
  protectedStitch?: number
}

export type FillStatus = 'optimal' | 'budget' | 'none'

export interface FillSolution {
  method: HoleMethod
  status: FillStatus
  proven: boolean
  cost: number | null
  pairs: HolePair[]
  iSequence: number[]
  ops: GenOp[]
  totalConsume: number
  totalProduce: number
  /** Search nodes / DP states actually explored. */
  nodes: number
  message: string
}

export interface HoleFillResult {
  problem: HoleFillProblem
  candidates: HoleCandidate[][]
  inspection: CandidateInspection[][]
  candidate: FillSolution
  window: FillSolution
  /** A complete, legal, proven-optimal solution if any method produced one. */
  best: FillSolution | null
}

const DEFAULT_BUDGET = 40000

export function normalizeHoleFill(input: HoleFillInput): HoleFillProblem {
  const issues: string[] = []
  const oldCount = input.oldCount

  if (!Number.isInteger(oldCount) || oldCount < 1) {
    issues.push('旧针数必须是 ≥ 1 的整数')
  }

  const holes: number[] = []
  const holesSet = new Set<number>()
  for (const raw of input.holes ?? []) {
    const h = Number(raw)
    if (!Number.isInteger(h)) {
      issues.push(`孔位 ${raw} 不是整数`)
      continue
    }
    if (h < 0 || h > oldCount) {
      issues.push(`孔位 ${h} 超出 0..${oldCount} 的间隙范围`)
      continue
    }
    if (holesSet.has(h)) {
      issues.push(`孔位 ${h} 重复（同一间隙只能放一个孔）`)
      continue
    }
    holesSet.add(h)
    holes.push(h)
  }
  holes.sort((a, b) => a - b)

  const protectedList: number[] = []
  const protectedSet = new Set<number>()
  for (const raw of input.protectedStitches ?? []) {
    const s = Number(raw)
    if (!Number.isInteger(s)) {
      issues.push(`受保护针 ${raw} 不是整数`)
      continue
    }
    if (s < 1 || s > oldCount) {
      issues.push(`受保护针 ${s} 超出 1..${oldCount} 的范围`)
      continue
    }
    if (protectedSet.has(s)) {
      issues.push(`受保护针 ${s} 重复`)
      continue
    }
    protectedSet.add(s)
    protectedList.push(s)
  }
  protectedList.sort((a, b) => a - b)

  const maxDistance = Number(input.maxDistance)
  if (!Number.isInteger(maxDistance) || maxDistance < 0) {
    issues.push('最大配对距离必须是 ≥ 0 的整数')
  }

  return {
    oldCount,
    holes,
    holesSet,
    protected: protectedList,
    protectedSet,
    maxDistance: Number.isInteger(maxDistance) ? maxDistance : 0,
    issues,
    valid: issues.length === 0,
  }
}

/** Reason an in-range candidate D start is rejected, or null if it is legal. */
function rejectReason(prob: HoleFillProblem, start: number): CandidateInspection['reason'] | null {
  if (prob.holesSet.has(start)) return 'internal-hole'
  if (prob.protectedSet.has(start) || prob.protectedSet.has(start + 1)) return 'protected'
  return null
}

function dStartEligible(prob: HoleFillProblem, start: number): boolean {
  if (start < 1 || start > prob.oldCount - 1) return false
  return rejectReason(prob, start) === null
}

/** Eligible D starts for a hole, sorted ascending by start. */
export function holeCandidates(prob: HoleFillProblem): HoleCandidate[][] {
  return prob.holes.map((hole) => {
    const list: HoleCandidate[] = []
    for (let start = 1; start <= prob.oldCount - 1; start += 1) {
      if (!dStartEligible(prob, start)) continue
      const distance = Math.abs(hole - start)
      if (distance <= prob.maxDistance) list.push({ hole, start, distance })
    }
    list.sort((a, b) => a.start - b.start)
    return list
  })
}

/** Every in-range D start for each hole with an eligibility note (for display). */
export function inspectCandidates(prob: HoleFillProblem): CandidateInspection[][] {
  return prob.holes.map((hole) => {
    const rows: CandidateInspection[] = []
    const lo = Math.max(1, hole - prob.maxDistance)
    const hi = Math.min(prob.oldCount - 1, hole + prob.maxDistance)
    for (let start = lo; start <= hi; start += 1) {
      const reason = rejectReason(prob, start)
      rows.push({
        hole,
        start,
        distance: Math.abs(hole - start),
        eligible: reason === null,
        reason: reason ?? undefined,
      })
    }
    return rows
  })
}

// ---------------------------------------------------------------------------
// Window DP  (sweep old stitches left→right, state reuses the local overlap)
// ---------------------------------------------------------------------------

interface SolverOutcome {
  cost: number | null
  pairs: HolePair[]
  iSequence: number[]
  nodes: number
}

function emptyOutcome(nodes = 0): SolverOutcome {
  return { cost: null, pairs: [], iSequence: [], nodes }
}

/**
 * Exact DP. Because the D start positions in an optimal pairing can be taken
 * sorted and matched to the sorted holes (1-D matching exchange argument), the
 * problem reduces to choosing s_1 < s_2 < … < s_m with s_{a+1} ≥ s_a + 2 that
 * minimise Σ|h_a − s_a|. `B[a][pos]` is the cheapest way to place holes a..m−1
 * using D starts ≥ pos. Output is always proven optimal in O(N·m) states.
 */
function solveWindow(prob: HoleFillProblem): SolverOutcome {
  const N = prob.oldCount
  const holes = prob.holes
  const m = holes.length
  const D = prob.maxDistance

  if (m === 0) return { cost: 0, pairs: [], iSequence: [], nodes: 0 }

  const INF = Number.POSITIVE_INFINITY
  // B[a] indexed by position 0..N+1; B[m] is all zeros.
  const B: number[][] = new Array(m + 1)
  B[m] = new Array(N + 2).fill(0)
  let nodes = 0

  for (let a = m - 1; a >= 0; a -= 1) {
    const row = new Array<number>(N + 2).fill(INF)
    let running = INF
    for (let pos = N + 1; pos >= 1; pos -= 1) {
      let useCost = INF
      if (pos <= N - 1 && dStartEligible(prob, pos)) {
        nodes += 1
        const dist = Math.abs(holes[a] - pos)
        if (dist <= D) {
          const nextIdx = pos + 2 <= N + 1 ? pos + 2 : N + 1
          const rest = B[a + 1][nextIdx]
          if (rest !== INF) useCost = dist + rest
        }
      }
      running = Math.min(running, useCost)
      row[pos] = running
    }
    B[a] = row
  }

  const total = B[0][1]
  if (total === INF) return emptyOutcome(nodes)

  // Greedy reconstruction of the lexicographically smallest optimal i-sequence.
  const seq: number[] = []
  const pairs: HolePair[] = []
  let prefix = 0
  let lastStart = 0
  for (let a = 0; a < m; a += 1) {
    const from = a === 0 ? 1 : lastStart + 2
    let chosen = -1
    for (let p = from; p <= N - 1; p += 1) {
      if (!dStartEligible(prob, p)) continue
      const dist = Math.abs(holes[a] - p)
      if (dist > D) continue
      const nextIdx = p + 2 <= N + 1 ? p + 2 : N + 1
      if (prefix + dist + B[a + 1][nextIdx] === total) {
        chosen = p
        break
      }
    }
    if (chosen < 0) return emptyOutcome(nodes) // should not happen when total is finite
    seq.push(chosen)
    pairs.push({ hole: holes[a], start: chosen, distance: Math.abs(holes[a] - chosen) })
    prefix += Math.abs(holes[a] - chosen)
    lastStart = chosen
  }

  return { cost: total, pairs, iSequence: seq, nodes }
}

// ---------------------------------------------------------------------------
// Candidate enumeration + exclusive backtracking
// ---------------------------------------------------------------------------

function lexLess(a: number[], b: number[]): boolean {
  for (let i = 0; i < Math.min(a.length, b.length); i += 1) {
    if (a[i] !== b[i]) return a[i] < b[i]
  }
  return a.length < b.length
}

/**
 * Enumerate each hole's candidate D starts, then search exclusive combinations
 * with branch-and-bound. Sparse holes finish quickly; densely packed holes make
 * the disjointness constraints conflict and the search backtracks heavily. A node
 * budget caps the work; when it is exhausted the result is reported as
 * `budget` (found-but-unproven) rather than silently trusted.
 */
function solveCandidates(
  prob: HoleFillProblem,
  candidates: HoleCandidate[][],
  budget: number,
): SolverOutcome & { truncated: boolean } {
  const m = prob.holes.length
  if (m === 0) return { cost: 0, pairs: [], iSequence: [], nodes: 0, truncated: false }

  let bestCost = Number.POSITIVE_INFINITY
  let bestSeq: number[] | null = null
  let bestPairs: HolePair[] = []
  let nodes = 0
  let truncated = false
  const seq: number[] = []

  const dfs = (a: number, lastStart: number, cost: number): void => {
    if (truncated) return
    if (a === m) {
      if (
        cost < bestCost ||
        (cost === bestCost && bestSeq !== null && lexLess(seq, bestSeq))
      ) {
        bestCost = cost
        bestSeq = seq.slice()
        bestPairs = seq.map((start, i) => ({
          hole: prob.holes[i],
          start,
          distance: Math.abs(prob.holes[i] - start),
        }))
      }
      return
    }
    // Remaining holes each add strictly positive distance, so a partial cost
    // already at the incumbent can never tie or beat it.
    if (cost >= bestCost) return
    const list = candidates[a]
    for (const cand of list) {
      if (cand.start < lastStart + 2) continue
      nodes += 1
      if (nodes > budget) {
        truncated = true
        return
      }
      seq.push(cand.start)
      dfs(a + 1, cand.start, cost + cand.distance)
      seq.pop()
      if (truncated) return
    }
  }

  dfs(0, -1, 0)

  if (bestSeq === null) {
    return { ...emptyOutcome(nodes), truncated }
  }
  return { cost: bestCost, pairs: bestPairs, iSequence: bestSeq, nodes, truncated }
}

// ---------------------------------------------------------------------------
// Turn a pairing into the concrete K / YO / D operation sequence
// ---------------------------------------------------------------------------

/** Generate the working-order ops for a validated pairing. */
export function generateOps(prob: HoleFillProblem, pairs: HolePair[]): GenOp[] {
  const N = prob.oldCount
  const dByStart = new Map<number, number>()
  for (const p of pairs) dByStart.set(p.start, p.hole)

  interface Raw {
    kind: StitchKind
    hole?: number
    pairStart?: number
    protectedStitch?: number
  }
  const raw: Raw[] = []
  const pushHole = (gap: number) => {
    if (prob.holesSet.has(gap)) raw.push({ kind: 'YO', hole: gap })
  }

  // Boundary gap before the first stitch.
  pushHole(0)
  let p = 1
  while (p <= N) {
    const hole = dByStart.get(p)
    if (hole !== undefined) {
      raw.push({ kind: 'D', pairStart: p, hole })
      // D consumes stitches p and p+1; its internal gap p cannot hold a hole.
      // The next boundary is gap p+1 (after old stitch p+1).
      const gapAfter = p + 1
      p += 2
      if (gapAfter <= N) pushHole(gapAfter)
    } else {
      raw.push({ kind: 'K', protectedStitch: prob.protectedSet.has(p) ? p : undefined })
      pushHole(p)
      p += 1
    }
  }

  let consume = 0
  return raw.map((r, flatIndex) => {
    if (r.kind === 'D') {
      const start = consume
      consume += 2
      return {
        kind: 'D' as const,
        flatIndex,
        consume: 2,
        produce: 1,
        consumedStart: start,
        consumedEnd: start + 1,
        pairStart: r.pairStart,
        hole: r.hole,
      }
    }
    if (r.kind === 'K') {
      const start = consume
      consume += 1
      return {
        kind: 'K' as const,
        flatIndex,
        consume: 1,
        produce: 1,
        consumedStart: start,
        consumedEnd: start,
        protectedStitch: r.protectedStitch,
      }
    }
    return {
      kind: 'YO' as const,
      flatIndex,
      consume: 0,
      produce: 1,
      consumedStart: consume,
      consumedEnd: consume,
      hole: r.hole,
    }
  })
}

function totals(ops: GenOp[]): { consume: number; produce: number } {
  return ops.reduce(
    (acc, op) => ({ consume: acc.consume + op.consume, produce: acc.produce + op.produce }),
    { consume: 0, produce: 0 },
  )
}

function makeSolution(
  method: HoleMethod,
  prob: HoleFillProblem,
  outcome: SolverOutcome,
  status: FillStatus,
): FillSolution {
  const ops = outcome.cost === null ? [] : generateOps(prob, outcome.pairs)
  const { consume, produce } = totals(ops)
  const balanced = consume === prob.oldCount && produce === prob.oldCount && ops.length > 0
  const proven = status === 'optimal' && balanced
  let message: string
  if (status === 'none') {
    message = '在允许距离内找不到合法配对（检查距离上限、受保护针，或孔是否落在 D 的内部间隙上）'
  } else if (status === 'budget') {
    message = '搜索预算耗尽：以下是候选与当前最好解，但未证明最优，不能直接插入草稿'
  } else if (!balanced && outcome.cost !== null) {
    message = '生成的指令未平衡，结果不可用'
  } else if (prob.holes.length === 0) {
    message = '没有孔：整行全部为 K，消耗与产出都为 N'
  } else {
    message = `已证明最优：总配对距离 ${outcome.cost}`
  }
  return {
    method,
    status,
    proven,
    cost: outcome.cost,
    pairs: outcome.pairs,
    iSequence: outcome.iSequence,
    ops,
    totalConsume: consume,
    totalProduce: produce,
    nodes: outcome.nodes,
    message,
  }
}

/** Full solve: run both methods over the normalised problem. */
export function solveHoleFill(
  input: HoleFillInput,
  options: { budget?: number } = {},
): HoleFillResult {
  const budget = options.budget ?? DEFAULT_BUDGET
  const problem = normalizeHoleFill(input)

  if (!problem.valid) {
    const failed: FillSolution = {
      method: 'candidates',
      status: 'none',
      proven: false,
      cost: null,
      pairs: [],
      iSequence: [],
      ops: [],
      totalConsume: 0,
      totalProduce: 0,
      nodes: 0,
      message: problem.issues[0] ?? '输入无效',
    }
    return {
      problem,
      candidates: [],
      inspection: [],
      candidate: { ...failed, method: 'candidates' },
      window: { ...failed, method: 'window' },
      best: null,
    }
  }

  const candidates = holeCandidates(problem)
  const inspection = inspectCandidates(problem)

  // Candidate method.
  const candOutcome = solveCandidates(problem, candidates, budget)
  const candStatus: FillStatus =
    candOutcome.cost === null ? (candOutcome.truncated ? 'budget' : 'none') : candOutcome.truncated ? 'budget' : 'optimal'
  const candidate = makeSolution('candidates', problem, candOutcome, candStatus)

  // Window DP.
  const winOutcome = solveWindow(problem)
  const window = makeSolution('window', problem, winOutcome, winOutcome.cost === null ? 'none' : 'optimal')

  let best: FillSolution | null = null
  if (candidate.proven) best = candidate
  else if (window.proven) best = window

  return { problem, candidates, inspection, candidate, window, best }
}

// ---------------------------------------------------------------------------
// Placing the generated row into a pattern draft
// ---------------------------------------------------------------------------

export function opsToNodes(ops: GenOp[]): PatternNode[] {
  return ops.map((op) => ({ type: 'stitch', id: genId('st'), kind: op.kind }))
}

export function buildGeneratedRow(ops: GenOp[], note?: string): PatternRow {
  const N = ops.reduce((sum, op) => sum + op.consume, 0)
  return {
    id: genId('row'),
    nodes: opsToNodes(ops),
    note: note ?? `镂空合成（${N} 针）：${ops.map((op) => op.kind).join('、')}`,
  }
}

/** Build a fresh single-row pattern for the generated instructions. */
export function buildGeneratedPattern(ops: GenOp[], name?: string): Pattern {
  const N = ops.reduce((sum, op) => sum + op.consume, 0)
  const row = buildGeneratedRow(ops)
  return {
    id: genId('pat'),
    name: name ?? `镂空合成花边（${N} 针）`,
    revision: 1,
    castOn: N,
    rows: [row],
    createdAt: nowIso(),
    updatedAt: nowIso(),
  }
}

/** Append the generated row to an existing draft, bumping its revision. */
export function appendGeneratedRow(pattern: Pattern, ops: GenOp[]): Pattern {
  const row = buildGeneratedRow(ops)
  return {
    ...pattern,
    revision: pattern.revision + 1,
    updatedAt: nowIso(),
    rows: [...pattern.rows, row],
  }
}

/** Human-readable op summary such as "K、YO、D、YO、D、K、K、K". */
export function opSequenceText(ops: GenOp[]): string {
  if (ops.length === 0) return '—'
  return ops.map((op) => op.kind).join('、')
}
