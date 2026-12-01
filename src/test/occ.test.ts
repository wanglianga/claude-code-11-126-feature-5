import { describe, it, expect } from 'vitest'
import { analyzePattern } from '../domain/pattern'
import { buildNestedLace } from '../domain/examples'
describe('nested occurrence counts', () => {
  it('outer repeats report correct op and consumed counts', () => {
    const a = analyzePattern(buildNestedLace())
    const row = a.rows[0]
    const outer = row.occurrences.filter((o) => o.label === '外层花边 A')
    expect(outer).toHaveLength(2)
    for (const o of outer) {
      expect(o.opCount).toBe(8)
      expect(o.consumedCount).toBe(8)
    }
    const inner = row.occurrences.filter((o) => o.label === '内层花眼')
    expect(inner).toHaveLength(6)
    for (const o of inner) {
      // [YO, D] repeated 3× → each inner occurrence is one repetition = 2 ops.
      expect(o.opCount).toBe(2)
      expect(o.consumedCount).toBe(2)
    }
  })
})
