// Kakera Snap project files (.ksnap): the image plus its annotations, still
// editable. The capture history stores entries in the same format.
import type { Annotation, ScreenshotData } from '../types'
import type { Tab } from '../store/editorStore'

export const PROJECT_EXTENSION = 'ksnap'

export interface KsnapProject {
  app: 'kakera-snap'
  version: 1
  captureType: Tab['captureType']
  title?: string
  screenshot: { dataUrl: string; width: number; height: number; capturedAt: string }
  annotations: Annotation[]
}

export function tabToProject(tab: Tab): string {
  const project: KsnapProject = {
    app: 'kakera-snap',
    version: 1,
    captureType: tab.captureType,
    title: tab.title,
    screenshot: {
      dataUrl: tab.screenshot.dataUrl,
      width: tab.screenshot.width,
      height: tab.screenshot.height,
      capturedAt: new Date(tab.screenshot.capturedAt).toISOString(),
    },
    annotations: tab.annotations,
  }
  return JSON.stringify(project)
}

/** Parses and sanity-checks a project; throws with a readable message if it isn't one. */
export function parseProject(json: string): { screenshot: ScreenshotData; annotations: Annotation[]; captureType: Tab['captureType']; title?: string } {
  let data: Partial<KsnapProject>
  try {
    data = JSON.parse(json)
  } catch {
    throw new Error('Not a Kakera Snap project')
  }
  const s = data.screenshot
  if (data.app !== 'kakera-snap' || !s || typeof s.dataUrl !== 'string' || !Array.isArray(data.annotations)) {
    throw new Error('Not a Kakera Snap project')
  }
  return {
    screenshot: { dataUrl: s.dataUrl, width: s.width, height: s.height, capturedAt: new Date(s.capturedAt) },
    annotations: data.annotations,
    captureType: data.captureType ?? 'file',
    title: data.title,
  }
}

/** Small JPEG preview for the history gallery. */
export async function makeThumbnail(dataUrl: string, maxSide = 360): Promise<string> {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const i = new Image()
    i.onload = () => resolve(i)
    i.onerror = reject
    i.src = dataUrl
  })
  const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(img.naturalWidth * scale))
  canvas.height = Math.max(1, Math.round(img.naturalHeight * scale))
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#ffffff'  // JPEG has no alpha
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
  return canvas.toDataURL('image/jpeg', 0.8)
}
