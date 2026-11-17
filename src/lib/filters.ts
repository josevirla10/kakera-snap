// Whole-image filters and effects, rendered with canvas 2D (CSS filter functions
// plus pixelate and vignette passes).

export interface FilterSettings {
  brightness: number  // %, 100 = unchanged
  contrast: number    // %, 100 = unchanged
  saturation: number  // %, 100 = unchanged
  hue: number         // degrees
  grayscale: number   // %
  sepia: number       // %
  invert: number      // %
  blur: number        // px at full resolution
  pixelate: number    // block size in px at full resolution, 0/1 = off
  vignette: number    // %, strength of the darkened edges
}

export const NEUTRAL_FILTERS: FilterSettings = {
  brightness: 100, contrast: 100, saturation: 100, hue: 0,
  grayscale: 0, sepia: 0, invert: 0, blur: 0, pixelate: 0, vignette: 0,
}

export type FilterPresetId =
  | 'original' | 'grayscale' | 'sepia' | 'vintage' | 'cool' | 'warm'
  | 'highContrast' | 'invert' | 'faded'

export const FILTER_PRESETS: { id: FilterPresetId; values: Partial<FilterSettings> }[] = [
  { id: 'original', values: {} },
  { id: 'grayscale', values: { grayscale: 100 } },
  { id: 'sepia', values: { sepia: 100 } },
  { id: 'vintage', values: { sepia: 45, contrast: 90, saturation: 80, brightness: 105, vignette: 40 } },
  { id: 'cool', values: { hue: 190, saturation: 110, sepia: 20 } },
  { id: 'warm', values: { sepia: 30, saturation: 130, brightness: 104 } },
  { id: 'highContrast', values: { contrast: 160, saturation: 120 } },
  { id: 'invert', values: { invert: 100 } },
  { id: 'faded', values: { contrast: 75, brightness: 112, saturation: 70 } },
]

export const isNeutral = (f: FilterSettings) =>
  (Object.keys(NEUTRAL_FILTERS) as (keyof FilterSettings)[]).every((k) => f[k] === NEUTRAL_FILTERS[k])

/**
 * Renders `src` with the filters applied at `scale` (1 = full resolution, <1 for
 * previews). Blur radius and pixel block size are scaled too, so a preview looks
 * like the final result.
 */
export function renderFiltered(src: HTMLImageElement, f: FilterSettings, scale = 1): HTMLCanvasElement {
  const w = Math.max(1, Math.round(src.naturalWidth * scale))
  const h = Math.max(1, Math.round(src.naturalHeight * scale))

  // 1. Pixelate first, so color filters apply to the blocks.
  let source: CanvasImageSource = src
  const block = f.pixelate * scale
  if (f.pixelate > 1 && block >= 1) {
    const small = document.createElement('canvas')
    small.width = Math.max(1, Math.round(w / block))
    small.height = Math.max(1, Math.round(h / block))
    small.getContext('2d')!.drawImage(src, 0, 0, small.width, small.height)
    source = small
  }

  // 2. Color filters via ctx.filter.
  const out = document.createElement('canvas')
  out.width = w
  out.height = h
  const ctx = out.getContext('2d')!
  const colorParts = [
    f.brightness !== 100 && `brightness(${f.brightness}%)`,
    f.contrast !== 100 && `contrast(${f.contrast}%)`,
    f.saturation !== 100 && `saturate(${f.saturation}%)`,
    f.hue !== 0 && `hue-rotate(${f.hue}deg)`,
    f.grayscale > 0 && `grayscale(${f.grayscale}%)`,
    f.sepia > 0 && `sepia(${f.sepia}%)`,
    f.invert > 0 && `invert(${f.invert}%)`,
  ].filter(Boolean)
  ctx.filter = colorParts.length ? colorParts.join(' ') : 'none'
  ctx.imageSmoothingEnabled = source === src  // keep pixelated blocks crisp
  ctx.drawImage(source, 0, 0, w, h)
  ctx.filter = 'none'

  // 3. Blur as a second pass over the color-filtered result. Blur fades to
  // transparent at the borders, so the sharp copy underneath fills the edge
  // instead of a dark halo.
  if (f.blur > 0) {
    const sharp = document.createElement('canvas')
    sharp.width = w
    sharp.height = h
    sharp.getContext('2d')!.drawImage(out, 0, 0)
    ctx.filter = `blur(${f.blur * scale}px)`
    ctx.drawImage(sharp, 0, 0)
    ctx.filter = 'none'
  }

  // 4. Vignette: radial darkening towards the corners.
  if (f.vignette > 0) {
    const r = Math.hypot(w, h) / 2
    const g = ctx.createRadialGradient(w / 2, h / 2, r * 0.45, w / 2, h / 2, r)
    g.addColorStop(0, 'rgba(0,0,0,0)')
    g.addColorStop(1, `rgba(0,0,0,${(f.vignette / 100) * 0.85})`)
    ctx.fillStyle = g
    ctx.fillRect(0, 0, w, h)
  }
  return out
}
