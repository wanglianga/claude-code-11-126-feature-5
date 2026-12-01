import type { KnitSession, Pattern, PatternNode, PatternRow, SessionStatus, StitchKind } from './types'
import { genId, nowIso } from './util'

const DB_NAME = 'lace-workbench'
const DB_VERSION = 1
const PATTERN_STORE = 'patterns'
const SESSION_STORE = 'sessions'
const META_STORE = 'meta'

interface MetaRecord {
  key: string
  value: unknown
}

let dbPromise: Promise<IDBDatabase | null> | null = null

function hasIndexedDb(): boolean {
  return typeof indexedDB !== 'undefined'
}

export function openDatabase(): Promise<IDBDatabase | null> {
  if (!hasIndexedDb()) return Promise.resolve(null)
  if (dbPromise) return dbPromise
  dbPromise = new Promise((resolve) => {
    let req: IDBOpenDBRequest
    try {
      req = indexedDB.open(DB_NAME, DB_VERSION)
    } catch {
      resolve(null)
      return
    }
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains(PATTERN_STORE)) {
        db.createObjectStore(PATTERN_STORE, { keyPath: 'id' })
      }
      if (!db.objectStoreNames.contains(SESSION_STORE)) {
        const store = db.createObjectStore(SESSION_STORE, { keyPath: 'id' })
        store.createIndex('patternId', 'patternId', { unique: false })
      }
      if (!db.objectStoreNames.contains(META_STORE)) {
        db.createObjectStore(META_STORE, { keyPath: 'key' })
      }
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => resolve(null)
    req.onblocked = () => resolve(null)
  })
  return dbPromise
}

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('IndexedDB 请求失败'))
  })
}

function transactionDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB 事务失败'))
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB 事务中断'))
  })
}

// ---- localStorage fallback (used only when IndexedDB is unavailable) ----
const LS_PATTERNS = 'lace-workbench:patterns'
const LS_SESSIONS = 'lace-workbench:sessions'

function lsRead<T>(key: string): T[] {
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? (parsed as T[]) : []
  } catch {
    return []
  }
}

function lsWrite<T>(key: string, items: T[]): void {
  try {
    localStorage.setItem(key, JSON.stringify(items))
  } catch {
    /* ignore quota errors */
  }
}

export async function listPatterns(): Promise<Pattern[]> {
  const db = await openDatabase()
  if (!db) return lsRead<Pattern>(LS_PATTERNS)
  const tx = db.transaction(PATTERN_STORE, 'readonly')
  const all = await requestToPromise(tx.objectStore(PATTERN_STORE).getAll() as IDBRequest<Pattern[]>)
  return all.sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1))
}

export async function savePattern(pattern: Pattern): Promise<void> {
  const record: Pattern = { ...pattern, updatedAt: pattern.updatedAt || nowIso() }
  const db = await openDatabase()
  if (!db) {
    const items = lsRead<Pattern>(LS_PATTERNS).filter((p) => p.id !== record.id)
    lsWrite(LS_PATTERNS, [record, ...items])
    return
  }
  const tx = db.transaction(PATTERN_STORE, 'readwrite')
  tx.objectStore(PATTERN_STORE).put(record)
  await transactionDone(tx)
}

export async function deletePattern(id: string): Promise<void> {
  const db = await openDatabase()
  if (!db) {
    lsWrite(
      LS_PATTERNS,
      lsRead<Pattern>(LS_PATTERNS).filter((p) => p.id !== id),
    )
    return
  }
  const tx = db.transaction(PATTERN_STORE, 'readwrite')
  tx.objectStore(PATTERN_STORE).delete(id)
  await transactionDone(tx)
}

export async function listSessions(): Promise<KnitSession[]> {
  const db = await openDatabase()
  if (!db) return lsRead<KnitSession>(LS_SESSIONS)
  const tx = db.transaction(SESSION_STORE, 'readonly')
  const all = await requestToPromise(tx.objectStore(SESSION_STORE).getAll() as IDBRequest<KnitSession[]>)
  return all.sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1))
}

