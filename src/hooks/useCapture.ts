import { useEffect } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { save } from '@tauri-apps/plugin-dialog'
import { listen } from '@tauri-apps/api/event'
import { getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow'
import { useEditorStore } from '../store/editorStore'
import { useSettingsStore, EXPORT_FORMATS, RECORD_QUALITY_BPP, type ExportFormat } from '../store/settingsStore'
import { buildFileName } from '../lib/filename'
import { notify } from '../lib/notify'
import type { Strings } from '../i18n'

type CaptureType = 'fullscreen' | 'region' | 'window'

export const FORMAT_EXTENSIONS: Record<ExportFormat, string[]> = {
  png: ['png'], jpg: ['jpg', 'jpeg'], webp: ['webp'], bmp: ['bmp'], tiff: ['tiff', 'tif'], gif: ['gif'], pdf: ['pdf'],
}
const FORMAT_LABELS: Record<ExportFormat, string> = {
  png: 'PNG', jpg: 'JPEG', webp: 'WebP', bmp: 'BMP', tiff: 'TIFF', gif: 'GIF', pdf: 'PDF',
}

async function loadImage(dataUrl: string): Promise<HTMLImageElement> {
  const img = new Image()
  img.src = dataUrl
  return new Promise((resolve) => { img.onload = () => resolve(img) })
}

async function addTabFromUrl(dataUrl: string, captureType: CaptureType = 'fullscreen'): Promise<string> {
  const img = await loadImage(dataUrl)
  return useEditorStore.getState().addTab(
    { dataUrl, width: img.naturalWidth, height: img.naturalHeight, capturedAt: new Date() },
    captureType,
  )
}

/** Captures the monitor(s) chosen in Settings and returns one data URL per tab. */
async function captureMonitors(): Promise<string[]> {
  const { monitorSelection, includeCursor: cursor } = useSettingsStore.getState()
  if (monitorSelection.type === 'all') return invoke<string[]>('capture_all_monitors', { cursor })
  if (monitorSelection.type === 'index') {
    return [await invoke<string>('capture_monitor', { index: monitorSelection.index, cursor })]
  }
  return [await invoke<string>('capture_fullscreen', { cursor })]
}

/** Hides the main window (if enabled in Settings) and waits for it to disappear from screen. */
async function hideMainIfEnabled(): Promise<boolean> {
  if (!useSettingsStore.getState().hideOnCapture) return false
  const win = getCurrentWebviewWindow()
  if (!(await win.isVisible())) return false
  await win.hide()
  // Windows fades windows out (~200ms, longer on slow machines); capturing earlier leaves a translucent ghost.
  await new Promise((r) => setTimeout(r, 450))
  return true
}

/** The capture timer from Settings / the toolbar (0 = no wait). */
async function waitCaptureDelay() {
  const seconds = useSettingsStore.getState().captureDelay
  if (seconds > 0) await new Promise((r) => setTimeout(r, seconds * 1000))
}

/**
 * After a capture: bring the app to the front if enabled in Settings,
 * otherwise just undo our own hide so the window is where it was.
 */
async function restoreMain(hidByUs: boolean) {
  if (useSettingsStore.getState().focusAfterCapture) {
    await invoke('focus_main_window')
  } else if (hidByUs) {
    await getCurrentWebviewWindow().show()
  }
}

/**
 * Saves without a dialog, into the quick-save folder with the file-name pattern
 * and the default export format. Returns the saved path.
 */
export async function quickSaveDataUrl(dataUrl: string): Promise<string> {
  const { saveFolder, filenamePattern, exportFormat, jpegQuality } = useSettingsStore.getState()
  return invoke<string>('quick_save', {
    folder: saveFolder,
    baseName: buildFileName(filenamePattern),
    ext: FORMAT_EXTENSIONS[exportFormat][0],
    data: dataUrl,
    jpegQuality,
  })
}

// Region captures finish asynchronously via the 'region-captured' event,
// so remember across that gap whether we hid the window.
let regionHidByUs = false

export function useCapture(t: Strings) {
  const { setCapturing, setSaving, setStatus } = useEditorStore()

  const flash = (msg: string, ms = 2500) => {
    setStatus(msg)
    setTimeout(() => setStatus(null), ms)
  }

  /** "Copy after capture" / "Save after capture" from Settings, on the raw capture. */
  const afterCapture = async (dataUrls: string[]) => {
    const { copyAfterCapture, saveAfterCapture, notifyOnCapture, focusAfterCapture } = useSettingsStore.getState()
    // Only worth a toast when the app didn't come to the front to show the capture.
    if (notifyOnCapture && !focusAfterCapture && !saveAfterCapture) {
      notify(t.notifyCaptured, copyAfterCapture ? t.notifyCapturedCopied : t.notifyCapturedBody)
    }
    const last = dataUrls[dataUrls.length - 1]
    if (copyAfterCapture && last) {
      await invoke('copy_to_clipboard', { data: last }).catch((err) => flash(`${t.copyFailed}: ${err}`))
    }
    if (saveAfterCapture) {
      for (const url of dataUrls) {
        try {
          const path = await quickSaveDataUrl(url)
          // That tab's content is on disk now: closing it needn't ask.
          const { tabs, markSaved } = useEditorStore.getState()
          const tab = tabs.find((t) => t.screenshot.dataUrl === url && t.annotations.length === 0)
          if (tab) markSaved(tab.id)
          flash(`${t.savedTo} ${path}`, 4000)
          if (notifyOnCapture) notify(t.notifySaved, path)
        } catch (err) {
          flash(`${t.saveFailed}: ${err}`)
        }
      }
    }
  }

  // Listen for region-captured event (emitted by Rust after overlay confirms)
  useEffect(() => {
    const unlistenPromise = listen<string>('region-captured', async (event) => {
      await addTabFromUrl(event.payload, 'region')
      await restoreMain(regionHidByUs).catch(() => {})
      regionHidByUs = false
      setCapturing(false)
      await afterCapture([event.payload])
    })
    return () => { unlistenPromise.then((fn) => fn()) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [setCapturing, t])

  // Region overlay: "Copy" (clipboard only), "Save" (quick-save only) or cancelled.
  // No tab is opened; the window only comes back if it hid for the capture.
  useEffect(() => {
    const endWithoutTab = async () => {
      if (regionHidByUs) await getCurrentWebviewWindow().show().catch(() => {})
      regionHidByUs = false
      setCapturing(false)
    }
    const subs = [
      listen<string | null>('region-copied', async (event) => {
        await endWithoutTab()
        if (event.payload) { flash(`${t.copyFailed}: ${event.payload}`, 4000); return }
        flash(t.copiedToClipboard, 2000)
        if (useSettingsStore.getState().notifyOnCapture) notify(t.notifyCaptured, t.notifyCapturedCopied)
      }),
      listen<string>('region-save', async (event) => {
        await endWithoutTab()
        try {
          const path = await quickSaveDataUrl(event.payload)
          flash(`${t.savedTo} ${path}`, 4000)
          if (useSettingsStore.getState().notifyOnCapture) notify(t.notifySaved, path)
        } catch (err) {
          flash(`${t.saveFailed}: ${err}`, 4000)
        }
      }),
      listen('region-cancelled', () => { endWithoutTab() }),
      listen<string | null>('region-pinned', async (event) => {
        await endWithoutTab()
        if (event.payload) flash(`${t.pinFailed}: ${event.payload}`, 4000)
      }),
    ]
    return () => { subs.forEach((p) => p.then((fn) => fn())) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [setCapturing, t])

  const captureFullscreen = async () => {
    setCapturing(true)
    let hidByUs = false
    let urls: string[] = []
    try {
      hidByUs = await hideMainIfEnabled()
      await waitCaptureDelay()
      urls = await captureMonitors()
      for (const dataUrl of urls) await addTabFromUrl(dataUrl)
    } catch (err) {
      console.error('Capture failed:', err)
      setStatus(`${t.captureFailed}: ${err}`)
    } finally {
      await restoreMain(hidByUs).catch(() => {})
      setCapturing(false)
    }
    if (urls.length) await afterCapture(urls)
  }

  const captureRegion = async () => {
    setCapturing(true)
    try {
      regionHidByUs = await hideMainIfEnabled()
      await waitCaptureDelay()
      await invoke('open_region_selector', { cursor: useSettingsStore.getState().includeCursor })
      // Restoring the window + setCapturing(false) happen when 'region-captured' fires
    } catch (err) {
      console.error('Region capture failed:', err)
      setStatus(`${t.captureFailed}: ${err}`)
      if (regionHidByUs) await getCurrentWebviewWindow().show().catch(() => {})
      regionHidByUs = false
      setCapturing(false)
    }
  }

  /** Captures the same desktop rectangle as the last region selection (or asks for one). */
  const captureRepeatRegion = async () => {
    const rect = useSettingsStore.getState().lastRegion
    if (!rect) { captureRegion(); return }
    setCapturing(true)
    let hidByUs = false
    let url: string | null = null
    try {
      hidByUs = await hideMainIfEnabled()
      await waitCaptureDelay()
      url = await invoke<string>('capture_rect', { rect, cursor: useSettingsStore.getState().includeCursor })
      await addTabFromUrl(url, 'region')
    } catch (err) {
      setStatus(`${t.captureFailed}: ${err}`)
    } finally {
      await restoreMain(hidByUs).catch(() => {})
      setCapturing(false)
    }
    if (url) await afterCapture([url])
  }

  // Scroll capture, step 1: pick the area (region overlay in "scroll" mode).
  const captureScroll = async () => {
    setCapturing(true)
    try {
      regionHidByUs = await hideMainIfEnabled()
      await waitCaptureDelay()
      await invoke('open_region_selector', { cursor: false, mode: 'scroll' })
    } catch (err) {
      setStatus(`${t.captureFailed}: ${err}`)
      if (regionHidByUs) await getCurrentWebviewWindow().show().catch(() => {})
      regionHidByUs = false
      setCapturing(false)
    }
  }

  /** Screen color picker: a frozen overlay where a click copies the pixel's color. */
  const pickScreenColor = async () => {
    setCapturing(true)
    try {
      regionHidByUs = await hideMainIfEnabled()
      await invoke('open_region_selector', { cursor: false, mode: 'picker' })
    } catch (err) {
      setStatus(`${t.captureFailed}: ${err}`)
      if (regionHidByUs) await getCurrentWebviewWindow().show().catch(() => {})
      regionHidByUs = false
      setCapturing(false)
    }
  }

  useEffect(() => {
    const un = listen<{ color: string; copied: boolean }>('color-picked', async (event) => {
      if (regionHidByUs) await getCurrentWebviewWindow().show().catch(() => {})
      regionHidByUs = false
      setCapturing(false)
      const { color, copied } = event.payload
      // Also becomes the drawing color, ready to use in the editor.
      useEditorStore.getState().setActiveColor(color)
      flash(`${copied ? t.colorCopied : t.colorPicked} ${color}`, 4000)
      if (useSettingsStore.getState().notifyOnCapture) notify(copied ? t.colorCopied : t.colorPicked, color)
    })
    return () => { un.then((fn) => fn()) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [t])

  /** Records a desktop rectangle (physical pixels) with the settings' format/fps/cursor. */
  const beginRecording = async (rect: { x: number; y: number; w: number; h: number }) => {
    setCapturing(false)
    const {
      recordFolder, filenamePattern, recordFormat, recordFps, recordCursor, recordQuality, recordScale, recordAudio,
      recordMicDevice, recordMicVolume, recordSystemVolume, recordHardware,
    } = useSettingsStore.getState()
    try {
      await invoke('start_recording', {
        rect, format: recordFormat, fps: recordFps, cursor: recordCursor,
        folder: recordFolder, baseName: buildFileName(filenamePattern),
        quality: RECORD_QUALITY_BPP[recordQuality], scale: recordScale / 100,
        audio: recordFormat === 'gif' ? 'none' : recordAudio,
        micDevice: recordMicDevice, micVolume: recordMicVolume / 100, systemVolume: recordSystemVolume / 100,
        hardware: recordHardware,
      })
      useEditorStore.getState().setRecording(true)
    } catch (err) {
      flash(`${t.recordFailed}: ${err}`, 6000)
      if (regionHidByUs) await getCurrentWebviewWindow().show().catch(() => {})
      regionHidByUs = false
    }
  }

  /** Records a window picked from the list: brought to the front (restored if minimized) first. */
  const recordWindowById = async (id: number) => {
    if (await invoke<boolean>('is_recording').catch(() => false)) return
    setCapturing(true)
    try {
      const rect = await invoke<{ x: number; y: number; w: number; h: number }>('focus_window_for_recording', { id })
      regionHidByUs = await hideMainIfEnabled()
      await waitCaptureDelay()
      await beginRecording(rect)
    } catch (err) {
      flash(`${t.recordFailed}: ${err}`, 5000)
      if (regionHidByUs) await getCurrentWebviewWindow().show().catch(() => {})
      regionHidByUs = false
      setCapturing(false)
    }
  }

  /**
   * Starts a recording of a whole screen (`monitor`, or the one chosen in
   * Settings), all screens together, a window (click it) or a selection (drag)
   * — or stops the one running.
   */
  const startRecording = async (what: 'screen' | 'allScreens' | 'window' | 'region' = 'region', monitor?: number) => {
    if (await invoke<boolean>('is_recording').catch(() => false)) {
      await invoke('stop_recording', { discard: false }).catch((err) => flash(`${t.recordFailed}: ${err}`, 4000))
      return
    }
    setCapturing(true)
    try {
      regionHidByUs = await hideMainIfEnabled()
      await waitCaptureDelay()
      if (what === 'screen' || what === 'allScreens') {
        const monitors = await invoke<{ index: number; x: number; y: number; width: number; height: number; is_primary: boolean }[]>('get_monitors')
        if (!monitors.length) throw new Error('No monitor found')
        if (what === 'allScreens') {
          // Bounding box of every screen (gaps between screens of different sizes record black).
          const x = Math.min(...monitors.map((m) => m.x)), y = Math.min(...monitors.map((m) => m.y))
          const r = Math.max(...monitors.map((m) => m.x + m.width)), b = Math.max(...monitors.map((m) => m.y + m.height))
          await beginRecording({ x, y, w: r - x, h: b - y })
          return
        }
        const sel = useSettingsStore.getState().monitorSelection
        const wanted = monitor ?? (sel.type === 'index' ? sel.index : undefined)
        const m = (wanted !== undefined ? monitors.find((mo) => mo.index === wanted) : undefined)
          ?? monitors.find((mo) => mo.is_primary) ?? monitors[0]
        await beginRecording({ x: m.x, y: m.y, w: m.width, h: m.height })
        return
      }
      await invoke('open_region_selector', { cursor: false, mode: what === 'window' ? 'recordWindow' : 'record' })
    } catch (err) {
      setStatus(`${t.recordFailed}: ${err}`)
      if (regionHidByUs) await getCurrentWebviewWindow().show().catch(() => {})
      regionHidByUs = false
      setCapturing(false)
    }
  }

  // Recording finished (stopped from the control bar, the toolbar or the hotkey).
  useEffect(() => {
    const un = listen<{ path: string | null; discarded: boolean; error: string | null }>('recording-finished', async (event) => {
      useEditorStore.getState().setRecording(false)
      if (regionHidByUs) await getCurrentWebviewWindow().show().catch(() => {})
      regionHidByUs = false
      const { discarded, error } = event.payload
      let path = event.payload.path
      if (error) { flash(`${t.recordFailed}: ${error}`, 6000); return }
      if (discarded || !path) { flash(t.recordDiscarded, 2500); return }
      // "Ask where to save": move it from the quick-save folder to the chosen place.
      if (useSettingsStore.getState().recordAskPath) {
        const ext = path.split('.').pop() ?? 'mp4'
        const name = path.split(/[\\/]/).pop()
        const target = await save({ filters: [{ name: ext.toUpperCase(), extensions: [ext] }], defaultPath: name }).catch(() => null)
        if (target) {
          try {
            await invoke('move_file', { from: path, to: target })
            path = target
          } catch (err) {
            flash(`${t.saveFailed}: ${err}`, 5000)
          }
        }
      }
      flash(`${t.recordSaved} ${path}`, 6000)
      notify(t.recordSaved, path)
      if (useSettingsStore.getState().recordOpenFolder) invoke('reveal_path', { path }).catch(() => {})
    })
    return () => { un.then((fn) => fn()) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [t])

  // Step 2: the area was picked. Scroll mode: Rust scrolls and stitches. Record mode: start recording.
  useEffect(() => {
    const unlisten = listen<{ rect: { x: number; y: number; w: number; h: number }; mode: string }>('region-selected', async (event) => {
      const { rect, mode } = event.payload
      if (mode === 'record' || mode === 'recordWindow') {
        await beginRecording(rect)
        return
      }
      let url: string | null = null
      try {
        url = await invoke<string>('scroll_capture', { rect })
        await addTabFromUrl(url, 'region')
      } catch (err) {
        setStatus(`${t.captureFailed}: ${err}`)
      } finally {
        await restoreMain(regionHidByUs).catch(() => {})
        regionHidByUs = false
        setCapturing(false)
      }
      if (url) await afterCapture([url])
    })
    return () => { unlisten.then((fn) => fn()) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [setCapturing, t])

  // Captures the window the user is on. Never hides the app first: if Kakera Snap
  // itself is the focused window, capturing it is exactly what was asked for.
  // With a timer, the user can switch to another window during the wait.
  const captureActiveWindow = async () => {
    setCapturing(true)
    let urls: string[] = []
    try {
      await waitCaptureDelay()
      const dataUrl = await invoke<string | null>('capture_focused_window', { cursor: useSettingsStore.getState().includeCursor })
      if (dataUrl) {
        urls = [dataUrl]
        await addTabFromUrl(dataUrl, 'window')
      } else {
        // Nothing focused (e.g. the desktop): fall back to a fullscreen capture.
        urls = await captureMonitors()
        for (const url of urls) await addTabFromUrl(url)
      }
    } catch (err) {
      console.error('Window capture failed:', err)
      setStatus(`${t.captureFailed}: ${err}`)
    } finally {
      await restoreMain(false).catch(() => {})
      setCapturing(false)
    }
    if (urls.length) await afterCapture(urls)
  }

  // Global hotkeys (registered from Settings): each emits its own event.
  useEffect(() => {
    const subs = [
      listen('hotkey-fullscreen', () => { captureFullscreen() }),
      listen('hotkey-window', () => { captureActiveWindow() }),
      listen('hotkey-region', () => { captureRegion() }),
      listen('hotkey-repeatRegion', () => { captureRepeatRegion() }),
      listen('hotkey-record', () => { startRecording('region') }),
      listen('hotkey-colorPicker', () => { pickScreenColor() }),
    ]
    return () => { subs.forEach((p) => p.then((fn) => fn())) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [setCapturing, setStatus, t])

  /** "Save as…": always asks where and in which format. True if it was saved. */
  const saveToFile = async (dataUrl: string): Promise<boolean> => {
    setSaving(true)
    try {
      const { exportFormat, jpegQuality, setExportFormat } = useSettingsStore.getState()
      // Last-used format goes first so it's the dialog's default file type.
      const ordered = [exportFormat, ...EXPORT_FORMATS.filter((f) => f !== exportFormat)]
      const path = await save({
        filters: ordered.map((f) => ({ name: FORMAT_LABELS[f], extensions: FORMAT_EXTENSIONS[f] })),
        defaultPath: `${buildFileName(useSettingsStore.getState().filenamePattern)}.${FORMAT_EXTENSIONS[exportFormat][0]}`,
      })
      if (path) {
        await invoke('save_screenshot', { path, data: dataUrl, jpegQuality })
        const ext = path.split('.').pop()?.toLowerCase() ?? ''
        const used = EXPORT_FORMATS.find((f) => FORMAT_EXTENSIONS[f].includes(ext))
        if (used) setExportFormat(used)
        flash(t.savedSuccessfully, 2000)
        return true
      }
      return false
    } catch (err) {
      console.error('Save failed:', err)
      setStatus(`${t.saveFailed}: ${err}`)
      return false
    } finally {
      setSaving(false)
    }
  }

  /** Ctrl+S: straight into the quick-save folder, no dialog. True if it was saved. */
  const quickSave = async (dataUrl: string): Promise<boolean> => {
    setSaving(true)
    try {
      const path = await quickSaveDataUrl(dataUrl)
      flash(`${t.savedTo} ${path}`, 4000)
      return true
    } catch (err) {
      console.error('Quick save failed:', err)
      setStatus(`${t.saveFailed}: ${err}`)
      return false
    } finally {
      setSaving(false)
    }
  }

  const copyToClipboard = async (dataUrl: string) => {
    try {
      await invoke('copy_to_clipboard', { data: dataUrl })
      flash(t.copiedToClipboard, 2000)
    } catch (err) {
      console.error('Copy to clipboard failed:', err)
      setStatus(`${t.copyFailed}: ${err}`)
    }
  }

  return { pickScreenColor, startRecording, recordWindowById, captureFullscreen, captureRegion, captureRepeatRegion, captureActiveWindow, captureScroll, saveToFile, quickSave, copyToClipboard }
}
