import { useRef, useState } from 'react'
import type Konva from 'konva'
import { Toolbar } from './components/Toolbar'
import { TabBar } from './components/TabBar'
import { EditorCanvas } from './components/EditorCanvas'
import { ToolsSidebar } from './components/ToolsSidebar'
import { WindowPickerModal } from './components/WindowPickerModal'
import { useCapture } from './hooks/useCapture'
import { useEditorStore } from './store/editorStore'
import { useLanguage } from './context/LanguageContext'
import './App.css'

function App() {
  const { t } = useLanguage()
  const { captureFullscreen, captureRegion, saveToFile, copyToClipboard } = useCapture(t)
  const { tabs, activeTabId, isCapturing, isSaving, statusMessage } = useEditorStore()
  const activeTab = tabs.find((tab) => tab.id === activeTabId) ?? null
  const stageRef = useRef<Konva.Stage>(null)
  const [showWindowPicker, setShowWindowPicker] = useState(false)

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
    </div>
  )
}

export default App
