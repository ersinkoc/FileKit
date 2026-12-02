import type {
  FileItem,
  OverallProgress,
  QueueConfig,
  QueueEvent,
  QueueEventHandler,
  QueueEventMap,
  UploadError,
  UploadQueue,
} from '../types'
import { EventEmitter } from './events'
import { mergeConfig, DEFAULT_QUEUE_CONFIG } from './config'
import { createUploader } from './uploader'
import { isRetryable, withRetry } from '../upload/retry'

/**
 * Create an upload queue with concurrency control
 */
export function createUploadQueue(userConfig: QueueConfig): UploadQueue {
  const config = mergeConfig(userConfig, DEFAULT_QUEUE_CONFIG as QueueConfig)

  const emitter = new EventEmitter<QueueEventMap>()
  // The queue decides when files start uploading
  const uploader = createUploader({ ...config, autoUpload: false })

  const pending: string[] = []
  const active = new Set<string>()
  const completed: string[] = []
  const failed: string[] = []

  let running = false
  let paused = false

  const concurrent = Math.max(1, Math.floor(config.concurrent ?? 3) || 1)
  const retries = config.retries ?? 3
  const retryDelay = config.retryDelay ?? 1000

  /** Error codes that a retry cannot fix */
  const NON_RETRYABLE = new Set([
    'FILE_TOO_LARGE',
    'FILE_TOO_SMALL',
    'INVALID_TYPE',
    'INVALID_DIMENSIONS',
    'VALIDATION_FAILED',
    'MAX_FILES_EXCEEDED',
    'CANCELLED',
  ])

  /** Aborts pending retry backoff timers on clear()/destroy() */
  let retryController = new AbortController()

  type Outcome = 'completed' | 'cancelled' | 'removed'

  /**
   * Upload a file once and wait until it settles (complete / error / cancel /
   * remove). A paused file keeps its concurrency slot until it settles.
   */
  function uploadOnce(fileId: string): Promise<Outcome> {
    return new Promise<Outcome>((resolve, reject) => {
      const unsubscribers: Array<() => void> = []
      const done = (fn: () => void) => {
        unsubscribers.forEach((unsub) => unsub())
        fn()
      }
      const mine = (file: FileItem) => file.id === fileId

      unsubscribers.push(
        uploader.on('complete', (file) => {
          if (mine(file)) done(() => resolve('completed'))
        }),
        uploader.on('error', (file, error) => {
          if (mine(file)) done(() => reject(error))
        }),
        uploader.on('cancel', (file) => {
          if (mine(file)) done(() => resolve('cancelled'))
        }),
        uploader.on('remove', (file) => {
          if (mine(file)) done(() => resolve('removed'))
        })
      )

      const file = uploader.getFile(fileId)
      if (!file) {
        done(() => resolve('removed'))
        return
      }
      if (file.status === 'completed') {
        done(() => resolve('completed'))
        return
      }

      uploader.upload(fileId).catch((error: unknown) => {
        done(() => reject(error))
      })
    })
  }

  /**
   * Upload one file with retries, then record the outcome
   */
  async function runFile(fileId: string): Promise<void> {
    const file = uploader.getFile(fileId)
    if (!file) return

    emitter.emit('fileStart', file)

    try {
      const outcome = await withRetry(() => uploadOnce(fileId), {
        maxRetries: retries,
        delay: retryDelay,
        signal: retryController.signal,
        shouldRetry: (error) => {
          const code = (error as Partial<UploadError> | undefined)?.code
          // Same rule as chunk retries: a permanent 4xx answer will not change
          return !(code && NON_RETRYABLE.has(code)) && isRetryable(error)
        },
      })

      const settledFile = uploader.getFile(fileId)
      if (outcome === 'completed' && settledFile) {
        completed.push(fileId)
        emitter.emit('fileComplete', settledFile, settledFile.response)
      }
    } catch (error) {
      const failedFile = uploader.getFile(fileId)
      if (failedFile && failedFile.status === 'error') {
        failed.push(fileId)
        emitter.emit('fileError', failedFile, failedFile.error ?? (error as UploadError))
      }
    }
  }

  /**
   * Start uploads until `concurrent` files are active
   */
  function processQueue(): void {
    while (running && !paused && pending.length > 0 && active.size < concurrent) {
      const fileId = pending.shift()
      if (!fileId || !uploader.getFile(fileId)) continue

      active.add(fileId)
      void runFile(fileId).finally(() => {
        if (!active.delete(fileId)) return // cleared meanwhile
        emitter.emit('progress', getProgress())
        processQueue()
      })
    }

    // Check if complete
    if (running && pending.length === 0 && active.size === 0) {
      running = false
      const allFiles = uploader
        .getFiles()
        .filter((f) => f.status === 'completed' || f.status === 'error')
      emitter.emit('complete', allFiles)
    }
  }

  /**
   * Add a single file
   */
  function add(file: File): FileItem {
    const item = uploader.addFile(file)
    pending.push(item.id)

    if (config.autoStart) {
      if (running) processQueue()
      else start()
    }

    return item
  }

  /**
   * Add multiple files
   */
  function addMany(files: File[] | FileList): FileItem[] {
    const items = uploader.addFiles(files)

    for (const item of items) {
      pending.push(item.id)
    }

    if (config.autoStart && items.length > 0) {
      if (running) processQueue()
      else start()
    }

    return items
  }

  /**
   * Start the queue
   */
  function start(): void {
    if (running) return

    running = true
    paused = false
    emitter.emit('start')
    processQueue()
  }

  /**
   * Pause the queue
   */
  function pause(): void {
    if (!running || paused) return

    paused = true

    // Pause active uploads
    for (const fileId of active) {
      uploader.pause(fileId)
    }

    emitter.emit('pause')
  }

  /**
   * Resume the queue
   */
  function resume(): void {
    if (!paused) return

    paused = false

    // Resume active uploads
    for (const fileId of active) {
      uploader.resume(fileId)
    }

    emitter.emit('resume')
    processQueue()
  }

  /**
   * Clear the queue
   */
  function clear(): void {
    // Stop pending retries and cancel active uploads
    retryController.abort()
    retryController = new AbortController()
    const activeIds = Array.from(active)
    active.clear()
    pending.length = 0
    for (const fileId of activeIds) {
      uploader.cancel(fileId)
    }

    completed.length = 0
    failed.length = 0
    running = false
    paused = false

    uploader.removeAll()
  }

  /**
   * Get all files in queue
   */
  function getQueue(): FileItem[] {
    return uploader.getFiles()
  }

  /**
   * Get pending files
   */
  function getPending(): FileItem[] {
    return pending
      .map((id) => uploader.getFile(id))
      .filter((f): f is FileItem => f !== undefined)
  }

  /**
   * Get completed files
   */
  function getCompleted(): FileItem[] {
    return completed
      .map((id) => uploader.getFile(id))
      .filter((f): f is FileItem => f !== undefined)
  }

  /**
   * Get failed files
   */
  function getFailed(): FileItem[] {
    return failed
      .map((id) => uploader.getFile(id))
      .filter((f): f is FileItem => f !== undefined)
  }

  /**
   * Check if queue is running
   */
  function isRunning(): boolean {
    return running && !paused
  }

  /**
   * Check if queue is paused
   */
  function isPaused(): boolean {
    return paused
  }

  /**
   * Get overall progress
   */
  function getProgress(): OverallProgress {
    return uploader.getProgress()
  }

  /**
   * Subscribe to event
   */
  function on<E extends QueueEvent>(
    event: E,
    handler: QueueEventHandler<E>
  ): () => void {
    return emitter.on(event, handler)
  }

  /**
   * Unsubscribe from event
   */
  function off<E extends QueueEvent>(event: E, handler: QueueEventHandler<E>): void {
    emitter.off(event, handler)
  }

  /**
   * Cleanup
   */
  function destroy(): void {
    clear()
    emitter.removeAllListeners()
    uploader.destroy()
  }

  return {
    add,
    addMany,
    start,
    pause,
    resume,
    clear,
    getQueue,
    getPending,
    getCompleted,
    getFailed,
    isRunning,
    isPaused,
    getProgress,
    on,
    off,
    destroy,
  }
}
