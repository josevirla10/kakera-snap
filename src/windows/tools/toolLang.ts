/** Tool windows don't load the full i18n context: they read the language directly. */
export function toolLang(): 'en' | 'es' {
  try { return localStorage.getItem('kakera-snap-lang') === 'en' ? 'en' : 'es' } catch { return 'es' }
}

export function pick<T>(en: T, es: T): T {
  return toolLang() === 'en' ? en : es
}
