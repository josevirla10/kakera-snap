// App themes. A theme is 8 base colors; everything else the CSS uses (hover
// tints, strong borders, accent washes, shadows) is derived here, so a custom
// theme only has to pick those 8.

export interface ThemeColors {
  bgBase: string      // window / canvas backdrop
  bgSurface: string   // toolbar, sidebar, panels
  bgElevated: string  // buttons, inputs, hovered rows
  border: string
  textPrimary: string
  textMuted: string
  accent: string
  /** Text/icons drawn on top of the accent color. */
  onAccent: string
}

export interface Theme {
  id: string
  name: string | { en: string; es: string }
  scheme: 'dark' | 'light'
  colors: ThemeColors
  /** Built-in themes can't be edited or deleted (duplicate them instead). */
  builtin?: boolean
}

/** 'system' follows the OS light/dark setting; anything else is a theme id. */
export type ThemeChoice = 'system' | string

export const BUILTIN_THEMES: Theme[] = [
  {
    id: 'dark', builtin: true, scheme: 'dark', name: { en: 'Dark', es: 'Oscuro' },
    colors: {
      bgBase: '#0e0e0f', bgSurface: '#18181b', bgElevated: '#26262a', border: '#2e2e33',
      textPrimary: '#e8e8ec', textMuted: '#6b6b7a', accent: '#7c5cfc', onAccent: '#ffffff',
    },
  },
  {
    id: 'light', builtin: true, scheme: 'light', name: { en: 'Light', es: 'Claro' },
    colors: {
      bgBase: '#e9e9ee', bgSurface: '#ffffff', bgElevated: '#f2f2f6', border: '#dcdce3',
      textPrimary: '#1d1d24', textMuted: '#71717f', accent: '#6d4df2', onAccent: '#ffffff',
    },
  },
  {
    id: 'midnight', builtin: true, scheme: 'dark', name: { en: 'Midnight', es: 'Medianoche' },
    colors: {
      bgBase: '#0a0f1c', bgSurface: '#111a2e', bgElevated: '#1a2540', border: '#22304f',
      textPrimary: '#e3eaf8', textMuted: '#7584a6', accent: '#38bdf8', onAccent: '#06243a',
    },
  },
  {
    id: 'forest', builtin: true, scheme: 'dark', name: { en: 'Forest', es: 'Bosque' },
    colors: {
      bgBase: '#0c120f', bgSurface: '#131c17', bgElevated: '#1c2921', border: '#253629',
      textPrimary: '#e2efe6', textMuted: '#79927f', accent: '#34d399', onAccent: '#052e1c',
    },
  },
  {
    id: 'sakura', builtin: true, scheme: 'light', name: { en: 'Sakura', es: 'Sakura' },
    colors: {
      bgBase: '#f6e9ee', bgSurface: '#fffafc', bgElevated: '#fbeef3', border: '#efd5df',
      textPrimary: '#3a2530', textMuted: '#9a7686', accent: '#e0457b', onAccent: '#ffffff',
    },
  },
  {
    id: 'contrast', builtin: true, scheme: 'dark', name: { en: 'High contrast', es: 'Alto contraste' },
    colors: {
      bgBase: '#000000', bgSurface: '#000000', bgElevated: '#141414', border: '#8a8a8a',
      textPrimary: '#ffffff', textMuted: '#cfcfcf', accent: '#ffd400', onAccent: '#000000',
    },
  },
]

export const DEFAULT_THEME_CHOICE: ThemeChoice = 'dark'

export function themeName(theme: Theme, lang: 'en' | 'es'): string {
  return typeof theme.name === 'string' ? theme.name : theme.name[lang]
}

// ── Color helpers ────────────────────────────────────────────────────────────

