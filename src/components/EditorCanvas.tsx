import { useEffect, useRef, useState, useCallback, type RefObject } from 'react'
import {
  Stage, Layer, Image as KonvaImage,
  Arrow, Rect, Text, Group, Circle, Line,
  Ellipse, RegularPolygon, Star, Shape, Path,
} from 'react-konva'
import type Konva from 'konva'
import type { KonvaEventObject } from 'konva/lib/Node'
import { invoke } from '@tauri-apps/api/core'
import { useEditorStore } from '../store/editorStore'
import { useLanguage } from '../context/LanguageContext'
import type { Annotation, ArrowAnnotation, BlurAnnotation, DrawAnnotation, HighlightAnnotation, ImageAnnotation, NumberAnnotation, RectAnnotation, ShapeAnnotation, StampAnnotation, TextAnnotation, TextBoxAnnotation, SpotlightAnnotation, MagnifyAnnotation } from '../types'
import { STAMPS_BY_ID, resolvePaint } from '../lib/stamps'
import { setCanvasReady } from '../lib/canvasReady'
import { createBlurredRegion } from '../lib/blur'

/**
 * Copied element (Ctrl+C / Ctrl+X). Lives outside the component so it survives
 * switching tabs and can be pasted into another one. `seq` is the Windows
 * clipboard counter at copy time: if anything else was copied since (an image
 * from the browser, a crop...), Ctrl+V pastes that instead.
 */
const elementClip: { anns: Annotation[]; seq: number; offset: number } = { anns: [], seq: -1, offset: 0 }

type Box = { x: number; y: number; width: number; height: number }
type AlignMode = 'left' | 'hcenter' | 'right' | 'top' | 'vmiddle' | 'bottom' | 'hdistribute' | 'vdistribute'

function isTypingTarget(): boolean {
  const el = document.activeElement as HTMLElement | null
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)
}

interface EditorCanvasProps {
  tabId: string
  dataUrl: string
  annotations: Annotation[]
  stageRef?: RefObject<Konva.Stage | null>
  onCopy?: () => void
  onSave?: () => void
}

interface DrawingState {
  startX: number
  startY: number
  currentX: number
  currentY: number
}

interface TextEditState {
  cssX: number
  cssY: number
  imageX: number
  imageY: number
}

interface CropRect {
  x: number
  y: number
  width: number
  height: number
}

const BADGE_RADIUS = 16
const badgeRadius = (ann: NumberAnnotation) => ann.radius ?? BADGE_RADIUS
const ZOOM_STEP = 1.5

function applyMoveDelta(ann: Annotation, dx: number, dy: number): Annotation {
  if (ann.type === 'arrow') {
    return {
      ...ann, x1: ann.x1 + dx, y1: ann.y1 + dy, x2: ann.x2 + dx, y2: ann.y2 + dy,
      ...(ann.cx !== undefined && ann.cy !== undefined ? { cx: ann.cx + dx, cy: ann.cy + dy } : {}),
    }
  }
  if (ann.type === 'draw') return { ...ann, points: ann.points.map((v, i) => i % 2 === 0 ? v + dx : v + dy) }
  if (ann.type === 'rect') return { ...ann, x: ann.x + dx, y: ann.y + dy }
  if (ann.type === 'text') return { ...ann, x: ann.x + dx, y: ann.y + dy }
  if (ann.type === 'number') return { ...ann, x: ann.x + dx, y: ann.y + dy }
  if (ann.type === 'textbox') return { ...ann, x: ann.x + dx, y: ann.y + dy }
  return { ...ann, x: ann.x + dx, y: ann.y + dy }
}

function annotationBounds(ann: Annotation): { x: number; y: number; width: number; height: number } {
  if (ann.type === 'arrow') {
    return {
      x: Math.min(ann.x1, ann.x2), y: Math.min(ann.y1, ann.y2),
      width: Math.abs(ann.x2 - ann.x1), height: Math.abs(ann.y2 - ann.y1),
    }
  }
  if (ann.type === 'draw') {
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity
    for (let i = 0; i < ann.points.length; i += 2) {
      const px = ann.points[i], py = ann.points[i + 1]
      if (px < minX) minX = px
      if (px > maxX) maxX = px
      if (py < minY) minY = py
      if (py > maxY) maxY = py
    }
    return { x: minX, y: minY, width: maxX - minX, height: maxY - minY }
  }
  if (ann.type === 'text' || ann.type === 'number') return { x: ann.x, y: ann.y, width: 1, height: 1 }
  return { x: ann.x, y: ann.y, width: ann.width, height: ann.height }
}

function boundsIntersect(b: { x: number; y: number; width: number; height: number }, w: number, h: number) {
  return b.x < w && b.x + b.width > 0 && b.y < h && b.y + b.height > 0
}

type Rotatable = RectAnnotation | TextBoxAnnotation | BlurAnnotation | ImageAnnotation | ShapeAnnotation | HighlightAnnotation | StampAnnotation | SpotlightAnnotation

function hasRotation(ann: Annotation): ann is Rotatable {
  return ann.type === 'rect' || ann.type === 'textbox' || ann.type === 'blur'
    || ann.type === 'image' || ann.type === 'shape' || ann.type === 'highlight' || ann.type === 'stamp' || ann.type === 'spotlight'
}

/** Rotates a point (relative to a pivot) by `deg` degrees (clockwise, Konva convention). */
function rotateAround(cx: number, cy: number, localX: number, localY: number, deg: number) {
  const rad = (deg * Math.PI) / 180
  const cos = Math.cos(rad), sin = Math.sin(rad)
  return {
    x: cx + localX * cos - localY * sin,
    y: cy + localX * sin + localY * cos,
  }
}

let measureCanvas: HTMLCanvasElement | null = null

/** Estimates the on-screen box of a plain text annotation (Konva.Text has no fixed size). */
function measureTextBox(text: string, fontSize: number, fontFamily: string, fontStyle: string) {
  if (!measureCanvas) measureCanvas = document.createElement('canvas')
  const ctx = measureCanvas.getContext('2d')!
  const weight = fontStyle.includes('bold') ? 'bold' : 'normal'
  const style = fontStyle.includes('italic') ? 'italic' : 'normal'
  ctx.font = `${style} ${weight} ${fontSize}px ${fontFamily}`
  const lines = text.split('\n')
  const width = Math.max(1, ...lines.map((l) => ctx.measureText(l).width))
  const height = fontSize * 1.3 * lines.length
  return { width, height }
}

function computeResize(originAnn: Annotation, handle: string, dx: number, dy: number): Annotation {
  if (originAnn.type === 'arrow') {
    if (handle === 'p1') return { ...originAnn, x1: originAnn.x1 + dx, y1: originAnn.y1 + dy }
    if (handle === 'p2') return { ...originAnn, x2: originAnn.x2 + dx, y2: originAnn.y2 + dy }
    if (handle === 'p3' && originAnn.cx !== undefined && originAnn.cy !== undefined) {
      return { ...originAnn, cx: originAnn.cx + dx, cy: originAnn.cy + dy }
    }
    return originAnn
  }
  if (originAnn.type === 'magnify' && handle === 'src') {
    return { ...originAnn, sx: originAnn.sx + dx, sy: originAnn.sy + dy }
  }
  if (originAnn.type === 'number') {
    // Number badges grow/shrink around their center.
    const sx = handle.includes('w') ? -dx : dx
    const sy = handle.includes('n') ? -dy : dy
    const radius = Math.min(300, Math.max(6, badgeRadius(originAnn) + Math.max(sx, sy)))
    return { ...originAnn, radius }
  }
  if (originAnn.type === 'stamp' || originAnn.type === 'magnify') {
    // Stamps and magnifier lenses keep their proportions: scale by the larger drag component and
    // keep the corner opposite the dragged handle fixed.
    const o = originAnn
    const sx = handle.includes('w') ? -dx : dx
    const sy = handle.includes('n') ? -dy : dy
    const scale = Math.max(10 / Math.min(o.width, o.height), 1 + Math.max(sx / o.width, sy / o.height))
    const width = o.width * scale, height = o.height * scale
    const x = handle.includes('w') ? o.x + o.width - width : o.x
    const y = handle.includes('n') ? o.y + o.height - height : o.y
    return { ...o, x, y, width, height }
  }
  if (originAnn.type === 'rect' || originAnn.type === 'blur' || originAnn.type === 'textbox' || originAnn.type === 'image' || originAnn.type === 'shape' || originAnn.type === 'highlight' || originAnn.type === 'spotlight') {
    const o = originAnn as RectAnnotation | BlurAnnotation | TextBoxAnnotation | ImageAnnotation | ShapeAnnotation | HighlightAnnotation | SpotlightAnnotation
    let { x, y, width, height } = o
    if (handle === 'nw') { x += dx; y += dy; width -= dx; height -= dy }
    else if (handle === 'ne') { y += dy; width += dx; height -= dy }
    else if (handle === 'sw') { x += dx; width -= dx; height += dy }
    else if (handle === 'se') { width += dx; height += dy }
    return { ...originAnn, x, y, width: Math.max(10, width), height: Math.max(10, height) } as Annotation
  }
  return originAnn
}

function clampCropRect(rect: CropRect, natW: number, natH: number) {
  const x = Math.max(0, Math.round(rect.x))
  const y = Math.max(0, Math.round(rect.y))
  const w = Math.max(1, Math.min(Math.round(rect.width), natW - x))
  const h = Math.max(1, Math.min(Math.round(rect.height), natH - y))
  return { x, y, w, h }
}

function extractRegionCanvas(src: HTMLImageElement, x: number, y: number, w: number, h: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')!
  ctx.drawImage(src, x, y, w, h, 0, 0, w, h)
  return canvas
}

