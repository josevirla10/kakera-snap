import { useEffect, useState } from 'react'
import { useSettingsStore } from '../store/settingsStore'
import { applyTheme, resolveTheme } from '../lib/themes'

const darkQuery = () => window.matchMedia('(prefers-color-scheme: dark)')

/**
 * Applies the chosen theme to this window and keeps it in sync: with the
 * setting (also when changed from the Settings window) and, for "System",
 * with the OS light/dark mode.
 */
export function useTheme() {
  const choice = useSettingsStore((s) => s.theme)
  const custom = useSettingsStore((s) => s.customThemes)
  const [systemDark, setSystemDark] = useState(() => darkQuery().matches)

  useEffect(() => {
    const mq = darkQuery()
    const onChange = (e: MediaQueryListEvent) => setSystemDark(e.matches)
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])

  useEffect(() => {
    applyTheme(resolveTheme(choice, custom, systemDark))
  }, [choice, custom, systemDark])
}