function parseHex(hex: string): [number, number, number] {
  let h = hex.replace('#', '').trim()
  if (h.length === 3) h = h.split('').map((c) => c + c).join('')
  const n = parseInt(h.slice(0, 6), 16)
  if (Number.isNaN(n)) return [0, 0, 0]
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

const toHex = (rgb: number[]) =>
  '#' + rgb.map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('')

/** Linear mix: amount 0 = a, 1 = b. */
export function mix(a: string, b: string, amount: number): string {
  const ca = parseHex(a), cb = parseHex(b)
  return toHex(ca.map((v, i) => v + (cb[i] - v) * amount))
}

export function rgba(hex: string, alpha: number): string {
  const [r, g, b] = parseHex(hex)
  return `rgba(${r}, ${g}, ${b}, ${alpha})`
}

/** Relative luminance (WCAG), used to pick light/dark text on custom accents. */
export function luminance(hex: string): number {
  const [r, g, b] = parseHex(hex).map((v) => {
    const c = v / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

export const readableOn = (bg: string) => (luminance(bg) > 0.45 ? '#111111' : '#ffffff')

// ── Applying ─────────────────────────────────────────────────────────────────

/** Every CSS variable the stylesheets read, computed from a theme. */
export function themeVariables(theme: Theme): Record<string, string> {
  const c = theme.colors
  const dark = theme.scheme === 'dark'
  return {
    '--bg-base': c.bgBase,
    '--bg-surface': c.bgSurface,
    '--bg-elevated': c.bgElevated,
    '--border': c.border,
    '--text-primary': c.textPrimary,
    '--text-muted': c.textMuted,
    '--accent': c.accent,
    '--accent-hover': dark ? mix(c.accent, '#ffffff', 0.22) : mix(c.accent, '#000000', 0.14),
    '--on-accent': c.onAccent,
    // Hovered buttons/rows and stronger borders: nudge towards the text color.
    '--hover': mix(c.bgElevated, c.textPrimary, dark ? 0.07 : 0.05),
    '--border-strong': mix(c.border, c.textPrimary, dark ? 0.12 : 0.15),
    // Accent washes for selected items.
    '--accent-soft': rgba(c.accent, dark ? 0.18 : 0.12),
    '--accent-softer': rgba(c.accent, dark ? 0.12 : 0.08),
    '--accent-line': rgba(c.accent, 0.55),
    '--shadow': dark ? 'rgba(0, 0, 0, 0.5)' : 'rgba(30, 30, 50, 0.18)',
    '--backdrop': dark ? 'rgba(0, 0, 0, 0.6)' : 'rgba(20, 20, 30, 0.35)',
    // Monitor icons in Settings.
    '--device-frame': mix(c.bgElevated, c.textPrimary, dark ? 0.12 : 0.25),
    '--device-screen': mix(c.bgBase, c.bgSurface, 0.5),
  }
}

/** Last applied variables, read by the inline boot script in index.html/settings.html. */
export const THEME_CACHE_KEY = 'kakera-snap-theme-cache'

export function applyTheme(theme: Theme, root: HTMLElement = document.documentElement) {
  const vars = themeVariables(theme)
  for (const [k, v] of Object.entries(vars)) root.style.setProperty(k, v)
  // Native controls (scrollbars, <select>, color pickers) follow the scheme too.
  root.style.colorScheme = theme.scheme
  root.dataset.theme = theme.id
  // Cache for the next launch so the very first paint already has the right colors.
  try {
    localStorage.setItem(THEME_CACHE_KEY, JSON.stringify({ vars, scheme: theme.scheme }))
  } catch { /* storage unavailable: the boot paint just uses the default dark colors */ }
}

/** Applies the persisted theme synchronously, before React's first render. */
export function applyThemeNow(choice: ThemeChoice, custom: Theme[]) {
  const systemDark = window.matchMedia('(prefers-color-scheme: dark)').matches
  applyTheme(resolveTheme(choice, custom, systemDark))
}

export function resolveTheme(choice: ThemeChoice, custom: Theme[], systemDark: boolean): Theme {
  const all = [...BUILTIN_THEMES, ...custom]
  const id = choice === 'system' ? (systemDark ? 'dark' : 'light') : choice
  return all.find((t) => t.id === id) ?? BUILTIN_THEMES[0]
}