export function EditorCanvas({ tabId, dataUrl, annotations, stageRef, onCopy, onSave }: EditorCanvasProps) {
  const [image, setImage] = useState<HTMLImageElement | null>(null)
  const [fitScale, setFitScale] = useState(1)
  const [userZoom, setUserZoom] = useState(1)
  const [panOffset, setPanOffset] = useState({ x: 0, y: 0 })
  const [containerSize, setContainerSize] = useState({ width: 0, height: 0 })
  const [drawing, setDrawing] = useState<DrawingState | null>(null)
  const [freehand, setFreehand] = useState<number[] | null>(null)
  const [cropRect, setCropRect] = useState<CropRect | null>(null)
  const { selectedId, setSelectedId } = useEditorStore()
  const [textEdit, setTextEdit] = useState<TextEditState | null>(null)
  const [rasterImages, setRasterImages] = useState<Map<string, HTMLImageElement>>(new Map())
  const [isPanning, setIsPanning] = useState(false)
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number } | null>(null)
  const [isDraggingAnn, setIsDraggingAnn] = useState(false)
  const [dragPreview, setDragPreview] = useState<{ id: string; ids?: string[]; dx: number; dy: number } | null>(null)
  // Multiple selection (2+ elements; `selectedId` is null meanwhile) and the rubber band drawing it.
  const [multiIds, setMultiIds] = useState<string[]>([])
  const [marquee, setMarquee] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null)
  const [resizePreview, setResizePreview] = useState<Annotation | null>(null)
  const [rotatePreview, setRotatePreview] = useState<{ id: string; rotation: number } | null>(null)
  const [textEditAnn, setTextEditAnn] = useState<TextAnnotation | null>(null)
  const [textboxSession, setTextboxSession] = useState<{
    x: number; y: number; width: number; height: number
    color: string; sw: number; fontSize: number; fontFamily: string; fontStyle: string
    outlineWidth: number; outlineColor: string; rotation: number; fill?: string
    existingId?: string; initialText: string
  } | null>(null)

  const containerRef = useRef<HTMLDivElement>(null)
  const internalStageRef = useRef<Konva.Stage>(null)
  const resolvedStageRef = stageRef ?? internalStageRef
  const textInputRef = useRef<HTMLInputElement>(null)
  const textEditAnnInputRef = useRef<HTMLInputElement>(null)
  const textboxTextareaRef = useRef<HTMLTextAreaElement>(null)
  const textCommittedRef = useRef(false)
  const textEditRef = useRef<TextEditState | null>(null)
  const textEditAnnCommittedRef = useRef(false)
  const textboxCommittedRef = useRef(false)
  const textboxSessionRef = useRef<typeof textboxSession>(null)
  const rasterImagesRef = useRef<Map<string, HTMLImageElement>>(new Map())
  const textNodeRefs = useRef<Map<string, Konva.Text>>(new Map())
  const isPanningRef = useRef(false)
  const panStartRef = useRef({ x: 0, y: 0, panX: 0, panY: 0 })
  const textClickRef = useRef<{ cssX: number; cssY: number; imageX: number; imageY: number } | null>(null)
  const panOffsetRef = useRef({ x: 0, y: 0 })
  const cropRectRef = useRef<CropRect | null>(null)
  const applyCropRef = useRef<() => void>(() => {})
  const pasteImageRef = useRef<() => void>(() => {})
  const pasteClipboardAnnotationRef = useRef<() => void>(() => {})
  const pasteRef = useRef<() => void>(() => {})
  const copyElementRef = useRef<() => void>(() => {})
  const cutElementRef = useRef<() => void>(() => {})
  const duplicateElementRef = useRef<() => void>(() => {})
  const copySelectionRef = useRef<() => void>(() => {})
  const cutSelectionRef = useRef<() => void>(() => {})
  const onCopyRef = useRef<(() => void) | undefined>(undefined)
  // Eyedropper: the base image copied to a canvas once, for fast pixel reads.
  const sampleCtxRef = useRef<CanvasRenderingContext2D | null>(null)
  const [pickerHover, setPickerHover] = useState<{ x: number; y: number; color: string } | null>(null)

  // Crop/filters replace the image: the eyedropper must read the new one.
  useEffect(() => { sampleCtxRef.current = null }, [image])
  const skipToolResetRef = useRef(false)
  const annDragRef = useRef<{
    annId: string; originAnn: Annotation
    startImgX: number; startImgY: number
    lastDx: number; lastDy: number
    /** Dragging a multiple selection: every element's original state. */
    group?: Annotation[]
  } | null>(null)
  const resizeDragRef = useRef<{
    annId: string; originAnn: Annotation; handle: string
    startImgX: number; startImgY: number
    lastResult: Annotation | null
  } | null>(null)
  const rotateDragRef = useRef<{
    annId: string; originAnn: Rotatable | TextAnnotation; centerX: number; centerY: number
    lastRotation: number
  } | null>(null)
  const textResizeDragRef = useRef<{
    annId: string; originAnn: TextAnnotation; centerX: number; centerY: number
    startDist: number; lastResult: TextAnnotation | null
  } | null>(null)
  const tabIdRef = useRef(tabId)
  const stageXRef = useRef(0)
  const stageYRef = useRef(0)
  const effectiveScaleRef = useRef(1)

  textEditRef.current = textEdit
  panOffsetRef.current = panOffset
  tabIdRef.current = tabId
  textboxSessionRef.current = textboxSession
  cropRectRef.current = cropRect

  const effectiveScale = fitScale * userZoom
  const natW = image?.naturalWidth ?? 0
  const natH = image?.naturalHeight ?? 0
  const stageX = (containerSize.width - natW * effectiveScale) / 2 + panOffset.x
  const stageY = (containerSize.height - natH * effectiveScale) / 2 + panOffset.y

  stageXRef.current = stageX
  stageYRef.current = stageY
  effectiveScaleRef.current = effectiveScale

  const {
    activeTool,
    activeColor,
    strokeWidth,
    fontSize,
    fontFamily,
    fontStyle,
    shapeKind,
    highlightOpacity,
    textOutlineWidth,
    textOutlineColor,
    fillColor,
    stampId,
    spotlightShape,
    spotlightOpacity,
    magnifyZoom,
    numberRadius,
    setActiveColor,
    addAnnotation,
    deleteAnnotation,
    nextNumberValue,
    undo,
    redo,
    setActiveTool,
    reorderAnnotation,
  } = useEditorStore()
  const { t } = useLanguage()

  useEffect(() => {
    const img = new window.Image()
    img.src = dataUrl
    img.onload = () => {
      setImage(img)
      setUserZoom(1)
      setPanOffset({ x: 0, y: 0 })
    }
  }, [dataUrl])

  useEffect(() => {
    if (!containerRef.current || !image) return
    const fit = () => {
      const { clientWidth, clientHeight } = containerRef.current!
      setContainerSize({ width: clientWidth, height: clientHeight })
      const padding = 32
      const fs = Math.min(
        (clientWidth - padding) / image.naturalWidth,
        (clientHeight - padding) / image.naturalHeight,
        1,
      )
      setFitScale(fs)
    }
    fit()
    const observer = new ResizeObserver(fit)
    observer.observe(containerRef.current)
    return () => observer.disconnect()
  }, [image])

  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    const prevent = (e: WheelEvent) => { if (e.ctrlKey) e.preventDefault() }
    const onCtxMenu = (e: MouseEvent) => {
      e.preventDefault()
      const rect = el.getBoundingClientRect()
      const MENU_W = 200, MENU_H = 220
      let x = e.clientX - rect.left
      let y = e.clientY - rect.top
      if (x + MENU_W > rect.width) x = x - MENU_W
      if (y + MENU_H > rect.height) y = y - MENU_H
      if (x < 0) x = 0
      if (y < 0) y = 0
      setCtxMenu({ x, y })
    }
    el.addEventListener('wheel', prevent, { passive: false })
    el.addEventListener('contextmenu', onCtxMenu)
    return () => {
      el.removeEventListener('wheel', prevent)
      el.removeEventListener('contextmenu', onCtxMenu)
    }
  }, [])

  // Global mouse handlers: pan + annotation move + annotation resize
  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      if (isPanningRef.current) {
        const dx = e.clientX - panStartRef.current.x
        const dy = e.clientY - panStartRef.current.y
        setPanOffset({ x: panStartRef.current.panX + dx, y: panStartRef.current.panY + dy })
        return
      }
      const containerEl = containerRef.current
      if (!containerEl) return
      const rect = containerEl.getBoundingClientRect()
      const imgX = (e.clientX - rect.left - stageXRef.current) / effectiveScaleRef.current
      const imgY = (e.clientY - rect.top - stageYRef.current) / effectiveScaleRef.current

      const drag = annDragRef.current
      if (drag) {
        drag.lastDx = imgX - drag.startImgX
        drag.lastDy = imgY - drag.startImgY
        setDragPreview({ id: drag.annId, ids: drag.group?.map((a) => a.id), dx: drag.lastDx, dy: drag.lastDy })
        return
      }

      const rotate = rotateDragRef.current
      if (rotate) {
        let deg = Math.atan2(imgY - rotate.centerY, imgX - rotate.centerX) * (180 / Math.PI) + 90
        if (e.shiftKey) deg = Math.round(deg / 15) * 15
        rotate.lastRotation = deg
        setRotatePreview({ id: rotate.annId, rotation: rotate.lastRotation })
        return
      }

      const textResize = textResizeDragRef.current
      if (textResize) {
        const dist = Math.max(1, Math.hypot(imgX - textResize.centerX, imgY - textResize.centerY))
        const scale = dist / textResize.startDist
        const newFontSize = Math.min(300, Math.max(6, Math.round(textResize.originAnn.fontSize * scale)))
        textResize.lastResult = { ...textResize.originAnn, fontSize: newFontSize }
        setResizePreview(textResize.lastResult)
        return
      }

      const resize = resizeDragRef.current
      if (!resize) return
      let dx = imgX - resize.startImgX
      let dy = imgY - resize.startImgY
      const originRotation = (resize.originAnn as { rotation?: number }).rotation ?? 0
      if (originRotation) {
        const inv = rotateAround(0, 0, dx, dy, -originRotation)
        dx = inv.x
        dy = inv.y
      }
      resize.lastResult = computeResize(resize.originAnn, resize.handle, dx, dy)
      setResizePreview(resize.lastResult)
    }

    const finalizeAnnDrag = () => {
      const drag = annDragRef.current
      if (!drag) return
      annDragRef.current = null
      setIsDraggingAnn(false)
      setDragPreview(null)
      if (Math.abs(drag.lastDx) < 1 && Math.abs(drag.lastDy) < 1) return
      if (drag.group) {
        useEditorStore.getState().updateAnnotations(
          tabIdRef.current,
          drag.group.map((a) => applyMoveDelta(a, drag.lastDx, drag.lastDy)),
        )
        return
      }
      useEditorStore.getState().updateAnnotation(
        tabIdRef.current,
        applyMoveDelta(drag.originAnn, drag.lastDx, drag.lastDy),
      )
    }

    const finalizeResize = () => {
      const resize = resizeDragRef.current
      if (!resize) return
      const result = resize.lastResult
      resizeDragRef.current = null
      setResizePreview(null)
      if (result) {
        useEditorStore.getState().updateAnnotation(tabIdRef.current, result)
        // New markers keep the size of the last one resized.
        if (result.type === 'number') useEditorStore.getState().setNumberRadius(Math.round(badgeRadius(result)))
      }
    }

    const finalizeRotate = () => {
      const rotate = rotateDragRef.current
      if (!rotate) return
      rotateDragRef.current = null
      setRotatePreview(null)
      useEditorStore.getState().updateAnnotation(tabIdRef.current, { ...rotate.originAnn, rotation: rotate.lastRotation })
    }

    const finalizeTextResize = () => {
      const textResize = textResizeDragRef.current
      if (!textResize) return
      const result = textResize.lastResult
      textResizeDragRef.current = null
      setResizePreview(null)
      if (result) useEditorStore.getState().updateAnnotation(tabIdRef.current, result)
    }

    const onUp = (e: MouseEvent) => {
      if (isPanningRef.current && (e.button === 0 || e.button === 1)) {
        isPanningRef.current = false
        setIsPanning(false)
      }
      if (e.button === 0) {
        finalizeAnnDrag()
        finalizeResize()
        finalizeRotate()
        finalizeTextResize()
      }
    }

    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
    return () => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
    }
  }, [])

  useEffect(() => {
    annotations.forEach((ann) => {
      if ((ann.type !== 'blur' && ann.type !== 'image') || rasterImagesRef.current.has(ann.id)) return
      const img = new window.Image()
      img.src = ann.imageData
      img.onload = () => {
        rasterImagesRef.current.set(ann.id, img)
        setRasterImages(new Map(rasterImagesRef.current))
      }
    })
  }, [annotations])

  useEffect(() => {
    if (textEdit) requestAnimationFrame(() => textInputRef.current?.focus())
  }, [textEdit])

  useEffect(() => {
    if (textEditAnn) {
      textEditAnnCommittedRef.current = false
      requestAnimationFrame(() => {
        textEditAnnInputRef.current?.focus()
        textEditAnnInputRef.current?.select()
      })
    }
  }, [textEditAnn])

  useEffect(() => {
    if (textboxSession) {
      textboxCommittedRef.current = false
      requestAnimationFrame(() => {
        const el = textboxTextareaRef.current
        el?.focus()
        if (textboxSession.initialText) el?.select()
        if (el) { el.style.height = 'auto'; el.style.height = `${el.scrollHeight}px` }
      })
    }
  }, [textboxSession])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { setDrawing(null); setFreehand(null); setCropRect(null); cancelText(); setCtxMenu(null); textboxCommittedRef.current = true; setTextboxSession(null) }
      if (e.key === 'Enter' && activeTool === 'crop' && cropRectRef.current) { e.preventDefault(); applyCropRef.current() }
      if ((e.key === 'Delete' || e.key === 'Backspace') && activeTool === 'select' && (selectedId || multiIds.length) && !isTypingTarget()) {
        if (multiIds.length) { useEditorStore.getState().deleteAnnotations(tabId, multiIds); setMultiIds([]) }
        else if (selectedId) { deleteAnnotation(tabId, selectedId); setSelectedId(null) }
      }
      // Ctrl+A: select every element.
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'a' && !isTypingTarget() && annotations.length) {
        e.preventDefault()
        if (activeTool !== 'select') { skipToolResetRef.current = true; setActiveTool('select') }
        selectIds(annotations.map((a) => a.id))
      }
      // Arrows move the selection (Shift: 10 px).
      if (e.key.startsWith('Arrow') && activeTool === 'select' && (selectedId || multiIds.length) && !isTypingTarget()) {
        e.preventDefault()
        const step = e.shiftKey ? 10 : 1
        const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0
        const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0
        const ids = multiIds.length ? multiIds : [selectedId!]
        useEditorStore.getState().updateAnnotations(tabId, annotations.filter((a) => ids.includes(a.id)).map((a) => applyMoveDelta(a, dx, dy)))
      }
      if ((e.metaKey || e.ctrlKey) && e.key === 'z' && !e.shiftKey) { e.preventDefault(); undo(tabId); setSelectedId(null) }
      if ((e.metaKey || e.ctrlKey) && (e.key === 'y' || (e.key === 'z' && e.shiftKey))) { e.preventDefault(); redo(tabId); setSelectedId(null) }
      if ((e.metaKey || e.ctrlKey) && e.key === '0') { e.preventDefault(); setUserZoom(1); setPanOffset({ x: 0, y: 0 }) }
      if ((e.metaKey || e.ctrlKey) && (e.key === '=' || e.key === '+')) { e.preventDefault(); window.dispatchEvent(new CustomEvent('kakera-zoom', { detail: 'in' })) }
      if ((e.metaKey || e.ctrlKey) && e.key === '-') { e.preventDefault(); window.dispatchEvent(new CustomEvent('kakera-zoom', { detail: 'out' })) }
      if ((e.metaKey || e.ctrlKey) && e.key === '1') { e.preventDefault(); window.dispatchEvent(new CustomEvent('kakera-zoom', { detail: 'fit' })) }
      const mod = e.metaKey || e.ctrlKey
      const k = e.key.toLowerCase()
      const hasSel = activeTool === 'select' && (!!selectedId || multiIds.length > 0)
      // Ctrl+C: the selected element, else the crop selection, else the whole image.
      if (mod && k === 'c' && !e.shiftKey && !isTypingTarget()) {
        e.preventDefault()
        if (hasSel) copyElementRef.current()
        else if (activeTool === 'crop' && cropRectRef.current) copySelectionRef.current()
        else onCopyRef.current?.()
      }
      // Ctrl+X: cut the selected element (or the crop selection).
      if (mod && k === 'x' && !isTypingTarget()) {
        if (hasSel) { e.preventDefault(); cutElementRef.current() }
        else if (activeTool === 'crop' && cropRectRef.current) { e.preventDefault(); cutSelectionRef.current() }
      }
      // Ctrl+D: duplicate the selected element (+16px).
      if (mod && k === 'd' && hasSel && !isTypingTarget()) {
        e.preventDefault()
        duplicateElementRef.current()
      }
      if (mod && k === 'v' && !isTypingTarget()) {
        e.preventDefault()
        pasteRef.current()
      }
      if (selectedId && activeTool === 'select' && (e.metaKey || e.ctrlKey) && (e.key === ']' || e.key === '[')) {
        e.preventDefault()
        const order = e.key === ']' ? (e.shiftKey ? 'front' : 'forward') : (e.shiftKey ? 'back' : 'backward')
        reorderAnnotation(tabId, selectedId, order)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [selectedId, multiIds, activeTool, tabId, deleteAnnotation, undo, redo, reorderAnnotation, annotations])

  useEffect(() => {
    const handle = (e: Event) => {
      if (!image) return
      const detail = (e as CustomEvent<string>).detail
      if (detail === 'reset' || detail === 'fit') { setUserZoom(1); setPanOffset({ x: 0, y: 0 }); return }
      const factor = detail === 'in' ? ZOOM_STEP : 1 / ZOOM_STEP
      const oldEffective = fitScale * userZoom
      const newEffective = Math.max(fitScale * 0.25, Math.min(fitScale * 10, oldEffective * factor))
      const newZoom = newEffective / fitScale
      const curStageX = (containerSize.width - image.naturalWidth * oldEffective) / 2 + panOffset.x
      const curStageY = (containerSize.height - image.naturalHeight * oldEffective) / 2 + panOffset.y
      const viewCX = (containerSize.width / 2 - curStageX) / oldEffective
      const viewCY = (containerSize.height / 2 - curStageY) / oldEffective
      const newStageX = containerSize.width / 2 - viewCX * newEffective
      const newStageY = containerSize.height / 2 - viewCY * newEffective
      setUserZoom(newZoom)
      setPanOffset({
        x: newStageX - (containerSize.width - image.naturalWidth * newEffective) / 2,
        y: newStageY - (containerSize.height - image.naturalHeight * newEffective) / 2,
      })
    }
    window.addEventListener('kakera-zoom', handle)
    return () => window.removeEventListener('kakera-zoom', handle)
  }, [image, fitScale, userZoom, panOffset, containerSize])

  useEffect(() => {
    if (skipToolResetRef.current) { skipToolResetRef.current = false; return }
    setSelectedId(null)
    setMultiIds([])
    setMarquee(null)
    setDrawing(null)
    setFreehand(null)
    setCropRect(null)
    textClickRef.current = null
  }, [activeTool])

  // ── Helpers ───────────────────────────────────────────────────────

  const toImgCoords = (clientX: number, clientY: number) => {
    const rect = containerRef.current!.getBoundingClientRect()
    return {
      imgX: (clientX - rect.left - stageXRef.current) / effectiveScaleRef.current,
      imgY: (clientY - rect.top - stageYRef.current) / effectiveScaleRef.current,
    }
  }

  const startPan = (clientX: number, clientY: number) => {
    isPanningRef.current = true
    setIsPanning(true)
    panStartRef.current = { x: clientX, y: clientY, panX: panOffsetRef.current.x, panY: panOffsetRef.current.y }
  }

  /** Sets the selection from a list of ids: one = normal selection, 2+ = multiple. */
  const selectIds = (ids: string[]) => {
    if (ids.length >= 2) { setSelectedId(null); setMultiIds(ids) }
    else { setMultiIds([]); setSelectedId(ids[0] ?? null) }
  }

  const startAnnDrag = (e: KonvaEventObject<MouseEvent>, ann: Annotation) => {
    e.cancelBubble = true
    if (!containerRef.current) return
    // Shift / Ctrl + click adds or removes the element from the selection.
    if ((e.evt.shiftKey || e.evt.ctrlKey) && e.evt.button === 0) {
      const current = multiIds.length ? multiIds : selectedId ? [selectedId] : []
      selectIds(current.includes(ann.id) ? current.filter((id) => id !== ann.id) : [...current, ann.id])
      return
    }
    const inGroup = multiIds.includes(ann.id)
    if (!inGroup) { setMultiIds([]); setSelectedId(ann.id) }
    if (e.evt.button !== 0) return
    const { imgX, imgY } = toImgCoords(e.evt.clientX, e.evt.clientY)
    annDragRef.current = {
      annId: ann.id, originAnn: { ...ann }, startImgX: imgX, startImgY: imgY, lastDx: 0, lastDy: 0,
      group: inGroup ? annotations.filter((a) => multiIds.includes(a.id)).map((a) => ({ ...a })) : undefined,
    }
    setIsDraggingAnn(true)
  }

  const startResizeDrag = (e: KonvaEventObject<MouseEvent>, ann: Annotation, handle: string) => {
    e.cancelBubble = true
    if (!containerRef.current) return
    if (e.evt.button !== 0) return
    const { imgX, imgY } = toImgCoords(e.evt.clientX, e.evt.clientY)
    resizeDragRef.current = { annId: ann.id, originAnn: { ...ann }, handle, startImgX: imgX, startImgY: imgY, lastResult: null }
  }

  const startRotateDrag = (e: KonvaEventObject<MouseEvent>, ann: Rotatable | TextAnnotation, centerX: number, centerY: number) => {
    e.cancelBubble = true
    if (!containerRef.current || e.evt.button !== 0) return
    rotateDragRef.current = { annId: ann.id, originAnn: { ...ann }, centerX, centerY, lastRotation: ann.rotation ?? 0 }
  }

  const startTextResizeDrag = (e: KonvaEventObject<MouseEvent>, ann: TextAnnotation, centerX: number, centerY: number) => {
    e.cancelBubble = true
    if (!containerRef.current || e.evt.button !== 0) return
    const { imgX, imgY } = toImgCoords(e.evt.clientX, e.evt.clientY)
    const startDist = Math.max(1, Math.hypot(imgX - centerX, imgY - centerY))
    textResizeDragRef.current = { annId: ann.id, originAnn: { ...ann }, centerX, centerY, startDist, lastResult: null }
  }

  const dispatchZoom = useCallback((detail: string) => {
    window.dispatchEvent(new CustomEvent('kakera-zoom', { detail }))
  }, [])

  const closeCtxMenu = useCallback(() => setCtxMenu(null), [])

  const getStagePos = (e: KonvaEventObject<MouseEvent>) => {
    const stage = e.target.getStage()
    const pos = stage?.getPointerPosition()
    if (!pos || !stage) return null
    return { x: (pos.x - stage.x()) / stage.scaleX(), y: (pos.y - stage.y()) / stage.scaleY() }
  }

  // ── Event handlers ────────────────────────────────────────────────

  const handleWheel = (e: KonvaEventObject<WheelEvent>) => {
    if (!e.evt.ctrlKey || !image) return
    e.evt.preventDefault()
    const stage = resolvedStageRef.current
    if (!stage) return
    const pointer = stage.getPointerPosition()
    if (!pointer) return
    const oldScale = stage.scaleX()
    const factor = e.evt.deltaY < 0 ? 1.1 : 1 / 1.1
    const newEffective = Math.max(fitScale * 0.25, Math.min(fitScale * 10, oldScale * factor))
    const imgX = (pointer.x - stage.x()) / oldScale
    const imgY = (pointer.y - stage.y()) / oldScale
    const newStageX = pointer.x - imgX * newEffective
    const newStageY = pointer.y - imgY * newEffective
    const newZoom = newEffective / fitScale
    setUserZoom(newZoom)
    setPanOffset({
      x: newStageX - (containerSize.width - image.naturalWidth * newEffective) / 2,
      y: newStageY - (containerSize.height - image.naturalHeight * newEffective) / 2,
    })
  }

  const handleMouseDown = (e: KonvaEventObject<MouseEvent>) => {
    if (ctxMenu) { setCtxMenu(null); return }
    if (e.evt.button === 2) return
    if (e.evt.button === 1) { e.evt.preventDefault(); startPan(e.evt.clientX, e.evt.clientY); return }
    if (activeTool === 'move') { startPan(e.evt.clientX, e.evt.clientY); return }
    if (activeTool === 'select') {
      // Empty area: start a rubber band (Shift/Ctrl keeps the current selection).
      if (!e.evt.shiftKey && !e.evt.ctrlKey) { setSelectedId(null); setMultiIds([]) }
      const pos = getStagePos(e)
      if (pos && e.evt.button === 0) setMarquee({ x0: pos.x, y0: pos.y, x1: pos.x, y1: pos.y })
      return
    }
    if (activeTool === 'zoom') {
      const stage = resolvedStageRef.current
      if (!stage || !image) return
      const pointer = stage.getPointerPosition()
      if (!pointer) return
      const oldEffective = effectiveScale
      const newEffective = Math.max(fitScale * 0.25, Math.min(fitScale * 10, oldEffective * ZOOM_STEP))
      const imgX = (pointer.x - stage.x()) / oldEffective
      const imgY = (pointer.y - stage.y()) / oldEffective
      const newStageX = pointer.x - imgX * newEffective
      const newStageY = pointer.y - imgY * newEffective
      setUserZoom(newEffective / fitScale)
      setPanOffset({
        x: newStageX - (containerSize.width - image.naturalWidth * newEffective) / 2,
        y: newStageY - (containerSize.height - image.naturalHeight * newEffective) / 2,
      })
      return
    }
    if (textEdit) return
    const pos = getStagePos(e)
    if (!pos) return
    if (activeTool === 'text') {
      const stagePos = e.target.getStage()!.getPointerPosition()!
      textClickRef.current = { cssX: stagePos.x, cssY: stagePos.y, imageX: pos.x, imageY: pos.y }
      return
    }
    if (activeTool === 'number') {
      addAnnotation(tabId, { id: crypto.randomUUID(), type: 'number', color: activeColor, x: pos.x, y: pos.y, value: nextNumberValue(tabId), radius: numberRadius })
      return
    }
    if (activeTool === 'stamp') {
      // Size relative to the image so stamps read the same on small and 4K captures.
      const size = Math.round(Math.max(28, Math.min(natW, natH) * 0.06))
      addAnnotation(tabId, {
        id: crypto.randomUUID(), type: 'stamp', stampId, color: activeColor,
        x: pos.x - size / 2, y: pos.y - size / 2, width: size, height: size,
      })
      return
    }
    if (activeTool === 'draw') {
      setFreehand([pos.x, pos.y])
      return
    }
    if (activeTool === 'eyedropper') {
      const color = samplePixel(pos.x, pos.y)
      if (color) {
        setActiveColor(color)
        flashStatus(`${t.eyedropperPicked} ${color}`)
      }
      return
    }
    if (activeTool === 'crop' && cropRect) setCropRect(null)
    setDrawing({ startX: pos.x, startY: pos.y, currentX: pos.x, currentY: pos.y })
  }

  /** Hex color of the base image at image coordinates, or null outside it. */
  const samplePixel = (x: number, y: number): string | null => {
    if (!image || x < 0 || y < 0 || x >= natW || y >= natH) return null
    if (!sampleCtxRef.current) {
      const c = document.createElement('canvas')
      c.width = natW
      c.height = natH
      const ctx = c.getContext('2d', { willReadFrequently: true })!
      ctx.drawImage(image, 0, 0)
      sampleCtxRef.current = ctx
    }
    const [r, g, b] = sampleCtxRef.current.getImageData(Math.floor(x), Math.floor(y), 1, 1).data
    return '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')
  }

  const handleMouseMove = (e: KonvaEventObject<MouseEvent>) => {
    if (marquee) {
      const pos = getStagePos(e)
      if (pos) setMarquee((m) => m ? { ...m, x1: pos.x, y1: pos.y } : m)
      return
    }
    if (activeTool === 'eyedropper') {
      const pos = getStagePos(e)
      const pointer = e.target.getStage()?.getPointerPosition()
      const color = pos ? samplePixel(pos.x, pos.y) : null
      setPickerHover(color && pointer ? { x: pointer.x, y: pointer.y, color } : null)
    }
    if (freehand) {
      const pos = getStagePos(e)
      if (!pos) return
      setFreehand((pts) => pts ? [...pts, pos.x, pos.y] : pts)
      return
    }
    if (!drawing) return
    const pos = getStagePos(e)
    if (!pos) return
    setDrawing((d) => d ? { ...d, currentX: pos.x, currentY: pos.y } : null)
  }

  const handleMouseUp = async (e?: KonvaEventObject<MouseEvent>) => {
    if (marquee) {
      const m = marquee
      setMarquee(null)
      const box = { x: Math.min(m.x0, m.x1), y: Math.min(m.y0, m.y1), width: Math.abs(m.x1 - m.x0), height: Math.abs(m.y1 - m.y0) }
      if (box.width < 3 && box.height < 3) return
      const hit = annotations
        .filter((a) => {
          const b = boxOf(a)
          return b.x < box.x + box.width && b.x + b.width > box.x && b.y < box.y + box.height && b.y + b.height > box.y
        })
        .map((a) => a.id)
      const keep = e?.evt.shiftKey || e?.evt.ctrlKey ? (multiIds.length ? multiIds : selectedId ? [selectedId] : []) : []
      selectIds([...new Set([...keep, ...hit])])
      return
    }
    if (activeTool === 'text' && textClickRef.current && !textEdit) {
      const tc = textClickRef.current
      textClickRef.current = null
      textCommittedRef.current = false
      setTextEdit({ cssX: tc.cssX, cssY: tc.cssY, imageX: tc.imageX, imageY: tc.imageY })
      return
    }
    if (activeTool === 'draw' && freehand) {
      if (freehand.length >= 4) {
        addAnnotation(tabId, { id: crypto.randomUUID(), type: 'draw', color: activeColor, strokeWidth: Math.max(1, strokeWidth), points: freehand })
      }
      setFreehand(null)
      return
    }
    if (!drawing) return
    const { startX, startY, currentX, currentY } = drawing
    const dist = Math.hypot(currentX - startX, currentY - startY)
    if (dist > 5) {
      if (activeTool === 'arrow' || activeTool === 'line' || activeTool === 'curve') {
        const base = { id: crypto.randomUUID(), type: 'arrow' as const, color: activeColor, strokeWidth: Math.max(1, strokeWidth), x1: startX, y1: startY, x2: currentX, y2: currentY }
        if (activeTool === 'line') {
          addAnnotation(tabId, { ...base, head: 'none' })
        } else if (activeTool === 'curve') {
          // Start with a gentle bend: the midpoint pushed sideways by 20% of the length.
          const len = Math.hypot(currentX - startX, currentY - startY)
          const nx = -(currentY - startY) / len, ny = (currentX - startX) / len
          addAnnotation(tabId, { ...base, cx: (startX + currentX) / 2 + nx * len * 0.2, cy: (startY + currentY) / 2 + ny * len * 0.2 })
        } else {
          addAnnotation(tabId, base)
        }
      } else if (activeTool === 'spotlight') {
        addAnnotation(tabId, {
          id: crypto.randomUUID(), type: 'spotlight', shape: spotlightShape, opacity: spotlightOpacity,
          x: Math.min(startX, currentX), y: Math.min(startY, currentY),
          width: Math.abs(currentX - startX), height: Math.abs(currentY - startY),
        })
      } else if (activeTool === 'magnify') {
        // Drag = the spot to magnify (center + radius). The lens goes beside it.
        const r = Math.max(12, dist)
        const R = Math.min(r * magnifyZoom, Math.min(natW, natH) * 0.35)
        let lx = startX + r + R + 24
        if (lx + R > natW) lx = startX - r - R - 24
        lx = Math.max(R, Math.min(natW - R, lx))
        const ly = Math.max(R, Math.min(natH - R, startY))
        addAnnotation(tabId, {
          id: crypto.randomUUID(), type: 'magnify', color: activeColor, strokeWidth: Math.max(2, strokeWidth),
          zoom: R / r, sx: startX, sy: startY, x: lx - R, y: ly - R, width: R * 2, height: R * 2,
        })
      } else if (activeTool === 'rect') {
        addAnnotation(tabId, { id: crypto.randomUUID(), type: 'rect', color: activeColor, strokeWidth, fill: fillColor ?? undefined, x: Math.min(startX, currentX), y: Math.min(startY, currentY), width: Math.abs(currentX - startX), height: Math.abs(currentY - startY) })
      } else if (activeTool === 'blur' && image) {
        const x = Math.min(startX, currentX), y = Math.min(startY, currentY)
        const width = Math.abs(currentX - startX), height = Math.abs(currentY - startY)
        const imageData = await createBlurredRegion(image, x, y, width, height)
        addAnnotation(tabId, { id: crypto.randomUUID(), type: 'blur', x, y, width, height, imageData })
      } else if (activeTool === 'textbox') {
        const x = Math.min(startX, currentX), y = Math.min(startY, currentY)
        const width = Math.abs(currentX - startX), height = Math.abs(currentY - startY)
        setTextboxSession({ x, y, width, height, color: activeColor, sw: strokeWidth, fontSize, fontFamily, fontStyle, outlineWidth: textOutlineWidth, outlineColor: textOutlineColor, rotation: 0, fill: fillColor ?? undefined, initialText: '' })
      } else if (activeTool === 'crop') {
        setCropRect({ x: Math.min(startX, currentX), y: Math.min(startY, currentY), width: Math.abs(currentX - startX), height: Math.abs(currentY - startY) })
      } else if (activeTool === 'shape') {
        addAnnotation(tabId, {
          id: crypto.randomUUID(), type: 'shape', shapeKind, color: activeColor, strokeWidth, fill: fillColor ?? undefined,
          x: Math.min(startX, currentX), y: Math.min(startY, currentY),
          width: Math.abs(currentX - startX), height: Math.abs(currentY - startY),
        })
      } else if (activeTool === 'highlight') {
        addAnnotation(tabId, {
          id: crypto.randomUUID(), type: 'highlight', color: activeColor, opacity: highlightOpacity,
          x: Math.min(startX, currentX), y: Math.min(startY, currentY),
          width: Math.abs(currentX - startX), height: Math.abs(currentY - startY),
        })
      }
    }
    setDrawing(null)
  }

  // ── Text overlay ──────────────────────────────────────────────────

  const finishText = (value: string) => {
    if (textCommittedRef.current) return
    textCommittedRef.current = true
    const te = textEditRef.current
    setTextEdit(null)
    if (te && value.trim()) {
      addAnnotation(tabId, {
        id: crypto.randomUUID(), type: 'text', color: activeColor, fontSize, fontFamily, fontStyle,
        outlineWidth: textOutlineWidth, outlineColor: textOutlineColor,
        x: te.imageX, y: te.imageY, text: value.trim(),
      })
    }
  }

  const cancelText = () => { textCommittedRef.current = true; setTextEdit(null) }

  const startEditText = (e: KonvaEventObject<MouseEvent>, ann: TextAnnotation) => {
    e.cancelBubble = true
    setTextEditAnn(ann)
  }

  const finishEditText = (value: string) => {
    if (textEditAnnCommittedRef.current) return
    textEditAnnCommittedRef.current = true
    const ann = textEditAnn
    setTextEditAnn(null)
    if (ann && value.trim()) {
      useEditorStore.getState().updateAnnotation(tabId, { ...ann, text: value.trim() })
    }
  }

  const startTextboxEdit = (e: KonvaEventObject<MouseEvent>, ann: TextBoxAnnotation) => {
    e.cancelBubble = true
    setTextboxSession({
      x: ann.x, y: ann.y, width: ann.width, height: ann.height,
      color: ann.color, sw: ann.strokeWidth,
      fontSize: ann.fontSize, fontFamily: ann.fontFamily, fontStyle: ann.fontStyle,
      outlineWidth: ann.outlineWidth ?? 0, outlineColor: ann.outlineColor ?? '#000000', rotation: ann.rotation ?? 0,
      fill: ann.fill,
      existingId: ann.id, initialText: ann.text,
    })
  }

  const finishTextbox = (value: string) => {
    if (textboxCommittedRef.current) return
    textboxCommittedRef.current = true
    const session = textboxSessionRef.current
    const el = textboxTextareaRef.current
    const renderedHeight = el ? el.getBoundingClientRect().height / effectiveScaleRef.current : null
    setTextboxSession(null)
    if (!session) return
    const text = value.trim()
    const height = renderedHeight ? Math.max(session.height, renderedHeight) : session.height
    if (session.existingId) {
      if (text) {
        useEditorStore.getState().updateAnnotation(tabIdRef.current, {
          id: session.existingId, type: 'textbox', color: session.color, strokeWidth: session.sw,
          fontSize: session.fontSize, fontFamily: session.fontFamily, fontStyle: session.fontStyle,
          outlineWidth: session.outlineWidth, outlineColor: session.outlineColor, rotation: session.rotation, fill: session.fill,
          x: session.x, y: session.y, width: session.width, height, text,
        })
      }
    } else if (text) {
      useEditorStore.getState().addAnnotation(tabIdRef.current, {
        id: crypto.randomUUID(), type: 'textbox', color: session.color, strokeWidth: session.sw,
        fontSize: session.fontSize, fontFamily: session.fontFamily, fontStyle: session.fontStyle,
        outlineWidth: session.outlineWidth, outlineColor: session.outlineColor, rotation: session.rotation, fill: session.fill,
        x: session.x, y: session.y, width: session.width, height, text,
      })
    }
  }

  // ── Crop ──────────────────────────────────────────────────────────

  const applyCrop = () => {
    const rect = cropRectRef.current
    if (!rect || !image) return
    const { x, y, w: pw, h: ph } = clampCropRect(rect, image.naturalWidth, image.naturalHeight)
    const canvas = extractRegionCanvas(image, x, y, pw, ph)
    const newAnnotations = annotations
      .map((a) => applyMoveDelta(a, -x, -y))
      .filter((a) => boundsIntersect(annotationBounds(a), pw, ph))
    useEditorStore.getState().replaceScreenshot(
      tabIdRef.current,
      { dataUrl: canvas.toDataURL(), width: pw, height: ph, capturedAt: new Date() },
      newAnnotations,
    )
    setCropRect(null)
    setSelectedId(null)
    setActiveTool('move')
  }

  applyCropRef.current = applyCrop

  const flashStatus = (msg: string) => {
    useEditorStore.getState().setStatus(msg)
    setTimeout(() => useEditorStore.getState().setStatus(null), 2000)
  }

  /** Reads the text inside the crop selection (OCR); the dialog lives in App. */
  const ocrSelection = () => {
    const rect = cropRectRef.current
    if (!rect || !image) return
    const { x, y, w: pw, h: ph } = clampCropRect(rect, image.naturalWidth, image.naturalHeight)
    const canvas = extractRegionCanvas(image, x, y, pw, ph)
    window.dispatchEvent(new CustomEvent('kakera-ocr', { detail: canvas.toDataURL('image/png') }))
  }

  const copySelection = async () => {
    const rect = cropRectRef.current
    if (!rect || !image) return
    const { x, y, w: pw, h: ph } = clampCropRect(rect, image.naturalWidth, image.naturalHeight)
    const canvas = extractRegionCanvas(image, x, y, pw, ph)
    try {
      await invoke('copy_to_clipboard', { data: canvas.toDataURL() })
      flashStatus(t.copiedToClipboard)
    } catch (err) {
      flashStatus(`${t.copyFailed}: ${err}`)
    }
  }

  const cutSelection = async () => {
    const rect = cropRectRef.current
    if (!rect || !image) return
    const { x, y, w: pw, h: ph } = clampCropRect(rect, image.naturalWidth, image.naturalHeight)
    const regionCanvas = extractRegionCanvas(image, x, y, pw, ph)
    try {
      await invoke('copy_to_clipboard', { data: regionCanvas.toDataURL() })
    } catch (err) {
      flashStatus(`${t.copyFailed}: ${err}`)
      return
    }
    const fullCanvas = document.createElement('canvas')
    fullCanvas.width = image.naturalWidth
    fullCanvas.height = image.naturalHeight
    const ctx = fullCanvas.getContext('2d')!
    ctx.drawImage(image, 0, 0)
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(x, y, pw, ph)
    useEditorStore.getState().replaceScreenshot(
      tabIdRef.current,
      { dataUrl: fullCanvas.toDataURL(), width: image.naturalWidth, height: image.naturalHeight, capturedAt: new Date() },
      annotations,
    )
    flashStatus(t.copiedToClipboard)
    setCropRect(null)
    setSelectedId(null)
  }

  // ── Paste ─────────────────────────────────────────────────────────

  const pasteImage = async () => {
    if (!image) return
    let dataUrl: string | null
    try {
      dataUrl = await invoke<string | null>('read_clipboard_image')
    } catch (err) {
      flashStatus(`${t.pasteFailed}: ${err}`)
      return
    }
    if (!dataUrl) { flashStatus(t.clipboardNoImage); return }
    const img = await new Promise<HTMLImageElement>((resolve) => {
      const i = new window.Image()
      i.onload = () => resolve(i)
      i.src = dataUrl as string
    })
    let w = img.naturalWidth
    let h = img.naturalHeight
    if (w > natW || h > natH) {
      const scale = Math.min(natW / w, natH / h)
      w *= scale
      h *= scale
    }
    const id = crypto.randomUUID()
    rasterImagesRef.current.set(id, img)
    setRasterImages(new Map(rasterImagesRef.current))
    addAnnotation(tabIdRef.current, {
      id, type: 'image', imageData: dataUrl,
      x: (natW - w) / 2, y: (natH - h) / 2, width: w, height: h,
    })
    skipToolResetRef.current = true
    setActiveTool('select')
    setSelectedId(id)
  }

  pasteImageRef.current = pasteImage

  const pasteClipboardAnnotation = () => {
    if (elementClip.anns.length === 0) return
    elementClip.offset += 16
    const offset = elementClip.offset
    const pasted = elementClip.anns.map((a) => ({ ...applyMoveDelta(a, offset, offset), id: crypto.randomUUID() }))
    useEditorStore.getState().addAnnotations(tabIdRef.current, pasted)
    skipToolResetRef.current = true
    setActiveTool('select')
    selectIds(pasted.map((a) => a.id))
  }

  pasteClipboardAnnotationRef.current = pasteClipboardAnnotation

  /**
   * Ctrl+V / toolbar "Paste": whatever was copied last wins - a copied element,
   * unless something else went into the system clipboard after it.
   */
  pasteRef.current = async () => {
    if (elementClip.anns.length) {
      const seq = await invoke<number>('clipboard_sequence').catch(() => elementClip.seq)
      if (seq === elementClip.seq) { pasteClipboardAnnotationRef.current(); return }
      elementClip.anns = []
    }
    pasteImageRef.current()
  }

  // Toolbar "Paste" button (App dispatches this while a tab is open).
  useEffect(() => {
    const onPaste = () => pasteRef.current()
    window.addEventListener('kakera-paste', onPaste)
    return () => window.removeEventListener('kakera-paste', onPaste)
  }, [])

  /** The selected elements, in layer order (one or many). */
  const selectedAnns = () => {
    const ids = multiIds.length ? multiIds : selectedId ? [selectedId] : []
    return annotations.filter((a) => ids.includes(a.id))
  }

  const copySelectedAnnotation = () => {
    const anns = selectedAnns()
    if (anns.length === 0) return
    elementClip.anns = anns.map((a) => ({ ...a }))
    elementClip.offset = 0
    invoke<number>('clipboard_sequence').then((n) => { elementClip.seq = n }).catch(() => {})
    flashStatus(anns.length > 1 ? t.elementsCopied.replace('{n}', String(anns.length)) : t.elementCopied)
  }

  const cutSelectedAnnotation = () => {
    const anns = selectedAnns()
    if (anns.length === 0) return
    copySelectedAnnotation()
    useEditorStore.getState().deleteAnnotations(tabIdRef.current, anns.map((a) => a.id))
    selectIds([])
  }

  const duplicateSelectedAnnotation = () => {
    const copies = selectedAnns().map((a) => ({ ...applyMoveDelta(a, 16, 16), id: crypto.randomUUID() }))
    if (copies.length === 0) return
    useEditorStore.getState().addAnnotations(tabIdRef.current, copies)
    selectIds(copies.map((a) => a.id))
  }

  /** Box of an element for selection/alignment (text measured from its Konva node). */
  const boxOf = (ann: Annotation): Box => {
    if (ann.type === 'text') {
      const node = textNodeRefs.current.get(ann.id)
      return { x: ann.x, y: ann.y, width: node?.width() ?? 1, height: node?.height() ?? 1 }
    }
    if (ann.type === 'number') {
      const r = badgeRadius(ann)
      return { x: ann.x - r, y: ann.y - r, width: r * 2, height: r * 2 }
    }
    return annotationBounds(ann)
  }

  /** Aligns (or spaces evenly) the selected elements against their common box. */
  const alignSelection = (mode: AlignMode) => {
    const anns = selectedAnns()
    if (anns.length < 2) return
    const boxes = anns.map(boxOf)
    const left = Math.min(...boxes.map((b) => b.x))
    const top = Math.min(...boxes.map((b) => b.y))
    const right = Math.max(...boxes.map((b) => b.x + b.width))
    const bottom = Math.max(...boxes.map((b) => b.y + b.height))
    const moved: Annotation[] = []
    if (mode === 'hdistribute' || mode === 'vdistribute') {
      const horiz = mode === 'hdistribute'
      const order = anns.map((a, i) => ({ a, b: boxes[i] }))
        .sort((p, q) => horiz ? p.b.x - q.b.x : p.b.y - q.b.y)
      const total = order.reduce((n, p) => n + (horiz ? p.b.width : p.b.height), 0)
      const gap = ((horiz ? right - left : bottom - top) - total) / (order.length - 1)
      let cursor = horiz ? left : top
      for (const { a, b } of order) {
        moved.push(horiz ? applyMoveDelta(a, cursor - b.x, 0) : applyMoveDelta(a, 0, cursor - b.y))
        cursor += (horiz ? b.width : b.height) + gap
      }
    } else {
      anns.forEach((a, i) => {
        const b = boxes[i]
        const dx = mode === 'left' ? left - b.x : mode === 'right' ? right - (b.x + b.width)
          : mode === 'hcenter' ? (left + right) / 2 - (b.x + b.width / 2) : 0
        const dy = mode === 'top' ? top - b.y : mode === 'bottom' ? bottom - (b.y + b.height)
          : mode === 'vmiddle' ? (top + bottom) / 2 - (b.y + b.height / 2) : 0
        moved.push(applyMoveDelta(a, dx, dy))
      })
    }
    useEditorStore.getState().updateAnnotations(tabIdRef.current, moved)
  }

  copyElementRef.current = copySelectedAnnotation
  cutElementRef.current = cutSelectedAnnotation
  duplicateElementRef.current = duplicateSelectedAnnotation
  copySelectionRef.current = copySelection
  cutSelectionRef.current = cutSelection
  onCopyRef.current = onCopy

  // Tells "Save all" when this tab is fully drawn and can be exported.
  useEffect(() => {
    const loaded = annotations.every((a) => (a.type !== 'blur' && a.type !== 'image') || rasterImages.has(a.id))
    if (image && containerSize.width > 0 && loaded) setCanvasReady(tabId)
    return () => setCanvasReady(null)
  }, [image, containerSize.width, annotations, rasterImages, tabId])

  // ── Cursor ────────────────────────────────────────────────────────

  const cursorMap: Record<string, string> = {
    move: 'grab', select: 'default', crop: 'crosshair', arrow: 'crosshair', rect: 'crosshair', draw: 'crosshair',
    shape: 'crosshair', highlight: 'crosshair',
    text: 'text', textbox: 'crosshair', number: 'crosshair', stamp: 'copy', line: 'crosshair', curve: 'crosshair', spotlight: 'crosshair', magnify: 'zoom-in', eyedropper: 'crosshair', blur: 'crosshair', zoom: 'zoom-in',
  }
  const cursor = (isPanning || isDraggingAnn) ? 'grabbing' : (cursorMap[activeTool] ?? 'default')

  // ── Annotation rendering ──────────────────────────────────────────

  const isSel = (id: string) => (selectedId === id || multiIds.includes(id)) && activeTool === 'select'
  const pd = (id: string) => dragPreview && (dragPreview.id === id || dragPreview.ids?.includes(id))
    ? { dx: dragPreview.dx, dy: dragPreview.dy } : { dx: 0, dy: 0 }
  // Return live annotation (resize preview if active, else committed)
  const liveAnn = (ann: Annotation) => {
    if (resizePreview?.id === ann.id) return resizePreview
    if (rotatePreview?.id === ann.id) return { ...ann, rotation: rotatePreview.rotation }
    return ann
  }

  // Near-transparent fill keeps the interior of unfilled shapes clickable.
  const NO_FILL = 'rgba(0,0,0,0.001)'

  // Selection is shown as a cyan glow so the element keeps its real color and
  // stroke width while selected (changes from the sidebar stay visible).
  const selGlow = (id: string) => isSel(id)
    ? { shadowColor: '#4fc3f7', shadowBlur: 12, shadowOpacity: 1, shadowEnabled: true }
    : {}

  // Stroke props for rect/shape: a borderless, unfilled element would be invisible
  // while selected, so draw a thin dashed outline in that case.
  const strokeProps = (ann: { id: string; color: string; strokeWidth: number; fill?: string }) =>
    isSel(ann.id) && ann.strokeWidth === 0 && !ann.fill
      ? { stroke: '#4fc3f7', strokeWidth: 1, dash: [4, 3] }
      : { stroke: ann.color, strokeWidth: ann.strokeWidth }

  const renderArrow = (ann: ArrowAnnotation) => {
    const a = liveAnn(ann) as ArrowAnnotation
    const { dx, dy } = pd(ann.id)
    const curved = a.cx !== undefined && a.cy !== undefined
    const head = a.head ?? 'end'
    return (
      <Arrow
        key={ann.id} id={ann.id}
        points={curved
          ? [a.x1 + dx, a.y1 + dy, a.cx! + dx, a.cy! + dy, a.x2 + dx, a.y2 + dy]
          : [a.x1 + dx, a.y1 + dy, a.x2 + dx, a.y2 + dy]}
        tension={curved ? 0.5 : 0}
        pointerAtEnding={head !== 'none'}
        pointerAtBeginning={head === 'both'}
        lineCap="round" lineJoin="round"
        stroke={ann.color}
        strokeWidth={ann.strokeWidth}
        fill={ann.color}
        {...selGlow(ann.id)}
        pointerLength={Math.max(10, ann.strokeWidth * 3)}
        pointerWidth={Math.max(8, ann.strokeWidth * 2.5)}
        hitStrokeWidth={Math.max(20, ann.strokeWidth * 4)}
        onClick={() => { if (activeTool === 'select') setSelectedId(ann.id) }}
        onMouseDown={(e) => { if (activeTool === 'select') startAnnDrag(e, ann) }}
      />
    )
  }

  const renderRect = (ann: RectAnnotation) => {
    const a = liveAnn(ann) as RectAnnotation
    const { dx, dy } = pd(ann.id)
    return (
      <Rect
        key={ann.id} id={ann.id}
        x={a.x + dx + a.width / 2} y={a.y + dy + a.height / 2}
        offsetX={a.width / 2} offsetY={a.height / 2}
        rotation={a.rotation ?? 0}
        width={a.width} height={a.height}
        {...strokeProps(ann)}
        fill={ann.fill ?? NO_FILL}
        {...selGlow(ann.id)}
        onClick={() => { if (activeTool === 'select') setSelectedId(ann.id) }}
        onMouseDown={(e) => { if (activeTool === 'select') startAnnDrag(e, ann) }}
      />
    )
  }

  const renderText = (ann: TextAnnotation) => {
    if (textEditAnn?.id === ann.id) return null  // hidden while editing inline
    const a = liveAnn(ann) as TextAnnotation
    const { dx, dy } = pd(ann.id)
    const outlineW = a.outlineWidth ?? 0
    const box = measureTextBox(a.text, a.fontSize, a.fontFamily ?? 'system-ui, -apple-system, sans-serif', a.fontStyle ?? 'bold')
    return (
      <Text
        key={ann.id} id={ann.id}
        x={a.x + dx + box.width / 2} y={a.y + dy + box.height / 2}
        offsetX={box.width / 2} offsetY={box.height / 2}
        rotation={a.rotation ?? 0}
        text={a.text} fontSize={a.fontSize}
        fontFamily={a.fontFamily ?? 'system-ui, -apple-system, sans-serif'}
        fontStyle={a.fontStyle ?? 'bold'}
        fill={a.color}
        stroke={outlineW > 0 ? (a.outlineColor ?? '#000000') : undefined}
        strokeWidth={outlineW > 0 ? outlineW : undefined}
        fillAfterStrokeEnabled={outlineW > 0}
        shadowColor={isSel(ann.id) ? '#4fc3f7' : 'black'}
        shadowBlur={isSel(ann.id) ? 10 : 4}
        shadowOpacity={isSel(ann.id) ? 0.9 : 0.5}
        onClick={() => { if (activeTool === 'select') setSelectedId(ann.id) }}
        onMouseDown={(e) => {
          if (activeTool === 'select') startAnnDrag(e, ann)
          else if (activeTool === 'text') e.cancelBubble = true // don't create new text on top
        }}
        onDblClick={(e) => { if (activeTool === 'select' || activeTool === 'text') startEditText(e, ann) }}
        ref={(node) => { if (node) textNodeRefs.current.set(ann.id, node); else textNodeRefs.current.delete(ann.id) }}
      />
    )
  }

  const renderFreehand = (ann: DrawAnnotation) => {
    const { dx, dy } = pd(ann.id)
    const points = (dx || dy) ? ann.points.map((v, i) => v + (i % 2 === 0 ? dx : dy)) : ann.points
    return (
      <Line
        key={ann.id} id={ann.id}
        points={points}
        stroke={ann.color}
        strokeWidth={ann.strokeWidth}
        {...selGlow(ann.id)}
        lineCap="round" lineJoin="round" tension={0.35}
        hitStrokeWidth={Math.max(16, ann.strokeWidth * 3)}
        onClick={() => { if (activeTool === 'select') setSelectedId(ann.id) }}
        onMouseDown={(e) => { if (activeTool === 'select') startAnnDrag(e, ann) }}
      />
    )
  }

  const renderNumber = (ann: NumberAnnotation) => {
    const { dx, dy } = pd(ann.id)
    const r = badgeRadius(liveAnn(ann) as NumberAnnotation)
    const label = String(ann.value)
    // Shrink the font a bit for 3+ digit numbers so they stay inside the circle.
    const fontSize = r * (label.length >= 3 ? 0.62 : 0.8)
    return (
      <Group
        key={ann.id} id={ann.id}
        x={ann.x + dx} y={ann.y + dy}
        onClick={() => { if (activeTool === 'select') setSelectedId(ann.id) }}
        onMouseDown={(e) => { if (activeTool === 'select') startAnnDrag(e, ann) }}
      >
        <Circle radius={r} fill={ann.color}
          stroke={isSel(ann.id) ? '#4fc3f7' : undefined}
          strokeWidth={isSel(ann.id) ? 2.5 : undefined}
          shadowColor="black" shadowBlur={4} shadowOpacity={0.4}
        />
        <Text text={label} fontSize={fontSize} fontStyle="bold"
          fontFamily="system-ui, -apple-system, sans-serif" fill="white"
          align="center" verticalAlign="middle"
          width={r * 2} height={r * 2}
          offsetX={r} offsetY={r} listening={false}
        />
      </Group>
    )
  }

  const renderRaster = (ann: BlurAnnotation | ImageAnnotation) => {
    const rasterImg = rasterImages.get(ann.id)
    if (!rasterImg) return null
    const a = liveAnn(ann) as BlurAnnotation | ImageAnnotation
    const { dx, dy } = pd(ann.id)
    const gx = a.x + dx, gy = a.y + dy
    const rotation = a.rotation ?? 0
    // Same transform for the image and its selection outline: rotate around the center.
    const transform = {
      x: gx + a.width / 2, y: gy + a.height / 2,
      offsetX: a.width / 2, offsetY: a.height / 2,
      rotation,
    }
    return (
      <Group key={ann.id}>
        {/* The clip lives on an unrotated outer group in canvas coordinates, so it always
            matches the canvas edges no matter how the inner content is rotated. */}
        <Group clipFunc={(ctx: Konva.Context) => { ctx.rect(0, 0, natW, natH) }}>
          <Group
            id={ann.id}
            {...transform}
            onClick={() => { if (activeTool === 'select') setSelectedId(ann.id) }}
            onMouseDown={(e) => { if (activeTool === 'select') startAnnDrag(e, ann) }}
          >
            <KonvaImage image={rasterImg} x={0} y={0} width={a.width} height={a.height} />
          </Group>
        </Group>
        {/* The outline stays unclipped so the element's full bounds are visible while selected. */}
        {isSel(ann.id) && (
          <Group {...transform} listening={false}>
            <Rect x={0} y={0} width={a.width} height={a.height} stroke="#4fc3f7" strokeWidth={1.5} fill="transparent" />
          </Group>
        )}
      </Group>
    )
  }

  const renderTextBox = (ann: TextBoxAnnotation) => {
    if (textboxSession?.existingId === ann.id) return null
    const a = liveAnn(ann) as TextBoxAnnotation
    const { dx, dy } = pd(ann.id)
    const pad = 6
    return (
      <Group
        key={ann.id} id={ann.id}
        x={a.x + dx + a.width / 2} y={a.y + dy + a.height / 2}
        offsetX={a.width / 2} offsetY={a.height / 2}
        rotation={a.rotation ?? 0}
        onClick={() => { if (activeTool === 'select') setSelectedId(ann.id) }}
        onMouseDown={(e) => {
          if (activeTool === 'select') startAnnDrag(e, ann)
          else if (activeTool === 'textbox') e.cancelBubble = true
        }}
        onDblClick={(e) => { if (activeTool === 'select' || activeTool === 'textbox') startTextboxEdit(e, ann) }}
      >
        <Rect
          x={0} y={0} width={a.width} height={a.height}
          stroke={ann.color}
          strokeWidth={ann.strokeWidth}
          fill={ann.fill ?? NO_FILL}
          {...selGlow(ann.id)}
        />
        {/* A borderless, unfilled box would be invisible while selected: show its bounds. */}
        {isSel(ann.id) && ann.strokeWidth === 0 && (
          <Rect x={0} y={0} width={a.width} height={a.height} stroke="#4fc3f7" strokeWidth={1} dash={[4, 3]} listening={false} />
        )}
        {ann.text && (
          <Text
            x={pad} y={pad}
            width={Math.max(1, a.width - pad * 2)}
            text={ann.text}
            fontSize={ann.fontSize}
            fontFamily={ann.fontFamily ?? 'system-ui, -apple-system, sans-serif'}
            fontStyle={ann.fontStyle ?? 'bold'}
            fill={ann.color}
            stroke={(ann.outlineWidth ?? 0) > 0 ? (ann.outlineColor ?? '#000000') : undefined}
            strokeWidth={(ann.outlineWidth ?? 0) > 0 ? ann.outlineWidth : undefined}
            fillAfterStrokeEnabled={(ann.outlineWidth ?? 0) > 0}
            wrap="word"
            listening={false}
          />
        )}
      </Group>
    )
  }

  const SHAPE_NOMINAL_RADIUS = 50
  const SHAPE_SIDES: Record<string, number> = { triangle: 3, diamond: 4, pentagon: 5, hexagon: 6, octagon: 8 }

  const renderShape = (ann: ShapeAnnotation) => {
    const a = liveAnn(ann) as ShapeAnnotation
    const { dx, dy } = pd(ann.id)
    const x = a.x + dx, y = a.y + dy
    const { stroke, strokeWidth: sw, dash } = strokeProps(ann) as { stroke: string; strokeWidth: number; dash?: number[] }
    const fill = ann.fill ?? NO_FILL
    const glow = selGlow(ann.id)
    const onClick = () => { if (activeTool === 'select') setSelectedId(ann.id) }
    const onMouseDown = (e: KonvaEventObject<MouseEvent>) => { if (activeTool === 'select') startAnnDrag(e, ann) }

    if (ann.shapeKind === 'roundedRect') {
      return (
        <Rect key={ann.id} id={ann.id}
          x={x + a.width / 2} y={y + a.height / 2}
          offsetX={a.width / 2} offsetY={a.height / 2}
          rotation={a.rotation ?? 0}
          width={a.width} height={a.height}
          cornerRadius={Math.min(a.width, a.height) * 0.18}
          stroke={stroke} strokeWidth={sw} dash={dash} fill={fill} {...glow}
          onClick={onClick} onMouseDown={onMouseDown}
        />
      )
    }
    if (ann.shapeKind === 'ellipse') {
      return (
        <Ellipse key={ann.id} id={ann.id} x={x + a.width / 2} y={y + a.height / 2}
          rotation={a.rotation ?? 0}
          radiusX={a.width / 2} radiusY={a.height / 2}
          stroke={stroke} strokeWidth={sw} dash={dash} fill={fill} {...glow}
          onClick={onClick} onMouseDown={onMouseDown}
        />
      )
    }
    if (ann.shapeKind === 'speechBubble') {
      return (
        <Shape key={ann.id} id={ann.id}
          x={x + a.width / 2} y={y + a.height / 2}
          offsetX={a.width / 2} offsetY={a.height / 2}
          rotation={a.rotation ?? 0}
          sceneFunc={(ctx, shape) => {
            const w = a.width, h = a.height
            const r = Math.min(w, h) * 0.15
            const bodyH = h - h * 0.18
            ctx.beginPath()
            ctx.moveTo(r, 0)
            ctx.lineTo(w - r, 0)
            ctx.quadraticCurveTo(w, 0, w, r)
            ctx.lineTo(w, bodyH - r)
            ctx.quadraticCurveTo(w, bodyH, w - r, bodyH)
            ctx.lineTo(w * 0.4, bodyH)
            ctx.lineTo(w * 0.22, h)
            ctx.lineTo(w * 0.22, bodyH)
            ctx.lineTo(r, bodyH)
            ctx.quadraticCurveTo(0, bodyH, 0, bodyH - r)
            ctx.lineTo(0, r)
            ctx.quadraticCurveTo(0, 0, r, 0)
            ctx.closePath()
            ctx.fillStrokeShape(shape)
          }}
          stroke={stroke} strokeWidth={sw} dash={dash} fill={fill} {...glow}
          onClick={onClick} onMouseDown={onMouseDown}
        />
      )
    }

    // Polygon-based shapes: drawn at a fixed nominal radius, then non-uniformly
    // scaled to fit the box the user dragged out.
    const scaleX = a.width / (SHAPE_NOMINAL_RADIUS * 2)
    const scaleY = a.height / (SHAPE_NOMINAL_RADIUS * 2)
    return (
      <Group key={ann.id} id={ann.id} x={x + a.width / 2} y={y + a.height / 2} scaleX={scaleX} scaleY={scaleY}
        rotation={a.rotation ?? 0}
        onClick={onClick} onMouseDown={onMouseDown}
      >
        {ann.shapeKind === 'star5' || ann.shapeKind === 'star6' ? (
          <Star
            numPoints={ann.shapeKind === 'star5' ? 5 : 6}
            innerRadius={SHAPE_NOMINAL_RADIUS * 0.5} outerRadius={SHAPE_NOMINAL_RADIUS}
            stroke={stroke} strokeWidth={sw} dash={dash} strokeScaleEnabled={false}
            fill={fill} {...glow}
          />
        ) : (
          <RegularPolygon
            sides={SHAPE_SIDES[ann.shapeKind] ?? 3} radius={SHAPE_NOMINAL_RADIUS}
            stroke={stroke} strokeWidth={sw} dash={dash} strokeScaleEnabled={false}
            fill={fill} {...glow}
          />
        )}
      </Group>
    )
  }

  const renderStamp = (ann: StampAnnotation) => {
    const def = STAMPS_BY_ID[ann.stampId]
    if (!def) return null
    const a = liveAnn(ann) as StampAnnotation
    const { dx, dy } = pd(ann.id)
    const glow = selGlow(ann.id)
    return (
      <Group
        key={ann.id} id={ann.id}
        x={a.x + dx + a.width / 2} y={a.y + dy + a.height / 2}
        offsetX={a.width / 2} offsetY={a.height / 2}
        rotation={a.rotation ?? 0}
        onClick={() => { if (activeTool === 'select') setSelectedId(ann.id) }}
        onMouseDown={(e) => { if (activeTool === 'select') startAnnDrag(e, ann) }}
      >
        {/* Design grid is 24×24; scale it into the stamp's box. */}
        <Group scaleX={a.width / 24} scaleY={a.height / 24}>
          {/* Makes the whole box clickable, not just the painted strokes. */}
          <Rect width={24} height={24} fill={NO_FILL} />
          <Group x={12} y={12} offsetX={12} offsetY={12} rotation={def.rotate ?? 0} scaleX={def.flipX ? -1 : 1}>
            {def.layers.map((l, i) => (
              <Path
                key={i}
                data={l.d}
                fill={resolvePaint(l.fill, ann.color)}
                stroke={resolvePaint(l.stroke, ann.color)}
                strokeWidth={l.strokeWidth}
                lineCap="round" lineJoin="round"
                listening={false}
                {...glow}
              />
            ))}
          </Group>
        </Group>
      </Group>
    )
  }

  const renderSpotlight = (ann: SpotlightAnnotation) => {
    const a = liveAnn(ann) as SpotlightAnnotation
    const { dx, dy } = pd(ann.id)
    const cx = a.x + dx + a.width / 2, cy = a.y + dy + a.height / 2
    const rad = ((a.rotation ?? 0) * Math.PI) / 180
    const sel = isSel(ann.id)
    // The hole, in the current (translated/rotated) context. `reverse` winds it
    // opposite to the outer rectangle so the nonzero fill rule leaves it empty.
    const hole = (ctx: Konva.Context, reverse: boolean) => {
      ctx.translate(cx, cy)
      ctx.rotate(rad)
      if (a.shape === 'ellipse') {
        ctx.ellipse(0, 0, a.width / 2, a.height / 2, 0, 0, Math.PI * 2, reverse)
      } else if (reverse) {
        ctx.moveTo(-a.width / 2, -a.height / 2)
        ctx.lineTo(-a.width / 2, a.height / 2)
        ctx.lineTo(a.width / 2, a.height / 2)
        ctx.lineTo(a.width / 2, -a.height / 2)
        ctx.closePath()
      } else {
        ctx.rect(-a.width / 2, -a.height / 2, a.width, a.height)
      }
    }
    return (
      <Group key={ann.id}>
        <Shape
          id={ann.id}
          fill={`rgba(0,0,0,${a.opacity})`}
          sceneFunc={(ctx, shape) => {
            ctx.beginPath()
            ctx.rect(0, 0, natW, natH)
            ctx.save()
            hole(ctx, true)
            ctx.restore()
            ctx.fillStrokeShape(shape)
          }}
          // Only the bright area is clickable, so the dimmed part doesn't block other elements.
          hitFunc={(ctx, shape) => {
            ctx.beginPath()
            ctx.save()
            hole(ctx, false)
            ctx.restore()
            ctx.fillStrokeShape(shape)
          }}
          onClick={() => { if (activeTool === 'select') setSelectedId(ann.id) }}
          onMouseDown={(e) => { if (activeTool === 'select') startAnnDrag(e, ann) }}
        />
        {sel && (
          <Shape
            stroke="#4fc3f7" strokeWidth={1.5 / effectiveScale} dash={[6 / effectiveScale, 4 / effectiveScale]}
            listening={false}
            sceneFunc={(ctx, shape) => {
              ctx.beginPath()
              ctx.save()
              hole(ctx, false)
              ctx.restore()
              ctx.fillStrokeShape(shape)
            }}
          />
        )}
      </Group>
    )
  }

  const renderMagnify = (ann: MagnifyAnnotation) => {
    if (!image) return null
    const a = liveAnn(ann) as MagnifyAnnotation
    const { dx, dy } = pd(ann.id)
    const R = a.width / 2
    const lx = a.x + dx + R, ly = a.y + dy + R  // lens center (moves with drags)
    const r = R / a.zoom                         // radius of the magnified spot
    // Connector from the spot's edge to the lens's edge.
    const ang = Math.atan2(ly - a.sy, lx - a.sx)
    const dist = Math.hypot(lx - a.sx, ly - a.sy)
    const showLine = dist > R + r
    const glow = selGlow(ann.id)
    return (
      <Group key={ann.id}>
        <Circle x={a.sx} y={a.sy} radius={r} stroke={a.color} strokeWidth={Math.max(1.5, a.strokeWidth * 0.6)} listening={false} />
        {showLine && (
          <Line
            points={[a.sx + Math.cos(ang) * r, a.sy + Math.sin(ang) * r, lx - Math.cos(ang) * R, ly - Math.sin(ang) * R]}
            stroke={a.color} strokeWidth={Math.max(1.5, a.strokeWidth * 0.6)} listening={false}
          />
        )}
        <Group
          id={ann.id}
          onClick={() => { if (activeTool === 'select') setSelectedId(ann.id) }}
          onMouseDown={(e) => { if (activeTool === 'select') startAnnDrag(e, ann) }}
        >
          <Group clipFunc={(ctx: Konva.Context) => { ctx.arc(lx, ly, R, 0, Math.PI * 2) }}>
            <KonvaImage
              image={image}
              x={lx - a.sx * a.zoom} y={ly - a.sy * a.zoom}
              width={natW * a.zoom} height={natH * a.zoom}
            />
          </Group>
          <Circle x={lx} y={ly} radius={R} stroke={a.color} strokeWidth={a.strokeWidth} {...glow} />
        </Group>
      </Group>
    )
  }

  const renderHighlight = (ann: HighlightAnnotation) => {
    const a = liveAnn(ann) as HighlightAnnotation
    const { dx, dy } = pd(ann.id)
    return (
      <Group
        key={ann.id} id={ann.id}
        x={a.x + dx + a.width / 2} y={a.y + dy + a.height / 2}
        offsetX={a.width / 2} offsetY={a.height / 2}
        rotation={a.rotation ?? 0}
        onClick={() => { if (activeTool === 'select') setSelectedId(ann.id) }}
        onMouseDown={(e) => { if (activeTool === 'select') startAnnDrag(e, ann) }}
      >
        <Rect width={a.width} height={a.height} fill={ann.color} opacity={ann.opacity} />
        {isSel(ann.id) && (
          <Rect width={a.width} height={a.height} stroke="#4fc3f7" strokeWidth={1.5} fill="transparent" listening={false} />
        )}
      </Group>
    )
  }

  const renderAnnotation = (ann: Annotation) => {
    switch (ann.type) {
      case 'arrow': return renderArrow(ann)
      case 'draw': return renderFreehand(ann)
      case 'shape': return renderShape(ann)
      case 'highlight': return renderHighlight(ann)
      case 'rect': return renderRect(ann)
      case 'text': return renderText(ann)
      case 'textbox': return renderTextBox(ann)
      case 'number': return renderNumber(ann)
      case 'stamp': return renderStamp(ann)
      case 'spotlight': return renderSpotlight(ann)
      case 'magnify': return renderMagnify(ann)
      case 'blur': return renderRaster(ann)
      case 'image': return renderRaster(ann)
    }
  }

  // ── Resize handles (rendered on top, only for select tool) ────────

  const renderHandles = () => {
    if (activeTool !== 'select' || !selectedId) return null
    const ann = annotations.find(a => a.id === selectedId)
    if (!ann) return null
    const a = liveAnn(ann)
    const { dx, dy } = pd(ann.id)
    // Fixed pixel size regardless of zoom
    const R = 5 / effectiveScale
    const SW = 1.5 / effectiveScale

    if (a.type === 'arrow') {
      const ar = a as ArrowAnnotation
      return (
        <>
          <Circle key="h-p1" x={ar.x1 + dx} y={ar.y1 + dy} radius={R}
            fill="white" stroke="#4fc3f7" strokeWidth={SW}
            hitStrokeWidth={R * 2}
            onMouseDown={(e) => startResizeDrag(e, ann, 'p1')}
          />
          <Circle key="h-p2" x={ar.x2 + dx} y={ar.y2 + dy} radius={R}
            fill="white" stroke="#4fc3f7" strokeWidth={SW}
            hitStrokeWidth={R * 2}
            onMouseDown={(e) => startResizeDrag(e, ann, 'p2')}
          />
          {ar.cx !== undefined && ar.cy !== undefined && (
            <Circle key="h-p3" x={ar.cx + dx} y={ar.cy + dy} radius={R}
              fill="#4fc3f7" stroke="white" strokeWidth={SW}
              hitStrokeWidth={R * 2}
              onMouseDown={(e) => startResizeDrag(e, ann, 'p3')}
            />
          )}
        </>
      )
    }

    if (a.type === 'number') {
      const n = a as NumberAnnotation
      const r = badgeRadius(n)
      const corners = [
        { id: 'nw', x: n.x - r, y: n.y - r }, { id: 'ne', x: n.x + r, y: n.y - r },
        { id: 'sw', x: n.x - r, y: n.y + r }, { id: 'se', x: n.x + r, y: n.y + r },
      ]
      return (
        <>
          {corners.map((c) => (
            <Rect key={`h-${c.id}`} x={c.x + dx - R} y={c.y + dy - R} width={R * 2} height={R * 2}
              fill="white" stroke="#4fc3f7" strokeWidth={SW} hitStrokeWidth={R * 2}
              onMouseDown={(e) => startResizeDrag(e, ann, c.id)}
            />
          ))}
        </>
      )
    }

    if (a.type === 'magnify') {
      const m = a as MagnifyAnnotation
      const corners = [
        { id: 'nw', x: m.x, y: m.y }, { id: 'ne', x: m.x + m.width, y: m.y },
        { id: 'sw', x: m.x, y: m.y + m.height }, { id: 'se', x: m.x + m.width, y: m.y + m.height },
      ]
      return (
        <>
          {corners.map((c) => (
            <Rect key={`h-${c.id}`} x={c.x + dx - R} y={c.y + dy - R} width={R * 2} height={R * 2}
              fill="white" stroke="#4fc3f7" strokeWidth={SW} hitStrokeWidth={R * 2}
              onMouseDown={(e) => startResizeDrag(e, ann, c.id)}
            />
          ))}
          {/* Drag to move the magnified spot. */}
          <Circle x={m.sx} y={m.sy} radius={R * 1.2}
            fill="#4fc3f7" stroke="white" strokeWidth={SW} hitStrokeWidth={R * 2}
            onMouseDown={(e) => startResizeDrag(e, ann, 'src')}
          />
        </>
      )
    }

    if (hasRotation(a)) {
      const cx = a.x + dx + a.width / 2
      const cy = a.y + dy + a.height / 2
      const rot = a.rotation ?? 0
      const localCorners = [
        { id: 'nw', lx: -a.width / 2, ly: -a.height / 2 },
        { id: 'ne', lx: a.width / 2, ly: -a.height / 2 },
        { id: 'sw', lx: -a.width / 2, ly: a.height / 2 },
        { id: 'se', lx: a.width / 2, ly: a.height / 2 },
      ]
      const rotateGap = 26 / effectiveScale
      const rotateHandlePoint = rotateAround(cx, cy, 0, -a.height / 2 - rotateGap, rot)
      const rotateLineEnd = rotateAround(cx, cy, 0, -a.height / 2, rot)
      return (
        <>
          {localCorners.map((c) => {
            const p = rotateAround(cx, cy, c.lx, c.ly, rot)
            return (
              <Rect
                key={`h-${c.id}`}
                x={p.x - R} y={p.y - R} width={R * 2} height={R * 2}
                rotation={rot}
                fill="white" stroke="#4fc3f7" strokeWidth={SW}
                hitStrokeWidth={R * 2}
                onMouseDown={(e) => startResizeDrag(e, ann, c.id)}
              />
            )
          })}
          <Line
            points={[rotateLineEnd.x, rotateLineEnd.y, rotateHandlePoint.x, rotateHandlePoint.y]}
            stroke="#4fc3f7" strokeWidth={SW} listening={false}
          />
          <Circle
            x={rotateHandlePoint.x} y={rotateHandlePoint.y} radius={R * 1.1}
            fill="#4fc3f7" stroke="white" strokeWidth={SW}
            hitStrokeWidth={R * 2}
            onMouseDown={(e) => startRotateDrag(e, ann as Rotatable, cx, cy)}
          />
        </>
      )
    }

    if (a.type === 'text') {
      const ta = a as TextAnnotation
      const liveNode = textNodeRefs.current.get(ta.id)
      const box = liveNode
        ? { width: liveNode.width(), height: liveNode.height() }
        : measureTextBox(ta.text, ta.fontSize, ta.fontFamily ?? 'system-ui, -apple-system, sans-serif', ta.fontStyle ?? 'bold')
      const cx = ta.x + dx + box.width / 2
      const cy = ta.y + dy + box.height / 2
      const rot = ta.rotation ?? 0
      const localCorners = [
        { id: 'nw', lx: -box.width / 2, ly: -box.height / 2 },
        { id: 'ne', lx: box.width / 2, ly: -box.height / 2 },
        { id: 'sw', lx: -box.width / 2, ly: box.height / 2 },
        { id: 'se', lx: box.width / 2, ly: box.height / 2 },
      ]
      const rotateGap = 26 / effectiveScale
      const rotateHandlePoint = rotateAround(cx, cy, 0, -box.height / 2 - rotateGap, rot)
      const rotateLineEnd = rotateAround(cx, cy, 0, -box.height / 2, rot)
      return (
        <>
          {localCorners.map((c) => {
            const p = rotateAround(cx, cy, c.lx, c.ly, rot)
            return (
              <Rect
                key={`h-${c.id}`}
                x={p.x - R} y={p.y - R} width={R * 2} height={R * 2}
                rotation={rot}
                fill="white" stroke="#4fc3f7" strokeWidth={SW}
                hitStrokeWidth={R * 2}
                onMouseDown={(e) => startTextResizeDrag(e, ta, cx, cy)}
              />
            )
          })}
          <Line
            points={[rotateLineEnd.x, rotateLineEnd.y, rotateHandlePoint.x, rotateHandlePoint.y]}
            stroke="#4fc3f7" strokeWidth={SW} listening={false}
          />
          <Circle
            x={rotateHandlePoint.x} y={rotateHandlePoint.y} radius={R * 1.1}
            fill="#4fc3f7" stroke="white" strokeWidth={SW}
            hitStrokeWidth={R * 2}
            onMouseDown={(e) => startRotateDrag(e, ta, cx, cy)}
          />
        </>
      )
    }

    return null
  }

  // ── In-progress drawing preview ───────────────────────────────────

  const renderDrawing = () => {
    if (freehand) {
      return (
        <Line points={freehand} stroke={activeColor} strokeWidth={Math.max(1, strokeWidth)}
          lineCap="round" lineJoin="round" tension={0.35} opacity={0.85} listening={false}
        />
      )
    }
    if (!drawing) return null
    const { startX, startY, currentX, currentY } = drawing
    if (activeTool === 'crop') {
      return (
        <Rect x={Math.min(startX, currentX)} y={Math.min(startY, currentY)}
          width={Math.abs(currentX - startX)} height={Math.abs(currentY - startY)}
          stroke="#4fc3f7" strokeWidth={1.5 / effectiveScale} dash={[6 / effectiveScale, 4 / effectiveScale]}
          fill="rgba(79,195,247,0.08)" listening={false}
        />
      )
    }
    if (activeTool === 'spotlight') {
      const w = Math.abs(currentX - startX), h = Math.abs(currentY - startY)
      const x = Math.min(startX, currentX), y = Math.min(startY, currentY)
      return spotlightShape === 'ellipse'
        ? <Ellipse x={x + w / 2} y={y + h / 2} radiusX={w / 2} radiusY={h / 2} stroke="#4fc3f7" strokeWidth={1.5 / effectiveScale} dash={[6 / effectiveScale, 4 / effectiveScale]} listening={false} />
        : <Rect x={x} y={y} width={w} height={h} stroke="#4fc3f7" strokeWidth={1.5 / effectiveScale} dash={[6 / effectiveScale, 4 / effectiveScale]} listening={false} />
    }
    if (activeTool === 'magnify') {
      return (
        <Circle x={startX} y={startY} radius={Math.max(12, Math.hypot(currentX - startX, currentY - startY))}
          stroke={activeColor} strokeWidth={2 / effectiveScale} dash={[6 / effectiveScale, 4 / effectiveScale]} listening={false} />
      )
    }
    if (activeTool === 'line') {
      return (
        <Line points={[startX, startY, currentX, currentY]} stroke={activeColor} strokeWidth={Math.max(1, strokeWidth)}
          lineCap="round" opacity={0.75} listening={false} />
      )
    }
    if (activeTool === 'arrow' || activeTool === 'curve') {
      return (
        <Arrow points={[startX, startY, currentX, currentY]} stroke={activeColor} strokeWidth={Math.max(1, strokeWidth)}
          fill={activeColor} pointerLength={Math.max(10, strokeWidth * 3)}
          pointerWidth={Math.max(8, strokeWidth * 2.5)} opacity={0.75} listening={false}
        />
      )
    }
    if (activeTool === 'rect') {
      return (
        <Rect x={Math.min(startX, currentX)} y={Math.min(startY, currentY)}
          width={Math.abs(currentX - startX)} height={Math.abs(currentY - startY)}
          stroke={activeColor} strokeWidth={Math.max(1, strokeWidth)} fill={fillColor ?? 'transparent'} dash={[6, 3]} opacity={0.75} listening={false}
        />
      )
    }
    if (activeTool === 'blur') {
      return (
        <Rect x={Math.min(startX, currentX)} y={Math.min(startY, currentY)}
          width={Math.abs(currentX - startX)} height={Math.abs(currentY - startY)}
          fill="rgba(100,140,255,0.18)" stroke="rgba(100,140,255,0.7)" strokeWidth={1.5} dash={[6, 3]} listening={false}
        />
      )
    }
    if (activeTool === 'textbox' || activeTool === 'shape') {
      return (
        <Rect x={Math.min(startX, currentX)} y={Math.min(startY, currentY)}
          width={Math.abs(currentX - startX)} height={Math.abs(currentY - startY)}
          stroke={activeColor} strokeWidth={Math.max(1, strokeWidth)} fill={fillColor ?? 'transparent'} dash={[6, 3]} opacity={0.75} listening={false}
        />
      )
    }
    if (activeTool === 'highlight') {
      return (
        <Rect x={Math.min(startX, currentX)} y={Math.min(startY, currentY)}
          width={Math.abs(currentX - startX)} height={Math.abs(currentY - startY)}
          fill={activeColor} opacity={highlightOpacity * 0.7} listening={false}
        />
      )
    }
    return null
  }

  return (
    <div
      ref={containerRef} className="canvas-container" style={{ cursor, position: 'relative' }}
      onMouseDownCapture={(e) => {
        // Konva cancels mousedown, so focus would stay in a sidebar field (font size,
        // color...) and that field would swallow Ctrl+C / Ctrl+V / Delete.
        const el = document.activeElement as HTMLElement | null
        if (el && el !== document.body && !e.currentTarget.contains(el)) el.blur()
      }}
    >
      {image && containerSize.width > 0 && (
        <Stage
          ref={resolvedStageRef}
          width={containerSize.width} height={containerSize.height}
          x={stageX} y={stageY} scaleX={effectiveScale} scaleY={effectiveScale}
          onMouseDown={handleMouseDown} onMouseMove={handleMouseMove}
          onMouseUp={handleMouseUp} onWheel={handleWheel}
        >
          <Layer>
            <KonvaImage image={image} x={0} y={0} width={image.naturalWidth} height={image.naturalHeight} />
          </Layer>
          <Layer>
            {annotations.map(renderAnnotation)}
            {renderDrawing()}
            {renderHandles()}
            {marquee && (
              <Rect
                name="ui-only"
                x={Math.min(marquee.x0, marquee.x1)} y={Math.min(marquee.y0, marquee.y1)}
                width={Math.abs(marquee.x1 - marquee.x0)} height={Math.abs(marquee.y1 - marquee.y0)}
                fill="rgba(79,195,247,0.12)" stroke="#4fc3f7" strokeWidth={1 / effectiveScale}
                dash={[4 / effectiveScale, 3 / effectiveScale]} listening={false}
              />
            )}
            {activeTool === 'crop' && cropRect && (
              // name="ui-only": hidden while exporting (see App.getStageDataUrl).
              <Group name="ui-only">
                <Rect x={0} y={0} width={natW} height={cropRect.y} fill="rgba(0,0,0,0.55)" listening={false} />
                <Rect x={0} y={cropRect.y + cropRect.height} width={natW} height={Math.max(0, natH - cropRect.y - cropRect.height)} fill="rgba(0,0,0,0.55)" listening={false} />
                <Rect x={0} y={cropRect.y} width={cropRect.x} height={cropRect.height} fill="rgba(0,0,0,0.55)" listening={false} />
                <Rect x={cropRect.x + cropRect.width} y={cropRect.y} width={Math.max(0, natW - cropRect.x - cropRect.width)} height={cropRect.height} fill="rgba(0,0,0,0.55)" listening={false} />
                <Rect x={cropRect.x} y={cropRect.y} width={cropRect.width} height={cropRect.height}
                  stroke="#4fc3f7" strokeWidth={1.5 / effectiveScale} dash={[6 / effectiveScale, 4 / effectiveScale]} listening={false}
                />
              </Group>
            )}
          </Layer>
        </Stage>
      )}

      {activeTool === 'crop' && cropRect && (
        <div
          style={{
            position: 'absolute',
            left: cropRect.x * effectiveScale + stageX,
            top: (cropRect.y + cropRect.height) * effectiveScale + stageY + 8,
            display: 'flex', gap: 6, zIndex: 5,
          }}
        >
          <button className="crop-action-btn crop-apply" onClick={applyCrop} title={t.cropApply}>✓</button>
          <button className="crop-action-btn crop-copy" onClick={copySelection} title={t.cropCopy}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" width="14" height="14">
              <rect x="9" y="9" width="13" height="13" rx="2"/>
              <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>
            </svg>
          </button>
          <button className="crop-action-btn crop-cut" onClick={cutSelection} title={t.cropCut}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" width="14" height="14">
              <circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/>
              <line x1="20" y1="4" x2="8.12" y2="15.88"/><line x1="14.47" y1="14.48" x2="20" y2="20"/><line x1="8.12" y1="8.12" x2="12" y2="12"/>
            </svg>
          </button>
          <button className="crop-action-btn crop-ocr" onClick={ocrSelection} title={t.ocrSelection}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" width="14" height="14">
              <path d="M4 7V4h16v3M9 20h6M12 4v16"/>
            </svg>
          </button>
          <button className="crop-action-btn crop-cancel" onClick={() => setCropRect(null)} title={t.cropCancel}>✕</button>
        </div>
      )}

      {textEdit && (
        <input
          ref={textInputRef}
          style={{
            position: 'absolute', left: textEdit.cssX, top: textEdit.cssY, minWidth: 80,
            fontSize: `${fontSize * effectiveScale}px`,
            fontFamily,
            fontWeight: fontStyle.includes('bold') ? 'bold' : 'normal',
            fontStyle: fontStyle.includes('italic') ? 'italic' : 'normal',
            color: activeColor,
            WebkitTextStroke: textOutlineWidth > 0 ? `${textOutlineWidth}px ${textOutlineColor}` : undefined,
            background: 'rgba(0,0,0,0.18)', border: `1.5px solid ${activeColor}`,
            borderRadius: 3, outline: 'none', padding: '2px 5px', userSelect: 'text',
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') finishText(e.currentTarget.value)
            if (e.key === 'Escape') cancelText()
          }}
          onBlur={(e) => finishText(e.target.value)}
        />
      )}

      {/* Inline text editor — double-click on existing text annotation */}
      {textEditAnn && (
        <input
          ref={textEditAnnInputRef}
          defaultValue={textEditAnn.text}
          style={{
            position: 'absolute',
            left: textEditAnn.x * effectiveScale + stageX,
            top: textEditAnn.y * effectiveScale + stageY,
            minWidth: 80,
            fontSize: `${textEditAnn.fontSize * effectiveScale}px`,
            fontFamily: textEditAnn.fontFamily ?? 'system-ui, -apple-system, sans-serif',
            fontWeight: (textEditAnn.fontStyle ?? 'bold').includes('bold') ? 'bold' : 'normal',
            fontStyle: (textEditAnn.fontStyle ?? '').includes('italic') ? 'italic' : 'normal',
            color: textEditAnn.color,
            WebkitTextStroke: (textEditAnn.outlineWidth ?? 0) > 0 ? `${textEditAnn.outlineWidth}px ${textEditAnn.outlineColor ?? '#000000'}` : undefined,
            background: 'rgba(0,0,0,0.18)',
            border: `1.5px solid ${textEditAnn.color}`,
            borderRadius: 3,
            outline: 'none',
            padding: '2px 5px',
            userSelect: 'text',
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') finishEditText(e.currentTarget.value)
            if (e.key === 'Escape') { textEditAnnCommittedRef.current = true; setTextEditAnn(null) }
          }}
          onBlur={(e) => finishEditText(e.target.value)}
        />
      )}

      {/* Textbox overlay — drag-to-create or double-click edit */}
      {textboxSession && (
        <textarea
          ref={textboxTextareaRef}
          defaultValue={textboxSession.initialText}
          style={{
            position: 'absolute',
            left: textboxSession.x * effectiveScale + stageX,
            top: textboxSession.y * effectiveScale + stageY,
            width: textboxSession.width * effectiveScale,
            minHeight: Math.max(textboxSession.height * effectiveScale, textboxSession.fontSize * effectiveScale * 1.8),
            fontSize: `${textboxSession.fontSize * effectiveScale}px`,
            fontFamily: textboxSession.fontFamily,
            fontWeight: textboxSession.fontStyle.includes('bold') ? 'bold' : 'normal',
            fontStyle: textboxSession.fontStyle.includes('italic') ? 'italic' : 'normal',
            color: textboxSession.color,
            WebkitTextStroke: textboxSession.outlineWidth > 0 ? `${textboxSession.outlineWidth}px ${textboxSession.outlineColor}` : undefined,
            background: textboxSession.fill ?? 'rgba(0,0,0,0.18)',
            border: textboxSession.sw > 0 ? `1.5px solid ${textboxSession.color}` : '1.5px dashed rgba(255,255,255,0.4)',
            borderRadius: 3,
            outline: 'none',
            padding: '4px 6px',
            resize: 'none',
            userSelect: 'text',
            lineHeight: 1.3,
            overflow: 'hidden',
          }}
          onInput={(e) => {
            const el = e.currentTarget
            el.style.height = 'auto'
            el.style.height = `${el.scrollHeight}px`
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') { textboxCommittedRef.current = true; setTextboxSession(null) }
          }}
          onBlur={(e) => finishTextbox(e.target.value)}
        />
      )}

      {ctxMenu && (
        <div className="ctx-menu" style={{ left: ctxMenu.x, top: ctxMenu.y }} onMouseDown={(e) => e.stopPropagation()}>
          {activeTool === 'select' && multiIds.length > 1 && (
            <>
              <div className="ctx-menu-section">{t.multiSelected.replace('{n}', String(multiIds.length))}</div>
              <button className="ctx-item" onClick={() => { copySelectedAnnotation(); closeCtxMenu() }}>
                <span>{t.copyElement}</span><span className="ctx-kbd">Ctrl+C</span>
              </button>
              <button className="ctx-item" onClick={() => { cutSelectedAnnotation(); closeCtxMenu() }}>
                <span>{t.cutElement}</span><span className="ctx-kbd">Ctrl+X</span>
              </button>
              <button className="ctx-item" onClick={() => { duplicateSelectedAnnotation(); closeCtxMenu() }}>
                <span>{t.duplicateElement}</span><span className="ctx-kbd">Ctrl+D</span>
              </button>
              <button className="ctx-item" onClick={() => { useEditorStore.getState().deleteAnnotations(tabId, multiIds); setMultiIds([]); closeCtxMenu() }}>
                <span>{t.deleteElements}</span><span className="ctx-kbd">Supr</span>
              </button>
              <div className="ctx-divider" />
            </>
          )}
          {activeTool === 'select' && selectedId && (
            <>
              <div className="ctx-menu-section">{t.layerSection}</div>
              <button className="ctx-item" onClick={() => { reorderAnnotation(tabId, selectedId, 'front'); closeCtxMenu() }}>
                <span>{t.bringToFront}</span><span className="ctx-kbd">Ctrl+Shift+]</span>
              </button>
              <button className="ctx-item" onClick={() => { reorderAnnotation(tabId, selectedId, 'forward'); closeCtxMenu() }}>
                <span>{t.bringForward}</span><span className="ctx-kbd">Ctrl+]</span>
              </button>
              <button className="ctx-item" onClick={() => { reorderAnnotation(tabId, selectedId, 'backward'); closeCtxMenu() }}>
                <span>{t.sendBackward}</span><span className="ctx-kbd">Ctrl+[</span>
              </button>
              <button className="ctx-item" onClick={() => { reorderAnnotation(tabId, selectedId, 'back'); closeCtxMenu() }}>
                <span>{t.sendToBack}</span><span className="ctx-kbd">Ctrl+Shift+[</span>
              </button>
              <div className="ctx-divider" />
              <button className="ctx-item" onClick={() => { copySelectedAnnotation(); closeCtxMenu() }}>
                <span>{t.copyElement}</span><span className="ctx-kbd">Ctrl+C</span>
              </button>
              <button className="ctx-item" onClick={() => { cutSelectedAnnotation(); closeCtxMenu() }}>
                <span>{t.cutElement}</span><span className="ctx-kbd">Ctrl+X</span>
              </button>
              <button className="ctx-item" onClick={() => { duplicateSelectedAnnotation(); closeCtxMenu() }}>
                <span>{t.duplicateElement}</span><span className="ctx-kbd">Ctrl+D</span>
              </button>
              <div className="ctx-divider" />
            </>
          )}
          <div className="ctx-menu-section">{t.toolZoom}</div>
          <button className="ctx-item" onClick={() => { dispatchZoom('reset'); closeCtxMenu() }}>
            <span>{t.zoomReset}</span><span className="ctx-kbd">Ctrl+0</span>
          </button>
          <button className="ctx-item" onClick={() => { dispatchZoom('in'); closeCtxMenu() }}>
            <span>{t.zoomIn}</span><span className="ctx-kbd">Ctrl++</span>
          </button>
          <button className="ctx-item" onClick={() => { dispatchZoom('out'); closeCtxMenu() }}>
            <span>{t.zoomOut}</span><span className="ctx-kbd">Ctrl+−</span>
          </button>
          <button className="ctx-item" onClick={() => { dispatchZoom('fit'); closeCtxMenu() }}>
            <span>{t.zoomFit}</span><span className="ctx-kbd">Ctrl+1</span>
          </button>
          <div className="ctx-divider" />
          <button className="ctx-item" onClick={() => { pasteRef.current(); closeCtxMenu() }}>
            <span>{t.paste}</span><span className="ctx-kbd">Ctrl+V</span>
          </button>
          {(onCopy || onSave) && <div className="ctx-divider" />}
          {onCopy && <button className="ctx-item" onClick={() => { onCopy(); closeCtxMenu() }}><span>{t.copy}</span>{!(activeTool === 'select' && selectedId) && <span className="ctx-kbd">Ctrl+C</span>}</button>}
          {onSave && <button className="ctx-item" onClick={() => { onSave(); closeCtxMenu() }}><span>{t.savePng}</span></button>}
        </div>
      )}

      {activeTool === 'select' && multiIds.length > 1 && (
        <div className="align-bar" onMouseDown={(e) => e.stopPropagation()}>
          <span className="align-count">{t.multiSelected.replace('{n}', String(multiIds.length))}</span>
          {([
            ['left', t.alignLeft, 'M4 3v18M8 7h12M8 15h7'],
            ['hcenter', t.alignHCenter, 'M12 3v18M6 7h12M8 15h8'],
            ['right', t.alignRight, 'M20 3v18M4 7h12M9 15h7'],
            ['top', t.alignTop, 'M3 4h18M7 8v12M15 8v7'],
            ['vmiddle', t.alignVMiddle, 'M3 12h18M7 6v12M15 8v8'],
            ['bottom', t.alignBottom, 'M3 20h18M7 4v12M15 9v7'],
            ['hdistribute', t.distributeH, 'M4 4v16M20 4v16M10 8v8M14 8v8'],
            ['vdistribute', t.distributeV, 'M4 4h16M4 20h16M8 10h8M8 14h8'],
          ] as [AlignMode, string, string][]).map(([mode, label, d]) => (
            <button key={mode} className="align-btn" title={label} aria-label={label}
              disabled={(mode === 'hdistribute' || mode === 'vdistribute') && multiIds.length < 3}
              onClick={() => alignSelection(mode)}>
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d={d} /></svg>
            </button>
          ))}
        </div>
      )}

      {activeTool === 'eyedropper' && pickerHover && (
        <div className="eyedropper-swatch" style={{ left: pickerHover.x + 18, top: pickerHover.y + 18 }}>
          <span style={{ background: pickerHover.color }} />
          <code>{pickerHover.color}</code>
        </div>
      )}

      {image && (
        <div style={{
          position: 'absolute', bottom: 12, right: 12, background: 'var(--bg-surface)',
          border: '1px solid var(--border)',
          color: userZoom !== 1 ? 'var(--accent-hover)' : 'var(--text-muted)', fontSize: 11,
          padding: '3px 8px', borderRadius: 4, pointerEvents: 'none', userSelect: 'none', transition: 'color 0.15s',
        }}>
          {Math.round(userZoom * 100)}%
        </div>
      )}
    </div>
  )
}
