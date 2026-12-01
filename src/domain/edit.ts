import type { Pattern, PatternNode, PatternRow, StitchKind } from './types'
import { MAX_DEPTH, MAX_REPEAT_COUNT } from './pattern'
import { genId, nowIso } from './util'

export function updateNode(
  nodes: PatternNode[],
  nodeId: string,
  updater: (node: PatternNode) => PatternNode | null,
): PatternNode[] {
  const result: PatternNode[] = []
  for (const node of nodes) {
    if (node.id === nodeId) {
      const next = updater(node)
      if (next) result.push(next)
      continue
    }
    if (node.type === 'repeat') {
      result.push({ ...node, children: updateNode(node.children, nodeId, updater) })
    } else {
      result.push(node)
    }
  }
  return result
}

export function insertAfter(
  nodes: PatternNode[],
  targetId: string | null,
  newNode: PatternNode,
  containerRepeatId: string | null = null,
): PatternNode[] {
  if (targetId === null) {
    if (containerRepeatId) {
      return updateNode(nodes, containerRepeatId, (node) =>
        node.type === 'repeat' ? { ...node, children: [...node.children, newNode] } : node,
      )
    }
    return [...nodes, newNode]
  }
  let inserted = false
  const result = nodes.map((node) => {
    if (node.id === targetId) {
      inserted = true
      return node
    }
    return node
  })
  if (inserted) {
    const idx = result.findIndex((node) => node.id === targetId)
    return [...result.slice(0, idx + 1), newNode, ...result.slice(idx + 1)]
  }
  // Look inside repeats; only treat it as handled if the child was actually found.
  let handled = false
  const mapped = result.map((node) => {
    if (node.type === 'repeat' && containsNode(node.children, targetId)) {
      handled = true
      return {
        ...node,
        children: insertAfter(node.children, targetId, newNode, containerRepeatId),
      }
    }
    return node
  })
  return handled ? mapped : [...result, newNode]
}

export function containsNode(nodes: PatternNode[], nodeId: string): boolean {
  for (const node of nodes) {
    if (node.id === nodeId) return true
    if (node.type === 'repeat' && containsNode(node.children, nodeId)) return true
  }
  return false
}

/** Insert newNode immediately after targetId inside whichever sibling list contains it. */
export function insertSiblingAfter(
  nodes: PatternNode[],
  targetId: string,
  newNode: PatternNode,
): PatternNode[] {
  const idx = nodes.findIndex((node) => node.id === targetId)
  if (idx >= 0) {
    return [...nodes.slice(0, idx + 1), newNode, ...nodes.slice(idx + 1)]
  }
  let handled = false
  const mapped = nodes.map((node) => {
    if (node.type === 'repeat' && containsNode(node.children, targetId)) {
      handled = true
      return { ...node, children: insertSiblingAfter(node.children, targetId, newNode) }
    }
    return node
  })
  return handled ? mapped : nodes
}

export function appendNode(nodes: PatternNode[], newNode: PatternNode): PatternNode[] {
  return [...nodes, newNode]
}

export function removeNode(nodes: PatternNode[], nodeId: string): PatternNode[] {
  const result: PatternNode[] = []
  for (const node of nodes) {
    if (node.id === nodeId) continue
    if (node.type === 'repeat') {
      result.push({ ...node, children: removeNode(node.children, nodeId) })
    } else {
      result.push(node)
    }
  }
  return result
}

export function findNode(nodes: PatternNode[], nodeId: string): PatternNode | null {
  for (const node of nodes) {
    if (node.id === nodeId) return node
    if (node.type === 'repeat') {
      const found = findNode(node.children, nodeId)
      if (found) return found
    }
  }
  return null
}

export function parentOf(
  nodes: PatternNode[],
  nodeId: string,
  parent: PatternNode | null = null,
): PatternNode | null | undefined {
  for (const node of nodes) {
    if (node.id === nodeId) return parent
    if (node.type === 'repeat') {
      const found = parentOf(node.children, nodeId, node)
      if (found !== undefined) return found
    }
  }
  return undefined
}

export function bumpRevision(pattern: Pattern): Pattern {
  return { ...pattern, revision: pattern.revision + 1, updatedAt: nowIso() }
}

export function withRowNodes(
  pattern: Pattern,
  rowId: string,
  nodes: PatternNode[],
): Pattern {
  return {
    ...pattern,
    revision: pattern.revision + 1,
    updatedAt: nowIso(),
    rows: pattern.rows.map((row) => (row.id === rowId ? { ...row, nodes } : row)),
  }
}

export function withRowNote(pattern: Pattern, rowId: string, note: string): Pattern {
  return {
    ...pattern,
    revision: pattern.revision + 1,
    updatedAt: nowIso(),
    rows: pattern.rows.map((row) => (row.id === rowId ? { ...row, note } : row)),
  }
}

export function setCastOn(pattern: Pattern, castOn: number): Pattern {
  return { ...pattern, castOn, revision: pattern.revision + 1, updatedAt: nowIso() }
}

export function setPatternName(pattern: Pattern, name: string): Pattern {
  return { ...pattern, name, revision: pattern.revision + 1, updatedAt: nowIso() }
}

export function addRow(pattern: Pattern): Pattern {
  const template: PatternRow = {
    id: genId('row'),
    nodes: [{ type: 'stitch', id: genId('st'), kind: 'K' }],
    note: `第 ${pattern.rows.length + 1} 行`,
  }
  return {
    ...pattern,
    revision: pattern.revision + 1,
    updatedAt: nowIso(),
    rows: [...pattern.rows, template],
  }
}

