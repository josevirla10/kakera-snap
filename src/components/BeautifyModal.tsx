import { useDraggableModal } from '../hooks/useDraggableModal'
import { useEffect, useRef, useState } from 'react'
import { useEditorStore } from '../store/editorStore'
import { useLanguage } from '../context/LanguageContext'
import { DEFAULT_BEAUTIFY, GRADIENTS, beautifyLayout, renderBeautified, type BeautifyOptions } from '../lib/beautify'
import { translateAnnotation } from '../lib/transform'

const PREVIEW_MAX_W = 560
const PREVIEW_MAX_H = 340

interface BeautifyModalProps {
  tabId: string
  onClose: () => void
}

/** Background, padding, rounded corners, shadow and window frame around the capture. */
export function BeautifyModal({ tabId, onClose }: BeautifyModalProps) {
  const drag = useDraggableModal(onClose)
  const { t } = useLanguage()
  const tab = useEditorStore((s) => s.tabs.find((tb) => tb.id === tabId))
  const replaceScreenshot = useEditorStore((s) => s.replaceScreenshot)
  const [image, setImage] = useState<HTMLImageElement | null>(null)
  const [opts, setOpts] = useState<BeautifyOptions>(DEFAULT_BEAUTIFY)
  const [custom, setCustom] = useState('#1e293b')
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    if (!tab) return
    const img = new Image()
    img.onload = () => setImage(img)
    img.src = tab.screenshot.dataUrl
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  useEffect(() => {
    if (!image || !canvasRef.current) return
    const W = image.naturalWidth, H = image.naturalHeight
    const L = beautifyLayout(W, H, opts)
    const scale = Math.min(1, PREVIEW_MAX_W / L.width, PREVIEW_MAX_H / L.height)
    const out = renderBeautified(image, W, H, opts, scale)
    const c = canvasRef.current
    c.width = out.width
    c.height = out.height
    c.getContext('2d')!.drawImage(out, 0, 0)
  }, [image, opts])

  const set = (patch: Partial<BeautifyOptions>) => setOpts((o) => ({ ...o, ...patch }))

  const apply = () => {
    if (!image || !tab) return
    const W = image.naturalWidth, H = image.naturalHeight
    const out = renderBeautified(image, W, H, opts, 1)
    const L = beautifyLayout(W, H, opts)
    replaceScreenshot(
      tabId,
      { dataUrl: out.toDataURL('image/png'), width: out.width, height: out.height, capturedAt: new Date() },
      // Annotations move with the image so they stay on the same spots.
      tab.annotations.map((a) => translateAnnotation(a, L.imageX, L.imageY)),
    )
    onClose()
  }

  const slider = (label: string, key: 'padding' | 'radius' | 'shadow', max: number, unit: string) => (
    <div className="filters-slider-row">
      <div className="filters-slider-head"><span>{label}</span><span className="filters-slider-val">{opts[key]}{unit}</span></div>
      <input type="range" min={0} max={max} value={opts[key]} onChange={(e) => set({ [key]: Number(e.target.value) })} className="opacity-slider" />
    </div>
  )

  return (
    <div className="modal-backdrop" {...drag.backdropProps}>
      <div className="modal filters-modal" style={drag.modalStyle}>
        <div className="modal-header" {...drag.headerProps}>
          <span className="modal-title">{t.beautifyTitle}</span>
          <button className="modal-close" onClick={onClose}>×</button>
        </div>

        <div className="filters-body">
          <div className="filters-preview-col">
            <div className="filters-preview">{image ? <canvas ref={canvasRef} /> : <span className="filters-loading">…</span>}</div>
            <span className="field-hint">{t.beautifyHint}</span>
          </div>

          <div className="filters-sliders">
            <div className="filters-slider-head"><span>{t.beautifyBackground}</span></div>
            <div className="beautify-bgs">
              {Object.entries(GRADIENTS).map(([id, [a, b]]) => (
                <button key={id} className={`beautify-bg${opts.background === id ? ' active' : ''}`}
                  style={{ background: `linear-gradient(135deg, ${a}, ${b})` }} onClick={() => set({ background: id })} />
              ))}
              <button className={`beautify-bg bg-swatch-transparent${opts.background === 'transparent' ? ' active' : ''}`}
                onClick={() => set({ background: 'transparent' })} title={t.newCanvasTransparent} />
              <label className={`beautify-bg${opts.background === custom ? ' active' : ''}`} style={{ background: custom }} title={t.newCanvasCustom}>
                <input type="color" value={custom} style={{ opacity: 0, position: 'absolute', width: 0, height: 0 }}
                  onChange={(e) => { setCustom(e.target.value); set({ background: e.target.value }) }} />
              </label>
            </div>

            {slider(t.beautifyPadding, 'padding', 25, '%')}
            {slider(t.beautifyRadius, 'radius', 60, 'px')}
            {slider(t.beautifyShadow, 'shadow', 100, '%')}

            <div className="filters-slider-head"><span>{t.beautifyFrame}</span></div>
            <div className="segmented">
              {(['none', 'light', 'dark'] as const).map((f) => (
                <button key={f} className={opts.frame === f ? 'active' : ''} onClick={() => set({ frame: f })}>
                  {f === 'none' ? t.beautifyFrameNone : f === 'light' ? t.beautifyFrameLight : t.beautifyFrameDark}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="new-canvas-footer">
          <button className="btn" onClick={() => setOpts(DEFAULT_BEAUTIFY)}>{t.filterReset}</button>
          <div style={{ flex: 1 }} />
          <button className="btn" onClick={onClose}>{t.newCanvasCancel}</button>
          <button className="btn btn-primary" onClick={apply} disabled={!image}>{t.filterApply}</button>
        </div>
      </div>
    </div>
  )
}
