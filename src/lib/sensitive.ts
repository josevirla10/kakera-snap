/**
 * Finds sensitive data (emails, phone numbers, cards, IPs, links, IDs...) in OCR
 * results and returns the screen boxes to cover.
 */

export interface OcrWord { text: string; x: number; y: number; w: number; h: number }
export interface OcrLine { words: OcrWord[] }

export type SensitiveKind = 'email' | 'phone' | 'card' | 'iban' | 'ip' | 'url' | 'id'

export interface Finding {
  id: string
  kind: SensitiveKind
  text: string
  /** Box to cover, in image pixels (a little padding included). */
  box: { x: number; y: number; width: number; height: number }
}

function luhn(digits: string): boolean {
  let sum = 0
  let alt = false
  for (let i = digits.length - 1; i >= 0; i--) {
    let n = digits.charCodeAt(i) - 48
    if (alt) { n *= 2; if (n > 9) n -= 9 }
    sum += n
    alt = !alt
  }
  return sum % 10 === 0
}

const digitsOf = (s: string) => s.replace(/\D/g, '')

// Order matters: earlier kinds win when matches overlap.
const PATTERNS: { kind: SensitiveKind; re: RegExp; accept?: (m: string) => boolean }[] = [
  { kind: 'email', re: /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi },
  { kind: 'url', re: /\b(?:https?:\/\/|www\.)\S+/gi },
  { kind: 'iban', re: /\b[A-Z]{2}\d{2}(?:[ ]?[A-Z0-9]{4}){3,7}(?:[ ]?[A-Z0-9]{1,3})?\b/g },
  { kind: 'card', re: /\b(?:\d[ -]?){12,18}\d\b/g, accept: (m) => { const d = digitsOf(m); return d.length >= 13 && d.length <= 19 && luhn(d) } },
  { kind: 'ip', re: /\b(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\b/g },
  { kind: 'phone', re: /(?:\+|\b)\d[\d\s().-]{6,}\d\b/g, accept: (m) => { const d = digitsOf(m); return d.length >= 8 && d.length <= 15 } },
  // Long numbers: account numbers, CBU/CUIT, national IDs, order numbers...
  { kind: 'id', re: /\b\d[\d.-]{6,}\d\b/g, accept: (m) => digitsOf(m).length >= 7 },
]

/** Sensitive matches in OCR lines, as boxes over the words they cover. */
export function findSensitive(lines: OcrLine[]): Finding[] {
  const out: Finding[] = []
  let n = 0
  for (const line of lines) {
    if (line.words.length === 0) continue
    // Rebuild the line text, remembering where each word sits in it.
    let text = ''
    const spans = line.words.map((w) => {
      if (text) text += ' '
      const start = text.length
      text += w.text
      return { start, end: text.length, word: w }
    })
    const taken: [number, number][] = []
    for (const { kind, re, accept } of PATTERNS) {
      re.lastIndex = 0
      let m: RegExpExecArray | null
      while ((m = re.exec(text))) {
        const s = m.index
        const e = s + m[0].length
        if (accept && !accept(m[0])) continue
        if (taken.some(([a, b]) => s < b && e > a)) continue
        taken.push([s, e])
        const words = spans.filter((sp) => sp.start < e && sp.end > s).map((sp) => sp.word)
        if (words.length === 0) continue
        const x0 = Math.min(...words.map((w) => w.x))
        const y0 = Math.min(...words.map((w) => w.y))
        const x1 = Math.max(...words.map((w) => w.x + w.w))
        const y1 = Math.max(...words.map((w) => w.y + w.h))
        const pad = Math.max(2, (y1 - y0) * 0.25)
        out.push({
          id: `f${n++}`, kind, text: m[0],
          box: { x: x0 - pad, y: y0 - pad, width: x1 - x0 + pad * 2, height: y1 - y0 + pad * 2 },
        })
      }
    }
  }
  return out
}

/** "j***@mail.com", "**** 1234": a hint of what was found without showing it all. */
export function maskForList(f: Finding): string {
  const t = f.text
  if (f.kind === 'email') {
    const [user, domain] = t.split('@')
    return `${user.slice(0, 1)}***@${domain}`
  }
  if (t.length <= 4) return t
  return `${'•'.repeat(Math.min(8, t.length - 4))}${t.slice(-4)}`
}
