/**
 * Regression tests for the uploader: validation at upload time, progress,
 * cancel / pause for single-request uploads, async hooks, rejected files.
 */
import { describe, expect, it, vi } from 'vitest'
import { createUploader } from '../../../src/core/uploader'
import { createUploadQueue } from '../../../src/core/queue'
import { validators } from '../../../src/validation/validators'
import type { UploadError } from '../../../src/types'
import { installFakeServer, sleep, textFile } from '../../helpers/fake-server'

describe('validation at upload time', () => {
  it('maxFiles does not reject the files that were accepted', async () => {
    const uploader = createUploader({ endpoint: '/up', maxFiles: 1 })
    const item = uploader.addFile(textFile('abc'))

    await uploader.upload(item.id)

    expect(item.error?.code).toBeUndefined()
    expect(item.status).toBe('completed')
  })

  it('custom validators never see the file itself (noDuplicates)', async () => {
    const uploader = createUploader({
      endpoint: '/up',
      validators: [validators.noDuplicates()],
    })
    const first = uploader.addFile(textFile('abc', 'same.txt'))
    const second = uploader.addFile(textFile('abc', 'same.txt'))

    await uploader.uploadAll()

    expect(first.status).toBe('completed')
    expect(second.status).toBe('error')
    expect(second.error?.code).toBe('VALIDATION_FAILED')
  })
})

describe('progress', () => {
  it('reports 100% only once the upload is complete', async () => {
    const uploader = createUploader({ endpoint: '/up' })
    const item = uploader.addFile(textFile('x'.repeat(1000)))
    const seen: Array<[number, string]> = []
    uploader.on('progress', (p) => seen.push([p.percentage, p.file.status]))

    await uploader.upload(item.id)

    expect(seen.length).toBeGreaterThan(0)
    expect(seen.every(([pct]) => pct >= 0 && pct <= 99)).toBe(true)
    expect(item.progress).toBe(100)
    expect(item.status).toBe('completed')
  })

  it('overall progress is 100% when all (zero-byte) files are completed', async () => {
    const uploader = createUploader({ endpoint: '/up' })
    uploader.addFile(new File([], 'empty.txt', { type: 'text/plain' }))
    await uploader.uploadAll()

    const progress = uploader.getProgress()
    expect(progress.percentage).toBe(100)
    expect(progress.remainingTime).toBe(0)
  })

  it('overall progress never exceeds 99% while a file is not completed', () => {
    const uploader = createUploader({ endpoint: '/up' })
    const item = uploader.addFile(textFile('abc'))
    ;(item as { uploadedBytes: number }).uploadedBytes = 10_000 // bogus value
    const progress = uploader.getProgress()
    expect(progress.uploadedBytes).toBe(3)
    expect(progress.percentage).toBe(99)
  })
})

