// Watermark rendering shared by the Settings preview, the "insert watermark"
// button and the automatic watermark applied on export.

export type WatermarkPosition =
  | 'tl' | 'tc' | 'tr'
  | 'ml' | 'c' | 'mr'
  | 'bl' | 'bc' | 'br'
  | 'tile'

export interface WatermarkConfig {
  type: 'text' | 'image'
  text: string
  color: string
  fontFamily: string
  bold: boolean
  /** Image watermark as a PNG data URL (downscaled on import to keep localStorage small). */
  imageData: string | null
  /** Text: font size as % of the image's shorter side. Image: width as % of the image width. */
  textSize: number
  imageSize: number
  opacity: number
  rotation: number
  position: WatermarkPosition
  /** Distance from the edges as % of the image's shorter side. */
  margin: number
  /** Tile mode: gap between copies as % of the stamp's size. */
  tileSpacing: number
  /** Stamp it on everything that gets saved or copied. */
  autoOnExport: boolean
}

export const DEFAULT_WATERMARK: WatermarkConfig = {
  type: 'text',
  text: '',
  color: '#ffffff',
  fontFamily: 'system-ui, -apple-system, sans-serif',
  bold: true,
  imageData: null,
  textSize: 4,
  imageSize: 20,
  opacity: 0.5,
  rotation: 0,
  position: 'br',
  margin: 2,
  tileSpacing: 25,
  autoOnExport: false,
}

/** True when there's something to draw. */
export function isWatermarkConfigured(cfg: WatermarkConfig): boolean {
  return cfg.type === 'text' ? cfg.text.trim().length > 0 : !!cfg.imageData
}

export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('Could not load image'))
    img.src = src
  })
}

/** Loads the image watermark (null for text watermarks). */
export async function loadWatermarkImage(cfg: WatermarkConfig): Promise<HTMLImageElement | null> {
  if (cfg.type !== 'image' || !cfg.imageData) return null
  return loadImage(cfg.imageData)
}

/** Shrinks an imported image so the data URL stays well under localStorage limits. */
export async function importWatermarkImage(file: File, maxSide = 600): Promise<string> {
  const src = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as string)
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(file)
  })
  const img = await loadImage(src)
  const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(img.naturalWidth * scale))
  canvas.height = Math.max(1, Math.round(img.naturalHeight * scale))
  canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height)
  return canvas.toDataURL('image/png')
}

/**
 * The watermark itself, unrotated, sized for an image of baseW×baseH,
 * with its opacity baked into the pixels.
 */
export function renderStamp(
  cfg: WatermarkConfig, baseW: number, baseH: number, img: HTMLImageElement | null,
): HTMLCanvasElement | null {
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')!
  if (cfg.type === 'image') {
    if (!img) return null
    const w = Math.max(1, Math.round(baseW * cfg.imageSize / 100))
    const h = Math.max(1, Math.round(w * img.naturalHeight / img.naturalWidth))
    canvas.width = w
    canvas.height = h
    ctx.globalAlpha = cfg.opacity
    ctx.drawImage(img, 0, 0, w, h)
    return canvas
  }
  const text = cfg.text.trim()
  if (!text) return null
  const fontSize = Math.max(6, Math.round(Math.min(baseW, baseH) * cfg.textSize / 100))
  const font = `${cfg.bold ? 'bold ' : ''}${fontSize}px ${cfg.fontFamily}`
  ctx.font = font
  const pad = Math.ceil(fontSize * 0.15)
  canvas.width = Math.max(1, Math.ceil(ctx.measureText(text).width) + pad * 2)
  canvas.height = Math.ceil(fontSize * 1.3) + pad * 2
  // Resizing the canvas resets the context state.
  ctx.font = font
  ctx.textBaseline = 'middle'
  ctx.globalAlpha = cfg.opacity
  // A soft shadow keeps light text legible on light backgrounds (and vice versa).
  ctx.shadowColor = 'rgba(0,0,0,0.35)'
  ctx.shadowBlur = fontSize * 0.08
  ctx.fillStyle = cfg.color
  ctx.fillText(text, pad, canvas.height / 2)
  return canvas
}

