import type {
  ChunkInfo,
  ChunkedUploadCallbacks,
  ChunkedUploadHandle,
  FileItem,
  UploaderConfig,
  UploadError,
} from '../types'
import {
  createChunkFailedError,
  createCancelledError,
  createNetworkError,
  createServerError,
  createTimeoutError,
  createUnknownError,
} from '../errors'
import { isRetryable, withRetry } from './retry'

/**
 * Default chunk size (1MB)
 */
const DEFAULT_CHUNK_SIZE = 1024 * 1024

/**
 * Base delay (ms) for the exponential backoff between chunk retries
 */
const RETRY_BASE_DELAY = 1000

/**
 * Normalize a chunk size to a positive integer number of bytes.
 * Throws for values that would make chunking impossible (0, negative, NaN, Infinity).
 */
export function normalizeChunkSize(chunkSize: number | undefined): number {
  const size = chunkSize ?? DEFAULT_CHUNK_SIZE
  if (!(size >= 1) || !Number.isFinite(size)) {
    throw new RangeError(`chunkSize must be a positive finite number, got ${String(chunkSize)}`)
  }
  return Math.floor(size)
}

/**
 * Create chunk info array for a file.
 *
 * Only offsets are computed here; file data is sliced lazily per request, so
 * large files are never read into memory as a whole. A zero-byte file yields a
 * single empty chunk so the server still receives one request for it.
 */
export function createChunks(fileSize: number, chunkSize: number): ChunkInfo[] {
  const size = normalizeChunkSize(chunkSize)
  const total = Math.max(0, Math.floor(fileSize))
  const chunks: ChunkInfo[] = []

  if (total === 0) {
    return [{ index: 0, start: 0, end: 0, size: 0, uploaded: false, retries: 0 }]
  }

  let start = 0
  let index = 0

  while (start < total) {
    const end = Math.min(start + size, total)
    chunks.push({
      index,
      start,
      end,
      size: end - start,
      uploaded: false,
      retries: 0,
    })
    start = end
    index++
  }

  return chunks
}

/**
 * Check that a chunk list describes the whole file contiguously
 * (index order, no gaps or overlaps, last chunk ends at `fileSize`).
 */
export function isValidChunkLayout(chunks: unknown, fileSize: number): chunks is ChunkInfo[] {
  if (!Array.isArray(chunks) || chunks.length === 0) {
    return false
  }

  let expectedStart = 0
  for (let i = 0; i < chunks.length; i++) {
    const chunk = chunks[i] as Partial<ChunkInfo> | null
    if (
      !chunk ||
      chunk.index !== i ||
      chunk.start !== expectedStart ||
      typeof chunk.end !== 'number' ||
      !Number.isInteger(chunk.end) ||
      chunk.end < chunk.start ||
      chunk.size !== chunk.end - chunk.start
    ) {
      return false
    }
    expectedStart = chunk.end
  }

  return expectedStart === fileSize
}

/**
 * Sum of the sizes of all chunks that were uploaded successfully
 */
export function getUploadedChunkBytes(chunks: ChunkInfo[] | undefined): number {
  return (chunks ?? []).reduce((sum, c) => (c.uploaded ? sum + c.size : sum), 0)
}

function resolveHeaders(file: FileItem, config: UploaderConfig): Record<string, string> {
  return typeof config.headers === 'function' ? config.headers(file) : { ...(config.headers ?? {}) }
}

function resolveUrl(
  endpoint: UploaderConfig['endpoint'] | undefined,
  config: UploaderConfig,
  file: FileItem
): string {
  const target = endpoint ?? config.endpoint
  return typeof target === 'function' ? target(file) : target
}

class RequestTimeoutError extends Error {}

/** Retry-After (ms) sent with a 429/503 chunk response */
const retryAfterOf = new WeakMap<object, number>()

/** Parse a Retry-After header (delta-seconds or HTTP date) to milliseconds */
function parseRetryAfter(value: string | null): number | undefined {
  const text = value?.trim()
  if (!text) return undefined
  if (/^\d+$/.test(text)) return Number(text) * 1000
  const date = Date.parse(text)
  return Number.isNaN(date) ? undefined : Math.max(0, date - Date.now())
}


/**
 * Perform a fetch that can be cancelled through `signal` and that honours
 * `config.timeout` (0 = no timeout).
 */
