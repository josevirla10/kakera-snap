import { useRef, useState, type CSSProperties, type MouseEvent as ReactMouseEvent } from 'react'

/**
 * Lets a modal be moved by dragging its header (e.g. to see the image behind it).
 *
 * - `headerProps` goes on the header element (drag handle; buttons inside it still click).
 * - `modalStyle` goes on the modal box.
 * - `backdropProps` goes on the backdrop: it closes on click only when the click
 *   also started on the backdrop, so ending a drag outside the modal doesn't close it.
 */
export function useDraggableModal(onBackdropClick: () => void) {
  const [offset, setOffset] = useState({ x: 0, y: 0 })
  const downOnBackdrop = useRef(false)

  const onHeaderMouseDown = (e: ReactMouseEvent) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest('button, input, select, textarea')) return
    e.preventDefault()
    const startX = e.clientX - offset.x
    const startY = e.clientY - offset.y
    const onMove = (ev: MouseEvent) => {
      // Keep at least part of the header reachable inside the window.
      const maxX = window.innerWidth / 2
      const maxY = window.innerHeight / 2
      setOffset({
        x: Math.max(-maxX, Math.min(maxX, ev.clientX - startX)),
        y: Math.max(-maxY + 20, Math.min(maxY - 20, ev.clientY - startY)),
      })
    }
    const onUp = () => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
  }

  const modalStyle: CSSProperties = { transform: `translate(${offset.x}px, ${offset.y}px)` }

  return {
    modalStyle,
    headerProps: { onMouseDown: onHeaderMouseDown, style: { cursor: 'move' } as CSSProperties },
    backdropProps: {
      onMouseDown: (e: ReactMouseEvent) => { downOnBackdrop.current = e.target === e.currentTarget },
      onClick: (e: ReactMouseEvent) => {
        if (downOnBackdrop.current && e.target === e.currentTarget) onBackdropClick()
        downOnBackdrop.current = false
      },
    },
  }
}
