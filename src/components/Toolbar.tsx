import { invoke } from '@tauri-apps/api/core'
import { useLanguage } from '../context/LanguageContext'
import { useSettingsStore, type ToolbarStyle } from '../store/settingsStore'

const ICONS = {
  new: <><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><polyline points="14,3 14,9 20,9"/><path d="M12 12v6M9 15h6"/></>,
  capture: <><rect x="2" y="4" width="20" height="14" rx="2"/><path d="M8 21h8M12 18v3"/></>,
  region: <><path d="M3 8V5a2 2 0 0 1 2-2h3M16 3h3a2 2 0 0 1 2 2v3M21 16v3a2 2 0 0 1-2 2h-3M8 21H5a2 2 0 0 1-2-2v-3"/><rect x="8" y="8" width="8" height="8" rx="1"/></>,
  window: <><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18"/><path d="M6.5 6.5h.01M9 6.5h.01"/></>,
  save: <><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><polyline points="17,21 17,13 7,13 7,21"/><polyline points="7,3 7,8 15,8"/></>,
  copy: <><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1"/></>,
  paste: <><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><rect x="8" y="2" width="8" height="4" rx="1"/></>,
  effects: <><path d="M12 3l1.9 4.6L18.5 9.5l-4.6 1.9L12 16l-1.9-4.6L5.5 9.5l4.6-1.9z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"/></>,
  watermark: <><path d="M12 3c3.5 4.2 6 7.4 6 10.5a6 6 0 0 1-12 0C6 10.4 8.5 7.2 12 3z"/><path d="M9.5 14.5a2.5 2.5 0 0 0 2.5 2.5"/></>,
}

interface ActionButtonProps {
  style: ToolbarStyle
  icon: React.ReactNode
  label: string
  /** Tooltip; always shown in icon-only mode, where it's the only label. */
  hint: string
  onClick: () => void
  disabled?: boolean
  primary?: boolean
}

function ActionButton({ style, icon, label, hint, onClick, disabled, primary }: ActionButtonProps) {
  return (
    <button
      className={`btn${primary ? ' btn-primary' : ''}${style === 'icons' ? ' btn-icon-only' : ''}`}
      onClick={onClick}
      disabled={disabled}
      title={hint}
      aria-label={style === 'icons' ? label : undefined}
    >
      {style !== 'text' && (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" width="16" height="16">
          {icon}
        </svg>
      )}
      {style !== 'icons' && <span>{label}</span>}
    </button>
  )
}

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
  const style = useSettingsStore((s) => s.toolbarStyle)

  return (
    <div className="toolbar">
      <div className="toolbar-brand">
        <span className="brand-name">{t.appName}</span>
      </div>
      <div className={`toolbar-actions toolbar-${style}`}>
        <ActionButton style={style} icon={ICONS.new} label={t.newCanvas} hint={`${t.newCanvas} (Ctrl+N)`} onClick={onNew} />
        <ActionButton style={style} icon={ICONS.capture} primary
          label={isCapturing ? t.capturing : t.captureScreen} hint={`${t.captureScreen} (Print Screen)`}
          onClick={onCapture} disabled={isCapturing} />
        <ActionButton style={style} icon={ICONS.region} label={t.captureRegion} hint={`${t.captureRegion} (Ctrl+Print Screen)`}
          onClick={onCaptureRegion} disabled={isCapturing} />
        <ActionButton style={style} icon={ICONS.window} label={t.captureWindow} hint={t.captureWindow}
          onClick={onCaptureWindow} disabled={isCapturing} />
        <span className="toolbar-sep" />
        <ActionButton style={style} icon={ICONS.save} label={isSaving ? t.saving : t.savePng} hint={t.savePng}
          onClick={onSave} disabled={!hasScreenshot || isSaving} />
        <ActionButton style={style} icon={ICONS.copy} label={t.copy} hint={t.copy} onClick={onCopy} disabled={!hasScreenshot} />
        <ActionButton style={style} icon={ICONS.paste} label={t.paste} hint={`${t.paste} (Ctrl+V)`} onClick={onPaste} />
        <span className="toolbar-sep" />
        <ActionButton style={style} icon={ICONS.effects} label={t.effects} hint={t.effects} onClick={onEffects} disabled={!hasScreenshot} />
        <ActionButton style={style} icon={ICONS.watermark} label={t.insertWatermark} hint={t.insertWatermarkHint}
          onClick={onWatermark} disabled={!hasScreenshot} />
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
