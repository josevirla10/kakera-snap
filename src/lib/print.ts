/**
 * Prints an image with the system print dialog. The image goes into a hidden
 * iframe sized to the page (landscape when it's wider than tall), so only the
 * image is printed, never the app's UI.
 */
export function printImage(dataUrl: string, width: number, height: number, title = 'Kakera Snap'): Promise<void> {
  return new Promise((resolve, reject) => {
    const frame = document.createElement('iframe')
    frame.setAttribute('aria-hidden', 'true')
    Object.assign(frame.style, { position: 'fixed', right: '0', bottom: '0', width: '0', height: '0', border: '0' })
    document.body.appendChild(frame)

    const doc = frame.contentDocument
    const win = frame.contentWindow
    if (!doc || !win) { frame.remove(); reject(new Error('print frame unavailable')); return }

    const orientation = width > height ? 'landscape' : 'portrait'
    doc.open()
    doc.write(`<!doctype html><html><head><meta charset="utf-8"><title>${title.replace(/[<&]/g, '')}</title>
<style>
  @page { size: ${orientation}; margin: 10mm; }
  html, body { margin: 0; height: 100%; }
  body { display: flex; align-items: center; justify-content: center; }
  img { max-width: 100%; max-height: 100%; object-fit: contain; }
</style></head><body><img alt=""></body></html>`)
    doc.close()

    const img = doc.querySelector('img')!
    const cleanup = () => setTimeout(() => frame.remove(), 1000)
    img.onload = () => {
      win.focus()
      // print() blocks until the dialog closes; afterprint covers engines where it doesn't.
      win.addEventListener('afterprint', cleanup, { once: true })
      try {
        win.print()
        resolve()
      } catch (err) {
        reject(err)
      } finally {
        cleanup()
      }
    }
    img.onerror = () => { frame.remove(); reject(new Error('image failed to load')) }
    img.src = dataUrl
  })
}
