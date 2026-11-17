// File names for quick saves, from a user pattern with tokens.

export const DEFAULT_FILENAME_PATTERN = 'kakera-snap-{date}-{time}'

const pad = (n: number) => String(n).padStart(2, '0')

/**
 * Tokens: {date} → 2026-11-17, {time} → 01-32-05, {year} {month} {day}
 * {hour} {minute} {second}. Characters Windows forbids are replaced in Rust.
 */
export function buildFileName(pattern: string, now = new Date()): string {
  const tokens: Record<string, string> = {
    date: `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`,
    time: `${pad(now.getHours())}-${pad(now.getMinutes())}-${pad(now.getSeconds())}`,
    year: String(now.getFullYear()),
    month: pad(now.getMonth() + 1),
    day: pad(now.getDate()),
    hour: pad(now.getHours()),
    minute: pad(now.getMinutes()),
    second: pad(now.getSeconds()),
  }
  const name = (pattern || DEFAULT_FILENAME_PATTERN).replace(/\{(\w+)\}/g, (m, k: string) => tokens[k] ?? m)
  return name.trim() || 'kakera-snap'
}
