import { useEffect, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { useLanguage } from '../../context/LanguageContext'
import { useSettingsStore, EXPORT_FORMATS, type ExportFormat, type MonitorSelection } from '../../store/settingsStore'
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

export function Settings() {
  const { t, lang, setLang, availableLanguages } = useLanguage()
  const {
    monitorSelection, setMonitorSelection,
    hideOnCapture, setHideOnCapture,
    focusAfterCapture, setFocusAfterCapture,
    exportFormat, setExportFormat, jpegQuality, setJpegQuality,
  } = useSettingsStore()
  const [monitors, setMonitors] = useState<MonitorInfo[]>([])

  useEffect(() => {
    invoke<MonitorInfo[]>('get_monitors')
      .then(setMonitors)
      .catch(console.error)
  }, [])

  const setMonitorType = (type: MonitorSelection['type'], index?: number) => {
    if (type === 'primary') setMonitorSelection({ type: 'primary' })
    else if (type === 'all') setMonitorSelection({ type: 'all' })
    else if (type === 'index' && index !== undefined) setMonitorSelection({ type: 'index', index })
  }

  return (
    <div className="settings-root">
      <div className="settings-header">
        <h1>{t.settingsTitle}</h1>
      </div>

      <div className="settings-body">

        {/* ── Capture ───────────────────────────────────── */}
        <section className="settings-section">
          <h2 className="section-title">{t.settingsCaptureSection}</h2>

          <div className="field">
            <label className="field-label">{t.settingsMonitorLabel}</label>
            <div className="radio-group">

              <label className="radio-option">
                <input
                  type="radio"
                  name="monitor"
                  checked={monitorSelection.type === 'primary'}
                  onChange={() => setMonitorType('primary')}
                />
                <span>{t.settingsMonitorPrimary}</span>
              </label>

              <label className="radio-option">
                <input
                  type="radio"
                  name="monitor"
                  checked={monitorSelection.type === 'all'}
                  onChange={() => setMonitorType('all')}
                />
                <span>{t.settingsMonitorAll}</span>
              </label>

              {monitors.map((m) => (
                <label key={m.index} className="radio-option">
                  <input
                    type="radio"
                    name="monitor"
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
              <input
                type="checkbox"
                checked={hideOnCapture}
                onChange={(e) => setHideOnCapture(e.target.checked)}
              />
              <span>
                {t.settingsHideOnCapture}
                <span className="monitor-meta">{t.settingsHideOnCaptureHint}</span>
              </span>
            </label>
            <label className="radio-option">
              <input
                type="checkbox"
                checked={focusAfterCapture}
                onChange={(e) => setFocusAfterCapture(e.target.checked)}
              />
              <span>
                {t.settingsFocusAfterCapture}
                <span className="monitor-meta">{t.settingsFocusAfterCaptureHint}</span>
              </span>
            </label>
          </div>
        </section>

        {/* ── Export ────────────────────────────────────── */}
        <section className="settings-section">
          <h2 className="section-title">{t.settingsExportSection}</h2>
          <div className="wm-row">
            <label className="field-label" style={{ flex: 1 }}>{t.settingsExportFormat}</label>
            <select
              className="wm-select" style={{ flex: '0 0 140px' }}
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

        <WatermarkSettings />

        {/* ── Shortcuts ─────────────────────────────────── */}
        <section className="settings-section">
          <h2 className="section-title">{t.settingsShortcutsSection}</h2>
          <div className="shortcuts-list">
            <div className="shortcut-row">
              <span className="shortcut-desc">{t.captureScreen}</span>
              <div className="shortcut-keys"><kbd>Print Screen</kbd></div>
            </div>
            <div className="shortcut-row">
              <span className="shortcut-desc">{t.shortcutActiveWindow}</span>
              <div className="shortcut-keys"><kbd>Alt</kbd><span className="shortcut-plus">+</span><kbd>Print Screen</kbd></div>
            </div>
            <div className="shortcut-row">
              <span className="shortcut-desc">{t.captureRegion}</span>
              <div className="shortcut-keys"><kbd>Ctrl</kbd><span className="shortcut-plus">+</span><kbd>Print Screen</kbd></div>
            </div>
            <div className="shortcut-row">
              <span className="shortcut-desc">{t.toolSelect} — {lang === 'es' ? 'Borrar anotación' : 'Delete annotation'}</span>
              <div className="shortcut-keys"><kbd>Delete</kbd></div>
            </div>
            <div className="shortcut-row">
              <span className="shortcut-desc">{lang === 'es' ? 'Deshacer' : 'Undo'}</span>
              <div className="shortcut-keys"><kbd>Ctrl</kbd><span className="shortcut-plus">+</span><kbd>Z</kbd></div>
            </div>
            <div className="shortcut-row">
              <span className="shortcut-desc">{lang === 'es' ? 'Rehacer' : 'Redo'}</span>
              <div className="shortcut-keys"><kbd>Ctrl</kbd><span className="shortcut-plus">+</span><kbd>Y</kbd></div>
            </div>
          </div>
        </section>

        {/* ── Language ──────────────────────────────────── */}
        <section className="settings-section">
          <h2 className="section-title">{t.settingsLanguageSection}</h2>
          <div className="field">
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
          </div>
        </section>

        {/* ── About ─────────────────────────────────────── */}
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

      </div>
    </div>
  )
}
