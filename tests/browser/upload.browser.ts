/**
 * Real-browser upload checks (Chromium): the browser's own XMLHttpRequest and
 * fetch sending multipart bodies to a local server (vitest.config.browser.mts),
 * with real upload progress, aborts, timeouts and retries.
 * Run with `npm run test:browser`.
 */
import { afterEach, describe, expect, test } from 'vitest'
import { createUploader } from '../../src/index'
import type { FileItem, Uploader, UploaderConfig, UploadError } from '../../src/index'
import { serverLog, uniqueKey } from './helpers'

const uploaders: Uploader[] = []

afterEach(() => {
  uploaders.splice(0).forEach((uploader) => uploader.destroy())
})

function uploader(config: Partial<UploaderConfig> & Pick<UploaderConfig, 'endpoint'>) {
  const events: string[] = []
  const errors: UploadError[] = []
  const progress: { loaded: number; total: number; percentage: number }[] = []
  const instance = createUploader({ autoUpload: false, ...config })
  instance.on('start', () => events.push('start'))
  instance.on('complete', () => events.push('complete'))
  instance.on('cancel', () => events.push('cancel'))
  instance.on('error', (_file, error) => {
    events.push('error')
    errors.push(error)
  })
  instance.on('chunkComplete', (_file, index) => events.push(`chunk ${index}`))
  instance.on('progress', ({ loaded, total, percentage }) =>
    progress.push({ loaded, total, percentage })
  )
  uploaders.push(instance)
  return { instance, events, errors, progress }
}

const text = (content: string, name = 'file.txt', type = 'text/plain') =>
  new File([content], name, { type })

const waitForStatus = (item: FileItem, status: FileItem['status']) =>
  expect.poll(() => item.status, { timeout: 10000 }).toBe(status)

describe('single-request uploads (XMLHttpRequest)', () => {
  test('sends the file as multipart form data and parses the JSON answer', async () => {
    const key = uniqueKey('xhr')
    const { instance, events, progress } = uploader({
      endpoint: `/__test/upload?key=${key}`,
      fieldName: 'document',
      headers: { 'x-upload': 'yes' },
    })
    const item = instance.addFile(text('hello upload', 'hello.txt'))
    await instance.upload(item.id)
    expect(item.status).toBe('completed')
    expect(item.progress).toBe(100)
    expect(item.response).toEqual({
      fields: {
        document: { name: 'hello.txt', type: 'text/plain', size: 12, text: 'hello upload' },
      },
    })
    expect(events).toEqual(['start', 'complete'])
    for (const step of progress) expect(step.loaded).toBeLessThanOrEqual(step.total)
    expect((await serverLog(key)).requests).toEqual([{ path: 'upload', outcome: 'ok' }])
  })

  test('upload progress of a large file is monotonic and never passes the file size', async () => {
    const key = uniqueKey('progress')
    const { instance, progress } = uploader({ endpoint: `/__test/upload?key=${key}` })
    const size = 8 * 1024 * 1024
    const item = instance.addFile(new File([new Uint8Array(size)], 'big.bin'))
    await instance.upload(item.id)
    expect(item.status).toBe('completed')
    expect(progress.length).toBeGreaterThan(0)
    let last = 0
    for (const step of progress) {
      expect(step.total).toBe(size)
      expect(step.loaded).toBeLessThanOrEqual(size)
      expect(step.percentage).toBeGreaterThanOrEqual(last)
      expect(step.percentage).toBeLessThanOrEqual(99)
      last = step.percentage
    }
  })

  test('a server error is reported with its status and body; retry() sends the file again', async () => {
    const key = uniqueKey('retry')
    let status = 500
    const { instance, events, errors } = uploader({
      endpoint: () => `/__test/upload?key=${key}&status=${status}`,
    })
    const item = instance.addFile(text('again'))
    await instance.upload(item.id)
    expect(item.status).toBe('error')
    expect(errors[0]).toMatchObject({ code: 'SERVER_ERROR', statusCode: 500 })
    expect(errors[0]!.response).toMatchObject({ fields: { file: { text: 'again' } } })

    status = 200
    instance.retry(item.id)
    await waitForStatus(item, 'completed')
    expect(events).toEqual(['start', 'error', 'start', 'complete'])
    expect((await serverLog(key)).requests.map((request) => request.outcome)).toEqual([
      'failed',
      'ok',
    ])
  })

  test('cancel() aborts the request in flight: the server sees the connection close', async () => {
    const key = uniqueKey('abort')
    const { instance, events, errors } = uploader({
      endpoint: `/__test/upload?key=${key}&delay=60000`,
    })
    const item = instance.addFile(text('never stored'))
    const done = instance.upload(item.id)
    await expect.poll(() => item.status).toBe('uploading')
    // Let the body reach the server, which then holds the response.
    await new Promise((resolve) => setTimeout(resolve, 200))
    instance.cancel(item.id)
    await done
    expect(item.status).toBe('cancelled')
    expect(errors).toEqual([])
    expect(events).toEqual(['start', 'cancel'])
    await expect
      .poll(async () => (await serverLog(key)).requests)
      .toEqual([{ path: 'upload', outcome: 'aborted' }])
  })

  test('a timeout and a refused connection are TIMEOUT and NETWORK_ERROR', async () => {
    const key = uniqueKey('timeout')
    const slow = uploader({ endpoint: `/__test/upload?key=${key}&delay=5000`, timeout: 300 })
    const late = slow.instance.addFile(text('late'))
    await slow.instance.upload(late.id)
    expect(late.status).toBe('error')
    expect(slow.errors.map((error) => error.code)).toEqual(['TIMEOUT'])

    const refused = uploader({ endpoint: 'http://127.0.0.1:1/upload' })
    const lost = refused.instance.addFile(text('lost'))
    await refused.instance.upload(lost.id)
    expect(refused.errors.map((error) => error.code)).toEqual(['NETWORK_ERROR'])
  })
})

