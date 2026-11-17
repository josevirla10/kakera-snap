import { useEffect, useRef, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { useLanguage } from '../../context/LanguageContext'
import { useSettingsStore } from '../../store/settingsStore'
import {
  drawWatermark, importWatermarkImage, isWatermarkConfigured, loadWatermarkImage,
  type WatermarkPosition,
} from '../../lib/watermark'

const BASIC_FONTS = [
  { label: 'Sans', value: 'system-ui, -apple-system, sans-serif' },
  { label: 'Serif', value: 'Georgia, Times New Roman, serif' },
  { label: 'Mono', value: 'Courier New, Courier, monospace' },
  { label: 'Impact', value: 'Impact, Arial Black, sans-serif' },
]

const GRID: WatermarkPosition[] = ['tl', 'tc', 'tr', 'ml', 'c', 'mr', 'bl', 'bc', 'br']

// Preview renders at a typical screenshot size and is scaled down by CSS,
// so sizes (which are relative to the image) look like the real result.
const PREVIEW_W = 1280
const PREVIEW_H = 720

/** A stand-in "screenshot" so the preview shows how the mark sits on real content. */
function drawSampleBackground(ctx: CanvasRenderingContext2D, w: number, h: number) {
  const g = ctx.createLinearGradient(0, 0, w, h)
  g.addColorStop(0, '#3b4a6b')
  g.addColorStop(1, '#7a5c8f')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, w, h)
  ctx.fillStyle = 'rgba(255,255,255,0.10)'
  ctx.fillRect(0, 0, w, h * 0.07)
  ctx.fillStyle = 'rgba(255,255,255,0.08)'
  ctx.fillRect(w * 0.05, h * 0.14, w * 0.25, h * 0.78)
  ctx.fillStyle = 'rgba(255,255,255,0.85)'
  ctx.fillRect(w * 0.34, h * 0.14, w * 0.61, h * 0.42)
  ctx.fillStyle = 'rgba(255,255,255,0.14)'
  for (let i = 0; i < 4; i++) ctx.fillRect(w * 0.34, h * (0.62 + i * 0.08), w * (0.61 - i * 0.1), h * 0.04)
}

