import { useEffect, useRef, useState } from 'react'
import { useEditorStore } from '../store/editorStore'
import { useLanguage } from '../context/LanguageContext'
import { FontPicker } from './FontPicker'
import { StampPicker } from './StampPicker'
import type { ToolType, Annotation, ShapeKind } from '../types'

const SHAPE_LABELS: Record<ShapeKind, { en: string; es: string }> = {
  roundedRect: { en: 'Rounded rectangle', es: 'Rectángulo redondeado' },
  ellipse: { en: 'Ellipse', es: 'Óvalo' },
  triangle: { en: 'Triangle', es: 'Triángulo' },
  diamond: { en: 'Diamond', es: 'Rombo' },
  pentagon: { en: 'Pentagon', es: 'Pentágono' },
  hexagon: { en: 'Hexagon', es: 'Hexágono' },
  octagon: { en: 'Octagon', es: 'Octágono' },
  star5: { en: '5-point star', es: 'Estrella de 5 puntas' },
  star6: { en: '6-point star', es: 'Estrella de 6 puntas' },
  speechBubble: { en: 'Speech bubble', es: 'Globo de diálogo' },
}

const SHAPE_OPTIONS: { kind: ShapeKind; icon: React.ReactNode }[] = [
  { kind: 'roundedRect', icon: <rect x="3" y="5" width="18" height="14" rx="4"/> },
  { kind: 'ellipse', icon: <ellipse cx="12" cy="12" rx="9" ry="6"/> },
  { kind: 'triangle', icon: <polygon points="12,4 21,20 3,20"/> },
  { kind: 'diamond', icon: <polygon points="12,3 21,12 12,21 3,12"/> },
  { kind: 'pentagon', icon: <polygon points="12,3 21,9.5 17.5,20 6.5,20 3,9.5"/> },
  { kind: 'hexagon', icon: <polygon points="7,3 17,3 22,12 17,21 7,21 2,12"/> },
  { kind: 'octagon', icon: <polygon points="8,3 16,3 21,8 21,16 16,21 8,21 3,16 3,8"/> },
  { kind: 'star5', icon: <polygon points="12,2 14.9,9 22,9.3 16.5,13.9 18.4,21 12,17 5.6,21 7.5,13.9 2,9.3 9.1,9"/> },
  { kind: 'star6', icon: <><polygon points="12,3 20,17 4,17"/><polygon points="12,21 4,7 20,7"/></> },
  { kind: 'speechBubble', icon: <path d="M4 4h16a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H9l-4 4v-4H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1z"/> },
]

const PALETTE = [
  '#ef4444',
  '#f97316',
  '#eab308',
  '#22c55e',
  '#3b82f6',
  '#7c5cfc',
  '#ffffff',
  '#111111',
]

const STROKE_WIDTHS = [2, 4, 7] as const
const OUTLINE_WIDTHS = [0, 1, 2, 3, 4] as const

interface NumberStepperProps {
  value: number
  min: number
  max: number
  onChange: (v: number) => void
  title?: string
}

/**
 * − [n] + control. Typing keeps a draft and only applies values inside the range,
 * so multi-digit numbers can be typed without clamping on every keystroke.
 */
function NumberStepper({ value, min, max, onChange, title }: NumberStepperProps) {
  const [draft, setDraft] = useState<string | null>(null)
  const clamp = (v: number) => Math.min(max, Math.max(min, Math.round(v)))
  const commit = () => {
    if (draft === null) return
    const v = Number(draft)
    if (draft.trim() !== '' && !Number.isNaN(v)) onChange(clamp(v))
    setDraft(null)
  }
  return (
    <div className="text-size-row" title={title}>
      <button className="text-size-btn" onClick={() => onChange(clamp(value - 1))}>−</button>
      <input
        type="number" min={min} max={max} className="text-size-input"
        value={draft ?? String(value)}
        onChange={(e) => {
          setDraft(e.target.value)
          const v = Number(e.target.value)
          if (e.target.value.trim() !== '' && !Number.isNaN(v) && v >= min && v <= max) onChange(Math.round(v))
        }}
        onBlur={commit}
        onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }}
      />
      <button className="text-size-btn" onClick={() => onChange(clamp(value + 1))}>+</button>
    </div>
  )
}

interface ToolButtonProps {
  tool: ToolType
  active: boolean
  onClick: () => void
  title: string
  children: React.ReactNode
}

function ToolButton({ tool: _tool, active, onClick, title, children }: ToolButtonProps) {
  return (
    <button
      className={`sidebar-tool${active ? ' sidebar-tool-active' : ''}`}
      onClick={onClick}
      title={title}
    >
      {children}
    </button>
  )
}

