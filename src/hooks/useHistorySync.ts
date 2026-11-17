import { useEffect, useRef } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { useEditorStore, type Tab } from '../store/editorStore'
import { useSettingsStore } from '../store/settingsStore'
import { makeThumbnail, tabToProject } from '../lib/project'

const SAVE_DEBOUNCE_MS = 1500

/**
 * Keeps the capture history up to date: every tab (except untouched blank
 * canvases) is saved as a project shortly after it's created or edited, so it
 * can be reopened, still editable, after closing the app.
 */
export function useHistorySync() {
  const enabled = useSettingsStore((s) => s.historyEnabled)
  // Per tab: what was last saved, and the pending debounce timer.
  const saved = useRef(new Map<string, { screenshot: string; annotations: unknown }>())
  const timers = useRef(new Map<string, number>())
  const thumbs = useRef(new Map<string, string>()) // screenshot dataUrl → thumbnail

  useEffect(() => {
    if (!enabled) return

    const persist = async (tab: Tab) => {
      try {
        let thumb = thumbs.current.get(tab.screenshot.dataUrl)
        if (!thumb) {
          thumb = await makeThumbnail(tab.screenshot.dataUrl)
          thumbs.current.set(tab.screenshot.dataUrl, thumb)
        }
        await invoke('history_put', { id: tab.historyId, project: tabToProject(tab), thumb })
      } catch (err) {
        console.error('History save failed:', err)
      }
    }

    const check = (tabs: Tab[]) => {
      for (const tab of tabs) {
        if (tab.captureType === 'blank' && tab.annotations.length === 0) continue
        const prev = saved.current.get(tab.id)
        if (prev && prev.screenshot === tab.screenshot.dataUrl && prev.annotations === tab.annotations) continue
        saved.current.set(tab.id, { screenshot: tab.screenshot.dataUrl, annotations: tab.annotations })
        window.clearTimeout(timers.current.get(tab.id))
        timers.current.set(tab.id, window.setTimeout(() => persist(tab), SAVE_DEBOUNCE_MS))
      }
    }

    check(useEditorStore.getState().tabs)
    const unsubscribe = useEditorStore.subscribe((state) => check(state.tabs))
    return () => {
      unsubscribe()
      // Flush pending saves instead of dropping them.
      for (const [tabId, timer] of timers.current) {
        window.clearTimeout(timer)
        const tab = useEditorStore.getState().tabs.find((t) => t.id === tabId)
        if (tab) persist(tab)
      }
      timers.current.clear()
    }
  }, [enabled])
}
