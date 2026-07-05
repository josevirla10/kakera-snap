import { useEffect, useRef, useState, useCallback, type RefObject } from 'react'
import {
  Stage, Layer, Image as KonvaImage,
  Arrow, Rect, Text, Group, Circle,
} from 'react-konva'
import type Konva from 'konva'
import type { KonvaEventObject } from 'konva/lib/Node'
import { useEditorStore } from '../store/editorStore'
import { useLanguage } from '../context/LanguageContext'
import type { Annotation, ArrowAnnotation, BlurAnnotation, NumberAnnotation, RectAnnotation, TextAnnotation, TextBoxAnnotation } from '../types'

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

const BADGE_RADIUS = 16
const ZOOM_STEP = 1.5

function applyMoveDelta(ann: Annotation, dx: number, dy: number): Annotation {
  if (ann.type === 'arrow') return { ...ann, x1: ann.x1 + dx, y1: ann.y1 + dy, x2: ann.x2 + dx, y2: ann.y2 + dy }
  if (ann.type === 'rect') return { ...ann, x: ann.x + dx, y: ann.y + dy }
  if (ann.type === 'text') return { ...ann, x: ann.x + dx, y: ann.y + dy }
  if (ann.type === 'number') return { ...ann, x: ann.x + dx, y: ann.y + dy }
  if (ann.type === 'textbox') return { ...ann, x: ann.x + dx, y: ann.y + dy }
  return { ...ann, x: ann.x + dx, y: ann.y + dy }
}

function computeResize(originAnn: Annotation, handle: string, dx: number, dy: number): Annotation {
  if (originAnn.type === 'arrow') {
    if (handle === 'p1') return { ...originAnn, x1: originAnn.x1 + dx, y1: originAnn.y1 + dy }
    if (handle === 'p2') return { ...originAnn, x2: originAnn.x2 + dx, y2: originAnn.y2 + dy }
    return originAnn
  }
  if (originAnn.type === 'rect' || originAnn.type === 'blur' || originAnn.type === 'textbox') {
    const o = originAnn as RectAnnotation | BlurAnnotation | TextBoxAnnotation
    let { x, y, width, height } = o
    if (handle === 'nw') { x += dx; y += dy; width -= dx; height -= dy }
    else if (handle === 'ne') { y += dy; width += dx; height -= dy }
    else if (handle === 'sw') { x += dx; width -= dx; height += dy }
    else if (handle === 'se') { width += dx; height += dy }
    return { ...originAnn, x, y, width: Math.max(10, width), height: Math.max(10, height) } as Annotation
  }
  return originAnn
}

async function createBlurredRegion(
  src: HTMLImageElement,
  x: number, y: number, w: number, h: number,
): Promise<string> {
  const pw = Math.max(1, Math.round(w))
  const ph = Math.max(1, Math.round(h))
  const pad = 16
  const canvas = document.createElement('canvas')
  canvas.width = pw
  canvas.height = ph
  const ctx = canvas.getContext('2d')!
  ctx.filter = 'blur(8px)'
  ctx.drawImage(src, x - pad, y - pad, w + pad * 2, h + pad * 2, -pad, -pad, pw + pad * 2, ph + pad * 2)
  return canvas.toDataURL()
}

