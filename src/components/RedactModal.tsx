import { useEffect, useMemo, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { useDraggableModal } from '../hooks/useDraggableModal'
import { useEditorStore } from '../store/editorStore'
import { useLanguage } from '../context/LanguageContext'
import { findSensitive, maskForList, type Finding, type OcrLine, type SensitiveKind } from '../lib/sensitive'
import { createBlurredRegion } from '../lib/blur'
import type { Annotation } from '../types'

interface RedactModalProps {
  tabId: string
  onClose: () => void
}

type Style = 'blur' | 'box'
const PREVIEW_W = 420
const PREVIEW_H = 240

/** Finds emails, phones, cards... with OCR and covers the ones the user keeps checked. */
export function RedactModal({ tabId, onClose }: RedactModalProps) {
  const drag = useDraggableModal(onClose)
  const { t } = useLanguage()
  const tab = useEditorStore((s) => s.tabs.find((tb) => tb.id === tabId))
  const [findings, setFindings] = useState<Finding[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [checked, setChecked] = useState<Set<string>>(new Set())
  const [style, setStyle] = useState<Style>('blur')
  const [applying, setApplying] = useState(false)

  const KIND_LABEL: Record<SensitiveKind, string> = {
    email: t.redactEmail, phone: t.redactPhone, card: t.redactCard, iban: t.redactIban,
    ip: t.redactIp, url: t.redactUrl, id: t.redactId,
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  useEffect(() => {
    if (!tab) return
    invoke<OcrLine[]>('ocr_words', { data: tab.screenshot.dataUrl })
      .then((lines) => {
        const found = findSensitive(lines)
        setFindings(found)
        setChecked(new Set(found.map((f) => f.id)))
      })
      .catch((err) => setError(String(err)))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tabId])

  const k = tab ? Math.min(PREVIEW_W / tab.screenshot.width, PREVIEW_H / tab.screenshot.height) : 1
  const selected = useMemo(() => (findings ?? []).filter((f) => checked.has(f.id)), [findings, checked])

  const toggle = (id: string) => setChecked((s) => {
    const next = new Set(s)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    return next
  })

  const apply = async () => {
    if (!tab || selected.length === 0) return
    setApplying(true)
    try {
      const W = tab.screenshot.width
      const H = tab.screenshot.height
      const clampBox = (b: Finding['box']) => {
        const x = Math.max(0, b.x)
        const y = Math.max(0, b.y)
        return { x, y, width: Math.min(W, b.x + b.width) - x, height: Math.min(H, b.y + b.height) - y }
      }
      let anns: Annotation[]
      if (style === 'blur') {
        const img = await new Promise<HTMLImageElement>((resolve) => {
          const i = new Image()
          i.onload = () => resolve(i)
          i.src = tab.screenshot.dataUrl
        })
        anns = await Promise.all(selected.map(async (f) => {
          const b = clampBox(f.box)
          return { id: crypto.randomUUID(), type: 'blur' as const, ...b, imageData: await createBlurredRegion(img, b.x, b.y, b.width, b.height) }
        }))
      } else {
        anns = selected.map((f) => ({
          id: crypto.randomUUID(), type: 'rect' as const, ...clampBox(f.box),
          color: '#000000', strokeWidth: 0, fill: '#000000',
        }))
      }
      useEditorStore.getState().addAnnotations(tabId, anns)
      onClose()
    } finally {
      setApplying(false)
    }
  }

  return (
    <div className="modal-backdrop" {...drag.backdropProps}>
      <div className="modal redact-modal" style={drag.modalStyle}>
        <div className="modal-header" {...drag.headerProps}>
          <span className="modal-title">{t.redactTitle}</span>
          <button className="modal-close" onClick={onClose}>×</button>
        </div>

        <div className="new-canvas-body">
          {tab && (
            <div className="combine-preview" style={{ width: PREVIEW_W, height: PREVIEW_H }}>
              <div style={{ position: 'relative', width: tab.screenshot.width * k, height: tab.screenshot.height * k }}>
                <img src={tab.screenshot.dataUrl} alt="" style={{ width: '100%', height: '100%', display: 'block' }} />
                {(findings ?? []).map((f) => (
                  <div key={f.id} onClick={() => toggle(f.id)} title={KIND_LABEL[f.kind]} style={{
                    position: 'absolute', left: f.box.x * k, top: f.box.y * k,
                    width: Math.max(3, f.box.width * k), height: Math.max(3, f.box.height * k), cursor: 'pointer',
                    background: checked.has(f.id) ? (style === 'box' ? '#000' : 'rgba(124,92,252,0.55)') : 'transparent',
                    outline: `1.5px solid ${checked.has(f.id) ? '#7c5cfc' : 'rgba(124,92,252,0.6)'}`,
                    backdropFilter: checked.has(f.id) && style === 'blur' ? 'blur(3px)' : undefined,
                  }} />
                ))}
              </div>
            </div>
          )}

          {error && <span className="field-hint" style={{ color: 'var(--danger, #ef4444)' }}>{t.redactOcrFailed}: {error}</span>}
          {!findings && !error && <span className="field-hint">{t.redactSearching}</span>}
          {findings && findings.length === 0 && <span className="field-hint">{t.redactNone}</span>}

          {findings && findings.length > 0 && (
            <div className="combine-list">
              {findings.map((f) => (
                <label key={f.id} className="check-row redact-row">
                  <input type="checkbox" checked={checked.has(f.id)} onChange={() => toggle(f.id)} />
                  <span className="redact-kind">{KIND_LABEL[f.kind]}</span>
                  <code className="redact-text">{maskForList(f)}</code>
                </label>
              ))}
            </div>
          )}

          <div className="segmented">
            <button className={style === 'blur' ? 'active' : ''} onClick={() => setStyle('blur')}>{t.redactStyleBlur}</button>
            <button className={style === 'box' ? 'active' : ''} onClick={() => setStyle('box')}>{t.redactStyleBox}</button>
          </div>
          <span className="field-hint">{t.redactHint}</span>
        </div>

        <div className="new-canvas-footer">
          <button className="btn" onClick={onClose}>{t.newCanvasCancel}</button>
          <button className="btn btn-primary" onClick={apply} disabled={selected.length === 0 || applying}>
            {t.redactApply.replace('{n}', String(selected.length))}
          </button>
        </div>
      </div>
    </div>
  )
}
