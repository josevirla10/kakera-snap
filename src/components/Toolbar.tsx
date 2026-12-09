import { useEffect, useRef, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { useLanguage } from '../context/LanguageContext'
import { useSettingsStore, type ToolbarStyle } from '../store/settingsStore'
import { formatAccelerator } from '../lib/hotkeys'

const ICONS = {
  new: <><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><polyline points="14,3 14,9 20,9"/><path d="M12 12v6M9 15h6"/></>,
  open: <><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v1"/><path d="M3 7v11a2 2 0 0 0 2 2h13l3-8H7l-3 8"/></>,
  history: <><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l3 2"/></>,
  capture: <><rect x="2" y="4" width="20" height="14" rx="2"/><path d="M8 21h8M12 18v3"/></>,
  region: <><path d="M3 8V5a2 2 0 0 1 2-2h3M16 3h3a2 2 0 0 1 2 2v3M21 16v3a2 2 0 0 1-2 2h-3M8 21H5a2 2 0 0 1-2-2v-3"/><rect x="8" y="8" width="8" height="8" rx="1"/></>,
  window: <><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18"/><path d="M6.5 6.5h.01M9 6.5h.01"/></>,
  repeat: <><path d="M3 8V5a2 2 0 0 1 2-2h3M16 3h3a2 2 0 0 1 2 2v3M8 21H5a2 2 0 0 1-2-2v-3"/><path d="M21 13a6 6 0 0 1-10.5 4"/><path d="M21 19v-6h-6"/></>,
  scroll: <><rect x="6" y="3" width="12" height="18" rx="2"/><path d="M12 8v8M9.5 13.5L12 16l2.5-2.5"/></>,
  record: <><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4" fill="currentColor"/></>,
  stop: <><rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor"/></>,
  timer: <><circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2.5M9.5 2h5"/></>,
  save: <><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><polyline points="17,21 17,13 7,13 7,21"/><polyline points="7,3 7,8 15,8"/></>,
  copy: <><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1"/></>,
  pin: <><path d="M12 17v5"/><path d="M9 10.76V6h6v4.76l2 3.24H7z"/><path d="M8 3h8"/></>,
  paste: <><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><rect x="8" y="2" width="8" height="4" rx="1"/></>,
  undo: <><path d="M9 14L4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/></>,
  redo: <><path d="M15 14l5-5-5-5"/><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13"/></>,
  tools: <><path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/></>,
  image: <><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="M21 15l-5-5L5 21"/></>,
}

const DELAYS = [0, 3, 5, 10]

const Svg = ({ icon }: { icon: React.ReactNode }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" width="16" height="16">
    {icon}
  </svg>
)

interface ActionButtonProps {
  style: ToolbarStyle
  icon: React.ReactNode
  label: string
  /** Tooltip; always shown in icon-only mode, where it's the only label. */
  hint: string
  onClick: () => void
  disabled?: boolean
  primary?: boolean
  /** Small text shown on the button regardless of style (e.g. the timer's "5s"). */
  badge?: string
}

function ActionButton({ style, icon, label, hint, onClick, disabled, primary, badge }: ActionButtonProps) {
  return (
    <button
      className={`btn${primary ? ' btn-primary' : ''}${style === 'icons' && !badge ? ' btn-icon-only' : ''}`}
      onClick={onClick}
      disabled={disabled}
      title={hint}
      aria-label={style === 'icons' ? label : undefined}
    >
      {style !== 'text' && <Svg icon={icon} />}
      {style !== 'icons' && <span>{label}</span>}
      {badge && <span className="btn-badge">{badge}</span>}
    </button>
  )
}

export interface MenuItem {
  label: string
  shortcut?: string
  onClick: () => void
  disabled?: boolean
  /** Draw a divider line above this entry. */
  separator?: boolean
}

interface MonitorInfo { index: number; width: number; height: number; x: number; y: number; is_primary: boolean }

/** Monitors for the Record menu; re-read when the window regains focus (screens plugged in or out). */
function useMonitors() {
  const [monitors, setMonitors] = useState<MonitorInfo[]>([])
  useEffect(() => {
    const load = () => invoke<MonitorInfo[]>('get_monitors').then(setMonitors).catch(() => {})
    load()
    window.addEventListener('focus', load)
    return () => window.removeEventListener('focus', load)
  }, [])
  return monitors
}

/** Toolbar button that opens a dropdown of related actions. */
function ToolbarMenu({ style, icon, label, items, disabled }: {
  style: ToolbarStyle; icon: React.ReactNode; label: string; items: MenuItem[]; disabled?: boolean
}) {
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState({ top: 0, left: 0 })
  const ref = useRef<HTMLDivElement>(null)

  const toggle = () => {
    const r = ref.current?.getBoundingClientRect()
    if (r) setPos({ top: r.bottom + 4, left: Math.max(4, Math.min(r.left, window.innerWidth - 236)) })
    setOpen((v) => !v)
  }

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false) }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    window.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey)
    return () => { window.removeEventListener('mousedown', onDown); window.removeEventListener('keydown', onKey) }
  }, [open])

  return (
    <div className="toolbar-menu" ref={ref}>
      <button className="btn" onClick={toggle} disabled={disabled} title={label} aria-haspopup="menu" aria-expanded={open}>
        {style !== 'text' && <Svg icon={icon} />}
        {style !== 'icons' && <span>{label}</span>}
        <span className="btn-caret">▾</span>
      </button>
      {open && (
        <div className="toolbar-menu-list" role="menu" style={{ top: pos.top, left: pos.left }}>
          {items.map((it) => (
            <div key={it.label} style={{ display: 'contents' }}>
              {it.separator && <div className="toolbar-menu-sep" role="separator" />}
              <button
                role="menuitem"
                className="toolbar-menu-item"
                disabled={it.disabled}
                onClick={() => { setOpen(false); it.onClick() }}
              >
                <span>{it.label}</span>
                {it.shortcut && <kbd>{it.shortcut}</kbd>}
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

export interface ToolbarActions {
  onNew: () => void
  onOpen: () => void
  onHistory: () => void
  onCapture: () => void
  onCaptureRegion: () => void
  onCaptureWindow: () => void
  onCaptureScroll: () => void
  onRepeatRegion: () => void
  /** `monitor` = index of the screen to record with 'screen' (default: the one chosen in Settings). */
  onRecord: (what: 'screen' | 'allScreens' | 'window' | 'region' | 'windowList', monitor?: number) => void
  isRecording: boolean
  onQuickSave: () => void
  onSaveAs: () => void
  onSaveProject: () => void
  onPrint: () => void
  onExportAllPdf: () => void
  onCopy: () => void
  onPaste: () => void
  onPin: () => void
  onUndo: () => void
  onRedo: () => void
  canUndo: boolean
  canRedo: boolean
  /** "Tools" menu (desktop tools: color picker, ruler, protractor). */
  toolsMenu: MenuItem[]
  /** "Image" menu; entries without a handler are hidden. */
  imageMenu: (MenuItem | null)[]
}

interface ToolbarProps {
  actions: ToolbarActions
  isCapturing: boolean
  isSaving: boolean
  hasScreenshot: boolean
  statusMessage: string | null
}

export function Toolbar({ actions: a, isCapturing, isSaving, hasScreenshot, statusMessage }: ToolbarProps) {
  const { t, lang } = useLanguage()
  const style = useSettingsStore((s) => s.toolbarStyle)
  const hotkeys = useSettingsStore((s) => s.hotkeys)
  const delay = useSettingsStore((s) => s.captureDelay)
  const setDelay = useSettingsStore((s) => s.setCaptureDelay)
  const monitors = useMonitors()

  const withKey = (label: string, accel: string) => (accel ? `${label} (${formatAccelerator(accel, lang)})` : label)
  const nextDelay = DELAYS[(DELAYS.indexOf(delay) + 1) % DELAYS.length] ?? 0

  return (
    <div className="toolbar">
      <div className="toolbar-brand">
        <span className="brand-name">{t.appName}</span>
      </div>
      <div className={`toolbar-actions toolbar-${style}`}>
        <ActionButton style={style} icon={ICONS.new} label={t.newCanvas} hint={`${t.newCanvas} (Ctrl+N)`} onClick={a.onNew} />
        <ActionButton style={style} icon={ICONS.open} label={t.openFile} hint={`${t.openFileHint} (Ctrl+O)`} onClick={a.onOpen} />
        <ActionButton style={style} icon={ICONS.history} label={t.historyButton} hint={t.historyTitle} onClick={a.onHistory} />
        <span className="toolbar-sep" />
        <ActionButton style={style} icon={ICONS.capture} primary
          label={isCapturing ? t.capturing : t.captureScreen} hint={withKey(t.captureScreen, hotkeys.fullscreen)}
          onClick={a.onCapture} disabled={isCapturing} />
        <ActionButton style={style} icon={ICONS.region} label={t.captureRegion} hint={withKey(t.captureRegion, hotkeys.region)}
          onClick={a.onCaptureRegion} disabled={isCapturing} />
        <ActionButton style="icons" icon={ICONS.repeat} label={t.repeatRegion} hint={withKey(t.repeatRegionHint, hotkeys.repeatRegion)}
          onClick={a.onRepeatRegion} disabled={isCapturing} />
        <ActionButton style={style} icon={ICONS.window} label={t.captureWindow} hint={t.captureWindow}
          onClick={a.onCaptureWindow} disabled={isCapturing} />
        <ActionButton style={style} icon={ICONS.scroll} label={t.captureScroll} hint={t.captureScrollHint}
          onClick={a.onCaptureScroll} disabled={isCapturing} />
        {a.isRecording ? (
          <ActionButton style={style} icon={ICONS.stop} label={t.recordStop}
            hint={withKey(t.recordStop, hotkeys.record)} onClick={() => a.onRecord('region')} />
        ) : (
          <ToolbarMenu style={style} icon={ICONS.record} label={t.recordStart} disabled={isCapturing}
            items={[
              ...(monitors.length > 1
                ? [
                    ...monitors.map((m) => ({
                      label: `${t.recordMonitor} ${m.index + 1} (${m.width}×${m.height}${m.is_primary ? `, ${t.recordMonitorPrimary}` : ''})`,
                      onClick: () => a.onRecord('screen', m.index),
                    })),
                    (() => {
                      const x0 = Math.min(...monitors.map((m) => m.x)), y0 = Math.min(...monitors.map((m) => m.y))
                      const x1 = Math.max(...monitors.map((m) => m.x + m.width)), y1 = Math.max(...monitors.map((m) => m.y + m.height))
                      return { label: `${t.recordAllScreens} (${x1 - x0}×${y1 - y0})`, onClick: () => a.onRecord('allScreens') }
                    })(),
                  ]
                : [{ label: t.recordScreen, onClick: () => a.onRecord('screen') }]),
              { label: t.recordWindow, separator: true, onClick: () => a.onRecord('window') },
              { label: t.recordWindowList, onClick: () => a.onRecord('windowList') },
              { label: t.recordRegion, shortcut: formatAccelerator(hotkeys.record, lang) || undefined, onClick: () => a.onRecord('region') },
            ]} />
        )}
        <ActionButton style="icons" icon={ICONS.timer} label={t.captureTimer}
          hint={`${t.captureTimer}: ${delay ? `${delay} s` : t.captureTimerOff} — ${t.captureTimerHint}`}
          badge={delay ? `${delay}s` : undefined}
          onClick={() => setDelay(nextDelay)} />
        <span className="toolbar-sep" />
        <ActionButton style="icons" icon={ICONS.undo} label={t.undo} hint={`${t.undo} (Ctrl+Z)`} onClick={a.onUndo} disabled={!a.canUndo} />
        <ActionButton style="icons" icon={ICONS.redo} label={t.redo} hint={`${t.redo} (Ctrl+Y)`} onClick={a.onRedo} disabled={!a.canRedo} />
        <span className="toolbar-sep" />
        <ToolbarMenu style={style} icon={ICONS.save} label={isSaving ? t.saving : t.savePng} disabled={!hasScreenshot || isSaving}
          items={[
            { label: t.quickSave, shortcut: 'Ctrl+S', onClick: a.onQuickSave },
            { label: t.saveAs, shortcut: 'Ctrl+Shift+S', onClick: a.onSaveAs },
            { label: t.saveProject, onClick: a.onSaveProject },
            { label: t.exportAllPdf, onClick: a.onExportAllPdf },
            { label: t.print, shortcut: 'Ctrl+P', onClick: a.onPrint },
          ]} />
        <ActionButton style={style} icon={ICONS.copy} label={t.copy} hint={t.copy} onClick={a.onCopy} disabled={!hasScreenshot} />
        <ActionButton style="icons" icon={ICONS.pin} label={t.pinToScreen} hint={`${t.pinToScreenHint} (Ctrl+T)`} onClick={a.onPin} disabled={!hasScreenshot} />
        <ActionButton style={style} icon={ICONS.paste} label={t.paste} hint={`${t.paste} (Ctrl+V)`} onClick={a.onPaste} />
        <span className="toolbar-sep" />
        <ToolbarMenu style={style} icon={ICONS.image} label={t.imageMenu} disabled={!hasScreenshot}
          items={a.imageMenu.filter((i): i is MenuItem => !!i)} />
        <ToolbarMenu style={style} icon={ICONS.tools} label={t.toolsMenu} items={a.toolsMenu} />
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
