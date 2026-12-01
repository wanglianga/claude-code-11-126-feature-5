import { useEffect, useMemo, useState } from 'react'
import type { KnitSession, Pattern, SessionView } from '../domain/types'
import {
  confirmOperation,
  finishSession,
  isSessionFrozenStale,
  reopenSession,
  sessionView,
  turnBackRow,
  turnRow,
  undoOperation,
} from '../domain/session'
import {
  compactPath,
  displaySymbol,
  faceLabel,
  pathLabel,
  STITCH_SPEC,
  SYMBOL_LABEL,
  summarizeNodes,
} from '../domain/stitches'
import { formatTime } from '../domain/util'
import { Chart } from './Chart'
import { Locator } from './Locator'
import { StitchGlyph } from './StitchGlyph'

interface WorkbenchProps {
  session: KnitSession
  draftPattern: Pattern | null
  onSessionChange: (session: KnitSession) => void
  onError: (message: string) => void
  onNotice: (message: string) => void
  onOpenChartForRow: (rowIndex: number) => void
}

const EVENT_TONE: Record<string, string> = {
  start: 'start',
  confirm: 'confirm',
  undo: 'undo',
  turn: 'turn',
  turnBack: 'turnBack',
  finish: 'finish',
  reopen: 'reopen',
  archive: 'start',
  repair: 'turn',
  freeze: 'start',
}

const EVENT_LABEL: Record<string, string> = {
  start: '开始',
  confirm: '完成一针',
  undo: '撤回',
  turn: '换向',
  turnBack: '退回上一行',
  finish: '完成',
  reopen: '重新打开',
  archive: '归档',
  repair: '修正',
  freeze: '锁定',
}

