import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { parsePatternFile } from '../domain/persistence'
import { analyzePattern } from '../domain/pattern'

describe('bundled sample file', () => {
  it('examples/sample-patterns.lace.json 可解析且全部花样有效', () => {
    const text = readFileSync(resolve(process.cwd(), 'examples/sample-patterns.lace.json'), 'utf8')
    const parsed = parsePatternFile(text)
    expect(parsed.errors).toHaveLength(0)
    expect(parsed.value).not.toBeNull()
    const patterns = parsed.value!.patterns
    expect(patterns.length).toBeGreaterThanOrEqual(2)
    for (const p of patterns) {
      const analysis = analyzePattern(p)
      expect(analysis.valid, `${p.name} 应平衡：${analysis.issues.map((i) => i.message).join('; ')}`).toBe(true)
    }
    const six = patterns.find((p) => p.name.includes('6 针'))
    expect(six?.castOn).toBe(6)
    const nested = patterns.find((p) => p.name.includes('嵌套'))
    expect(nested?.castOn).toBe(18)
  })
})
