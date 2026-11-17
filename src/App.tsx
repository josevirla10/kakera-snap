import { useEffect, useRef, useState } from 'react'
import type Konva from 'konva'
import { invoke } from '@tauri-apps/api/core'
import { Toolbar } from './components/Toolbar'
import { TabBar } from './components/TabBar'
import { EditorCanvas } from './components/EditorCanvas'
import { ToolsSidebar } from './components/ToolsSidebar'
import { WindowPickerModal } from './components/WindowPickerModal'
import { NewCanvasModal } from './components/NewCanvasModal'
import { FiltersModal } from './components/FiltersModal'
import { HistoryModal } from './components/HistoryModal'
import { ResizeModal } from './components/ResizeModal'
import { BeautifyModal } from './components/BeautifyModal'
import { OcrModal } from './components/OcrModal'
import { open as openDialog, save as saveDialog } from '@tauri-apps/plugin-dialog'
import { getCurrentWebview } from '@tauri-apps/api/webview'
import { registerHotkeys, formatAccelerator } from './lib/hotkeys'
import { PROJECT_EXTENSION, parseProject, tabToProject } from './lib/project'
import { buildFileName } from './lib/filename'
import { useHistorySync } from './hooks/useHistorySync'
import { useSettingsStore } from './store/settingsStore'
import {
  applyWatermarkToDataUrl, drawWatermark, isWatermarkConfigured,
  loadWatermarkImage, renderStamp, stampCenter,
} from './lib/watermark'
import { useCapture } from './hooks/useCapture'
import { useTheme } from './hooks/useTheme'
import { useEditorStore } from './store/editorStore'
import { useLanguage } from './context/LanguageContext'
import './App.css'