export async function saveSession(session: KnitSession): Promise<void> {
  const record: KnitSession = { ...session, updatedAt: session.updatedAt || nowIso() }
  const db = await openDatabase()
  if (!db) {
    const items = lsRead<KnitSession>(LS_SESSIONS).filter((s) => s.id !== record.id)
    lsWrite(LS_SESSIONS, [record, ...items])
    return
  }
  const tx = db.transaction(SESSION_STORE, 'readwrite')
  tx.objectStore(SESSION_STORE).put(record)
  await transactionDone(tx)
}

export async function deleteSession(id: string): Promise<void> {
  const db = await openDatabase()
  if (!db) {
    lsWrite(
      LS_SESSIONS,
      lsRead<KnitSession>(LS_SESSIONS).filter((s) => s.id !== id),
    )
    return
  }
  const tx = db.transaction(SESSION_STORE, 'readwrite')
  tx.objectStore(SESSION_STORE).delete(id)
  await transactionDone(tx)
}

export async function readMeta<T>(key: string): Promise<T | null> {
  const db = await openDatabase()
  if (!db) {
    try {
      const raw = localStorage.getItem(`lace-workbench:meta:${key}`)
      return raw ? (JSON.parse(raw) as T) : null
    } catch {
      return null
    }
  }
  const tx = db.transaction(META_STORE, 'readonly')
  const record = await requestToPromise(
    tx.objectStore(META_STORE).get(key) as IDBRequest<MetaRecord | undefined>,
  )
  return record ? (record.value as T) : null
}

export async function writeMeta(key: string, value: unknown): Promise<void> {
  const db = await openDatabase()
  if (!db) {
    try {
      localStorage.setItem(`lace-workbench:meta:${key}`, JSON.stringify(value))
    } catch {
      /* ignore */
    }
    return
  }
  const tx = db.transaction(META_STORE, 'readwrite')
  tx.objectStore(META_STORE).put({ key, value })
  await transactionDone(tx)
}

// ---------------- File format ----------------

export const PATTERN_FILE_FORMAT = 'lace-pattern-file'
export const PATTERN_FILE_VERSION = 1

export interface PatternFile {
  format: typeof PATTERN_FILE_FORMAT
  version: number
  exportedAt: string
  app: string
  patterns: Pattern[]
  sessions: KnitSession[]
}

const VALID_KINDS: StitchKind[] = ['K', 'P', 'YO', 'D']
const VALID_STATUS: SessionStatus[] = ['active', 'finished', 'archived']

export function buildPatternFile(patterns: Pattern[], sessions: KnitSession[]): PatternFile {
  return {
    format: PATTERN_FILE_FORMAT,
    version: PATTERN_FILE_VERSION,
    exportedAt: nowIso(),
    app: 'lace-workbench',
    patterns,
    sessions,
  }
}

interface ValidationResult<T> {
  value: T | null
  errors: string[]
}

function validateNode(raw: unknown, path: string, depth: number, errors: string[]): PatternNode | null {
  if (depth > 12) {
    errors.push(`${path}: 嵌套过深`)
    return null
  }
  if (!raw || typeof raw !== 'object') {
    errors.push(`${path}: 不是有效节点`)
    return null
  }
  const node = raw as Record<string, unknown>
  if (node.type === 'stitch') {
    if (!VALID_KINDS.includes(node.kind as StitchKind)) {
      errors.push(`${path}: 未知针法 ${String(node.kind)}`)
      return null
    }
    return {
      type: 'stitch',
      id: typeof node.id === 'string' ? node.id : genId('st'),
      kind: node.kind as StitchKind,
    }
  }
  if (node.type === 'repeat') {
    const count = Number(node.count)
    if (!Number.isInteger(count) || count < 1 || count > 999) {
      errors.push(`${path}: 重复次数必须是 1–999 的整数`)
      return null
    }
    if (!Array.isArray(node.children) || node.children.length === 0) {
      errors.push(`${path}: 重复段必须包含至少一个操作`)
      return null
    }
    const children: PatternNode[] = []
    node.children.forEach((child, i) => {
      const validated = validateNode(child, `${path}.children[${i}]`, depth + 1, errors)
      if (validated) children.push(validated)
    })
    if (children.length === 0) return null
    return {
      type: 'repeat',
      id: typeof node.id === 'string' ? node.id : genId('rp'),
      count,
      label: typeof node.label === 'string' ? node.label : undefined,
      children,
    }
  }
  errors.push(`${path}: 未知节点类型 ${String(node.type)}`)
  return null
}

