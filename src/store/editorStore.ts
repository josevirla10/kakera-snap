import { create } from 'zustand'
import { DEFAULT_STAMP_ID } from '../lib/stamps'
import type { ScreenshotData, Annotation, ToolType, ShapeKind } from '../types'

const MAX_HISTORY = 50

export type LayerOrder = 'front' | 'back' | 'forward' | 'backward'

interface HistorySnapshot {
  screenshot: ScreenshotData
  annotations: Annotation[]
}

function moveAnnotation(list: Annotation[], id: string, order: LayerOrder): Annotation[] {
  const idx = list.findIndex((a) => a.id === id)
  if (idx === -1) return list
  const arr = [...list]
  if (order === 'front' && idx < arr.length - 1) {
    const [ann] = arr.splice(idx, 1)
    arr.push(ann)
    return arr
  }
  if (order === 'back' && idx > 0) {
    const [ann] = arr.splice(idx, 1)
    arr.unshift(ann)
    return arr
  }
  if (order === 'forward' && idx < arr.length - 1) {
    ;[arr[idx], arr[idx + 1]] = [arr[idx + 1], arr[idx]]
    return arr
  }
  if (order === 'backward' && idx > 0) {
    ;[arr[idx], arr[idx - 1]] = [arr[idx - 1], arr[idx]]
    return arr
  }
  return list
}

export interface AddTabOptions {
  title?: string
  /** Pre-existing annotations, when opening a project. */
  annotations?: Annotation[]
  /** Reuse a history entry (reopening from history) instead of creating one. */
  historyId?: string
  /**
   * Whether the tab starts with nothing to save. Default: captures start
   * unsaved; opened files, history entries and blank canvases start saved.
   */
  saved?: boolean
}

/** What a tab looked like when it was last saved (compared by reference). */
export interface SavedState {
  screenshot: string
  annotations: Annotation[]
}

/** True when the tab has changes that were never saved to a file. */
export function isTabDirty(tab: Tab): boolean {
  const s = tab.savedState
  return !s || s.screenshot !== tab.screenshot.dataUrl || s.annotations !== tab.annotations
}

export interface Tab {
  id: string
  screenshot: ScreenshotData
  captureType: 'fullscreen' | 'region' | 'window' | 'blank' | 'file'
  /** Shown instead of the generated label (e.g. an opened file's name). */
  title?: string
  /** Entry in the capture history this tab saves into. */
  historyId: string
  index: number
  annotations: Annotation[]
  numberCounter: number
  history: HistorySnapshot[]
  future: HistorySnapshot[]
  /** Last saved content; null = never saved. See isTabDirty. */
  savedState: SavedState | null
}

interface EditorStore {
  tabs: Tab[]
  activeTabId: string | null
  tabCounter: number
  isCapturing: boolean
  isSaving: boolean
  /** A screen recording is running (toolbar shows "Stop"). */
  isRecording: boolean
  statusMessage: string | null

  activeTool: ToolType
  activeColor: string
  strokeWidth: number
  fontSize: number
  fontFamily: string
  fontStyle: string
  selectedId: string | null
  shapeKind: ShapeKind
  highlightOpacity: number
  textOutlineWidth: number
  textOutlineColor: string
  /** Fill for new rect/shape/textbox; null = no fill. */
  fillColor: string | null
  /** Stamp placed by the Stamp tool (id from src/lib/stamps.ts). */
  stampId: string
  spotlightShape: 'rect' | 'ellipse'
  spotlightOpacity: number
  magnifyZoom: number
  numberRadius: number

  addTab: (screenshot: ScreenshotData, captureType: Tab['captureType'], opts?: AddTabOptions) => string
  closeTab: (id: string) => void
  closeTabs: (ids: string[]) => void
  /** Marks the tab's current content as saved (no unsaved-changes prompt for it). */
  markSaved: (id: string) => void
  setActiveTab: (id: string) => void

  setCapturing: (v: boolean) => void
  setSaving: (v: boolean) => void
  setRecording: (v: boolean) => void
  setStatus: (msg: string | null) => void

