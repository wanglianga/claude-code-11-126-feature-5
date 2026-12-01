import { useMemo, useState } from 'react'
import type { RepeatOccurrence, RowComputation } from '../domain/types'
import { faceLabel, pathLabel, STITCH_SPEC } from '../domain/stitches'

interface LocatorProps {
  row: RowComputation
  /** Operation the knitter is currently on (or last confirmed if row complete). */
  currentFlatIndex: number
  onJump: (flatIndex: number) => void
}

interface GroupNode {
  key: string
  label: string
  kind: 'row' | 'repeat' | 'ops'
  depth: number
  opCount: number
  firstFlat: number
  lastFlat: number
  repeatId?: string
  repeatIndex?: number
  count?: number
  children: GroupNode[]
}

/**
 * Build the hierarchical (repeat-preserving) view of a row: top-level operations
 * and repeat occurrences, each occurrence containing the operations worked inside
 * it. This is the "保留层次结构" representation — it doesn't copy instruction text
 * per repetition; it points back into the row's stored nodes.
 */
function buildHierarchy(row: RowComputation): GroupNode {
  const root: GroupNode = {
    key: 'row',
    label: `第 ${row.rowIndex + 1} 行`,
    kind: 'row',
    depth: 0,
    opCount: row.ops.length,
    firstFlat: 0,
    lastFlat: Math.max(0, row.ops.length - 1),
    children: [],
  }

  // Group flat ops by their innermost repeat path. We rebuild the tree from the
  // occurrence data so top-level stitches between repeats stay distinct groups.
  const occByKey = new Map<string, RepeatOccurrence[]>()
  for (const occ of row.occurrences) {
    const parentKey = occ.parentPath.map((s) => `${s.repeatId}#${s.repeatIndex}`).join('/') || 'row'
    const arr = occByKey.get(parentKey) ?? []
    arr.push(occ)
    occByKey.set(parentKey, arr)
  }

  // Map each flat index to the ordered segments [top-level ops | repeats].
  type Seg =
    | { type: 'ops'; node: GroupNode }
    | { type: 'repeat'; node: GroupNode }

  function segmentsOf(parentKey: string, opsRange: { from: number; to: number }): Seg[] {
    const occs = (occByKey.get(parentKey) ?? []).slice().sort((a, b) => a.firstFlatIndex - b.firstFlatIndex)
    const segs: Seg[] = []
    let cursor = opsRange.from
    for (const occ of occs) {
      if (occ.firstFlatIndex > cursor) {
        segs.push({
          type: 'ops',
          node: {
            key: `${parentKey}/ops@${cursor}`,
            label: '针法',
            kind: 'ops',
            depth: 0,
            opCount: occ.firstFlatIndex - cursor,
            firstFlat: cursor,
            lastFlat: occ.firstFlatIndex - 1,
            children: [],
          },
        })
      }
      const childKey = `${occ.repeatId}#${occ.repeatIndex}`
      const end = occ.firstFlatIndex + Math.max(0, occ.opCount) - 1
      const child: GroupNode = {
        key: `${parentKey}/${childKey}`,
        label: occ.label ? `${occ.label} #${occ.repeatIndex + 1}/${occ.count}` : `重复 #${occ.repeatIndex + 1}/${occ.count}`,
        kind: 'repeat',
        depth: occ.depth,
        opCount: occ.opCount,
        firstFlat: occ.firstFlatIndex,
        lastFlat: Math.max(occ.firstFlatIndex, end),
        repeatId: occ.repeatId,
        repeatIndex: occ.repeatIndex,
        count: occ.count,
        children: [],
      }
      const inner = segmentsOf(childKey, { from: occ.firstFlatIndex, to: end })
      child.children = inner.map((s) => s.node)
      segs.push({ type: 'repeat', node: child })
      cursor = Math.max(cursor, end + 1)
    }
    if (cursor <= opsRange.to) {
      segs.push({
        type: 'ops',
        node: {
          key: `${parentKey}/ops@${cursor}`,
          label: '针法',
          kind: 'ops',
          depth: 0,
          opCount: opsRange.to - cursor + 1,
          firstFlat: cursor,
          lastFlat: opsRange.to,
          children: [],
        },
      })
    }
    return segs
  }

  const top = segmentsOf('row', { from: 0, to: Math.max(0, row.ops.length - 1) })
  root.children = top.map((s) => s.node)
  return root
}

