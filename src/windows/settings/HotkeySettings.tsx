import { useEffect, useRef, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { useLanguage } from '../../context/LanguageContext'
import { useSettingsStore } from '../../store/settingsStore'
import {
  DEFAULT_HOTKEYS, HOTKEY_ACTIONS, acceleratorKeys, eventToAccelerator, registerHotkeys,
  type HotkeyAction, type HotkeyConfig, type HotkeyResult,
} from '../../lib/hotkeys'

/** Capture hotkeys: record new combinations and see which ones actually registered. */
export function HotkeySettings() {
  const { t, lang } = useLanguage()
  const hotkeys = useSettingsStore((s) => s.hotkeys)
  const setHotkeys = useSettingsStore((s) => s.setHotkeys)
  const [results, setResults] = useState<Partial<Record<HotkeyAction, HotkeyResult>>>({})
  const [recording, setRecording] = useState<HotkeyAction | null>(null)
  const [hint, setHint] = useState<string | null>(null)
  const recordingRef = useRef<HotkeyAction | null>(null)
  recordingRef.current = recording

  // Leaving the tab mid-recording must not leave the hotkeys suspended.
  useEffect(() => () => {
    if (recordingRef.current) registerHotkeys(useSettingsStore.getState().hotkeys).catch(() => {})
  }, [])

  const apply = async (config: HotkeyConfig) => {
    setHotkeys(config)
    const res = await registerHotkeys(config).catch(() => [] as HotkeyResult[])
    setResults(Object.fromEntries(res.map((r) => [r.action, r])))
  }

  // Re-register on open to learn the current status of each hotkey.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { apply(useSettingsStore.getState().hotkeys) }, [])

  // While recording, hotkeys are suspended so pressing one doesn't trigger a capture.
  useEffect(() => {
    if (!recording) return
    invoke('suspend_hotkeys').catch(() => {})
    const finish = (accel: string | null) => {
      setRecording(null)
      setHint(null)
      const current = useSettingsStore.getState().hotkeys
      apply(accel === null ? current : { ...current, [recording]: accel })
    }
    const handle = (e: KeyboardEvent) => {
      e.preventDefault()
      e.stopPropagation()
      if (e.type === 'keydown' && e.code === 'Escape' && !e.ctrlKey && !e.altKey && !e.metaKey) { finish(null); return }
      // Windows only reports Print Screen on key-up; everything else is taken on key-down.
      if (e.type === 'keyup' && e.code !== 'PrintScreen') return
      const r = eventToAccelerator(e)
      if (r.kind === 'ok') finish(r.accelerator)
      else if (r.kind === 'needsModifier') setHint(t.hotkeyNeedsModifier)
    }
    window.addEventListener('keydown', handle, true)
    window.addEventListener('keyup', handle, true)
    return () => {
      window.removeEventListener('keydown', handle, true)
      window.removeEventListener('keyup', handle, true)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recording])

  const labels: Record<HotkeyAction, string> = {
    fullscreen: t.captureScreen,
    window: t.shortcutActiveWindow,
    region: t.captureRegion,
    repeatRegion: t.repeatRegion,
    record: t.recordToggle,
    colorPicker: t.colorPickerTool,
  }

  const status = (action: HotkeyAction) => {
    if (!hotkeys[action]) return { cls: 'off', text: t.hotkeyStatusOff }
    const r = results[action]
    if (!r) return { cls: 'off', text: '…' }
    if (r.ok) return { cls: 'ok', text: t.hotkeyStatusOk }
    return r.error === 'invalid'
      ? { cls: 'bad', text: t.hotkeyStatusInvalid }
      : { cls: 'bad', text: t.hotkeyStatusTaken }
  }

  return (
    <section className="settings-section">
      <h2 className="section-title">{t.settingsShortcutsCapture}</h2>
      <div className="shortcuts-list">
        {HOTKEY_ACTIONS.map((action) => {
          const st = status(action)
          const isRec = recording === action
          return (
            <div key={action} className={`shortcut-row hotkey-row${isRec ? ' recording' : ''}`}>
              <span className="shortcut-desc">{labels[action]}</span>
              <div className="hotkey-controls">
                {isRec ? (
                  <span className="hotkey-recording">{hint ?? t.hotkeyRecording}</span>
                ) : (
                  <>
                    <span className={`hotkey-status ${st.cls}`}>{st.text}</span>
                    <div className="shortcut-keys">
                      {acceleratorKeys(hotkeys[action], lang).map((k, i) => (
                        <span key={i} style={{ display: 'contents' }}>
                          {i > 0 && <span className="shortcut-plus">+</span>}
                          <kbd>{k}</kbd>
                        </span>
                      ))}
                    </div>
                  </>
                )}
                <button
                  className="wm-btn"
                  onClick={() => {
                    if (!isRec) { setRecording(action); return }
                    // Cancel: put the (suspended) hotkeys back.
                    setRecording(null)
                    setHint(null)
                    apply(useSettingsStore.getState().hotkeys)
                  }}
                >
                  {isRec ? '✕' : t.hotkeyChange}
                </button>
                {!isRec && hotkeys[action] && (
                  <button className="wm-btn" onClick={() => apply({ ...hotkeys, [action]: '' })} title={t.hotkeyClear}>
                    {t.hotkeyClear}
                  </button>
                )}
              </div>
            </div>
          )
        })}
      </div>
      <div className="wm-row">
        <button className="wm-btn" onClick={() => apply(DEFAULT_HOTKEYS)}>{t.hotkeyResetAll}</button>
        <span className="wm-hint">{t.hotkeysHint}</span>
      </div>
    </section>
  )
}
