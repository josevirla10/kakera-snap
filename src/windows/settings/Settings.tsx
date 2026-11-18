import { useEffect, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { useLanguage } from '../../context/LanguageContext'
import {
  useSettingsStore, EXPORT_FORMATS,
  type ExportFormat, type MonitorSelection,
} from '../../store/settingsStore'
import type { Language } from '../../i18n'
import { WatermarkSettings } from './WatermarkSettings'
import { AppearanceSettings } from './AppearanceSettings'
import { HotkeySettings } from './HotkeySettings'
import { QuickSaveSettings } from './QuickSaveSettings'
import { useTheme } from '../../hooks/useTheme'
import { enable as enableAutostart, disable as disableAutostart, isEnabled as isAutostartEnabled } from '@tauri-apps/plugin-autostart'
import './settings.css'

interface MonitorInfo {
  index: number
  name: string
  width: number
  height: number
  is_primary: boolean
  scale: number
}

type TabId = 'general' | 'appearance' | 'export' | 'watermark' | 'shortcuts' | 'about'

const TAB_STORAGE_KEY = 'kakera-snap-settings-tab'
const TAB_IDS: TabId[] = ['general', 'appearance', 'export', 'watermark', 'shortcuts', 'about']

const TAB_ICONS: Record<TabId, React.ReactNode> = {
  general: <><circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1"/></>,
  appearance: <><path d="M12 3a9 9 0 1 0 0 18c1 0 1.6-.8 1.6-1.7 0-.5-.2-.9-.5-1.2-.3-.3-.5-.7-.5-1.2 0-.9.8-1.7 1.7-1.7H16a5 5 0 0 0 5-5c0-4-4-7.2-9-7.2z"/><circle cx="7.5" cy="11" r="1.2"/><circle cx="10.5" cy="7" r="1.2"/><circle cx="15.5" cy="7.5" r="1.2"/></>,
  export: <><path d="M12 3v12"/><polyline points="7,10 12,15 17,10"/><path d="M5 21h14"/></>,
  watermark: <><path d="M12 3c3.5 4.2 6 7.4 6 10.5a6 6 0 0 1-12 0C6 10.4 8.5 7.2 12 3z"/></>,
  shortcuts: <><rect x="2" y="6" width="20" height="12" rx="2"/><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10"/></>,
  about: <><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/></>,
}

/** The tab is a per-window convenience: storage may be unavailable, so never depend on it. */
function readSavedTab(): TabId {
  try {
    const v = localStorage.getItem(TAB_STORAGE_KEY) as TabId | null
    return v && TAB_IDS.includes(v) ? v : 'general'
  } catch {
    return 'general'
  }
}

function Keys({ keys }: { keys: string[] }) {
  return (
    <div className="shortcut-keys">
      {keys.map((k, i) => (
        <span key={i} style={{ display: 'contents' }}>
          {i > 0 && <span className="shortcut-plus">+</span>}
          <kbd>{k}</kbd>
        </span>
      ))}
    </div>
  )
}

/**
 * A monitor drawn at the display's real aspect ratio (wide, ultrawide, portrait…),
 * fitted into a fixed box so cards line up.
 */
function MonitorIcon({ aspect, label, star }: { aspect: number; label?: string; star?: boolean }) {
  const boxW = 72, boxH = 46
  const a = Math.min(3.6, Math.max(0.5, aspect || 16 / 9))
  const w = a >= boxW / boxH ? boxW : boxH * a
  const h = w / a
  const x = (80 - w) / 2, y = 4 + (boxH - h)
  return (
    <svg viewBox="0 0 80 64" className="monitor-icon" aria-hidden>
      <rect x={x} y={y} width={w} height={h} rx="3" className="monitor-frame" />
      <rect x={x + 3} y={y + 3} width={w - 6} height={h - 6} rx="1.5" className="monitor-screen" />
      <path d={`M36 ${y + h} L34 58 L46 58 L44 ${y + h} Z`} className="monitor-frame" />
      <rect x="27" y="57" width="26" height="3" rx="1.5" className="monitor-frame" />
      {label && (
        <text x="40" y={y + h / 2} textAnchor="middle" dominantBaseline="central" className="monitor-label">{label}</text>
      )}
      {star && (
        <path
          transform={`translate(40 ${y + h / 2}) scale(0.9)`}
          d="M0,-11 L3.2,-3.5 L11,-3.4 L4.8,1.6 L7,9.4 L0,4.8 L-7,9.4 L-4.8,1.6 L-11,-3.4 L-3.2,-3.5 Z"
          className="monitor-star"
        />
      )}
    </svg>
  )
}

function DualMonitorIcon() {
  return (
    <svg viewBox="0 0 80 64" className="monitor-icon" aria-hidden>
      {[{ x: 4, n: '1' }, { x: 42, n: '2' }].map(({ x, n }) => (
        <g key={n}>
          <rect x={x} y="16" width="34" height="23" rx="2.5" className="monitor-frame" />
          <rect x={x + 2.5} y="18.5" width="29" height="18" rx="1" className="monitor-screen" />
          <text x={x + 17} y="27.5" textAnchor="middle" dominantBaseline="central" className="monitor-label monitor-label-sm">{n}</text>
          <rect x={x + 15} y="39" width="4" height="9" className="monitor-frame" />
          <rect x={x + 9} y="47" width="16" height="2.5" rx="1.2" className="monitor-frame" />
        </g>
      ))}
    </svg>
  )
}

function MonitorCard({ selected, onSelect, title, subtitle, badge, icon }: {
  selected: boolean
  onSelect: () => void
  title: string
  subtitle?: string
  badge?: string
  icon: React.ReactNode
}) {
  return (
    <button
      role="radio"
      aria-checked={selected}
      className={`monitor-card${selected ? ' selected' : ''}`}
      onClick={onSelect}
      title={subtitle ? `${title} — ${subtitle}` : title}
    >
      {icon}
      <span className="monitor-card-title">{title}</span>
      {subtitle && <span className="monitor-card-sub">{subtitle}</span>}
      {badge && <span className="monitor-card-badge">{badge}</span>}
    </button>
  )
}

export function Settings() {
  const { t, lang, setLang, availableLanguages } = useLanguage()
  useTheme()
  const {
    monitorSelection, setMonitorSelection,
    hideOnCapture, setHideOnCapture,
    focusAfterCapture, setFocusAfterCapture,
    exportFormat, setExportFormat, jpegQuality, setJpegQuality,
    captureDelay, setCaptureDelay, copyAfterCapture, setCopyAfterCapture,
    saveAfterCapture, setSaveAfterCapture, historyEnabled, setHistoryEnabled,
    includeCursor, setIncludeCursor, notifyOnCapture, setNotifyOnCapture,
    regionAction, setRegionAction,
    recordFormat, setRecordFormat, recordFps, setRecordFps, recordCursor, setRecordCursor,
  } = useSettingsStore()
  const [monitors, setMonitors] = useState<MonitorInfo[]>([])
  const [tab, setTab] = useState<TabId>(readSavedTab)
  // Start with Windows: the OS registry entry is the source of truth, not our settings.
  const [autostart, setAutostart] = useState<boolean | null>(null)

  useEffect(() => {
    isAutostartEnabled().then(setAutostart).catch(() => setAutostart(false))
  }, [])

  const toggleAutostart = async (on: boolean) => {
    try {
      if (on) await enableAutostart()
      else await disableAutostart()
      setAutostart(await isAutostartEnabled())
    } catch {
      setAutostart(await isAutostartEnabled().catch(() => false))
    }
  }

  useEffect(() => {
    invoke<MonitorInfo[]>('get_monitors')
      .then(setMonitors)
      .catch(console.error)
  }, [])

  const selectTab = (id: TabId) => {
    setTab(id)
    try { localStorage.setItem(TAB_STORAGE_KEY, id) } catch { /* not persisted, fine */ }
  }

  const setMonitorType = (type: MonitorSelection['type'], index?: number) => {
    if (type === 'primary') setMonitorSelection({ type: 'primary' })
    else if (type === 'all') setMonitorSelection({ type: 'all' })
    else if (type === 'index' && index !== undefined) setMonitorSelection({ type: 'index', index })
  }

  const tabLabels: Record<TabId, string> = {
    general: t.settingsTabGeneral,
    appearance: t.settingsAppearanceSection,
    export: t.settingsExportSection,
    watermark: t.settingsWatermarkSection,
    shortcuts: t.settingsShortcutsSection,
    about: t.settingsAboutSection,
  }

  const es = lang === 'es'
  const shortcutGroups: { title: string; rows: { desc: string; keys: string[] }[] }[] = [
    {
      title: t.settingsShortcutsEditor,
      rows: [
        { desc: t.newCanvas, keys: ['Ctrl', 'N'] },
        { desc: t.openFileHint, keys: ['Ctrl', 'O'] },
        { desc: t.quickSave, keys: ['Ctrl', 'S'] },
        { desc: t.saveAs, keys: ['Ctrl', 'Shift', 'S'] },
        { desc: es ? 'Pegar imagen o elemento' : 'Paste image or element', keys: ['Ctrl', 'V'] },
        { desc: es ? 'Copiar elemento seleccionado' : 'Copy selected element', keys: ['Ctrl', 'C'] },
        { desc: es ? 'Borrar elemento seleccionado' : 'Delete selected element', keys: ['Delete'] },
        { desc: es ? 'Deshacer' : 'Undo', keys: ['Ctrl', 'Z'] },
        { desc: es ? 'Rehacer' : 'Redo', keys: ['Ctrl', 'Y'] },
        { desc: es ? 'Traer adelante / al frente' : 'Bring forward / to front', keys: ['Ctrl', '(Shift)', ']'] },
        { desc: es ? 'Enviar atrás / al fondo' : 'Send backward / to back', keys: ['Ctrl', '(Shift)', '['] },
      ],
    },
    {
      title: t.settingsShortcutsView,
      rows: [
        { desc: es ? 'Acercar / alejar' : 'Zoom in / out', keys: ['Ctrl', es ? 'Rueda' : 'Wheel'] },
        { desc: es ? 'Restablecer zoom' : 'Reset zoom', keys: ['Ctrl', '0'] },
        { desc: es ? 'Mover el lienzo' : 'Pan the canvas', keys: [es ? 'Botón central' : 'Middle button'] },
      ],
    },
  ]

  return (
    <div className="settings-root">
      <nav className="settings-nav">
        <div className="settings-nav-title">{t.settingsTitle}</div>
        {TAB_IDS.map((id) => (
          <button
            key={id}
            className={`settings-nav-item${tab === id ? ' active' : ''}`}
            onClick={() => selectTab(id)}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              {TAB_ICONS[id]}
            </svg>
            {tabLabels[id]}
          </button>
        ))}
      </nav>

      <main className="settings-body" key={tab}>
        {tab === 'general' && (
          <>
            <section className="settings-section">
              <h2 className="section-title">{t.settingsCaptureSection}</h2>

              <div className="field">
                <label className="field-label">{t.settingsMonitorLabel}</label>
                <div className="monitor-grid" role="radiogroup">
                  <MonitorCard
                    selected={monitorSelection.type === 'primary'}
                    onSelect={() => setMonitorType('primary')}
                    title={t.settingsMonitorPrimary}
                    icon={<MonitorIcon aspect={16 / 9} star />}
                  />
                  {monitors.length > 1 && (
                    <MonitorCard
                      selected={monitorSelection.type === 'all'}
                      onSelect={() => setMonitorType('all')}
                      title={t.settingsMonitorAllShort}
                      subtitle={t.settingsMonitorAllHint}
                      icon={<DualMonitorIcon />}
                    />
                  )}
                  {monitors.map((m) => (
                    <MonitorCard
                      key={m.index}
                      selected={monitorSelection.type === 'index' && monitorSelection.index === m.index}
                      onSelect={() => setMonitorType('index', m.index)}
                      title={m.name || `Monitor ${m.index + 1}`}
                      subtitle={`${m.width}×${m.height}${m.scale !== 1 ? ` · ${Math.round(m.scale * 100)}%` : ''}`}
                      badge={m.is_primary ? t.settingsMonitorPrimaryBadge : undefined}
                      icon={<MonitorIcon aspect={m.width / m.height} label={String(m.index + 1)} />}
                    />
                  ))}
                </div>
              </div>

              <div className="field">
                <label className="radio-option">
                  <input type="checkbox" checked={hideOnCapture} onChange={(e) => setHideOnCapture(e.target.checked)} />
                  <span>
                    {t.settingsHideOnCapture}
                    <span className="monitor-meta">{t.settingsHideOnCaptureHint}</span>
                  </span>
                </label>
                <label className="radio-option">
                  <input type="checkbox" checked={includeCursor} onChange={(e) => setIncludeCursor(e.target.checked)} />
                  <span>{t.settingsIncludeCursor}</span>
                </label>
                <label className="radio-option">
                  <input type="checkbox" checked={focusAfterCapture} onChange={(e) => setFocusAfterCapture(e.target.checked)} />
                  <span>
                    {t.settingsFocusAfterCapture}
                    <span className="monitor-meta">{t.settingsFocusAfterCaptureHint}</span>
                  </span>
                </label>
              </div>

              <div className="field">
                <label className="field-label">{t.settingsRegionAction}</label>
                <div className="wm-segmented">
                  {([['menu', t.settingsRegionActionMenu], ['edit', t.settingsRegionActionEdit], ['copy', t.settingsRegionActionCopy]] as const).map(([value, label]) => (
                    <button key={value} className={regionAction === value ? 'active' : ''} onClick={() => setRegionAction(value)}>
                      {label}
                    </button>
                  ))}
                </div>
                <span className="monitor-meta">{t.settingsRegionActionHint}</span>
              </div>

              <div className="field">
                <label className="field-label">{t.settingsRecording}</label>
                <div className="wm-segmented">
                  {(['mp4', 'gif'] as const).map((f) => (
                    <button key={f} className={recordFormat === f ? 'active' : ''} onClick={() => setRecordFormat(f)}>{f.toUpperCase()}</button>
                  ))}
                </div>
                <div className="wm-segmented" style={{ marginTop: 6 }}>
                  {[10, 15, 30].map((fps) => (
                    <button key={fps} className={recordFps === fps ? 'active' : ''} onClick={() => setRecordFps(fps)}>{fps} fps</button>
                  ))}
                </div>
                <label className="radio-option">
                  <input type="checkbox" checked={recordCursor} onChange={(e) => setRecordCursor(e.target.checked)} />
                  <span>{t.settingsRecordCursor}</span>
                </label>
                <span className="monitor-meta">{t.settingsRecordingHint}</span>
              </div>

              <div className="field">
                <label className="field-label">{t.settingsCaptureDelay}</label>
                <div className="wm-segmented">
                  {[0, 3, 5, 10].map((sec) => (
                    <button key={sec} className={captureDelay === sec ? 'active' : ''} onClick={() => setCaptureDelay(sec)}>
                      {sec === 0 ? t.settingsCaptureDelayOff : `${sec} s`}
                    </button>
                  ))}
                </div>
              </div>

              <div className="field">
                <label className="field-label">{t.settingsAfterCapture}</label>
                <label className="radio-option">
                  <input type="checkbox" checked={copyAfterCapture} onChange={(e) => setCopyAfterCapture(e.target.checked)} />
                  <span>{t.settingsCopyAfterCapture}</span>
                </label>
                <label className="radio-option">
                  <input type="checkbox" checked={saveAfterCapture} onChange={(e) => setSaveAfterCapture(e.target.checked)} />
                  <span>{t.settingsSaveAfterCapture}</span>
                </label>
                <label className="radio-option">
                  <input type="checkbox" checked={notifyOnCapture} onChange={(e) => setNotifyOnCapture(e.target.checked)} />
                  <span>
                    {t.settingsNotify}
                    <span className="monitor-meta">{t.settingsNotifyHint}</span>
                  </span>
                </label>
                <label className="radio-option">
                  <input type="checkbox" checked={historyEnabled} onChange={(e) => setHistoryEnabled(e.target.checked)} />
                  <span>
                    {t.settingsHistory}
                    <span className="monitor-meta">{t.settingsHistoryHint}</span>
                  </span>
                </label>
              </div>
            </section>

            <section className="settings-section">
              <h2 className="section-title">{t.settingsSystemSection}</h2>
              <label className="radio-option">
                <input type="checkbox" checked={autostart ?? false} disabled={autostart === null} onChange={(e) => toggleAutostart(e.target.checked)} />
                <span>
                  {t.settingsAutostart}
                  <span className="monitor-meta">{t.settingsAutostartHint}</span>
                </span>
              </label>
            </section>

            <section className="settings-section">
              <h2 className="section-title">{t.settingsLanguageSection}</h2>
              <div className="lang-options">
                {(Object.entries(availableLanguages) as [Language, string][]).map(([code, name]) => (
                  <button
                    key={code}
                    className={`lang-btn${lang === code ? ' lang-btn-active' : ''}`}
                    onClick={() => setLang(code)}
                  >
                    {name}
                  </button>
                ))}
              </div>
            </section>
          </>
        )}

        {tab === 'appearance' && <AppearanceSettings />}

        {tab === 'export' && (
          <>
          <QuickSaveSettings />
          <section className="settings-section">
            <h2 className="section-title">{t.settingsExportSection}</h2>
            <div className="wm-row">
              <label className="field-label" style={{ flex: 1 }}>{t.settingsExportFormat}</label>
              <select
                className="wm-select" style={{ flex: '0 0 160px' }}
                value={exportFormat}
                onChange={(e) => setExportFormat(e.target.value as ExportFormat)}
              >
                {EXPORT_FORMATS.map((f) => <option key={f} value={f}>{f.toUpperCase()}</option>)}
              </select>
            </div>
            <div className="wm-slider">
              <div className="wm-slider-head"><span>{t.settingsJpegQuality}</span><span>{jpegQuality}%</span></div>
              <input type="range" min={40} max={100} value={jpegQuality} onChange={(e) => setJpegQuality(Number(e.target.value))} />
              <span className="wm-hint">{t.settingsJpegQualityHint}</span>
            </div>
          </section>
          </>
        )}

        {tab === 'watermark' && <WatermarkSettings />}

        {tab === 'shortcuts' && <HotkeySettings />}

        {tab === 'shortcuts' && shortcutGroups.map((g) => (
          <section key={g.title} className="settings-section">
            <h2 className="section-title">{g.title}</h2>
            <div className="shortcuts-list">
              {g.rows.map((r) => (
                <div key={r.desc} className="shortcut-row">
                  <span className="shortcut-desc">{r.desc}</span>
                  <Keys keys={r.keys} />
                </div>
              ))}
            </div>
          </section>
        ))}

        {tab === 'about' && (
          <section className="settings-section">
            <h2 className="section-title">{t.settingsAboutSection}</h2>
            <div className="about-card">
              <img src="/app-icon.png" alt="Kakera Snap" className="about-icon" />
              <div className="about-info">
                <span className="about-name">Kakera Snap</span>
                <span className="about-desc">{t.settingsAboutDesc}</span>
                <span className="about-version">{t.settingsAboutVersion} 0.1.0</span>
              </div>
            </div>
          </section>
        )}
      </main>
    </div>
  )
}
