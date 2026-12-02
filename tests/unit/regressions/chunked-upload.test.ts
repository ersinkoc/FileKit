/**
 * Regression tests for chunked uploads (zero-byte files, cancel, pause/resume,
 * resumable state, retries, wire format).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createUploader } from '../../../src/core/uploader'
import { createUploadQueue } from '../../../src/core/queue'
import type { UploadError } from '../../../src/types'
import { installFakeServer, sleep, textFile } from '../../helpers/fake-server'

let server: ReturnType<typeof installFakeServer>

afterEach(() => {
  server?.restore()
})

describe('chunked upload: zero-byte files', () => {
  beforeEach(() => {
    server = installFakeServer()
  })

  it('sends one empty chunk before the merge and finishes at 100%', async () => {
    const uploader = createUploader({ endpoint: '/up', chunked: true, chunkSize: 4 })
    const item = uploader.addFile(new File([], 'empty.txt', { type: 'text/plain' }))
    const percentages: number[] = []
    uploader.on('progress', (p) => percentages.push(p.percentage))

    await uploader.upload(item.id)

    const chunks = server.chunkRequests()
    expect(chunks).toHaveLength(1)
    expect(chunks[0]).toMatchObject({ chunkIndex: 0, chunkOffset: 0, bytes: 0 })
    expect(server.requests.at(-1)?.kind).toBe('merge')
    expect(item.status).toBe('completed')
    expect(item.progress).toBe(100)
    expect(percentages.every((p) => Number.isFinite(p))).toBe(true)
  })
})

describe('chunked upload: last chunk and offsets', () => {
  beforeEach(() => {
    server = installFakeServer()
  })

  it('sends every byte exactly once with correct offsets', async () => {
    const uploader = createUploader({
      endpoint: '/up',
      chunked: true,
      chunkSize: 4,
      parallelChunks: 3,
    })
    const item = uploader.addFile(textFile('0123456789')) // 4 + 4 + 2
    await uploader.upload(item.id)

    const chunks = server.chunkRequests().sort((a, b) => (a.chunkIndex ?? 0) - (b.chunkIndex ?? 0))
    expect(chunks.map((c) => [c.chunkIndex, c.chunkOffset, c.bytes])).toEqual([
      [0, 0, 4],
      [1, 4, 4],
      [2, 8, 2],
    ])
    expect(item.uploadedBytes).toBe(10)
  })

  it('honours parallelChunks as a concurrency limit', async () => {
    const uploader = createUploader({
      endpoint: '/up',
      chunked: true,
      chunkSize: 1,
      parallelChunks: 2,
    })
    const item = uploader.addFile(textFile('abcdef'))
    await uploader.upload(item.id)

    expect(server.chunkRequests()).toHaveLength(6)
    expect(server.maxActive).toBe(2)
  })

  it('uses fieldName for the chunk data', async () => {
    const uploader = createUploader({ endpoint: '/up', chunked: true, fieldName: 'upload' })
    const item = uploader.addFile(textFile('abc'))
    await uploader.upload(item.id)

    expect(server.chunkRequests()[0]?.field).toBe('upload')
  })
})

describe('chunked upload: cancel', () => {
  beforeEach(() => {
    server = installFakeServer({ delay: 50 })
  })

  it('aborts in-flight requests and does not report an error', async () => {
    const uploader = createUploader({ endpoint: '/up', chunked: true, chunkSize: 2 })
    const item = uploader.addFile(textFile('abcdefgh'))
    const events: string[] = []
    uploader.on('error', (_f, e) => events.push(`error:${e.code}`))
    uploader.on('cancel', () => events.push('cancel'))
    uploader.on('progress', () => events.push('progress'))

    const done = uploader.upload(item.id)
    await sleep(15)
    const sentBeforeCancel = server.requests.length
    uploader.cancel(item.id)
    await done
    await sleep(120)

    expect(events).toEqual(['cancel'])
    expect(item.status).toBe('cancelled')
    expect(server.requests.length).toBe(sentBeforeCancel)
    expect(server.requests.every((r) => r.aborted)).toBe(true)
  })

  it('removeFile during upload aborts silently', async () => {
    const uploader = createUploader({ endpoint: '/up', chunked: true, chunkSize: 2 })
    const item = uploader.addFile(textFile('abcdefgh'))
    const errors: UploadError[] = []
    uploader.on('error', (_f, e) => errors.push(e))

    const done = uploader.upload(item.id)
    await sleep(15)
    uploader.removeFile(item.id)
    await done

    expect(errors).toEqual([])
    expect(server.requests.every((r) => r.aborted)).toBe(true)
  })
})

describe('chunked upload: pause / resume', () => {
  beforeEach(() => {
    server = installFakeServer({ delay: 40 })
  })

  it('never uploads a chunk twice and progress stays within 0-100', async () => {
    const uploader = createUploader({ endpoint: '/up', chunked: true, chunkSize: 2 })
    const item = uploader.addFile(textFile('abcdefgh'))
    const percentages: number[] = []
    const lifecycle: string[] = []
    uploader.on('progress', (p) => percentages.push(p.percentage))
    uploader.on('pause', () => lifecycle.push('pause'))
    uploader.on('resume', () => lifecycle.push('resume'))
    const completed = new Promise((resolve) => uploader.on('complete', resolve))

    void uploader.upload(item.id)
    await sleep(10)
    uploader.pause(item.id)
    uploader.resume(item.id)
    await completed

    const indexes = server.chunkRequests().map((r) => r.chunkIndex)
    expect(indexes.sort()).toEqual([0, 1, 2, 3])
    expect(lifecycle).toEqual(['pause', 'resume'])
    expect(Math.max(...percentages)).toBeLessThanOrEqual(99)
    expect(percentages).toEqual([...percentages].sort((a, b) => a - b))
    expect(item.progress).toBe(100)
    expect(item.uploadedBytes).toBe(8)
  })

  it('upload() on a paused file resumes instead of starting a second upload', async () => {
    const uploader = createUploader({ endpoint: '/up', chunked: true, chunkSize: 2 })
    const item = uploader.addFile(textFile('abcdefgh'))
    const completed = new Promise((resolve) => uploader.on('complete', resolve))

    void uploader.upload(item.id)
    await sleep(10)
    uploader.pause(item.id)
    await sleep(60)
    void uploader.upload(item.id)
    await completed

    expect(
      server
        .chunkRequests()
        .map((r) => r.chunkIndex)
        .sort()
    ).toEqual([0, 1, 2, 3])
  })
})

describe('chunked upload: resumable state', () => {
  beforeEach(() => {
    server = installFakeServer()
  })

  const savedChunks = () =>
    [0, 1, 2, 3].map((index) => ({
      index,
      start: index * 2,
      end: index * 2 + 2,
      size: 2,
      uploaded: index < 2,
      retries: 0,
    }))

  it('only sends missing chunks, with the saved fileId and offsets', async () => {
    const uploader = createUploader({ endpoint: '/up', chunked: true, chunkSize: 2 })
    const item = uploader.addFile(textFile('abcdefgh'))

    uploader.resumeFromState(item.id, {
      fileId: 'session-1-id',
      fileName: 'file.txt',
      fileSize: 8,
      uploadedBytes: 4,
      chunks: savedChunks(),
      metadata: {},
    })
    expect(item.uploadedBytes).toBe(4)
    expect(item.progress).toBe(50)

    await uploader.upload(item.id)

    const chunks = server.chunkRequests()
    expect(chunks.map((c) => [c.chunkIndex, c.chunkOffset])).toEqual([
      [2, 4],
      [3, 6],
    ])
    expect(server.requests.every((r) => r.fileId === 'session-1-id')).toBe(true)
    expect(item.status).toBe('completed')
  })

  it('rejects state that does not describe the file', () => {
    const uploader = createUploader({ endpoint: '/up', chunked: true })
    const item = uploader.addFile(textFile('abcdefgh'))
    const base = { fileId: 'x', fileName: 'file.txt', uploadedBytes: 0, metadata: {} }

    expect(() => uploader.resumeFromState(item.id, { ...base, fileSize: 8, chunks: [] })).toThrow(
      /invalid chunk layout/
    )
    expect(() =>
      uploader.resumeFromState(item.id, { ...base, fileSize: 9, chunks: savedChunks() })
    ).toThrow(/does not match/)
    expect(Number.isNaN(item.progress)).toBe(false)
  })

  it('retry() after a failure only re-sends the failed chunks', async () => {
    server.restore()
    // chunk 2 fails on its first attempt only
    server = installFakeServer({
      status: (req, attempt) => (req.chunkIndex === 2 && attempt === 1 ? 500 : 200),
    })
    const uploader = createUploader({
      endpoint: '/up',
      chunked: true,
      chunkSize: 2,
      retryChunks: 0,
    })
    const item = uploader.addFile(textFile('abcdefgh'))

    await uploader.upload(item.id)
    expect(item.status).toBe('error')
    expect(item.error?.code).toBe('CHUNK_FAILED')
    expect(item.error?.statusCode).toBe(500)
    expect(server.requests.some((r) => r.kind === 'merge')).toBe(false)

    const completed = new Promise((resolve) => uploader.on('complete', resolve))
    uploader.retry(item.id)
    await completed

    expect(server.chunkRequests().map((r) => r.chunkIndex)).toEqual([0, 1, 2, 2, 3])
  })
})

describe('chunked upload: retry with backoff', () => {
  it('retries a transient failure and stops retrying when cancelled', async () => {
    vi.useFakeTimers()
    try {
      server = installFakeServer({ delay: 5, status: () => 503 })
      const uploader = createUploader({
        endpoint: '/up',
        chunked: true,
        chunkSize: 8,
        retryChunks: 3,
      })
      const item = uploader.addFile(textFile('abcdefgh'))

      const done = uploader.upload(item.id)
      await vi.advanceTimersByTimeAsync(50) // first attempt failed, now waiting for the 1s backoff
      expect(server.requests).toHaveLength(1)
      uploader.cancel(item.id)
      await done
      await vi.advanceTimersByTimeAsync(10_000) // well past every backoff step

      expect(server.requests).toHaveLength(1)
      expect(item.status).toBe('cancelled')
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('chunked upload: which failures are retried', () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  /** Chunk requests get `answer(n)` for the n-th attempt; returns the time of each attempt. */
  function stubChunks(answer: (attempt: number) => Response) {
    const times: number[] = []
    const start = Date.now()
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init: RequestInit) => {
        if (!(init.body instanceof FormData)) return new Response('{}', { status: 200 })
        times.push(Date.now() - start)
        return answer(times.length)
      })
    )
    return times
  }

  it('does not retry permanent 4xx answers', async () => {
    vi.useFakeTimers()
    const times = stubChunks(() => new Response('too big', { status: 413 }))
    const uploader = createUploader({
      endpoint: '/up',
      chunked: true,
      chunkSize: 8,
      retryChunks: 3,
    })
    const item = uploader.addFile(textFile('abcdefgh'))
    const errors: UploadError[] = []
    uploader.on('error', (_file, error) => errors.push(error))

    const done = uploader.upload(item.id)
    await vi.advanceTimersByTimeAsync(10_000)
    await done

    expect(times).toEqual([0])
    expect(errors).toHaveLength(1)
    expect(errors[0]?.statusCode).toBe(413)
  })

  it('createUploadQueue does not retry a whole file after a permanent 4xx', async () => {
    vi.useFakeTimers()
    const times = stubChunks(() => new Response('forbidden', { status: 403 }))
    const queue = createUploadQueue({
      endpoint: '/up',
      chunked: true,
      chunkSize: 8,
      retryChunks: 0,
      retries: 3,
      retryDelay: 100,
    })
    const failures: Array<number | undefined> = []
    queue.on('fileError', (_file, error) => failures.push(error.statusCode))
    queue.add(textFile('abcdefgh'))
    queue.start()
    await vi.advanceTimersByTimeAsync(5_000)
    queue.destroy()

    expect(times).toEqual([0])
    expect(failures).toEqual([403])
  })

  it('waits for Retry-After on 429 instead of the backoff', async () => {
    vi.useFakeTimers()
    const times = stubChunks((attempt) =>
      attempt === 1
        ? new Response('slow down', { status: 429, headers: { 'Retry-After': '5' } })
        : new Response('', { status: 200 })
    )
    const uploader = createUploader({
      endpoint: '/up',
      chunked: true,
      chunkSize: 8,
      retryChunks: 3,
    })
    const item = uploader.addFile(textFile('abcdefgh'))

    const done = uploader.upload(item.id)
    await vi.advanceTimersByTimeAsync(4_999)
    expect(times).toEqual([0])
    await vi.advanceTimersByTimeAsync(1)
    await done

    expect(times).toEqual([0, 5_000])
    expect(item.status).toBe('completed')
  })
})

describe('chunked upload: merge response', () => {
  it('accepts an empty merge response body', async () => {
    server = installFakeServer({ mergeBody: '' })
    const uploader = createUploader({ endpoint: '/up', chunked: true })
    const item = uploader.addFile(textFile('abc'))

    await uploader.upload(item.id)

    expect(item.status).toBe('completed')
    expect(item.response).toBeUndefined()
  })

  it('reports a failed merge as SERVER_ERROR with the status code', async () => {
    server = installFakeServer({
      mergeBody: '{"message":"disk full"}',
      status: (req) => (req.kind === 'merge' ? 507 : 200),
    })
    const uploader = createUploader({ endpoint: '/up', chunked: true })
    const item = uploader.addFile(textFile('abc'))

    await uploader.upload(item.id)

    expect(item.status).toBe('error')
    expect(item.error).toMatchObject({ code: 'SERVER_ERROR', statusCode: 507 })
    expect(item.error?.response).toEqual({ message: 'disk full' })
  })
})
