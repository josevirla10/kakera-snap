import { useEffect, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { useLanguage } from '../../context/LanguageContext'
import {
  useSettingsStore, EXPORT_FORMATS,
  type ExportFormat, type MonitorSelection, type ToolbarStyle,
} from '../../store/settingsStore'
import type { Language } from '../../i18n'
import { WatermarkSettings } from './WatermarkSettings'
import './settings.css'

interface MonitorInfo {
  index: number
  name: string
  width: number
  height: number
  is_primary: boolean
  scale: number
}

type TabId = 'general' | 'export' | 'watermark' | 'shortcuts' | 'about'

const TAB_STORAGE_KEY = 'kakera-snap-settings-tab'
const TAB_IDS: TabId[] = ['general', 'export', 'watermark', 'shortcuts', 'about']

const TAB_ICONS: Record<TabId, React.ReactNode> = {
  general: <><circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1"/></>,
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

export function Settings() {
  const { t, lang, setLang, availableLanguages } = useLanguage()
  const {
    monitorSelection, setMonitorSelection,
    hideOnCapture, setHideOnCapture,
    focusAfterCapture, setFocusAfterCapture,
    exportFormat, setExportFormat, jpegQuality, setJpegQuality,
    toolbarStyle, setToolbarStyle,
  } = useSettingsStore()
  const [monitors, setMonitors] = useState<MonitorInfo[]>([])
  const [tab, setTab] = useState<TabId>(readSavedTab)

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
    export: t.settingsExportSection,
    watermark: t.settingsWatermarkSection,
    shortcuts: t.settingsShortcutsSection,
    about: t.settingsAboutSection,
  }

  const es = lang === 'es'
  const shortcutGroups: { title: string; rows: { desc: string; keys: string[] }[] }[] = [
    {
      title: t.settingsShortcutsCapture,
      rows: [
        { desc: t.captureScreen, keys: ['Print Screen'] },
        { desc: t.shortcutActiveWindow, keys: ['Alt', 'Print Screen'] },
        { desc: t.captureRegion, keys: ['Ctrl', 'Print Screen'] },
      ],
    },
    {
      title: t.settingsShortcutsEditor,
      rows: [
        { desc: t.newCanvas, keys: ['Ctrl', 'N'] },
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
                <div className="radio-group">
                  <label className="radio-option">
                    <input type="radio" name="monitor" checked={monitorSelection.type === 'primary'} onChange={() => setMonitorType('primary')} />
                    <span>{t.settingsMonitorPrimary}</span>
                  </label>
                  <label className="radio-option">
                    <input type="radio" name="monitor" checked={monitorSelection.type === 'all'} onChange={() => setMonitorType('all')} />
                    <span>{t.settingsMonitorAll}</span>
                  </label>
                  {monitors.map((m) => (
                    <label key={m.index} className="radio-option">
                      <input
                        type="radio" name="monitor"
                        checked={monitorSelection.type === 'index' && monitorSelection.index === m.index}
                        onChange={() => setMonitorType('index', m.index)}
                      />
                      <span>
                        {m.name || `Monitor ${m.index + 1}`}
                        <span className="monitor-meta">
                          {m.width}×{m.height}
                          {m.scale !== 1 && ` · ${m.scale}×`}
                          {m.is_primary && <span className="badge-primary"> {t.settingsMonitorPrimaryBadge}</span>}
                        </span>
                      </span>
                    </label>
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
                  <input type="checkbox" checked={focusAfterCapture} onChange={(e) => setFocusAfterCapture(e.target.checked)} />
                  <span>
                    {t.settingsFocusAfterCapture}
                    <span className="monitor-meta">{t.settingsFocusAfterCaptureHint}</span>
                  </span>
                </label>
              </div>
            </section>

            <section className="settings-section">
              <h2 className="section-title">{t.settingsAppearanceSection}</h2>
              <div className="field">
                <label className="field-label">{t.settingsToolbarStyle}</label>
                <div className="wm-segmented">
                  {([['text', t.toolbarStyleText], ['icons', t.toolbarStyleIcons], ['both', t.toolbarStyleBoth]] as [ToolbarStyle, string][]).map(([id, label]) => (
                    <button key={id} className={toolbarStyle === id ? 'active' : ''} onClick={() => setToolbarStyle(id)}>
                      {label}
                    </button>
                  ))}
                </div>
              </div>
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

        {tab === 'export' && (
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
        )}

        {tab === 'watermark' && <WatermarkSettings />}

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
