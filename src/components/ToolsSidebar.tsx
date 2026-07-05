import { useEditorStore } from '../store/editorStore'
import { useLanguage } from '../context/LanguageContext'
import type { ToolType, Annotation } from '../types'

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
const FONT_SIZES = [12, 14, 16, 18, 24, 32, 48] as const
const FONTS: { label: string; value: string }[] = [
  { label: 'Sans',   value: 'system-ui, -apple-system, sans-serif' },
  { label: 'Serif',  value: 'Georgia, Times New Roman, serif' },
  { label: 'Mono',   value: 'Courier New, Courier, monospace' },
  { label: 'Impact', value: 'Impact, Arial Black, sans-serif' },
]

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
  const { t } = useLanguage()
  const {
    activeTool, activeColor, strokeWidth, fontSize, fontFamily, fontStyle,
    selectedId, activeTabId, tabs,
    setActiveTool, setActiveColor, setStrokeWidth, setFontSize, setFontFamily, setFontStyle,
    updateAnnotation,
  } = useEditorStore()

  const activeTab = tabs.find(t => t.id === activeTabId)
  const selectedAnn = selectedId ? activeTab?.annotations.find(a => a.id === selectedId) : null
  const selectedHasStroke = selectedAnn && 'strokeWidth' in selectedAnn

  const handleStrokeWidth = (w: number) => {
    setStrokeWidth(w)
    if (selectedHasStroke && activeTabId && selectedAnn) {
      updateAnnotation(activeTabId, { ...selectedAnn, strokeWidth: w } as Annotation)
    }
  }

  const isBold = fontStyle.includes('bold')
  const isItalic = fontStyle.includes('italic')

  const toggleBold = () => {
    if (isBold) setFontStyle(isItalic ? 'italic' : 'normal')
    else setFontStyle(isItalic ? 'bold italic' : 'bold')
  }

  const toggleItalic = () => {
    if (isItalic) setFontStyle(isBold ? 'bold' : 'normal')
    else setFontStyle(isBold ? 'bold italic' : 'italic')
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

        <ToolButton tool="rect" active={activeTool === 'rect'} onClick={() => setActiveTool('rect')} title={`${t.toolRect} (R)`}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <rect x="4" y="6" width="16" height="12" rx="1"/>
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
      {(activeTool === 'arrow' || activeTool === 'rect' || activeTool === 'textbox' || activeTool === 'draw' || selectedHasStroke) && (
        <>
          <div className="sidebar-section sidebar-strokes">
            {STROKE_WIDTHS.map((w) => (
              <button
                key={w}
                className={`stroke-btn${(selectedHasStroke ? (selectedAnn as { strokeWidth: number }).strokeWidth : strokeWidth) === w ? ' stroke-active' : ''}`}
                onClick={() => handleStrokeWidth(w)}
                title={`${w}px`}
              >
                <span style={{ display: 'block', height: w, background: 'currentColor', borderRadius: w, width: 20 }} />
              </button>
            ))}
          </div>
          <div className="sidebar-divider"/>
        </>
      )}

      {/* Text controls */}
      {(activeTool === 'text' || activeTool === 'textbox') && (
        <>
          {/* Font size */}
          <div className="sidebar-section">
            <div className="text-size-row">
              <button className="text-size-btn" onClick={() => setFontSize(Math.max(10, fontSize - 2))}>−</button>
              <span className="text-size-val">{fontSize}</span>
              <button className="text-size-btn" onClick={() => setFontSize(Math.min(72, fontSize + 2))}>+</button>
            </div>
            <div className="text-size-presets">
              {FONT_SIZES.map(s => (
                <button
                  key={s}
                  className={`text-preset-btn${fontSize === s ? ' text-preset-active' : ''}`}
                  onClick={() => setFontSize(s)}
                >
                  {s}
                </button>
              ))}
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
          <div className="sidebar-section" style={{ gap: 3 }}>
            {FONTS.map(f => (
              <button
                key={f.value}
                className={`font-btn${fontFamily === f.value ? ' font-btn-active' : ''}`}
                style={{ fontFamily: f.value }}
                onClick={() => setFontFamily(f.value)}
                title={f.value}
              >
                {f.label}
              </button>
            ))}
          </div>

          <div className="sidebar-divider"/>
        </>
      )}

      {/* Color palette */}
      <div className="sidebar-section sidebar-colors">
        {PALETTE.map((color) => (
          <button
            key={color}
            className={`color-swatch${activeColor === color ? ' color-active' : ''}`}
            style={{ background: color }}
            onClick={() => setActiveColor(color)}
            title={color}
          />
        ))}
        <label className="color-custom" title="Custom color">
          <input
            type="color"
            value={activeColor}
            onChange={(e) => setActiveColor(e.target.value)}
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
    </aside>
  )
}
