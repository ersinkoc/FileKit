/**
 * Shared helpers of the real-browser suite (see vitest.config.browser.mts for
 * the commands and the /__test/ upload endpoints).
 */
import { commands } from 'vitest/browser'

export interface DragEntry {
  /** Relative path; a trailing `/` makes a folder. */
  path: string
  content?: string
}

export interface DragStep {
  type: 'dragEnter' | 'dragOver' | 'drop' | 'dragCancel'
  x: number
  y: number
}

export interface ChooserFile {
  name: string
  mimeType: string
  content: string
}

declare module 'vitest/browser' {
  interface BrowserCommands {
    dragFiles(entries: DragEntry[], steps: DragStep[]): Promise<void>
    dragContinue(steps: DragStep[]): Promise<void>
    cleanupFiles(): Promise<void>
    armFileChooser(files: ChooserFile[]): Promise<void>
    fileChooser(): Promise<{ count: number; multiple: boolean[]; accept: (string | null)[] }>
  }
}

export { commands }

/** Center of an element in test-frame client coordinates. */
export function center(element: Element): { x: number; y: number } {
  const box = element.getBoundingClientRect()
  return { x: Math.round(box.left + box.width / 2), y: Math.round(box.top + box.height / 2) }
}

/** A drag over `element` that ends in a drop. */
export function dropOn(element: Element): DragStep[] {
  const { x, y } = center(element)
  return [
    { type: 'dragEnter', x, y },
    { type: 'dragOver', x, y },
    { type: 'drop', x, y },
  ]
}

export const frames = (count = 2) =>
  new Promise<void>((resolve) => {
    const step = (left: number) =>
      left === 0 ? resolve() : requestAnimationFrame(() => step(left - 1))
    step(count)
  })

export interface ServerLog {
  requests: { path: string; chunkIndex?: number; outcome: 'ok' | 'failed' | 'aborted' }[]
  chunks: Record<string, number[]>
}

/** What the test server saw for requests sent with `?key=`. */
export async function serverLog(key: string): Promise<ServerLog> {
  const response = await fetch(`/__test/log?key=${encodeURIComponent(key)}`)
  return (await response.json()) as ServerLog
}

let keys = 0
/** A key that separates one test's server-side state from the others. */
export const uniqueKey = (name: string) => `${name}-${Date.now()}-${++keys}`

/**
 * Records `URL.createObjectURL` / `URL.revokeObjectURL` calls; `live()` lists
 * the object URLs created since `start()` that were not revoked.
 */
export function trackObjectURLs() {
  const created: string[] = []
  const revoked: string[] = []
  const nativeCreate = URL.createObjectURL.bind(URL)
  const nativeRevoke = URL.revokeObjectURL.bind(URL)
  URL.createObjectURL = (object: Blob | MediaSource) => {
    const url = nativeCreate(object)
    created.push(url)
    return url
  }
  URL.revokeObjectURL = (url: string) => {
    revoked.push(url)
    nativeRevoke(url)
  }
  return {
    created,
    revoked,
    live: () => created.filter((url) => !revoked.includes(url)),
    restore: () => {
      URL.createObjectURL = nativeCreate
      URL.revokeObjectURL = nativeRevoke
    },
  }
}

/** A real PNG of the given size, drawn on a canvas. */
export async function pngFile(width: number, height: number, name = 'image.png'): Promise<File> {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')!
  context.fillStyle = '#c00'
  context.fillRect(0, 0, width, height)
  context.fillStyle = '#00c'
  context.fillRect(0, 0, width / 2, height / 2)
  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (result) => (result ? resolve(result) : reject(new Error('no blob'))),
      'image/png'
    )
  )
  return new File([blob], name, { type: 'image/png' })
}

/** Decodes an image URL and returns its natural size. */
export function imageSize(src: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve({ width: image.naturalWidth, height: image.naturalHeight })
    image.onerror = () => reject(new Error(`cannot load ${src.slice(0, 40)}`))
    image.src = src
  })
}