function validatePattern(raw: unknown, path: string, errors: string[]): Pattern | null {
  if (!raw || typeof raw !== 'object') {
    errors.push(`${path}: 不是有效的花样`)
    return null
  }
  const p = raw as Record<string, unknown>
  const castOn = Number(p.castOn)
  if (!Number.isInteger(castOn) || castOn < 1) {
    errors.push(`${path}: 起针数无效`)
    return null
  }
  if (!Array.isArray(p.rows) || p.rows.length === 0) {
    errors.push(`${path}: 花样没有任何行`)
    return null
  }
  const rows: PatternRow[] = []
  p.rows.forEach((rawRow, i) => {
    if (!rawRow || typeof rawRow !== 'object') {
      errors.push(`${path}.rows[${i}]: 不是有效行`)
      return
    }
    const r = rawRow as Record<string, unknown>
    let nodes: PatternNode[] = []
    if (Array.isArray(r.nodes)) {
      r.nodes.forEach((child, j) => {
        const v = validateNode(child, `${path}.rows[${i}].nodes[${j}]`, 0, errors)
        if (v) nodes.push(v)
      })
    }
    // Also accept a shorthand "text" description only if nodes exist; otherwise row is invalid.
    if (nodes.length === 0) {
      errors.push(`${path}.rows[${i}]: 没有可用的针法节点`)
      nodes = [{ type: 'stitch', id: genId('st'), kind: 'K' }]
    }
    rows.push({
      id: typeof r.id === 'string' ? r.id : genId('row'),
      nodes,
      note: typeof r.note === 'string' ? r.note : undefined,
    })
  })
  if (rows.length === 0) return null
  return {
    id: typeof p.id === 'string' ? p.id : genId('pat'),
    name: typeof p.name === 'string' && p.name.trim() ? p.name : '导入的花样',
    revision: Number.isInteger(p.revision) ? (p.revision as number) : 1,
    castOn,
    rows,
    createdAt: typeof p.createdAt === 'string' ? p.createdAt : nowIso(),
    updatedAt: typeof p.updatedAt === 'string' ? p.updatedAt : nowIso(),
  }
}

function validateSession(raw: unknown, path: string, errors: string[]): KnitSession | null {
  if (!raw || typeof raw !== 'object') {
    errors.push(`${path}: 不是有效的跟织记录`)
    return null
  }
  const s = raw as Record<string, unknown>
  const frozen = validatePattern(s.frozenPattern, `${path}.frozenPattern`, errors)
  if (!frozen) return null
  const status = VALID_STATUS.includes(s.status as SessionStatus)
    ? (s.status as SessionStatus)
    : 'active'
  const progress = (s.progress ?? {}) as Record<string, unknown>
  const rowIndex = Number.isInteger(s.rowIndex) ? (s.rowIndex as number) : 0
  const opsConfirmed = Number.isInteger(s.opsConfirmed) ? (s.opsConfirmed as number) : 0
  return {
    id: typeof s.id === 'string' ? s.id : genId('ses'),
    patternId: typeof s.patternId === 'string' ? s.patternId : frozen.id,
    patternName: typeof s.patternName === 'string' ? s.patternName : frozen.name,
    frozenPattern: frozen,
    frozenRevision: Number.isInteger(s.frozenRevision) ? (s.frozenRevision as number) : frozen.revision,
    frozenHash: typeof s.frozenHash === 'string' ? s.frozenHash : '',
    rowIndex: Math.max(0, rowIndex),
    opsConfirmed: Math.max(0, opsConfirmed),
    status,
    progress: {
      oldConsumed: Number(progress.oldConsumed) || 0,
      newProduced: Number(progress.newProduced) || 0,
      currentFlatIndex: Number(progress.currentFlatIndex) || 0,
      repeatCursor: Array.isArray(progress.repeatCursor) ? (progress.repeatCursor as never) : [],
    },
    events: Array.isArray(s.events) ? (s.events as never) : [],
    startedAt: typeof s.startedAt === 'string' ? s.startedAt : nowIso(),
    updatedAt: typeof s.updatedAt === 'string' ? s.updatedAt : nowIso(),
  }
}

