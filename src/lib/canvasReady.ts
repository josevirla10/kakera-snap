/**
 * Which tab's editor canvas is fully drawn (base image + raster elements loaded).
 * "Save all" switches through tabs and must wait for each one before exporting it.
 */
let readyTabId: string | null = null

export function setCanvasReady(tabId: string | null) {
  readyTabId = tabId
}

/** Resolves once the given tab's canvas is drawn (or after `timeoutMs`, to never hang). */
export function waitForCanvasReady(tabId: string, timeoutMs = 4000): Promise<void> {
  const start = performance.now()
  return new Promise((resolve) => {
    const tick = () => {
      if (readyTabId === tabId || performance.now() - start > timeoutMs) {
        // Two more frames so react-konva has painted the last state.
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
        return
      }
      requestAnimationFrame(tick)
    }
    tick()
  })
}
