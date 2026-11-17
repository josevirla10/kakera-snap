import { useEffect } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { save } from '@tauri-apps/plugin-dialog'
import { listen } from '@tauri-apps/api/event'
import { getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow'
import { useEditorStore } from '../store/editorStore'
import { useSettingsStore, EXPORT_FORMATS, type ExportFormat } from '../store/settingsStore'
import { buildFileName } from '../lib/filename'
import { notify } from '../lib/notify'
import type { Strings } from '../i18n'

type CaptureType = 'fullscreen' | 'region' | 'window'

export const FORMAT_EXTENSIONS: Record<ExportFormat, string[]> = {
  png: ['png'], jpg: ['jpg', 'jpeg'], webp: ['webp'], bmp: ['bmp'], tiff: ['tiff', 'tif'], gif: ['gif'],
}
const FORMAT_LABELS: Record<ExportFormat, string> = {
  png: 'PNG', jpg: 'JPEG', webp: 'WebP', bmp: 'BMP', tiff: 'TIFF', gif: 'GIF',
}

async function loadImage(dataUrl: string): Promise<HTMLImageElement> {
  const img = new Image()
  img.src = dataUrl
  return new Promise((resolve) => { img.onload = () => resolve(img) })
}

async function addTabFromUrl(dataUrl: string, captureType: CaptureType = 'fullscreen') {
  const img = await loadImage(dataUrl)
  useEditorStore.getState().addTab(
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

  // Step 2: Rust scrolls the area and stitches the frames.
  useEffect(() => {
    const unlisten = listen<{ x: number; y: number; w: number; h: number }>('region-selected', async (event) => {
      let url: string | null = null
      try {
        url = await invoke<string>('scroll_capture', { rect: event.payload })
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
    ]
    return () => { subs.forEach((p) => p.then((fn) => fn())) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [setCapturing, setStatus, t])

  /** "Save as…": always asks where and in which format. */
  const saveToFile = async (dataUrl: string) => {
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
      }
    } catch (err) {
      console.error('Save failed:', err)
      setStatus(`${t.saveFailed}: ${err}`)
    } finally {
      setSaving(false)
    }
  }

  /** Ctrl+S: straight into the quick-save folder, no dialog. */
  const quickSave = async (dataUrl: string) => {
    setSaving(true)
    try {
      const path = await quickSaveDataUrl(dataUrl)
      flash(`${t.savedTo} ${path}`, 4000)
    } catch (err) {
      console.error('Quick save failed:', err)
      setStatus(`${t.saveFailed}: ${err}`)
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

  return { captureFullscreen, captureRegion, captureActiveWindow, captureScroll, saveToFile, quickSave, copyToClipboard }
}
