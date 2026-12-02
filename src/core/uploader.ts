import type {
  FileItem,
  FileStatus,
  OverallProgress,
  Uploader,
  UploaderConfig,
  UploaderEvent,
  UploaderEventHandler,
  UploaderEventMap,
  UploadError,
  UploadProgress,
  UploadState,
  XHRUploadHandle,
  ChunkedUploadHandle,
} from '../types'
import { EventEmitter } from './events'
import { mergeConfig, validateConfig } from './config'
import {
  createFileItem,
  updateFileStatus,
  updateFileProgress,
  setFileError,
  setFileResponse,
  setFileChunks,
} from './file-item'
import { uploadWithXHR } from '../upload/xhr'
import {
  uploadChunked,
  createChunks,
  isValidChunkLayout,
  getUploadedChunkBytes,
} from '../upload/chunked'
import {
  createFileTooLargeError,
  createFileTooSmallError,
  createInvalidTypeError,
  createMaxFilesExceededError,
  createInvalidDimensionsError,
  createValidationFailedError,
  createUnknownError,
  isUploadError,
} from '../errors'
import { matchesAnyFileType } from '../utils/mime'
import { describeExtension, isImage } from '../utils/file'
import { getImageDimensions } from '../preview/dimensions'

type UploadHandle = XHRUploadHandle | ChunkedUploadHandle

/** Statuses that mean "work for this file is not finished yet" */
const BUSY_STATUSES: ReadonlySet<FileStatus> = new Set<FileStatus>([
  'pending',
  'validating',
  'ready',
  'uploading',
  'processing',
  'paused',
])

function isPromiseLike<T>(value: unknown): value is PromiseLike<T> {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as { then?: unknown }).then === 'function'
  )
}

function toUploadError(error: unknown, file?: FileItem): UploadError {
  if (isUploadError(error)) {
    return error
  }
  return createUnknownError(error, file)
}

/**
 * Percentage (0-100) of `loaded` in `total`, never NaN/Infinity
 */
function toPercentage(loaded: number, total: number): number {
  if (!(total > 0) || !Number.isFinite(total)) return 0
  const ratio = Math.min(1, Math.max(0, loaded / total))
  return Math.floor(ratio * 100)
}

/**
 * Create a new uploader instance
 */
