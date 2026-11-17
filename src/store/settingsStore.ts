import { create } from 'zustand'
import { persist } from 'zustand/middleware'

export type MonitorSelection =
  | { type: 'primary' }
  | { type: 'index'; index: number }
  | { type: 'all' }

interface SettingsStore {
  monitorSelection: MonitorSelection
  /** Hide the main window before a fullscreen/region capture so it doesn't show up in it. */
  hideOnCapture: boolean
  /** Bring the main window to the front after a capture so the new tab is seen. */
  focusAfterCapture: boolean
  setMonitorSelection: (sel: MonitorSelection) => void
  setHideOnCapture: (hide: boolean) => void
  setFocusAfterCapture: (focus: boolean) => void
}

const STORAGE_KEY = 'kakera-snap-settings'

export const useSettingsStore = create<SettingsStore>()(
  persist(
    (set) => ({
      monitorSelection: { type: 'primary' },
      hideOnCapture: true,
      focusAfterCapture: true,
      setMonitorSelection: (sel) => set({ monitorSelection: sel }),
      setHideOnCapture: (hide) => set({ hideOnCapture: hide }),
      setFocusAfterCapture: (focus) => set({ focusAfterCapture: focus }),
    }),
    { name: STORAGE_KEY },
  ),
)

// Settings are edited in a separate window. Each window has its own store instance,
// so reload from localStorage when another window writes to it.
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key === STORAGE_KEY) useSettingsStore.persist.rehydrate()
  })
}
