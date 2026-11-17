import { invoke } from '@tauri-apps/api/core'
import { useLanguage } from '../context/LanguageContext'

interface ToolbarProps {
  onNew: () => void
  onCapture: () => void
  onCaptureRegion: () => void
  onCaptureWindow: () => void
  onSave: () => void
  onCopy: () => void
  onPaste: () => void
  onEffects: () => void
  onWatermark: () => void
  isCapturing: boolean
  isSaving: boolean
  hasScreenshot: boolean
  statusMessage: string | null
}

export function Toolbar({
  onNew,
  onCapture,
  onCaptureRegion,
  onCaptureWindow,
  onSave,
  onCopy,
  onPaste,
  onEffects,
  onWatermark,
  isCapturing,
  isSaving,
  hasScreenshot,
  statusMessage,
}: ToolbarProps) {
  const { t } = useLanguage()

  return (
    <div className="toolbar">
      <div className="toolbar-brand">
        <span className="brand-name">{t.appName}</span>
      </div>
      <div className="toolbar-actions">
        <button className="btn" onClick={onNew} title={`${t.newCanvas} (Ctrl+N)`}>
          {t.newCanvas}
        </button>
        <button className="btn btn-primary" onClick={onCapture} disabled={isCapturing}>
          {isCapturing ? t.capturing : t.captureScreen}
        </button>
        <button className="btn" onClick={onCaptureRegion} disabled={isCapturing}>
          {t.captureRegion}
        </button>
        <button className="btn" onClick={onCaptureWindow} disabled={isCapturing}>
          {t.captureWindow}
        </button>
        <button className="btn" onClick={onSave} disabled={!hasScreenshot || isSaving}>
          {isSaving ? t.saving : t.savePng}
        </button>
        <button className="btn" onClick={onCopy} disabled={!hasScreenshot}>
          {t.copy}
        </button>
        <button className="btn" onClick={onPaste} title={`${t.paste} (Ctrl+V)`}>
          {t.paste}
        </button>
        <span className="toolbar-sep" />
        <button className="btn" onClick={onEffects} disabled={!hasScreenshot}>
          {t.effects}
        </button>
        <button className="btn" onClick={onWatermark} disabled={!hasScreenshot} title={t.insertWatermarkHint}>
          {t.insertWatermark}
        </button>
      </div>
      {statusMessage && <span className="status-message">{statusMessage}</span>}
      <div className="toolbar-spacer" />
      <button
        className="btn btn-icon"
        onClick={() => invoke('open_settings')}
        title={t.openSettings}
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" width="16" height="16">
          <circle cx="12" cy="12" r="3"/>
          <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>
        </svg>
      </button>
    </div>
  )
}
