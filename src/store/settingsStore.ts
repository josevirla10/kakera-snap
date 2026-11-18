import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { DEFAULT_WATERMARK, type WatermarkConfig } from '../lib/watermark'
import { DEFAULT_THEME_CHOICE, type Theme, type ThemeChoice } from '../lib/themes'
import { DEFAULT_HOTKEYS, type HotkeyAction, type HotkeyConfig } from '../lib/hotkeys'
import { DEFAULT_FILENAME_PATTERN } from '../lib/filename'

/** File formats the Save dialog offers (encoded in Rust by `save_screenshot`). */
export const EXPORT_FORMATS = ['png', 'jpg', 'webp', 'bmp', 'tiff', 'gif', 'pdf'] as const
export type ExportFormat = typeof EXPORT_FORMATS[number]

/** How the main toolbar's actions are shown. */
export type ToolbarStyle = 'text' | 'icons' | 'both'

/** What happens when a region is selected: ask with a small menu, open it in the editor, or just copy it. */
export type RegionAction = 'menu' | 'edit' | 'copy'

/** mp4 = H.264 (works everywhere), hevc = H.265 in MP4 (smaller), gif = animated GIF. */
export type RecordFormat = 'mp4' | 'hevc' | 'gif'
export type RecordQuality = 'low' | 'medium' | 'high' | 'max'
/** Sound recorded with MP4 videos. */
export type RecordAudio = 'none' | 'system' | 'mic' | 'both'

