import { useEffect, useMemo, useState } from 'react'
import {
  opSequenceText,
  solveHoleFill,
  type FillSolution,
  type HoleFillResult,
} from '../domain/holeFill'
import { HoleChart } from './HoleChart'

export interface HoleFillFormValues {
  oldCount: number
  holes: number[]
  protectedStitches: number[]
  maxDistance: number
}

interface HoleComposerProps {
  values: HoleFillFormValues
  onChange: (values: HoleFillFormValues) => void
  /** True once the user confirmed an insertion; the result is then stale. */
  invalidated: boolean
  staleReason: string | null
  onInsert: (result: HoleFillResult) => void
  onInsertNew: (result: HoleFillResult) => void
  canInsertNew: boolean
  /** Optional budget override for demonstrating exhaustion. */
  budget?: number
  budgetDemo: boolean
  onToggleBudgetDemo: () => void
}

const PRESETS: Array<{ id: string; label: string; hint: string; values: HoleFillFormValues }> = [
  {
    id: 'example',
    label: '题目示例（N=8，孔 1/3）',
    hint: '距离上限 1，无保护针 → K YO D YO D K K K',
    values: { oldCount: 8, holes: [1, 3], protectedStitches: [], maxDistance: 1 },
  },
  {
    id: 'spread',
    label: '分散孔（N=20，3 个孔）',
    hint: '孔之间间隔大，候选互不争抢',
    values: { oldCount: 20, holes: [2, 9, 16], protectedStitches: [], maxDistance: 3 },
  },
  {
    id: 'dense',
    label: '密集孔（N=18，6 个孔）',
    hint: '候选互相抢针，枚举法需要更多回溯',
    values: { oldCount: 18, holes: [0, 6, 10, 14, 15, 18], protectedStitches: [], maxDistance: 3 },
  },
]

function parseGapList(raw: string): { list: number[]; error: string | null } {
  const list: number[] = []
  for (const token of raw.split(/[,，\s]+/)) {
    if (!token) continue
    const n = Number(token)
    if (!Number.isInteger(n)) return { list, error: `「${token}」不是整数` }
    list.push(n)
  }
  return { list, error: null }
}

/**
 * Free-text list input (comma/space separated). Keeps its own draft string so the
 * separators typed by the user are never reformatted mid-edit; only valid tokens
 * are propagated upward. Re-syncs when the value changes from outside (presets).
 */
function ListInput({
  id,
  testId,
  value,
  placeholder,
  onCommit,
}: {
  id: string
  testId: string
  value: number[]
  placeholder: string
  onCommit: (list: number[]) => void
}) {
  const [draft, setDraft] = useState(value.join(', '))
  useEffect(() => {
    setDraft((prev) => (parseGapList(prev).list.join(',') === value.join(',') ? prev : value.join(', ')))
  }, [value])
  return (
    <input
      id={id}
      className="input"
      placeholder={placeholder}
      data-testid={testId}
      value={draft}
      onChange={(e) => {
        setDraft(e.target.value)
        const { list, error } = parseGapList(e.target.value)
        if (!error) onCommit(list)
      }}
    />
  )
}

