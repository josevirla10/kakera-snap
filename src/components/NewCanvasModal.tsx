import { useEffect, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { useLanguage } from '../context/LanguageContext'
import { useEditorStore } from '../store/editorStore'

interface NewCanvasModalProps {
  onClose: () => void
}

interface PresetOption {
  id: string
  label: string
  width: number
  height: number
}

const BASE_PRESETS: Omit<PresetOption, 'label'>[] = [
  { id: 'fullhd', width: 1920, height: 1080 },
  { id: 'hd', width: 1280, height: 720 },
  { id: 'xga', width: 1024, height: 768 },
  { id: 'svga', width: 800, height: 600 },
]

type BgMode = 'white' | 'black' | 'transparent' | 'custom'

export function NewCanvasModal({ onClose }: NewCanvasModalProps) {
  const { t } = useLanguage()
  const { addTab } = useEditorStore()
  const [clipboardSize, setClipboardSize] = useState<{ width: number; height: number } | null>(null)
  const [presetId, setPresetId] = useState('fullhd')
  const [width, setWidth] = useState(1920)
  const [height, setHeight] = useState(1080)
  const [bgMode, setBgMode] = useState<BgMode>('white')
  const [customColor, setCustomColor] = useState('#7c5cfc')

  useEffect(() => {
    invoke<{ width: number; height: number } | null>('read_clipboard_image_size').then((size) => {
      if (!size) return
      setClipboardSize(size)
      setPresetId('clipboard')
      setWidth(size.width)
      setHeight(size.height)
    }).catch(() => {})
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const presets: PresetOption[] = [
    ...(clipboardSize
      ? [{ id: 'clipboard', label: `${t.newCanvasClipboard} (${clipboardSize.width} × ${clipboardSize.height})`, ...clipboardSize }]
      : []),
    ...BASE_PRESETS.map((p) => ({ ...p, label: `${p.width} × ${p.height}` })),
  ]

  const handlePresetChange = (id: string) => {
    setPresetId(id)
    const preset = presets.find((p) => p.id === id)
    if (preset) { setWidth(preset.width); setHeight(preset.height) }
  }

  const handleCreate = () => {
    const w = Math.max(1, Math.round(width))
    const h = Math.max(1, Math.round(height))
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d')!
    if (bgMode !== 'transparent') {
      ctx.fillStyle = bgMode === 'white' ? '#ffffff' : bgMode === 'black' ? '#111111' : customColor
      ctx.fillRect(0, 0, w, h)
    }
    addTab({ dataUrl: canvas.toDataURL(), width: w, height: h, capturedAt: new Date() }, 'blank')
    onClose()
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal new-canvas-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <span className="modal-title">{t.newCanvasTitle}</span>
          <button className="modal-close" onClick={onClose}>×</button>
        </div>

        <div className="new-canvas-body">
          <label className="field-label">{t.newCanvasPreset}</label>
          <select className="field-select" value={presetId} onChange={(e) => handlePresetChange(e.target.value)}>
            {presets.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
            <option value="custom">{t.newCanvasCustom}</option>
          </select>

          <div className="new-canvas-dims">
            <div className="field-group">
              <label className="field-label">{t.newCanvasWidth}</label>
              <input
                type="number" min={1} className="field-input"
                value={width}
                onChange={(e) => { setPresetId('custom'); setWidth(Number(e.target.value)) }}
              />
            </div>
            <div className="field-group">
              <label className="field-label">{t.newCanvasHeight}</label>
              <input
                type="number" min={1} className="field-input"
                value={height}
                onChange={(e) => { setPresetId('custom'); setHeight(Number(e.target.value)) }}
              />
            </div>
          </div>

          <label className="field-label">{t.newCanvasBackground}</label>
          <div className="new-canvas-bg-row">
            <button
              className={`bg-swatch${bgMode === 'white' ? ' bg-swatch-active' : ''}`}
              style={{ background: '#ffffff' }}
              onClick={() => setBgMode('white')}
              title={t.newCanvasWhite}
            />
            <button
              className={`bg-swatch${bgMode === 'black' ? ' bg-swatch-active' : ''}`}
              style={{ background: '#111111' }}
              onClick={() => setBgMode('black')}
              title={t.newCanvasBlack}
            />
            <button
              className={`bg-swatch bg-swatch-transparent${bgMode === 'transparent' ? ' bg-swatch-active' : ''}`}
              onClick={() => setBgMode('transparent')}
              title={t.newCanvasTransparent}
            />
            <label
              className={`bg-swatch bg-swatch-custom${bgMode === 'custom' ? ' bg-swatch-active' : ''}`}
              style={{ background: customColor }}
              title={t.newCanvasCustom}
            >
              <input
                type="color"
                value={customColor}
                style={{ opacity: 0, position: 'absolute', width: 0, height: 0 }}
                onChange={(e) => { setCustomColor(e.target.value); setBgMode('custom') }}
              />
            </label>
          </div>
        </div>

        <div className="new-canvas-footer">
          <button className="btn" onClick={onClose}>{t.newCanvasCancel}</button>
          <button className="btn btn-primary" onClick={handleCreate}>{t.newCanvasCreate}</button>
        </div>
      </div>
    </div>
  )
}
