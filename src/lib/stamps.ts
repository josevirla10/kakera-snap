// Stamp library. Every stamp is a stack of SVG paths on a 24×24 grid, drawn both by
// Konva (on the canvas) and by plain SVG (in the picker), so what you pick is
// exactly what gets stamped.

/** 'color' follows the stamp's color (the palette); 'light'/'dark' are fixed. */
export type StampPaint = 'color' | 'light' | 'dark'

export interface StampLayer {
  d: string
  fill?: StampPaint
  stroke?: StampPaint
  strokeWidth?: number
}

export type StampCategory = 'cursors' | 'arrows' | 'markers' | 'icons'

export interface StampDef {
  id: string
  category: StampCategory
  label: { en: string; es: string }
  layers: StampLayer[]
  /** Degrees, around the center. Lets one arrow drawing cover every direction. */
  rotate?: number
  flipX?: boolean
  /** Cursors keep their own black/white look instead of taking the palette color. */
  fixedColors?: boolean
}

export const STAMP_PAINT: Record<Exclude<StampPaint, 'color'>, string> = {
  light: '#ffffff',
  dark: '#1f1f23',
}

export const resolvePaint = (p: StampPaint | undefined, color: string): string | undefined =>
  p === undefined ? undefined : p === 'color' ? color : STAMP_PAINT[p]

/** SVG circle as a path, so every layer is a plain `d` string. */
const circle = (cx: number, cy: number, r: number) =>
  `M${cx - r} ${cy}a${r} ${r} 0 1 0 ${r * 2} 0a${r} ${r} 0 1 0 ${-r * 2} 0Z`

// ── Shared drawings ──────────────────────────────────────────────────────────
const ARROW = 'M3 9.4h10.2V4.6L21 12l-7.8 7.4v-4.8H3z'
const CHEVRON = 'M8.4 4.4L16 12l-7.6 7.6-2.5-2.5L11 12 5.9 6.9z'
const RETURN_ARROW = 'M19.6 3.5v7.6a4.6 4.6 0 0 1-4.6 4.6H9l2.8 2.8-2.3 2.3-6.7-6.7 6.7-6.7 2.3 2.3L9 12.5h6a1.4 1.4 0 0 0 1.4-1.4V3.5z'
const SMALL_ARROW = 'M6.5 10.6h6.6L10.4 7.9l1.7-1.7L17.9 12l-5.8 5.8-1.7-1.7 2.7-2.7H6.5z'
const DISC = circle(12, 12, 10)
const POINTER = 'M5.5 2.5v16.6l4.1-4 2.7 6.2 2.7-1.2-2.7-6.1h5.8z'

const label = (en: string, es: string) => ({ en, es })

// The eight arrow directions, clockwise from "right" (Konva/SVG rotation is clockwise).
const DIR_EN = ['right', 'down-right', 'down', 'down-left', 'left', 'up-left', 'up', 'up-right']
const DIR_ES = ['derecha', 'abajo a la derecha', 'abajo', 'abajo a la izquierda', 'izquierda', 'arriba a la izquierda', 'arriba', 'arriba a la derecha']

