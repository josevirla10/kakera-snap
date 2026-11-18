import { useEffect, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { open } from '@tauri-apps/plugin-dialog'
import { useLanguage } from '../../context/LanguageContext'
import { useSettingsStore, type RecordAudio, type RecordFormat, type RecordQuality } from '../../store/settingsStore'

/** Settings › Recording: output format, quality, size, frame rate and where it's saved. */
export function RecordingSettings() {
  const { t } = useLanguage()
  const {
    recordFormat, setRecordFormat, recordQuality, setRecordQuality, recordScale, setRecordScale,
    recordFps, setRecordFps, recordCursor, setRecordCursor, recordAskPath, setRecordAskPath,
    recordAudio, setRecordAudio, recordFolder, setRecordFolder, recordOpenFolder, setRecordOpenFolder,
  } = useSettingsStore()
  const [defaultFolder, setDefaultFolder] = useState('')
  useEffect(() => {
    invoke<string>('default_record_folder').then(setDefaultFolder).catch(() => {})
  }, [])
  const folder = recordFolder || defaultFolder
  const chooseFolder = async () => {
    const picked = await open({ directory: true, defaultPath: folder || undefined }).catch(() => null)
    if (typeof picked === 'string') setRecordFolder(picked)
  }
  const audios: [RecordAudio, string][] = [
    ['none', t.recAudioNone], ['system', t.recAudioSystem], ['mic', t.recAudioMic], ['both', t.recAudioBoth],
  ]

  const formats: [RecordFormat, string, string][] = [
    ['mp4', t.recFormatMp4, t.recFormatMp4Hint],
    ['hevc', t.recFormatHevc, t.recFormatHevcHint],
    ['gif', t.recFormatGif, t.recFormatGifHint],
  ]
  const qualities: [RecordQuality, string][] = [
    ['low', t.recQualityLow], ['medium', t.recQualityMedium], ['high', t.recQualityHigh], ['max', t.recQualityMax],
  ]
  const isGif = recordFormat === 'gif'

  return (
    <section className="settings-section">
      <h2 className="section-title">{t.settingsRecording}</h2>

      <div className="field">
        <label className="field-label">{t.recFormat}</label>
        {formats.map(([value, label, hint]) => (
          <label key={value} className="radio-option">
            <input type="radio" name="rec-format" checked={recordFormat === value} onChange={() => setRecordFormat(value)} />
            <span>
              {label}
              <span className="monitor-meta">{hint}</span>
            </span>
          </label>
        ))}
      </div>

      <div className="field">
        <label className="field-label">{t.recAudio}</label>
        <div className="wm-segmented">
          {audios.map(([value, label]) => (
            <button key={value} disabled={isGif} className={recordAudio === value && !isGif ? 'active' : ''} onClick={() => setRecordAudio(value)}>{label}</button>
          ))}
        </div>
        <span className="monitor-meta">{isGif ? t.recAudioGifHint : t.recAudioHint}</span>
      </div>

      {!isGif && (
        <div className="field">
          <label className="field-label">{t.recQuality}</label>
          <div className="wm-segmented">
            {qualities.map(([value, label]) => (
              <button key={value} className={recordQuality === value ? 'active' : ''} onClick={() => setRecordQuality(value)}>{label}</button>
            ))}
          </div>
          <span className="monitor-meta">{t.recQualityHint}</span>
        </div>
      )}

      <div className="field">
        <label className="field-label">{t.recResolution}</label>
        <div className="wm-segmented">
          {[100, 75, 50, 33].map((pct) => (
            <button key={pct} className={recordScale === pct ? 'active' : ''} onClick={() => setRecordScale(pct)}>{pct} %</button>
          ))}
        </div>
        <span className="monitor-meta">{isGif ? t.recResolutionGifHint : t.recResolutionHint}</span>
      </div>

      <div className="field">
        <label className="field-label">{t.recFps}</label>
        <div className="wm-segmented">
          {(isGif ? [5, 10, 15, 20] : [15, 24, 30, 60]).map((fps) => (
            <button key={fps} className={recordFps === fps ? 'active' : ''} onClick={() => setRecordFps(fps)}>{fps} fps</button>
          ))}
        </div>
      </div>

      <div className="field">
        <label className="field-label">{t.recFolder}</label>
        <div className="wm-row">
          <input className="wm-input" value={folder} readOnly title={folder} />
          <button className="wm-btn" onClick={chooseFolder}>{t.settingsChooseFolder}</button>
          <button className="wm-btn" onClick={() => folder && invoke('reveal_path', { path: folder }).catch(() => {})} disabled={!folder}>
            {t.settingsOpenFolder}
          </button>
        </div>
        {recordFolder && (
          <button className="link-btn" onClick={() => setRecordFolder(null)}>{t.settingsResetFolder}</button>
        )}
      </div>

      <div className="field">
        <label className="radio-option">
          <input type="checkbox" checked={recordOpenFolder} onChange={(e) => setRecordOpenFolder(e.target.checked)} />
          <span>{t.recOpenFolder}</span>
        </label>
        <label className="radio-option">
          <input type="checkbox" checked={recordCursor} onChange={(e) => setRecordCursor(e.target.checked)} />
          <span>{t.settingsRecordCursor}</span>
        </label>
        <label className="radio-option">
          <input type="checkbox" checked={recordAskPath} onChange={(e) => setRecordAskPath(e.target.checked)} />
          <span>
            {t.recAskPath}
            <span className="monitor-meta">{t.recAskPathHint}</span>
          </span>
        </label>
      </div>
    </section>
  )
}
