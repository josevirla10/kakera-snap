import { useEffect, useRef, useState } from 'react'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { Menu, MenuItem } from '@tauri-apps/api/menu'
import { pick } from './toolLang'

/**
 * On-screen protractor: two arms from the center, drag their ends to measure the
 * angle between them. Drag elsewhere to move, right-click / Esc to close.
 */
export function Protractor() {
  const [a1, setA1] = useState(0)     // degrees, 0 = right, counter-clockwise
  const [a2, setA2] = useState(45)
  const dragging = useRef<1 | 2 | null>(null)
  const boxRef = useRef<HTMLDivElement>(null)
  const win = getCurrentWindow()
  const L = pick({ close: 'Close', hint: 'Drag the round ends' }, { close: 'Cerrar', hint: 'Arrastrá los extremos redondos' })

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') win.close().catch(() => {}) }
    window.addEventListener('keydown', onKey)
    const onMove = (e: MouseEvent) => {
      const which = dragging.current
      const box = boxRef.current?.getBoundingClientRect()
      if (!which || !box) return
      const cx = box.left + box.width / 2
      const cy = box.top + box.height / 2
      let deg = (Math.atan2(cy - e.clientY, e.clientX - cx) * 180) / Math.PI
      if (deg < 0) deg += 360
      if (e.shiftKey) deg = Math.round(deg / 15) * 15
      ;(which === 1 ? setA1 : setA2)(deg)
    }
    const onUp = () => { dragging.current = null }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  let angle = Math.abs(a2 - a1) % 360
  if (angle > 180) angle = 360 - angle

  const size = Math.min(window.innerWidth, window.innerHeight)
  const r = size / 2 - 6
  const c = size / 2
  const pt = (deg: number, rad: number) => ({ x: c + rad * Math.cos((deg * Math.PI) / 180), y: c - rad * Math.sin((deg * Math.PI) / 180) })
  const p1 = pt(a1, r - 14)
  const p2 = pt(a2, r - 14)

  // Arc between the arms, the short way round.
  let from = a1, to = a2
  let sweep = (to - from + 360) % 360
  if (sweep > 180) { [from, to] = [to, from]; sweep = 360 - sweep }
  const arcR = r * 0.32
  const s0 = pt(from, arcR)
  const s1 = pt(to, arcR)

  const showMenu = async (e: React.MouseEvent) => {
    e.preventDefault()
    const menu = await Menu.new({ items: [await MenuItem.new({ text: L.close, accelerator: 'Esc', action: () => { win.close().catch(() => {}) } })] })
    await menu.popup()
  }

  const grip = (which: 1 | 2) => (e: React.MouseEvent) => {
    e.stopPropagation()
    if (e.button === 0) dragging.current = which
  }

  return (
    <div
      ref={boxRef}
      onMouseDown={(e) => { if (e.button === 0 && !dragging.current) win.startDragging().catch(() => {}) }}
      onContextMenu={showMenu}
      title={L.hint}
      style={{ position: 'fixed', inset: 0, cursor: 'move', userSelect: 'none' }}
    >
      <svg width={size} height={size} style={{ display: 'block' }}>
        <circle cx={c} cy={c} r={r} fill="rgba(250,236,160,0.82)" stroke="#3c2d0a" strokeWidth={1} />
        {Array.from({ length: 72 }, (_, i) => {
          const deg = i * 5
          const long = deg % 30 === 0
          const a = pt(deg, r)
          const b = pt(deg, r - (long ? 14 : deg % 10 === 0 ? 9 : 5))
          return <line key={deg} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="#3c2d0a" strokeWidth={1} />
        })}
        {Array.from({ length: 12 }, (_, i) => {
          const deg = i * 30
          const p = pt(deg, r - 26)
          return <text key={deg} x={p.x} y={p.y} fontSize={10} textAnchor="middle" dominantBaseline="middle" fill="#3c2d0a">{deg}°</text>
        })}
        <path d={`M ${s0.x} ${s0.y} A ${arcR} ${arcR} 0 0 0 ${s1.x} ${s1.y}`} fill="none" stroke="#7c5cfc" strokeWidth={2} />
        <line x1={c} y1={c} x2={p1.x} y2={p1.y} stroke="#7c5cfc" strokeWidth={2} />
        <line x1={c} y1={c} x2={p2.x} y2={p2.y} stroke="#ef4444" strokeWidth={2} />
        <circle cx={c} cy={c} r={3} fill="#3c2d0a" />
        <circle cx={p1.x} cy={p1.y} r={8} fill="#7c5cfc" stroke="#fff" strokeWidth={2} style={{ cursor: 'grab' }} onMouseDown={grip(1)} />
        <circle cx={p2.x} cy={p2.y} r={8} fill="#ef4444" stroke="#fff" strokeWidth={2} style={{ cursor: 'grab' }} onMouseDown={grip(2)} />
        <rect x={c - 34} y={c + 14} width={68} height={24} rx={6} fill="rgba(20,20,26,0.9)" />
        <text x={c} y={c + 27} fontSize={14} fontWeight={700} textAnchor="middle" dominantBaseline="middle" fill="#fff">
          {angle.toFixed(1)}°
        </text>
      </svg>
    </div>
  )
}
