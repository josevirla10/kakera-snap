import { useLanguage } from '../context/LanguageContext'
import { useEditorStore, type Tab } from '../store/editorStore'

function getLabel(tab: Tab, fullscreenLabel: string, regionLabel: string, windowLabel: string): string {
  if (tab.captureType === 'fullscreen') return `${fullscreenLabel} ${tab.index}`
  if (tab.captureType === 'region') return `${regionLabel} ${tab.index}`
  return `${windowLabel} ${tab.index}`
}

export function TabBar() {
  const { t } = useLanguage()
  const { tabs, activeTabId, closeTab, setActiveTab } = useEditorStore()

  if (tabs.length === 0) return null

  return (
    <div className="tab-bar">
      {tabs.map((tab) => (
        <div
          key={tab.id}
          className={`tab${activeTabId === tab.id ? ' tab-active' : ''}`}
          onClick={() => setActiveTab(tab.id)}
        >
          <span className="tab-label">
            {getLabel(tab, t.tabFullscreen, t.tabRegion, t.tabWindow)}
          </span>
          <button
            className="tab-close"
            onClick={(e) => { e.stopPropagation(); closeTab(tab.id) }}
            aria-label="Close tab"
          >
            ×
          </button>
        </div>
      ))}
    </div>
  )
}