/** MP4 bitrate, as bits per pixel per frame. Screen content compresses well. */
export const RECORD_QUALITY_BPP: Record<RecordQuality, number> = { low: 0.04, medium: 0.08, high: 0.14, max: 0.25 }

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
  hotkeys: HotkeyConfig
  /** Quick-save (Ctrl+S) folder; null = Pictures\Kakera Snap. */
  saveFolder: string | null
  filenamePattern: string
  copyAfterCapture: boolean
  saveAfterCapture: boolean
  /** Seconds to wait before capturing (0 = immediately). */
  captureDelay: number
  /** Keep recent captures (editable) to reopen later. */
  historyEnabled: boolean
  /** Draw the mouse pointer into captures. */
  includeCursor: boolean
  /** Toast when a capture or auto-save happens while the app stays in the background. */
  notifyOnCapture: boolean
  regionAction: RegionAction
  /** Last selected region, physical desktop pixels ("repeat last region"). */
  lastRegion: { x: number; y: number; w: number; h: number } | null
  recordFormat: RecordFormat
  recordFps: number
  recordCursor: boolean
  recordQuality: RecordQuality
  /** Output size in % of the recorded area. */
  recordScale: number
  /** Ask where to save each recording when it ends (otherwise: quick-save folder). */
  recordAskPath: boolean
  recordAudio: RecordAudio
  /** Where recordings go; null = Videos\Kakera Snap. */
  recordFolder: string | null
  /** Show the new video in Explorer when a recording ends. */
  recordOpenFolder: boolean
  /** Microphone device id; null = Windows default. */
  recordMicDevice: string | null
  /** Volumes in % (100 = unchanged, up to 200). */
  recordMicVolume: number
  recordSystemVolume: number
  /** Use the graphics card's video encoder when there is one. */
  recordHardware: boolean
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
  setHotkey: (action: HotkeyAction, accelerator: string) => void
  setHotkeys: (config: HotkeyConfig) => void
  setSaveFolder: (folder: string | null) => void
  setFilenamePattern: (pattern: string) => void
  setCopyAfterCapture: (v: boolean) => void
  setSaveAfterCapture: (v: boolean) => void
  setCaptureDelay: (seconds: number) => void
  setHistoryEnabled: (v: boolean) => void
  setIncludeCursor: (v: boolean) => void
  setNotifyOnCapture: (v: boolean) => void
  setRegionAction: (a: RegionAction) => void
  setLastRegion: (r: { x: number; y: number; w: number; h: number } | null) => void
  setRecordFormat: (f: RecordFormat) => void
  setRecordFps: (fps: number) => void
  setRecordCursor: (v: boolean) => void
  setRecordQuality: (q: RecordQuality) => void
  setRecordScale: (pct: number) => void
  setRecordAskPath: (v: boolean) => void
  setRecordAudio: (a: RecordAudio) => void
  setRecordFolder: (f: string | null) => void
  setRecordOpenFolder: (v: boolean) => void
  setRecordMicDevice: (id: string | null) => void
  setRecordMicVolume: (v: number) => void
  setRecordSystemVolume: (v: number) => void
  setRecordHardware: (v: boolean) => void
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
      hotkeys: DEFAULT_HOTKEYS,
      saveFolder: null,
      filenamePattern: DEFAULT_FILENAME_PATTERN,
      copyAfterCapture: false,
      saveAfterCapture: false,
      captureDelay: 0,
      historyEnabled: true,
      includeCursor: false,
      notifyOnCapture: true,
      regionAction: 'menu',
      lastRegion: null,
      recordFormat: 'mp4',
      recordFps: 30,
      recordCursor: true,
      recordQuality: 'medium',
      recordScale: 100,
      recordAskPath: false,
      recordAudio: 'none',
      recordFolder: null,
      recordOpenFolder: true,
      recordMicDevice: null,
      recordMicVolume: 100,
      recordSystemVolume: 100,
      recordHardware: true,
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
      setHotkey: (action, accelerator) => set((s) => ({ hotkeys: { ...s.hotkeys, [action]: accelerator } })),
      setHotkeys: (config) => set({ hotkeys: config }),
      setSaveFolder: (folder) => set({ saveFolder: folder }),
      setFilenamePattern: (pattern) => set({ filenamePattern: pattern }),
      setCopyAfterCapture: (v) => set({ copyAfterCapture: v }),
      setSaveAfterCapture: (v) => set({ saveAfterCapture: v }),
      setCaptureDelay: (seconds) => set({ captureDelay: seconds }),
      setHistoryEnabled: (v) => set({ historyEnabled: v }),
      setIncludeCursor: (v) => set({ includeCursor: v }),
      setNotifyOnCapture: (v) => set({ notifyOnCapture: v }),
      setRegionAction: (a) => set({ regionAction: a }),
      setLastRegion: (r) => set({ lastRegion: r }),
      setRecordFps: (fps) => set({ recordFps: fps }),
      setRecordCursor: (v) => set({ recordCursor: v }),
      setRecordQuality: (q) => set({ recordQuality: q }),
      setRecordScale: (pct) => set({ recordScale: pct }),
      setRecordAskPath: (v) => set({ recordAskPath: v }),
      setRecordAudio: (a) => set({ recordAudio: a }),
      setRecordFolder: (f) => set({ recordFolder: f }),
      setRecordOpenFolder: (v) => set({ recordOpenFolder: v }),
      setRecordMicDevice: (id) => set({ recordMicDevice: id }),
      setRecordMicVolume: (v) => set({ recordMicVolume: v }),
      setRecordSystemVolume: (v) => set({ recordSystemVolume: v }),
      setRecordHardware: (v) => set({ recordHardware: v }),
      // GIF and video use different frame-rate ranges: keep the choice sensible when switching.
      setRecordFormat: (f) => set((st) => ({
        recordFormat: f,
        recordFps: f === 'gif' ? Math.min(st.recordFps, 15) : Math.max(st.recordFps, 15),
      })),
    }),
    {
      name: STORAGE_KEY,
      // Deep-merge the watermark so fields added in later versions get their defaults.
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as Partial<SettingsStore>
        return {
          ...current, ...p,
          watermark: { ...DEFAULT_WATERMARK, ...p.watermark },
          hotkeys: { ...DEFAULT_HOTKEYS, ...p.hotkeys },
        }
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
