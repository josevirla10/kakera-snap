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
  const { t } = useLanguage()
  const { captureFullscreen, captureRegion, saveToFile, copyToClipboard } = useCapture(t)
  useTheme()
  const { tabs, activeTabId, isCapturing, isSaving, statusMessage, addTab, setStatus } = useEditorStore()
  const activeTab = tabs.find((tab) => tab.id === activeTabId) ?? null
  const stageRef = useRef<Konva.Stage>(null)
  const [showWindowPicker, setShowWindowPicker] = useState(false)
  const [showNewCanvas, setShowNewCanvas] = useState(false)
  const [showFilters, setShowFilters] = useState(false)

  const flashStatus = (msg: string) => {
    setStatus(msg)
    setTimeout(() => setStatus(null), 2000)
  }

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
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'n') {
        e.preventDefault()
        setShowNewCanvas(true)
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

  const handleSave = async () => {
    const dataUrl = await getExportDataUrl()
    if (dataUrl) saveToFile(dataUrl)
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
        onNew={() => setShowNewCanvas(true)}
        onCapture={captureFullscreen}
        onCaptureRegion={captureRegion}
        onCaptureWindow={() => setShowWindowPicker(true)}
        onSave={handleSave}
        onCopy={handleCopy}
        onPaste={handlePaste}
        onEffects={() => setShowFilters(true)}
        onWatermark={handleInsertWatermark}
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
              onSave={handleSave}
            />
          ) : (
            <div className="empty-state">
              <div className="empty-icon">◈</div>
              <p>
                {t.emptyStateHint} <strong>{t.emptyStateAction}</strong> {t.emptyStateSuffix}
              </p>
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

      {showFilters && activeTab && (
        <FiltersModal tabId={activeTab.id} onClose={() => setShowFilters(false)} />
      )}
    </div>
  )
}

export default App
