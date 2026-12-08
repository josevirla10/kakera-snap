export interface ScreenshotData {
  dataUrl: string
  width: number
  height: number
  capturedAt: Date
}

export type ToolType = 'move' | 'select' | 'crop' | 'arrow' | 'rect' | 'shape' | 'highlight' | 'draw' | 'text' | 'textbox' | 'number' | 'stamp' | 'blur' | 'zoom' | 'line' | 'curve' | 'spotlight' | 'magnify' | 'eyedropper'

export type ShapeKind =
  | 'roundedRect'
  | 'ellipse'
  | 'triangle'
  | 'diamond'
  | 'pentagon'
  | 'hexagon'
  | 'octagon'
  | 'star5'
  | 'star6'
  | 'speechBubble'

export interface ArrowAnnotation {
  id: string
  type: 'arrow'
  color: string
  strokeWidth: number
  x1: number
  y1: number
  x2: number
  y2: number
  /** Arrowheads: at the end (default), at both ends, or none (a plain line). */
  head?: 'end' | 'both' | 'none'
  /** Curve: a point the line passes through (absent = straight). */
  cx?: number
  cy?: number
}

export interface RectAnnotation {
  id: string
  type: 'rect'
  color: string
  strokeWidth: number
  /** Fill color; undefined = no fill (transparent interior). */
  fill?: string
  rotation?: number
  x: number
  y: number
  width: number
  height: number
}

export interface TextAnnotation {
  id: string
  type: 'text'
  color: string
  fontSize: number
  fontFamily: string
  fontStyle: string
  outlineWidth?: number
  outlineColor?: string
  rotation?: number
  x: number
  y: number
  text: string
}

export interface NumberAnnotation {
  id: string
  type: 'number'
  color: string
  x: number
  y: number
  value: number
  /** Badge radius in image px (default 16). */
  radius?: number
}

export interface BlurAnnotation {
  id: string
  type: 'blur'
  rotation?: number
  x: number
  y: number
  width: number
  height: number
  imageData: string
}

export interface TextBoxAnnotation {
  id: string
  type: 'textbox'
  color: string
  strokeWidth: number
  /** Fill color; undefined = no fill (transparent interior). */
  fill?: string
  fontSize: number
  fontFamily: string
  fontStyle: string
  outlineWidth?: number
  outlineColor?: string
  rotation?: number
  x: number
  y: number
  width: number
  height: number
  text: string
}

export interface DrawAnnotation {
  id: string
  type: 'draw'
  color: string
  strokeWidth: number
  points: number[]
}

export interface ImageAnnotation {
  id: string
  type: 'image'
  rotation?: number
  x: number
  y: number
  width: number
  height: number
  imageData: string
}

export interface ShapeAnnotation {
  id: string
  type: 'shape'
  shapeKind: ShapeKind
  color: string
  strokeWidth: number
  /** Fill color; undefined = no fill (transparent interior). */
  fill?: string
  rotation?: number
  x: number
  y: number
  width: number
  height: number
}

export interface HighlightAnnotation {
  id: string
  type: 'highlight'
  color: string
  opacity: number
  rotation?: number
  x: number
  y: number
  width: number
  height: number
}

/** A vector stamp from src/lib/stamps.ts, drawn into its box (24×24 design grid). */
export interface StampAnnotation {
  id: string
  type: 'stamp'
  stampId: string
  color: string
  rotation?: number
  x: number
  y: number
  width: number
  height: number
}

/** Darkens everything except a rectangle or ellipse. */
export interface SpotlightAnnotation {
  id: string
  type: 'spotlight'
  shape: 'rect' | 'ellipse'
  opacity: number
  rotation?: number
  x: number
  y: number
  width: number
  height: number
}

/** A circular zoomed-in callout (the lens box) of a spot of the image (sx, sy). */
export interface MagnifyAnnotation {
  id: string
  type: 'magnify'
  color: string
  strokeWidth: number
  zoom: number
  sx: number
  sy: number
  x: number
  y: number
  width: number
  height: number
}

export type Annotation = SpotlightAnnotation | MagnifyAnnotation | ArrowAnnotation | RectAnnotation | TextAnnotation | NumberAnnotation | BlurAnnotation | TextBoxAnnotation | DrawAnnotation | ImageAnnotation | ShapeAnnotation | HighlightAnnotation | StampAnnotation

export interface WindowInfo {
  id: number
  title: string
  app_name: string
  /** Only listed when recording (it gets restored when picked). */
  minimized?: boolean
}
