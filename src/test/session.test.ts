import { beforeEach, describe, expect, it } from 'vitest'
import {
  archiveSession,
  confirmOperation,
  finishSession,
  isSessionFrozenStale,
  reopenSession,
  sessionView,
  startSession,
  turnBackRow,
  turnRow,
  undoOperation,
  SessionError,
} from '../domain/session'
import { buildNestedLace, buildSixStitchCheck, stitch } from '../domain/examples'
import { analyzePattern } from '../domain/pattern'
import type { KnitSession, Pattern } from '../domain/types'
import { withRowNodes } from '../domain/edit'

function runAll(session: KnitSession, n: number): KnitSession {
  let s = session
  for (let i = 0; i < n; i += 1) s = confirmOperation(s)
  return s
}

describe('guided session', () => {
  let pattern: Pattern
  let session: KnitSession

  beforeEach(() => {
    pattern = buildSixStitchCheck()
    session = startSession(pattern)
  })

  it('开始跟织时锁定花样版本快照', () => {
    expect(session.frozenPattern.id).toBe(pattern.id)
    expect(session.frozenRevision).toBe(pattern.revision)
    expect(session.status).toBe('active')
    expect(session.events[0].type).toBe('start')
  })

  it('逐针确认推进旧针消耗与新针产出', () => {
    // row 0: K1, [YO,D]x2, K1 -> 5 ops
    const v0 = sessionView(session)
    expect(v0.ops).toHaveLength(6)
    expect(v0.oldCount).toBe(6)
    session = confirmOperation(session) // K
    let v = sessionView(session)
    expect(v.oldConsumed).toBe(1)
    expect(v.newProduced).toBe(1)
    session = confirmOperation(session) // YO
    v = sessionView(session)
    expect(v.oldConsumed).toBe(1)
    expect(v.newProduced).toBe(2)
    session = confirmOperation(session) // D
    v = sessionView(session)
    expect(v.oldConsumed).toBe(3)
    expect(v.newProduced).toBe(3)
  })

  it('未做完整行不能换向', () => {
    session = confirmOperation(session)
    expect(() => turnRow(session)).toThrow(SessionError)
    const v = sessionView(session)
    expect(v.canTurn).toBe(false)
  })

  it('做完整行后可换向，下一行旧针数=上一行产出', () => {
    const row = sessionView(session)
    session = runAll(session, row.ops.length)
    expect(sessionView(session).rowComplete).toBe(true)
    expect(sessionView(session).canTurn).toBe(true)
    session = turnRow(session)
    expect(session.rowIndex).toBe(1)
    const v = sessionView(session)
    expect(v.face).toBe('WS')
    expect(v.oldCount).toBe(6)
  })

  it('撤回纠正：倒退操作会撤销旧针消耗与新针产出', () => {
    session = runAll(session, 3)
    const before = sessionView(session)
    session = undoOperation(session)
    const after = sessionView(session)
    expect(after.opsConfirmed).toBe(before.opsConfirmed - 1)
    expect(after.newProduced).toBeLessThan(before.newProduced)
    expect(session.events.some((e) => e.type === 'undo')).toBe(true)
  })

  it('退回上一行回到该行行尾，可逐针撤回纠正', () => {
    expect(() => undoOperation(session)).toThrow(/没有可退回/)
    const row = sessionView(session)
    session = runAll(session, row.ops.length)
    session = turnRow(session)
    expect(session.rowIndex).toBe(1)
    session = turnBackRow(session)
    expect(session.rowIndex).toBe(0)
    // Back at the previous row's end for correction; undo to rework it.
    expect(session.opsConfirmed).toBe(6)
    expect(sessionView(session).canTurn).toBe(true)
    session = undoOperation(session)
    expect(sessionView(session).canTurn).toBe(false)
  })

  it('跟织期间作者修改草稿不改变冻结版本', () => {
    const draftEdited = withRowNodes(
      { ...pattern, revision: pattern.revision + 1 },
      pattern.rows[0].id,
      [stitch('K')],
    )
    expect(isSessionFrozenStale(session, draftEdited)).toBe(true)
    // Session still uses the original frozen ops
    const v = sessionView(session)
    expect(v.ops).toHaveLength(6)
    expect(v.oldCount).toBe(6)
  })

  it('未修改草稿时不算过期', () => {
    expect(isSessionFrozenStale(session, pattern)).toBe(false)
  })

  it('完成与重新打开', () => {
    const row0 = sessionView(session)
    session = runAll(session, row0.ops.length)
    session = turnRow(session)
    const row1 = sessionView(session)
    session = runAll(session, row1.ops.length)
    expect(sessionView(session).canFinish).toBe(true)
    session = finishSession(session)
    expect(session.status).toBe('finished')
    session = reopenSession(session)
    expect(session.status).toBe('active')
    session = archiveSession(session)
    expect(session.status).toBe('archived')
    expect(() => confirmOperation(session)).toThrow(SessionError)
  })

  it('有错误的花样不能开始跟织', () => {
    const bad: Pattern = {
      ...buildSixStitchCheck(),
      castOn: 5,
    }
    expect(() => startSession(bad)).toThrow(SessionError)
  })

  it('嵌套花边可以逐针走完并保留重复位置', () => {
    const nested = buildNestedLace()
    const analysis = analyzePattern(nested)
    expect(analysis.valid).toBe(true)
    let s = startSession(nested)
    const total = analysis.rows.reduce((sum, r) => sum + r.ops.length, 0)
    s = runAll(s, analysis.rows[0].ops.length)
    s = turnRow(s)
    s = runAll(s, analysis.rows[1].ops.length)
    const v = sessionView(s)
    expect(v.rowComplete).toBe(true)
    expect(v.canFinish).toBe(true)
    expect(total).toBe(analysis.rows[0].ops.length + analysis.rows[1].ops.length)
  })
})
