/** Core domain types for the lace pattern workbench. */

export type StitchKind = 'K' | 'P' | 'YO' | 'D'
export type RowFace = 'RS' | 'WS'
export type DisplaySymbol = 'knit' | 'purl' | 'yo' | 'dec'

export interface StitchNode {
  type: 'stitch'
  id: string
  kind: StitchKind
}

export interface RepeatNode {
  type: 'repeat'
  id: string
  count: number
  label?: string
  children: PatternNode[]
}

export type PatternNode = StitchNode | RepeatNode

export interface PatternRow {
  id: string
  nodes: PatternNode[]
  note?: string
}

export interface Pattern {
  id: string
  name: string
  revision: number
  castOn: number
  rows: PatternRow[]
  createdAt: string
  updatedAt: string
}

/** One nested repeat level around an expanded operation. */
export interface RepeatStep {
  repeatId: string
  label?: string
  count: number
  /** 0-based index of this repetition inside the repeat node. */
  repeatIndex: number
  /** 1-based nesting depth. */
  depth: number
}

/** A single expanded stitch operation, in actual working order. */
export interface FlatOp {
  /** Stable within a row for a given pattern revision. */
  key: string
  nodeId: string
  kind: StitchKind
  flatIndex: number
  consume: number
  produce: number
  consumedStart: number
  consumedEnd: number
  path: RepeatStep[]
}

export interface RepeatOccurrence {
  repeatId: string
  label?: string
  count: number
  repeatIndex: number
  depth: number
  /** Flat index of the first operation in this repetition. */
  firstFlatIndex: number
  opCount: number
  firstConsumed: number
  consumedCount: number
  parentPath: RepeatStep[]
}

export interface RowFlatten {
  ops: FlatOp[]
  occurrences: RepeatOccurrence[]
  consumedTotal: number
  producedTotal: number
  storedStitches: number
  repeatNodes: number
  maxDepth: number
  overflow: boolean
}

export type IssueCode =
  | 'cast-on-invalid'
  | 'no-rows'
  | 'repeat-invalid'
  | 'repeat-too-large'
  | 'too-deep'
  | 'overflow'
  | 'overrun'
  | 'remaining'
  | 'empty-row'
  | 'zero-output'

export interface PatternIssue {
  code: IssueCode
  severity: 'error' | 'warning'
  rowIndex: number | null
  flatIndex?: number
  path?: RepeatStep[]
  nodeId?: string
  message: string
}

export interface RowComputation {
  rowIndex: number
  rowId: string
  face: RowFace
  note?: string
  oldCount: number
  ops: FlatOp[]
  occurrences: RepeatOccurrence[]
  producedCount: number
  consumedTotal: number
  remainingOld: number
  /** First operation that needed more old stitches than were left. */
  overrun: {
    flatIndex: number
    path: RepeatStep[]
    kind: StitchKind
    needed: number
    available: number
  } | null
  expandedCount: number
  storedStitches: number
  repeatNodes: number
  maxDepth: number
  overflow: boolean
  issues: PatternIssue[]
  ok: boolean
}

export interface PatternAnalysis {
  rows: RowComputation[]
  issues: PatternIssue[]
  valid: boolean
  totalExpanded: number
  totalStoredStitches: number
  totalRepeatNodes: number
  castOn: number
}

export type SessionStatus = 'active' | 'finished' | 'archived'

export interface SessionProgress {
  oldConsumed: number
  newProduced: number
  currentFlatIndex: number
  repeatCursor: RepeatStep[]
}

export type KnitEventType =
  | 'start'
  | 'confirm'
  | 'undo'
  | 'turn'
  | 'turnBack'
  | 'finish'
  | 'reopen'
  | 'repair'
  | 'freeze'
  | 'archive'

export interface KnitEvent {
  id: string
  at: string
  type: KnitEventType
  rowIndex: number
  face: RowFace
  flatIndex?: number
  kind?: StitchKind
  path?: RepeatStep[]
  message: string
}

export interface KnitSession {
  id: string
  patternId: string
  patternName: string
  frozenPattern: Pattern
  frozenRevision: number
  frozenHash: string
  rowIndex: number
  opsConfirmed: number
  status: SessionStatus
  progress: SessionProgress
  events: KnitEvent[]
  startedAt: string
  updatedAt: string
}

export interface SessionView {
  rowIndex: number
  face: RowFace
  row: RowComputation
  ops: FlatOp[]
  opsConfirmed: number
  oldCount: number
  oldConsumed: number
  newProduced: number
  remainingOld: number
  remainingOps: number
  nextOp: FlatOp | null
  repeatCursor: RepeatStep[]
  rowComplete: boolean
  canTurn: boolean
  canFinish: boolean
  isLastRow: boolean
  finished: boolean
  progressPct: number
}
