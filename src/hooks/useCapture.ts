import { useEffect } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { save } from '@tauri-apps/plugin-dialog'
import { listen } from '@tauri-apps/api/event'
import { getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow'
import { useEditorStore } from '../store/editorStore'
import { useSettingsStore } from '../store/settingsStore'
import type { Strings } from '../i18n'

async function loadImage(dataUrl: string): Promise<HTMLImageElement> {
  const img = new Image()
  img.src = dataUrl
  return new Promise((resolve) => { img.onload = () => resolve(img) })
}

async function addTabFromUrl(
  dataUrl: string,
  addTab: ReturnType<typeof useEditorStore.getState>['addTab'],
) {
  const img = await loadImage(dataUrl)
  addTab(
    { dataUrl, width: img.naturalWidth, height: img.naturalHeight, capturedAt: new Date() },
    'fullscreen',
  )
}

export function useCapture(t: Strings) {
  const { addTab, setCapturing, setSaving, setStatus } = useEditorStore()

  // Listen for region-captured event (emitted by Rust after overlay confirms)
  useEffect(() => {
    const unlistenPromise = listen<string>('region-captured', async (event) => {
      const img = await loadImage(event.payload)
      addTab(
        { dataUrl: event.payload, width: img.naturalWidth, height: img.naturalHeight, capturedAt: new Date() },
        'region',
      )
      setCapturing(false)
    })
    return () => { unlistenPromise.then((fn) => fn()) }
  }, [addTab, setCapturing])

  // PrintScreen hotkey → fullscreen capture (hide app, capture, show app)
  useEffect(() => {
    const unlistenPromise = listen('hotkey-fullscreen', async () => {
      setCapturing(true)
      const win = getCurrentWebviewWindow()
      await win.hide()
      await new Promise((r) => setTimeout(r, 150))
      try {
        const { monitorSelection } = useSettingsStore.getState()
        if (monitorSelection.type === 'all') {
          const dataUrls = await invoke<string[]>('capture_all_monitors')
          for (const dataUrl of dataUrls) await addTabFromUrl(dataUrl, addTab)
        } else if (monitorSelection.type === 'index') {
          const dataUrl = await invoke<string>('capture_monitor', { index: monitorSelection.index })
          await addTabFromUrl(dataUrl, addTab)
        } else {
          const dataUrl = await invoke<string>('capture_fullscreen')
          await addTabFromUrl(dataUrl, addTab)
        }
      } catch (err) {
        setStatus(`${t.captureFailed}: ${err}`)
      } finally {
        await win.show()
        await win.setFocus()
        setCapturing(false)
      }
    })
    return () => { unlistenPromise.then((fn) => fn()) }
  }, [addTab, setCapturing, setStatus, t])

  // Alt+PrintScreen hotkey → region capture
  useEffect(() => {
    const unlistenPromise = listen('hotkey-region', async () => {
      setCapturing(true)
      try {
        const win = getCurrentWebviewWindow()
        await win.hide()
        await new Promise((r) => setTimeout(r, 150))
        await invoke('open_region_selector')
        // setCapturing(false) is called when 'region-captured' fires
      } catch (err) {
        setStatus(`${t.captureFailed}: ${err}`)
        const win = getCurrentWebviewWindow()
        await win.show().catch(() => {})
        setCapturing(false)
      }
    })
    return () => { unlistenPromise.then((fn) => fn()) }
  }, [setCapturing, setStatus, t])

  const captureFullscreen = async () => {
    setCapturing(true)
    try {
      const { monitorSelection } = useSettingsStore.getState()

      if (monitorSelection.type === 'all') {
        const dataUrls = await invoke<string[]>('capture_all_monitors')
        for (const dataUrl of dataUrls) {
          await addTabFromUrl(dataUrl, addTab)
        }
      } else if (monitorSelection.type === 'index') {
        const dataUrl = await invoke<string>('capture_monitor', { index: monitorSelection.index })
        await addTabFromUrl(dataUrl, addTab)
      } else {
        const dataUrl = await invoke<string>('capture_fullscreen')
        await addTabFromUrl(dataUrl, addTab)
      }
    } catch (err) {
      console.error('Capture failed:', err)
      setStatus(`${t.captureFailed}: ${err}`)
    } finally {
      setCapturing(false)
    }
  }

  const captureRegion = async () => {
    setCapturing(true)
    try {
      const win = getCurrentWebviewWindow()
      await win.hide()
      await new Promise((r) => setTimeout(r, 150))
      await invoke('open_region_selector')
      // setCapturing(false) is called when 'region-captured' fires
    } catch (err) {
      console.error('Region capture failed:', err)
      setStatus(`${t.captureFailed}: ${err}`)
      const win = getCurrentWebviewWindow()
      await win.show().catch(() => {})
      setCapturing(false)
    }
  }

  const saveToFile = async (dataUrl: string) => {
    setSaving(true)
    try {
      const path = await save({
        filters: [{ name: t.pngImageFilter, extensions: ['png'] }],
        defaultPath: `${t.defaultFilename}-${Date.now()}.png`,
      })
      if (path) {
        await invoke('save_screenshot', { path, data: dataUrl })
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
