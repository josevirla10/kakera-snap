// "Beautify": puts the screenshot on a background with padding, rounded
// corners, a drop shadow and an optional window title bar.

export interface BeautifyOptions {
  background: string   // CSS color, 'transparent', or a gradient id from GRADIENTS
  padding: number      // % of the image's shorter side
  radius: number       // px at full resolution
  shadow: number       // 0–100
  frame: 'none' | 'light' | 'dark'
}

export const GRADIENTS: Record<string, [string, string]> = {
  violet: ['#7c5cfc', '#e0457b'],
  ocean: ['#2563eb', '#06b6d4'],
  sunset: ['#f97316', '#e11d48'],
  mint: ['#10b981', '#a3e635'],
  night: ['#0f172a', '#334155'],
  peach: ['#fbcfe8', '#fde68a'],
}

export const DEFAULT_BEAUTIFY: BeautifyOptions = {
  background: 'violet', padding: 8, radius: 12, shadow: 50, frame: 'none',
}

/** Title-bar height relative to the image width, clamped to a sensible range. */
const frameHeight = (w: number) => Math.round(Math.min(48, Math.max(24, w * 0.025)))

/** Where the original image lands in the beautified result. */
export function beautifyLayout(w: number, h: number, o: BeautifyOptions) {
  const pad = Math.round((Math.min(w, h) * o.padding) / 100)
  const bar = o.frame === 'none' ? 0 : frameHeight(w)
  return { pad, bar, width: w + pad * 2, height: h + pad * 2 + bar, imageX: pad, imageY: pad + bar }
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2))
  ctx.beginPath()
  ctx.roundRect(x, y, w, h, rr)
}

/** Renders the result; `scale` < 1 for quick previews. */
export function renderBeautified(img: CanvasImageSource, w: number, h: number, o: BeautifyOptions, scale = 1): HTMLCanvasElement {
  const L = beautifyLayout(w, h, o)
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(L.width * scale))
  canvas.height = Math.max(1, Math.round(L.height * scale))
  const ctx = canvas.getContext('2d')!
  ctx.scale(scale, scale)

  // Background
  if (o.background !== 'transparent') {
    const g = GRADIENTS[o.background]
    if (g) {
      const grad = ctx.createLinearGradient(0, 0, L.width, L.height)
      grad.addColorStop(0, g[0])
      grad.addColorStop(1, g[1])
      ctx.fillStyle = grad
    } else {
      ctx.fillStyle = o.background
    }
    ctx.fillRect(0, 0, L.width, L.height)
  }

  const x = L.pad, y = L.pad, cw = w, ch = h + L.bar
  const radius = o.radius

  // Shadow: drawn by an opaque shape under the image.
  if (o.shadow > 0) {
    ctx.save()
    ctx.shadowColor = `rgba(0, 0, 0, ${0.15 + (o.shadow / 100) * 0.4})`
    ctx.shadowBlur = (o.shadow / 100) * Math.min(w, h) * 0.08
    ctx.shadowOffsetY = (o.shadow / 100) * Math.min(w, h) * 0.02
    ctx.fillStyle = o.frame === 'dark' ? '#1f1f23' : '#ffffff'
    roundRect(ctx, x, y, cw, ch, radius)
    ctx.fill()
    ctx.restore()
  }

  // Window + image, clipped to the rounded rectangle.
  ctx.save()
  roundRect(ctx, x, y, cw, ch, radius)
  ctx.clip()
  if (L.bar) {
    ctx.fillStyle = o.frame === 'dark' ? '#2b2b31' : '#ececf0'
    ctx.fillRect(x, y, cw, L.bar)
    const dot = L.bar * 0.22
    ;['#ff5f57', '#febc2e', '#28c840'].forEach((c, i) => {
      ctx.fillStyle = c
      ctx.beginPath()
      ctx.arc(x + L.bar * 0.6 + i * dot * 3, y + L.bar / 2, dot, 0, Math.PI * 2)
      ctx.fill()
    })
  }
  ctx.drawImage(img, x, y + L.bar, w, h)
  ctx.restore()
  return canvas
}
