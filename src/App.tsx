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
  const { tabs, activeTabId, isCapturing, isSaving, statusMessage, addTab } = useEditorStore()
  const activeTab = tabs.find((tab) => tab.id === activeTabId) ?? null
  const stageRef = useRef<Konva.Stage>(null)
  const [showWindowPicker, setShowWindowPicker] = useState(false)
  const [showNewCanvas, setShowNewCanvas] = useState(false)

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
        invoke<string | null>('read_clipboard_image').then((dataUrl) => {
          if (!dataUrl) return
          const img = new window.Image()
          img.onload = () => {
            addTab({ dataUrl, width: img.naturalWidth, height: img.naturalHeight, capturedAt: new Date() }, 'blank')
          }
          img.src = dataUrl
        }).catch(() => {})
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [activeTab, addTab])

  const getExportDataUrl = (): string | undefined => {
    if (!activeTab) return undefined
    if (!stageRef.current) return activeTab.screenshot.dataUrl
    const pixelRatio = activeTab.screenshot.width / stageRef.current.width()
    return stageRef.current.toDataURL({ pixelRatio })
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
