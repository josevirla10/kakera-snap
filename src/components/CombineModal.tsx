import { useEffect, useMemo, useState } from 'react'
import { useDraggableModal } from '../hooks/useDraggableModal'
import { useEditorStore } from '../store/editorStore'
import { useLanguage } from '../context/LanguageContext'
import { tabLabel } from './TabBar'
import { DEFAULT_COMBINE, combineLayout, type CombineAlign, type CombineLayout, type CombineOptions } from '../lib/combine'

interface CombineModalProps {
  busy: boolean
  onCombine: (tabIds: string[], options: CombineOptions) => void
  onClose: () => void
}

const PREVIEW_W = 380
const PREVIEW_H = 200

/** Joins several tabs (with their annotations) into one new image. */
export function CombineModal({ busy, onCombine, onClose }: CombineModalProps) {
  const drag = useDraggableModal(() => { if (!busy) onClose() })
  const { t } = useLanguage()
  const tabs = useEditorStore((s) => s.tabs)
  const [selected, setSelected] = useState<string[]>(() => tabs.map((tab) => tab.id))
  const [opts, setOpts] = useState<CombineOptions>(DEFAULT_COMBINE)
  const [bg, setBg] = useState<'transparent' | 'white' | 'black' | 'custom'>('white')
  const [customBg, setCustomBg] = useState('#f3f4f6')

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !busy) onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose, busy])

  const background = bg === 'transparent' ? null : bg === 'white' ? '#ffffff' : bg === 'black' ? '#000000' : customBg
  const options = { ...opts, background }
  const chosen = tabs.filter((tab) => selected.includes(tab.id))

  // Live preview from the tab sizes (the real render includes the annotations).
  const preview = useMemo(() => {
    if (chosen.length === 0) return null
    const layout = combineLayout(chosen.map((tab) => ({ w: tab.screenshot.width, h: tab.screenshot.height })), options)
    const k = Math.min(PREVIEW_W / layout.width, PREVIEW_H / layout.height)
    return { ...layout, k }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chosen.map((c) => c.id).join(), opts, background])

  const toggle = (id: string) =>
    setSelected((s) => s.includes(id) ? s.filter((x) => x !== id) : [...s, id])

  // Order follows the tab bar; moving a tab changes it.
  const move = (id: string, dir: -1 | 1) => {
    const store = useEditorStore.getState()
    const idx = store.tabs.findIndex((tab) => tab.id === id)
    const to = idx + dir
    if (idx < 0 || to < 0 || to >= store.tabs.length) return
    const next = [...store.tabs]
    ;[next[idx], next[to]] = [next[to], next[idx]]
    useEditorStore.setState({ tabs: next })
  }

  const set = (patch: Partial<CombineOptions>) => setOpts((o) => ({ ...o, ...patch }))

  return (
    <div className="modal-backdrop" {...drag.backdropProps}>
      <div className="modal combine-modal" style={drag.modalStyle}>
        <div className="modal-header" {...drag.headerProps}>
          <span className="modal-title">{t.combineTitle}</span>
          <button className="modal-close" onClick={onClose} disabled={busy}>×</button>
        </div>

        <div className="new-canvas-body">
          <label className="field-label">{t.combineTabs}</label>
          <div className="combine-list">
            {tabs.map((tab, i) => (
              <div key={tab.id} className="combine-item">
                <label className="check-row">
                  <input type="checkbox" checked={selected.includes(tab.id)} onChange={() => toggle(tab.id)} />
                  <img src={tab.screenshot.dataUrl} alt="" className="combine-thumb" />
                  <span className="combine-name">{tabLabel(tab, t)}</span>
                </label>
                <span className="combine-size">{tab.screenshot.width} × {tab.screenshot.height}</span>
                <button className="chip" onClick={() => move(tab.id, -1)} disabled={i === 0} aria-label="↑">↑</button>
                <button className="chip" onClick={() => move(tab.id, 1)} disabled={i === tabs.length - 1} aria-label="↓">↓</button>
              </div>
            ))}
          </div>

          <div className="segmented">
            {([['horizontal', t.combineHorizontal], ['vertical', t.combineVertical], ['grid', t.combineGrid]] as [CombineLayout, string][]).map(([v, label]) => (
              <button key={v} className={opts.layout === v ? 'active' : ''} onClick={() => set({ layout: v })}>{label}</button>
            ))}
          </div>

          <div className="new-canvas-dims">
            <div className="field-group">
              <label className="field-label">{t.combineGap}</label>
              <input type="number" min={0} max={500} className="field-input" value={opts.gap}
                onChange={(e) => set({ gap: Math.max(0, Math.min(500, Number(e.target.value) || 0)) })} />
            </div>
            {opts.layout === 'grid' ? (
              <div className="field-group">
                <label className="field-label">{t.combineColumns}</label>
                <input type="number" min={1} max={10} className="field-input" value={opts.columns}
                  onChange={(e) => set({ columns: Math.max(1, Math.min(10, Number(e.target.value) || 1)) })} />
              </div>
            ) : (
              <div className="field-group">
                <label className="field-label">{t.combineAlign}</label>
                <div className="segmented">
                  {([['start', opts.layout === 'horizontal' ? t.alignTop : t.alignLeft], ['center', t.combineCenter], ['end', opts.layout === 'horizontal' ? t.alignBottom : t.alignRight]] as [CombineAlign, string][]).map(([v, label]) => (
                    <button key={v} className={opts.align === v ? 'active' : ''} onClick={() => set({ align: v })} title={label}>{label}</button>
                  ))}
                </div>
              </div>
            )}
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

          {preview && (
            <div className="combine-preview" style={{ width: PREVIEW_W, height: PREVIEW_H }}>
              <div style={{
                position: 'relative', width: preview.width * preview.k, height: preview.height * preview.k,
                background: background ?? 'repeating-conic-gradient(#ccc 0 25%, #fff 0 50%) 0 0 / 12px 12px',
              }}>
                {preview.placed.map((p, i) => (
                  <img key={chosen[i].id} src={chosen[i].screenshot.dataUrl} alt="" style={{
                    position: 'absolute', left: p.x * preview.k, top: p.y * preview.k,
                    width: p.w * preview.k, height: p.h * preview.k,
                  }} />
                ))}
              </div>
            </div>
          )}
          {preview && <span className="field-hint">{Math.round(preview.width)} × {Math.round(preview.height)}</span>}
        </div>

        <div className="new-canvas-footer">
          <button className="btn" onClick={onClose} disabled={busy}>{t.newCanvasCancel}</button>
          <button className="btn btn-primary" disabled={chosen.length < 2 || busy}
            onClick={() => onCombine(chosen.map((c) => c.id), options)}>
            {busy ? t.combining : t.combineAction}
          </button>
        </div>
      </div>
    </div>
  )
}
