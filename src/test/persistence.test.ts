import { beforeEach, describe, expect, it } from 'vitest'
import {
  buildPatternFile,
  deletePattern,
  importPatternFile,
  listPatterns,
  listSessions,
  parsePatternFile,
  savePattern,
  saveSession,
} from '../domain/persistence'
import { buildNestedLace, buildSixStitchCheck } from '../domain/examples'
import { confirmOperation, startSession } from '../domain/session'
import { fingerprintPattern } from '../domain/pattern'

beforeEach(async () => {
  for (const p of await listPatterns()) await deletePattern(p.id)
})

describe('IndexedDB persistence', () => {
  it('保存后可重新读出花样', async () => {
    const pattern = buildSixStitchCheck()
    await savePattern(pattern)
    const all = await listPatterns()
    const found = all.find((p) => p.id === pattern.id)
    expect(found).toBeTruthy()
    expect(found?.rows).toHaveLength(2)
    expect(found?.castOn).toBe(6)
  })

  it('保存后恢复当前行、旧针已耗数、新针已生数和重复位置', async () => {
    const pattern = buildNestedLace()
    await savePattern(pattern)
    let session = startSession(pattern)
    session = confirmOperation(session)
    session = confirmOperation(session)
    session = confirmOperation(session)
    await saveSession(session)
    const sessions = await listSessions()
    const restored = sessions.find((s) => s.id === session.id)
    expect(restored).toBeTruthy()
    expect(restored?.rowIndex).toBe(0)
    expect(restored?.opsConfirmed).toBe(3)
    expect(restored?.progress.oldConsumed).toBe(session.progress.oldConsumed)
    expect(restored?.progress.newProduced).toBe(session.progress.newProduced)
    expect(restored?.progress.repeatCursor).toEqual(session.progress.repeatCursor)
    expect(restored?.frozenHash).toBe(fingerprintPattern(pattern))
  })
})

describe('pattern file roundtrip', () => {
  it('导出再导入保留内容并分配新 id', () => {
    const pattern = buildSixStitchCheck()
    const file = buildPatternFile([pattern], [])
    const text = JSON.stringify(file)
    const parsed = parsePatternFile(text)
    expect(parsed.errors).toHaveLength(0)
    expect(parsed.value).not.toBeNull()
    const imported = importPatternFile(parsed.value!)
    expect(imported.patterns).toHaveLength(1)
    expect(imported.patterns[0].name).toBe(pattern.name)
    expect(imported.patterns[0].id).not.toBe(pattern.id)
    expect(imported.remapped[0].patternId).toBe(pattern.id)
  })

  it('可离线重新打开：导出包含冻结跟织记录', () => {
    const pattern = buildNestedLace()
    const session = confirmOperation(startSession(pattern))
    const file = buildPatternFile([pattern], [session])
    const parsed = parsePatternFile(JSON.stringify(file))
    expect(parsed.errors).toHaveLength(0)
    const imported = importPatternFile(parsed.value!)
    expect(imported.sessions).toHaveLength(1)
    const s = imported.sessions[0]
    expect(s.frozenPattern.rows).toHaveLength(2)
    expect(s.opsConfirmed).toBe(1)
    // session's pattern id remaps to the new pattern id
    expect(s.patternId).toBe(imported.patterns[0].id)
  })

  it('拒绝非法文件并给出可定位错误', () => {
    expect(parsePatternFile('not json').errors[0]).toMatch(/JSON/)
    const badNode = JSON.stringify({
      format: 'lace-pattern-file',
      version: 1,
      patterns: [
        {
          name: 'bad',
          castOn: 4,
          rows: [{ nodes: [{ type: 'stitch', kind: 'X' }] }],
        },
      ],
    })
    const parsed = parsePatternFile(badNode)
    if (parsed.value) {
      // A bad node is dropped and replaced, but an invalid kind should surface in errors.
      expect(parsed.errors.some((e) => e.includes('未知针法'))).toBe(true)
    } else {
      expect(parsed.errors.length).toBeGreaterThan(0)
    }
  })

  it('拒绝无限/超大重复的文件', () => {
    const huge = JSON.stringify({
      format: 'lace-pattern-file',
      version: 1,
      patterns: [
        {
          name: 'huge',
          castOn: 4,
          rows: [
            {
              nodes: [
                {
                  type: 'repeat',
                  count: 1e9,
                  children: [{ type: 'stitch', kind: 'K' }],
                },
              ],
            },
          ],
        },
      ],
    })
    const parsed = parsePatternFile(huge)
    expect(parsed.errors.length).toBeGreaterThan(0)
  })
})