describe('single-request (XHR) uploads', () => {
  it('cancel does not emit an error event', async () => {
    const uploader = createUploader({ endpoint: '/up' })
    const item = uploader.addFile(textFile('abc'))
    const errors: UploadError[] = []
    const cancelled = vi.fn()
    uploader.on('error', (_f, e) => errors.push(e))
    uploader.on('cancel', cancelled)

    const done = uploader.upload(item.id)
    await sleep(0)
    uploader.cancel(item.id)
    await done
    await sleep(30)

    expect(errors).toEqual([])
    expect(cancelled).toHaveBeenCalledTimes(1)
    expect(item.status).toBe('cancelled')
  })

  it('cancel does not change a completed file', async () => {
    const uploader = createUploader({ endpoint: '/up' })
    const item = uploader.addFile(textFile('abc'))
    await uploader.upload(item.id)
    uploader.cancel(item.id)
    expect(item.status).toBe('completed')
  })

  it('pause stops the request; resume restarts it and completes once', async () => {
    const uploader = createUploader({ endpoint: '/up' })
    const item = uploader.addFile(textFile('abc'))
    const complete = vi.fn()
    uploader.on('complete', complete)

    void uploader.upload(item.id)
    await sleep(0)
    uploader.pause(item.id)
    await sleep(40) // the mock XHR would have finished after 10ms

    expect(item.status).toBe('paused')
    expect(complete).not.toHaveBeenCalled()

    uploader.resume(item.id)
    await sleep(40)

    expect(item.status).toBe('completed')
    expect(complete).toHaveBeenCalledTimes(1)
  })

  it('an abort not initiated by the uploader ends as cancelled, not stuck uploading', async () => {
    const instances: XMLHttpRequest[] = []
    const OriginalXHR = globalThis.XMLHttpRequest
    globalThis.XMLHttpRequest = class extends OriginalXHR {
      constructor() {
        super()
        instances.push(this)
      }
    } as typeof XMLHttpRequest
    try {
      const uploader = createUploader({ endpoint: '/up' })
      const item = uploader.addFile(textFile('abc'))
      const cancelled = vi.fn()
      const errors = vi.fn()
      uploader.on('cancel', cancelled)
      uploader.on('error', errors)

      const done = uploader.upload(item.id)
      await sleep(0)
      instances[0]?.abort() // e.g. the browser aborting the request
      await done

      expect(item.status).toBe('cancelled')
      expect(cancelled).toHaveBeenCalledTimes(1)
      expect(errors).not.toHaveBeenCalled()
    } finally {
      globalThis.XMLHttpRequest = OriginalXHR
    }
  })

  it('a throwing endpoint function fails the file instead of leaving it uploading', async () => {
    const uploader = createUploader({
      endpoint: () => {
        throw new Error('no endpoint for this file')
      },
    })
    const item = uploader.addFile(textFile('abc'))
    const errors: UploadError[] = []
    uploader.on('error', (_f, e) => errors.push(e))

    await uploader.upload(item.id)

    expect(item.status).toBe('error')
    expect(errors[0]?.message).toBe('no endpoint for this file')
    expect(uploader.isUploading()).toBe(false)
  })
})

describe('allComplete', () => {
  it('fires when the last running upload fails', async () => {
    const server = installFakeServer({
      status: (req) => (req.url.endsWith('/bad') ? 500 : 200),
    })
    try {
      const uploader = createUploader({
        endpoint: (f) => (f.name === 'bad.txt' ? '/bad' : '/up'),
        chunked: true,
        retryChunks: 0,
      })
      const allComplete = vi.fn()
      uploader.on('allComplete', allComplete)
      uploader.addFile(textFile('a', 'good.txt'))
      uploader.addFile(textFile('b', 'bad.txt'))

      await uploader.uploadAll()

      expect(allComplete).toHaveBeenCalledTimes(1)
      expect(allComplete.mock.calls[0]?.[0]).toHaveLength(1)
    } finally {
      server.restore()
    }
  })
})

describe('async transformFile / onAdd', () => {
  it('uploads the transformed file and updates name/size', async () => {
    const server = installFakeServer()
    try {
      const uploader = createUploader({
        endpoint: '/up',
        chunked: true,
        transformFile: async (file) => {
          await sleep(5)
          return new File(['transformed!'], `small-${file.name}`, { type: file.type })
        },
      })
      const item = uploader.addFile(textFile('original content that is longer'))

      await uploader.upload(item.id)

      expect(item.name).toBe('small-file.txt')
      expect(item.size).toBe(12)
      expect(server.chunkRequests()[0]?.bytes).toBe(12)
      expect(item.status).toBe('completed')
    } finally {
      server.restore()
    }
  })

  it('reports a failing async transform instead of swallowing it', async () => {
    const uploader = createUploader({
      endpoint: '/up',
      transformFile: () => Promise.reject(new Error('compression failed')),
    })
    const errors: string[] = []
    uploader.on('error', (_f, e) => errors.push(e.message))
    const item = uploader.addFile(textFile('abc'))

    await uploader.upload(item.id)

    expect(errors).toEqual(['compression failed'])
    expect(item.status).toBe('error')
  })

  it('removes a file when an async onAdd resolves to false', async () => {
    const onReject = vi.fn()
    const uploader = createUploader({
      endpoint: '/up',
      onAdd: () => Promise.resolve(false),
      onReject,
    })
    const item = uploader.addFile(textFile('abc'))
    await sleep(0)

    expect(uploader.getFile(item.id)).toBeUndefined()
    expect(onReject).toHaveBeenCalledTimes(1)
  })
})