function flattenGroups(group: GroupNode): GroupNode[] {
  const out: GroupNode[] = []
  const walk = (g: GroupNode) => {
    for (const c of g.children) {
      out.push(c)
      walk(c)
    }
  }
  walk(group)
  return out
}

export function Locator({ row, currentFlatIndex, onJump }: LocatorProps) {
  const [mode, setMode] = useState<'hier' | 'flat'>('hier')
  const [expanded, setExpanded] = useState<Record<string, boolean>>(() => {
    // Expand the path that contains the current op
    const init: Record<string, boolean> = { row: true }
    return init
  })

  const hierarchy = useMemo(() => buildHierarchy(row), [row])

  const groups = useMemo(() => flattenGroups(hierarchy), [hierarchy])

  // The group (repeat/ops segment) containing the current operation.
  const containerPath = useMemo(() => {
    return groups
      .filter((g) => g.firstFlat <= currentFlatIndex && currentFlatIndex <= g.lastFlat)
      .sort((a, b) => a.depth - b.depth)
  }, [groups, currentFlatIndex])

  // Nested repeats along the current op's path, from the engine (authoritative).
  const currentPath = row.ops[currentFlatIndex]?.path ?? row.ops[row.ops.length - 1]?.path ?? []

  const toggle = (key: string) =>
    setExpanded((prev) => ({ ...prev, [key]: !prev[key] }))

  const renderGroup = (g: GroupNode, keyPrefix: string): React.ReactNode => {
    const containsCurrent = g.firstFlat <= currentFlatIndex && currentFlatIndex <= g.lastFlat
    const isCurrent = g.kind === 'repeat'
      ? containsCurrent && !groups.some((o) => o !== g && o.firstFlat <= currentFlatIndex && currentFlatIndex <= o.lastFlat && o.depth > g.depth && g.firstFlat <= o.firstFlat && o.lastFlat <= g.lastFlat)
      : containsCurrent
    const open = expanded[g.key] ?? (containsCurrent && g.kind === 'repeat' ? true : false)

    if (g.kind === 'ops') {
      // Leaf: list the concrete operations in this segment.
      const opNodes = row.ops.slice(g.firstFlat, g.lastFlat + 1).map((op) => {
        const at = op.flatIndex
        const active = at === currentFlatIndex
        return (
          <button
            key={`${keyPrefix}-op-${op.flatIndex}`}
            className={`locator-op ${active ? 'is-current' : ''}`}
            data-testid={`locator-op-${op.flatIndex}`}
            onClick={() => onJump(op.flatIndex)}
            title={`跳到第 ${op.flatIndex + 1} 针`}
          >
            <span className="loc-op-idx">#{op.flatIndex + 1}</span>
            <span className="loc-op-kind">{op.kind}</span>
            <span className="loc-op-name">{STITCH_SPEC[op.kind].name}</span>
          </button>
        )
      })
      return (
        <div key={g.key} className="locator-group">
          <button
            className={`locator-row ${open ? 'is-open' : ''}`}
            onClick={() => toggle(g.key)}
            data-testid={`locator-seg-${g.firstFlat}`}
          >
            <span className="loc-caret">{open ? '▾' : '▸'}</span>
            <span className="loc-label">针法段</span>
            <span className="loc-count">
              第 {g.firstFlat + 1}–{g.lastFlat + 1} 针
            </span>
          </button>
          {open ? <div className="locator-ops">{opNodes}</div> : null}
        </div>
      )
    }

    return (
      <div key={g.key} className={`locator-group ${isCurrent ? 'is-in-path' : ''}`}>
        <button
          className={`locator-row ${open ? 'is-open' : ''} ${isCurrent ? 'is-current-group' : ''}`}
          onClick={() => toggle(g.key)}
          data-testid={`locator-repeat-${g.repeatId}-${g.repeatIndex}`}
        >
          <span className="loc-caret">{open ? '▾' : '▸'}</span>
          <span className="loc-label">{g.label}</span>
          <span className="loc-count">{g.opCount} 针</span>
        </button>
        {open ? (
          <div className="locator-children">
            {g.children.length > 0 ? (
              g.children.map((child) => renderGroup(child, `${keyPrefix}-${g.key}`))
            ) : (
              <div className="locator-ops">
                {row.ops.slice(g.firstFlat, g.lastFlat + 1).map((op) => (
                  <button
                    key={`${keyPrefix}-op-${op.flatIndex}`}
                    className={`locator-op ${op.flatIndex === currentFlatIndex ? 'is-current' : ''}`}
                    onClick={() => onJump(op.flatIndex)}
                  >
                    <span className="loc-op-idx">#{op.flatIndex + 1}</span>
                    <span className="loc-op-kind">{op.kind}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : null}
      </div>
    )
  }

  const totalInner = row.occurrences.filter((o) => o.depth >= 1).length

  return (
    <div className="locator" data-testid="locator">
      <div className="locator-head">
        <h3>指令定位</h3>
        <div className="locator-toggle">
          <button
            className={`seg-btn ${mode === 'hier' ? 'is-on' : ''}`}
            onClick={() => setMode('hier')}
            data-testid="locator-mode-hier"
          >
            层次结构
          </button>
          <button
            className={`seg-btn ${mode === 'flat' ? 'is-on' : ''}`}
            onClick={() => setMode('flat')}
            data-testid="locator-mode-flat"
          >
            完全展开
          </button>
        </div>
      </div>

      <div className="locator-current" data-testid="locator-current">
        <div className="crumb">
          <span className="crumb-seg">第 {row.rowIndex + 1} 行 {faceLabel(row.face)}</span>
          {currentPath.map((step, i) => (
            <span key={i} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <span className="crumb-sep">›</span>
              <span className="crumb-seg">
                {step.label ?? '重复'} #{step.repeatIndex + 1}/{step.count}
              </span>
            </span>
          ))}
          <span className="crumb-sep">›</span>
          <span className="crumb-seg">
            第 {currentFlatIndex + 1}/{row.ops.length} 针
            {row.ops[currentFlatIndex] ? ` ${row.ops[currentFlatIndex].kind}` : ''}
          </span>
        </div>
        <div className="helper-text">
          当前处于 {pathLabel(currentPath)}；行内共有 {totalInner} 次重复级操作段。
        </div>
      </div>

      <div className="locator-body">
        {mode === 'hier' ? (
          <div className="locator-tree">
            <div className="locator-row is-root">
              <span className="loc-caret">▾</span>
              <span className="loc-label">第 {row.rowIndex + 1} 行</span>
              <span className="loc-count">{row.ops.length} 针 · {row.occurrences.length} 个重复实例</span>
            </div>
            <div className="locator-children">
              {hierarchy.children.map((child) => renderGroup(child, 'root'))}
            </div>
          </div>
        ) : (
          <div className="locator-flat">
            <div className="helper-text" style={{ marginBottom: 8 }}>
              完全展开：把每个重复实例复制成独立针法，跳转直观，但会为每次重复复制指令。
              跳转即直接跳到目标针。
            </div>
            <div className="locator-flat-list">
              {row.ops.map((op) => (
                <button
                  key={op.flatIndex}
                  className={`locator-flat-op ${op.flatIndex === currentFlatIndex ? 'is-current' : ''}`}
                  data-testid={`flat-op-${op.flatIndex}`}
                  onClick={() => onJump(op.flatIndex)}
                >
                  <span className="flat-idx">{op.flatIndex + 1}</span>
                  <span className="flat-kind">{op.kind}</span>
                  <span className="flat-path">{pathLabel(op.path)}</span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {containerPath.length > 0 ? (
        <div className="locator-hint" data-testid="locator-hint">
          层级：{containerPath.map((g) => g.label).join(' → ')}（由外到内）
        </div>
      ) : null}
    </div>
  )
}
