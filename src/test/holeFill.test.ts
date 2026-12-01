import { describe, expect, it } from 'vitest'
import {
  appendGeneratedRow,
  generateOps,
  holeCandidates,
  normalizeHoleFill,
  opSequenceText,
  solveHoleFill,
  type HoleFillInput,
  type HolePair,
} from '../domain/holeFill'
import { analyzePattern } from '../domain/pattern'
import { buildSixStitchCheck } from '../domain/examples'

/** Independent brute force: assign each hole any eligible start, enforce pairwise
 * disjointness (|start difference| ≥ 2) but not monotonic order. Returns the min
 * total cost and the lexicographically smallest i-sequence among minimisers. */
function bruteForce(input: HoleFillInput): { cost: number | null; seq: number[] } {
  const prob = normalizeHoleFill(input)
  const N = prob.oldCount
  const holes = prob.holes
  const m = holes.length
  const perHole: number[][] = holes.map((hole) => {
    const list: number[] = []
    for (let s = 1; s <= N - 1; s += 1) {
      if (prob.holesSet.has(s)) continue
      if (prob.protectedSet.has(s) || prob.protectedSet.has(s + 1)) continue
      if (Math.abs(hole - s) <= prob.maxDistance) list.push(s)
    }
    return list
  })

  let bestCost = Number.POSITIVE_INFINITY
  let bestSeq: number[] | null = null
  const chosen: number[] = []

  const dfs = (a: number, cost: number): void => {
    if (a === m) {
      const seq = chosen.slice()
      if (
        cost < bestCost ||
        (cost === bestCost &&
          (bestSeq === null || lexLess(seq, bestSeq)))
      ) {
        bestCost = cost
        bestSeq = seq
      }
      return
    }
    for (const s of perHole[a]) {
      if (chosen.some((c) => Math.abs(c - s) < 2)) continue
      chosen.push(s)
      dfs(a + 1, cost + Math.abs(holes[a] - s))
      chosen.pop()
    }
  }
  dfs(0, 0)
  return bestSeq === null ? { cost: null, seq: [] } : { cost: bestCost, seq: bestSeq }
}

function lexLess(a: number[], b: number[]): boolean {
  for (let i = 0; i < Math.min(a.length, b.length); i += 1) {
    if (a[i] !== b[i]) return a[i] < b[i]
  }
  return a.length < b.length
}

describe('hole synthesis — worked example', () => {
  const input: HoleFillInput = { oldCount: 8, holes: [1, 3], protectedStitches: [], maxDistance: 1 }

  it('N=8, holes at gaps 1 and 3, distance 1 → K YO D YO D K K K, 8 in / 8 out', () => {
    const res = solveHoleFill(input)
    expect(res.problem.valid).toBe(true)
    expect(res.best).not.toBeNull()
    expect(res.best?.status).toBe('optimal')
    expect(res.best?.proven).toBe(true)
    expect(opSequenceText(res.best!.ops)).toBe('K、YO、D、YO、D、K、K、K')
    expect(res.best!.totalConsume).toBe(8)
    expect(res.best!.totalProduce).toBe(8)
    expect(res.best!.cost).toBe(2)
    expect(res.best!.pairs).toEqual<HolePair[]>([
      { hole: 1, start: 2, distance: 1 },
      { hole: 3, start: 4, distance: 1 },
    ])
    expect(res.best!.iSequence).toEqual([2, 4])
  })

  it('both methods reach the same optimum', () => {
    const res = solveHoleFill(input)
    expect(res.candidate.status).toBe('optimal')
    expect(res.window.status).toBe('optimal')
    expect(res.candidate.cost).toBe(res.window.cost)
    expect(res.candidate.iSequence).toEqual(res.window.iSequence)
  })

  it('D(1,2) and D(3,4) are excluded because a hole sits in their internal gap', () => {
    const res = solveHoleFill(input)
    // hole 1: in-range D starts with distance ≤ 1 are 1 and 2
    const hole1 = res.inspection[0]
    const start1 = hole1.find((c) => c.start === 1)
    expect(start1?.eligible).toBe(false)
    expect(start1?.reason).toBe('internal-hole')
    // hole 3: start 3 is now in range (distance 0) and its internal gap holds the hole
    const hole3Start3 = res.inspection[1].find((c) => c.start === 3)
    expect(hole3Start3?.reason).toBe('internal-hole')
    // the eligible candidate sets are what the solver used. Hole 3 can pair with
    // D(2,3) (distance 1) or D(4,5) (distance 1); D(3,4) is out because its
    // internal gap 3 holds the hole. D(2,3) is then excluded by exclusivity,
    // since hole 1's only option D(2,3) already claims old stitch 2 — the
    // "steal the neighbour's only decrease" situation the tool must resolve.
    const cand = holeCandidates(res.problem)
    expect(cand[0].map((c) => c.start)).toEqual([2])
    expect(cand[1].map((c) => c.start)).toEqual([2, 4])
    expect(res.best!.iSequence).toEqual([2, 4])
  })
})