describe('rejected files are reported', () => {
  it('addFiles emits reject for skipped files', () => {
    const onReject = vi.fn()
    const uploader = createUploader({ endpoint: '/up', maxFileSize: 5, onReject })
    const rejected: string[] = []
    uploader.on('reject', (file, error) => rejected.push(`${file.name}:${error.code}`))

    const items = uploader.addFiles([textFile('ok', 'a.txt'), textFile('too large', 'b.txt')])

    expect(items).toHaveLength(1)
    expect(rejected).toEqual(['b.txt:FILE_TOO_LARGE'])
    expect(onReject).toHaveBeenCalledTimes(1)
  })

  it('blockedTypes reports the blocked type in the message', () => {
    const uploader = createUploader({ endpoint: '/up', blockedTypes: ['.exe'] })
    expect(() =>
      uploader.addFile(new File(['MZ'], 'setup.EXE', { type: '' }))
    ).toThrow(/blocked type/)
  })
})

describe('config validation', () => {
  it('rejects NaN and fractional values that would hang chunking', () => {
    expect(() => createUploader({ endpoint: '/up', chunkSize: NaN })).toThrow(/chunkSize/)
    expect(() => createUploader({ endpoint: '/up', parallelChunks: 0.5 })).toThrow(/parallelChunks/)
    expect(() => createUploader({ endpoint: '/up', maxFileSize: NaN })).toThrow(/maxFileSize/)
    expect(() => createUploader({ endpoint: '/up', retryChunks: -1 })).toThrow(/retryChunks/)
  })

  it('setConfig validates the update and keeps the old config on error', () => {
    const uploader = createUploader({ endpoint: '/up', chunkSize: 10 })
    expect(() => uploader.setConfig({ chunkSize: 0 })).toThrow(/chunkSize/)
    expect(uploader.getConfig().chunkSize).toBe(10)
  })
})

describe('upload queue', () => {
  it('runs up to `concurrent` uploads in parallel', async () => {
    const server = installFakeServer({ delay: 30 })
    try {
      const queue = createUploadQueue({ endpoint: '/up', chunked: true, concurrent: 3 })
      for (let i = 0; i < 6; i++) queue.add(textFile('abc', `q${i}.txt`))
      const complete = new Promise<unknown[]>((resolve) => queue.on('complete', resolve))

      queue.start()
      const files = await complete

      expect(files).toHaveLength(6)
      expect(server.maxActive).toBe(3)
      expect(queue.getCompleted()).toHaveLength(6)
    } finally {
      server.restore()
    }
  })

  it('does not retry validation failures or report cancelled files as completed', async () => {
    const queue = createUploadQueue({
      endpoint: '/up',
      retries: 2,
      retryDelay: 1,
      validators: [
        {
          name: 'never',
          validate: () => {
            throw new Error('nope')
          },
        },
      ],
    })
    const fileError = vi.fn()
    const fileComplete = vi.fn()
    queue.on('fileError', fileError)
    queue.on('fileComplete', fileComplete)
    queue.add(textFile('abc'))
    const complete = new Promise((resolve) => queue.on('complete', resolve))

    queue.start()
    await complete

    expect(fileError).toHaveBeenCalledTimes(1)
    expect(fileComplete).not.toHaveBeenCalled()
  })
})
