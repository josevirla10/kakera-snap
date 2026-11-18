import { useDraggableModal } from '../hooks/useDraggableModal'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useEditorStore } from '../store/editorStore'
import { useLanguage } from '../context/LanguageContext'
import type { Strings } from '../i18n'
import {
  FILTER_PRESETS, NEUTRAL_FILTERS, isNeutral, renderFiltered,
  type FilterPresetId, type FilterSettings,
} from '../lib/filters'

const PREVIEW_MAX_W = 560
const PREVIEW_MAX_H = 340

type SliderDef = { key: keyof FilterSettings; label: keyof Strings; min: number; max: number; unit: string }

const SLIDERS: SliderDef[] = [
  { key: 'brightness', label: 'filterBrightness', min: 0, max: 200, unit: '%' },
  { key: 'contrast', label: 'filterContrast', min: 0, max: 200, unit: '%' },
  { key: 'saturation', label: 'filterSaturation', min: 0, max: 200, unit: '%' },
  { key: 'hue', label: 'filterHue', min: 0, max: 360, unit: '°' },
  { key: 'grayscale', label: 'filterGrayscale', min: 0, max: 100, unit: '%' },
  { key: 'sepia', label: 'filterSepia', min: 0, max: 100, unit: '%' },
  { key: 'invert', label: 'filterInvert', min: 0, max: 100, unit: '%' },
  { key: 'blur', label: 'filterBlur', min: 0, max: 30, unit: 'px' },
  { key: 'pixelate', label: 'filterPixelate', min: 0, max: 50, unit: 'px' },
  { key: 'vignette', label: 'filterVignette', min: 0, max: 100, unit: '%' },
]

const PRESET_LABELS: Record<FilterPresetId, keyof Strings> = {
  original: 'filterPresetOriginal',
  grayscale: 'filterPresetGrayscale',
  sepia: 'filterPresetSepia',
  vintage: 'filterPresetVintage',
  cool: 'filterPresetCool',
  warm: 'filterPresetWarm',
  highContrast: 'filterPresetHighContrast',
  invert: 'filterPresetInvert',
  faded: 'filterPresetFaded',
}

interface FiltersModalProps {
  tabId: string
  onClose: () => void
}

export function FiltersModal({ tabId, onClose }: FiltersModalProps) {
  const drag = useDraggableModal(onClose)
  const { t } = useLanguage()
  const tab = useEditorStore((s) => s.tabs.find((tb) => tb.id === tabId))
  const replaceScreenshot = useEditorStore((s) => s.replaceScreenshot)
  const [image, setImage] = useState<HTMLImageElement | null>(null)
  const [filters, setFilters] = useState<FilterSettings>(NEUTRAL_FILTERS)
  const [showOriginal, setShowOriginal] = useState(false)
  const [applying, setApplying] = useState(false)
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    if (!tab) return
    const img = new Image()
    img.onload = () => setImage(img)
    img.src = tab.screenshot.dataUrl
    // Only the image at open time matters; edits made elsewhere while open are ignored.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Small source copy for previews, so slider drags stay smooth on big captures.
  const previewScale = useMemo(() => {
    if (!image) return 1
    return Math.min(1, PREVIEW_MAX_W / image.naturalWidth, PREVIEW_MAX_H / image.naturalHeight)
  }, [image])

  useEffect(() => {
    if (!image || !canvasRef.current) return
    const raf = requestAnimationFrame(() => {
      const canvas = canvasRef.current
      if (!canvas) return
      const rendered = renderFiltered(image, showOriginal ? NEUTRAL_FILTERS : filters, previewScale)
      canvas.width = rendered.width
      canvas.height = rendered.height
      canvas.getContext('2d')!.drawImage(rendered, 0, 0)
    })
    return () => cancelAnimationFrame(raf)
  }, [image, filters, showOriginal, previewScale])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const setValue = (key: keyof FilterSettings, v: number) => setFilters((f) => ({ ...f, [key]: v }))

  const applyPreset = (values: Partial<FilterSettings>) => setFilters({ ...NEUTRAL_FILTERS, ...values })

  // A preset is active when the sliders match it exactly (everything else neutral).
  const activePreset = FILTER_PRESETS.find((p) => {
    const target = { ...NEUTRAL_FILTERS, ...p.values }
    return (Object.keys(target) as (keyof FilterSettings)[]).every((k) => filters[k] === target[k])
  })?.id

  const apply = async () => {
    if (!image || !tab || isNeutral(filters)) { onClose(); return }
    setApplying(true)
    // Let the "Applying…" state paint before the (synchronous) full-size render.
    await new Promise((r) => requestAnimationFrame(() => r(null)))
    const out = renderFiltered(image, filters, 1)
    replaceScreenshot(
      tabId,
      { dataUrl: out.toDataURL('image/png'), width: out.width, height: out.height, capturedAt: new Date() },
      tab.annotations,
    )
    onClose()
  }

  return (
    <div className="modal-backdrop" {...drag.backdropProps}>
      <div className="modal filters-modal" style={drag.modalStyle}>
        <div className="modal-header" {...drag.headerProps}>
          <span className="modal-title">{t.filtersTitle}</span>
          <button className="modal-close" onClick={onClose}>×</button>
        </div>

        <div className="filters-body">
          <div className="filters-preview-col">
            <div className="filters-preview">
              {image ? <canvas ref={canvasRef} /> : <span className="filters-loading">…</span>}
            </div>
            <div className="filters-presets">
              {FILTER_PRESETS.map((p) => (
                <button
                  key={p.id}
                  className={`filters-preset${activePreset === p.id ? ' filters-preset-active' : ''}`}
                  onClick={() => applyPreset(p.values)}
                >
                  {t[PRESET_LABELS[p.id]]}
                </button>
              ))}
            </div>
          </div>

          <div className="filters-sliders">
            {SLIDERS.map((s) => (
              <div key={s.key} className="filters-slider-row">
                <div className="filters-slider-head">
                  <span>{t[s.label]}</span>
                  <button
                    className="filters-slider-val"
                    onClick={() => setValue(s.key, NEUTRAL_FILTERS[s.key])}
                    title={t.filterResetOne}
                  >
                    {filters[s.key]}{s.unit}
                  </button>
                </div>
                <input
                  type="range" min={s.min} max={s.max} step={1}
                  value={filters[s.key]}
                  onChange={(e) => setValue(s.key, Number(e.target.value))}
                  className="opacity-slider"
                />
              </div>
            ))}
          </div>
        </div>

        <div className="new-canvas-footer">
          <button
            className="btn"
            onMouseDown={() => setShowOriginal(true)}
            onMouseUp={() => setShowOriginal(false)}
            onMouseLeave={() => setShowOriginal(false)}
            disabled={isNeutral(filters)}
            title={t.filterHoldToCompare}
          >
            {t.filterCompare}
          </button>
          <button className="btn" onClick={() => setFilters(NEUTRAL_FILTERS)} disabled={isNeutral(filters)}>
            {t.filterReset}
          </button>
          <div style={{ flex: 1 }} />
          <button className="btn" onClick={onClose}>{t.newCanvasCancel}</button>
          <button className="btn btn-primary" onClick={apply} disabled={!image || applying}>
            {applying ? t.filterApplying : t.filterApply}
          </button>
        </div>
      </div>
    </div>
  )
}