export function parsePatternFile(text: string): ValidationResult<PatternFile> {
  const errors: string[] = []
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return { value: null, errors: ['文件不是合法的 JSON'] }
  }
  if (!raw || typeof raw !== 'object') {
    return { value: null, errors: ['文件内容不是对象'] }
  }
  const obj = raw as Record<string, unknown>

  // Accept: full pattern file, bare pattern, or array of patterns.
  if (Array.isArray(raw)) {
    const patterns: Pattern[] = []
    raw.forEach((p, i) => {
      const v = validatePattern(p, `patterns[${i}]`, errors)
      if (v) patterns.push(v)
    })
    if (patterns.length === 0) return { value: null, errors }
    return { value: buildPatternFile(patterns, []), errors }
  }

  if (obj.format === PATTERN_FILE_FORMAT || Array.isArray(obj.patterns)) {
    const patterns: Pattern[] = []
    if (Array.isArray(obj.patterns)) {
      obj.patterns.forEach((p, i) => {
        const v = validatePattern(p, `patterns[${i}]`, errors)
        if (v) patterns.push(v)
      })
    }
    const sessions: KnitSession[] = []
    if (Array.isArray(obj.sessions)) {
      obj.sessions.forEach((s, i) => {
        const v = validateSession(s, `sessions[${i}]`, errors)
        if (v) sessions.push(v)
      })
    }
    if (patterns.length === 0 && sessions.length === 0) {
      return { value: null, errors: errors.length ? errors : ['文件里没有花样或跟织记录'] }
    }
    return { value: buildPatternFile(patterns, sessions), errors }
  }

  // Bare pattern
  if (Array.isArray(obj.rows)) {
    const v = validatePattern(obj, 'pattern', errors)
    if (!v) return { value: null, errors }
    return { value: buildPatternFile([v], []), errors }
  }

  return { value: null, errors: ['无法识别的文件格式（需要 .lace.json 花样文件）'] }
}

export interface ImportResult {
  patterns: Pattern[]
  sessions: KnitSession[]
  errors: string[]
  remapped: Array<{ patternId: string; newId: string; name: string }>
}

/**
 * Import a parsed file, assigning fresh IDs so an import never silently
 * overwrites a local project. Sessions are remapped to the imported pattern.
 */
export function importPatternFile(file: PatternFile, options: { keepIds?: boolean } = {}): ImportResult {
  const errors: string[] = []
  const idMap = new Map<string, string>()
  const remapped: ImportResult['remapped'] = []
  const patterns = file.patterns.map((p) => {
    const newId = options.keepIds ? p.id : genId('pat')
    idMap.set(p.id, newId)
    if (!options.keepIds) remapped.push({ patternId: p.id, newId, name: p.name })
    return { ...p, id: newId }
  })
  const sessions = file.sessions.map((s) => {
    const mappedId = idMap.get(s.patternId) ?? s.patternId
    const frozen = {
      ...s.frozenPattern,
      id: idMap.get(s.frozenPattern.id) ?? s.frozenPattern.id,
    }
    return {
      ...s,
      id: options.keepIds ? s.id : genId('ses'),
      patternId: mappedId,
      frozenPattern: frozen,
    }
  })
  return { patterns, sessions, errors, remapped }
}

export function downloadPatternFile(file: PatternFile, filename?: string): void {
  const text = JSON.stringify(file, null, 2)
  const blob = new Blob([text], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  const safeName = filename ?? `lace-${file.patterns[0]?.name ?? 'pattern'}-${file.exportedAt.slice(0, 10)}`
  a.href = url
  a.download = `${safeName.replace(/[\\/:*?"<>|]/g, '_')}.lace.json`
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function readFileText(file: File): Promise<string> {
  if (typeof file.text === 'function') return file.text()
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result ?? ''))
    reader.onerror = () => reject(reader.error ?? new Error('文件读取失败'))
    reader.readAsText(file)
  })
}