async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  signal: AbortSignal,
  timeout: number | undefined
): Promise<Response> {
  const controller = new AbortController()
  let timedOut = false
  const onAbort = () => controller.abort()
  signal.addEventListener('abort', onAbort)
  if (signal.aborted) controller.abort()

  let timer: ReturnType<typeof setTimeout> | undefined
  if (timeout && timeout > 0) {
    timer = setTimeout(() => {
      timedOut = true
      controller.abort()
    }, timeout)
  }

  try {
    return await fetch(url, { ...init, signal: controller.signal })
  } catch (error) {
    if (timedOut) {
      throw new RequestTimeoutError(`Request timed out after ${timeout}ms`)
    }
    throw error
  } finally {
    if (timer !== undefined) clearTimeout(timer)
    signal.removeEventListener('abort', onAbort)
  }
}

async function readResponse(response: Response): Promise<unknown> {
  const text = await response.text()
  if (!text) return undefined
  try {
    return JSON.parse(text) as unknown
  } catch {
    return text
  }
}

/**
 * Upload a single chunk
 */
async function uploadChunk(
  file: FileItem,
  chunk: ChunkInfo,
  config: UploaderConfig,
  uploadId: string,
  signal: AbortSignal
): Promise<void> {
  // Slice lazily: only this chunk's bytes are referenced by the request
  const blob = file.file.slice(chunk.start, chunk.end)

  const formData = new FormData()
  formData.append(config.fieldName ?? 'file', blob, file.name)
  formData.append('chunkIndex', String(chunk.index))
  formData.append('totalChunks', String(file.totalChunks ?? 1))
  formData.append('chunkOffset', String(chunk.start))
  formData.append('fileId', uploadId)
  formData.append('fileName', file.name)
  formData.append('fileSize', String(file.size))

  const url = resolveUrl(config.chunkEndpoint, config, file)
  const body = config.transformRequest ? config.transformRequest(formData, file) : formData

  const response = await fetchWithTimeout(
    url,
    {
      method: config.method ?? 'POST',
      body,
      headers: resolveHeaders(file, config),
      credentials: config.withCredentials ? 'include' : 'same-origin',
    },
    signal,
    config.timeout
  )

  if (!response.ok) {
    const payload = await readResponse(response).catch(() => undefined)
    const error = createServerError(response.status, payload, file)
    // Readable cross-origin only when the server exposes it (Access-Control-Expose-Headers)
    const retryAfter =
      response.status === 429 || response.status === 503
        ? parseRetryAfter(response.headers.get('Retry-After'))
        : undefined
    if (retryAfter !== undefined) retryAfterOf.set(error, retryAfter)
    throw error
  }
}

/**
 * Merge uploaded chunks on the server
 */
async function mergeChunks(
  file: FileItem,
  config: UploaderConfig,
  uploadId: string,
  signal: AbortSignal
): Promise<unknown> {
  const url = resolveUrl(config.mergeEndpoint, config, file)

  const response = await fetchWithTimeout(
    url,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...resolveHeaders(file, config),
      },
      body: JSON.stringify({
        fileId: uploadId,
        fileName: file.name,
        totalChunks: file.totalChunks,
        fileSize: file.size,
        metadata: file.metadata,
      }),
      credentials: config.withCredentials ? 'include' : 'same-origin',
    },
    signal,
    config.timeout
  )

  const payload = await readResponse(response)

  if (!response.ok) {
    throw createServerError(response.status, payload, file)
  }

  return payload
}

function toUploadError(error: unknown, file: FileItem): UploadError {
  if (error instanceof RequestTimeoutError) {
    return createTimeoutError(file)
  }
  if (error instanceof Error && typeof (error as Partial<UploadError>).code === 'string') {
    return error as UploadError
  }
  if (error instanceof TypeError) {
    // fetch() rejects with a TypeError on network failures (DNS, CORS, offline)
    return createNetworkError(file)
  }
  return createUnknownError(error, file)
}

export interface ChunkedUploadOptions {
  /**
   * Identifier sent to the server as `fileId`. Defaults to `file.id`; set it
   * to the id of a previous session to resume a server-side upload.
   */
  uploadId?: string
}

/**
 * Upload a file in chunks with parallel upload support.
 *
 * - At most `parallelChunks` requests are in flight at any time.
 * - A chunk is never uploaded twice: chunks already uploaded (e.g. restored
 *   from a saved state) and chunks currently in flight are skipped.
 * - `pause()` lets in-flight chunks finish and starts no new ones;
 *   `resume()` continues with the remaining chunks.
 * - `abort()` cancels in-flight requests and pending retry timers and rejects
 *   the promise with a `CANCELLED` error (without calling `onError`).
 */
