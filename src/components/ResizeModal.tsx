import { useDraggableModal } from '../hooks/useDraggableModal'
import { useEffect, useState } from 'react'
import { useEditorStore } from '../store/editorStore'
import { useLanguage } from '../context/LanguageContext'
import { anchorOffset, scaleAnnotation, translateAnnotation } from '../lib/transform'

type Mode = 'image' | 'canvas'
type Bg = 'transparent' | 'white' | 'black' | 'custom'

const PERCENTS = [25, 50, 75, 150, 200]

interface ResizeModalProps {
  tabId: string
  onClose: () => void
}

/**
 * Image size (resamples the picture and scales the annotations) or canvas size
 * (adds/removes space around it, anchored; annotations keep their place).
 */
export function ResizeModal({ tabId, onClose }: ResizeModalProps) {
  const drag = useDraggableModal(onClose)
  const { t } = useLanguage()
  const tab = useEditorStore((s) => s.tabs.find((tb) => tb.id === tabId))
  const replaceScreenshot = useEditorStore((s) => s.replaceScreenshot)
  const W = tab?.screenshot.width ?? 1
  const H = tab?.screenshot.height ?? 1
  const [mode, setMode] = useState<Mode>('image')
  const [width, setWidth] = useState(W)
  const [height, setHeight] = useState(H)
  const [lock, setLock] = useState(true)
  const [anchor, setAnchor] = useState({ col: 1, row: 1 })
  const [bg, setBg] = useState<Bg>('transparent')
  const [customBg, setCustomBg] = useState('#ffffff')

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  // Switching mode starts again from the current size.
  useEffect(() => { setWidth(W); setHeight(H) }, [mode, W, H])

  const setW = (v: number) => {
    setWidth(v)
    if (lock && mode === 'image') setHeight(Math.max(1, Math.round((v * H) / W)))
  }
  const setH = (v: number) => {
    setHeight(v)
    if (lock && mode === 'image') setWidth(Math.max(1, Math.round((v * W) / H)))
  }

  const valid = width >= 1 && height >= 1 && width <= 20000 && height <= 20000

  const apply = async () => {
    if (!tab || !valid) return
    const img = await new Promise<HTMLImageElement>((resolve) => {
      const i = new Image()
      i.onload = () => resolve(i)
      i.src = tab.screenshot.dataUrl
    })
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')!
    let annotations = tab.annotations
    if (mode === 'image') {
      ctx.imageSmoothingQuality = 'high'
      ctx.drawImage(img, 0, 0, width, height)
      annotations = annotations.map((a) => scaleAnnotation(a, width / W, height / H))
    } else {
      if (bg !== 'transparent') {
        ctx.fillStyle = bg === 'white' ? '#ffffff' : bg === 'black' ? '#000000' : customBg
        ctx.fillRect(0, 0, width, height)
      }
      const off = anchorOffset(W, H, width, height, anchor.col, anchor.row)
      ctx.drawImage(img, off.x, off.y)
      annotations = annotations.map((a) => translateAnnotation(a, off.x, off.y))
    }
    replaceScreenshot(
      tabId,
      { dataUrl: canvas.toDataURL('image/png'), width, height, capturedAt: new Date() },
      annotations,
    )
    onClose()
  }

  return (
    <div className="modal-backdrop" {...drag.backdropProps}>
      <div className="modal resize-modal" style={drag.modalStyle}>
        <div className="modal-header" {...drag.headerProps}>
          <span className="modal-title">{t.resizeTitle}</span>
          <button className="modal-close" onClick={onClose}>×</button>
        </div>

        <div className="new-canvas-body">
          <div className="segmented">
            <button className={mode === 'image' ? 'active' : ''} onClick={() => setMode('image')}>{t.resizeImage}</button>
            <button className={mode === 'canvas' ? 'active' : ''} onClick={() => setMode('canvas')}>{t.resizeCanvas}</button>
          </div>
          <span className="field-hint">{mode === 'image' ? t.resizeImageHint : t.resizeCanvasHint}</span>

          <div className="new-canvas-dims">
            <div className="field-group">
              <label className="field-label">{t.newCanvasWidth}</label>
              <input type="number" min={1} className="field-input" value={width} onChange={(e) => setW(Number(e.target.value))} />
            </div>
            <div className="field-group">
              <label className="field-label">{t.newCanvasHeight}</label>
              <input type="number" min={1} className="field-input" value={height} onChange={(e) => setH(Number(e.target.value))} />
            </div>
          </div>

          {mode === 'image' ? (
            <>
              <label className="check-row">
                <input type="checkbox" checked={lock} onChange={(e) => setLock(e.target.checked)} />
                <span>{t.resizeKeepRatio}</span>
              </label>
              <div className="chip-row">
                {PERCENTS.map((p) => (
                  <button key={p} className="chip" onClick={() => { setWidth(Math.round((W * p) / 100)); setHeight(Math.round((H * p) / 100)) }}>
                    {p}%
                  </button>
                ))}
              </div>
            </>
          ) : (
            <div className="resize-canvas-opts">
              <div>
                <label className="field-label">{t.resizeAnchor}</label>
                <div className="anchor-grid">
                  {[0, 1, 2].flatMap((row) => [0, 1, 2].map((col) => (
                    <button
                      key={`${col}${row}`}
                      className={`anchor-cell${anchor.col === col && anchor.row === row ? ' active' : ''}`}
                      onClick={() => setAnchor({ col, row })}
                      aria-label={`${col},${row}`}
                    />
                  )))}
                </div>
              </div>
              <div>
                <label className="field-label">{t.newCanvasBackground}</label>
                <div className="new-canvas-bg-row">
                  <button className={`bg-swatch bg-swatch-transparent${bg === 'transparent' ? ' bg-swatch-active' : ''}`} onClick={() => setBg('transparent')} title={t.newCanvasTransparent} />
                  <button className={`bg-swatch${bg === 'white' ? ' bg-swatch-active' : ''}`} style={{ background: '#ffffff' }} onClick={() => setBg('white')} title={t.newCanvasWhite} />
                  <button className={`bg-swatch${bg === 'black' ? ' bg-swatch-active' : ''}`} style={{ background: '#000000' }} onClick={() => setBg('black')} title={t.newCanvasBlack} />
                  <label className={`bg-swatch bg-swatch-custom${bg === 'custom' ? ' bg-swatch-active' : ''}`} style={{ background: customBg }} title={t.newCanvasCustom}>
                    <input type="color" value={customBg} style={{ opacity: 0, position: 'absolute', width: 0, height: 0 }}
                      onChange={(e) => { setCustomBg(e.target.value); setBg('custom') }} />
                  </label>
                </div>
              </div>
            </div>
          )}
          <span className="field-hint">{W} × {H} → {width} × {height}</span>
        </div>

        <div className="new-canvas-footer">
          <button className="btn" onClick={onClose}>{t.newCanvasCancel}</button>
          <button className="btn btn-primary" onClick={apply} disabled={!valid}>{t.filterApply}</button>
        </div>
      </div>
    </div>
  )
}