  setActiveTool: (tool: ToolType) => void
  setActiveColor: (color: string) => void
  setStrokeWidth: (w: number) => void
  setFontSize: (n: number) => void
  setFontFamily: (f: string) => void
  setFontStyle: (s: string) => void
  setSelectedId: (id: string | null) => void
  setShapeKind: (k: ShapeKind) => void
  setHighlightOpacity: (o: number) => void
  setTextOutlineWidth: (w: number) => void
  setTextOutlineColor: (c: string) => void
  setFillColor: (c: string | null) => void
  setStampId: (id: string) => void
  setSpotlightShape: (s: 'rect' | 'ellipse') => void
  setSpotlightOpacity: (o: number) => void
  setMagnifyZoom: (z: number) => void
  setNumberRadius: (r: number) => void

  addAnnotation: (tabId: string, annotation: Annotation) => void
  updateAnnotation: (tabId: string, annotation: Annotation) => void
  deleteAnnotation: (tabId: string, id: string) => void
  /** Group versions (several elements at once, a single undo step). */
  addAnnotations: (tabId: string, annotations: Annotation[]) => void
  updateAnnotations: (tabId: string, annotations: Annotation[]) => void
  deleteAnnotations: (tabId: string, ids: string[]) => void
  nextNumberValue: (tabId: string) => number
  /** Sets the value the next number marker will get (start or continue a sequence). */
  setNumberCounter: (tabId: string, value: number) => void
  replaceScreenshot: (tabId: string, screenshot: ScreenshotData, annotations: Annotation[]) => void
  reorderAnnotation: (tabId: string, id: string, order: LayerOrder) => void

  undo: (tabId: string) => void
  redo: (tabId: string) => void
}

