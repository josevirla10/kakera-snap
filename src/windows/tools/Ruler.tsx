import { useEffect, useRef, useState } from 'react'
import { getCurrentWindow, PhysicalSize } from '@tauri-apps/api/window'
import { Menu, MenuItem, PredefinedMenuItem } from '@tauri-apps/api/menu'
import { pick } from './toolLang'

const THICK = 64 // CSS px across the ruler

/**
 * On-screen pixel ruler (screen pixels, not CSS pixels). Drag to move, drag the
 * end grip to resize, right-click to rotate / close, hover to measure.
 */
export function Ruler() {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [vertical, setVertical] = useState(false)
  const [mouse, setMouse] = useState<number | null>(null)
  const [size, setSize] = useState({ w: window.innerWidth, h: window.innerHeight })
  const win = getCurrentWindow()
  const L = pick(
    { rotate: 'Rotate (horizontal / vertical)', close: 'Close', grip: 'Drag to resize' },
    { rotate: 'Girar (horizontal / vertical)', close: 'Cerrar', grip: 'Arrastrá para cambiar el largo' },
  )

  useEffect(() => {
    const onResize = () => setSize({ w: window.innerWidth, h: window.innerHeight })
    window.addEventListener('resize', onResize)
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') win.close().catch(() => {}) }
    window.addEventListener('keydown', onKey)
    return () => { window.removeEventListener('resize', onResize); window.removeEventListener('keydown', onKey) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Draw ticks every 2 screen px (short), 10 (medium), 50 (long + label at 100).
  useEffect(() => {
    const c = canvasRef.current
    if (!c) return
    const dpr = window.devicePixelRatio || 1
    c.width = Math.round(size.w * dpr)
    c.height = Math.round(size.h * dpr)
    const ctx = c.getContext('2d')!
    ctx.fillStyle = 'rgba(250, 236, 160, 0.92)'
    ctx.fillRect(0, 0, c.width, c.height)
    ctx.strokeStyle = 'rgba(60, 45, 10, 0.6)'
    ctx.strokeRect(0.5, 0.5, c.width - 1, c.height - 1)
    ctx.fillStyle = '#3c2d0a'
    ctx.strokeStyle = '#3c2d0a'
    ctx.lineWidth = 1
    ctx.font = `${Math.round(10 * dpr)}px system-ui, sans-serif`
    const len = vertical ? c.height : c.width
    const across = vertical ? c.width : c.height
    for (let px = 0; px <= len; px += 2) {
      const tick = px % 50 === 0 ? across * 0.45 : px % 10 === 0 ? across * 0.28 : across * 0.12
      ctx.beginPath()
      if (vertical) { ctx.moveTo(0, px + 0.5); ctx.lineTo(tick, px + 0.5) }
      else { ctx.moveTo(px + 0.5, 0); ctx.lineTo(px + 0.5, tick) }
      ctx.stroke()
      if (px % 100 === 0 && px > 0) {
        if (vertical) ctx.fillText(String(px), across * 0.5, px + 4 * dpr)
        else ctx.fillText(String(px), px + 2 * dpr, across * 0.62)
      }
    }
  }, [size, vertical])

  const rotate = async () => {
    const s = await win.innerSize()
    setVertical((v) => !v)
    await win.setSize(new PhysicalSize(s.height, s.width))
  }

  const showMenu = async (e: React.MouseEvent) => {
    e.preventDefault()
    const menu = await Menu.new({
      items: [
        await MenuItem.new({ text: L.rotate, action: rotate }),
        await PredefinedMenuItem.new({ item: 'Separator' }),
        await MenuItem.new({ text: L.close, accelerator: 'Esc', action: () => { win.close().catch(() => {}) } }),
      ],
    })
    await menu.popup()
  }

  // Length grip: drag to resize along the ruler.
  const startResize = (e: React.MouseEvent) => {
    e.stopPropagation()
    e.preventDefault()
    const dpr = window.devicePixelRatio || 1
    const start = vertical ? e.screenY : e.screenX
    win.innerSize().then((s0) => {
      const onMove = (ev: MouseEvent) => {
        const d = ((vertical ? ev.screenY : ev.screenX) - start) * dpr
        const len = Math.max(120 * dpr, (vertical ? s0.height : s0.width) + d)
        win.setSize(vertical ? new PhysicalSize(s0.width, Math.round(len)) : new PhysicalSize(Math.round(len), s0.height)).catch(() => {})
      }
      const onUp = () => { window.removeEventListener('mousemove', onMove); window.removeEventListener('mouseup', onUp) }
      window.addEventListener('mousemove', onMove)
      window.addEventListener('mouseup', onUp)
    })
  }

  const dpr = window.devicePixelRatio || 1
  return (
    <div
      onMouseDown={(e) => { if (e.button === 0) win.startDragging().catch(() => {}) }}
      onMouseMove={(e) => setMouse(vertical ? e.clientY : e.clientX)}
      onMouseLeave={() => setMouse(null)}
      onContextMenu={showMenu}
      style={{ position: 'fixed', inset: 0, cursor: 'move', userSelect: 'none' }}
    >
      <canvas ref={canvasRef} style={{ width: '100%', height: '100%', display: 'block' }} />
      {mouse !== null && (
        <>
          <div style={{
            position: 'absolute', background: 'rgba(124,92,252,0.9)', pointerEvents: 'none',
            ...(vertical ? { left: 0, right: 0, top: mouse, height: 1 } : { top: 0, bottom: 0, left: mouse, width: 1 }),
          }} />
          <div style={{
            position: 'absolute', padding: '1px 5px', borderRadius: 3, background: '#7c5cfc', color: '#fff',
            font: '600 11px system-ui, sans-serif', pointerEvents: 'none',
            ...(vertical ? { left: THICK * 0.05, top: mouse + 4 } : { left: mouse + 4, bottom: 4 }),
          }}>
            {Math.round(mouse * dpr)} px
          </div>
        </>
      )}
      <div
        title={L.grip}
        onMouseDown={startResize}
        style={{
          position: 'absolute', background: 'rgba(60,45,10,0.25)',
          cursor: vertical ? 'ns-resize' : 'ew-resize',
          ...(vertical ? { left: 0, right: 0, bottom: 0, height: 8 } : { top: 0, bottom: 0, right: 0, width: 8 }),
        }}
      />
    </div>
  )
}
