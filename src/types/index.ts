export interface ScreenshotData {
  dataUrl: string
  width: number
  height: number
  capturedAt: Date
}

export type ToolType = 'move' | 'select' | 'crop' | 'arrow' | 'rect' | 'draw' | 'text' | 'textbox' | 'number' | 'blur' | 'zoom'

export interface ArrowAnnotation {
  id: string
  type: 'arrow'
  color: string
  strokeWidth: number
  x1: number
  y1: number
  x2: number
  y2: number
}

export interface RectAnnotation {
  id: string
  type: 'rect'
  color: string
  strokeWidth: number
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
}

export interface BlurAnnotation {
  id: string
  type: 'blur'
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
  fontSize: number
  fontFamily: string
  fontStyle: string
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
  x: number
  y: number
  width: number
  height: number
  imageData: string
}

export type Annotation = ArrowAnnotation | RectAnnotation | TextAnnotation | NumberAnnotation | BlurAnnotation | TextBoxAnnotation | DrawAnnotation | ImageAnnotation

export interface WindowInfo {
  id: number
  title: string
  app_name: string
}