export const useEditorStore = create<EditorStore>((set, get) => ({
  tabs: [],
  activeTabId: null,
  tabCounter: 0,
  isCapturing: false,
  isSaving: false,
  isRecording: false,
  statusMessage: null,

  activeTool: 'move',
  activeColor: '#ef4444',
  strokeWidth: 3,
  fontSize: 18,
  fontFamily: 'system-ui, -apple-system, sans-serif',
  fontStyle: 'bold',
  selectedId: null,
  shapeKind: 'roundedRect',
  highlightOpacity: 0.4,
  textOutlineWidth: 0,
  textOutlineColor: '#000000',
  fillColor: null,
  stampId: DEFAULT_STAMP_ID,
  spotlightShape: 'ellipse',
  spotlightOpacity: 0.6,
  magnifyZoom: 2,
  numberRadius: 16,

  addTab: (screenshot, captureType, opts = {}) => {
    const id = crypto.randomUUID()
    const index = get().tabCounter + 1
    const annotations = opts.annotations ?? []
    // Keep numbering after the highest number badge already present.
    const maxNumber = annotations.reduce((m, a) => (a.type === 'number' ? Math.max(m, a.value) : m), 0)
    const saved = opts.saved ?? (captureType === 'file' || captureType === 'blank' || !!opts.historyId)
    set((state) => ({
      tabs: [
        ...state.tabs,
        {
          id,
          screenshot,
          captureType,
          title: opts.title,
          historyId: opts.historyId ?? crypto.randomUUID(),
          index,
          annotations,
          numberCounter: maxNumber + 1,
          history: [],
          future: [],
          savedState: saved ? { screenshot: screenshot.dataUrl, annotations } : null,
        },
      ],
      activeTabId: id,
      tabCounter: state.tabCounter + 1,
      statusMessage: null,
    }))
    return id
  },

  closeTab: (id) => {
    set((state) => {
      const idx = state.tabs.findIndex((t) => t.id === id)
      const newTabs = state.tabs.filter((t) => t.id !== id)
      const newActiveId = newTabs.length > 0 ? newTabs[Math.max(0, idx - 1)].id : null
      return { tabs: newTabs, activeTabId: newActiveId }
    })
  },

  closeTabs: (ids) => {
    set((state) => {
      const drop = new Set(ids)
      const newTabs = state.tabs.filter((t) => !drop.has(t.id))
      const keepActive = newTabs.some((t) => t.id === state.activeTabId)
      return {
        tabs: newTabs,
        activeTabId: keepActive ? state.activeTabId : (newTabs[newTabs.length - 1]?.id ?? null),
      }
    })
  },

  markSaved: (id) => {
    set((state) => ({
      tabs: state.tabs.map((t) =>
        t.id === id ? { ...t, savedState: { screenshot: t.screenshot.dataUrl, annotations: t.annotations } } : t,
      ),
    }))
  },

  setActiveTab: (id) => set({ activeTabId: id }),
  setCapturing: (v) => set({ isCapturing: v }),
  setSaving: (v) => set({ isSaving: v }),
  setRecording: (v) => set({ isRecording: v }),
  setStatus: (msg) => set({ statusMessage: msg }),

  setActiveTool: (tool) => set({ activeTool: tool, selectedId: null }),
  setActiveColor: (color) => set({ activeColor: color }),
  setStrokeWidth: (w) => set({ strokeWidth: w }),
  setFontSize: (n) => set({ fontSize: n }),
  setFontFamily: (f) => set({ fontFamily: f }),
  setFontStyle: (s) => set({ fontStyle: s }),
  setSelectedId: (id) => set({ selectedId: id }),
  setShapeKind: (k) => set({ shapeKind: k }),
  setHighlightOpacity: (o) => set({ highlightOpacity: o }),
  setTextOutlineWidth: (w) => set({ textOutlineWidth: w }),
  setTextOutlineColor: (c) => set({ textOutlineColor: c }),
  setFillColor: (c) => set({ fillColor: c }),
  setStampId: (id) => set({ stampId: id }),
  setSpotlightShape: (s) => set({ spotlightShape: s }),
  setSpotlightOpacity: (o) => set({ spotlightOpacity: o }),
  setMagnifyZoom: (z) => set({ magnifyZoom: z }),
  setNumberRadius: (r) => set({ numberRadius: r }),

  addAnnotation: (tabId, annotation) => {
    set((state) => ({
      tabs: state.tabs.map((t) =>
        t.id === tabId
          ? {
              ...t,
              history: [...t.history, { screenshot: t.screenshot, annotations: t.annotations }].slice(-MAX_HISTORY),
              future: [],
              annotations: [...t.annotations, annotation],
            }
          : t,
      ),
    }))
  },

  updateAnnotation: (tabId, annotation) => {
    set((state) => ({
      tabs: state.tabs.map((t) =>
        t.id === tabId
          ? {
              ...t,
              history: [...t.history, { screenshot: t.screenshot, annotations: t.annotations }].slice(-MAX_HISTORY),
              future: [],
              annotations: t.annotations.map((a) => (a.id === annotation.id ? annotation : a)),
            }
          : t,
      ),
    }))
  },

  deleteAnnotation: (tabId, id) => {
    set((state) => ({
      tabs: state.tabs.map((t) =>
        t.id === tabId
          ? {
              ...t,
              history: [...t.history, { screenshot: t.screenshot, annotations: t.annotations }].slice(-MAX_HISTORY),
              future: [],
              annotations: t.annotations.filter((a) => a.id !== id),
            }
          : t,
      ),
    }))
  },

  addAnnotations: (tabId, list) => {
    if (list.length === 0) return
    set((state) => ({
      tabs: state.tabs.map((t) =>
        t.id === tabId
          ? {
              ...t,
              history: [...t.history, { screenshot: t.screenshot, annotations: t.annotations }].slice(-MAX_HISTORY),
              future: [],
              annotations: [...t.annotations, ...list],
            }
          : t,
      ),
    }))
  },

  updateAnnotations: (tabId, list) => {
    if (list.length === 0) return
    const byId = new Map(list.map((a) => [a.id, a]))
    set((state) => ({
      tabs: state.tabs.map((t) =>
        t.id === tabId
          ? {
              ...t,
              history: [...t.history, { screenshot: t.screenshot, annotations: t.annotations }].slice(-MAX_HISTORY),
              future: [],
              annotations: t.annotations.map((a) => byId.get(a.id) ?? a),
            }
          : t,
      ),
    }))
  },

  deleteAnnotations: (tabId, ids) => {
    if (ids.length === 0) return
    const drop = new Set(ids)
    set((state) => ({
      tabs: state.tabs.map((t) =>
        t.id === tabId
          ? {
              ...t,
              history: [...t.history, { screenshot: t.screenshot, annotations: t.annotations }].slice(-MAX_HISTORY),
              future: [],
              annotations: t.annotations.filter((a) => !drop.has(a.id)),
            }
          : t,
      ),
    }))
  },

  nextNumberValue: (tabId) => {
    const tab = get().tabs.find((t) => t.id === tabId)
    const value = tab?.numberCounter ?? 1
    set((state) => ({
      tabs: state.tabs.map((t) =>
        t.id === tabId ? { ...t, numberCounter: t.numberCounter + 1 } : t,
      ),
    }))
    return value
  },

  setNumberCounter: (tabId, value) => {
    set((state) => ({
      tabs: state.tabs.map((t) =>
        t.id === tabId ? { ...t, numberCounter: Math.max(0, Math.round(value)) } : t,
      ),
    }))
  },

  replaceScreenshot: (tabId, screenshot, annotations) => {
    set((state) => ({
      tabs: state.tabs.map((t) =>
        t.id === tabId
          ? {
              ...t,
              history: [...t.history, { screenshot: t.screenshot, annotations: t.annotations }].slice(-MAX_HISTORY),
              future: [],
              screenshot,
              annotations,
            }
          : t,
      ),
    }))
  },

  reorderAnnotation: (tabId, id, order) => {
    set((state) => ({
      tabs: state.tabs.map((t) => {
        if (t.id !== tabId) return t
        const annotations = moveAnnotation(t.annotations, id, order)
        if (annotations === t.annotations) return t
        return {
          ...t,
          history: [...t.history, { screenshot: t.screenshot, annotations: t.annotations }].slice(-MAX_HISTORY),
          future: [],
          annotations,
        }
      }),
    }))
  },

  undo: (tabId) => {
    set((state) => ({
      tabs: state.tabs.map((t) => {
        if (t.id !== tabId || t.history.length === 0) return t
        const prev = t.history[t.history.length - 1]
        return {
          ...t,
          screenshot: prev.screenshot,
          annotations: prev.annotations,
          history: t.history.slice(0, -1),
          future: [{ screenshot: t.screenshot, annotations: t.annotations }, ...t.future].slice(0, MAX_HISTORY),
        }
      }),
    }))
  },

  redo: (tabId) => {
    set((state) => ({
      tabs: state.tabs.map((t) => {
        if (t.id !== tabId || t.future.length === 0) return t
        const next = t.future[0]
        return {
          ...t,
          screenshot: next.screenshot,
          annotations: next.annotations,
          history: [...t.history, { screenshot: t.screenshot, annotations: t.annotations }].slice(-MAX_HISTORY),
          future: t.future.slice(1),
        }
      }),
    }))
  },
}))

