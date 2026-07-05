import en from './en'
import es from './es'
import type { Strings } from './en'

export type Language = 'en' | 'es'

export const languages: Record<Language, string> = {
  en: 'EN',
  es: 'ES',
}

export const translations: Record<Language, Strings> = { en, es }

export type { Strings }