describe('chunked uploads (fetch)', () => {
  const chunked = (key: string, query = '', config: Partial<UploaderConfig> = {}) =>
    uploader({
      endpoint: `/__test/upload?key=${key}`,
      chunked: true,
      chunkSize: 4,
      chunkEndpoint: `/__test/chunk?key=${key}${query}`,
      mergeEndpoint: `/__test/merge?key=${key}`,
      ...config,
    })

  test('sends every chunk once (two in parallel) and merges them in order', async () => {
    const key = uniqueKey('chunks')
    const { instance, events, progress } = chunked(key, '', { parallelChunks: 2 })
    const item = instance.addFile(text('abcdefghijklmn'))
    await instance.upload(item.id)
    expect(item.status).toBe('completed')
    expect(item.response).toEqual({ size: 14, missing: [], text: 'abcdefghijklmn' })
    expect(events.filter((event) => event.startsWith('chunk')).sort()).toEqual([
      'chunk 0',
      'chunk 1',
      'chunk 2',
      'chunk 3',
    ])
    const log = await serverLog(key)
    expect(log.chunks[item.id]).toEqual([0, 1, 2, 3])
    expect(log.requests.filter((request) => request.path === 'chunk')).toHaveLength(4)
    expect(progress.at(-1)).toMatchObject({ loaded: 14, total: 14 })
  })

  test('a chunk answered with 503 (Retry-After: 0) is retried until it succeeds', async () => {
    const key = uniqueKey('retry-chunk')
    const { instance, errors } = chunked(key, '&fail=1:2:503', { retryChunks: 3 })
    const item = instance.addFile(text('abcdefghij'))
    await instance.upload(item.id)
    expect(errors).toEqual([])
    expect(item.response).toMatchObject({ text: 'abcdefghij' })
    const attempts = (await serverLog(key)).requests
      .filter((request) => request.chunkIndex === 1)
      .map((request) => request.outcome)
    expect(attempts).toEqual(['failed', 'failed', 'ok'])
  })

  test('a permanent chunk error fails at once; retry() re-sends only the missing chunks', async () => {
    const key = uniqueKey('resume')
    const { instance, errors, events } = chunked(key, '&fail=1:1:400', { retryChunks: 3 })
    const item = instance.addFile(text('abcdefghij'))
    await instance.upload(item.id)
    expect(item.status).toBe('error')
    expect(errors[0]).toMatchObject({ code: 'CHUNK_FAILED', statusCode: 400 })

    instance.retry(item.id)
    await waitForStatus(item, 'completed')
    expect(item.response).toMatchObject({ text: 'abcdefghij' })
    const chunkRequests = (await serverLog(key)).requests.filter(
      (request) => request.path === 'chunk'
    )
    // Chunk 0 went through the first time and is not sent again; chunk 2 was never started.
    expect(chunkRequests.map((request) => `${request.chunkIndex}:${request.outcome}`)).toEqual([
      '0:ok',
      '1:failed',
      '1:ok',
      '2:ok',
    ])
    expect(events.filter((event) => !event.startsWith('chunk'))).toEqual([
      'start',
      'error',
      'start',
      'complete',
    ])
  })

  test('cancel() aborts the chunk in flight and sends nothing more', async () => {
    const key = uniqueKey('chunk-abort')
    const { instance, events, errors } = chunked(key, '&slow=1:60000')
    const item = instance.addFile(text('abcdefghij'))
    const done = instance.upload(item.id)
    await expect
      .poll(async () => (await serverLog(key)).requests.map((request) => request.chunkIndex))
      .toEqual([0])
    // Chunk 1 is now held by the server.
    await new Promise((resolve) => setTimeout(resolve, 200))
    instance.cancel(item.id)
    await done
    expect(item.status).toBe('cancelled')
    expect(errors).toEqual([])
    expect(events).toEqual(['start', 'chunk 0', 'cancel'])
    await expect
      .poll(async () => (await serverLog(key)).requests)
      .toEqual([
        { path: 'chunk', chunkIndex: 0, outcome: 'ok' },
        { path: 'chunk', chunkIndex: 1, outcome: 'aborted' },
      ])
    // No chunk 2 and no merge, also after a while.
    await new Promise((resolve) => setTimeout(resolve, 300))
    expect((await serverLog(key)).requests).toHaveLength(2)
  })

  test('pause() lets the chunk in flight finish; resume() sends the rest', async () => {
    const key = uniqueKey('pause')
    const { instance, events } = chunked(key, '&slow=1:400')
    const item = instance.addFile(text('abcdefghij'))
    void instance.upload(item.id)
    await expect
      .poll(async () => (await serverLog(key)).requests.map((request) => request.chunkIndex))
      .toEqual([0])
    instance.pause(item.id)
    expect(item.status).toBe('paused')
    await expect.poll(() => events.includes('chunk 1'), { timeout: 5000 }).toBe(true)
    await new Promise((resolve) => setTimeout(resolve, 300))
    expect((await serverLog(key)).requests.map((request) => request.chunkIndex)).toEqual([0, 1])
    instance.resume(item.id)
    await waitForStatus(item, 'completed')
    expect(item.response).toMatchObject({ text: 'abcdefghij' })
  })

  test('a chunk that takes longer than timeout is reported as a timeout', async () => {
    const key = uniqueKey('chunk-timeout')
    const { instance, errors } = chunked(key, '&slow=0:5000', { timeout: 300, retryChunks: 0 })
    const item = instance.addFile(text('abcdefghij'))
    await instance.upload(item.id)
    expect(item.status).toBe('error')
    expect(errors[0]!.code).toBe('CHUNK_FAILED')
    expect(errors[0]!.message).toContain('TIMEOUT')
    await expect
      .poll(async () => (await serverLog(key)).requests.find((request) => request.chunkIndex === 0))
      .toMatchObject({ outcome: 'aborted' })
  })
})