/**
 * Keeps each tab's number counter in step with its markers: removing the latest
 * marker(s) (delete, cut, undo) lets the sequence continue from there again, and
 * markers coming back (redo, paste) past the counter push it forward. Markers removed
 * from the middle of the sequence leave the counter alone.
 */
useEditorStore.subscribe((state, prev) => {
  let changed = false
  const tabs = state.tabs.map((tab) => {
    const before = prev.tabs.find((t) => t.id === tab.id)
    if (!before || before.annotations === tab.annotations) return tab
    const prevNums = new Map<string, number>()
    for (const a of before.annotations) if (a.type === 'number') prevNums.set(a.id, a.value)
    const nextNums = new Map<string, number>()
    for (const a of tab.annotations) if (a.type === 'number') nextNums.set(a.id, a.value)

    let counter = tab.numberCounter
    for (const [id, v] of nextNums) if (!prevNums.has(id) && v >= counter) counter = v + 1
    const removed = new Set<number>()
    for (const [id, v] of prevNums) if (!nextNums.has(id)) removed.add(v)
    const remaining = new Set(nextNums.values())
    while (counter > 1 && removed.has(counter - 1) && !remaining.has(counter - 1)) counter--

    if (counter === tab.numberCounter) return tab
    changed = true
    return { ...tab, numberCounter: counter }
  })
  if (changed) useEditorStore.setState({ tabs })
})
