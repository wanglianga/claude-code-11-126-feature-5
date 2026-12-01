import { useState } from 'react'
import type {
  Pattern,
  PatternIssue,
  PatternNode,
  RowComputation,
  StitchKind,
} from '../domain/types'
import { STITCH_LABEL, faceForRow, faceLabel, summarizeNodes } from '../domain/stitches'
import { MAX_DEPTH, MAX_REPEAT_COUNT } from '../domain/pattern'
import {
  addRepeat,
  addRow,
  addStitch,
  addStitchInsideRepeat,
  moveRow,
  removeNodeFromRow,
  removeRow,
  setCastOn,
  setPatternName,
  setRepeatCount,
  setRepeatLabel,
  setStitchKind,
  wrapNodesInRepeat,
} from '../domain/edit'
import { nowIso } from '../domain/util'
import { StitchKindGlyph } from './StitchGlyph'

interface EditorProps {
  pattern: Pattern
  analysis: RowComputation[]
  issues: PatternIssue[]
  disabled?: boolean
  onChange: (pattern: Pattern) => void
  onStartKnitting: () => void
  onSave: () => void
  dirty: boolean
}

type Selection = { rowId: string; nodeId: string | null } | null

export function PatternEditor({
  pattern,
  analysis,
  issues,
  disabled,
  onChange,
  onStartKnitting,
  onSave,
  dirty,
}: EditorProps) {
  const [selection, setSelection] = useState<Selection>(null)
  const [message, setMessage] = useState<string | null>(null)
  const errorCount = issues.filter((i) => i.severity === 'error').length

  const rowIssues = (index: number) => analysis[index]?.issues ?? []

  const appendStitch = (rowId: string, kind: StitchKind) => {
    const row = pattern.rows.find((r) => r.id === rowId)
    if (!row) return
    onChange(addStitch(pattern, rowId, row.nodes.length ? row.nodes[row.nodes.length - 1].id : null, kind))
    setMessage(null)
  }

  const appendRepeat = (rowId: string) => {
    const row = pattern.rows.find((r) => r.id === rowId)
    if (!row) return
    onChange(addRepeat(pattern, rowId, row.nodes.length ? row.nodes[row.nodes.length - 1].id : null))
  }

  const changeRepeatCount = (rowId: string, nodeId: string, raw: string) => {
    const value = Number(raw)
    const { pattern: next, error } = setRepeatCount(pattern, rowId, nodeId, value)
    if (error) {
      setMessage(error)
      return
    }
    setMessage(null)
    onChange(next)
  }

  const wrapSelection = (rowId: string) => {
    if (!selection || selection.rowId !== rowId || !selection.nodeId) {
      setMessage('先选中一个针法节点，再把它包进重复段')
      return
    }
    const row = pattern.rows.find((r) => r.id === rowId)
    if (!row) return
    const plain = row.nodes.find((n) => n.id === selection.nodeId)
    if (!plain || plain.type !== 'stitch') {
      setMessage('请选中一个单独的针法节点再包裹（可多选仅在展开视图中支持）')
      return
    }
    const nodes = wrapNodesInRepeat(row.nodes, [selection.nodeId], 2, '新重复')
    onChange({ ...pattern, revision: pattern.revision + 1, updatedAt: nowIso(), rows: pattern.rows.map((r) => (r.id === rowId ? { ...r, nodes } : r)) })
    setSelection(null)
    setMessage(null)
  }

  return (
    <div className="panel">
      <div className="panel-head">
        <h2>花样结构</h2>
        <span className={`badge ${errorCount ? 'badge-error' : 'badge-ok'}`}>
          {errorCount ? `${errorCount} 个错误` : '校验通过'}
        </span>
        <div className="spacer" />
        {dirty ? <span className="badge badge-muted">未保存</span> : null}
        <button className="btn btn-sm" onClick={onSave} disabled={disabled}>
          保存到本地
        </button>
        <button
          className="btn btn-sm btn-primary"
          onClick={onStartKnitting}
          disabled={disabled || errorCount > 0}
          title={errorCount ? '先修正错误才能开始跟织' : '锁定当前版本并开始逐针跟织'}
        >
          开始跟织
        </button>
      </div>

      <div className="panel-body stack">
        <div className="row">
          <div className="field" style={{ flex: 1, minWidth: 160 }}>
            <label htmlFor="pattern-name">花样名称</label>
            <input
              id="pattern-name"
              className="input"
              value={pattern.name}
              disabled={disabled}
              onChange={(e) => onChange(setPatternName(pattern, e.target.value))}
            />
          </div>
          <div className="field">
            <label htmlFor="cast-on">起针数（第 1 行旧针）</label>
            <input
              id="cast-on"
              className="input input-sm"
              type="number"
              min={1}
              value={pattern.castOn}
              disabled={disabled}
              onChange={(e) => {
                const v = Number(e.target.value)
                if (Number.isInteger(v) && v >= 1) onChange(setCastOn(pattern, v))
              }}
            />
          </div>
          <div className="field">
            <label>修订版本</label>
            <div style={{ paddingTop: 8 }}>
              <span className="chip">v{pattern.revision}</span>
            </div>
          </div>
        </div>

        {message ? (
          <div className="issue issue-warning">
            <span className="issue-icon">!</span>
            <span>{message}</span>
          </div>
        ) : null}

        <div className="helper-text">
          每一行按实际织造顺序保存。节点从上到下依次是：针法、可嵌套的重复段。重复次数限制 1–{MAX_REPEAT_COUNT}，
          嵌套最多 {MAX_DEPTH} 层，不留无限循环。
        </div>

        <div>
          {pattern.rows.map((row, index) => {
            const comp = analysis[index]
            const face = faceForRow(index)
            const rowErr = rowIssues(index).filter((i) => i.severity === 'error')
            const isRowSelected = selection?.rowId === row.id
            return (
              <div
                key={row.id}
                className={`row-block ${isRowSelected ? 'is-current-draft' : ''}`}
                data-testid={`row-block-${index}`}
              >
                <div className="row-block-head">
                  <span className="row-title">第 {index + 1} 行</span>
                  <span className={`badge ${face === 'RS' ? 'badge-rs' : 'badge-ws'}`}>
                    {faceLabel(face)}
                  </span>
                  <span className="chip">旧针 {comp?.oldCount ?? 0}</span>
                  <span className="chip">消耗 {comp?.consumedTotal ?? 0}</span>
                  <span className="chip">产出 {comp?.producedCount ?? 0}</span>
                  {rowErr.length === 0 ? (
                    <span className="badge badge-ok">平衡</span>
                  ) : (
                    <span className="badge badge-error">{rowErr.length} 处问题</span>
                  )}
                  <div className="spacer" style={{ flex: 1 }} />
                  <button
                    className="btn btn-icon btn-ghost"
                    title="上移该行"
                    disabled={disabled || index === 0}
                    onClick={() => onChange(moveRow(pattern, row.id, -1))}
                  >
                    ↑
                  </button>
                  <button
                    className="btn btn-icon btn-ghost"
                    title="下移该行"
                    disabled={disabled || index === pattern.rows.length - 1}
                    onClick={() => onChange(moveRow(pattern, row.id, 1))}
                  >
                    ↓
                  </button>
                  <button
                    className="btn btn-icon btn-ghost"
                    title="删除该行"
                    disabled={disabled || pattern.rows.length <= 1}
                    onClick={() => {
                      if (selection?.rowId === row.id) setSelection(null)
                      onChange(removeRow(pattern, row.id))
                    }}
                  >
                    ✕
                  </button>
                </div>

                <div className="node-list">
                  <NodeList
                    nodes={row.nodes}
                    rowId={row.id}
                    disabled={disabled}
                    selection={selection}
                    onSelect={(nodeId) => setSelection({ rowId: row.id, nodeId })}
                    onChangeRepeatCount={(nodeId, value) => changeRepeatCount(row.id, nodeId, value)}
                    onChangeRepeatLabel={(nodeId, label) =>
                      onChange(setRepeatLabel(pattern, row.id, nodeId, label))
                    }
                    onRemove={(nodeId) => {
                      if (selection?.nodeId === nodeId) setSelection(null)
                      onChange(removeNodeFromRow(pattern, row.id, nodeId))
                    }}
                    onAddInsideRepeat={(repeatId, kind) =>
                      onChange(addStitchInsideRepeat(pattern, row.id, repeatId, kind))
                    }
                    onCycleKind={(nodeId, kind) =>
                      onChange(setStitchKind(pattern, row.id, nodeId, kind))
                    }
                  />
                </div>

                <div className="insert-strip">
                  <span className="insert-label">添加：</span>
                  {(['K', 'P', 'YO', 'D'] as StitchKind[]).map((kind) => (
                    <button
                      key={kind}
                      className="btn btn-sm"
                      disabled={disabled}
                      onClick={() => appendStitch(row.id, kind)}
                      title={`在行尾添加 ${STITCH_LABEL[kind]}`}
                    >
                      <StitchKindGlyph kind={kind} size={16} /> {kind}
                    </button>
                  ))}
                  <button className="btn btn-sm" disabled={disabled} onClick={() => appendRepeat(row.id)}>
                    [ ] 重复段
                  </button>
                  <button
                    className="btn btn-sm"
                    disabled={disabled}
                    onClick={() => wrapSelection(row.id)}
                    title="把当前选中的单个针法包进 [ ]×2"
                  >
                    包裹所选
                  </button>
                  <div className="spacer" style={{ flex: 1 }} />
                  <span className="muted" style={{ fontSize: 11 }}>
                    表达式：{summarizeNodes(row.nodes)}
                  </span>
                </div>

                <div style={{ padding: '0 12px 12px' }}>
                  <textarea
                    className="textarea"
                    placeholder="这一行的说明（仅备注，不参与针数校验）"
                    value={row.note ?? ''}
                    disabled={disabled}
                    onChange={(e) =>
                      onChange({
                        ...pattern,
                        revision: pattern.revision + 1,
                        updatedAt: nowIso(),
                        rows: pattern.rows.map((r) =>
                          r.id === row.id ? { ...r, note: e.target.value } : r,
                        ),
                      })
                    }
                  />
                </div>

                {rowErr.length > 0 ? (
                  <div style={{ padding: '0 12px 12px' }} className="issue-list">
                    {rowErr.slice(0, 4).map((issue, i) => (
                      <div key={i} className={`issue issue-${issue.severity}`}>
                        <span className="issue-icon">✕</span>
                        <span>{issue.message}</span>
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>
            )
          })}

          <button className="btn" disabled={disabled} onClick={() => onChange(addRow(pattern))}>
            ＋ 添加一行
          </button>
        </div>

        <div className="helper-text">
          <strong>提示：</strong>「包裹所选」把选中的单个针法包进一个 [ ]×2 的重复段；在重复段里也可以继续加针，
          形成嵌套。跳转定位在「跟织」页可按行内位置逐次解析。
        </div>
      </div>
    </div>
  )
}

interface NodeListProps {
  nodes: PatternNode[]
  rowId: string
  disabled?: boolean
  selection: Selection
  depth?: number
  onSelect: (nodeId: string) => void
  onChangeRepeatCount: (nodeId: string, value: string) => void
  onChangeRepeatLabel: (nodeId: string, label: string) => void
  onRemove: (nodeId: string) => void
  onAddInsideRepeat: (repeatId: string, kind: StitchKind) => void
  onCycleKind: (nodeId: string, kind: StitchKind) => void
}

function NodeList(props: NodeListProps) {
  const { nodes, disabled, selection, onSelect } = props
  return (
    <>
      {nodes.map((node) =>
        node.type === 'stitch' ? (
          <div
            key={node.id}
            className={`node-stitch ${selection?.nodeId === node.id ? 'selected' : ''}`}
            onClick={() => onSelect(node.id)}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') onSelect(node.id)
            }}
            title={`${STITCH_LABEL[node.kind]} · 点击选中，右键/下方可切换或删除`}
          >
            <StitchKindGlyph kind={node.kind} size={17} />
            <span>{node.kind}</span>
            {selection?.nodeId === node.id && !disabled ? (
              <span style={{ display: 'inline-flex', gap: 3, marginLeft: 4 }}>
                {(['K', 'P', 'YO', 'D'] as StitchKind[]).map((k) => (
                  <button
                    key={k}
                    className="btn btn-sm"
                    style={{ padding: '1px 5px', fontSize: 11 }}
                    onClick={(e) => {
                      e.stopPropagation()
                      props.onCycleKind(node.id, k)
                    }}
                  >
                    {k}
                  </button>
                ))}
                <button
                  className="btn btn-sm btn-danger"
                  style={{ padding: '1px 5px', fontSize: 11 }}
                  onClick={(e) => {
                    e.stopPropagation()
                    props.onRemove(node.id)
                  }}
                >
                  删
                </button>
              </span>
            ) : null}
          </div>
        ) : (
          <div
            key={node.id}
            className={`node-repeat ${selection?.nodeId === node.id ? 'selected' : ''}`}
            onClick={() => onSelect(node.id)}
          >
            <div className="repeat-head" onClick={(e) => e.stopPropagation()}>
              <span>重复</span>
              <input
                className="repeat-count-input"
                type="number"
                min={1}
                max={MAX_REPEAT_COUNT}
                value={node.count}
                disabled={disabled}
                onChange={(e) => props.onChangeRepeatCount(node.id, e.target.value)}
                aria-label="重复次数"
              />
              <span>次</span>
              <input
                className="repeat-label-input"
                value={node.label ?? ''}
                placeholder="名称"
                disabled={disabled}
                onChange={(e) => props.onChangeRepeatLabel(node.id, e.target.value)}
                aria-label="重复段名称"
              />
              {!disabled ? (
                <button
                  className="btn btn-sm btn-danger"
                  style={{ padding: '1px 6px', fontSize: 11 }}
                  onClick={() => props.onRemove(node.id)}
                >
                  删
                </button>
              ) : null}
            </div>
            <div className="repeat-children">
              {node.children.length === 0 ? (
                <span className="muted" style={{ fontSize: 12 }}>
                  空重复段（会报错）
                </span>
              ) : (
                <NodeList {...props} nodes={node.children} />
              )}
            </div>
            {!disabled ? (
              <div className="row" style={{ gap: 3 }}>
                {(['K', 'P', 'YO', 'D'] as StitchKind[]).map((k) => (
                  <button
                    key={k}
                    className="btn btn-sm"
                    style={{ padding: '1px 6px', fontSize: 11 }}
                    onClick={(e) => {
                      e.stopPropagation()
                      props.onAddInsideRepeat(node.id, k)
                    }}
                  >
                    +{k}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        ),
      )}
      {nodes.length === 0 ? (
        <span className="muted" style={{ fontSize: 12 }}>
          （空行）
        </span>
      ) : null}
    </>
  )
}
