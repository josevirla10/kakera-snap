import { create } from 'zustand'
import { persist } from 'zustand/middleware'

export type MonitorSelection =
  | { type: 'primary' }
  | { type: 'index'; index: number }
  | { type: 'all' }

interface SettingsStore {
  monitorSelection: MonitorSelection
  setMonitorSelection: (sel: MonitorSelection) => void
}

export const useSettingsStore = create<SettingsStore>()(
  persist(
    (set) => ({
      monitorSelection: { type: 'primary' },
      setMonitorSelection: (sel) => set({ monitorSelection: sel }),
    }),
    { name: 'kakera-snap-settings' },
  ),
)