export function uploadChunked(
  file: FileItem,
  config: UploaderConfig,
  callbacks: ChunkedUploadCallbacks,
  options: ChunkedUploadOptions = {}
): ChunkedUploadHandle {
  const parallelChunks = Math.max(1, Math.floor(config.parallelChunks ?? 1) || 1)
  const retryChunks = Math.max(0, Math.floor(config.retryChunks ?? 3) || 0)
  const uploadId = options.uploadId ?? file.id

  // Initialize chunks if not already done (or if the layout does not match the file)
  if (!isValidChunkLayout(file.chunks, file.size)) {
    const chunks = createChunks(file.size, config.chunkSize ?? DEFAULT_CHUNK_SIZE)
    ;(file as { chunks: ChunkInfo[] }).chunks = chunks
    ;(file as { totalChunks: number }).totalChunks = chunks.length
  }
  const chunks = file.chunks as ChunkInfo[]
  ;(file as { totalChunks: number }).totalChunks = chunks.length

  const controller = new AbortController()
  const inFlight = new Set<number>()
  let aborted = false
  let paused = false
  let settled = false
  let merging = false
  let resolvePromise!: (value: unknown) => void
  let rejectPromise!: (error: Error) => void

  const promise = new Promise<unknown>((resolve, reject) => {
    resolvePromise = resolve
    rejectPromise = reject
  })

  const finish = (error?: UploadError, response?: unknown) => {
    if (settled) return
    settled = true
    if (error) {
      controller.abort()
      callbacks.onError?.(error)
      rejectPromise(error)
    } else {
      callbacks.onComplete?.(response)
      resolvePromise(response)
    }
  }

  const reportProgress = () => {
    const uploadedChunks = chunks.filter((c) => c.uploaded).length
    const uploadedBytes = getUploadedChunkBytes(chunks)
    ;(file as { currentChunk: number }).currentChunk = uploadedChunks
    ;(file as { uploadedBytes: number }).uploadedBytes = uploadedBytes
    callbacks.onProgress?.(uploadedBytes, file.size)
  }

  const nextChunk = (): ChunkInfo | undefined =>
    chunks.find((c) => !c.uploaded && !inFlight.has(c.index))

  const merge = async () => {
    if (merging || settled) return
    merging = true
    try {
      const response = await mergeChunks(file, config, uploadId, controller.signal)
      if (!aborted) finish(undefined, response)
    } catch (error) {
      if (!aborted) finish(toUploadError(error, file))
    }
  }

  const runChunk = async (chunk: ChunkInfo): Promise<void> => {
    inFlight.add(chunk.index)
    try {
      await withRetry(() => uploadChunk(file, chunk, config, uploadId, controller.signal), {
        maxRetries: retryChunks,
        delay: RETRY_BASE_DELAY,
        signal: controller.signal,
        shouldRetry: (error) => {
          if (aborted || !isRetryable(error)) return false
          chunk.retries++
          return true
        },
        retryDelay: (error) =>
          typeof error === 'object' && error !== null ? retryAfterOf.get(error) : undefined,
      })
      if (aborted || settled) return
      chunk.uploaded = true
      reportProgress()
      callbacks.onChunkComplete?.(chunk.index, chunks.length)
    } catch (error) {
      if (aborted || settled) return
      const chunkError = createChunkFailedError(chunk.index, chunks.length, file)
      const cause = toUploadError(error, file)
      chunkError.statusCode = cause.statusCode
      chunkError.response = cause.response
      chunkError.message += ` (${cause.code}: ${cause.message})`
      finish(chunkError)
    } finally {
      inFlight.delete(chunk.index)
    }
  }

  const pump = () => {
    if (aborted || settled) return

    while (!paused && inFlight.size < parallelChunks) {
      const chunk = nextChunk()
      if (!chunk) break
      void runChunk(chunk).then(pump)
    }

    if (!paused && inFlight.size === 0 && chunks.every((c) => c.uploaded)) {
      void merge()
    }
  }

  // Start upload (asynchronously, so callers can register the handle first)
  queueMicrotask(pump)

  return {
    abort: () => {
      if (aborted || settled) return
      aborted = true
      settled = true
      controller.abort()
      rejectPromise(createCancelledError(file))
    },
    pause: () => {
      if (paused || aborted || settled) return
      paused = true
      callbacks.onPause?.()
    },
    resume: () => {
      if (!paused || aborted || settled) return
      paused = false
      callbacks.onResume?.()
      pump()
    },
    promise,
  }
}