export function WatermarkSettings() {
  const { t } = useLanguage()
  const wm = useSettingsStore((s) => s.watermark)
  const update = useSettingsStore((s) => s.updateWatermark)
  const [systemFonts, setSystemFonts] = useState<string[]>([])
  const [importError, setImportError] = useState<string | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const previewRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    invoke<string[]>('list_system_fonts').then(setSystemFonts).catch(() => {})
  }, [])

  // Redraw the preview whenever the configuration changes.
  useEffect(() => {
    let cancelled = false
    loadWatermarkImage(wm).catch(() => null).then((img) => {
      const canvas = previewRef.current
      if (cancelled || !canvas) return
      const ctx = canvas.getContext('2d')!
      drawSampleBackground(ctx, PREVIEW_W, PREVIEW_H)
      drawWatermark(ctx, PREVIEW_W, PREVIEW_H, wm, img)
    })
    return () => { cancelled = true }
  }, [wm])

  const onPickFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    try {
      setImportError(null)
      update({ imageData: await importWatermarkImage(file), type: 'image' })
    } catch (err) {
      setImportError(String(err))
    }
  }

  const fontValue = (family: string) => `"${family}", sans-serif`
  const sizeValue = wm.type === 'text' ? wm.textSize : wm.imageSize

  return (
    <section className="settings-section">
      <h2 className="section-title">{t.settingsWatermarkSection}</h2>

      <canvas ref={previewRef} width={PREVIEW_W} height={PREVIEW_H} className="wm-preview" />
      {!isWatermarkConfigured(wm) && <span className="wm-hint">{t.wmNotConfigured}</span>}

      <div className="wm-segmented">
        <button className={wm.type === 'text' ? 'active' : ''} onClick={() => update({ type: 'text' })}>{t.wmTypeText}</button>
        <button className={wm.type === 'image' ? 'active' : ''} onClick={() => update({ type: 'image' })}>{t.wmTypeImage}</button>
      </div>

      {wm.type === 'text' ? (
        <div className="field">
          <input
            className="wm-input"
            placeholder={t.wmTextPlaceholder}
            value={wm.text}
            onChange={(e) => update({ text: e.target.value })}
          />
          <div className="wm-row">
            <label className="wm-color" title={t.wmColor}>
              <input type="color" value={wm.color} onChange={(e) => update({ color: e.target.value })} />
            </label>
            <select className="wm-select" value={wm.fontFamily} onChange={(e) => update({ fontFamily: e.target.value })}>
              {BASIC_FONTS.map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}
              {systemFonts.length > 0 && <option disabled>──────────</option>}
              {systemFonts.map((f) => <option key={f} value={fontValue(f)}>{f}</option>)}
            </select>
            <button className={`wm-toggle${wm.bold ? ' active' : ''}`} onClick={() => update({ bold: !wm.bold })} title={t.wmBold}>
              <b>B</b>
            </button>
          </div>
        </div>
      ) : (
        <div className="wm-row">
          {wm.imageData
            ? <img src={wm.imageData} alt="" className="wm-thumb" />
            : <span className="wm-hint">{t.wmNoImage}</span>}
          <div style={{ flex: 1 }} />
          <input ref={fileRef} type="file" accept="image/*" hidden onChange={onPickFile} />
          <button className="wm-btn" onClick={() => fileRef.current?.click()}>{t.wmChooseImage}</button>
          {wm.imageData && <button className="wm-btn" onClick={() => update({ imageData: null })}>{t.wmRemoveImage}</button>}
        </div>
      )}
      {importError && <span className="wm-hint">{importError}</span>}

      <div className="wm-layout">
        <div className="field">
          <label className="field-label">{t.wmPosition}</label>
          <div className="wm-grid">
            {GRID.map((p) => (
              <button
                key={p}
                className={`wm-grid-cell${wm.position === p ? ' active' : ''}`}
                onClick={() => update({ position: p })}
                aria-label={p}
              ><span /></button>
            ))}
          </div>
          <button className={`wm-btn${wm.position === 'tile' ? ' active' : ''}`} onClick={() => update({ position: 'tile' })}>
            {t.wmTile}
          </button>
        </div>

        <div className="wm-sliders">
          <Slider label={t.wmSize} value={sizeValue} min={1} max={wm.type === 'text' ? 20 : 80} unit="%"
            onChange={(v) => update(wm.type === 'text' ? { textSize: v } : { imageSize: v })} />
          <Slider label={t.wmOpacity} value={Math.round(wm.opacity * 100)} min={5} max={100} unit="%"
            onChange={(v) => update({ opacity: v / 100 })} />
          <Slider label={t.wmRotation} value={wm.rotation} min={-180} max={180} unit="°"
            onChange={(v) => update({ rotation: v })} />
          {wm.position === 'tile' ? (
            <Slider label={t.wmSpacing} value={wm.tileSpacing} min={0} max={200} unit="%"
              onChange={(v) => update({ tileSpacing: v })} />
          ) : (
            <Slider label={t.wmMargin} value={wm.margin} min={0} max={15} unit="%"
              onChange={(v) => update({ margin: v })} />
          )}
        </div>
      </div>

      <label className="radio-option">
        <input type="checkbox" checked={wm.autoOnExport} onChange={(e) => update({ autoOnExport: e.target.checked })} />
        <span>
          {t.wmAutoOnExport}
          <span className="monitor-meta">{t.wmAutoOnExportHint}</span>
        </span>
      </label>
    </section>
  )
}

function Slider({ label, value, min, max, unit, onChange }: {
  label: string; value: number; min: number; max: number; unit: string; onChange: (v: number) => void
}) {
  return (
    <div className="wm-slider">
      <div className="wm-slider-head"><span>{label}</span><span>{value}{unit}</span></div>
      <input type="range" min={min} max={max} value={value} onChange={(e) => onChange(Number(e.target.value))} />
    </div>
  )
}
