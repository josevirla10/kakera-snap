import { useEffect, useRef, useState } from 'react'
import { useEditorStore } from '../store/editorStore'
import { useLanguage } from '../context/LanguageContext'
import type { Strings } from '../i18n'
import {
  NUMBER_BADGE_COLORS, STAMPS, STAMP_CATEGORIES, resolvePaint,
  type StampCategory, type StampDef,
} from '../lib/stamps'

const CATEGORY_LABELS: Record<StampCategory, keyof Strings> = {
  cursors: 'stampsCursors',
  arrows: 'stampsArrows',
  markers: 'stampsMarkers',
  icons: 'stampsIcons',
}

const POPOVER_W = 300
const POPOVER_MAX_H = 460

/** SVG preview drawn from the same layer data the canvas uses. */
export function StampGlyph({ def, color, size = 22 }: { def: StampDef; color: string; size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden>
      <g transform={`translate(12 12) rotate(${def.rotate ?? 0}) scale(${def.flipX ? -1 : 1} 1) translate(-12 -12)`}>
        {def.layers.map((l, i) => (
          <path
            key={i}
            d={l.d}
            fill={resolvePaint(l.fill, color) ?? 'none'}
            stroke={resolvePaint(l.stroke, color)}
            strokeWidth={l.strokeWidth}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ))}
      </g>
    </svg>
  )
}

interface StampPickerProps {
  /** The sidebar tool button; the popover opens next to it. */
  renderTrigger: (props: { onClick: () => void; active: boolean }) => React.ReactNode
}

export function StampPicker({ renderTrigger }: StampPickerProps) {
  const { t, lang } = useLanguage()
  const { activeTool, activeColor, stampId, setActiveTool, setActiveColor, setStampId } = useEditorStore()
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null)
  const wrapRef = useRef<HTMLDivElement>(null)

  const toggle = () => {
    if (!open && wrapRef.current) {
      const rect = wrapRef.current.getBoundingClientRect()
      const top = Math.max(8, Math.min(rect.top, window.innerHeight - POPOVER_MAX_H - 8))
      setPos({ top, left: rect.right + 6 })
    }
    setOpen((v) => !v)
  }

  useEffect(() => {
    if (!open) return
    const onMouseDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    window.addEventListener('mousedown', onMouseDown)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('mousedown', onMouseDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [open])

  const pickStamp = (id: string) => {
    setStampId(id)
    setActiveTool('stamp')
    setOpen(false)
  }

  // Number badges are the existing Number tool in a given color.
  const pickNumber = (color: string) => {
    setActiveColor(color)
    setActiveTool('number')
    setOpen(false)
  }

  return (
    <div className="shape-tool-wrap" ref={wrapRef}>
      {renderTrigger({ onClick: toggle, active: activeTool === 'stamp' })}
      {open && pos && (
        <div className="stamp-picker" style={{ top: pos.top, left: pos.left, width: POPOVER_W, maxHeight: POPOVER_MAX_H }}>
          <div className="stamp-picker-hint">{t.stampsHint}</div>

          <div className="stamp-picker-group">{t.stampsNumbers}</div>
          <div className="stamp-picker-grid">
            {NUMBER_BADGE_COLORS.map((c) => (
              <button
                key={c}
                className={`stamp-picker-item${activeTool === 'number' && activeColor === c ? ' active' : ''}`}
                onClick={() => pickNumber(c)}
                title={t.toolNumber}
              >
                <span className="stamp-number" style={{ background: c }}>1</span>
              </button>
            ))}
          </div>

          {STAMP_CATEGORIES.map((cat) => (
            <div key={cat}>
              <div className="stamp-picker-group">{t[CATEGORY_LABELS[cat]]}</div>
              <div className="stamp-picker-grid">
                {STAMPS.filter((s) => s.category === cat).map((s) => (
                  <button
                    key={s.id}
                    className={`stamp-picker-item${activeTool === 'stamp' && stampId === s.id ? ' active' : ''}`}
                    onClick={() => pickStamp(s.id)}
                    title={s.label[lang]}
                  >
                    <StampGlyph def={s} color={activeColor} />
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