export function Workbench({
  session,
  draftPattern,
  onSessionChange,
  onError,
  onNotice,
  onOpenChartForRow,
}: WorkbenchProps) {
  const view = useMemo<SessionView>(() => sessionView(session), [session])
  const [jumpTarget, setJumpTarget] = useState<number | null>(null)
  const stale = draftPattern ? isSessionFrozenStale(session, draftPattern) : false

  const act = (fn: (s: KnitSession) => KnitSession, success?: string) => {
    try {
      const next = fn(session)
      onSessionChange(next)
      if (success) onNotice(success)
    } catch (e) {
      onError(e instanceof Error ? e.message : String(e))
    }
  }

  const nextOp = view.nextOp
  const currentOp = nextOp ?? (view.ops.length ? view.ops[view.ops.length - 1] : null)
  const handleJump = (flatIndex: number) => {
    if (session.status !== 'active') {
      onError('已完成的跟织需先「重新打开」才能调整当前针')
      return
    }
    if (flatIndex < view.opsConfirmed) {
      // Jumping backwards = undoing the difference, for correction.
      let s = session
      const steps = view.opsConfirmed - flatIndex
      try {
        for (let i = 0; i < steps; i += 1) s = undoOperation(s)
        onSessionChange(s)
        onNotice(`已退回到第 ${flatIndex + 1} 针进行纠正`)
      } catch (e) {
        onError(e instanceof Error ? e.message : String(e))
      }
    } else if (flatIndex > view.opsConfirmed) {
      setJumpTarget(flatIndex)
      onNotice(
        `定位到第 ${flatIndex + 1} 针（${view.ops[flatIndex]?.kind ?? ''}）。确认前面的针都已完成后再逐针确认；不会跳过未确认的针。`,
      )
    } else {
      setJumpTarget(null)
    }
  }

  const symbol = currentOp ? displaySymbol(view.face, currentOp.kind) : null
  const showJumpNotice = jumpTarget !== null && jumpTarget > view.opsConfirmed

  // Keyboard shortcuts: Space/Enter confirms the current op, Backspace undoes,
  // and "T" turns the row. Ignored while typing in a field.
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      const tag = target?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) {
        return
      }
      if (session.status !== 'active') return
      if (e.key === ' ' || e.key === 'Enter') {
        if (!view.nextOp) return
        e.preventDefault()
        act(confirmOperation, '完成一针')
      } else if (e.key === 'Backspace') {
        if (view.opsConfirmed === 0) return
        e.preventDefault()
        act(undoOperation, '已退回上一针')
      } else if (e.key === 't' || e.key === 'T') {
        if (view.canTurn) act(turnRow, '已换向进入下一行')
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, view.nextOp, view.opsConfirmed, view.canTurn])

  return (
    <div className="stack">
      {stale ? (
        <div className="issue issue-info" data-testid="stale-banner">
          <span className="issue-icon">↺</span>
          <span>
            作者已修改草稿（当前设计 v{draftPattern?.revision}），但你正在织的是<b>锁定版本 v{session.frozenRevision}</b>。
            跟织说明不会悄悄改变；如需改用新版，请回到编辑页重新「开始跟织」。
          </span>
        </div>
      ) : null}

      {session.status !== 'active' ? (
        <div className={`issue ${session.status === 'finished' ? 'issue-ok' : 'issue-info'}`}>
          <span className="issue-icon">{session.status === 'finished' ? '✓' : 'ℹ'}</span>
          <span>
            {session.status === 'finished' ? '本次跟织已完成。' : '本次跟织已归档，只读。'}
            {session.status === 'finished' ? '可「重新打开」继续纠正，或新建跟织。' : ''}
          </span>
          {session.status === 'finished' ? (
            <button className="btn btn-sm" style={{ marginLeft: 'auto' }} onClick={() => act(reopenSession, '已重新打开')}>
              重新打开
            </button>
          ) : null}
        </div>
      ) : null}

      <div className="wb-grid">
        <div className="stack">
          <div className="panel">
            <div className="panel-head">
              <h2>逐针跟织</h2>
              <span className="badge badge-muted" title="跟织锁定版本">
                锁定 v{session.frozenRevision}
              </span>
              <span className={`badge ${view.face === 'RS' ? 'badge-rs' : 'badge-ws'}`}>
                第 {view.rowIndex + 1} 行 · {faceLabel(view.face)}
              </span>
              <div className="spacer" />
              <span className="muted">总进度 {view.progressPct}%</span>
            </div>
            <div className="panel-body stack">
              <div className="progress-track" aria-hidden>
                <div className="progress-fill" style={{ width: `${view.progressPct}%` }} />
              </div>

              <div className="knit-hero">
                <div className="knit-current" data-testid="current-op">
                  {currentOp ? (
                    <>
                      <div className="eyebrow">当前操作 · 第 {currentOp.flatIndex + 1}/{view.ops.length} 针</div>
                      <div className="op-name">
                        {symbol ? (
                          <StitchGlyph
                            symbol={symbol}
                            size={38}
                            title={`图解符号：${SYMBOL_LABEL[symbol]}`}
                          />
                        ) : null}
                        {STITCH_SPEC[currentOp.kind].name}
                        <span className="op-kind">{currentOp.kind}</span>
                      </div>
                      <div className="helper-text" style={{ marginTop: 6 }}>
                        不留空位：<b>{pathLabel(currentOp.path)}</b>
                        {symbol ? ` · 图示为${SYMBOL_LABEL[symbol]}` : ''}
                      </div>
                      <div className="helper-text">
                        {currentOp.consume === 0
                          ? '挂针不消耗旧针，只在针上绕一圈产生 1 根新针。'
                          : currentOp.consumedStart === currentOp.consumedEnd
                            ? `消耗旧针 #${currentOp.consumedStart + 1}，产出 1 根新针。`
                            : `消耗旧针 #${currentOp.consumedStart + 1}–#${currentOp.consumedEnd + 1}（${currentOp.consume} 根），合并产出 1 根新针。`}
                      </div>
                      {view.rowComplete ? (
                        <div className="issue issue-ok" style={{ marginTop: 10 }}>
                          <span className="issue-icon">✓</span>
                          <span>本行 {view.ops.length} 针全部完成，可换向。</span>
                        </div>
                      ) : null}
                    </>
                  ) : (
                    <div className="empty-state">本行没有操作</div>
                  )}
                </div>

                <div style={{ flex: 1, minWidth: 220 }} className="knit-stat-grid">
                  <Stat label="本行旧针数" value={view.oldCount} />
                  <Stat label="本行产出" value={view.row.producedCount} />
                  <Stat label="旧针已耗" value={view.oldConsumed} sub={`/ ${view.oldCount}`} />
                  <Stat
                    label="新针已生"
                    value={view.newProduced}
                    sub={`/ ${view.row.producedCount}`}
                  />
                  <Stat
                    label="剩余旧针"
                    value={view.remainingOld}
                    tone={view.remainingOld > 0 && view.rowComplete ? 'warn' : undefined}
                  />
                  <Stat label="剩余操作" value={view.remainingOps} />
                </div>
              </div>

              {view.row.issues.length > 0 ? (
                <div className="issue-list">
                  {view.row.issues.map((issue, i) => (
                    <div key={i} className={`issue issue-${issue.severity}`}>
                      <span className="issue-icon">{issue.severity === 'error' ? '✕' : '!'}</span>
                      <div>
                        <span>{issue.message}</span>
                        {issue.flatIndex !== undefined ? (
                          <div className="issue-loc">定位：第 {issue.flatIndex + 1} 针</div>
                        ) : null}
                      </div>
                    </div>
                  ))}
                </div>
              ) : null}

              {showJumpNotice && jumpTarget !== null ? (
                <div className="issue issue-warning" data-testid="jump-notice">
                  <span className="issue-icon">→</span>
                  <span>
                    已定位到第 {jumpTarget + 1} 针（{view.ops[jumpTarget]?.kind}）。
                    这是查看位置提示；实际跟织需按顺序逐针确认，不会跳过未完成的针。
                    <button className="btn btn-sm" style={{ marginLeft: 10 }} onClick={() => setJumpTarget(null)}>
                      清除定位
                    </button>
                  </span>
                </div>
              ) : null}

              <div className="action-bar">
                <button
                  className="btn btn-primary big-confirm"
                  data-testid="confirm-op"
                  disabled={!nextOp || session.status !== 'active'}
                  onClick={() => act(confirmOperation, '完成一针')}
                >
                  完成这一针 · {nextOp ? nextOp.kind : '—'}
                </button>
                <button
                  className="btn"
                  data-testid="undo-op"
                  disabled={view.opsConfirmed === 0 || session.status !== 'active'}
                  onClick={() => act(undoOperation, '已退回上一针')}
                >
                  ← 退回上一针
                </button>
                {!view.isLastRow ? (
                  <button
                    className="btn"
                    data-testid="turn-row"
                    disabled={!view.canTurn}
                    title={view.canTurn ? '本行已全部完成，换向进入下一行' : '未做完整行不能换向'}
                    onClick={() => act(turnRow, '已换向进入下一行')}
                  >
                    换向进入下一行 →
                  </button>
                ) : (
                  <button
                    className="btn btn-primary"
                    data-testid="finish"
                    disabled={!view.canFinish}
                    onClick={() => act(finishSession, '作品完成！')}
                  >
                    完成作品
                  </button>
                )}
                <button
                  className="btn"
                  data-testid="turn-back"
                  disabled={session.status !== 'active' || view.opsConfirmed > 0 || view.rowIndex === 0}
                  title={view.opsConfirmed > 0 ? '先把本行退回到行首' : '回到上一行行尾纠正'}
                  onClick={() => act(turnBackRow, '已退回上一行行尾')}
                >
                  退回上一行
                </button>
              </div>

              {!view.canTurn && !view.isLastRow ? (
                <div className="helper-text">
                  换向条件：本行 {view.ops.length} 个操作全部确认。当前还差 {view.remainingOps} 针。
                </div>
              ) : null}
              <div className="helper-text">
                快捷键：<span className="kbd">空格</span>/<span className="kbd">Enter</span> 完成这一针 ·{' '}
                <span className="kbd">Backspace</span> 撤回 · <span className="kbd">T</span> 换向（表格/输入框内不触发）
              </div>
            </div>
          </div>

          <div className="panel">
            <div className="panel-head">
              <h2>本行图解</h2>
              <span className={`badge ${view.face === 'RS' ? 'badge-rs' : 'badge-ws'}`}>
                {faceLabel(view.face)} · {view.face === 'RS' ? '从右往左读' : '从左往右读'}
              </span>
              <div className="spacer" />
              <button className="btn btn-sm btn-ghost" onClick={() => onOpenChartForRow(view.rowIndex)}>
                在预览页放大
              </button>
            </div>
            <div className="panel-body">
              <div className="chart-wrap">
                <Chart
                  row={view.row}
                  confirmed={view.opsConfirmed}
                  onSelectOp={handleJump}
                />
              </div>
              <div className="helper-text" style={{ marginTop: 10 }}>
                每个操作画成一格（上方），并用彩色梯形标明它消耗的旧针范围（下方旧针条）。
                与旧针对应关系由梯形对齐表达，而不是靠等宽格子猜。虚线梯形＝挂针不消耗旧针，落在两根旧针之间。
              </div>
            </div>
          </div>
        </div>

        <div className="stack">
          <Locator
            row={view.row}
            currentFlatIndex={
              view.nextOp ? view.nextOp.flatIndex : Math.max(0, view.ops.length - 1)
            }
            onJump={handleJump}
          />

          <div className="panel">
            <div className="panel-head">
              <h2>跟织记录</h2>
              <span className="muted">{session.events.length} 条</span>
              <div className="spacer" />
              <button className="btn btn-sm" onClick={() => onNotice('进度已自动保存在本地')}>
                已自动保存
              </button>
            </div>
            <div className="panel-body">
              <div className="event-log" data-testid="event-log">
                {session.events
                  .slice()
                  .reverse()
                  .map((ev) => (
                    <div className="event-row" key={ev.id}>
                      <div>
                        <div className="ev-time">{formatTime(ev.at)}</div>
                        <div className={`ev-type ev-tone-${EVENT_TONE[ev.type] ?? 'start'}`}>
                          {EVENT_LABEL[ev.type] ?? ev.type}
                        </div>
                      </div>
                      <div>{ev.message}</div>
                    </div>
                  ))}
              </div>
            </div>
          </div>

          <div className="panel">
            <div className="panel-head">
              <h2>锁定版本</h2>
            </div>
            <div className="panel-body" style={{ fontSize: 13 }}>
              <div className="helper-text">
                花样：<b>{session.frozenPattern.name}</b>（v{session.frozenRevision}）
              </div>
              <div className="helper-text">
                起针 {session.frozenPattern.castOn} 针 · {session.frozenPattern.rows.length} 行
              </div>
              <div className="mono muted" style={{ fontSize: 11, marginTop: 6 }}>
                指纹 {session.frozenHash}
              </div>
              <div className="helper-text" style={{ marginTop: 8 }}>
                跟织期间固定这份快照，作者修订草稿不会改变这里。
              </div>
            </div>
          </div>
        </div>
      </div>

      {currentOp ? (
        <div className="sr-only" aria-live="polite">
          当前第 {currentOp.flatIndex + 1} 针，{STITCH_SPEC[currentOp.kind].name}，位置{' '}
          {compactPath(currentOp.path)}
          {symbol ? `，图示 ${SYMBOL_LABEL[symbol]}` : ''}
        </div>
      ) : null}

      <div style={{ display: 'none' }}>{summarizeNodes([{ type: 'stitch', id: 'x', kind: 'K' }])}</div>
    </div>
  )
}

function Stat({
  label,
  value,
  sub,
  tone,
}: {
  label: string
  value: number
  sub?: string
  tone?: 'warn'
}) {
  return (
    <div className={`stat ${tone === 'warn' ? 'is-warn' : ''}`}>
      <div className="stat-label">{label}</div>
      <div className="stat-value">
        {value}
        {sub ? <small> {sub}</small> : null}
      </div>
    </div>
  )
}
