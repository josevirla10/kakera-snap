/**
 * The app shouldn't feel like a web page: no browser right-click menu (with
 * "Inspect", "Reload"...) anywhere. Our own menus (editor, pinned images...)
 * still work — they handle the event themselves.
 *
 * Release builds also block the browser's reload / devtools / find shortcuts;
 * dev builds keep them for debugging.
 */
document.addEventListener('contextmenu', (e) => e.preventDefault())

if (!import.meta.env.DEV) {
  document.addEventListener('keydown', (e) => {
    const k = e.key.toLowerCase()
    const mod = e.ctrlKey || e.metaKey
    if (
      e.key === 'F5' || e.key === 'F12' || e.key === 'F7'
      || (mod && k === 'r')
      || (mod && e.shiftKey && (k === 'i' || k === 'j' || k === 'c'))
      || (mod && (k === 'f' || k === 'g' || k === 'u'))
    ) {
      e.preventDefault()
    }
  }, true)
}
