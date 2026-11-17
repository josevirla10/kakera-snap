import { useEffect } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { save } from '@tauri-apps/plugin-dialog'
import { listen } from '@tauri-apps/api/event'
import { getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow'
import { useEditorStore } from '../store/editorStore'
import { useSettingsStore, EXPORT_FORMATS, type ExportFormat } from '../store/settingsStore'
import type { Strings } from '../i18n'

type CaptureType = 'fullscreen' | 'region' | 'window'

const FORMAT_EXTENSIONS: Record<ExportFormat, string[]> = {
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

async function addTabFromUrl(
  dataUrl: string,
  addTab: ReturnType<typeof useEditorStore.getState>['addTab'],
  captureType: CaptureType = 'fullscreen',
) {
  const img = await loadImage(dataUrl)
  addTab(
    { dataUrl, width: img.naturalWidth, height: img.naturalHeight, capturedAt: new Date() },
    captureType,
  )
}

/** Captures the monitor(s) chosen in Settings and returns one data URL per tab. */
async function captureMonitors(): Promise<string[]> {
  const { monitorSelection } = useSettingsStore.getState()
  if (monitorSelection.type === 'all') return invoke<string[]>('capture_all_monitors')
  if (monitorSelection.type === 'index') {
    return [await invoke<string>('capture_monitor', { index: monitorSelection.index })]
  }
  return [await invoke<string>('capture_fullscreen')]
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

// Region captures finish asynchronously via the 'region-captured' event,
// so remember across that gap whether we hid the window.
let regionHidByUs = false

export function useCapture(t: Strings) {
  const { addTab, setCapturing, setSaving, setStatus } = useEditorStore()

  // Listen for region-captured event (emitted by Rust after overlay confirms)
  useEffect(() => {
    const unlistenPromise = listen<string>('region-captured', async (event) => {
      await addTabFromUrl(event.payload, addTab, 'region')
      await restoreMain(regionHidByUs).catch(() => {})
      regionHidByUs = false
      setCapturing(false)
    })
    return () => { unlistenPromise.then((fn) => fn()) }
  }, [addTab, setCapturing])

  const captureFullscreen = async () => {
    setCapturing(true)
    let hidByUs = false
    try {
      hidByUs = await hideMainIfEnabled()
      for (const dataUrl of await captureMonitors()) await addTabFromUrl(dataUrl, addTab)
    } catch (err) {
      console.error('Capture failed:', err)
      setStatus(`${t.captureFailed}: ${err}`)
    } finally {
      await restoreMain(hidByUs).catch(() => {})
      setCapturing(false)
    }
  }

  const captureRegion = async () => {
    setCapturing(true)
    try {
      regionHidByUs = await hideMainIfEnabled()
      await invoke('open_region_selector')
      // Restoring the window + setCapturing(false) happen when 'region-captured' fires
    } catch (err) {
      console.error('Region capture failed:', err)
      setStatus(`${t.captureFailed}: ${err}`)
      if (regionHidByUs) await getCurrentWebviewWindow().show().catch(() => {})
      regionHidByUs = false
      setCapturing(false)
    }
  }

  // Captures the window the user is on. Never hides the app first: if Kakera Snap
  // itself is the focused window, capturing it is exactly what was asked for.
  const captureActiveWindow = async () => {
    setCapturing(true)
    try {
      const dataUrl = await invoke<string | null>('capture_focused_window')
      if (dataUrl) {
        await addTabFromUrl(dataUrl, addTab, 'window')
      } else {
        // Nothing focused (e.g. the desktop): fall back to a fullscreen capture.
        for (const url of await captureMonitors()) await addTabFromUrl(url, addTab)
      }
    } catch (err) {
      console.error('Window capture failed:', err)
      setStatus(`${t.captureFailed}: ${err}`)
    } finally {
      await restoreMain(false).catch(() => {})
      setCapturing(false)
    }
  }

  // Global hotkeys registered in Rust: Print Screen → fullscreen,
  // Alt+Print Screen → active window, Ctrl+Print Screen → region.
  useEffect(() => {
    const subs = [
      listen('hotkey-fullscreen', () => { captureFullscreen() }),
      listen('hotkey-window', () => { captureActiveWindow() }),
      listen('hotkey-region', () => { captureRegion() }),
    ]
    return () => { subs.forEach((p) => p.then((fn) => fn())) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [addTab, setCapturing, setStatus, t])

  const saveToFile = async (dataUrl: string) => {
    setSaving(true)
    try {
      const { exportFormat, jpegQuality, setExportFormat } = useSettingsStore.getState()
      // Last-used format goes first so it's the dialog's default file type.
      const ordered = [exportFormat, ...EXPORT_FORMATS.filter((f) => f !== exportFormat)]
      const path = await save({
        filters: ordered.map((f) => ({ name: FORMAT_LABELS[f], extensions: FORMAT_EXTENSIONS[f] })),
        defaultPath: `${t.defaultFilename}-${Date.now()}.${FORMAT_EXTENSIONS[exportFormat][0]}`,
      })
      if (path) {
        await invoke('save_screenshot', { path, data: dataUrl, jpegQuality })
        const ext = path.split('.').pop()?.toLowerCase() ?? ''
        const used = EXPORT_FORMATS.find((f) => FORMAT_EXTENSIONS[f].includes(ext))
        if (used) setExportFormat(used)
        setStatus(t.savedSuccessfully)
        setTimeout(() => setStatus(null), 2000)
      }
    } catch (err) {
      console.error('Save failed:', err)
      setStatus(`${t.saveFailed}: ${err}`)
    } finally {
      setSaving(false)
    }
  }

  const copyToClipboard = async (dataUrl: string) => {
    try {
      await invoke('copy_to_clipboard', { data: dataUrl })
      setStatus(t.copiedToClipboard)
      setTimeout(() => setStatus(null), 2000)
    } catch (err) {
      console.error('Copy to clipboard failed:', err)
      setStatus(`${t.copyFailed}: ${err}`)
    }
  }

  return { captureFullscreen, captureRegion, saveToFile, copyToClipboard }
}
