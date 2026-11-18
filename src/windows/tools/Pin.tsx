import { useEffect, useRef, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { emitTo } from '@tauri-apps/api/event'
import { getCurrentWindow, PhysicalSize } from '@tauri-apps/api/window'
import { Menu, MenuItem, PredefinedMenuItem, Submenu } from '@tauri-apps/api/menu'
import { save } from '@tauri-apps/plugin-dialog'
import { pick } from './toolLang'

const MIN_SCALE = 0.1
const MAX_SCALE = 8

/**
 * A pinned image: always on top, dragged around with the mouse.
 * Wheel = zoom, Ctrl+wheel = opacity, double-click / Esc = close, right-click = menu.
 */
export function Pin() {
  const [src, setSrc] = useState<string | null>(null)
  const [opacity, setOpacity] = useState(1)
  const [toast, setToast] = useState<string | null>(null)
  const [focused, setFocused] = useState(true)
  const scaleRef = useRef(1)
  const baseRef = useRef<{ w: number; h: number } | null>(null)
  const toastTimer = useRef<number | undefined>(undefined)
  const win = getCurrentWindow()

  const L = pick(
    { copy: 'Copy', save: 'Save as…', edit: 'Open in editor', zoom100: 'Actual size (100%)', opacity: 'Opacity',
      close: 'Close', closeAll: 'Close all pinned images', copied: 'Copied', saved: 'Saved' },
    { copy: 'Copiar', save: 'Guardar como…', edit: 'Abrir en el editor', zoom100: 'Tamaño real (100 %)', opacity: 'Opacidad',
      close: 'Cerrar', closeAll: 'Cerrar todas las imágenes fijadas', copied: 'Copiado', saved: 'Guardado' },
  )

  useEffect(() => {
    invoke<string | null>('get_pin_image').then((d) => setSrc(d ?? null)).catch(() => {})
    win.innerSize().then((s) => { baseRef.current = { w: s.width, h: s.height } }).catch(() => {})
    const un = win.onFocusChanged(({ payload }) => setFocused(payload))
    return () => { un.then((f) => f()) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const flash = (msg: string) => {
    setToast(msg)
    window.clearTimeout(toastTimer.current)
    toastTimer.current = window.setTimeout(() => setToast(null), 900)
  }

  const setScale = (scale: number) => {
    const base = baseRef.current
    if (!base) return
    scaleRef.current = Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale))
    win.setSize(new PhysicalSize(
      Math.max(16, Math.round(base.w * scaleRef.current)),
      Math.max(16, Math.round(base.h * scaleRef.current)),
    )).catch(() => {})
    flash(`${Math.round(scaleRef.current * 100)} %`)
  }

  const changeOpacity = (o: number) => {
    const v = Math.min(1, Math.max(0.15, o))
    setOpacity(v)
    flash(`${Math.round(v * 100)} %`)
  }

  const copy = async () => {
    if (!src) return
    await invoke('copy_to_clipboard', { data: src }).then(() => flash(L.copied)).catch(() => {})
  }

  const saveAs = async () => {
    if (!src) return
    const path = await save({ filters: [{ name: 'PNG', extensions: ['png'] }], defaultPath: 'kakera-snap-pin.png' }).catch(() => null)
    if (!path) return
    await invoke('save_screenshot', { path, data: src }).then(() => flash(L.saved)).catch(() => {})
  }

  const openInEditor = async () => {
    if (!src) return
    await emitTo('main', 'pin-edit', src).catch(() => {})
  }

  const close = () => { win.close().catch(() => {}) }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey
      const k = e.key.toLowerCase()
      if (e.key === 'Escape') close()
      else if (mod && k === 'c') { e.preventDefault(); copy() }
      else if (mod && k === 's') { e.preventDefault(); saveAs() }
      else if (k === 'e') openInEditor()
      else if (k === '0' || (mod && k === '0')) setScale(1)
      else if (k === '+' || k === '=') setScale(scaleRef.current * 1.1)
      else if (k === '-') setScale(scaleRef.current / 1.1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [src])

  const onWheel = (e: React.WheelEvent) => {
    const up = e.deltaY < 0
    if (e.ctrlKey) changeOpacity(opacity + (up ? 0.1 : -0.1))
    else setScale(scaleRef.current * (up ? 1.1 : 1 / 1.1))
  }

  const showMenu = async (e: React.MouseEvent) => {
    e.preventDefault()
    const sep = () => PredefinedMenuItem.new({ item: 'Separator' })
    const opacityItems = await Promise.all([100, 80, 60, 40].map((v) =>
      MenuItem.new({ text: `${v} %`, action: () => changeOpacity(v / 100) })))
    const menu = await Menu.new({
      items: [
        await MenuItem.new({ text: L.copy, accelerator: 'Ctrl+C', action: copy }),
        await MenuItem.new({ text: L.save, accelerator: 'Ctrl+S', action: saveAs }),
        await MenuItem.new({ text: L.edit, accelerator: 'E', action: openInEditor }),
        await sep(),
        await MenuItem.new({ text: L.zoom100, accelerator: '0', action: () => setScale(1) }),
        await Submenu.new({ text: L.opacity, items: opacityItems }),
        await sep(),
        await MenuItem.new({ text: L.close, accelerator: 'Esc', action: close }),
        await MenuItem.new({ text: L.closeAll, action: () => { invoke('close_all_pins').catch(() => {}) } }),
      ],
    })
    await menu.popup()
  }

  return (
    <div
      onMouseDown={(e) => { if (e.button === 0 && e.detail === 1) win.startDragging().catch(() => {}) }}
      onDoubleClick={close}
      onWheel={onWheel}
      onContextMenu={showMenu}
      style={{
        position: 'fixed', inset: 0, cursor: 'move', userSelect: 'none',
        outline: `1px solid ${focused ? 'rgba(124,92,252,0.95)' : 'rgba(124,92,252,0.45)'}`, outlineOffset: -1,
      }}
    >
      {src && (
        <img
          src={src}
          draggable={false}
          style={{ width: '100%', height: '100%', display: 'block', opacity, pointerEvents: 'none' }}
        />
      )}
      {toast && (
        <div style={{
          position: 'absolute', top: '50%', left: '50%', transform: 'translate(-50%, -50%)',
          padding: '4px 10px', borderRadius: 6, background: 'rgba(20,20,26,0.88)', color: '#fff',
          font: '600 12px system-ui, sans-serif', pointerEvents: 'none', whiteSpace: 'nowrap',
        }}>
          {toast}
        </div>
      )}
    </div>
  )
}
