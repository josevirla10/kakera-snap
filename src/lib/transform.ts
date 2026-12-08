// Geometry for whole-image operations (resize, canvas size, beautify) that must
// carry the annotations along so they stay editable.
import type { Annotation } from '../types'

/** Moves an annotation by (dx, dy) in image pixels. */
export function translateAnnotation(ann: Annotation, dx: number, dy: number): Annotation {
  switch (ann.type) {
    case 'arrow':
      return {
        ...ann, x1: ann.x1 + dx, y1: ann.y1 + dy, x2: ann.x2 + dx, y2: ann.y2 + dy,
        ...(ann.cx !== undefined && ann.cy !== undefined ? { cx: ann.cx + dx, cy: ann.cy + dy } : {}),
      }
    case 'draw':
      return { ...ann, points: ann.points.map((v, i) => (i % 2 === 0 ? v + dx : v + dy)) }
    case 'magnify':
      return { ...ann, x: ann.x + dx, y: ann.y + dy, sx: ann.sx + dx, sy: ann.sy + dy }
    default:
      return { ...ann, x: ann.x + dx, y: ann.y + dy }
  }
}

/**
 * Scales an annotation's geometry by (sx, sy). Stroke widths and font sizes use
 * the geometric mean, so they keep their look relative to the image.
 */
export function scaleAnnotation(ann: Annotation, sx: number, sy: number): Annotation {
  const k = Math.sqrt(sx * sy)
  const box = <T extends { x: number; y: number; width: number; height: number }>(a: T): T =>
    ({ ...a, x: a.x * sx, y: a.y * sy, width: a.width * sx, height: a.height * sy })
  switch (ann.type) {
    case 'arrow':
      return {
        ...ann, x1: ann.x1 * sx, y1: ann.y1 * sy, x2: ann.x2 * sx, y2: ann.y2 * sy, strokeWidth: ann.strokeWidth * k,
        ...(ann.cx !== undefined && ann.cy !== undefined ? { cx: ann.cx * sx, cy: ann.cy * sy } : {}),
      }
    case 'draw':
      return { ...ann, points: ann.points.map((v, i) => (i % 2 === 0 ? v * sx : v * sy)), strokeWidth: ann.strokeWidth * k }
    case 'text':
      return {
        ...ann, x: ann.x * sx, y: ann.y * sy, fontSize: Math.max(6, Math.round(ann.fontSize * k)),
        outlineWidth: ann.outlineWidth !== undefined ? ann.outlineWidth * k : undefined,
      }
    case 'number':
      return { ...ann, x: ann.x * sx, y: ann.y * sy, radius: Math.max(6, (ann.radius ?? 16) * k) }
    case 'textbox':
      return {
        ...box(ann), strokeWidth: ann.strokeWidth * k, fontSize: Math.max(6, Math.round(ann.fontSize * k)),
        outlineWidth: ann.outlineWidth !== undefined ? ann.outlineWidth * k : undefined,
      }
    case 'rect':
    case 'shape':
      return { ...box(ann), strokeWidth: ann.strokeWidth * k }
    case 'magnify':
      return { ...box(ann), sx: ann.sx * sx, sy: ann.sy * sy, strokeWidth: ann.strokeWidth * k }
    default:
      return box(ann)
  }
}

/** Offset of the old image inside a new canvas, for a 3×3 anchor (0–2, 0–2). */
export function anchorOffset(oldW: number, oldH: number, newW: number, newH: number, col: number, row: number) {
  return { x: Math.round(((newW - oldW) * col) / 2), y: Math.round(((newH - oldH) * row) / 2) }
}
