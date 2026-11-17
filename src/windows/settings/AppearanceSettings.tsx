import { useLanguage } from '../../context/LanguageContext'
import { useSettingsStore, type ToolbarStyle } from '../../store/settingsStore'
import type { Strings } from '../../i18n'
import {
  BUILTIN_THEMES, luminance, readableOn, resolveTheme, themeName,
  type Theme, type ThemeColors,
} from '../../lib/themes'

const COLOR_FIELDS: { key: keyof ThemeColors; label: keyof Strings }[] = [
  { key: 'bgBase', label: 'themeColorBgBase' },
  { key: 'bgSurface', label: 'themeColorBgSurface' },
  { key: 'bgElevated', label: 'themeColorBgElevated' },
  { key: 'border', label: 'themeColorBorder' },
  { key: 'textPrimary', label: 'themeColorTextPrimary' },
  { key: 'textMuted', label: 'themeColorTextMuted' },
  { key: 'accent', label: 'themeColorAccent' },
  { key: 'onAccent', label: 'themeColorOnAccent' },
]

/** A tiny mock of the app window painted with the theme's own colors. */
function ThemePreview({ colors }: { colors: ThemeColors }) {
  return (
    <div className="theme-preview" style={{ background: colors.bgBase, borderColor: colors.border }}>
      <div className="tp-toolbar" style={{ background: colors.bgSurface, borderColor: colors.border }}>
        <span className="tp-pill" style={{ background: colors.accent }} />
        <span className="tp-pill" style={{ background: colors.bgElevated, borderColor: colors.border }} />
        <span className="tp-pill" style={{ background: colors.bgElevated, borderColor: colors.border }} />
      </div>
      <div className="tp-main">
        <div className="tp-sidebar" style={{ background: colors.bgSurface, borderColor: colors.border }}>
          <span style={{ background: colors.accent }} />
          <span style={{ background: colors.textMuted }} />
          <span style={{ background: colors.textMuted }} />
        </div>
        <div className="tp-canvas">
          <span style={{ background: colors.textPrimary, width: '70%' }} />
          <span style={{ background: colors.textMuted, width: '45%' }} />
        </div>
      </div>
    </div>
  )
}

/** "System": half light, half dark. */
function SystemPreview() {
  const light = BUILTIN_THEMES.find((t) => t.id === 'light')!.colors
  const dark = BUILTIN_THEMES.find((t) => t.id === 'dark')!.colors
  return (
    <div className="theme-preview theme-preview-split">
      <div style={{ clipPath: 'inset(0 50% 0 0)' }}><ThemePreview colors={light} /></div>
      <div style={{ clipPath: 'inset(0 0 0 50%)' }}><ThemePreview colors={dark} /></div>
    </div>
  )
}

export function AppearanceSettings() {
  const { t, lang } = useLanguage()
  const {
    theme: choice, customThemes, setTheme, saveCustomTheme, deleteCustomTheme,
    toolbarStyle, setToolbarStyle,
  } = useSettingsStore()

  const systemDark = window.matchMedia('(prefers-color-scheme: dark)').matches
  const current = resolveTheme(choice, customThemes, systemDark)
  const editing = customThemes.find((c) => c.id === choice) ?? null

  /** Starts a custom theme from whatever is on screen now and selects it. */
  const createFrom = (base: Theme) => {
    const copy: Theme = {
      id: `custom-${Date.now().toString(36)}`,
      name: `${themeName(base, lang)} — ${t.themeCopySuffix}`,
      scheme: base.scheme,
      colors: { ...base.colors },
    }
    saveCustomTheme(copy)
    setTheme(copy.id)
  }

  const updateColor = (key: keyof ThemeColors, value: string) => {
    if (!editing) return
    const colors = { ...editing.colors, [key]: value }
    // Keep text on the accent readable when the accent changes.
    if (key === 'accent') colors.onAccent = readableOn(value)
    // Light/dark scheme follows the panels, so derived tints and native controls fit.
    const scheme = luminance(colors.bgSurface) < 0.35 ? 'dark' : 'light'
    saveCustomTheme({ ...editing, colors, scheme })
  }

  const card = (id: string, label: string, preview: React.ReactNode, hint?: string) => (
    <button
      key={id}
      role="radio"
      aria-checked={choice === id}
      className={`theme-card${choice === id ? ' selected' : ''}`}
      onClick={() => setTheme(id)}
      title={hint ?? label}
    >
      {preview}
      <span className="theme-card-name">{label}</span>
    </button>
  )

  return (
    <>
      <section className="settings-section">
        <h2 className="section-title">{t.settingsThemeLabel}</h2>
        <div className="theme-grid" role="radiogroup">
          {card('system', t.themeSystem, <SystemPreview />, t.themeSystemHint)}
          {BUILTIN_THEMES.map((th) => card(th.id, themeName(th, lang), <ThemePreview colors={th.colors} />))}
        </div>
      </section>

      <section className="settings-section">
        <h2 className="section-title">{t.themeCustomLabel}</h2>
        {customThemes.length > 0 && (
          <div className="theme-grid" role="radiogroup">
            {customThemes.map((th) => card(th.id, themeName(th, lang), <ThemePreview colors={th.colors} />))}
          </div>
        )}
        <div className="wm-row">
          <button className="wm-btn" onClick={() => createFrom(current)}>
            + {editing ? t.themeDuplicate : t.themeNewFromCurrent}
          </button>
          <span className="wm-hint">{t.themeCustomHint}</span>
        </div>

        {editing && (
          <div className="theme-editor">
            <div className="wm-row">
              <input
                className="wm-input"
                value={typeof editing.name === 'string' ? editing.name : themeName(editing, lang)}
                onChange={(e) => saveCustomTheme({ ...editing, name: e.target.value })}
                placeholder={t.themeNamePlaceholder}
              />
              <button className="wm-btn wm-btn-danger" onClick={() => deleteCustomTheme(editing.id)}>
                {t.themeDelete}
              </button>
            </div>
            <div className="theme-colors">
              {COLOR_FIELDS.map((f) => (
                <label key={f.key} className="theme-color-row">
                  <span className="wm-color">
                    <input type="color" value={editing.colors[f.key]} onChange={(e) => updateColor(f.key, e.target.value)} />
                  </span>
                  <span className="theme-color-label">{t[f.label]}</span>
                  <code className="theme-color-hex">{editing.colors[f.key]}</code>
                </label>
              ))}
            </div>
          </div>
        )}
      </section>

      <section className="settings-section">
        <h2 className="section-title">{t.settingsToolbarStyle}</h2>
        <div className="wm-segmented">
          {([['text', t.toolbarStyleText], ['icons', t.toolbarStyleIcons], ['both', t.toolbarStyleBoth]] as [ToolbarStyle, string][]).map(([id, label]) => (
            <button key={id} className={toolbarStyle === id ? 'active' : ''} onClick={() => setToolbarStyle(id)}>
              {label}
            </button>
          ))}
        </div>
      </section>
    </>
  )
}
