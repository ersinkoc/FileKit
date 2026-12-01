import { vi } from 'vitest'

export interface RecordedRequest {
  url: string
  kind: 'chunk' | 'merge'
  chunkIndex?: number
  chunkOffset?: number
  fileId?: string
  field?: string
  bytes?: number
  aborted: boolean
  signal?: AbortSignal | null
}

export interface FakeServerOptions {
  /** Response delay in ms (default 20) */
  delay?: number
  /** Status code per request (default 200) */
  status?: (req: RecordedRequest, attempt: number) => number
  /** Body of the merge response (default '{"ok":true}') */
  mergeBody?: string
}

/**
 * Replace global fetch with an in-memory server that records chunk/merge
 * requests, tracks concurrency and honours AbortSignal like a real fetch.
 */
export function installFakeServer(options: FakeServerOptions = {}) {
  const requests: RecordedRequest[] = []
  const attemptsPerChunk = new Map<number, number>()
  let active = 0
  let maxActive = 0
  const original = globalThis.fetch

  const fetchMock = vi.fn(async (input: unknown, init: RequestInit = {}) => {
    const body = init.body
    const req: RecordedRequest = {
      url: String(input),
      kind: 'merge',
      aborted: false,
      signal: init.signal,
    }

    if (body instanceof FormData) {
      req.kind = 'chunk'
      req.chunkIndex = Number(body.get('chunkIndex'))
      const offset = body.get('chunkOffset')
      if (offset !== null) req.chunkOffset = Number(offset)
      const fileId = body.get('fileId') as string | null
      req.fileId = String(fileId)
      for (const [key, value] of body.entries()) {
        if (typeof value !== 'string') {
          req.field = key
          req.bytes = value.size
        }
      }
    } else if (typeof body === 'string') {
      req.fileId = (JSON.parse(body) as { fileId?: string }).fileId
    }

    requests.push(req)
    const attempt = (attemptsPerChunk.get(req.chunkIndex ?? -1) ?? 0) + 1
    attemptsPerChunk.set(req.chunkIndex ?? -1, attempt)
    active++
    maxActive = Math.max(maxActive, active)

    try {
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(resolve, options.delay ?? 20)
        const signal = init.signal
        if (signal) {
          const onAbort = () => {
            clearTimeout(timer)
            req.aborted = true
            reject(Object.assign(new Error('The operation was aborted'), { name: 'AbortError' }))
          }
          if (signal.aborted) onAbort()
          else signal.addEventListener('abort', onAbort)
        }
      })
    } finally {
      active--
    }

    const status = options.status?.(req, attempt) ?? 200
    const text = req.kind === 'merge' ? (options.mergeBody ?? '{"ok":true}') : '{}'
    return new Response(text, { status })
  })

  globalThis.fetch = fetchMock

  return {
    requests,
    fetchMock,
    get active() {
      return active
    },
    get maxActive() {
      return maxActive
    },
    chunkRequests: () => requests.filter((r) => r.kind === 'chunk'),
    restore: () => {
      globalThis.fetch = original
    },
  }
}

export const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

export function textFile(content: string, name = 'file.txt', type = 'text/plain'): File {
  return new File([content], name, { type })
}
