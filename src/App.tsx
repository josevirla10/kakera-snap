import { useEffect, useRef, useState } from 'react'
import type Konva from 'konva'
import { invoke } from '@tauri-apps/api/core'
import { Toolbar } from './components/Toolbar'
import { TabBar } from './components/TabBar'
import { EditorCanvas } from './components/EditorCanvas'
import { ToolsSidebar } from './components/ToolsSidebar'
import { WindowPickerModal } from './components/WindowPickerModal'
import { NewCanvasModal } from './components/NewCanvasModal'
import { useCapture } from './hooks/useCapture'
import { useEditorStore } from './store/editorStore'
import { useLanguage } from './context/LanguageContext'
import './App.css'

function App() {
  const { t } = useLanguage()
  const { captureFullscreen, captureRegion, saveToFile, copyToClipboard } = useCapture(t)
  const { tabs, activeTabId, isCapturing, isSaving, statusMessage, addTab, setStatus } = useEditorStore()
  const activeTab = tabs.find((tab) => tab.id === activeTabId) ?? null
  const stageRef = useRef<Konva.Stage>(null)
  const [showWindowPicker, setShowWindowPicker] = useState(false)
  const [showNewCanvas, setShowNewCanvas] = useState(false)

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

  const getExportDataUrl = (): string | undefined => {
    if (!activeTab) return undefined
    if (!stageRef.current) return activeTab.screenshot.dataUrl
    // The stage fills the editor panel and is panned/zoomed, so export only the
    // image's rectangle (in screen coords) and undo the zoom via pixelRatio to
    // get exactly the native screenshot resolution, whatever the current view.
    const stage = stageRef.current
    const scale = stage.scaleX()
    return stage.toDataURL({
      x: stage.x(),
      y: stage.y(),
      width: activeTab.screenshot.width * scale,
      height: activeTab.screenshot.height * scale,
      pixelRatio: 1 / scale,
    })
  }

  const handleSave = () => {
    const dataUrl = getExportDataUrl()
    if (dataUrl) saveToFile(dataUrl)
  }

  const handleCopy = () => {
    const dataUrl = getExportDataUrl()
    if (dataUrl) copyToClipboard(dataUrl)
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
    </div>
  )
}

export default App
