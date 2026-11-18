import { useLanguage } from '../context/LanguageContext'
import { isTabDirty, useEditorStore, type Tab } from '../store/editorStore'
import type { Strings } from '../i18n'

/** The name a tab shows (also used by the unsaved-changes prompt). */
export function tabLabel(tab: Tab, t: Strings): string {
  if (tab.title) return tab.title
  if (tab.captureType === 'fullscreen') return `${t.tabFullscreen} ${tab.index}`
  if (tab.captureType === 'region') return `${t.tabRegion} ${tab.index}`
  if (tab.captureType === 'blank') return `${t.tabBlank} ${tab.index}`
  return `${t.tabWindow} ${tab.index}`
}

interface TabBarProps {
  /** Asks before closing a tab with unsaved changes (handled by App). */
  onRequestClose: (id: string) => void
}

export function TabBar({ onRequestClose }: TabBarProps) {
  const { t } = useLanguage()
  const { tabs, activeTabId, setActiveTab } = useEditorStore()

  if (tabs.length === 0) return null

  return (
    <div className="tab-bar">
      {tabs.map((tab) => (
        <div
          key={tab.id}
          className={`tab${activeTabId === tab.id ? ' tab-active' : ''}`}
          onClick={() => setActiveTab(tab.id)}
          // Middle click closes, like in browsers.
          onAuxClick={(e) => { if (e.button === 1) { e.preventDefault(); onRequestClose(tab.id) } }}
        >
          {isTabDirty(tab) && <span className="tab-dirty" title={t.tabUnsaved} />}
          <span className="tab-label">{tabLabel(tab, t)}</span>
          <button
            className="tab-close"
            onClick={(e) => { e.stopPropagation(); onRequestClose(tab.id) }}
            aria-label="Close tab"
          >
            ×
          </button>
        </div>
      ))}
    </div>
  )
}