/** Center of the stamp for a single (non-tiled) position. */
export function stampCenter(
  cfg: WatermarkConfig, baseW: number, baseH: number, stampW: number, stampH: number,
): { x: number; y: number } {
  // Use the rotated bounding box so a rotated stamp still clears the edges.
  const rad = (cfg.rotation * Math.PI) / 180
  const bw = Math.abs(stampW * Math.cos(rad)) + Math.abs(stampH * Math.sin(rad))
  const bh = Math.abs(stampW * Math.sin(rad)) + Math.abs(stampH * Math.cos(rad))
  const m = Math.min(baseW, baseH) * cfg.margin / 100
  // Codes are row+column letters ('tl', 'mr', 'bc'…); 'c' is the center.
  const col = cfg.position[1] === 'l' ? 0 : cfg.position[1] === 'r' ? 2 : 1
  const row = cfg.position[0] === 't' ? 0 : cfg.position[0] === 'b' ? 2 : 1
  const x = col === 0 ? m + bw / 2 : col === 2 ? baseW - m - bw / 2 : baseW / 2
  const y = row === 0 ? m + bh / 2 : row === 2 ? baseH - m - bh / 2 : baseH / 2
  return { x, y }
}

function drawRotated(ctx: CanvasRenderingContext2D, stamp: HTMLCanvasElement, cx: number, cy: number, rotation: number) {
  ctx.save()
  ctx.translate(cx, cy)
  ctx.rotate((rotation * Math.PI) / 180)
  ctx.drawImage(stamp, -stamp.width / 2, -stamp.height / 2)
  ctx.restore()
}

/** Draws the watermark over an image of w×h that is already on `ctx`. */
export function drawWatermark(
  ctx: CanvasRenderingContext2D, w: number, h: number,
  cfg: WatermarkConfig, img: HTMLImageElement | null,
): void {
  const stamp = renderStamp(cfg, w, h, img)
  if (!stamp) return
  if (cfg.position !== 'tile') {
    const { x, y } = stampCenter(cfg, w, h, stamp.width, stamp.height)
    drawRotated(ctx, stamp, x, y, cfg.rotation)
    return
  }
  // Tiled: a staggered grid centered on the image. Spacing comes from the rotated
  // stamp's bounding box plus a proportional gap, so text and images (wide or
  // tall, any rotation) cover the whole canvas evenly without overlapping.
  const rad = (cfg.rotation * Math.PI) / 180
  const bw = Math.abs(stamp.width * Math.cos(rad)) + Math.abs(stamp.height * Math.sin(rad))
  const bh = Math.abs(stamp.width * Math.sin(rad)) + Math.abs(stamp.height * Math.cos(rad))
  const gap = Math.max(bw, bh) * (cfg.tileSpacing ?? 25) / 100
  const stepX = bw + gap
  const stepY = bh + gap
  // Rows/columns needed on each side of the center, plus one extra so the
  // staggered offset and partial stamps at the edges are covered too.
  const rows = Math.ceil(h / 2 / stepY) + 1
  const cols = Math.ceil(w / 2 / stepX) + 1
  for (let r = -rows; r <= rows; r++) {
    const offset = r % 2 ? stepX / 2 : 0
    for (let c = -cols; c <= cols; c++) {
      drawRotated(ctx, stamp, w / 2 + c * stepX + offset, h / 2 + r * stepY, cfg.rotation)
    }
  }
}

/** Returns a copy of `dataUrl` with the watermark drawn on top. */
export async function applyWatermarkToDataUrl(dataUrl: string, cfg: WatermarkConfig): Promise<string> {
  const [base, wmImg] = await Promise.all([loadImage(dataUrl), loadWatermarkImage(cfg)])
  const canvas = document.createElement('canvas')
  canvas.width = base.naturalWidth
  canvas.height = base.naturalHeight
  const ctx = canvas.getContext('2d')!
  ctx.drawImage(base, 0, 0)
  drawWatermark(ctx, canvas.width, canvas.height, cfg, wmImg)
  return canvas.toDataURL('image/png')
}
