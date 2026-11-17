import { useCallback, useEffect, useRef, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'

interface Sel { x: number; y: number; w: number; h: number }

const ACCENT = '#7c5cfc'
const ACCENT_LIGHT = '#9b7eff'
const OVERLAY_FILL = 'rgba(0, 0, 0, 0.48)'

export function Overlay() {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const screenshotRef = useRef<HTMLImageElement | null>(null)
  const isDragging = useRef(false)
  const startRef = useRef<{ x: number; y: number } | null>(null)
  const [ready, setReady] = useState(false)
  // "scroll": the user picks the area to scroll-capture; we return its rectangle.
  const [mode, setMode] = useState<'capture' | 'scroll'>('capture')
  useEffect(() => {
    invoke<string>('get_overlay_mode').then((m) => setMode(m === 'scroll' ? 'scroll' : 'capture')).catch(() => {})
  }, [])
  const lang = (() => { try { return localStorage.getItem('kakera-snap-lang') === 'en' ? 'en' : 'es' } catch { return 'es' } })()

  // ── Drawing ────────────────────────────────────────────────────────────────

  const drawFrame = useCallback((sel: Sel | null) => {
    const canvas = canvasRef.current
    const img = screenshotRef.current
    if (!canvas || !img) return
    const ctx = canvas.getContext('2d')!
    const W = canvas.width
    const H = canvas.height

    ctx.clearRect(0, 0, W, H)

    // Background: frozen screenshot
    ctx.drawImage(img, 0, 0, W, H)

    // Dark overlay
    ctx.fillStyle = OVERLAY_FILL
    ctx.fillRect(0, 0, W, H)

    if (!sel || sel.w < 1 || sel.h < 1) return

    // Cut through the dark overlay to show the original screenshot
    ctx.clearRect(sel.x, sel.y, sel.w, sel.h)
    ctx.drawImage(img, sel.x, sel.y, sel.w, sel.h, sel.x, sel.y, sel.w, sel.h)

    // Selection border
    ctx.strokeStyle = ACCENT
    ctx.lineWidth = 2
    ctx.strokeRect(sel.x + 1, sel.y + 1, sel.w - 2, sel.h - 2)

    // Corner handles
    const hs = 6
    ctx.fillStyle = ACCENT_LIGHT
    const corners: [number, number][] = [
      [sel.x, sel.y],
      [sel.x + sel.w - hs, sel.y],
      [sel.x, sel.y + sel.h - hs],
      [sel.x + sel.w - hs, sel.y + sel.h - hs],
    ]
    corners.forEach(([cx, cy]) => ctx.fillRect(cx, cy, hs, hs))

    // Size label
    const label = `${Math.round(sel.w)} × ${Math.round(sel.h)}`
    const labelW = label.length * 8 + 16
    const labelH = 22
    const labelX = sel.x
    const labelY = sel.y > labelH + 6 ? sel.y - labelH - 4 : sel.y + 4
    ctx.fillStyle = 'rgba(124, 92, 252, 0.92)'
    ctx.beginPath()
    ctx.roundRect(labelX, labelY, labelW, labelH, 4)
    ctx.fill()
    ctx.fillStyle = '#fff'
    ctx.font = 'bold 12px system-ui, sans-serif'
    ctx.textBaseline = 'middle'
    ctx.fillText(label, labelX + 8, labelY + labelH / 2)
  }, [])

  // ── Load screenshot from Rust state ───────────────────────────────────────

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    canvas.width = window.innerWidth
    canvas.height = window.innerHeight

    invoke<string | null>('get_overlay_screenshot').then((dataUrl) => {
      if (!dataUrl) return
      const img = new window.Image()
      img.onload = () => {
        screenshotRef.current = img
        setReady(true)
        drawFrame(null)
      }
      img.src = dataUrl
    })
  }, [drawFrame])

  // Keep the canvas matched to the window: Rust sizes the window right after
  // creating it, which can land after this component mounted.
  useEffect(() => {
    const onResize = () => {
      const canvas = canvasRef.current
      if (!canvas) return
      canvas.width = window.innerWidth
      canvas.height = window.innerHeight
      if (!isDragging.current) drawFrame(null)
    }
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [drawFrame])

  // ── Keyboard: ESC cancels ─────────────────────────────────────────────────

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        invoke('cancel_region_capture').catch(console.error)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // ── Mouse events ──────────────────────────────────────────────────────────

  const getSel = (end: { x: number; y: number }): Sel | null => {
    const s = startRef.current
    if (!s) return null
    return {
      x: Math.min(s.x, end.x),
      y: Math.min(s.y, end.y),
      w: Math.abs(end.x - s.x),
      h: Math.abs(end.y - s.y),
    }
  }

  const onMouseDown = (e: React.MouseEvent) => {
    if (e.button !== 0) return
    isDragging.current = true
    startRef.current = { x: e.clientX, y: e.clientY }
  }

  const onMouseMove = (e: React.MouseEvent) => {
    if (!isDragging.current) return
    drawFrame(getSel({ x: e.clientX, y: e.clientY }))
  }

  const onMouseUp = async (e: React.MouseEvent) => {
    if (!isDragging.current || !startRef.current) return
    isDragging.current = false

    const sel = getSel({ x: e.clientX, y: e.clientY })
    if (!sel || sel.w < 4 || sel.h < 4) {
      await invoke('cancel_region_capture')
      return
    }

    // Crop from the original screenshot using physical pixel coordinates
    const img = screenshotRef.current!
    const scaleX = img.naturalWidth / window.innerWidth
    const scaleY = img.naturalHeight / window.innerHeight
    const cropX = Math.round(sel.x * scaleX)
    const cropY = Math.round(sel.y * scaleY)
    const cropW = Math.round(sel.w * scaleX)
    const cropH = Math.round(sel.h * scaleY)

    if (mode === 'scroll') {
      await invoke('finish_region_select', { rect: { x: cropX, y: cropY, w: cropW, h: cropH } })
      return
    }

    const offscreen = document.createElement('canvas')
    offscreen.width = cropW
    offscreen.height = cropH
    const octx = offscreen.getContext('2d')!
    octx.drawImage(img, cropX, cropY, cropW, cropH, 0, 0, cropW, cropH)
    const croppedDataUrl = offscreen.toDataURL('image/png')

    await invoke('finish_region_capture', { dataUrl: croppedDataUrl })
  }

  return (
    <>
    {mode === 'scroll' && (
      <div style={{
        position: 'fixed', top: 16, left: '50%', transform: 'translateX(-50%)', zIndex: 2,
        padding: '8px 14px', borderRadius: 8, background: 'rgba(20,20,26,0.9)', color: '#fff',
        font: '500 13px system-ui, sans-serif', pointerEvents: 'none', boxShadow: '0 6px 20px rgba(0,0,0,0.4)',
      }}>
        {lang === 'en'
          ? 'Select the area that scrolls (e.g. a web page). Esc cancels.'
          : 'Seleccioná el área que se desplaza (por ejemplo, una página web). Esc cancela.'}
      </div>
    )}
    <canvas
      ref={canvasRef}
      style={{
        position: 'fixed',
        inset: 0,
        width: '100%',
        height: '100%',
        display: 'block',
        cursor: ready ? 'crosshair' : 'wait',
        userSelect: 'none',
        WebkitUserSelect: 'none',
      }}
      onMouseDown={onMouseDown}
      onMouseMove={onMouseMove}
      onMouseUp={onMouseUp}
    />
    </>
  )
}