export function removeRow(pattern: Pattern, rowId: string): Pattern {
  if (pattern.rows.length <= 1) return pattern
  return {
    ...pattern,
    revision: pattern.revision + 1,
    updatedAt: nowIso(),
    rows: pattern.rows.filter((row) => row.id !== rowId),
  }
}

export function moveRow(pattern: Pattern, rowId: string, dir: -1 | 1): Pattern {
  const idx = pattern.rows.findIndex((row) => row.id === rowId)
  const target = idx + dir
  if (idx < 0 || target < 0 || target >= pattern.rows.length) return pattern
  const rows = [...pattern.rows]
  ;[rows[idx], rows[target]] = [rows[target], rows[idx]]
  return { ...pattern, revision: pattern.revision + 1, updatedAt: nowIso(), rows }
}

export function addStitch(pattern: Pattern, rowId: string, afterNodeId: string | null, kind: StitchKind): Pattern {
  const row = pattern.rows.find((r) => r.id === rowId)
  if (!row) return pattern
  const node: PatternNode = { type: 'stitch', id: genId('st'), kind }
  return withRowNodes(pattern, rowId, insertAfter(row.nodes, afterNodeId, node))
}

export function addRepeat(pattern: Pattern, rowId: string, afterNodeId: string | null): Pattern {
  const row = pattern.rows.find((r) => r.id === rowId)
  if (!row) return pattern
  const node: PatternNode = {
    type: 'repeat',
    id: genId('rp'),
    count: 2,
    label: undefined,
    children: [
      { type: 'stitch', id: genId('st'), kind: 'YO' },
      { type: 'stitch', id: genId('st'), kind: 'D' },
    ],
  }
  return withRowNodes(pattern, rowId, insertAfter(row.nodes, afterNodeId, node))
}

export function addStitchInsideRepeat(
  pattern: Pattern,
  rowId: string,
  repeatId: string,
  kind: StitchKind,
): Pattern {
  const row = pattern.rows.find((r) => r.id === rowId)
  if (!row) return pattern
  const node: PatternNode = { type: 'stitch', id: genId('st'), kind }
  return withRowNodes(
    pattern,
    rowId,
    updateNode(row.nodes, repeatId, (n) =>
      n.type === 'repeat' ? { ...n, children: [...n.children, node] } : n,
    ),
  )
}

export function setStitchKind(pattern: Pattern, rowId: string, nodeId: string, kind: StitchKind): Pattern {
  const row = pattern.rows.find((r) => r.id === rowId)
  if (!row) return pattern
  return withRowNodes(
    pattern,
    rowId,
    updateNode(row.nodes, nodeId, (n) => (n.type === 'stitch' ? { ...n, kind } : n)),
  )
}

export function setRepeatCount(
  pattern: Pattern,
  rowId: string,
  nodeId: string,
  count: number,
): { pattern: Pattern; error?: string } {
  if (!Number.isInteger(count) || count < 1) {
    return { pattern, error: '重复次数必须是不小于 1 的整数' }
  }
  if (count > MAX_REPEAT_COUNT) {
    return { pattern, error: `重复次数最多 ${MAX_REPEAT_COUNT}（不支持无限循环）` }
  }
  const row = pattern.rows.find((r) => r.id === rowId)
  if (!row) return { pattern }
  return {
    pattern: withRowNodes(
      pattern,
      rowId,
      updateNode(row.nodes, nodeId, (n) => (n.type === 'repeat' ? { ...n, count } : n)),
    ),
  }
}

export function setRepeatLabel(
  pattern: Pattern,
  rowId: string,
  nodeId: string,
  label: string,
): Pattern {
  const row = pattern.rows.find((r) => r.id === rowId)
  if (!row) return pattern
  return withRowNodes(
    pattern,
    rowId,
    updateNode(row.nodes, nodeId, (n) =>
      n.type === 'repeat' ? { ...n, label: label.trim() || undefined } : n,
    ),
  )
}

export function removeNodeFromRow(pattern: Pattern, rowId: string, nodeId: string): Pattern {
  const row = pattern.rows.find((r) => r.id === rowId)
  if (!row) return pattern
  return withRowNodes(pattern, rowId, removeNode(row.nodes, nodeId))
}

/** Wrap a set of sibling nodes in a new repeat node. */
export function wrapNodesInRepeat(
  nodes: PatternNode[],
  ids: string[],
  count = 2,
  label?: string,
): PatternNode[] {
  if (ids.length === 0) return nodes
  const idSet = new Set(ids)
  const result: PatternNode[] = []
  let i = 0
  while (i < nodes.length) {
    const node = nodes[i]
    if (idSet.has(node.id)) {
      const group: PatternNode[] = []
      while (i < nodes.length && idSet.has(nodes[i].id)) {
        group.push(nodes[i])
        i += 1
      }
      result.push({ type: 'repeat', id: genId('rp'), count, label, children: group })
      continue
    }
    result.push(node)
    i += 1
  }
  return result
}

export function depthOk(nodes: PatternNode[]): boolean {
  const walk = (list: PatternNode[], d: number): boolean => {
    for (const node of list) {
      if (node.type === 'repeat') {
        if (d + 1 > MAX_DEPTH) return false
        if (!walk(node.children, d + 1)) return false
      }
    }
    return true
  }
  return walk(nodes, 0)
}