function App() {
  const { t, lang } = useLanguage()
  const { captureFullscreen, captureRegion, captureScroll, saveToFile, quickSave, copyToClipboard } = useCapture(t)
  useTheme()
  useHistorySync()
  const { tabs, activeTabId, isCapturing, isSaving, statusMessage, addTab, setStatus } = useEditorStore()
  const activeTab = tabs.find((tab) => tab.id === activeTabId) ?? null
  const stageRef = useRef<Konva.Stage>(null)
  const [showWindowPicker, setShowWindowPicker] = useState(false)
  const [showNewCanvas, setShowNewCanvas] = useState(false)
  const [showFilters, setShowFilters] = useState(false)
  const [showHistory, setShowHistory] = useState(false)
  const [showResize, setShowResize] = useState(false)
  const [showBeautify, setShowBeautify] = useState(false)
  const [ocrImage, setOcrImage] = useState<string | null>(null)

  // OCR requests from the editor (crop selection) carry the region as a data URL.
  useEffect(() => {
    const onOcr = (e: Event) => setOcrImage((e as CustomEvent<string>).detail)
    window.addEventListener('kakera-ocr', onOcr)
    return () => window.removeEventListener('kakera-ocr', onOcr)
  }, [])

  const flashStatus = (msg: string, ms = 2000) => {
    setStatus(msg)
    setTimeout(() => setStatus(null), ms)
  }

  // Register the user's capture hotkeys once, and warn about any another app owns.
  useEffect(() => {
    registerHotkeys(useSettingsStore.getState().hotkeys).then((results) => {
      const taken = results.filter((r) => !r.ok)
      if (taken.length) {
        const keys = taken.map((r) => formatAccelerator(r.accelerator, lang)).join(', ')
        flashStatus(`${t.hotkeysTakenWarning} ${keys}`, 8000)
      }
    }).catch(() => {})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  /** Opens an image file (any common format) or a .ksnap project in a new tab. */
  const openPath = async (path: string) => {
    const name = path.split(/[\\/]/).pop() ?? path
    try {
      if (name.toLowerCase().endsWith(`.${PROJECT_EXTENSION}`)) {
        const project = parseProject(await invoke<string>('read_text_file', { path }))
        addTab(project.screenshot, project.captureType, {
          title: project.title ?? name.replace(/\.[^.]+$/, ''), annotations: project.annotations,
        })
        return
      }
      const dataUrl = await invoke<string>('read_image_file', { path })
      const img = new window.Image()
      img.onload = () => addTab(
        { dataUrl, width: img.naturalWidth, height: img.naturalHeight, capturedAt: new Date() },
        'file', { title: name },
      )
      img.src = dataUrl
    } catch (err) {
      flashStatus(`${t.openFailed}: ${err}`, 4000)
    }
  }

  const handleOpen = async () => {
    const picked = await openDialog({
      multiple: true,
      filters: [
        { name: t.openFileFilter, extensions: ['png', 'jpg', 'jpeg', 'webp', 'bmp', 'gif', 'tif', 'tiff', 'ico', PROJECT_EXTENSION] },
      ],
    }).catch(() => null)
    const paths = Array.isArray(picked) ? picked : picked ? [picked] : []
    for (const path of paths) await openPath(path)
  }

  // Drag & drop files onto the window.
  useEffect(() => {
    const unlisten = getCurrentWebview().onDragDropEvent((event) => {
      if (event.payload.type === 'drop') event.payload.paths.forEach((p) => { openPath(p) })
    })
    return () => { unlisten.then((fn) => fn()) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [t])

  /** Opens the clipboard image as a new tab (used when no tab is open). */
  const pasteAsNewTab = async () => {
    let dataUrl: string | null
    try {
      dataUrl = await invoke<string | null>('read_clipboard_image')
    } catch (err) {
      flashStatus(`${t.pasteFailed}: ${err}`)
      return
    }
    if (!dataUrl) { flashStatus(t.clipboardNoImage); return }
    const img = new window.Image()
    img.onload = () => {
      addTab({ dataUrl: dataUrl as string, width: img.naturalWidth, height: img.naturalHeight, capturedAt: new Date() }, 'blank')
    }
    img.src = dataUrl
  }

  // Toolbar "Paste": same as Ctrl+V. With a tab open, EditorCanvas pastes into it.
  const handlePaste = () => {
    if (activeTab) window.dispatchEvent(new CustomEvent('kakera-paste'))
    else pasteAsNewTab()
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey
      const key = e.key.toLowerCase()
      if (mod && key === 'n') {
        e.preventDefault()
        setShowNewCanvas(true)
      }
      if (mod && key === 'o') {
        e.preventDefault()
        handleOpen()
      }
      // Ctrl+S quick-saves to the configured folder; Ctrl+Shift+S asks where.
      if (mod && key === 's' && activeTab) {
        e.preventDefault()
        if (e.shiftKey) handleSaveAs()
        else handleQuickSave()
      }
      // Paste with no tab open: EditorCanvas handles paste when a tab is active.
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'v' && !activeTab) {
        const tag = (document.activeElement as HTMLElement)?.tagName
        if (tag === 'INPUT' || tag === 'TEXTAREA') return
        e.preventDefault()
        pasteAsNewTab()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, addTab, t])

  /** Image as it will be saved/copied: stage render, plus the auto watermark if enabled. */
  const getExportDataUrl = async (): Promise<string | undefined> => {
    const base = await withoutSelection(getStageDataUrl)
    const { watermark } = useSettingsStore.getState()
    if (!base || !watermark.autoOnExport || !isWatermarkConfigured(watermark)) return base
    try {
      return await applyWatermarkToDataUrl(base, watermark)
    } catch (err) {
      flashStatus(`${t.saveFailed}: ${err}`)
      return undefined
    }
  }

  /**
   * Runs `fn` with nothing selected, so the selection glow and resize/rotate
   * handles (drawn on the stage itself) don't end up in the exported image.
   * The selection is restored afterwards.
   */
  const withoutSelection = async <T,>(fn: () => T): Promise<T> => {
    const { selectedId, setSelectedId } = useEditorStore.getState()
    if (!selectedId) return fn()
    setSelectedId(null)
    // Two frames: React commits the deselection, react-konva updates the nodes.
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
    try {
      return fn()
    } finally {
      setSelectedId(selectedId)
    }
  }

  const getStageDataUrl = (): string | undefined => {
    if (!activeTab) return undefined
    if (!stageRef.current) return activeTab.screenshot.dataUrl
    // The stage fills the editor panel and is panned/zoomed, so export only the
    // image's rectangle (in screen coords) and undo the zoom via pixelRatio to
    // get exactly the native screenshot resolution, whatever the current view.
    const stage = stageRef.current
    const scale = stage.scaleX()
    // Editor-only overlays (crop mask) are hidden just for the export.
    const uiOnly = stage.find('.ui-only').filter((n) => n.visible())
    uiOnly.forEach((n) => n.visible(false))
    try {
      return stage.toDataURL({
        x: stage.x(),
        y: stage.y(),
        width: activeTab.screenshot.width * scale,
        height: activeTab.screenshot.height * scale,
        pixelRatio: 1 / scale,
      })
    } finally {
      uiOnly.forEach((n) => n.visible(true))
    }
  }

  const handleSaveAs = async () => {
    const dataUrl = await getExportDataUrl()
    if (dataUrl) saveToFile(dataUrl)
  }

  const handleQuickSave = async () => {
    const dataUrl = await getExportDataUrl()
    if (dataUrl) quickSave(dataUrl)
  }

  /** Saves the tab as an editable .ksnap project (image + annotations). */
  const handleSaveProject = async () => {
    if (!activeTab) return
    const path = await saveDialog({
      filters: [{ name: t.projectFilter, extensions: [PROJECT_EXTENSION] }],
      defaultPath: `${activeTab.title?.replace(/\.[^.]+$/, '') ?? buildFileName(useSettingsStore.getState().filenamePattern)}.${PROJECT_EXTENSION}`,
    }).catch(() => null)
    if (!path) return
    try {
      await invoke('write_text_file', { path, contents: tabToProject(activeTab) })
      flashStatus(`${t.savedTo} ${path}`, 4000)
    } catch (err) {
      flashStatus(`${t.saveFailed}: ${err}`, 4000)
    }
  }

  const handleCopy = async () => {
    const dataUrl = await getExportDataUrl()
    if (dataUrl) copyToClipboard(dataUrl)
  }

  /** Adds the configured watermark to the canvas as a movable/resizable image element. */
  const handleInsertWatermark = async () => {
    if (!activeTab) return
    const cfg = useSettingsStore.getState().watermark
    if (!isWatermarkConfigured(cfg)) {
      flashStatus(t.wmNotConfigured)
      invoke('open_settings').catch(() => {})
      return
    }
    const { width: W, height: H } = activeTab.screenshot
    const img = await loadWatermarkImage(cfg).catch(() => null)
    const id = crypto.randomUUID()
    if (cfg.position === 'tile') {
      // A tiled mark is one canvas-sized layer with the rotation baked in.
      const layer = document.createElement('canvas')
      layer.width = W
      layer.height = H
      drawWatermark(layer.getContext('2d')!, W, H, cfg, img)
      useEditorStore.getState().addAnnotation(activeTab.id, {
        id, type: 'image', imageData: layer.toDataURL('image/png'), x: 0, y: 0, width: W, height: H,
      })
    } else {
      // A single mark keeps its rotation as an editable property.
      const stamp = renderStamp(cfg, W, H, img)
      if (!stamp) return
      const c = stampCenter(cfg, W, H, stamp.width, stamp.height)
      useEditorStore.getState().addAnnotation(activeTab.id, {
        id, type: 'image', imageData: stamp.toDataURL('image/png'),
        x: c.x - stamp.width / 2, y: c.y - stamp.height / 2,
        width: stamp.width, height: stamp.height, rotation: cfg.rotation,
      })
    }
    useEditorStore.getState().setActiveTool('select')
  }

  return (
    <div className="app">
      <Toolbar
        actions={{
          onNew: () => setShowNewCanvas(true),
          onOpen: handleOpen,
          onHistory: () => setShowHistory(true),
          onCapture: captureFullscreen,
          onCaptureRegion: captureRegion,
          onCaptureWindow: () => setShowWindowPicker(true),
          onCaptureScroll: captureScroll,
          onQuickSave: handleQuickSave,
          onSaveAs: handleSaveAs,
          onSaveProject: handleSaveProject,
          onCopy: handleCopy,
          onPaste: handlePaste,
          onUndo: () => { if (activeTab) useEditorStore.getState().undo(activeTab.id) },
          onRedo: () => { if (activeTab) useEditorStore.getState().redo(activeTab.id) },
          canUndo: !!activeTab && activeTab.history.length > 0,
          canRedo: !!activeTab && activeTab.future.length > 0,
          imageMenu: [
            { label: t.effects, onClick: () => setShowFilters(true) },
            { label: t.resizeTitle, onClick: () => setShowResize(true) },
            { label: t.beautifyTitle, onClick: () => setShowBeautify(true) },
            { label: t.insertWatermark, onClick: handleInsertWatermark },
            { label: t.ocrMenu, onClick: () => activeTab && setOcrImage(activeTab.screenshot.dataUrl) },
          ],
        }}
        isCapturing={isCapturing}
        isSaving={isSaving}
        hasScreenshot={!!activeTab}
        statusMessage={statusMessage}
      />
      <TabBar />
      <div className="workspace">
        {activeTab && <ToolsSidebar />}
        <main className="editor-area">
          {activeTab ? (
            <EditorCanvas
              key={activeTab.id}
              tabId={activeTab.id}
              dataUrl={activeTab.screenshot.dataUrl}
              annotations={activeTab.annotations}
              stageRef={stageRef}
              onCopy={handleCopy}
              onSave={handleSaveAs}
            />
          ) : (
            <div className="empty-state">
              <div className="empty-icon">◈</div>
              <p>
                {t.emptyStateHint} <strong>{t.emptyStateAction}</strong> {t.emptyStateSuffix}
              </p>
              <p className="empty-sub">{t.emptyStateDrop}</p>
              <div className="empty-actions">
                <button className="btn" onClick={handleOpen}>{t.openFile}</button>
                <button className="btn" onClick={() => setShowHistory(true)}>{t.historyButton}</button>
              </div>
            </div>
          )}
        </main>
      </div>

      {showWindowPicker && (
        <WindowPickerModal onClose={() => setShowWindowPicker(false)} />
      )}

      {showNewCanvas && (
        <NewCanvasModal onClose={() => setShowNewCanvas(false)} />
      )}

      {showHistory && <HistoryModal onClose={() => setShowHistory(false)} />}

      {ocrImage && <OcrModal dataUrl={ocrImage} onClose={() => setOcrImage(null)} />}

      {showResize && activeTab && <ResizeModal tabId={activeTab.id} onClose={() => setShowResize(false)} />}

      {showBeautify && activeTab && <BeautifyModal tabId={activeTab.id} onClose={() => setShowBeautify(false)} />}

      {showFilters && activeTab && (
        <FiltersModal tabId={activeTab.id} onClose={() => setShowFilters(false)} />
      )}
    </div>
  )
}

export default App