describe('hole synthesis — protected stitches and spread/dense rows', () => {
  it('protected stitches are never consumed by a D and their fate is reported', () => {
    const input: HoleFillInput = {
      oldCount: 10,
      holes: [1, 4, 7],
      protectedStitches: [2],
      maxDistance: 2,
    }
    const res = solveHoleFill(input)
    expect(res.best?.proven).toBe(true)
    // No pair may start at 1 or 2 (those D's would touch protected stitch 2).
    for (const p of res.best!.pairs) {
      expect([p.start, p.start + 1]).not.toContain(2)
    }
    // Protected stitch 2 must be worked as a plain K (0-based old index 1).
    const kOp = res.best!.ops.find((op) => op.kind === 'K' && op.consumedStart === 1)
    expect(kOp?.protectedStitch).toBe(2)
  })

  it('spread and dense rows both solve to a proven optimum; dense forces more backtracking', () => {
    const spread: HoleFillInput = { oldCount: 20, holes: [2, 9, 16], protectedStitches: [], maxDistance: 3 }
    const dense: HoleFillInput = { oldCount: 18, holes: [0, 6, 10, 14, 15, 18], protectedStitches: [], maxDistance: 3 }
    for (const input of [spread, dense]) {
      const res = solveHoleFill(input)
      expect(res.best?.proven, JSON.stringify(input)).toBe(true)
      expect(res.best!.totalConsume).toBe(input.oldCount)
      expect(res.best!.totalProduce).toBe(input.oldCount)
    }
    // dense holes force real backtracking in the candidate enumeration
    const spreadRes = solveHoleFill(spread)
    const denseRes = solveHoleFill(dense)
    expect(denseRes.candidate.nodes).toBeGreaterThan(spreadRes.candidate.nodes * 3)
  })

  it('a tight budget leaves the candidate search unproven while the window DP still proves optimal', () => {
    const dense: HoleFillInput = { oldCount: 18, holes: [0, 6, 10, 14, 15, 18], protectedStitches: [], maxDistance: 3 }
    const res = solveHoleFill(dense, { budget: 100 })
    expect(res.candidate.status).toBe('budget')
    expect(res.candidate.proven).toBe(false)
    expect(res.candidate.message).toMatch(/预算耗尽/)
    // window is exact, so it still proves the optimum even though the enumeration gave up
    expect(res.window.proven).toBe(true)
  })
})

