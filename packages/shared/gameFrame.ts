export function preserveGameFrame(canvas: HTMLCanvasElement) {
  // Keep the last composited WebGL frame readable while emulation is paused.
  const getContext = canvas.getContext.bind(canvas)
  canvas.getContext = ((type: string, options?: WebGLContextAttributes) => getContext(
    type, type === 'webgl' || type === 'webgl2' || type === 'experimental-webgl'
      ? { ...options, preserveDrawingBuffer: true }
      : options,
  )) as typeof canvas.getContext
}

export function copyGameFrame(canvas: HTMLCanvasElement, maxDimension = Infinity): HTMLCanvasElement | undefined {
  if (!canvas.width || !canvas.height) return
  const size = Math.max(canvas.width, canvas.height)
  const scale = Math.min(1, maxDimension / size)
  const frame = document.createElement('canvas')
  frame.width = Math.max(1, Math.round(canvas.width * scale))
  frame.height = Math.max(1, Math.round(canvas.height * scale))
  const context = frame.getContext('2d')
  if (!context) return
  context.imageSmoothingEnabled = false
  context.drawImage(canvas, 0, 0, frame.width, frame.height)
  if (context.getImageData(frame.width >> 1, frame.height >> 1, 1, 1).data[3]) return frame
}

export async function captureGameFrame(canvas: HTMLCanvasElement): Promise<Blob | undefined> {
  const frame = copyGameFrame(canvas, 512)
  if (frame) return await new Promise(resolve => frame.toBlob(blob => resolve(blob ?? undefined), 'image/jpeg', 0.9))
}