export function HoleComposer({
  values,
  onChange,
  invalidated,
  staleReason,
  onInsert,
  onInsertNew,
  canInsertNew,
  budget,
  budgetDemo,
  onToggleBudgetDemo,
}: HoleComposerProps) {
  const result = useMemo(
    () => solveHoleFill(values, budget !== undefined ? { budget } : {}),
    [values, budget],
  )
  const best = result.best

  const insertDisabled = !best?.proven || invalidated

  return (
    <div className="stack">
      <div className="panel">
        <div className="panel-head">
          <h2>单行镂空合成</h2>
          <span className="badge badge-muted">先放孔 → 再安排并针抵消</span>
          <div className="spacer" />
          <div className="toolbar-group">
            {PRESETS.map((p) => (
              <button
                key={p.id}
                className="btn btn-sm"
                title={p.hint}
                data-testid={`preset-${p.id}`}
                onClick={() => onChange(p.values)}
              >
                {p.label}
              </button>
            ))}
            <button
              className={`btn btn-sm ${budgetDemo ? 'btn-danger' : ''}`}
              data-testid="toggle-budget-demo"
              title="把候选法搜索预算压到很小，演示「预算耗尽只显示未证最优」"
              onClick={onToggleBudgetDemo}
            >
              {budgetDemo ? '关闭预算演示' : '预算耗尽演示'}
            </button>
          </div>
        </div>
        <div className="panel-body stack">
          <div className="row">
            <div className="field">
              <label htmlFor="hf-old">旧针数 N</label>
              <input
                id="hf-old"
                className="input input-sm"
                type="number"
                min={1}
                max={200}
                value={values.oldCount}
                onChange={(e) => {
                  const v = Number(e.target.value)
                  if (Number.isInteger(v) && v >= 1) onChange({ ...values, oldCount: v })
                }}
              />
            </div>
            <div className="field">
              <label htmlFor="hf-dist">允许配对最大距离</label>
              <input
                id="hf-dist"
                className="input input-sm"
                type="number"
                min={0}
                max={50}
                value={values.maxDistance}
                onChange={(e) => {
                  const v = Number(e.target.value)
                  if (Number.isInteger(v) && v >= 0) onChange({ ...values, maxDistance: v })
                }}
              />
            </div>
            <div className="field" style={{ flex: 1, minWidth: 200 }}>
              <label htmlFor="hf-holes">孔所在的旧针间隙（0 在首针前，j 在旧针 j 之后）</label>
              <ListInput
                id="hf-holes"
                testId="hf-holes"
                placeholder="例如 1, 3"
                value={values.holes}
                onCommit={(list) => onChange({ ...values, holes: list })}
              />
            </div>
            <div className="field" style={{ flex: 1, minWidth: 200 }}>
              <label htmlFor="hf-prot">受保护旧针（不得被并针，按工作顺序编号）</label>
              <ListInput
                id="hf-prot"
                testId="hf-prot"
                placeholder="例如 3（留空表示无）"
                value={values.protectedStitches}
                onCommit={(list) => onChange({ ...values, protectedStitches: list })}
              />
            </div>
          </div>

          <div className="helper-text">
            每个孔插入一个 YO（+1），配一个由旧针 i、i+1 组成的 D（−1）：距离取 |孔位 − i|。受保护针不得并入 D，两个 D 不共享旧针，
            D 内部的间隙不能放孔，孔位不得重复；没参与并针的旧针织 K。因此整行消耗与产出都等于 N。
          </div>

          {budget !== undefined ? (
            <div className="issue issue-warning" data-testid="budget-banner">
              <span className="issue-icon">!</span>
              <span>演示预算：候选法最多访问 {budget} 个搜索节点；超出即显示「候选及未证最优」。</span>
            </div>
          ) : null}

          {!result.problem.valid ? (
            <div className="issue-list">
              {result.problem.issues.map((msg, i) => (
                <div key={i} className="issue issue-error">
                  <span className="issue-icon">✕</span>
                  <span>{msg}</span>
                </div>
              ))}
            </div>
          ) : null}
        </div>
      </div>

      {result.problem.valid ? (
        <div className="panel">
          <div className="panel-head">
            <h2>两种求解路径对照</h2>
            <span className={`badge ${best ? 'badge-ok' : 'badge-error'}`} data-testid="overall-status">
              {best ? '已证最优，可确认插入' : '无合法解'}
            </span>
            <div className="spacer" />
            {best ? (
              <span className="muted mono">总距离 {best.cost}</span>
            ) : null}
          </div>
          <div className="panel-body stack">
            <div className="solver-grid">
              <SolverCard testId="solver-candidates" solve={result.candidate} title="候选枚举 + 互斥回溯" />
              <SolverCard testId="solver-window" solve={result.window} title="沿旧针推进的窗口 DP" />
            </div>

            {best ? (
              <div className="comparison-bar">
                <span>
                  采用方案（<b>{best.method === 'candidates' ? '候选法' : '窗口法'}</b>）：生成操作{' '}
                  <strong data-testid="op-sequence">{opSequenceText(best.ops)}</strong>
                </span>
                <span>
                  消耗 <strong>{best.totalConsume}</strong> · 产出 <strong>{best.totalProduce}</strong> ·
                  旧针 N=<strong>{result.problem.oldCount}</strong>
                </span>
              </div>
            ) : (
              <div className="issue issue-error">
                <span className="issue-icon">✕</span>
                <span>
                  {result.problem.holes.length === 0
                    ? '没有孔（整行 K 即可）。'
                    : '在允许距离与约束下找不到合法配对：请调大距离上限、减少孔/保护针，或检查孔是否落在某个 D 的内部间隙。'}
                </span>
              </div>
            )}

            <ResultTable result={result} />

            {invalidated ? (
              <div className="issue issue-warning" data-testid="stale-result">
                <span className="issue-icon">↺</span>
                <span>
                  孔位或保护针已改变，之前确认的结果已失效：{staleReason ?? '请重新求解并确认'}。
                  当前显示的仍是实时重算的结果，需再次点击确认才能写入草稿。
                </span>
              </div>
            ) : null}

            <div className="row" style={{ marginTop: 4 }}>
              <button
                className="btn btn-primary"
                data-testid="insert-row"
                disabled={insertDisabled}
                title={
                  insertDisabled
                    ? invalidated
                      ? '结果已失效，请重新确认'
                      : '只有完整合法且已证最优的结果才能插入草稿'
                    : '把生成的行追加到当前花样草稿'
                }
                onClick={() => onInsert(result)}
              >
                确认插入到当前草稿
              </button>
              <button
                className="btn"
                data-testid="insert-new"
                disabled={!best?.proven || !canInsertNew || invalidated}
                title={canInsertNew ? '以生成的行新建一个花样' : '先打开或新建一个花样'}
                onClick={() => onInsertNew(result)}
              >
                另存为新花样
              </button>
              <span className="muted">
                只有完整合法且已证最优（绿色）的结果才能确认插入；预算耗尽只显示候选与未证最优。
              </span>
            </div>
          </div>
        </div>
      ) : null}

      {result.problem.valid ? (
        <div className="panel">
          <div className="panel-head">
            <h2>合成图解</h2>
            <span className="chip">孔 {result.problem.holes.length}</span>
            <span className="chip">受保护 {result.problem.protected.length}</span>
            <span className="chip">旧针 {result.problem.oldCount}</span>
          </div>
          <div className="panel-body">
            <div className="chart-wrap">
              <HoleChart problem={result.problem} ops={best?.ops ?? []} />
            </div>
            <div className="helper-text" style={{ marginTop: 10 }}>
              图解同时展示：孔（间隙上的圆点）、并针消耗（×2 梯形合并两根旧针）以及被保护针的去向（金色「保护→K」）。
              跟织时沿生成的指令（K/YO/D）运行，不另造一套针数规则——生成行会交给现有校验，消耗与产出都应等于 N。
            </div>
          </div>
        </div>
      ) : null}
    </div>
  )
}

