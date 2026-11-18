import './lib/noBrowserMenus'
import React from 'react'
import { useSettingsStore } from './store/settingsStore'
import { applyThemeNow } from './lib/themes'
import ReactDOM from 'react-dom/client'
import App from './App'
import { LanguageProvider } from './context/LanguageContext'

// Persisted settings hydrate synchronously from localStorage, so the theme
// can be applied before the first render (no dark flash with light themes).
{
  const { theme, customThemes } = useSettingsStore.getState()
  applyThemeNow(theme, customThemes)
}

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <LanguageProvider>
      <App />
    </LanguageProvider>
  </React.StrictMode>,
)
