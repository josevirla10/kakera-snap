import { useDraggableModal } from '../hooks/useDraggableModal'
import { useEffect, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { useLanguage } from '../context/LanguageContext'

interface OcrLanguage {
  tag: string
  name: string
}

const LANG_KEY = 'kakera-snap-ocr-lang'

function savedLang(): string {
  try { return localStorage.getItem(LANG_KEY) ?? '' } catch { return '' }
}

interface OcrModalProps {
  /** Image (PNG data URL) to read text from. */
  dataUrl: string
  onClose: () => void
}

/**
 * Text recognition with the OCR engine built into Windows (works offline).
 * The result is editable and copied to the clipboard automatically.
 */
export function OcrModal({ dataUrl, onClose }: OcrModalProps) {
  const drag = useDraggableModal(onClose)
  const { t } = useLanguage()
  const [languages, setLanguages] = useState<OcrLanguage[]>([])
  const [lang, setLang] = useState(savedLang)
  const [text, setText] = useState('')
  const [state, setState] = useState<'running' | 'done' | 'error'>('running')
  const [error, setError] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    invoke<OcrLanguage[]>('ocr_languages').then(setLanguages).catch(() => {})
  }, [])

  useEffect(() => {
    let cancelled = false
    setState('running')
    setCopied(false)
    invoke<string>('ocr_image', { data: dataUrl, lang: lang || null })
      .then(async (result) => {
        if (cancelled) return
        setText(result)
        setState('done')
        if (result.trim()) {
          await navigator.clipboard.writeText(result).then(() => setCopied(true)).catch(() => {})
        }
      })
      .catch((err) => {
        if (cancelled) return
        setError(String(err))
        setState('error')
      })
    return () => { cancelled = true }
  }, [dataUrl, lang])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const pickLang = (tag: string) => {
    setLang(tag)
    try { localStorage.setItem(LANG_KEY, tag) } catch { /* fine */ }
  }

  const copy = () => navigator.clipboard.writeText(text).then(() => setCopied(true)).catch(() => {})

  return (
    <div className="modal-backdrop" {...drag.backdropProps}>
      <div className="modal ocr-modal" style={drag.modalStyle}>
        <div className="modal-header" {...drag.headerProps}>
          <span className="modal-title">{t.ocrTitle}</span>
          <button className="modal-close" onClick={onClose}>×</button>
        </div>

        <div className="new-canvas-body">
          <div className="ocr-top">
            <img src={dataUrl} alt="" className="ocr-thumb" />
            <div className="field-group" style={{ flex: 1 }}>
              <label className="field-label">{t.ocrLanguage}</label>
              <select className="field-select" value={lang} onChange={(e) => pickLang(e.target.value)}>
                <option value="">{t.ocrLanguageAuto}</option>
                {languages.map((l) => <option key={l.tag} value={l.tag}>{l.name}</option>)}
              </select>
              <span className="field-hint">{t.ocrLanguageHint}</span>
            </div>
          </div>

          {state === 'running' && <div className="ocr-status">{t.ocrRunning}</div>}
          {state === 'error' && <div className="ocr-status ocr-error">{error}</div>}
          {state === 'done' && (
            <>
              <textarea
                className="ocr-text"
                value={text}
                onChange={(e) => { setText(e.target.value); setCopied(false) }}
                placeholder={t.ocrNoText}
                spellCheck={false}
              />
              {copied && <span className="field-hint">✓ {t.ocrCopied}</span>}
            </>
          )}
        </div>

        <div className="new-canvas-footer">
          <button className="btn" onClick={onClose}>{t.close}</button>
          <button className="btn btn-primary" onClick={copy} disabled={state !== 'done' || !text}>{t.copy}</button>
        </div>
      </div>
    </div>
  )
}
