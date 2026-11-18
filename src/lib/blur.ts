/** Pre-renders a blurred copy of a region of the image (what a blur element shows). */
export async function createBlurredRegion(
  src: HTMLImageElement,
  x: number, y: number, w: number, h: number,
): Promise<string> {
  const pw = Math.max(1, Math.round(w))
  const ph = Math.max(1, Math.round(h))
  const pad = 16
  const canvas = document.createElement('canvas')
  canvas.width = pw
  canvas.height = ph
  const ctx = canvas.getContext('2d')!
  ctx.filter = 'blur(8px)'
  ctx.drawImage(src, x - pad, y - pad, w + pad * 2, h + pad * 2, -pad, -pad, pw + pad * 2, ph + pad * 2)
  return canvas.toDataURL()
}
