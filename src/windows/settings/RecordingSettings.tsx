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
    recordMicDevice, setRecordMicDevice, recordMicVolume, setRecordMicVolume,
    recordSystemVolume, setRecordSystemVolume, recordHardware, setRecordHardware,
  } = useSettingsStore()
  const [mics, setMics] = useState<{ id: string; name: string; isDefault: boolean }[]>([])
  const [levels, setLevels] = useState<[number, number]>([0, 0])
  const [meterError, setMeterError] = useState<string | null>(null)
  // Closing Settings only hides the window: the meter (and the mic) must stop then too.
  const [visible, setVisible] = useState(document.visibilityState === 'visible')
  useEffect(() => {
    const on = () => setVisible(document.visibilityState === 'visible')
    document.addEventListener('visibilitychange', on)
    return () => document.removeEventListener('visibilitychange', on)
  }, [])
  const [encoder, setEncoder] = useState<{ name: string; hardware: boolean } | null | 'loading'>('loading')
  const [defaultFolder, setDefaultFolder] = useState('')
  useEffect(() => {
    invoke<string>('default_record_folder').then(setDefaultFolder).catch(() => {})
  }, [])
  const folder = recordFolder || defaultFolder
  const isGifFormat = recordFormat === 'gif'
  const usesMic = !isGifFormat && (recordAudio === 'mic' || recordAudio === 'both')
  const usesSystem = !isGifFormat && (recordAudio === 'system' || recordAudio === 'both')

  useEffect(() => {
    invoke<{ id: string; name: string; isDefault: boolean }[]>('list_audio_inputs').then(setMics).catch(() => setMics([]))
  }, [])

  // Live level meter while sound is on (stopped when leaving the tab).
  useEffect(() => {
    if ((!usesMic && !usesSystem) || !visible) { setLevels([0, 0]); setMeterError(null); invoke('stop_audio_meter').catch(() => {}); return }
    let alive = true
    setMeterError(null)
    invoke('start_audio_meter', {
      audio: recordAudio, micDevice: recordMicDevice,
      micVolume: recordMicVolume / 100, systemVolume: recordSystemVolume / 100,
    }).catch((err) => { if (alive) setMeterError(String(err)) })
    const id = window.setInterval(() => {
      invoke<[number, number]>('audio_meter_levels').then((l) => { if (alive) setLevels(l) }).catch(() => {})
    }, 80)
    return () => { alive = false; window.clearInterval(id); invoke('stop_audio_meter').catch(() => {}) }
  }, [usesMic, usesSystem, visible, recordAudio, recordMicDevice, recordMicVolume, recordSystemVolume])

  // Which encoder a recording would use with the current choices.
  useEffect(() => {
    if (isGifFormat) return
    setEncoder('loading')
    invoke<{ name: string; hardware: boolean } | null>('probe_video_encoder', { hevc: recordFormat === 'hevc', hardware: recordHardware })
      .then((e) => setEncoder(e ?? null))
      .catch(() => setEncoder(null))
  }, [recordFormat, recordHardware, isGifFormat])

  const meterBar = (v: number) => (
    <div className="rec-meter"><div className="rec-meter-fill" style={{ width: `${Math.min(100, v * 100)}%`, background: v >= 1 ? '#ef4444' : v > 0.7 ? '#eab308' : '#22c55e' }} /></div>
  )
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

        {usesMic && (
          <div className="rec-source">
            <label className="field-label">{t.recMicDevice}</label>
            <select className="wm-select" value={recordMicDevice ?? ''} onChange={(e) => setRecordMicDevice(e.target.value || null)}>
              <option value="">{t.recMicDefault}{mics.find((m) => m.isDefault) ? ` (${mics.find((m) => m.isDefault)!.name})` : ''}</option>
              {mics.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
            <div className="wm-slider">
              <div className="wm-slider-head"><span>{t.recMicVolume}</span><span>{recordMicVolume} %</span></div>
              <input type="range" min={0} max={200} step={5} value={recordMicVolume} onChange={(e) => setRecordMicVolume(Number(e.target.value))} />
            </div>
            {meterBar(levels[1])}
          </div>
        )}
        {usesSystem && (
          <div className="rec-source">
            <div className="wm-slider">
              <div className="wm-slider-head"><span>{t.recSystemVolume}</span><span>{recordSystemVolume} %</span></div>
              <input type="range" min={0} max={200} step={5} value={recordSystemVolume} onChange={(e) => setRecordSystemVolume(Number(e.target.value))} />
            </div>
            {meterBar(levels[0])}
          </div>
        )}
        {(usesMic || usesSystem) && <span className="monitor-meta">{meterError ? `${t.recMeterError}: ${meterError}` : t.recMeterHint}</span>}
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

      {!isGif && (
        <div className="field">
          <label className="field-label">{t.recEncoder}</label>
          <label className="radio-option">
            <input type="checkbox" checked={recordHardware} onChange={(e) => setRecordHardware(e.target.checked)} />
            <span>
              {t.recHardware}
              <span className="monitor-meta">{t.recHardwareHint}</span>
            </span>
          </label>
          <span className="monitor-meta">
            {encoder === 'loading' ? t.recEncoderDetecting
              : encoder ? `${t.recEncoderInUse} ${encoder.name} · ${encoder.hardware ? t.recEncoderGpu : t.recEncoderCpu}`
                : t.recEncoderUnknown}
          </span>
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
