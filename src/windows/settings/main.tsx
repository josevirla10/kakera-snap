import '../../lib/noBrowserMenus'
import React from 'react'
import { useSettingsStore } from '../../store/settingsStore'
import { applyThemeNow } from '../../lib/themes'
import ReactDOM from 'react-dom/client'
import { LanguageProvider } from '../../context/LanguageContext'
import { Settings } from './Settings'

// Persisted settings hydrate synchronously from localStorage, so the theme
// can be applied before the first render (no dark flash with light themes).
{
  const { theme, customThemes } = useSettingsStore.getState()
  applyThemeNow(theme, customThemes)
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <LanguageProvider>
      <Settings />
    </LanguageProvider>
  </React.StrictMode>,
)
