/** Joins several images into one: side by side, stacked, or in a grid. */

export type CombineLayout = 'horizontal' | 'vertical' | 'grid'
export type CombineAlign = 'start' | 'center' | 'end'

export interface CombineOptions {
  layout: CombineLayout
  /** Space between images and around the edge, in pixels. */
  gap: number
  /** null = transparent */
  background: string | null
  align: CombineAlign
  /** Grid columns (grid layout only). */
  columns: number
}

export const DEFAULT_COMBINE: CombineOptions = {
  layout: 'horizontal', gap: 16, background: '#ffffff', align: 'center', columns: 2,
}

export interface Placed { x: number; y: number; w: number; h: number }

/** Where each image goes, and the total size. Works on sizes only (used for the preview too). */
export function combineLayout(sizes: { w: number; h: number }[], o: CombineOptions): { width: number; height: number; placed: Placed[] } {
  const g = Math.max(0, o.gap)
  const offset = (space: number, size: number) =>
    o.align === 'start' ? 0 : o.align === 'end' ? space - size : (space - size) / 2

  if (o.layout === 'horizontal') {
    const rowH = Math.max(...sizes.map((s) => s.h))
    let x = g
    const placed = sizes.map((s) => { const p = { x, y: g + offset(rowH, s.h), w: s.w, h: s.h }; x += s.w + g; return p })
    return { width: x, height: rowH + g * 2, placed }
  }
  if (o.layout === 'vertical') {
    const colW = Math.max(...sizes.map((s) => s.w))
    let y = g
    const placed = sizes.map((s) => { const p = { x: g + offset(colW, s.w), y, w: s.w, h: s.h }; y += s.h + g; return p })
    return { width: colW + g * 2, height: y, placed }
  }
  // Grid: uniform cells as big as the largest image.
  const cols = Math.max(1, Math.min(o.columns, sizes.length))
  const rows = Math.ceil(sizes.length / cols)
  const cellW = Math.max(...sizes.map((s) => s.w))
  const cellH = Math.max(...sizes.map((s) => s.h))
  const placed = sizes.map((s, i) => {
    const c = i % cols
    const r = Math.floor(i / cols)
    return { x: g + c * (cellW + g) + offset(cellW, s.w), y: g + r * (cellH + g) + offset(cellH, s.h), w: s.w, h: s.h }
  })
  return { width: g + cols * (cellW + g), height: g + rows * (cellH + g), placed }
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('image failed to load'))
    img.src = src
  })
}

/** Draws the combined image; returns a PNG data URL and its size. */
export async function combineImages(dataUrls: string[], o: CombineOptions): Promise<{ dataUrl: string; width: number; height: number }> {
  const images = await Promise.all(dataUrls.map(loadImage))
  const { width, height, placed } = combineLayout(images.map((i) => ({ w: i.naturalWidth, h: i.naturalHeight })), o)
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(width)
  canvas.height = Math.round(height)
  const ctx = canvas.getContext('2d')!
  if (o.background) {
    ctx.fillStyle = o.background
    ctx.fillRect(0, 0, canvas.width, canvas.height)
  }
  images.forEach((img, i) => ctx.drawImage(img, Math.round(placed[i].x), Math.round(placed[i].y)))
  return { dataUrl: canvas.toDataURL('image/png'), width: canvas.width, height: canvas.height }
}
