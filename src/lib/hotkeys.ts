// Global capture hotkeys: accelerator strings ("Alt+PrintScreen") as understood
// by tauri-plugin-global-shortcut, recorded from keyboard events and shown to
// the user in readable form.
import { invoke } from '@tauri-apps/api/core'

export type HotkeyAction = 'fullscreen' | 'window' | 'region' | 'repeatRegion' | 'record' | 'colorPicker'
export type HotkeyConfig = Record<HotkeyAction, string>

export const HOTKEY_ACTIONS: HotkeyAction[] = ['fullscreen', 'window', 'region', 'repeatRegion', 'record', 'colorPicker']

// Each action fires the event "hotkey-<action>" on the main window (see set_hotkeys in Rust).
export const DEFAULT_HOTKEYS: HotkeyConfig = {
  fullscreen: 'PrintScreen',
  window: 'Alt+PrintScreen',
  region: 'Control+PrintScreen',
  repeatRegion: 'Shift+PrintScreen',
  record: 'Control+Shift+PrintScreen',
  colorPicker: '',
}

export interface HotkeyResult {
  action: HotkeyAction
  accelerator: string
  ok: boolean
  error: 'invalid' | 'taken' | null
}

/** Registers all capture hotkeys at once; each result says if it worked. */
export function registerHotkeys(config: HotkeyConfig): Promise<HotkeyResult[]> {
  return invoke<HotkeyResult[]>('set_hotkeys', { config })
}

const MODIFIER_CODES = new Set([
  'ControlLeft', 'ControlRight', 'AltLeft', 'AltRight',
  'ShiftLeft', 'ShiftRight', 'MetaLeft', 'MetaRight',
])

export type RecordResult =
  | { kind: 'ok'; accelerator: string }
  | { kind: 'pending' }            // only modifiers so far
  | { kind: 'needsModifier' }      // a plain letter/digit would hijack typing everywhere

/**
 * Turns a key event into an accelerator. Uses `code` (physical key), so the
 * result doesn't depend on keyboard layout or Shift state.
 */
export function eventToAccelerator(e: KeyboardEvent): RecordResult {
  if (MODIFIER_CODES.has(e.code)) return { kind: 'pending' }
  const mods: string[] = []
  if (e.ctrlKey) mods.push('Control')
  if (e.altKey) mods.push('Alt')
  if (e.shiftKey) mods.push('Shift')
  if (e.metaKey) mods.push('Super')
  const typing = /^(Key[A-Z]|Digit\d|Space|Enter|Backspace|Tab|Minus|Equal|Comma|Period|Slash|Semicolon|Quote|Bracket(Left|Right)|Backslash|Backquote)$/.test(e.code)
  if (typing && mods.filter((m) => m !== 'Shift').length === 0) return { kind: 'needsModifier' }
  return { kind: 'ok', accelerator: [...mods, e.code].join('+') }
}

const KEY_NAMES: Record<string, { en: string; es: string }> = {
  Control: { en: 'Ctrl', es: 'Ctrl' },
  Alt: { en: 'Alt', es: 'Alt' },
  Shift: { en: 'Shift', es: 'Shift' },
  Super: { en: 'Win', es: 'Win' },
  PrintScreen: { en: 'Print Screen', es: 'Impr Pant' },
  ScrollLock: { en: 'Scroll Lock', es: 'Bloq Despl' },
  Pause: { en: 'Pause', es: 'Pausa' },
  Insert: { en: 'Insert', es: 'Insert' },
  Delete: { en: 'Delete', es: 'Supr' },
  Home: { en: 'Home', es: 'Inicio' },
  End: { en: 'End', es: 'Fin' },
  PageUp: { en: 'Page Up', es: 'Re Pág' },
  PageDown: { en: 'Page Down', es: 'Av Pág' },
  Space: { en: 'Space', es: 'Espacio' },
}

/** "Control+KeyS" → ["Ctrl", "S"] for display in <kbd> tags. */
export function acceleratorKeys(accel: string, lang: 'en' | 'es'): string[] {
  if (!accel) return []
  return accel.split('+').map((part) => {
    if (KEY_NAMES[part]) return KEY_NAMES[part][lang]
    if (/^Key[A-Z]$/.test(part)) return part.slice(3)
    if (/^Digit\d$/.test(part)) return part.slice(5)
    if (/^Numpad\d$/.test(part)) return `Num ${part.slice(6)}`
    if (part.startsWith('Arrow')) return part.slice(5)
    return part
  })
}

/** "Alt+PrintScreen" → "Alt + Impr Pant" for tooltips and messages. */
export const formatAccelerator = (accel: string, lang: 'en' | 'es') =>
  acceleratorKeys(accel, lang).join(' + ')
