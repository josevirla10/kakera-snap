import { create } from 'zustand'
import type { ScreenshotData, Annotation, ToolType } from '../types'

const MAX_HISTORY = 50

export interface Tab {
  id: string
  screenshot: ScreenshotData
  captureType: 'fullscreen' | 'region' | 'window'
  index: number
  annotations: Annotation[]
  numberCounter: number
  annotationHistory: Annotation[][]
  annotationFuture: Annotation[][]
}

interface EditorStore {
  tabs: Tab[]
  activeTabId: string | null
  tabCounter: number
  isCapturing: boolean
  isSaving: boolean
  statusMessage: string | null

  activeTool: ToolType
  activeColor: string
  strokeWidth: number
  fontSize: number
  fontFamily: string
  fontStyle: string
  selectedId: string | null

  addTab: (screenshot: ScreenshotData, captureType: Tab['captureType']) => string
  closeTab: (id: string) => void
  setActiveTab: (id: string) => void

  setCapturing: (v: boolean) => void
  setSaving: (v: boolean) => void
  setStatus: (msg: string | null) => void

  setActiveTool: (tool: ToolType) => void
  setActiveColor: (color: string) => void
  setStrokeWidth: (w: number) => void
  setFontSize: (n: number) => void
  setFontFamily: (f: string) => void
  setFontStyle: (s: string) => void
  setSelectedId: (id: string | null) => void

  addAnnotation: (tabId: string, annotation: Annotation) => void
  updateAnnotation: (tabId: string, annotation: Annotation) => void
  deleteAnnotation: (tabId: string, id: string) => void
  nextNumberValue: (tabId: string) => number

  undo: (tabId: string) => void
  redo: (tabId: string) => void
}

export const useEditorStore = create<EditorStore>((set, get) => ({
  tabs: [],
  activeTabId: null,
  tabCounter: 0,
  isCapturing: false,
  isSaving: false,
  statusMessage: null,

  activeTool: 'move',
  activeColor: '#ef4444',
  strokeWidth: 3,
  fontSize: 18,
  fontFamily: 'system-ui, -apple-system, sans-serif',
  fontStyle: 'bold',
  selectedId: null,

  addTab: (screenshot, captureType) => {
    const id = crypto.randomUUID()
    const index = get().tabCounter + 1
    set((state) => ({
      tabs: [
        ...state.tabs,
        {
          id,
          screenshot,
          captureType,
          index,
          annotations: [],
          numberCounter: 1,
          annotationHistory: [],
          annotationFuture: [],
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

  setActiveTab: (id) => set({ activeTabId: id }),
  setCapturing: (v) => set({ isCapturing: v }),
  setSaving: (v) => set({ isSaving: v }),
  setStatus: (msg) => set({ statusMessage: msg }),

  setActiveTool: (tool) => set({ activeTool: tool, selectedId: null }),
  setActiveColor: (color) => set({ activeColor: color }),
  setStrokeWidth: (w) => set({ strokeWidth: w }),
  setFontSize: (n) => set({ fontSize: n }),
  setFontFamily: (f) => set({ fontFamily: f }),
  setFontStyle: (s) => set({ fontStyle: s }),
  setSelectedId: (id) => set({ selectedId: id }),

  addAnnotation: (tabId, annotation) => {
    set((state) => ({
      tabs: state.tabs.map((t) =>
        t.id === tabId
          ? {
              ...t,
              annotationHistory: [...t.annotationHistory, t.annotations].slice(-MAX_HISTORY),
              annotationFuture: [],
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
              annotationHistory: [...t.annotationHistory, t.annotations].slice(-MAX_HISTORY),
              annotationFuture: [],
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
              annotationHistory: [...t.annotationHistory, t.annotations].slice(-MAX_HISTORY),
              annotationFuture: [],
              annotations: t.annotations.filter((a) => a.id !== id),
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

  undo: (tabId) => {
    set((state) => ({
      tabs: state.tabs.map((t) => {
        if (t.id !== tabId || t.annotationHistory.length === 0) return t
        const prev = t.annotationHistory[t.annotationHistory.length - 1]
        return {
          ...t,
          annotations: prev,
          annotationHistory: t.annotationHistory.slice(0, -1),
          annotationFuture: [t.annotations, ...t.annotationFuture].slice(0, MAX_HISTORY),
        }
      }),
    }))
  },

  redo: (tabId) => {
    set((state) => ({
      tabs: state.tabs.map((t) => {
        if (t.id !== tabId || t.annotationFuture.length === 0) return t
        const next = t.annotationFuture[0]
        return {
          ...t,
          annotations: next,
          annotationHistory: [...t.annotationHistory, t.annotations].slice(-MAX_HISTORY),
          annotationFuture: t.annotationFuture.slice(1),
        }
      }),
    }))
  },
}))
