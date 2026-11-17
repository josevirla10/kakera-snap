import { useEffect, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { open } from '@tauri-apps/plugin-dialog'
import { useLanguage } from '../../context/LanguageContext'
import { useSettingsStore } from '../../store/settingsStore'
import { buildFileName, DEFAULT_FILENAME_PATTERN } from '../../lib/filename'

/** Ctrl+S target folder and the automatic file-name pattern. */
export function QuickSaveSettings() {
  const { t } = useLanguage()
  const { saveFolder, setSaveFolder, filenamePattern, setFilenamePattern, exportFormat } = useSettingsStore()
  const [defaultFolder, setDefaultFolder] = useState('')

  useEffect(() => {
    invoke<string>('default_save_folder').then(setDefaultFolder).catch(() => {})
  }, [])

  const folder = saveFolder || defaultFolder

  const choose = async () => {
    const picked = await open({ directory: true, defaultPath: folder || undefined }).catch(() => null)
    if (typeof picked === 'string') setSaveFolder(picked)
  }

  return (
    <section className="settings-section">
      <h2 className="section-title">{t.settingsQuickSave}</h2>

      <div className="field">
        <label className="field-label">{t.settingsSaveFolder}</label>
        <div className="wm-row">
          <input className="wm-input" value={folder} readOnly title={folder} />
          <button className="wm-btn" onClick={choose}>{t.settingsChooseFolder}</button>
          <button className="wm-btn" onClick={() => folder && invoke('reveal_path', { path: folder }).catch(() => {})} disabled={!folder}>
            {t.settingsOpenFolder}
          </button>
        </div>
        {saveFolder && (
          <button className="link-btn" onClick={() => setSaveFolder(null)}>{t.settingsResetFolder}</button>
        )}
      </div>

      <div className="field">
        <label className="field-label">{t.settingsFilenamePattern}</label>
        <input
          className="wm-input"
          value={filenamePattern}
          placeholder={DEFAULT_FILENAME_PATTERN}
          onChange={(e) => setFilenamePattern(e.target.value)}
        />
        <span className="wm-hint">{t.settingsFilenameHint}</span>
        <span className="wm-hint">
          {t.settingsFilenamePreview} <code>{buildFileName(filenamePattern)}.{exportFormat}</code>
        </span>
      </div>
    </section>
  )
}