describe('hole synthesis — validation and edge cases', () => {
  it('no holes produces all-K row with N in / N out', () => {
    const res = solveHoleFill({ oldCount: 5, holes: [], protectedStitches: [], maxDistance: 1 })
    expect(res.best?.proven).toBe(true)
    expect(opSequenceText(res.best!.ops)).toBe('K、K、K、K、K')
    expect(res.best!.totalConsume).toBe(5)
  })

  it('infeasible problems yield no proven solution', () => {
    // 5 holes need 5 D = 10 old stitches but only 8 exist
    const res = solveHoleFill({ oldCount: 8, holes: [1, 2, 3, 4, 5], protectedStitches: [], maxDistance: 2 })
    expect(res.best).toBeNull()
    expect(res.window.status).toBe('none')
  })

  it('rejects duplicate holes, out-of-range gaps and bad distance', () => {
    const res = solveHoleFill({ oldCount: 6, holes: [1, 1, 9], protectedStitches: [0], maxDistance: -1 })
    expect(res.problem.valid).toBe(false)
    expect(res.problem.issues.join(' ')).toMatch(/重复/)
    expect(res.problem.issues.join(' ')).toMatch(/超出/)
    expect(res.best).toBeNull()
  })

  it('every hole is always at distance ≥ 1 (a hole cannot sit inside its own decrease)', () => {
    const res = solveHoleFill({ oldCount: 10, holes: [2, 7], protectedStitches: [], maxDistance: 2 })
    for (const p of res.best!.pairs) expect(p.distance).toBeGreaterThanOrEqual(1)
  })
})

describe('hole synthesis — cross-checks against exhaustive search', () => {
  const cases: HoleFillInput[] = [
    { oldCount: 8, holes: [1, 3], protectedStitches: [], maxDistance: 1 },
    { oldCount: 10, holes: [1, 4, 7], protectedStitches: [2], maxDistance: 2 },
    { oldCount: 10, holes: [0, 5, 10], protectedStitches: [1], maxDistance: 2 },
    { oldCount: 12, holes: [2, 4, 6, 8], protectedStitches: [7], maxDistance: 2 },
    { oldCount: 14, holes: [2, 3, 6, 10, 11], protectedStitches: [], maxDistance: 2 },
    { oldCount: 9, holes: [4], protectedStitches: [], maxDistance: 4 },
    { oldCount: 8, holes: [1, 2, 3, 4, 5], protectedStitches: [], maxDistance: 2 }, // infeasible
  ]

  for (const input of cases) {
    it(`window DP and candidates both match brute force: ${JSON.stringify(input)}`, () => {
      const res = solveHoleFill(input)
      const brute = bruteForce(input)
      expect(res.window.cost).toBe(brute.cost)
      if (brute.cost !== null) {
        expect(res.window.iSequence).toEqual(brute.seq)
        expect(res.candidate.cost).toBe(brute.cost)
        expect(res.candidate.iSequence).toEqual(brute.seq)
      } else {
        expect(res.best).toBeNull()
      }
    })
  }
})

describe('hole synthesis — generated row integrates with the editor model', () => {
  it('generated ops flatten to a balanced row matching the synthesis totals', () => {
    const res = solveHoleFill({ oldCount: 8, holes: [1, 3], protectedStitches: [], maxDistance: 1 })
    const ops = generateOps(res.problem, res.best!.pairs)
    const pattern = appendGeneratedRow({ ...buildSixStitchCheck(), castOn: 8, rows: [] }, ops)
    const analysis = analyzePattern(pattern)
    expect(analysis.valid).toBe(true)
    expect(analysis.rows[0].oldCount).toBe(8)
    expect(analysis.rows[0].consumedTotal).toBe(8)
    expect(analysis.rows[0].producedCount).toBe(8)
  })

  it('appending bumps the revision and keeps existing rows', () => {
    const base = buildSixStitchCheck()
    const res = solveHoleFill({ oldCount: 6, holes: [2], protectedStitches: [], maxDistance: 2 })
    const next = appendGeneratedRow(base, res.best!.ops)
    expect(next.revision).toBe(base.revision + 1)
    expect(next.rows).toHaveLength(base.rows.length + 1)
  })
})
