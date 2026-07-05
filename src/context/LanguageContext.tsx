import { createContext, useContext, useState, useEffect, type ReactNode } from 'react'
import { translations, languages, type Language, type Strings } from '../i18n'

interface LanguageContextValue {
  lang: Language
  t: Strings
  setLang: (lang: Language) => void
  availableLanguages: typeof languages
}

const LanguageContext = createContext<LanguageContextValue | null>(null)

const STORAGE_KEY = 'kakera-snap-lang'

function getSavedLang(): Language {
  const saved = localStorage.getItem(STORAGE_KEY)
  return (saved === 'en' || saved === 'es') ? saved : 'en'
}

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Language>(getSavedLang)

  const setLang = (next: Language) => {
    localStorage.setItem(STORAGE_KEY, next)
    setLangState(next)
  }

  // Sync language changes from other windows (e.g. Settings → Main)
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY && (e.newValue === 'en' || e.newValue === 'es')) {
        setLangState(e.newValue)
      }
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [])

  return (
    <LanguageContext.Provider value={{ lang, t: translations[lang], setLang, availableLanguages: languages }}>
      {children}
    </LanguageContext.Provider>
  )
}

export function useLanguage() {
  const ctx = useContext(LanguageContext)
  if (!ctx) throw new Error('useLanguage must be used inside LanguageProvider')
  return ctx
}
