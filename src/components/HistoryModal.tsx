import { useEffect, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { useLanguage } from '../context/LanguageContext'
import { useEditorStore } from '../store/editorStore'
import { parseProject } from '../lib/project'

interface HistoryEntry {
  id: string
  modified_ms: number
  thumb: string | null
}

interface HistoryModalProps {
  onClose: () => void
}

/** Gallery of recent captures; reopening one restores its annotations, still editable. */
export function HistoryModal({ onClose }: HistoryModalProps) {
  const { t, lang } = useLanguage()
  const [entries, setEntries] = useState<HistoryEntry[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = () => {
    invoke<HistoryEntry[]>('history_list')
      .then(setEntries)
      .catch((err) => setError(String(err)))
  }

  useEffect(load, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const open = async (id: string) => {
    const store = useEditorStore.getState()
    // Already open in a tab: just switch to it.
    const existing = store.tabs.find((tab) => tab.historyId === id)
    if (existing) {
      store.setActiveTab(existing.id)
      onClose()
      return
    }
    try {
      const project = parseProject(await invoke<string>('history_get', { id }))
      store.addTab(project.screenshot, project.captureType, {
        title: project.title, annotations: project.annotations, historyId: id,
      })
      onClose()
    } catch (err) {
      setError(String(err))
    }
  }

  const remove = async (id: string) => {
    await invoke('history_delete', { id }).catch(() => {})
    setEntries((list) => list?.filter((e) => e.id !== id) ?? null)
  }

  const clearAll = async () => {
    if (!window.confirm(t.historyClearConfirm)) return
    await invoke('history_clear').catch(() => {})
    setEntries([])
  }

  const fmt = new Intl.DateTimeFormat(lang === 'es' ? 'es' : 'en', {
    day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit',
  })

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal history-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <span className="modal-title">{t.historyTitle}</span>
          <button className="modal-close" onClick={onClose}>×</button>
        </div>

        <div className="history-body">
          {error && <div className="history-note">{error}</div>}
          {!entries && !error && <div className="history-note">…</div>}
          {entries?.length === 0 && <div className="history-note">{t.historyEmpty}</div>}
          {entries && entries.length > 0 && (
            <div className="history-grid">
              {entries.map((e) => (
                <div key={e.id} className="history-item">
                  <button className="history-thumb" onClick={() => open(e.id)} title={t.historyOpen}>
                    {e.thumb ? <img src={e.thumb} alt="" /> : <span>?</span>}
                  </button>
                  <div className="history-meta">
                    <span>{fmt.format(new Date(e.modified_ms))}</span>
                    <button className="history-delete" onClick={() => remove(e.id)} title={t.historyDelete}>×</button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="new-canvas-footer">
          <span className="history-hint">{t.historyHint}</span>
          <div style={{ flex: 1 }} />
          <button className="btn" onClick={clearAll} disabled={!entries?.length}>{t.historyClear}</button>
          <button className="btn" onClick={onClose}>{t.newCanvasCancel}</button>
        </div>
      </div>
    </div>
  )
}