export function ToolsSidebar() {
  const { t, lang } = useLanguage()
  const {
    activeTool, activeColor, strokeWidth, fontSize, fontFamily, fontStyle,
    shapeKind, highlightOpacity, textOutlineWidth, textOutlineColor, fillColor,
    spotlightShape, spotlightOpacity, magnifyZoom, numberRadius,
    selectedId, activeTabId, tabs,
    setActiveTool, setActiveColor, setStrokeWidth, setFontSize, setFontFamily, setFontStyle,
    setShapeKind, setHighlightOpacity, setTextOutlineWidth, setTextOutlineColor, setFillColor,
    setSpotlightShape, setSpotlightOpacity, setMagnifyZoom, setNumberRadius,
    updateAnnotation, setNumberCounter,
  } = useEditorStore()

  const [showShapePicker, setShowShapePicker] = useState(false)
  const [shapePickerPos, setShapePickerPos] = useState<{ top: number; left: number } | null>(null)
  const shapePickerRef = useRef<HTMLDivElement>(null)

  const toggleShapePicker = () => {
    if (!showShapePicker && shapePickerRef.current) {
      const rect = shapePickerRef.current.getBoundingClientRect()
      setShapePickerPos({ top: rect.top, left: rect.right + 6 })
    }
    setShowShapePicker((v) => !v)
  }

  useEffect(() => {
    if (!showShapePicker) return
    const onClickOutside = (e: MouseEvent) => {
      if (shapePickerRef.current && !shapePickerRef.current.contains(e.target as Node)) {
        setShowShapePicker(false)
      }
    }
    window.addEventListener('mousedown', onClickOutside)
    return () => window.removeEventListener('mousedown', onClickOutside)
  }, [showShapePicker])

  const activeTab = tabs.find(t => t.id === activeTabId)
  const selectedAnn = selectedId ? activeTab?.annotations.find(a => a.id === selectedId) : null
  const selectedHasStroke = selectedAnn && 'strokeWidth' in selectedAnn
  const selectedIsHighlight = selectedAnn?.type === 'highlight'
  const selectedArrow = selectedAnn?.type === 'arrow' ? selectedAnn : null
  const selectedSpotlight = selectedAnn?.type === 'spotlight' ? selectedAnn : null
  const selectedMagnify = selectedAnn?.type === 'magnify' ? selectedAnn : null
  const selectedNumber = selectedAnn?.type === 'number' ? selectedAnn : null

  /** With a marker selected, edits its value and continues the sequence from it;
   *  otherwise sets the number the next marker will get. */
  const handleNumberValue = (v: number) => {
    if (!activeTabId) return
    if (selectedNumber) updateAnnotation(activeTabId, { ...selectedNumber, value: v })
    setNumberCounter(activeTabId, selectedNumber ? v + 1 : v)
  }

  /** Marker size (shown as diameter); also used for the next markers. */
  const handleNumberSize = (diameter: number) => {
    const radius = diameter / 2
    setNumberRadius(radius)
    if (activeTabId && selectedNumber) updateAnnotation(activeTabId, { ...selectedNumber, radius })
  }

  const setArrowHead = (head: 'none' | 'end' | 'both') => {
    if (selectedArrow && activeTabId) updateAnnotation(activeTabId, { ...selectedArrow, head })
  }

  /** Bends a straight arrow (midpoint pushed sideways) or straightens a curved one. */
  const toggleCurve = () => {
    if (!selectedArrow || !activeTabId) return
    const a = selectedArrow
    if (a.cx !== undefined) {
      const { cx: _cx, cy: _cy, ...straight } = a
      updateAnnotation(activeTabId, straight)
      return
    }
    const len = Math.max(1, Math.hypot(a.x2 - a.x1, a.y2 - a.y1))
    const nx = -(a.y2 - a.y1) / len, ny = (a.x2 - a.x1) / len
    updateAnnotation(activeTabId, { ...a, cx: (a.x1 + a.x2) / 2 + nx * len * 0.2, cy: (a.y1 + a.y2) / 2 + ny * len * 0.2 })
  }

  const handleSpotlight = (patch: { shape?: 'rect' | 'ellipse'; opacity?: number }) => {
    if (patch.shape) setSpotlightShape(patch.shape)
    if (patch.opacity !== undefined) setSpotlightOpacity(patch.opacity)
    if (selectedSpotlight && activeTabId) updateAnnotation(activeTabId, { ...selectedSpotlight, ...patch })
  }

  /** Changing the zoom keeps the lens size and shrinks/grows the magnified spot. */
  const handleMagnifyZoom = (zoom: number) => {
    setMagnifyZoom(zoom)
    if (selectedMagnify && activeTabId) updateAnnotation(activeTabId, { ...selectedMagnify, zoom })
  }
  const selectedHasFontSize = selectedAnn && 'fontSize' in selectedAnn
  const selectedHasColor = selectedAnn && 'color' in selectedAnn
  const selectedHasFill = selectedAnn?.type === 'rect' || selectedAnn?.type === 'shape' || selectedAnn?.type === 'textbox'
  // Rects, shapes and text boxes can drop their border entirely (strokeWidth 0).
  const borderOptional = selectedAnn ? selectedHasFill : (activeTool === 'rect' || activeTool === 'shape' || activeTool === 'textbox')
  const showFill = selectedHasFill || (!selectedAnn && (activeTool === 'rect' || activeTool === 'shape' || activeTool === 'textbox'))

  const handleColor = (c: string) => {
    setActiveColor(c)
    if (selectedHasColor && activeTabId && selectedAnn) {
      updateAnnotation(activeTabId, { ...selectedAnn, color: c } as Annotation)
    }
  }

  const handleFill = (f: string | null) => {
    setFillColor(f)
    if (selectedHasFill && activeTabId && selectedAnn) {
      updateAnnotation(activeTabId, { ...selectedAnn, fill: f ?? undefined } as Annotation)
    }
  }

  const handleStrokeWidth = (w: number) => {
    setStrokeWidth(w)
    if (selectedHasStroke && activeTabId && selectedAnn) {
      updateAnnotation(activeTabId, { ...selectedAnn, strokeWidth: w } as Annotation)
    }
  }

  const handleFontSize = (s: number) => {
    setFontSize(s)
    if (selectedHasFontSize && activeTabId && selectedAnn) {
      updateAnnotation(activeTabId, { ...selectedAnn, fontSize: s } as Annotation)
    }
  }

  const [fontSizeDraft, setFontSizeDraft] = useState<string | null>(null)

  const commitFontSizeDraft = () => {
    if (fontSizeDraft === null) return
    const v = Number(fontSizeDraft)
    if (!Number.isNaN(v) && v > 0) handleFontSize(Math.min(300, Math.max(6, Math.round(v))))
    setFontSizeDraft(null)
  }

  const applyFontStyle = (style: string) => {
    setFontStyle(style)
    if (selectedHasFontSize && activeTabId && selectedAnn) {
      updateAnnotation(activeTabId, { ...selectedAnn, fontStyle: style } as Annotation)
    }
  }

  const handleFontFamily = (f: string) => {
    setFontFamily(f)
    if (selectedHasFontSize && activeTabId && selectedAnn) {
      updateAnnotation(activeTabId, { ...selectedAnn, fontFamily: f } as Annotation)
    }
  }

  const handleOutlineWidth = (w: number) => {
    setTextOutlineWidth(w)
    if (selectedHasFontSize && activeTabId && selectedAnn) {
      updateAnnotation(activeTabId, { ...selectedAnn, outlineWidth: w } as Annotation)
    }
  }

  const handleOutlineColor = (c: string) => {
    setTextOutlineColor(c)
    if (selectedHasFontSize && activeTabId && selectedAnn) {
      updateAnnotation(activeTabId, { ...selectedAnn, outlineColor: c } as Annotation)
    }
  }

  const handleHighlightOpacity = (o: number) => {
    setHighlightOpacity(o)
    if (selectedIsHighlight && activeTabId && selectedAnn) {
      updateAnnotation(activeTabId, { ...selectedAnn, opacity: o } as Annotation)
    }
  }

  const pickShape = (kind: ShapeKind) => {
    setShapeKind(kind)
    setActiveTool('shape')
    setShowShapePicker(false)
  }

  const displayFontSize = selectedHasFontSize ? (selectedAnn as unknown as { fontSize: number }).fontSize : fontSize
  const displayFontStyle = selectedHasFontSize ? (selectedAnn as unknown as { fontStyle: string }).fontStyle : fontStyle
  const displayFontFamily = selectedHasFontSize ? (selectedAnn as unknown as { fontFamily: string }).fontFamily : fontFamily
  const displayOutlineWidth = selectedHasFontSize ? (selectedAnn as unknown as { outlineWidth?: number }).outlineWidth ?? 0 : textOutlineWidth
  const displayStrokeWidth = selectedHasStroke ? (selectedAnn as { strokeWidth: number }).strokeWidth : strokeWidth
  const displayColor = selectedHasColor ? (selectedAnn as { color: string }).color : activeColor
  const displayFill = selectedHasFill ? (selectedAnn as { fill?: string }).fill ?? null : fillColor
  const displayOutlineColor = selectedHasFontSize ? (selectedAnn as unknown as { outlineColor?: string }).outlineColor ?? '#000000' : textOutlineColor

  const isBold = displayFontStyle.includes('bold')
  const isItalic = displayFontStyle.includes('italic')

  const toggleBold = () => {
    if (isBold) applyFontStyle(isItalic ? 'italic' : 'normal')
    else applyFontStyle(isItalic ? 'bold italic' : 'bold')
  }

  const toggleItalic = () => {
    if (isItalic) applyFontStyle(isBold ? 'bold' : 'normal')
    else applyFontStyle(isBold ? 'bold italic' : 'italic')
  }

  return (
    <aside className="tools-sidebar">
      <div className="sidebar-section">
        <ToolButton tool="move" active={activeTool === 'move'} onClick={() => setActiveTool('move')} title={`${t.toolMove} (V)`}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <polyline points="5,9 2,12 5,15"/><polyline points="9,5 12,2 15,5"/>
            <polyline points="15,19 12,22 9,19"/><polyline points="19,9 22,12 19,15"/>
            <line x1="2" y1="12" x2="22" y2="12"/><line x1="12" y1="2" x2="12" y2="22"/>
          </svg>
        </ToolButton>

        <ToolButton tool="select" active={activeTool === 'select'} onClick={() => setActiveTool('select')} title={`${t.toolSelect} (S)`}>
          <svg viewBox="0 0 24 24" fill="currentColor"><path d="M5.5 3.21V20.8l4.5-4.5h6l-7-13.09z"/><path d="M14.35 16.29l2.07 4.5 1.79-.82-2.06-4.5h-1.8z" opacity=".7"/></svg>
        </ToolButton>

        <ToolButton tool="crop" active={activeTool === 'crop'} onClick={() => setActiveTool('crop')} title={`${t.toolCrop} (C)`}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M6 2v14a2 2 0 0 0 2 2h14"/><path d="M18 22V8a2 2 0 0 0-2-2H2"/>
          </svg>
        </ToolButton>

        <ToolButton tool="arrow" active={activeTool === 'arrow'} onClick={() => setActiveTool('arrow')} title={`${t.toolArrow} (A)`}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <line x1="5" y1="19" x2="19" y2="5"/><polyline points="9,5 19,5 19,15"/>
          </svg>
        </ToolButton>

        <ToolButton tool="line" active={activeTool === 'line'} onClick={() => setActiveTool('line')} title={t.toolLine}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <line x1="5" y1="19" x2="19" y2="5"/>
          </svg>
        </ToolButton>

        <ToolButton tool="curve" active={activeTool === 'curve'} onClick={() => setActiveTool('curve')} title={t.toolCurve}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M4 19C6 9 12 5 19 6"/><polyline points="14,3 19,6 16,11"/>
          </svg>
        </ToolButton>

        <ToolButton tool="rect" active={activeTool === 'rect'} onClick={() => setActiveTool('rect')} title={`${t.toolRect} (R)`}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <rect x="4" y="6" width="16" height="12" rx="1"/>
          </svg>
        </ToolButton>

        <div className="shape-tool-wrap" ref={shapePickerRef}>
          <ToolButton tool="shape" active={activeTool === 'shape'} onClick={toggleShapePicker} title={`${t.toolShape} (F)`}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
              <path d="M9 3 4 10h10z"/>
              <rect x="13" y="13" width="8" height="8" rx="1.5"/>
              <circle cx="5" cy="17" r="3.5"/>
            </svg>
          </ToolButton>
          {showShapePicker && shapePickerPos && (
            <div className="shape-picker" style={{ top: shapePickerPos.top, left: shapePickerPos.left }}>
              {SHAPE_OPTIONS.map(({ kind, icon }) => (
                <button
                  key={kind}
                  className={`shape-picker-item${activeTool === 'shape' && shapeKind === kind ? ' shape-picker-item-active' : ''}`}
                  onClick={() => pickShape(kind)}
                  title={SHAPE_LABELS[kind][lang]}
                >
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                    {icon}
                  </svg>
                </button>
              ))}
            </div>
          )}
        </div>

        <ToolButton tool="highlight" active={activeTool === 'highlight'} onClick={() => setActiveTool('highlight')} title={`${t.toolHighlight} (H)`}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
            <path d="m9 11-6 6v3h9l3-3"/>
            <path d="m22 12-4.6 4.6a2 2 0 0 1-2.8 0l-5.2-5.2a2 2 0 0 1 0-2.8L14 4"/>
          </svg>
        </ToolButton>

        <ToolButton tool="spotlight" active={activeTool === 'spotlight'} onClick={() => setActiveTool('spotlight')} title={t.toolSpotlight}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75">
            <rect x="2.5" y="4" width="19" height="16" rx="2" fill="currentColor" fillOpacity="0.25"/>
            <ellipse cx="12" cy="12" rx="5" ry="4" fill="var(--bg-surface)"/>
          </svg>
        </ToolButton>

        <ToolButton tool="magnify" active={activeTool === 'magnify'} onClick={() => setActiveTool('magnify')} title={t.toolMagnify}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round">
            <circle cx="6" cy="17" r="2.5"/><circle cx="15" cy="9" r="6"/><path d="M8 15.3l2.7-2.6"/><path d="M13 9h4M15 7v4"/>
          </svg>
        </ToolButton>

        <ToolButton tool="draw" active={activeTool === 'draw'} onClick={() => setActiveTool('draw')} title={`${t.toolDraw} (P)`}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
            <path d="M9.53 16.12a3 3 0 0 0-5.78 1.13 2.25 2.25 0 0 1-2.4 2.24 4.5 4.5 0 0 0 8.4-2.24c0-.4-.08-.78-.22-1.13Zm0 0a16 16 0 0 0 3.39-1.62m-5.04-.02a16 16 0 0 1 1.62-3.4m3.42 3.42a16 16 0 0 0 4.76-4.65l3.88-5.81a1.15 1.15 0 0 0-1.6-1.6l-5.81 3.88a16 16 0 0 0-4.65 4.76m3.42 3.42a6.78 6.78 0 0 0-3.42-3.42"/>
          </svg>
        </ToolButton>

        <ToolButton tool="text" active={activeTool === 'text'} onClick={() => setActiveTool('text')} title={`${t.toolText} (T)`}>
          <svg viewBox="0 0 24 24" fill="currentColor">
            <text x="12" y="18" textAnchor="middle" fontSize="17" fontWeight="bold" fontFamily="system-ui">T</text>
          </svg>
        </ToolButton>

        <ToolButton tool="textbox" active={activeTool === 'textbox'} onClick={() => setActiveTool('textbox')} title={t.toolTextbox}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
            <rect x="3" y="5" width="18" height="14" rx="1.5"/>
            <text x="12" y="16" textAnchor="middle" fontSize="10" fontWeight="bold" fontFamily="system-ui" fill="currentColor" stroke="none">T</text>
          </svg>
        </ToolButton>

        <ToolButton tool="number" active={activeTool === 'number'} onClick={() => setActiveTool('number')} title={`${t.toolNumber} (N)`}>
          <svg viewBox="0 0 24 24">
            <circle cx="12" cy="12" r="9" fill="currentColor"/>
            <text x="12" y="17" textAnchor="middle" fontSize="12" fontWeight="bold" fontFamily="system-ui" fill="#0e0e0f">1</text>
          </svg>
        </ToolButton>

        <StampPicker
          renderTrigger={({ onClick, active }) => (
            <ToolButton tool="stamp" active={active} onClick={onClick} title={t.toolStamp}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
                <path d="M9.5 13V9.8A3.5 3.5 0 1 1 14.5 9.8V13"/>
                <path d="M4 13h16v3.5H4z"/>
                <path d="M6 20h12"/>
              </svg>
            </ToolButton>
          )}
        />

        <ToolButton tool="blur" active={activeTool === 'blur'} onClick={() => setActiveTool('blur')} title={`${t.toolBlur} (B)`}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75">
            <rect x="4" y="4" width="16" height="16" rx="2" strokeDasharray="3 2"/>
            <circle cx="12" cy="12" r="3" fill="currentColor" opacity="0.4"/>
            <circle cx="12" cy="12" r="5" strokeOpacity="0.4"/>
            <circle cx="12" cy="12" r="7" strokeOpacity="0.2"/>
          </svg>
        </ToolButton>

        <ToolButton tool="zoom" active={activeTool === 'zoom'} onClick={() => setActiveTool('zoom')} title={`${t.toolZoom} (Z)`}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="11" cy="11" r="7"/>
            <line x1="16.5" y1="16.5" x2="22" y2="22"/>
            <line x1="11" y1="8" x2="11" y2="14"/>
            <line x1="8" y1="11" x2="14" y2="11"/>
          </svg>
        </ToolButton>
      </div>

      <div className="sidebar-divider"/>

      {/* Stroke width (arrow + rect) */}
      {(activeTool === 'arrow' || activeTool === 'line' || activeTool === 'curve' || activeTool === 'magnify' || activeTool === 'rect' || activeTool === 'textbox' || activeTool === 'draw' || activeTool === 'shape' || selectedHasStroke) && (
        <>
          <div className="sidebar-section sidebar-strokes">
            {(borderOptional ? [0, ...STROKE_WIDTHS] : STROKE_WIDTHS).map((w) => (
              <button
                key={w}
                className={`stroke-btn${displayStrokeWidth === w ? ' stroke-active' : ''}`}
                onClick={() => handleStrokeWidth(w)}
                title={w === 0 ? t.noBorder : `${w}px`}
              >
                {w === 0
                  ? <span style={{ fontSize: 11, lineHeight: 1 }}>✕</span>
                  : <span style={{ display: 'block', height: w, background: 'currentColor', borderRadius: w, width: 20 }} />}
              </button>
            ))}
          </div>
          <div className="sidebar-section">
            <NumberStepper
              value={displayStrokeWidth}
              min={borderOptional ? 0 : 1} max={50}
              onChange={handleStrokeWidth}
              title={t.strokeWidthLabel}
            />
          </div>
          <div className="sidebar-divider"/>
        </>
      )}

      {/* Arrowheads + curve (arrows and lines) */}
      {selectedArrow && (
        <>
          <div className="sidebar-section sidebar-strokes">
            {(['none', 'end', 'both'] as const).map((h) => (
              <button
                key={h}
                className={`stroke-btn${(selectedArrow.head ?? 'end') === h ? ' stroke-active' : ''}`}
                onClick={() => setArrowHead(h)}
                title={h === 'none' ? t.arrowHeadNone : h === 'end' ? t.arrowHeadEnd : t.arrowHeadBoth}
              >
                <svg viewBox="0 0 24 12" width="22" height="11" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="3" y1="6" x2="21" y2="6"/>
                  {h !== 'none' && <polyline points="16,2 21,6 16,10"/>}
                  {h === 'both' && <polyline points="8,2 3,6 8,10"/>}
                </svg>
              </button>
            ))}
            <button
              className={`stroke-btn${selectedArrow.cx !== undefined ? ' stroke-active' : ''}`}
              onClick={toggleCurve}
              title={t.arrowCurve}
            >
              <svg viewBox="0 0 24 12" width="22" height="11" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                <path d="M3 10C8 1 16 1 21 10"/>
              </svg>
            </button>
          </div>
          <div className="sidebar-divider"/>
        </>
      )}

      {/* Spotlight: shape + dimming */}
      {(activeTool === 'spotlight' || selectedSpotlight) && (
        <>
          <div className="sidebar-section sidebar-strokes">
            {(['ellipse', 'rect'] as const).map((sh) => (
              <button
                key={sh}
                className={`stroke-btn${(selectedSpotlight ? selectedSpotlight.shape : spotlightShape) === sh ? ' stroke-active' : ''}`}
                onClick={() => handleSpotlight({ shape: sh })}
                title={sh === 'ellipse' ? t.spotlightEllipse : t.spotlightRect}
              >
                <svg viewBox="0 0 24 16" width="20" height="13" fill="none" stroke="currentColor" strokeWidth="2">
                  {sh === 'ellipse' ? <ellipse cx="12" cy="8" rx="9" ry="6"/> : <rect x="3" y="2" width="18" height="12" rx="1"/>}
                </svg>
              </button>
            ))}
          </div>
          <div className="sidebar-section">
            <input
              type="range" min={0.2} max={0.9} step={0.05}
              value={selectedSpotlight ? selectedSpotlight.opacity : spotlightOpacity}
              onChange={(e) => handleSpotlight({ opacity: Number(e.target.value) })}
              className="opacity-slider" title={t.spotlightDim}
            />
            <span className="text-size-val">
              {Math.round((selectedSpotlight ? selectedSpotlight.opacity : spotlightOpacity) * 100)}%
            </span>
          </div>
          <div className="sidebar-divider"/>
        </>
      )}

      {/* Number markers: start / continue the sequence */}
      {(selectedNumber || (!selectedAnn && activeTool === 'number')) && activeTab && (
        <>
          <div className="sidebar-section">
            <span className="text-size-val">{selectedNumber ? '#' : '→ #'}</span>
            <NumberStepper
              value={selectedNumber ? selectedNumber.value : activeTab.numberCounter}
              min={0} max={999}
              onChange={handleNumberValue}
              title={selectedNumber ? t.numberValueLabel : t.numberNextLabel}
            />
          </div>
          <div className="sidebar-section">
            <span className="text-size-val">⌀</span>
            <NumberStepper
              value={Math.round((selectedNumber ? (selectedNumber.radius ?? 16) : numberRadius) * 2)}
              min={12} max={600}
              onChange={handleNumberSize}
              title={t.numberSizeLabel}
            />
          </div>
          <div className="sidebar-divider"/>
        </>
      )}

      {/* Magnifier zoom */}
      {(activeTool === 'magnify' || selectedMagnify) && (
        <>
          <div className="sidebar-section sidebar-strokes">
            {[1.5, 2, 3, 4].map((z) => (
              <button
                key={z}
                className={`stroke-btn${Math.abs((selectedMagnify ? selectedMagnify.zoom : magnifyZoom) - z) < 0.05 ? ' stroke-active' : ''}`}
                onClick={() => handleMagnifyZoom(z)}
                title={`${t.magnifyZoom} ${z}×`}
              >
                <span style={{ fontSize: 11 }}>{z}×</span>
              </button>
            ))}
          </div>
          <div className="sidebar-divider"/>
        </>
      )}

      {/* Highlight opacity */}
      {(activeTool === 'highlight' || selectedIsHighlight) && (
        <>
          <div className="sidebar-section">
            <input
              type="range" min={0.1} max={1} step={0.05}
              value={selectedIsHighlight ? (selectedAnn as { opacity: number }).opacity : highlightOpacity}
              onChange={(e) => handleHighlightOpacity(Number(e.target.value))}
              className="opacity-slider"
            />
            <span className="text-size-val">
              {Math.round((selectedIsHighlight ? (selectedAnn as { opacity: number }).opacity : highlightOpacity) * 100)}%
            </span>
          </div>
          <div className="sidebar-divider"/>
        </>
      )}

      {/* Text controls */}
      {(activeTool === 'text' || activeTool === 'textbox' || selectedHasFontSize) && (
        <>
          {/* Font size */}
          <div className="sidebar-section">
            <div className="text-size-row">
              <button className="text-size-btn" onClick={() => handleFontSize(Math.max(6, displayFontSize - 2))}>−</button>
              <input
                type="number" min={6} max={300} className="text-size-input"
                value={fontSizeDraft ?? String(displayFontSize)}
                onChange={(e) => {
                  setFontSizeDraft(e.target.value)
                  const v = Number(e.target.value)
                  if (!Number.isNaN(v) && v > 0) handleFontSize(v)
                }}
                onBlur={commitFontSizeDraft}
                onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }}
              />
              <button className="text-size-btn" onClick={() => handleFontSize(Math.min(300, displayFontSize + 2))}>+</button>
            </div>
          </div>

          {/* Bold / Italic */}
          <div className="sidebar-section" style={{ flexDirection: 'row', gap: 4 }}>
            <button
              className={`text-style-btn${isBold ? ' text-style-active' : ''}`}
              onClick={toggleBold}
              title="Negrita"
            >
              <b>B</b>
            </button>
            <button
              className={`text-style-btn${isItalic ? ' text-style-active' : ''}`}
              onClick={toggleItalic}
              title="Cursiva"
            >
              <i>I</i>
            </button>
          </div>

          {/* Font family */}
          <div className="sidebar-section">
            <FontPicker value={displayFontFamily} onChange={handleFontFamily} />
          </div>

          {/* Text outline */}
          <div className="sidebar-section sidebar-strokes">
            {OUTLINE_WIDTHS.map((w) => (
              <button
                key={w}
                className={`stroke-btn${displayOutlineWidth === w ? ' stroke-active' : ''}`}
                onClick={() => handleOutlineWidth(w)}
                title={w === 0 ? (lang === 'es' ? 'Sin contorno' : 'No outline') : `${w}px`}
              >
                {w === 0
                  ? <span style={{ fontSize: 11, lineHeight: 1 }}>✕</span>
                  : <span style={{ display: 'block', height: w, background: 'currentColor', borderRadius: w, width: 20 }} />}
              </button>
            ))}
          </div>
          <div className="sidebar-section">
            <NumberStepper
              value={displayOutlineWidth}
              min={0} max={20}
              onChange={handleOutlineWidth}
              title={t.textOutlineLabel}
            />
          </div>
          {displayOutlineWidth > 0 && (
            <div className="sidebar-section sidebar-colors" style={{ marginTop: 2 }}>
              {displayColor !== '#000000' && displayColor !== '#ffffff' && (
                <button
                  className={`color-swatch${displayOutlineColor === displayColor ? ' color-active' : ''}`}
                  style={{ background: displayColor }}
                  onClick={() => handleOutlineColor(displayColor)}
                  title={t.fillSameColor}
                />
              )}
              <button
                className={`color-swatch${displayOutlineColor === '#000000' ? ' color-active' : ''}`}
                style={{ background: '#000000' }}
                onClick={() => handleOutlineColor('#000000')}
                title={lang === 'es' ? 'Negro' : 'Black'}
              />
              <button
                className={`color-swatch${displayOutlineColor === '#ffffff' ? ' color-active' : ''}`}
                style={{ background: '#ffffff' }}
                onClick={() => handleOutlineColor('#ffffff')}
                title={lang === 'es' ? 'Blanco' : 'White'}
              />
              <label className="color-custom" title={lang === 'es' ? 'Color personalizado' : 'Custom color'}>
                <input
                  type="color"
                  value={displayOutlineColor}
                  onChange={(e) => handleOutlineColor(e.target.value)}
                  style={{ opacity: 0, position: 'absolute', width: 0, height: 0 }}
                />
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" width="16" height="16">
                  <circle cx="12" cy="12" r="9"/>
                  <path d="M12 3a9 9 0 0 1 9 9" stroke="red"/>
                  <path d="M21 12a9 9 0 0 1-9 9" stroke="blue"/>
                  <path d="M12 21a9 9 0 0 1-9-9" stroke="green"/>
                  <path d="M3 12a9 9 0 0 1 9-9" stroke="orange"/>
                </svg>
              </label>
            </div>
          )}

          <div className="sidebar-divider"/>
        </>
      )}

      {/* Fill (rect / shape / textbox) */}
      {showFill && (
        <>
          <div className="sidebar-section">
            <span className="sidebar-label">{t.fillLabel}</span>
            <div className="sidebar-colors">
              <button
                className={`color-swatch color-swatch-none${displayFill === null ? ' color-active' : ''}`}
                onClick={() => handleFill(null)}
                title={t.noFill}
              >✕</button>
              <button
                className={`color-swatch${displayFill !== null && displayFill === displayColor ? ' color-active' : ''}`}
                style={{ background: displayColor }}
                onClick={() => handleFill(displayColor)}
                title={t.fillSameColor}
              />
              <button
                className={`color-swatch${displayFill === '#ffffff' && displayColor !== '#ffffff' ? ' color-active' : ''}`}
                style={{ background: '#ffffff' }}
                onClick={() => handleFill('#ffffff')}
                title={lang === 'es' ? 'Blanco' : 'White'}
              />
              <button
                className={`color-swatch${displayFill === '#111111' && displayColor !== '#111111' ? ' color-active' : ''}`}
                style={{ background: '#111111' }}
                onClick={() => handleFill('#111111')}
                title={lang === 'es' ? 'Negro' : 'Black'}
              />
              <label className="color-custom" title={lang === 'es' ? 'Color personalizado' : 'Custom color'}>
                <input
                  type="color"
                  value={displayFill ?? '#ffffff'}
                  onChange={(e) => handleFill(e.target.value)}
                  style={{ opacity: 0, position: 'absolute', width: 0, height: 0 }}
                />
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" width="16" height="16">
                  <circle cx="12" cy="12" r="9"/>
                  <path d="M12 3a9 9 0 0 1 9 9" stroke="red"/>
                  <path d="M21 12a9 9 0 0 1-9 9" stroke="blue"/>
                  <path d="M12 21a9 9 0 0 1-9-9" stroke="green"/>
                  <path d="M3 12a9 9 0 0 1 9-9" stroke="orange"/>
                </svg>
              </label>
            </div>
          </div>
          <div className="sidebar-divider"/>
        </>
      )}

      {/* Color palette */}
      <div className="sidebar-section sidebar-colors">
        {PALETTE.map((color) => (
          <button
            key={color}
            className={`color-swatch${displayColor === color ? ' color-active' : ''}`}
            style={{ background: color }}
            onClick={() => handleColor(color)}
            title={color}
          />
        ))}
        <label className="color-custom" title="Custom color">
          <input
            type="color"
            value={displayColor}
            onChange={(e) => handleColor(e.target.value)}
            style={{ opacity: 0, position: 'absolute', width: 0, height: 0 }}
          />
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" width="16" height="16">
            <circle cx="12" cy="12" r="9"/>
            <path d="M12 3a9 9 0 0 1 9 9" stroke="red"/>
            <path d="M21 12a9 9 0 0 1-9 9" stroke="blue"/>
            <path d="M12 21a9 9 0 0 1-9-9" stroke="green"/>
            <path d="M3 12a9 9 0 0 1 9-9" stroke="orange"/>
          </svg>
        </label>
        <button
          className={`color-custom eyedropper-btn${activeTool === 'eyedropper' ? ' active' : ''}`}
          onClick={() => setActiveTool('eyedropper')}
          title={t.toolEyedropper}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" width="16" height="16">
            <path d="M15 4.5l4.5 4.5M13.5 6l4.5 4.5-9 9H4.5V15z"/><path d="M17 2.5a2.1 2.1 0 0 1 3 3L18 7.5l-3-3z"/>
          </svg>
        </button>
      </div>
    </aside>
  )
}
