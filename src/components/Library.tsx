import { useRef, useState } from 'react'
import type { KnitSession, Pattern } from '../domain/types'
import {
  buildPatternFile,
  downloadPatternFile,
  importPatternFile,
  parsePatternFile,
  readFileText,
} from '../domain/persistence'
import { analyzePattern } from '../domain/pattern'
import { formatTime } from '../domain/util'
import { faceLabel } from '../domain/stitches'

interface LibraryProps {
  patterns: Pattern[]
  sessions: KnitSession[]
  currentPatternId: string | null
  onOpenPattern: (id: string) => void
  onDeletePattern: (id: string) => void
  onNewPattern: (kind: 'six' | 'nested' | 'blank') => void
  onImport: (patterns: Pattern[], sessions: KnitSession[]) => Promise<void>
  onExportOne: (pattern: Pattern) => void
  onError: (msg: string) => void
  onNotice: (msg: string) => void
  onResumeSession: (id: string) => void
}

export function Library({
  patterns,
  sessions,
  currentPatternId,
  onOpenPattern,
  onDeletePattern,
  onNewPattern,
  onImport,
  onExportOne,
  onError,
  onNotice,
  onResumeSession,
}: LibraryProps) {
  const fileRef = useRef<HTMLInputElement>(null)
  const [confirmDelete, setConfirmDelete] = useState<Pattern | null>(null)
  const [importReport, setImportReport] = useState<string | null>(null)

  const handleFile = async (file: File) => {
    try {
      const text = await readFileText(file)
      const parsed = parsePatternFile(text)
      if (!parsed.value) {
        onError('导入失败：' + (parsed.errors[0] ?? '无法识别的文件'))
        return
      }
      const imported = importPatternFile(parsed.value)
      await onImport(imported.patterns, imported.sessions)
      const msg =
        `已导入 ${imported.patterns.length} 个花样、${imported.sessions.length} 条跟织记录` +
        (parsed.errors.length ? `（跳过 ${parsed.errors.length} 处无效内容）` : '')
      setImportReport(msg)
      onNotice(msg)
    } catch (e) {
      onError('读取文件失败：' + (e instanceof Error ? e.message : String(e)))
    }
  }

  const exportAll = () => {
    if (patterns.length === 0 && sessions.length === 0) {
      onError('没有可导出的内容')
      return
    }
    downloadPatternFile(buildPatternFile(patterns, sessions), 'lace-workspace')
    onNotice('已导出全部花样与跟织记录，可离线重新导入')
  }

  return (
    <div className="stack">
      <div className="panel">
        <div className="panel-head">
          <h2>本地工程库</h2>
          <span className="badge badge-muted">{patterns.length} 个花样</span>
          <span className="badge badge-muted">{sessions.length} 条跟织</span>
          <div className="spacer" />
          <button className="btn btn-sm" onClick={() => fileRef.current?.click()}>
            导入 .lace.json
          </button>
          <button className="btn btn-sm" onClick={exportAll}>
            导出全部
          </button>
          <input
            ref={fileRef}
            type="file"
            accept=".json,.lace.json,application/json"
            style={{ display: 'none' }}
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (f) void handleFile(f)
              e.target.value = ''
            }}
          />
        </div>
        <div className="panel-body stack">
          <div className="row">
            <span className="muted">新建示例：</span>
            <button className="btn btn-sm" onClick={() => onNewPattern('six')}>
              6 针校验花边
            </button>
            <button className="btn btn-sm" onClick={() => onNewPattern('nested')}>
              嵌套花边（定位演示）
            </button>
            <button className="btn btn-sm" onClick={() => onNewPattern('blank')}>
              空白花样
            </button>
          </div>

          {importReport ? (
            <div className="issue issue-ok">
              <span className="issue-icon">✓</span>
              <span>{importReport}</span>
            </div>
          ) : null}

          {patterns.length === 0 ? (
            <div className="empty-state">
              <div className="glyph-big">✶</div>
              <div>还没有本地花样。新建一个示例或导入 .lace.json 文件开始。</div>
            </div>
          ) : (
            <div className="session-list">
              {patterns.map((p) => {
                const analysis = analyzePattern(p)
                const patternSessions = sessions.filter((s) => s.patternId === p.id)
                return (
                  <div
                    key={p.id}
                    className={`session-card ${p.id === currentPatternId ? 'is-active' : ''}`}
                    data-testid={`library-pattern-${p.id}`}
                  >
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div className="row" style={{ gap: 8 }}>
                        <strong>{p.name}</strong>
                        <span className="chip">v{p.revision}</span>
                        <span className={`badge ${analysis.valid ? 'badge-ok' : 'badge-error'}`}>
                          {analysis.valid ? '可跟织' : `${analysis.issues.filter((i) => i.severity === 'error').length} 错误`}
                        </span>
                      </div>
                      <div className="muted" style={{ fontSize: 12 }}>
                        起针 {p.castOn} · {p.rows.length} 行 · 展开 {analysis.totalExpanded} 操作 ·
                        更新 {formatTime(p.updatedAt)}
                      </div>
                      {patternSessions.length > 0 ? (
                        <div className="row" style={{ gap: 6, marginTop: 6 }}>
                          {patternSessions.slice(0, 3).map((s) => (
                            <button
                              key={s.id}
                              className="btn btn-sm"
                              onClick={() => onResumeSession(s.id)}
                              title="恢复这条跟织"
                            >
                              恢复跟织 · 第 {s.rowIndex + 1} 行 · {faceLabel(s.rowIndex % 2 === 0 ? 'RS' : 'WS')} ·{' '}
                              {s.status === 'finished' ? '完成' : s.status === 'archived' ? '归档' : '进行中'}
                            </button>
                          ))}
                        </div>
                      ) : null}
                    </div>
                    <div className="toolbar-group">
                      <button className="btn btn-sm btn-primary" onClick={() => onOpenPattern(p.id)}>
                        打开编辑
                      </button>
                      <button className="btn btn-sm" onClick={() => onExportOne(p)}>
                        导出
                      </button>
                      <button className="btn btn-sm btn-danger" onClick={() => setConfirmDelete(p)}>
                        删除
                      </button>
                    </div>
                  </div>
                )
              })}
            </div>
          )}

          <div className="helper-text">
            数据保存在浏览器 IndexedDB（本地）。导出的 <code>.lace.json</code> 含花样与冻结跟织记录，
            可离线重新导入恢复当前行、旧针消耗、新针产出和重复位置。
          </div>
        </div>
      </div>

      {confirmDelete ? (
        <div className="modal-backdrop" onClick={() => setConfirmDelete(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <h3>删除花样</h3>
            </div>
            <div className="modal-body">
              确定删除「{confirmDelete.name}」？相关跟织记录也会一并删除，此操作不可撤销。
            </div>
            <div className="modal-foot">
              <button className="btn" onClick={() => setConfirmDelete(null)}>
                取消
              </button>
              <button
                className="btn btn-danger"
                onClick={() => {
                  onDeletePattern(confirmDelete.id)
                  setConfirmDelete(null)
                }}
              >
                删除
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  )
}
