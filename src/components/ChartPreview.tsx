import { useState } from 'react'
import type { Pattern, RowComputation } from '../domain/types'
import { chartDirection, faceLabel, STITCH_LEGEND, displaySymbol, pathLabel, STITCH_SPEC, SYMBOL_LABEL } from '../domain/stitches'
import { Chart } from './Chart'
import { StitchGlyph } from './StitchGlyph'

interface PreviewProps {
  pattern: Pattern
  analysis: RowComputation[]
  selectedRow: number
  onSelectRow: (index: number) => void
}

export function ChartPreview({ pattern, analysis, selectedRow, onSelectRow }: PreviewProps) {
  const [showFlatTable, setShowFlatTable] = useState(true)
  const row = analysis[selectedRow] ?? analysis[0]
  const dir = row ? chartDirection(row.face) : 'ltr'

  const totalExpanded = analysis.reduce((sum, r) => sum + r.expandedCount, 0)
  const totalStored = analysis.reduce((sum, r) => sum + r.storedStitches, 0)
  const totalRepeats = analysis.reduce((sum, r) => sum + r.repeatNodes, 0)

  return (
    <div className="stack">
      <div className="panel">
        <div className="panel-head">
          <h2>图解与文字说明</h2>
          <span className="badge badge-muted">{pattern.name}</span>
          <div className="spacer" />
          <div className="toolbar-group">
            {analysis.map((r) => (
              <button
                key={r.rowId}
                className={`btn btn-sm ${r.rowIndex === selectedRow ? 'btn-primary' : ''}`}
                onClick={() => onSelectRow(r.rowIndex)}
              >
                第 {r.rowIndex + 1} 行 {faceLabel(r.face)}
              </button>
            ))}
          </div>
        </div>
        <div className="panel-body">
          {row ? (
            <>
              <div className="chart-controls">
                <div className={`chart-readdir ${dir === 'rtl' ? 'readdir-rtl' : 'readdir-ltr'}`}>
                  {dir === 'rtl' ? '← 正面行：从右往左读' : '反面行：从左往右读 →'}
                </div>
                <span className="chip">旧针 {row.oldCount}</span>
                <span className="chip">消耗 {row.consumedTotal}</span>
                <span className="chip">产出 {row.producedCount}</span>
                <span className="chip">展开操作 {row.expandedCount}</span>
                <span className="chip">存储针法 {row.storedStitches}</span>
                <span className="chip">重复节点 {row.repeatNodes}</span>
                <span className="badge badge-ok">平衡</span>
              </div>

              <div className="comparison-bar" data-testid="expand-comparison">
                <span>
                  符号对照：反面 K 显示<b>上针</b>符号，反面 P 显示<b>下针</b>符号；文字指令始终写实际针法。
                </span>
                <span>
                  全花样完全展开 <strong>{totalExpanded}</strong> 个操作，存储针法 <strong>{totalStored}</strong> 个 + 重复节点{' '}
                  <strong>{totalRepeats}</strong> 个。
                </span>
              </div>

              <div className="chart-wrap" style={{ marginTop: 12 }}>
                <Chart row={row} />
              </div>

              {row.note ? (
                <div className="issue issue-info" style={{ marginTop: 12 }}>
                  <span className="issue-icon">✎</span>
                  <span>{row.note}</span>
                </div>
              ) : null}

              <div className="row" style={{ marginTop: 12 }}>
                <button className="btn btn-sm" onClick={() => setShowFlatTable((v) => !v)}>
                  {showFlatTable ? '收起' : '展开'}逐针文字说明
                </button>
                <span className="muted">
                  文字按实际织造顺序（本行左侧起点 → 右侧终点）排列。
                </span>
              </div>

              {showFlatTable ? (
                <div style={{ maxHeight: 420, overflow: 'auto', marginTop: 10, border: '1px solid var(--line)', borderRadius: 10 }}>
                  <table className="op-table" data-testid="flat-instructions">
                    <thead>
                      <tr>
                        <th style={{ width: 48 }}>#</th>
                        <th style={{ width: 76 }}>图解</th>
                        <th style={{ width: 90 }}>指令</th>
                        <th>重复位置</th>
                        <th>消耗旧针</th>
                      </tr>
                    </thead>
                    <tbody>
                      {row.ops.map((op) => {
                        const sym = displaySymbol(row.face, op.kind)
                        return (
                          <tr key={op.key} className={row.overrun && row.overrun.flatIndex === op.flatIndex ? 'is-overrun' : ''}>
                            <td className="mono">{op.flatIndex + 1}</td>
                            <td>
                              <StitchGlyph symbol={sym} size={20} title={SYMBOL_LABEL[sym]} />
                            </td>
                            <td>
                              <b>{op.kind}</b> <span className="muted">{STITCH_SPEC[op.kind].name}</span>
                            </td>
                            <td>
                              <span className="path-tag">{pathLabel(op.path)}</span>
                            </td>
                            <td className="mono">
                              {op.consume === 0
                                ? '—（挂针）'
                                : op.consumedStart === op.consumedEnd
                                  ? `#${op.consumedStart + 1}`
                                  : `#${op.consumedStart + 1}–#${op.consumedEnd + 1}`}
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              ) : null}
            </>
          ) : (
            <div className="empty-state">没有可预览的行</div>
          )}
        </div>
      </div>

      <div className="panel">
        <div className="panel-head">
          <h2>针法图例</h2>
        </div>
        <div className="panel-body">
          <div className="legend-grid">
            {STITCH_LEGEND.map((s) => (
              <div className="legend-item" key={s.kind}>
                <StitchGlyph symbol={s.kind === 'K' ? 'knit' : s.kind === 'P' ? 'purl' : s.kind === 'YO' ? 'yo' : 'dec'} size={26} />
                <div className="legend-text">
                  <span className="legend-name">{s.label}</span>
                  <span className="legend-rule">消耗 {s.consume} · 产出 {s.produce}</span>
                </div>
              </div>
            ))}
          </div>
          <div className="helper-text" style={{ marginTop: 12 }}>
            每个操作产出画成一格；下方旧针条编号表示本行进入时的旧针顺序。梯形宽度＝该操作消耗的旧针数，
            D 右并针跨两根旧针，YO 挂针不落旧针（虚线落在两根旧针之间）。正面行的旧针条从右往左编号，
            反面行从左往右编号。
          </div>
        </div>
      </div>
    </div>
  )
}
