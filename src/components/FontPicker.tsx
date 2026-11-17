import { useEffect, useMemo, useRef, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { useLanguage } from '../context/LanguageContext'

/** Generic font stacks kept for existing annotations and as quick picks. */
export const BASIC_FONTS: { label: string; value: string }[] = [
  { label: 'Sans',   value: 'system-ui, -apple-system, sans-serif' },
  { label: 'Serif',  value: 'Georgia, Times New Roman, serif' },
  { label: 'Mono',   value: 'Courier New, Courier, monospace' },
  { label: 'Impact', value: 'Impact, Arial Black, sans-serif' },
]

/**
 * A system font is stored quoted with a generic fallback. Quoting matters: the value
 * also goes straight into `ctx.font` for text measuring, where unquoted names with
 * digits or symbols are invalid.
 */
const systemFontValue = (family: string) => `"${family}", sans-serif`

/** Human-readable name for a stored font value. */
export function fontLabel(value: string): string {
  const basic = BASIC_FONTS.find((f) => f.value === value)
  if (basic) return basic.label
  return value.split(',')[0].trim().replace(/^["']|["']$/g, '')
}

// The font scan is cached in Rust too, but keep it here so reopening is instant.
let fontsCache: string[] | null = null

const POPOVER_HEIGHT = 380

interface FontPickerProps {
  value: string
  onChange: (value: string) => void
}

export function FontPicker({ value, onChange }: FontPickerProps) {
  const { t } = useLanguage()
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null)
  const [fonts, setFonts] = useState<string[] | null>(fontsCache)
  const [error, setError] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const wrapRef = useRef<HTMLDivElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)

  const toggle = () => {
    if (!open && wrapRef.current) {
      const rect = wrapRef.current.getBoundingClientRect()
      const top = Math.max(8, Math.min(rect.top, window.innerHeight - POPOVER_HEIGHT - 8))
      setPos({ top, left: rect.right + 6 })
      setQuery('')
    }
    setOpen((v) => !v)
  }

  // Load the installed fonts the first time the picker opens.
  useEffect(() => {
    if (!open || fonts) return
    invoke<string[]>('list_system_fonts')
      .then((list) => { fontsCache = list; setFonts(list) })
      .catch((err) => setError(String(err)))
  }, [open, fonts])

  useEffect(() => {
    if (!open) return
    requestAnimationFrame(() => searchRef.current?.focus())
    const onMouseDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false)
    }
    window.addEventListener('mousedown', onMouseDown)
    return () => window.removeEventListener('mousedown', onMouseDown)
  }, [open])

  const q = query.trim().toLowerCase()
  const basicMatches = useMemo(
    () => BASIC_FONTS.filter((f) => f.label.toLowerCase().includes(q)),
    [q],
  )
  const systemMatches = useMemo(
    () => (fonts ?? []).filter((f) => f.toLowerCase().includes(q)),
    [fonts, q],
  )

  const pick = (v: string) => {
    onChange(v)
    setOpen(false)
  }

  const onSearchKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') setOpen(false)
    if (e.key === 'Enter') {
      if (basicMatches[0]) pick(basicMatches[0].value)
      else if (systemMatches[0]) pick(systemFontValue(systemMatches[0]))
    }
  }

  const item = (key: string, label: string, v: string) => (
    <button
      key={key}
      className={`font-picker-item${value === v ? ' font-picker-item-active' : ''}`}
      style={{ fontFamily: v }}
      onClick={() => pick(v)}
      title={label}
    >
      {label}
    </button>
  )

  return (
    <div className="font-picker" ref={wrapRef}>
      <button
        className="font-picker-trigger"
        style={{ fontFamily: value }}
        onClick={toggle}
        title={fontLabel(value)}
      >
        <span className="font-picker-trigger-label">{fontLabel(value)}</span>
        <span className="font-picker-caret">▾</span>
      </button>

      {open && pos && (
        <div className="font-picker-popover" style={{ top: pos.top, left: pos.left, height: POPOVER_HEIGHT }}>
          <input
            ref={searchRef}
            className="font-picker-search"
            placeholder={t.fontPickerSearch}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={onSearchKey}
          />
          <div className="font-picker-list">
            {basicMatches.length > 0 && (
              <>
                <div className="font-picker-group">{t.fontPickerBasic}</div>
                {basicMatches.map((f) => item(f.value, f.label, f.value))}
              </>
            )}
            <div className="font-picker-group">{t.fontPickerSystem}</div>
            {error ? (
              <div className="font-picker-note">{error}</div>
            ) : !fonts ? (
              <div className="font-picker-note">{t.fontPickerLoading}</div>
            ) : systemMatches.length === 0 ? (
              <div className="font-picker-note">{t.fontPickerNoResults}</div>
            ) : (
              systemMatches.map((f) => item(f, f, systemFontValue(f)))
            )}
          </div>
        </div>
      )}
    </div>
  )
}
