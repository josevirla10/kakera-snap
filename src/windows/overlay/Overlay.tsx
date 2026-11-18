import { useCallback, useEffect, useRef, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { emit, listen } from '@tauri-apps/api/event'
import { getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow'
import { useSettingsStore } from '../../store/settingsStore'

interface Sel { x: number; y: number; w: number; h: number }
type RegionAction = 'edit' | 'copy' | 'save' | 'pin'
type Handle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w'

interface OverlayInfo {
  screenshot: string
  originX: number
  originY: number
  /** Windows on this monitor, topmost first, in CSS pixels. */
  windows: Sel[]
  mode: string
}

const ACCENT = '#7c5cfc'
const ACCENT_LIGHT = '#9b7eff'
const OVERLAY_FILL = 'rgba(0, 0, 0, 0.48)'
const BAR_H = 40
const BAR_W = 400
const HANDLE = 8
const LOUPE = 128      // loupe size (CSS px)
const LOUPE_PIXELS = 15 // screenshot pixels across the loupe
const CLICK_SLOP = 4   // a "drag" shorter than this is a click (select the window under it)

const HANDLE_CURSORS: Record<Handle, string> = {
  nw: 'nwse-resize', se: 'nwse-resize', ne: 'nesw-resize', sw: 'nesw-resize',
  n: 'ns-resize', s: 'ns-resize', e: 'ew-resize', w: 'ew-resize',
}

function handlePoints(s: Sel): [Handle, number, number][] {
  const { x, y, w, h } = s
  return [
    ['nw', x, y], ['n', x + w / 2, y], ['ne', x + w, y], ['e', x + w, y + h / 2],
    ['se', x + w, y + h], ['s', x + w / 2, y + h], ['sw', x, y + h], ['w', x, y + h / 2],
  ]
}

const inside = (s: Sel, x: number, y: number) => x >= s.x && x <= s.x + s.w && y >= s.y && y <= s.y + s.h

export function Overlay() {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const loupeRef = useRef<HTMLCanvasElement>(null)
  const screenshotRef = useRef<HTMLImageElement | null>(null)
  const sampleRef = useRef<CanvasRenderingContext2D | null>(null)
  const infoRef = useRef<OverlayInfo | null>(null)
  const [ready, setReady] = useState(false)
  const [mode, setMode] = useState<'capture' | 'scroll' | 'record' | 'recordWindow' | 'picker'>('capture')
  // Selection waiting for the user to pick an action (Edit / Copy / Save / Pin).
  const [pending, setPending] = useState<Sel | null>(null)
  const pendingRef = useRef<Sel | null>(null)
  pendingRef.current = pending
  const busyRef = useRef(false)
  const [cursor, setCursor] = useState('crosshair')
  const [loupe, setLoupe] = useState<{ x: number; y: number; px: number; py: number; color: string } | null>(null)

  // Current pointer gesture.
  const gesture = useRef<
    | { kind: 'new'; sx: number; sy: number; moved: boolean }
    | { kind: 'move'; sx: number; sy: number; orig: Sel }
    | { kind: 'resize'; handle: Handle; orig: Sel }
    | null
  >(null)
  const hoverWinRef = useRef<Sel | null>(null)

  const label = getCurrentWebviewWindow().label
  const lang = (() => { try { return localStorage.getItem('kakera-snap-lang') === 'en' ? 'en' : 'es' } catch { return 'es' } })()

  // ── Drawing ────────────────────────────────────────────────────────────────

  const drawFrame = useCallback((sel: Sel | null, hover: Sel | null = null, withHandles = false) => {
    const canvas = canvasRef.current
    const img = screenshotRef.current
    if (!canvas || !img) return
    const ctx = canvas.getContext('2d')!
    const W = canvas.width
    const H = canvas.height

    ctx.clearRect(0, 0, W, H)
    ctx.drawImage(img, 0, 0, W, H)
    ctx.fillStyle = OVERLAY_FILL
    ctx.fillRect(0, 0, W, H)

    const sx = img.naturalWidth / W
    const sy = img.naturalHeight / H
    const reveal = (r: Sel) => {
      ctx.clearRect(r.x, r.y, r.w, r.h)
      ctx.drawImage(img, r.x * sx, r.y * sy, r.w * sx, r.h * sy, r.x, r.y, r.w, r.h)
    }

    // Hovered window (before any selection): lit up with a thin outline.
    if (!sel && hover) {
      reveal(hover)
      ctx.strokeStyle = ACCENT_LIGHT
      ctx.lineWidth = 3
      ctx.strokeRect(hover.x + 1.5, hover.y + 1.5, hover.w - 3, hover.h - 3)
      return
    }
    if (!sel || sel.w < 1 || sel.h < 1) return

    reveal(sel)
    ctx.strokeStyle = ACCENT
    ctx.lineWidth = 2
    ctx.strokeRect(sel.x + 1, sel.y + 1, sel.w - 2, sel.h - 2)

    // Resize handles (pending selection) or just corner marks (while drawing).
    ctx.fillStyle = ACCENT_LIGHT
    if (withHandles) {
      ctx.strokeStyle = '#fff'
      ctx.lineWidth = 1
      for (const [, hx, hy] of handlePoints(sel)) {
        ctx.fillRect(hx - HANDLE / 2, hy - HANDLE / 2, HANDLE, HANDLE)
        ctx.strokeRect(hx - HANDLE / 2 + 0.5, hy - HANDLE / 2 + 0.5, HANDLE - 1, HANDLE - 1)
      }
    }

    // Size label (physical pixels: what the image will measure).
    const text = `${Math.round(sel.w * sx)} × ${Math.round(sel.h * sy)}`
    ctx.font = 'bold 12px system-ui, sans-serif'
    const labelW = ctx.measureText(text).width + 16
    const labelH = 22
    const labelY = sel.y > labelH + 6 ? sel.y - labelH - 4 : sel.y + 4
    ctx.fillStyle = 'rgba(124, 92, 252, 0.92)'
    ctx.beginPath()
    ctx.roundRect(sel.x, labelY, labelW, labelH, 4)
    ctx.fill()
    ctx.fillStyle = '#fff'
    ctx.textBaseline = 'middle'
    ctx.fillText(text, sel.x + 8, labelY + labelH / 2)
  }, [])

  const redraw = useCallback(() => {
    const p = pendingRef.current
    drawFrame(p, p ? null : hoverWinRef.current, !!p)
  }, [drawFrame])

  // ── Load this monitor's screenshot and windows ────────────────────────────

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    canvas.width = window.innerWidth
    canvas.height = window.innerHeight

    invoke<OverlayInfo | null>('get_overlay_info').then((info) => {
      if (!info) return
      infoRef.current = info
      setMode(['scroll', 'record', 'recordWindow', 'picker'].includes(info.mode) ? info.mode as 'scroll' : 'capture')
      const img = new window.Image()
      img.onload = () => {
        screenshotRef.current = img
        const sample = document.createElement('canvas')
        sample.width = img.naturalWidth
        sample.height = img.naturalHeight
        const sctx = sample.getContext('2d', { willReadFrequently: true })!
        sctx.drawImage(img, 0, 0)
        sampleRef.current = sctx
        setReady(true)
        drawFrame(null)
      }
      img.src = info.screenshot
    })
  }, [drawFrame])

  // Rust sizes the window right after creating it, possibly after this mounted.
  useEffect(() => {
    const onResize = () => {
      const canvas = canvasRef.current
      if (!canvas) return
      canvas.width = window.innerWidth
      canvas.height = window.innerHeight
      redraw()
    }
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [redraw])

  // Another monitor's overlay started a selection: drop ours.
  useEffect(() => {
    const un = listen<string>('overlay-reset', (e) => {
      if (e.payload === label) return
      setPending(null)
      pendingRef.current = null
      gesture.current = null
      hoverWinRef.current = null
      setLoupe(null)
      drawFrame(null)
    })
    return () => { un.then((f) => f()) }
  }, [label, drawFrame])

  // ── Coordinates ───────────────────────────────────────────────────────────

  const scaleXY = () => {
    const img = screenshotRef.current!
    return { sx: img.naturalWidth / window.innerWidth, sy: img.naturalHeight / window.innerHeight }
  }

  /** The selection in this monitor's screenshot pixels. */
  const toLocalPixels = (sel: Sel) => {
    const { sx, sy } = scaleXY()
    return {
      x: Math.round(sel.x * sx), y: Math.round(sel.y * sy),
      w: Math.max(1, Math.round(sel.w * sx)), h: Math.max(1, Math.round(sel.h * sy)),
    }
  }

  /** The selection in physical desktop pixels (for scroll capture / repeat region). */
  const toDesktopPixels = (sel: Sel) => {
    const p = toLocalPixels(sel)
    const info = infoRef.current
    return { ...p, x: p.x + (info?.originX ?? 0), y: p.y + (info?.originY ?? 0) }
  }

  const clampSel = (s: Sel): Sel => {
    const W = window.innerWidth
    const H = window.innerHeight
    const w = Math.min(s.w, W)
    const h = Math.min(s.h, H)
    return { x: Math.max(0, Math.min(W - w, s.x)), y: Math.max(0, Math.min(H - h, s.y)), w, h }
  }

  const windowAt = (x: number, y: number): Sel | null =>
    infoRef.current?.windows.find((w) => inside(w, x, y)) ?? null

  // ── Finishing ─────────────────────────────────────────────────────────────

  const finish = useCallback(async (sel: Sel, action: RegionAction) => {
    if (busyRef.current || !screenshotRef.current) return
    busyRef.current = true
    try {
      useSettingsStore.getState().setLastRegion(toDesktopPixels(sel))
    } catch { /* storage unavailable: repeat-region just won't know it */ }
    const { x, y, w, h } = toLocalPixels(sel)
    const offscreen = document.createElement('canvas')
    offscreen.width = w
    offscreen.height = h
    offscreen.getContext('2d')!.drawImage(screenshotRef.current, x, y, w, h, 0, 0, w, h)
    try {
      await invoke('finish_region_capture', { dataUrl: offscreen.toDataURL('image/png'), action, rect: toDesktopPixels(sel) })
    } catch (err) {
      console.error(err)
      busyRef.current = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  /** A selection is complete: scroll mode returns it, otherwise ask or act per Settings. */
  const complete = useCallback((sel: Sel) => {
    if (mode === 'scroll' || mode === 'record' || mode === 'recordWindow') {
      busyRef.current = true
      invoke('finish_region_select', { rect: toDesktopPixels(sel) }).catch(() => { busyRef.current = false })
      return
    }
    const preset = useSettingsStore.getState().regionAction
    if (preset === 'edit' || preset === 'copy') { finish(sel, preset); return }
    setPending(sel)
    pendingRef.current = sel
    drawFrame(sel, null, true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, finish, drawFrame])

  // ── Keyboard ──────────────────────────────────────────────────────────────

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        invoke('cancel_region_capture').catch(console.error)
        return
      }
      const sel = pendingRef.current
      if (!sel) return
      const mod = e.ctrlKey || e.metaKey
      const k = e.key.toLowerCase()
      if (e.key === 'Enter') { e.preventDefault(); finish(sel, 'edit'); return }
      if (mod && k === 'c') { e.preventDefault(); finish(sel, 'copy'); return }
      if (mod && k === 's') { e.preventDefault(); finish(sel, 'save'); return }
      if (mod && k === 't') { e.preventDefault(); finish(sel, 'pin'); return }
      // Arrows nudge the selection (Shift: 10 px); with Alt they resize it.
      const step = e.shiftKey ? 10 : 1
      const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key]
      if (d) {
        e.preventDefault()
        const next = e.altKey
          ? clampSel({ ...sel, w: Math.max(4, sel.w + d[0]), h: Math.max(4, sel.h + d[1]) })
          : clampSel({ ...sel, x: sel.x + d[0], y: sel.y + d[1] })
        setPending(next)
        pendingRef.current = next
        drawFrame(next, null, true)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [finish, drawFrame])

  // ── Loupe ─────────────────────────────────────────────────────────────────

  const updateLoupe = (x: number, y: number) => {
    const img = screenshotRef.current
    const sample = sampleRef.current
    const c = loupeRef.current
    if (!img || !sample || !c) return
    const { sx, sy } = scaleXY()
    const px = Math.min(img.naturalWidth - 1, Math.max(0, Math.floor(x * sx)))
    const py = Math.min(img.naturalHeight - 1, Math.max(0, Math.floor(y * sy)))
    const d = sample.getImageData(px, py, 1, 1).data
    const color = `#${[d[0], d[1], d[2]].map((v) => v.toString(16).padStart(2, '0')).join('')}`

    const dpr = window.devicePixelRatio || 1
    c.width = LOUPE * dpr
    c.height = LOUPE * dpr
    const ctx = c.getContext('2d')!
    ctx.imageSmoothingEnabled = false
    const half = Math.floor(LOUPE_PIXELS / 2)
    ctx.fillStyle = '#000'
    ctx.fillRect(0, 0, c.width, c.height)
    ctx.drawImage(img, px - half, py - half, LOUPE_PIXELS, LOUPE_PIXELS, 0, 0, c.width, c.height)
    // Crosshair on the center pixel.
    const cell = c.width / LOUPE_PIXELS
    ctx.strokeStyle = 'rgba(124, 92, 252, 0.9)'
    ctx.lineWidth = Math.max(1, dpr)
    ctx.strokeRect(half * cell, half * cell, cell, cell)
    ctx.fillStyle = 'rgba(124, 92, 252, 0.25)'
    ctx.fillRect(0, half * cell, half * cell, cell)
    ctx.fillRect((half + 1) * cell, half * cell, c.width, cell)
    ctx.fillRect(half * cell, 0, cell, half * cell)
    ctx.fillRect(half * cell, (half + 1) * cell, cell, c.height)
    const info = infoRef.current
    setLoupe({ x, y, px: px + (info?.originX ?? 0), py: py + (info?.originY ?? 0), color })
  }

  // ── Mouse ─────────────────────────────────────────────────────────────────

  const handleAt = (s: Sel, x: number, y: number): Handle | null => {
    for (const [h, hx, hy] of handlePoints(s)) {
      if (Math.abs(x - hx) <= HANDLE && Math.abs(y - hy) <= HANDLE) return h
    }
    return null
  }

  const onMouseDown = (e: React.MouseEvent) => {
    if (e.button !== 0 || busyRef.current || !ready) return
    const { clientX: x, clientY: y } = e
    // Color picker: the click picks the pixel under the mouse.
    if (mode === 'picker') {
      const sample = sampleRef.current
      if (!sample) return
      const { sx, sy } = scaleXY()
      const d = sample.getImageData(Math.floor(x * sx), Math.floor(y * sy), 1, 1).data
      const color = `#${[d[0], d[1], d[2]].map((v) => v.toString(16).padStart(2, '0')).join('')}`.toUpperCase()
      busyRef.current = true
      invoke('finish_color_pick', { color }).catch(() => { busyRef.current = false })
      return
    }
    const sel = pendingRef.current
    if (sel) {
      const h = handleAt(sel, x, y)
      if (h) { gesture.current = { kind: 'resize', handle: h, orig: sel }; return }
      if (inside(sel, x, y)) { gesture.current = { kind: 'move', sx: x, sy: y, orig: sel }; return }
    }
    // A new selection here: the other monitors drop theirs.
    emit('overlay-reset', label).catch(() => {})
    setPending(null)
    pendingRef.current = null
    gesture.current = { kind: 'new', sx: x, sy: y, moved: false }
  }

  const onMouseMove = (e: React.MouseEvent) => {
    const { clientX: x, clientY: y } = e
    if (ready) updateLoupe(x, y)
    const g = gesture.current

    if (!g) {
      if (mode === 'picker') return
      const sel = pendingRef.current
      if (sel) {
        const h = handleAt(sel, x, y)
        setCursor(h ? HANDLE_CURSORS[h] : inside(sel, x, y) ? 'move' : 'crosshair')
        return
      }
      setCursor('crosshair')
      // Highlight the window under the mouse (click selects it).
      const win = windowAt(x, y)
      if (win !== hoverWinRef.current) {
        hoverWinRef.current = win
        drawFrame(null, win)
      }
      return
    }

    if (g.kind === 'new') {
      if (mode === 'recordWindow') return
      if (!g.moved && Math.abs(x - g.sx) < CLICK_SLOP && Math.abs(y - g.sy) < CLICK_SLOP) return
      g.moved = true
      drawFrame({ x: Math.min(g.sx, x), y: Math.min(g.sy, y), w: Math.abs(x - g.sx), h: Math.abs(y - g.sy) })
      return
    }
    if (g.kind === 'move') {
      const next = clampSel({ ...g.orig, x: g.orig.x + x - g.sx, y: g.orig.y + y - g.sy })
      pendingRef.current = next
      drawFrame(next, null, true)
      return
    }
    // Resize: move the dragged edges, keeping the opposite ones fixed.
    const o = g.orig
    let x0 = o.x, y0 = o.y, x1 = o.x + o.w, y1 = o.y + o.h
    if (g.handle.includes('w')) x0 = x
    if (g.handle.includes('e')) x1 = x
    if (g.handle.includes('n')) y0 = y
    if (g.handle.includes('s')) y1 = y
    const next = clampSel({ x: Math.min(x0, x1), y: Math.min(y0, y1), w: Math.max(1, Math.abs(x1 - x0)), h: Math.max(1, Math.abs(y1 - y0)) })
    pendingRef.current = next
    drawFrame(next, null, true)
  }

  const onMouseUp = (e: React.MouseEvent) => {
    const g = gesture.current
    gesture.current = null
    if (!g) return
    if (g.kind === 'move' || g.kind === 'resize') {
      // Commit what was being previewed.
      const sel = pendingRef.current
      if (sel) { setPending(sel); drawFrame(sel, null, true) }
      return
    }
    const { clientX: x, clientY: y } = e
    if (!g.moved) {
      // Click: the window under the mouse, or the whole monitor over the desktop.
      complete(windowAt(x, y) ?? { x: 0, y: 0, w: window.innerWidth, h: window.innerHeight })
      return
    }
    const sel = { x: Math.min(g.sx, x), y: Math.min(g.sy, y), w: Math.abs(x - g.sx), h: Math.abs(y - g.sy) }
    if (sel.w < 4 || sel.h < 4) { drawFrame(null); return }
    complete(sel)
  }

  const onDoubleClick = (e: React.MouseEvent) => {
    const sel = pendingRef.current
    if (sel && inside(sel, e.clientX, e.clientY)) finish(sel, 'edit')
  }

  const onMouseLeave = () => setLoupe(null)

  // Action bar below the selection (above it, or inside it, when there's no room).
  let barPos: { top: number; left: number } | null = null
  if (pending) {
    const below = pending.y + pending.h + 8
    const above = pending.y - BAR_H - 8
    const top = below + BAR_H < window.innerHeight ? below : above > 0 ? above : pending.y + pending.h - BAR_H - 8
    const left = Math.min(Math.max(8, pending.x + pending.w - BAR_W), window.innerWidth - BAR_W - 8)
    barPos = { top, left }
  }
  const L = lang === 'en'
    ? { edit: 'Edit', copy: 'Copy', save: 'Save', pin: 'Pin', cancel: 'Cancel',
        scrollHint: 'Select the area that scrolls (e.g. a web page), or click a window. Esc cancels.',
        recordHint: 'Select the area to record, or click a window (on the desktop: the whole screen). Esc cancels.',
        pickerHint: 'Click a pixel to copy its color. Esc cancels.',
        recordWindowHint: 'Click the window to record. Esc cancels.' }
    : { edit: 'Editar', copy: 'Copiar', save: 'Guardar', pin: 'Fijar', cancel: 'Cancelar',
        scrollHint: 'Seleccioná el área que se desplaza (por ejemplo, una página web) o hacé clic en una ventana. Esc cancela.',
        recordHint: 'Seleccioná el área a grabar o hacé clic en una ventana (en el escritorio: la pantalla entera). Esc cancela.',
        pickerHint: 'Hacé clic en un píxel para copiar su color. Esc cancela.',
        recordWindowHint: 'Hacé clic en la ventana que querés grabar. Esc cancela.' }

  // Loupe placement: bottom-right of the pointer, flipped near the edges.
  // The loupe is for precise pixels: useless when you just click a window.
  const showLoupe = !!loupe && !pending && mode !== 'recordWindow'
  const loupeLeft = loupe ? (loupe.x + 20 + LOUPE > window.innerWidth ? loupe.x - 20 - LOUPE : loupe.x + 20) : 0
  const loupeTop = loupe ? (loupe.y + 20 + LOUPE + 40 > window.innerHeight ? loupe.y - 20 - LOUPE - 40 : loupe.y + 20) : 0

  return (
    <>
    {mode !== 'capture' && (
      <div style={{
        position: 'fixed', top: 16, left: '50%', transform: 'translateX(-50%)', zIndex: 2,
        padding: '8px 14px', borderRadius: 8, background: 'rgba(20,20,26,0.9)', color: '#fff',
        font: '500 13px system-ui, sans-serif', pointerEvents: 'none', boxShadow: '0 6px 20px rgba(0,0,0,0.4)',
      }}>
        {mode === 'record' ? L.recordHint : mode === 'recordWindow' ? L.recordWindowHint : mode === 'picker' ? L.pickerHint : L.scrollHint}
      </div>
    )}
    <canvas
      ref={canvasRef}
      style={{
        position: 'fixed', inset: 0, width: '100%', height: '100%', display: 'block',
        cursor: ready ? cursor : 'wait', userSelect: 'none', WebkitUserSelect: 'none',
      }}
      onMouseDown={onMouseDown}
      onMouseMove={onMouseMove}
      onMouseUp={onMouseUp}
      onMouseLeave={onMouseLeave}
      onDoubleClick={onDoubleClick}
    />
    <div style={{
      position: 'fixed', left: loupeLeft, top: loupeTop, zIndex: 4, pointerEvents: 'none',
      display: showLoupe ? 'block' : 'none',
      borderRadius: 8, overflow: 'hidden', boxShadow: '0 6px 20px rgba(0,0,0,0.5)',
      border: `2px solid ${ACCENT}`, background: 'rgba(20,20,26,0.94)',
    }}>
      <canvas ref={loupeRef} style={{ width: LOUPE, height: LOUPE, display: 'block' }} />
      {loupe && (
        <div style={{ padding: '4px 8px', color: '#fff', font: '500 11px ui-monospace, Consolas, monospace', lineHeight: 1.5 }}>
          <div>{loupe.px}, {loupe.py}</div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <span style={{ width: 10, height: 10, borderRadius: 2, background: loupe.color, border: '1px solid rgba(255,255,255,0.5)' }} />
            {loupe.color.toUpperCase()}
          </div>
        </div>
      )}
    </div>
    {pending && barPos && (
      <div
        onMouseDown={(e) => e.stopPropagation()}
        style={{
          position: 'fixed', top: barPos.top, left: barPos.left, zIndex: 3, height: BAR_H,
          display: 'flex', alignItems: 'center', gap: 4, padding: '0 6px', borderRadius: 8,
          background: 'rgba(20,20,26,0.94)', boxShadow: '0 8px 24px rgba(0,0,0,0.45)',
          font: '500 13px system-ui, sans-serif',
        }}
      >
        <OverlayButton primary onClick={() => finish(pending, 'edit')} label={L.edit} kbd="Enter" />
        <OverlayButton onClick={() => finish(pending, 'copy')} label={L.copy} kbd="Ctrl+C" />
        <OverlayButton onClick={() => finish(pending, 'save')} label={L.save} kbd="Ctrl+S" />
        <OverlayButton onClick={() => finish(pending, 'pin')} label={L.pin} kbd="Ctrl+T" />
        <OverlayButton onClick={() => { invoke('cancel_region_capture').catch(console.error) }} label={L.cancel} kbd="Esc" />
      </div>
    )}
    </>
  )
}

function OverlayButton({ label, kbd, onClick, primary }: { label: string; kbd: string; onClick: () => void; primary?: boolean }) {
  const [hover, setHover] = useState(false)
  return (
    <button
      onClick={onClick}
      title={kbd}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      style={{
        height: 30, padding: '0 12px', border: 'none', borderRadius: 6, cursor: 'pointer',
        font: 'inherit', color: '#fff',
        background: primary ? (hover ? ACCENT_LIGHT : ACCENT) : (hover ? 'rgba(255,255,255,0.14)' : 'transparent'),
      }}
    >
      {label}
    </button>
  )
}