export function EditorCanvas({ tabId, dataUrl, annotations, stageRef, onCopy, onSave }: EditorCanvasProps) {
  const [image, setImage] = useState<HTMLImageElement | null>(null)
  const [fitScale, setFitScale] = useState(1)
  const [userZoom, setUserZoom] = useState(1)
  const [panOffset, setPanOffset] = useState({ x: 0, y: 0 })
  const [containerSize, setContainerSize] = useState({ width: 0, height: 0 })
  const [drawing, setDrawing] = useState<DrawingState | null>(null)
  const { selectedId, setSelectedId } = useEditorStore()
  const [textEdit, setTextEdit] = useState<TextEditState | null>(null)
  const [blurImages, setBlurImages] = useState<Map<string, HTMLImageElement>>(new Map())
  const [isPanning, setIsPanning] = useState(false)
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number } | null>(null)
  const [isDraggingAnn, setIsDraggingAnn] = useState(false)
  const [dragPreview, setDragPreview] = useState<{ id: string; dx: number; dy: number } | null>(null)
  const [resizePreview, setResizePreview] = useState<Annotation | null>(null)
  const [textEditAnn, setTextEditAnn] = useState<TextAnnotation | null>(null)
  const [textboxSession, setTextboxSession] = useState<{
    x: number; y: number; width: number; height: number
    color: string; sw: number; fontSize: number; fontFamily: string; fontStyle: string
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
  const blurImagesRef = useRef<Map<string, HTMLImageElement>>(new Map())
  const isPanningRef = useRef(false)
  const panStartRef = useRef({ x: 0, y: 0, panX: 0, panY: 0 })
  const textClickRef = useRef<{ cssX: number; cssY: number; imageX: number; imageY: number } | null>(null)
  const panOffsetRef = useRef({ x: 0, y: 0 })
  const annDragRef = useRef<{
    annId: string; originAnn: Annotation
    startImgX: number; startImgY: number
    lastDx: number; lastDy: number
  } | null>(null)
  const resizeDragRef = useRef<{
    annId: string; originAnn: Annotation; handle: string
    startImgX: number; startImgY: number
    lastResult: Annotation | null
  } | null>(null)
  const tabIdRef = useRef(tabId)
  const stageXRef = useRef(0)
  const stageYRef = useRef(0)
  const effectiveScaleRef = useRef(1)

  textEditRef.current = textEdit
  panOffsetRef.current = panOffset
  tabIdRef.current = tabId
  textboxSessionRef.current = textboxSession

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
    addAnnotation,
    deleteAnnotation,
    nextNumberValue,
    undo,
    redo,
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
        setDragPreview({ id: drag.annId, dx: drag.lastDx, dy: drag.lastDy })
        return
      }

      const resize = resizeDragRef.current
      if (!resize) return
      const dx = imgX - resize.startImgX
      const dy = imgY - resize.startImgY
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
      if (ann.type !== 'blur' || blurImagesRef.current.has(ann.id)) return
      const img = new window.Image()
      img.src = ann.imageData
      img.onload = () => {
        blurImagesRef.current.set(ann.id, img)
        setBlurImages(new Map(blurImagesRef.current))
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
        textboxTextareaRef.current?.focus()
        if (textboxSession.initialText) textboxTextareaRef.current?.select()
      })
    }
  }, [textboxSession])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { setDrawing(null); cancelText(); setCtxMenu(null); textboxCommittedRef.current = true; setTextboxSession(null) }
      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedId && activeTool === 'select') {
        const tag = (document.activeElement as HTMLElement)?.tagName
        if (tag === 'INPUT' || tag === 'TEXTAREA') return
        deleteAnnotation(tabId, selectedId)
        setSelectedId(null)
      }
      if ((e.metaKey || e.ctrlKey) && e.key === 'z' && !e.shiftKey) { e.preventDefault(); undo(tabId); setSelectedId(null) }
      if ((e.metaKey || e.ctrlKey) && (e.key === 'y' || (e.key === 'z' && e.shiftKey))) { e.preventDefault(); redo(tabId); setSelectedId(null) }
      if ((e.metaKey || e.ctrlKey) && e.key === '0') { e.preventDefault(); setUserZoom(1); setPanOffset({ x: 0, y: 0 }) }
      if ((e.metaKey || e.ctrlKey) && (e.key === '=' || e.key === '+')) { e.preventDefault(); window.dispatchEvent(new CustomEvent('kakera-zoom', { detail: 'in' })) }
      if ((e.metaKey || e.ctrlKey) && e.key === '-') { e.preventDefault(); window.dispatchEvent(new CustomEvent('kakera-zoom', { detail: 'out' })) }
      if ((e.metaKey || e.ctrlKey) && e.key === '1') { e.preventDefault(); window.dispatchEvent(new CustomEvent('kakera-zoom', { detail: 'fit' })) }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [selectedId, activeTool, tabId, deleteAnnotation, undo, redo])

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
    setSelectedId(null)
    setDrawing(null)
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

  const startAnnDrag = (e: KonvaEventObject<MouseEvent>, ann: Annotation) => {
    e.cancelBubble = true
    if (!containerRef.current) return
    const { imgX, imgY } = toImgCoords(e.evt.clientX, e.evt.clientY)
    setSelectedId(ann.id)
    annDragRef.current = { annId: ann.id, originAnn: { ...ann }, startImgX: imgX, startImgY: imgY, lastDx: 0, lastDy: 0 }
    setIsDraggingAnn(true)
  }

  const startResizeDrag = (e: KonvaEventObject<MouseEvent>, ann: Annotation, handle: string) => {
    e.cancelBubble = true
    if (!containerRef.current) return
    const { imgX, imgY } = toImgCoords(e.evt.clientX, e.evt.clientY)
    resizeDragRef.current = { annId: ann.id, originAnn: { ...ann }, handle, startImgX: imgX, startImgY: imgY, lastResult: null }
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
    if (activeTool === 'select') { setSelectedId(null); return }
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
      addAnnotation(tabId, { id: crypto.randomUUID(), type: 'number', color: activeColor, x: pos.x, y: pos.y, value: nextNumberValue(tabId) })
      return
    }
    setDrawing({ startX: pos.x, startY: pos.y, currentX: pos.x, currentY: pos.y })
  }

  const handleMouseMove = (e: KonvaEventObject<MouseEvent>) => {
    if (!drawing) return
    const pos = getStagePos(e)
    if (!pos) return
    setDrawing((d) => d ? { ...d, currentX: pos.x, currentY: pos.y } : null)
  }

  const handleMouseUp = async () => {
    if (activeTool === 'text' && textClickRef.current && !textEdit) {
      const tc = textClickRef.current
      textClickRef.current = null
      textCommittedRef.current = false
      setTextEdit({ cssX: tc.cssX, cssY: tc.cssY, imageX: tc.imageX, imageY: tc.imageY })
      return
    }
    if (!drawing) return
    const { startX, startY, currentX, currentY } = drawing
    const dist = Math.hypot(currentX - startX, currentY - startY)
    if (dist > 5) {
      if (activeTool === 'arrow') {
        addAnnotation(tabId, { id: crypto.randomUUID(), type: 'arrow', color: activeColor, strokeWidth, x1: startX, y1: startY, x2: currentX, y2: currentY })
      } else if (activeTool === 'rect') {
        addAnnotation(tabId, { id: crypto.randomUUID(), type: 'rect', color: activeColor, strokeWidth, x: Math.min(startX, currentX), y: Math.min(startY, currentY), width: Math.abs(currentX - startX), height: Math.abs(currentY - startY) })
      } else if (activeTool === 'blur' && image) {
        const x = Math.min(startX, currentX), y = Math.min(startY, currentY)
        const width = Math.abs(currentX - startX), height = Math.abs(currentY - startY)
        const imageData = await createBlurredRegion(image, x, y, width, height)
        addAnnotation(tabId, { id: crypto.randomUUID(), type: 'blur', x, y, width, height, imageData })
      } else if (activeTool === 'textbox') {
        const x = Math.min(startX, currentX), y = Math.min(startY, currentY)
        const width = Math.abs(currentX - startX), height = Math.abs(currentY - startY)
        setTextboxSession({ x, y, width, height, color: activeColor, sw: strokeWidth, fontSize, fontFamily, fontStyle, initialText: '' })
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
      addAnnotation(tabId, { id: crypto.randomUUID(), type: 'text', color: activeColor, fontSize, fontFamily, fontStyle, x: te.imageX, y: te.imageY, text: value.trim() })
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
      existingId: ann.id, initialText: ann.text,
    })
  }

  const finishTextbox = (value: string) => {
    if (textboxCommittedRef.current) return
    textboxCommittedRef.current = true
    const session = textboxSessionRef.current
    setTextboxSession(null)
    if (!session) return
    const text = value.trim()
    if (session.existingId) {
      if (text) {
        useEditorStore.getState().updateAnnotation(tabIdRef.current, {
          id: session.existingId, type: 'textbox', color: session.color, strokeWidth: session.sw,
          fontSize: session.fontSize, fontFamily: session.fontFamily, fontStyle: session.fontStyle,
          x: session.x, y: session.y, width: session.width, height: session.height, text,
        })
      }
    } else if (text) {
      useEditorStore.getState().addAnnotation(tabIdRef.current, {
        id: crypto.randomUUID(), type: 'textbox', color: session.color, strokeWidth: session.sw,
        fontSize: session.fontSize, fontFamily: session.fontFamily, fontStyle: session.fontStyle,
        x: session.x, y: session.y, width: session.width, height: session.height, text,
      })
    }
  }

  // ── Cursor ────────────────────────────────────────────────────────

  const cursorMap: Record<string, string> = {
    move: 'grab', select: 'default', arrow: 'crosshair', rect: 'crosshair',
    text: 'text', textbox: 'crosshair', number: 'crosshair', blur: 'crosshair', zoom: 'zoom-in',
  }
  const cursor = (isPanning || isDraggingAnn) ? 'grabbing' : (cursorMap[activeTool] ?? 'default')

  // ── Annotation rendering ──────────────────────────────────────────

  const isSel = (id: string) => selectedId === id && activeTool === 'select'
  const pd = (id: string) => dragPreview?.id === id ? { dx: dragPreview.dx, dy: dragPreview.dy } : { dx: 0, dy: 0 }
  // Return live annotation (resize preview if active, else committed)
  const liveAnn = (ann: Annotation) => (resizePreview?.id === ann.id ? resizePreview : ann)

  const renderArrow = (ann: ArrowAnnotation) => {
    const a = liveAnn(ann) as ArrowAnnotation
    const { dx, dy } = pd(ann.id)
    return (
      <Arrow
        key={ann.id} id={ann.id}
        points={[a.x1 + dx, a.y1 + dy, a.x2 + dx, a.y2 + dy]}
        stroke={isSel(ann.id) ? '#4fc3f7' : ann.color}
        strokeWidth={isSel(ann.id) ? ann.strokeWidth + 1.5 : ann.strokeWidth}
        fill={isSel(ann.id) ? '#4fc3f7' : ann.color}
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
        x={a.x + dx} y={a.y + dy} width={a.width} height={a.height}
        stroke={isSel(ann.id) ? '#4fc3f7' : ann.color}
        strokeWidth={isSel(ann.id) ? ann.strokeWidth + 1.5 : ann.strokeWidth}
        fill="rgba(0,0,0,0.001)"
        onClick={() => { if (activeTool === 'select') setSelectedId(ann.id) }}
        onMouseDown={(e) => { if (activeTool === 'select') startAnnDrag(e, ann) }}
      />
    )
  }

  const renderText = (ann: TextAnnotation) => {
    if (textEditAnn?.id === ann.id) return null  // hidden while editing inline
    const { dx, dy } = pd(ann.id)
    return (
      <Text
        key={ann.id} id={ann.id}
        x={ann.x + dx} y={ann.y + dy}
        text={ann.text} fontSize={ann.fontSize}
        fontFamily={ann.fontFamily ?? 'system-ui, -apple-system, sans-serif'}
        fontStyle={ann.fontStyle ?? 'bold'}
        fill={ann.color} shadowColor="black" shadowBlur={4} shadowOpacity={0.5}
        stroke={isSel(ann.id) ? '#4fc3f7' : undefined}
        strokeWidth={isSel(ann.id) ? 0.5 : undefined}
        onClick={() => { if (activeTool === 'select') setSelectedId(ann.id) }}
        onMouseDown={(e) => {
          if (activeTool === 'select') startAnnDrag(e, ann)
          else if (activeTool === 'text') e.cancelBubble = true // don't create new text on top
        }}
        onDblClick={(e) => { if (activeTool === 'select' || activeTool === 'text') startEditText(e, ann) }}
      />
    )
  }

  const renderNumber = (ann: NumberAnnotation) => {
    const { dx, dy } = pd(ann.id)
    return (
      <Group
        key={ann.id} id={ann.id}
        x={ann.x + dx} y={ann.y + dy}
        onClick={() => { if (activeTool === 'select') setSelectedId(ann.id) }}
        onMouseDown={(e) => { if (activeTool === 'select') startAnnDrag(e, ann) }}
      >
        <Circle radius={BADGE_RADIUS} fill={ann.color}
          stroke={isSel(ann.id) ? '#4fc3f7' : undefined}
          strokeWidth={isSel(ann.id) ? 2.5 : undefined}
          shadowColor="black" shadowBlur={4} shadowOpacity={0.4}
        />
        <Text text={String(ann.value)} fontSize={13} fontStyle="bold"
          fontFamily="system-ui, -apple-system, sans-serif" fill="white"
          align="center" verticalAlign="middle"
          width={BADGE_RADIUS * 2} height={BADGE_RADIUS * 2}
          offsetX={BADGE_RADIUS} offsetY={BADGE_RADIUS} listening={false}
        />
      </Group>
    )
  }

  const renderBlur = (ann: BlurAnnotation) => {
    const blurImg = blurImages.get(ann.id)
    if (!blurImg) return null
    const a = liveAnn(ann) as BlurAnnotation
    const { dx, dy } = pd(ann.id)
    return (
      <Group
        key={ann.id} id={ann.id}
        x={a.x + dx} y={a.y + dy}
        onClick={() => { if (activeTool === 'select') setSelectedId(ann.id) }}
        onMouseDown={(e) => { if (activeTool === 'select') startAnnDrag(e, ann) }}
      >
        <KonvaImage image={blurImg} x={0} y={0} width={a.width} height={a.height} />
        {isSel(ann.id) && (
          <Rect x={0} y={0} width={a.width} height={a.height} stroke="#4fc3f7" strokeWidth={1.5} fill="transparent" listening={false} />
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
        onClick={() => { if (activeTool === 'select') setSelectedId(ann.id) }}
        onMouseDown={(e) => {
          if (activeTool === 'select') startAnnDrag(e, ann)
          else if (activeTool === 'textbox') e.cancelBubble = true
        }}
        onDblClick={(e) => { if (activeTool === 'select' || activeTool === 'textbox') startTextboxEdit(e, ann) }}
      >
        <Rect
          x={a.x + dx} y={a.y + dy} width={a.width} height={a.height}
          stroke={isSel(ann.id) ? '#4fc3f7' : ann.color}
          strokeWidth={isSel(ann.id) ? ann.strokeWidth + 1.5 : ann.strokeWidth}
          fill="rgba(0,0,0,0.001)"
        />
        {ann.text && (
          <Text
            x={a.x + dx + pad} y={a.y + dy + pad}
            width={Math.max(1, a.width - pad * 2)}
            text={ann.text}
            fontSize={ann.fontSize}
            fontFamily={ann.fontFamily ?? 'system-ui, -apple-system, sans-serif'}
            fontStyle={ann.fontStyle ?? 'bold'}
            fill={ann.color}
            wrap="word"
            listening={false}
          />
        )}
      </Group>
    )
  }

  const renderAnnotation = (ann: Annotation) => {
    switch (ann.type) {
      case 'arrow': return renderArrow(ann)
      case 'rect': return renderRect(ann)
      case 'text': return renderText(ann)
      case 'textbox': return renderTextBox(ann)
      case 'number': return renderNumber(ann)
      case 'blur': return renderBlur(ann)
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
        </>
      )
    }

    if (a.type === 'rect' || a.type === 'blur' || a.type === 'textbox') {
      const r = a as { x: number; y: number; width: number; height: number }
      const corners = [
        { id: 'nw', x: r.x + dx, y: r.y + dy },
        { id: 'ne', x: r.x + r.width + dx, y: r.y + dy },
        { id: 'sw', x: r.x + dx, y: r.y + r.height + dy },
        { id: 'se', x: r.x + r.width + dx, y: r.y + r.height + dy },
      ]
      return (
        <>
          {corners.map(c => (
            <Rect
              key={`h-${c.id}`}
              x={c.x - R} y={c.y - R} width={R * 2} height={R * 2}
              fill="white" stroke="#4fc3f7" strokeWidth={SW}
              hitStrokeWidth={R}
              onMouseDown={(e) => startResizeDrag(e, ann, c.id)}
            />
          ))}
        </>
      )
    }

    return null
  }

  // ── In-progress drawing preview ───────────────────────────────────

  const renderDrawing = () => {
    if (!drawing) return null
    const { startX, startY, currentX, currentY } = drawing
    if (activeTool === 'arrow') {
      return (
        <Arrow points={[startX, startY, currentX, currentY]} stroke={activeColor} strokeWidth={strokeWidth}
          fill={activeColor} pointerLength={Math.max(10, strokeWidth * 3)}
          pointerWidth={Math.max(8, strokeWidth * 2.5)} opacity={0.75} listening={false}
        />
      )
    }
    if (activeTool === 'rect') {
      return (
        <Rect x={Math.min(startX, currentX)} y={Math.min(startY, currentY)}
          width={Math.abs(currentX - startX)} height={Math.abs(currentY - startY)}
          stroke={activeColor} strokeWidth={strokeWidth} fill="transparent" dash={[6, 3]} opacity={0.75} listening={false}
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
    if (activeTool === 'textbox') {
      return (
        <Rect x={Math.min(startX, currentX)} y={Math.min(startY, currentY)}
          width={Math.abs(currentX - startX)} height={Math.abs(currentY - startY)}
          stroke={activeColor} strokeWidth={strokeWidth} fill="transparent" dash={[6, 3]} opacity={0.75} listening={false}
        />
      )
    }
    return null
  }

  return (
    <div ref={containerRef} className="canvas-container" style={{ cursor, position: 'relative' }}>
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
          </Layer>
        </Stage>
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
            background: 'rgba(0,0,0,0.18)',
            border: `1.5px solid ${textboxSession.color}`,
            borderRadius: 3,
            outline: 'none',
            padding: '4px 6px',
            resize: 'none',
            userSelect: 'text',
            lineHeight: 1.3,
            overflow: 'hidden',
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') { textboxCommittedRef.current = true; setTextboxSession(null) }
          }}
          onBlur={(e) => finishTextbox(e.target.value)}
        />
      )}

      {ctxMenu && (
        <div className="ctx-menu" style={{ left: ctxMenu.x, top: ctxMenu.y }} onMouseDown={(e) => e.stopPropagation()}>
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
          {(onCopy || onSave) && <div className="ctx-divider" />}
          {onCopy && <button className="ctx-item" onClick={() => { onCopy(); closeCtxMenu() }}><span>{t.copy}</span></button>}
          {onSave && <button className="ctx-item" onClick={() => { onSave(); closeCtxMenu() }}><span>{t.savePng}</span></button>}
        </div>
      )}

      {image && (
        <div style={{
          position: 'absolute', bottom: 12, right: 12, background: 'rgba(0,0,0,0.55)',
          color: userZoom !== 1 ? '#9b7eff' : '#6b6b7a', fontSize: 11,
          padding: '3px 8px', borderRadius: 4, pointerEvents: 'none', userSelect: 'none', transition: 'color 0.15s',
        }}>
          {Math.round(userZoom * 100)}%
        </div>
      )}
    </div>
  )
}
