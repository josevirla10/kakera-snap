import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { DEFAULT_WATERMARK, type WatermarkConfig } from '../lib/watermark'
import { DEFAULT_THEME_CHOICE, type Theme, type ThemeChoice } from '../lib/themes'

/** File formats the Save dialog offers (encoded in Rust by `save_screenshot`). */
export const EXPORT_FORMATS = ['png', 'jpg', 'webp', 'bmp', 'tiff', 'gif'] as const
export type ExportFormat = typeof EXPORT_FORMATS[number]

/** How the main toolbar's actions are shown. */
export type ToolbarStyle = 'text' | 'icons' | 'both'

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
  watermark: WatermarkConfig
  /** Last format saved with; proposed first in the Save dialog. */
  exportFormat: ExportFormat
  jpegQuality: number
  toolbarStyle: ToolbarStyle
  theme: ThemeChoice
  customThemes: Theme[]
  setMonitorSelection: (sel: MonitorSelection) => void
  setHideOnCapture: (hide: boolean) => void
  setFocusAfterCapture: (focus: boolean) => void
  updateWatermark: (patch: Partial<WatermarkConfig>) => void
  setExportFormat: (f: ExportFormat) => void
  setJpegQuality: (q: number) => void
  setToolbarStyle: (s: ToolbarStyle) => void
  setTheme: (t: ThemeChoice) => void
  /** Adds or replaces a custom theme (matched by id). */
  saveCustomTheme: (t: Theme) => void
  deleteCustomTheme: (id: string) => void
}

const STORAGE_KEY = 'kakera-snap-settings'

export const useSettingsStore = create<SettingsStore>()(
  persist(
    (set) => ({
      monitorSelection: { type: 'primary' },
      hideOnCapture: true,
      focusAfterCapture: true,
      watermark: DEFAULT_WATERMARK,
      exportFormat: 'png',
      jpegQuality: 92,
      toolbarStyle: 'text',
      theme: DEFAULT_THEME_CHOICE,
      customThemes: [],
      setMonitorSelection: (sel) => set({ monitorSelection: sel }),
      setHideOnCapture: (hide) => set({ hideOnCapture: hide }),
      setFocusAfterCapture: (focus) => set({ focusAfterCapture: focus }),
      updateWatermark: (patch) => set((s) => ({ watermark: { ...s.watermark, ...patch } })),
      setExportFormat: (f) => set({ exportFormat: f }),
      setJpegQuality: (q) => set({ jpegQuality: q }),
      setToolbarStyle: (st) => set({ toolbarStyle: st }),
      setTheme: (theme) => set({ theme }),
      saveCustomTheme: (theme) => set((s) => ({
        customThemes: s.customThemes.some((c) => c.id === theme.id)
          ? s.customThemes.map((c) => (c.id === theme.id ? theme : c))
          : [...s.customThemes, theme],
      })),
      // Deleting the active theme falls back to the default one.
      deleteCustomTheme: (id) => set((s) => ({
        customThemes: s.customThemes.filter((c) => c.id !== id),
        theme: s.theme === id ? DEFAULT_THEME_CHOICE : s.theme,
      })),
    }),
    {
      name: STORAGE_KEY,
      // Deep-merge the watermark so fields added in later versions get their defaults.
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as Partial<SettingsStore>
        return { ...current, ...p, watermark: { ...DEFAULT_WATERMARK, ...p.watermark } }
      },
    },
  ),
)

// Settings are edited in a separate window. Each window has its own store instance,
// so reload from localStorage when another window writes to it.
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key === STORAGE_KEY) useSettingsStore.persist.rehydrate()
  })
}