function SolverCard({ solve, title, testId }: { solve: FillSolution; title: string; testId: string }) {
  const tone =
    solve.status === 'optimal' ? 'badge-ok' : solve.status === 'budget' ? 'badge-warn' : 'badge-error'
  const label =
    solve.status === 'optimal' ? '已证最优' : solve.status === 'budget' ? '预算耗尽·未证最优' : '无合法解'
  return (
    <div className="solver-card" data-testid={testId}>
      <div className="solver-card-head">
        <strong>{title}</strong>
        <span className={`badge ${tone}`} data-testid={`${testId}-status`}>
          {label}
        </span>
      </div>
      <div className="solver-card-body">
        <div className="solver-metrics">
          <span>
            总距离 <b className="mono">{solve.cost ?? '—'}</b>
          </span>
          <span>
            搜索节点 <b className="mono">{solve.nodes}</b>
          </span>
        </div>
        <div className="mono" style={{ fontSize: 12 }}>
          配对：{solve.pairs.length ? solve.pairs.map((p) => `孔${p.hole}→D(${p.start},${p.start + 1})`).join('  ') : '—'}
        </div>
        <div className="mono" style={{ fontSize: 12 }}>
          i 序列：{solve.iSequence.length ? `[${solve.iSequence.join(', ')}]` : '—'}
        </div>
        <div className="helper-text">{solve.message}</div>
      </div>
    </div>
  )
}

function ResultTable({ result }: { result: HoleFillResult }) {
  if (result.inspection.length === 0) return null
  return (
    <div style={{ overflowX: 'auto', border: '1px solid var(--line)', borderRadius: 10 }}>
      <table className="op-table" data-testid="candidate-table">
        <thead>
          <tr>
            <th>孔（间隙）</th>
            <th>候选 D(i,i+1)</th>
            <th>距离</th>
            <th>状态</th>
          </tr>
        </thead>
        <tbody>
          {result.inspection.map((rows) => {
            const chosen = result.best?.pairs.find((p) => p.hole === rows[0]?.hole)
            return rows.map((c, i) => (
              <tr key={`${c.hole}-${c.start}`} className={chosen?.start === c.start ? 'is-chosen' : ''}>
                {i === 0 ? (
                  <td className="mono" rowSpan={rows.length}>
                    孔 {c.hole}（{rows.length} 个候选）
                  </td>
                ) : null}
                <td className="mono">
                  D({c.start},{c.start + 1})
                </td>
                <td className="mono">{c.distance}</td>
                <td>
                  {!c.eligible ? (
                    <span className="badge badge-error">
                      {c.reason === 'internal-hole' ? '内部有孔' : '触及受保护针'}
                    </span>
                  ) : chosen?.start === c.start ? (
                    <span className="badge badge-ok">采用</span>
                  ) : (
                    <span className="badge badge-muted">可用</span>
                  )}
                </td>
              </tr>
            ))
          })}
        </tbody>
      </table>
    </div>
  )
}