export function createUploader(userConfig: UploaderConfig): Uploader {
  const config = mergeConfig(userConfig)
  validateConfig(config)

  const emitter = new EventEmitter<UploaderEventMap>()
  const files = new Map<string, FileItem>()
  const uploads = new Map<string, UploadHandle>()
  const pausedFiles = new Set<string>()
  /** Async preparation (transformFile / async onAdd) that must finish before upload */
  const preparing = new Map<string, Promise<void>>()
  /** Current upload attempt per file; stale callbacks from older attempts are ignored */
  const attempts = new Map<string, number>()
  /** Server-side upload id restored with resumeFromState */
  const uploadIds = new Map<string, string>()
  let attemptCounter = 0

  /**
   * Synchronous checks performed when a file is added
   */
  function checkFileConstraints(file: File): void {
    if (config.maxFileSize !== undefined && file.size > config.maxFileSize) {
      throw createFileTooLargeError(file, config.maxFileSize)
    }

    if (config.minFileSize !== undefined && file.size < config.minFileSize) {
      throw createFileTooSmallError(file, config.minFileSize)
    }

    if (config.allowedTypes && config.allowedTypes.length > 0) {
      if (!matchesAnyFileType(file, config.allowedTypes)) {
        throw createInvalidTypeError(file, config.allowedTypes)
      }
    }

    if (config.blockedTypes && config.blockedTypes.length > 0) {
      if (matchesAnyFileType(file, config.blockedTypes)) {
        const error = createInvalidTypeError(file, config.allowedTypes ?? [])
        error.message = file.type
          ? `File "${file.name}" has blocked type "${file.type}"`
          : `File "${file.name}" has blocked type "unknown" (${describeExtension(file)})`
        throw error
      }
    }
  }

  /**
   * Validate a file before upload (size, type, image dimensions, custom validators)
   */
  async function validateFile(item: FileItem): Promise<void> {
    const file = item.file
    checkFileConstraints(file)

    // Check image dimensions if applicable
    if (isImage(file)) {
      const hasDimensionConstraints =
        config.maxImageWidth !== undefined ||
        config.maxImageHeight !== undefined ||
        config.minImageWidth !== undefined ||
        config.minImageHeight !== undefined

      if (hasDimensionConstraints) {
        const dimensions = await getImageDimensions(file)

        if (config.minImageWidth !== undefined && dimensions.width < config.minImageWidth) {
          throw createInvalidDimensionsError(
            file,
            `Width ${dimensions.width}px is below minimum ${config.minImageWidth}px`
          )
        }

        if (config.minImageHeight !== undefined && dimensions.height < config.minImageHeight) {
          throw createInvalidDimensionsError(
            file,
            `Height ${dimensions.height}px is below minimum ${config.minImageHeight}px`
          )
        }

        if (config.maxImageWidth !== undefined && dimensions.width > config.maxImageWidth) {
          throw createInvalidDimensionsError(
            file,
            `Width ${dimensions.width}px exceeds maximum ${config.maxImageWidth}px`
          )
        }

        if (config.maxImageHeight !== undefined && dimensions.height > config.maxImageHeight) {
          throw createInvalidDimensionsError(
            file,
            `Height ${dimensions.height}px exceeds maximum ${config.maxImageHeight}px`
          )
        }
      }
    }

    // Run custom validators against the files added *before* this one
    // (never against the file itself)
    if (config.validators) {
      const existingFiles: FileItem[] = []
      for (const other of files.values()) {
        if (other.id === item.id) break
        existingFiles.push(other)
      }
      for (const customValidator of config.validators) {
        try {
          await customValidator.validate(file, existingFiles)
        } catch (error) {
          throw createValidationFailedError(
            file,
            customValidator.name,
            error instanceof Error ? error.message : String(error)
          )
        }
      }
    }
  }

  /**
   * Report a file that was not added
   */
  function rejectFile(file: File, error: unknown): UploadError {
    const uploadError = toUploadError(error)
    config.onReject?.(file, uploadError)
    emitter.emit('reject', file, uploadError)
    return uploadError
  }

  /**
   * Replace the underlying File after an async transform
   */
  function replaceFile(item: FileItem, file: File): void {
    const mutable = item as { file: File; name: string; size: number; type: string }
    mutable.file = file
    mutable.name = file.name
    mutable.size = file.size
    mutable.type = file.type
  }

  /**
   * Mark a file as failed and notify listeners
   */
  function failFile(file: FileItem, error: UploadError): void {
    attempts.delete(file.id)
    uploads.delete(file.id)
    pausedFiles.delete(file.id)
    setFileError(file, error)
    config.onError?.(file, error)
    emitter.emit('error', file, error)
    checkAllComplete()
  }

  /**
   * Add a single file
   */
  function addFile(file: File): FileItem {
    // Synchronous validation for immediate feedback
    try {
      if (config.maxFiles !== undefined && files.size >= config.maxFiles) {
        throw createMaxFilesExceededError(config.maxFiles)
      }
      checkFileConstraints(file)
    } catch (error) {
      throw rejectFile(file, error)
    }

    // Transform file if needed
    let finalFile = file
    let transformPromise: PromiseLike<File> | undefined
    if (config.transformFile) {
      let transformed: File | Promise<File>
      try {
        transformed = config.transformFile(file)
      } catch (error) {
        throw rejectFile(file, error)
      }
      if (isPromiseLike<File>(transformed)) {
        transformPromise = transformed
      } else {
        finalFile = transformed
      }
    }

    // Create file item
    const fileItem = createFileItem(finalFile, {
      generatePreview: config.generatePreview,
      previewOptions: config.previewOptions,
      onPreview: (item) => {
        // Only announce previews for files that are still in this uploader
        if (files.get(item.id) === item) emitter.emit('preview', item)
      },
    })

    files.set(fileItem.id, fileItem)

    // Call onAdd callback
    let addResult: ReturnType<NonNullable<UploaderConfig['onAdd']>> = undefined
    if (config.onAdd) {
      try {
        addResult = config.onAdd(fileItem)
      } catch (error) {
        files.delete(fileItem.id)
        throw rejectFile(file, error)
      }
      if (addResult === false) {
        files.delete(fileItem.id)
        throw rejectFile(
          file,
          createValidationFailedError(file, 'onAdd', 'File rejected by onAdd callback')
        )
      }
    }

    // Async preparation: transformFile returning a promise and/or async onAdd
    const tasks: Array<Promise<void>> = []
    if (transformPromise) {
      tasks.push(
        Promise.resolve(transformPromise).then((transformed) => {
          if (files.get(fileItem.id) === fileItem) replaceFile(fileItem, transformed)
        })
      )
    }
    if (isPromiseLike<boolean>(addResult)) {
      tasks.push(
        Promise.resolve(addResult).then((accepted) => {
          if (accepted === false) {
            throw createValidationFailedError(file, 'onAdd', 'File rejected by onAdd callback')
          }
        })
      )
    }

    if (tasks.length > 0) {
      const ready = Promise.all(tasks).then(() => undefined)
      preparing.set(fileItem.id, ready)
      ready.then(
        () => {
          preparing.delete(fileItem.id)
        },
        (error: unknown) => {
          preparing.delete(fileItem.id)
          if (files.get(fileItem.id) !== fileItem) return
          const uploadError = toUploadError(error, fileItem)
          if (uploadError.code === 'VALIDATION_FAILED' && isPromiseLike(addResult)) {
            // Rejected by async onAdd: drop the file
            removeFile(fileItem.id)
            rejectFile(file, uploadError)
          } else {
            failFile(fileItem, uploadError)
          }
        }
      )
    }

    emitter.emit('add', fileItem)

    // Auto upload if enabled
    if (config.autoUpload) {
      upload(fileItem.id).catch(() => {
        // Error handled via event
      })
    }

    return fileItem
  }

  /**
   * Add multiple files. Files that fail validation are skipped and reported
   * through the `reject` event / `onReject` callback.
   */
  function addFiles(fileList: File[] | FileList): FileItem[] {
    const filesArray = Array.from(fileList)
    const items: FileItem[] = []

    for (const file of filesArray) {
      try {
        const item = addFile(file)
        items.push(item)
      } catch {
        // Already reported via the `reject` event; continue with other files
      }
    }

    return items
  }

  /**
   * Revoke a preview object URL (data: URLs need no cleanup)
   */
  function revokePreview(file: FileItem): void {
    if (file.preview && file.preview.startsWith('blob:') && typeof URL !== 'undefined') {
      URL.revokeObjectURL(file.preview)
    }
  }

  /**
   * Remove a file
   */
  function removeFile(fileId: string): void {
    const file = files.get(fileId)
    if (!file) return

    // Cancel upload if in progress
    attempts.delete(fileId)
    const uploadHandle = uploads.get(fileId)
    uploads.delete(fileId)
    uploadHandle?.abort()

    revokePreview(file)

    files.delete(fileId)
    pausedFiles.delete(fileId)
    preparing.delete(fileId)
    uploadIds.delete(fileId)

    config.onRemove?.(file)
    emitter.emit('remove', file)
  }

  /**
   * Remove all files
   */
  function removeAll(): void {
    const allFiles = Array.from(files.keys())
    for (const fileId of allFiles) {
      removeFile(fileId)
    }
  }

  /**
   * Upload a single file
   */
  async function upload(fileId?: string): Promise<void> {
    if (fileId) {
      const file = files.get(fileId)
      if (!file) {
        throw new Error(`File not found: ${fileId}`)
      }

      if (file.status === 'uploading' || file.status === 'completed') {
        return // Already uploading / completed
      }

      if (file.status === 'paused') {
        resume(fileId)
        return
      }

      await uploadSingleFile(file)
    } else {
      await uploadAll()
    }
  }

  /**
   * Upload a single file
   */
  async function uploadSingleFile(file: FileItem): Promise<void> {
    if (uploads.has(file.id)) {
      return // An upload for this file is already running
    }

    const attempt = ++attemptCounter
    attempts.set(file.id, attempt)
    const isCurrent = () => attempts.get(file.id) === attempt && files.get(file.id) === file

    // Wait for async transform / onAdd
    const ready = preparing.get(file.id)
    if (ready) {
      try {
        await ready
      } catch {
        return // Reported when the preparation failed
      }
      if (!isCurrent()) return
    }

    // Validate before upload
    try {
      await validateFile(file)
    } catch (error) {
      if (isCurrent()) failFile(file, toUploadError(error, file))
      return
    }

    if (!isCurrent() || uploads.has(file.id)) return

    ;(file as { error?: UploadError }).error = undefined
    updateFileStatus(file, 'uploading')
    emitter.emit('start', file)

    const startTime = Date.now()
    const startBytes = file.uploadedBytes
    let lastPercentage = 0

    const callbacks = {
      onProgress: (loaded: number, total: number) => {
        if (!isCurrent()) return

        const safeTotal = total > 0 && Number.isFinite(total) ? total : 0
        const safeLoaded = Math.min(Math.max(0, loaded || 0), safeTotal)
        // 100% is reserved for a completed upload (server response received)
        const percentage = Math.max(
          lastPercentage,
          Math.min(99, toPercentage(safeLoaded, safeTotal))
        )
        lastPercentage = percentage
        updateFileProgress(file, safeLoaded, percentage)

        const elapsed = (Date.now() - startTime) / 1000
        const transferred = Math.max(0, safeLoaded - startBytes)
        const speed = elapsed > 0 ? transferred / elapsed : 0
        const remaining = safeTotal - safeLoaded
        const remainingTime = remaining <= 0 ? 0 : speed > 0 ? remaining / speed : Infinity

        const progress: UploadProgress = {
          file,
          loaded: safeLoaded,
          total: safeTotal,
          percentage,
          speed,
          remainingTime,
          currentChunk: file.currentChunk,
          totalChunks: file.totalChunks,
        }

        config.onProgress?.(progress)
        emitter.emit('progress', progress)
      },
      onComplete: (response: unknown) => {
        if (!isCurrent()) return

        attempts.delete(file.id)
        uploads.delete(file.id)
        pausedFiles.delete(file.id)
        setFileResponse(file, response)
        updateFileProgress(file, file.size, 100)
        updateFileStatus(file, 'completed')

        config.onComplete?.(file, response)
        emitter.emit('complete', file, response)

        // Check if all files are complete
        checkAllComplete()
      },
      onError: (error: UploadError) => {
        if (!isCurrent()) return
        if (error.code === 'CANCELLED') {
          // Aborted outside of cancel()/pause()/removeFile() (those invalidate
          // the attempt first): treat it as a cancellation, not a failure
          attempts.delete(file.id)
          uploads.delete(file.id)
          updateFileStatus(file, 'cancelled')
          emitter.emit('cancel', file)
          checkAllComplete()
          return
        }
        failFile(file, error)
      },
      onChunkComplete: (chunkIndex: number, totalChunks: number) => {
        if (!isCurrent()) return
        emitter.emit('chunkComplete', file, chunkIndex, totalChunks)
      },
    }

    let handle: UploadHandle

    try {
      if (config.chunked) {
        // Keep an existing (resumed / partially uploaded) chunk layout
        if (!isValidChunkLayout(file.chunks, file.size)) {
          setFileChunks(file, createChunks(file.size, config.chunkSize ?? 1024 * 1024))
        }
        handle = uploadChunked(file, config, callbacks, {
          uploadId: uploadIds.get(file.id) ?? file.id,
        })
      } else {
        handle = uploadWithXHR(file, config, callbacks)
      }
    } catch (error) {
      if (isCurrent()) failFile(file, toUploadError(error, file))
      return
    }

    // The handle may already have failed synchronously
    if (!isCurrent() || file.status !== 'uploading') {
      handle.promise.catch(() => {})
      return
    }

    uploads.set(file.id, handle)

    try {
      await handle.promise
    } catch {
      // Error already handled in callbacks
    }
  }

  /**
   * Upload all pending files
   */
  async function uploadAll(): Promise<void> {
    const pendingFiles = Array.from(files.values()).filter(
      (f) => f.status === 'pending' || f.status === 'ready' || f.status === 'error'
    )

    if (config.sequential) {
      for (const file of pendingFiles) {
        await uploadSingleFile(file)
      }
    } else {
      await Promise.all(pendingFiles.map((file) => uploadSingleFile(file)))
    }
  }

  /**
   * Fire allComplete once no file has outstanding work
   */
  function checkAllComplete(): void {
    const allFiles = Array.from(files.values())
    if (allFiles.length === 0) return
    if (allFiles.some((f) => BUSY_STATUSES.has(f.status))) return
    if (!allFiles.some((f) => f.status === 'completed' || f.status === 'error')) return

    const completedFiles = allFiles.filter((f) => f.status === 'completed')
    config.onAllComplete?.(completedFiles)
    emitter.emit('allComplete', completedFiles)
  }

  /**
   * Pause upload.
   *
   * Chunked uploads finish their in-flight chunks and continue with the
   * remaining chunks on resume. Non-chunked (single request) uploads cannot be
   * paused mid-request: the request is aborted and restarted on resume.
   */
  function pause(fileId?: string): void {
    if (fileId) {
      const file = files.get(fileId)
      if (!file || file.status !== 'uploading') return

      const handle = uploads.get(fileId)
      if (handle && 'pause' in handle) {
        handle.pause()
      } else {
        // Abort the single request (or the pending validation); restart on resume
        attempts.delete(fileId)
        uploads.delete(fileId)
        handle?.abort()
      }

      pausedFiles.add(fileId)
      updateFileStatus(file, 'paused')
      emitter.emit('pause', file)
    } else {
      // Pause all
      for (const [id, file] of files) {
        if (file.status === 'uploading') {
          pause(id)
        }
      }
    }
  }

  /**
   * Resume upload
   */
  function resume(fileId?: string): void {
    if (fileId) {
      const file = files.get(fileId)
      if (!file || !pausedFiles.has(fileId)) return

      pausedFiles.delete(fileId)
      const handle = uploads.get(fileId)

      updateFileStatus(file, 'uploading')
      emitter.emit('resume', file)

      if (handle && 'resume' in handle) {
        handle.resume()
      } else {
        // Restart: single-request uploads start over from byte 0
        if (!config.chunked) {
          updateFileProgress(file, 0, 0)
        }
        uploadSingleFile(file).catch(() => {})
      }
    } else {
      // Resume all
      for (const id of Array.from(pausedFiles)) {
        resume(id)
      }
    }
  }

  /**
   * Cancel upload
   */
  function cancel(fileId?: string): void {
    if (fileId) {
      const file = files.get(fileId)
      if (!file || file.status === 'completed' || file.status === 'cancelled') return

      attempts.delete(fileId)
      const handle = uploads.get(fileId)
      uploads.delete(fileId)
      handle?.abort()
      pausedFiles.delete(fileId)

      updateFileStatus(file, 'cancelled')
      emitter.emit('cancel', file)
      checkAllComplete()
    } else {
      // Cancel all
      for (const [id, file] of files) {
        if (file.status === 'uploading' || file.status === 'paused') {
          cancel(id)
        }
      }
    }
  }

  /**
   * Retry failed upload.
   *
   * A chunked upload that failed keeps its successfully uploaded chunks and
   * only re-sends the missing ones. A cancelled upload starts over.
   */
  function retry(fileId?: string): void {
    if (fileId) {
      const file = files.get(fileId)
      if (file && (file.status === 'error' || file.status === 'cancelled')) {
        const resumable =
          file.status === 'error' && config.chunked && isValidChunkLayout(file.chunks, file.size)

        if (resumable) {
          const uploaded = getUploadedChunkBytes(file.chunks)
          updateFileProgress(file, uploaded, Math.min(99, toPercentage(uploaded, file.size)))
        } else {
          ;(file as { chunks?: unknown }).chunks = undefined
          updateFileProgress(file, 0, 0)
        }

        updateFileStatus(file, 'pending')
        ;(file as { error?: UploadError }).error = undefined

        uploadSingleFile(file).catch(() => {})
      }
    } else {
      // Retry all failed
      for (const [id, file] of files) {
        if (file.status === 'error' || file.status === 'cancelled') {
          retry(id)
        }
      }
    }
  }

  /**
   * Get a file by ID
   */
  function getFile(fileId: string): FileItem | undefined {
    return files.get(fileId)
  }

  /**
   * Get all files
   */
  function getFiles(): FileItem[] {
    return Array.from(files.values())
  }

  /**
   * Get files by status
   */
  function getFilesByStatus(status: FileStatus): FileItem[] {
    return Array.from(files.values()).filter((f) => f.status === status)
  }

  /**
   * Check if any file is uploading
   */
  function isUploading(): boolean {
    return Array.from(files.values()).some((f) => f.status === 'uploading')
  }

  /**
   * Check if all uploads are paused
   */
  function isPaused(): boolean {
    return pausedFiles.size > 0 && !isUploading()
  }

  /**
   * Get overall progress
   */
  function getProgress(): OverallProgress {
    const allFiles = Array.from(files.values())
    const totalFiles = allFiles.length
    const completedFiles = allFiles.filter((f) => f.status === 'completed').length
    const failedFiles = allFiles.filter((f) => f.status === 'error').length

    const totalBytes = allFiles.reduce((sum, f) => sum + f.size, 0)
    const uploadedBytes = allFiles.reduce(
      (sum, f) =>
        sum + (f.status === 'completed' ? f.size : Math.min(f.size, Math.max(0, f.uploadedBytes))),
      0
    )

    const allDone = totalFiles > 0 && completedFiles === totalFiles
    let percentage = totalBytes > 0 ? toPercentage(uploadedBytes, totalBytes) : allDone ? 100 : 0
    if (percentage >= 100 && !allDone) {
      percentage = 99
    }

    // Calculate average speed
    let speed = 0
    const now = Date.now()
    for (const file of allFiles) {
      if (file.status === 'uploading' && file.startedAt) {
        const elapsed = (now - file.startedAt.getTime()) / 1000
        if (elapsed > 0) {
          speed += file.uploadedBytes / elapsed
        }
      }
    }

    const remaining = Math.max(0, totalBytes - uploadedBytes)
    const remainingTime = remaining === 0 ? 0 : speed > 0 ? remaining / speed : Infinity

    return {
      totalFiles,
      completedFiles,
      failedFiles,
      totalBytes,
      uploadedBytes,
      percentage,
      speed,
      remainingTime,
    }
  }

  /**
   * Get upload state for resuming
   */
  function getState(fileId: string): UploadState | undefined {
    const file = files.get(fileId)
    if (!file || !file.chunks) {
      return undefined
    }

    return {
      fileId: uploadIds.get(file.id) ?? file.id,
      fileName: file.name,
      fileSize: file.size,
      uploadedBytes: getUploadedChunkBytes(file.chunks),
      chunks: file.chunks.map((c) => ({ ...c })),
      metadata: { ...file.metadata },
    }
  }

  /**
   * Resume from saved state. The next `upload()` only sends the chunks that
   * are not marked as uploaded, using the saved `fileId` as server-side id.
   */
  function resumeFromState(fileId: string, state: UploadState): void {
    const file = files.get(fileId)
    if (!file) {
      throw new Error(`File not found: ${fileId}`)
    }

    if (file.status === 'uploading' || uploads.has(fileId)) {
      throw new Error('Cannot restore upload state while the file is uploading')
    }

    if (!state || state.fileSize !== file.size) {
      throw new Error(
        `Upload state does not match file "${file.name}" (expected size ${file.size}, got ${String(state?.fileSize)})`
      )
    }

    if (!isValidChunkLayout(state.chunks, file.size)) {
      throw new Error('Upload state has an invalid chunk layout')
    }

    // Restore chunk state
    setFileChunks(
      file,
      state.chunks.map((c) => ({ ...c, uploaded: c.uploaded === true, retries: 0 }))
    )
    ;(file as { metadata: Record<string, unknown> }).metadata = { ...state.metadata }
    if (typeof state.fileId === 'string' && state.fileId) {
      uploadIds.set(file.id, state.fileId)
    }

    // Calculate progress from the chunks that are actually uploaded
    const uploadedBytes = getUploadedChunkBytes(file.chunks)
    ;(file as { currentChunk: number }).currentChunk = state.chunks.filter((c) => c.uploaded).length
    updateFileProgress(file, uploadedBytes, Math.min(99, toPercentage(uploadedBytes, file.size)))
  }

  /**
   * Subscribe to event
   */
  function on<E extends UploaderEvent>(event: E, handler: UploaderEventHandler<E>): () => void {
    return emitter.on(event, handler)
  }

  /**
   * Unsubscribe from event
   */
  function off<E extends UploaderEvent>(event: E, handler: UploaderEventHandler<E>): void {
    emitter.off(event, handler)
  }

  /**
   * Update configuration (validated; an invalid update throws and is not applied)
   */
  function setConfig(newConfig: Partial<UploaderConfig>): void {
    validateConfig({ ...config, ...newConfig })
    Object.assign(config, newConfig)
  }

  /**
   * Get current configuration
   */
  function getConfig(): UploaderConfig {
    return { ...config }
  }

  /**
   * Cleanup: aborts uploads (without error events), revokes previews and
   * removes all listeners.
   */
  function destroy(): void {
    attempts.clear()
    preparing.clear()

    // Cancel all uploads
    const handles = Array.from(uploads.values())
    uploads.clear()
    for (const handle of handles) {
      handle.abort()
    }

    // Cleanup preview URLs
    for (const file of files.values()) {
      revokePreview(file)
    }

    // Clear files
    files.clear()
    pausedFiles.clear()
    uploadIds.clear()

    // Remove all listeners
    emitter.removeAllListeners()
  }

  return {
    addFile,
    addFiles,
    removeFile,
    removeAll,
    upload,
    uploadAll,
    pause,
    resume,
    cancel,
    retry,
    getFile,
    getFiles,
    getFilesByStatus,
    isUploading,
    isPaused,
    getProgress,
    getState,
    resumeFromState,
    on,
    off,
    setConfig,
    getConfig,
    destroy,
  }
}
