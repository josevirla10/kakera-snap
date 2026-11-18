import { useEffect } from 'react'
import { useLanguage } from '../context/LanguageContext'
import { useDraggableModal } from '../hooks/useDraggableModal'

interface UnsavedChangesModalProps {
  /** Labels of the tabs with unsaved changes. */
  tabLabels: string[]
  /** Where "Save" / "Save all" writes (quick-save folder). */
  folder: string | null
  /** 'quit' = closing the whole app; otherwise closing the window or a tab. */
  quitting: boolean
  busy: boolean
  onSaveAll: () => void
  /** Only offered for a single tab (one Save dialog). */
  onSaveAs?: () => void
  onDiscard: () => void
  onCancel: () => void
}

/** "You have unsaved changes" prompt shown when closing tabs, the window or the app. */
export function UnsavedChangesModal({
  tabLabels, folder, quitting, busy, onSaveAll, onSaveAs, onDiscard, onCancel,
}: UnsavedChangesModalProps) {
  const { t } = useLanguage()
  const drag = useDraggableModal(() => { if (!busy) onCancel() })
  const single = tabLabels.length === 1

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (busy) return
      if (e.key === 'Escape') { e.preventDefault(); onCancel() }
      if (e.key === 'Enter') { e.preventDefault(); onSaveAll() }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [busy, onCancel, onSaveAll])

  return (
    <div className="modal-backdrop" {...drag.backdropProps}>
      <div className="modal unsaved-modal" style={drag.modalStyle} role="alertdialog" aria-modal="true">
        <div className="modal-header" {...drag.headerProps}>
          <span className="modal-title">{quitting ? t.unsavedQuitTitle : t.unsavedTitle}</span>
          <button className="modal-close" onClick={onCancel} disabled={busy}>×</button>
        </div>
        <div className="unsaved-body">
          <p>
            {single
              ? t.unsavedMessageOne.replace('{name}', tabLabels[0])
              : t.unsavedMessageMany.replace('{n}', String(tabLabels.length))}
          </p>
          {!single && (
            <ul className="unsaved-list">
              {tabLabels.map((label, i) => <li key={i}>{label}</li>)}
            </ul>
          )}
          <p className="unsaved-folder">
            {t.unsavedFolder} <code>{folder ?? '…'}</code>
          </p>
        </div>
        <div className="modal-footer unsaved-footer">
          <button className="btn" onClick={onDiscard} disabled={busy}>{t.unsavedDiscard}</button>
          <span className="unsaved-spacer" />
          <button className="btn" onClick={onCancel} disabled={busy}>{t.unsavedCancel}</button>
          {single && onSaveAs && (
            <button className="btn" onClick={onSaveAs} disabled={busy}>{t.unsavedSaveAs}</button>
          )}
          <button className="btn btn-primary" onClick={onSaveAll} disabled={busy} autoFocus>
            {busy ? t.saving : single ? t.unsavedSave : t.unsavedSaveAll}
          </button>
        </div>
      </div>
    </div>
  )
}