export const STAMPS: StampDef[] = [
  // ── Cursors ────────────────────────────────────────────────────────────────
  {
    id: 'cursor-pointer', category: 'cursors', fixedColors: true, label: label('Pointer', 'Puntero'),
    layers: [{ d: POINTER, fill: 'light', stroke: 'dark', strokeWidth: 1.4 }],
  },
  {
    id: 'cursor-hand', category: 'cursors', fixedColors: true, label: label('Hand', 'Mano'),
    layers: [{
      d: 'M9 11.5V4.6a1.6 1.6 0 0 1 3.2 0V10h.4V8.4a1.6 1.6 0 0 1 3.2 0V10h.4V9.2a1.6 1.6 0 0 1 3.2 0v5.9c0 3.8-2.7 6.9-6.6 6.9h-.6c-2 0-3.4-.8-4.6-2.3l-3.4-4.4a1.6 1.6 0 0 1 2.4-2.1L9 15.4z',
      fill: 'light', stroke: 'dark', strokeWidth: 1.3,
    }],
  },
  {
    id: 'cursor-text', category: 'cursors', fixedColors: true, label: label('Text cursor', 'Cursor de texto'),
    layers: [
      { d: 'M8.5 3.5h2c.8 0 1.5.7 1.5 1.5v14c0 .8-.7 1.5-1.5 1.5h-2M15.5 3.5h-2c-.8 0-1.5.7-1.5 1.5v14c0 .8.7 1.5 1.5 1.5h2M10 12h4', stroke: 'light', strokeWidth: 3.6 },
      { d: 'M8.5 3.5h2c.8 0 1.5.7 1.5 1.5v14c0 .8-.7 1.5-1.5 1.5h-2M15.5 3.5h-2c-.8 0-1.5.7-1.5 1.5v14c0 .8.7 1.5 1.5 1.5h2M10 12h4', stroke: 'dark', strokeWidth: 1.5 },
    ],
  },
  {
    id: 'cursor-click', category: 'cursors', label: label('Click', 'Clic'),
    layers: [
      { d: 'M7.5 1.5v3M2 7h3M3.6 2.6l2.1 2.1M11.4 2.6L9.3 4.7', stroke: 'color', strokeWidth: 1.8 },
      { d: 'M8.5 7.5v13.6l3.4-3.3 2.3 5.1 2.3-1-2.3-5h4.8z', fill: 'light', stroke: 'dark', strokeWidth: 1.3 },
    ],
  },

  // ── Arrows ─────────────────────────────────────────────────────────────────
  ...DIR_EN.map((dir, i) => ({
    id: `arrow-${i * 45}`, category: 'arrows' as const, rotate: i * 45,
    label: label(`Arrow ${dir}`, `Flecha ${DIR_ES[i]}`),
    layers: [{ d: ARROW, fill: 'color' as const }],
  })),
  ...[0, 90, 180, 270].map((rotate, i) => ({
    id: `chevron-${rotate}`, category: 'arrows' as const, rotate,
    label: label(['Chevron right', 'Chevron down', 'Chevron left', 'Chevron up'][i],
      ['Chevrón derecha', 'Chevrón abajo', 'Chevrón izquierda', 'Chevrón arriba'][i]),
    layers: [{ d: CHEVRON, fill: 'color' as const }],
  })),
  { id: 'return-left', category: 'arrows', layers: [{ d: RETURN_ARROW, fill: 'color' }], label: label('Return arrow', 'Flecha de retorno') },
  { id: 'return-right', category: 'arrows', flipX: true, layers: [{ d: RETURN_ARROW, fill: 'color' }], label: label('Return arrow (right)', 'Flecha de retorno (derecha)') },
  ...[0, 90, 180, 270].map((rotate, i) => ({
    id: `arrow-disc-${rotate}`, category: 'arrows' as const, rotate,
    label: label(['Circle arrow right', 'Circle arrow down', 'Circle arrow left', 'Circle arrow up'][i],
      ['Flecha en círculo derecha', 'Flecha en círculo abajo', 'Flecha en círculo izquierda', 'Flecha en círculo arriba'][i]),
    layers: [{ d: DISC, fill: 'color' as const }, { d: SMALL_ARROW, fill: 'light' as const }],
  })),

  // ── Markers ────────────────────────────────────────────────────────────────
  {
    id: 'marker-pin', category: 'markers', label: label('Location', 'Ubicación'),
    layers: [
      { d: 'M12 1.8a7.2 7.2 0 0 0-7.2 7.2c0 5.4 7.2 13.2 7.2 13.2s7.2-7.8 7.2-13.2A7.2 7.2 0 0 0 12 1.8z', fill: 'color' },
      { d: circle(12, 9, 2.7), fill: 'light' },
    ],
  },
  {
    id: 'marker-pushpin', category: 'markers', label: label('Pushpin', 'Chinche'),
    layers: [
      { d: 'M11.2 15h1.6v6.5L12 23l-.8-1.5z', fill: 'dark' },
      { d: 'M8.5 2h7v2.2l-1.3 1.2v4.8l3.3 3.1V15h-11v-1.7l3.3-3.1V5.4L8.5 4.2z', fill: 'color' },
    ],
  },
  {
    id: 'marker-flag', category: 'markers', label: label('Flag', 'Bandera'),
    layers: [
      { d: 'M4.8 2h1.8v20H4.8z', fill: 'dark' },
      { d: 'M6.6 3h12.6l-3.2 4.7 3.2 4.7H6.6z', fill: 'color' },
    ],
  },
  { id: 'marker-bookmark', category: 'markers', label: label('Bookmark', 'Marcador'), layers: [{ d: 'M6 2h12v20l-6-4.6L6 22z', fill: 'color' }] },
  {
    id: 'marker-tag', category: 'markers', label: label('Tag', 'Etiqueta'),
    layers: [
      { d: 'M2.5 2.5h8.8l10.2 10.2-8.8 8.8L2.5 11.3z', fill: 'color' },
      { d: circle(7.4, 7.4, 1.8), fill: 'light' },
    ],
  },
  {
    id: 'marker-star', category: 'markers', label: label('Star', 'Estrella'),
    layers: [{ d: 'M12 2.2l3 6.2 6.8.9-5 4.7 1.3 6.7L12 17.4l-6.1 3.3 1.3-6.7-5-4.7 6.8-.9z', fill: 'color' }],
  },
  {
    id: 'marker-heart', category: 'markers', label: label('Heart', 'Corazón'),
    layers: [{ d: 'M12 21.2s-9-5.6-9-12A4.9 4.9 0 0 1 12 6.4a4.9 4.9 0 0 1 9 2.8c0 6.4-9 12-9 12z', fill: 'color' }],
  },
  {
    id: 'marker-thumb', category: 'markers', label: label('Thumbs up', 'Me gusta'),
    layers: [
      { d: 'M2 10.2h4V21H2z', fill: 'color' },
      { d: 'M7.6 10.2L11.5 2c1.8 0 3 1.4 2.7 3.2l-.7 4h5.7a2 2 0 0 1 2 2.4l-1.6 7.6a2.3 2.3 0 0 1-2.2 1.8H7.6z', fill: 'color' },
    ],
  },
  {
    id: 'marker-bulb', category: 'markers', label: label('Idea', 'Idea'),
    layers: [
      { d: 'M12 1.8a7 7 0 0 0-4.1 12.7V17h8.2v-2.5A7 7 0 0 0 12 1.8z', fill: 'color' },
      { d: 'M8.8 18.4h6.4v1.6H8.8zM10 21.2h4v1.3h-4z', fill: 'dark' },
    ],
  },

  // ── Icons ──────────────────────────────────────────────────────────────────
  {
    id: 'icon-question', category: 'icons', label: label('Question', 'Pregunta'),
    layers: [
      { d: DISC, fill: 'color' },
      { d: 'M9.1 9.2a2.9 2.9 0 1 1 4.4 2.5c-1 .6-1.5 1.1-1.5 2.2v.6', stroke: 'light', strokeWidth: 2.3 },
      { d: circle(12, 17.6, 1.4), fill: 'light' },
    ],
  },
  {
    id: 'icon-exclamation', category: 'icons', label: label('Important', 'Importante'),
    layers: [
      { d: DISC, fill: 'color' },
      { d: 'M10.7 5.8h2.6l-.45 8.4h-1.7z', fill: 'light' },
      { d: circle(12, 17.4, 1.45), fill: 'light' },
    ],
  },
  {
    id: 'icon-info', category: 'icons', label: label('Information', 'Información'),
    layers: [
      { d: DISC, fill: 'color' },
      { d: circle(12, 7.1, 1.45), fill: 'light' },
      { d: 'M10.7 10h2.6v8.2h-2.6z', fill: 'light' },
    ],
  },
  {
    id: 'icon-warning', category: 'icons', label: label('Warning', 'Advertencia'),
    layers: [
      { d: 'M10.3 3.2a2 2 0 0 1 3.4 0l8.6 15a2 2 0 0 1-1.7 3H3.4a2 2 0 0 1-1.7-3z', fill: 'color' },
      { d: 'M10.9 8.6h2.2l-.35 6.4h-1.5z', fill: 'light' },
      { d: circle(12, 17.6, 1.25), fill: 'light' },
    ],
  },
  {
    id: 'icon-forbidden', category: 'icons', label: label('Not allowed', 'Prohibido'),
    layers: [
      { d: circle(12, 12, 8.7), stroke: 'color', strokeWidth: 2.8 },
      { d: 'M5.9 5.9l12.2 12.2', stroke: 'color', strokeWidth: 2.8 },
    ],
  },
  {
    id: 'icon-ok', category: 'icons', label: label('Correct', 'Correcto'),
    layers: [{ d: DISC, fill: 'color' }, { d: 'M7.3 12.4l3.2 3.2 6.2-6.6', stroke: 'light', strokeWidth: 2.5 }],
  },
  {
    id: 'icon-error', category: 'icons', label: label('Wrong', 'Incorrecto'),
    layers: [{ d: DISC, fill: 'color' }, { d: 'M8.4 8.4l7.2 7.2M15.6 8.4l-7.2 7.2', stroke: 'light', strokeWidth: 2.5 }],
  },
  {
    id: 'icon-plus-disc', category: 'icons', label: label('Add', 'Agregar'),
    layers: [{ d: DISC, fill: 'color' }, { d: 'M12 6.8v10.4M6.8 12h10.4', stroke: 'light', strokeWidth: 2.6 }],
  },
  {
    id: 'icon-minus-disc', category: 'icons', label: label('Remove', 'Quitar'),
    layers: [{ d: DISC, fill: 'color' }, { d: 'M6.8 12h10.4', stroke: 'light', strokeWidth: 2.6 }],
  },
  { id: 'icon-check', category: 'icons', label: label('Check', 'Tilde'), layers: [{ d: 'M4 12.6l5.2 5.2L20 6.8', stroke: 'color', strokeWidth: 3.8 }] },
  { id: 'icon-cross', category: 'icons', label: label('Cross', 'Cruz'), layers: [{ d: 'M5.5 5.5l13 13M18.5 5.5l-13 13', stroke: 'color', strokeWidth: 3.8 }] },
  { id: 'icon-plus', category: 'icons', label: label('Plus', 'Más'), layers: [{ d: 'M12 3.5v17M3.5 12h17', stroke: 'color', strokeWidth: 4 }] },
  { id: 'icon-minus', category: 'icons', label: label('Minus', 'Menos'), layers: [{ d: 'M3.5 12h17', stroke: 'color', strokeWidth: 4 }] },
]

export const STAMPS_BY_ID: Record<string, StampDef> = Object.fromEntries(STAMPS.map((s) => [s.id, s]))

export const STAMP_CATEGORIES: StampCategory[] = ['cursors', 'arrows', 'markers', 'icons']

/** Colored number badges offered at the top of the picker (they switch to the Number tool). */
export const NUMBER_BADGE_COLORS = ['#ef4444', '#f97316', '#eab308', '#22c55e', '#06b6d4', '#3b82f6', '#7c5cfc', '#3f3f46']

export const DEFAULT_STAMP_ID = 'arrow-0'
