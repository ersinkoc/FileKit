import CodeBlock from '../../components/CodeBlock'
import { Page, Section, P, C, H3, Table } from '../../components/DocsUI'

export default function APIReference() {
  return (
    <Page title="API Reference" intro="Complete API reference for @oxog/filekit 1.1.1.">
      {/* createUploader */}
      <Section title="createUploader">
        <P>Creates a new uploader instance. Throws if the config is invalid.</P>
        <CodeBlock
          code={`function createUploader(config: UploaderConfig): Uploader`}
          language="typescript"
        />

        <H3>UploaderConfig</H3>
        <Table
          head={['Property', 'Type', 'Default', 'Description']}
          rows={[
            ['endpoint', 'string | (file: FileItem) => string', 'required', 'Upload URL'],
            ['method', "'POST' | 'PUT' | 'PATCH'", "'POST'", 'HTTP method (the chunk merge request is always POST)'],
            ['headers', 'Record<string, string> | (file) => Record<string, string>', '-', 'Request headers'],
            ['fieldName', 'string', "'file'", 'Form field name of the file'],
            ['withCredentials', 'boolean', 'false', 'Send cookies with cross-origin requests'],
            ['timeout', 'number', '0 (none)', 'Request timeout in ms'],
            ['maxFileSize', 'number', '-', 'Max file size in bytes'],
            ['minFileSize', 'number', '-', 'Min file size in bytes'],
            ['maxFiles', 'number', '-', 'Max number of files'],
            ['allowedTypes', 'string[]', '-', 'Accepted types (MIME, image/*, .ext)'],
            ['blockedTypes', 'string[]', '-', 'Rejected types (same syntax)'],
            ['validators', 'Validator[]', '-', 'Custom validators (run before upload)'],
            ['minImageWidth / maxImageWidth', 'number', '-', 'Image width limits in px'],
            ['minImageHeight / maxImageHeight', 'number', '-', 'Image height limits in px'],
            ['generatePreview', 'boolean', 'false', 'Create file.preview for images'],
            ['previewOptions', 'PreviewOptions', '200x200 JPEG 0.8', 'Options for generated previews'],
            ['chunked', 'boolean', 'false', 'Upload in chunks'],
            ['chunkSize', 'number', '1048576 (1MB)', 'Chunk size in bytes'],
            ['parallelChunks', 'number', '1', 'Max chunk requests in flight'],
            ['retryChunks', 'number', '3', 'Retries per chunk (exponential backoff from 1s)'],
            ['chunkEndpoint / mergeEndpoint', 'string', 'endpoint', 'URLs for chunk and merge requests'],
            ['autoUpload', 'boolean', 'false', 'Upload when a file is added'],
            ['sequential', 'boolean', 'false', 'uploadAll() uploads one file at a time'],
            ['transformFile', '(file: File) => File | Promise<File>', '-', 'Replace the file before upload (e.g. compress)'],
            ['transformRequest', '(formData: FormData, file: FileItem) => FormData', '-', 'Modify the multipart body'],
            ['onAdd', '(file) => void | boolean | Promise<boolean>', '-', 'Return false to reject the file'],
            ['onRemove / onProgress / onComplete / onError / onReject / onAllComplete', 'function', '-', 'Callbacks, same arguments as the events'],
          ]}
        />

        <H3>Uploader Methods</H3>
        <CodeBlock
          code={`interface Uploader {
  // Add files (addFile throws for a rejected file, addFiles skips it)
  addFile(file: File): FileItem
  addFiles(files: File[] | FileList): FileItem[]

  // Remove files (aborts running uploads)
  removeFile(fileId: string): void
  removeAll(): void

  // Upload
  upload(fileId?: string): Promise<void>
  uploadAll(): Promise<void>

  // Control (without fileId: all matching files)
  pause(fileId?: string): void
  resume(fileId?: string): void
  cancel(fileId?: string): void
  retry(fileId?: string): void

  // Query
  getFile(fileId: string): FileItem | undefined
  getFiles(): FileItem[]
  getFilesByStatus(status: FileStatus): FileItem[]

  // State
  isUploading(): boolean
  isPaused(): boolean
  getProgress(): OverallProgress

  // Chunked upload state
  getState(fileId: string): UploadState | undefined
  resumeFromState(fileId: string, state: UploadState): void

  // Events (on returns an unsubscribe function)
  on<E extends UploaderEvent>(event: E, handler: UploaderEventHandler<E>): () => void
  off<E extends UploaderEvent>(event: E, handler: UploaderEventHandler<E>): void

  // Configuration (setConfig validates and throws for invalid values)
  setConfig(config: Partial<UploaderConfig>): void
  getConfig(): UploaderConfig

  // Cleanup
  destroy(): void
}`}
          language="typescript"
        />
      </Section>

      {/* createDropZone */}
      <Section title="createDropZone">
        <P>Attaches drag and drop and click-to-browse to an element. Creates an uploader with the same config.</P>
        <CodeBlock
          code={`function createDropZone(element: HTMLElement, config: DropZoneConfig): DropZone`}
          language="typescript"
        />

        <H3>DropZoneConfig</H3>
        <P>All <C>UploaderConfig</C> properties, plus:</P>
        <Table
          head={['Property', 'Type', 'Default']}
          rows={[
            ['multiple', 'boolean', 'true'],
            ['clickable', 'boolean', 'true'],
            ['activeClass / acceptClass / rejectClass', 'string', '-'],
            ['onDragEnter / onDragOver / onDragLeave', '(event: DragEvent) => void', '-'],
            ['onDrop', '(files: FileItem[], event: DragEvent) => void', '-'],
          ]}
        />

        <H3>DropZone Methods</H3>
        <CodeBlock
          code={`interface DropZone {
  readonly uploader: Uploader

  isDragActive(): boolean
  isDragAccept(): boolean
  isDragReject(): boolean

  open(): void    // open the file dialog
  destroy(): void // remove listeners and destroy the uploader
}`}
          language="typescript"
        />
      </Section>

      {/* createUploadQueue */}
      <Section title="createUploadQueue">
        <P>
          Creates a queue that uploads at most <C>concurrent</C> files at a time and retries failed files
          (<C>retries</C>, with exponential backoff starting at <C>retryDelay</C>). Validation errors and
          cancellations are not retried.
        </P>
        <CodeBlock
          code={`import { createUploadQueue } from '@oxog/filekit'

const queue = createUploadQueue({
  endpoint: '/api/upload',
  concurrent: 3,     // default 3
  retries: 3,        // default 3
  retryDelay: 1000,  // default 1000 ms
  autoStart: false,  // default false: call start()
})

queue.on('fileComplete', (file, response) => console.log('Done:', file.name, response))
queue.on('fileError', (file, error) => console.error(file.name, error.code))
queue.on('progress', (progress) => console.log(\`\${progress.percentage}%\`))
queue.on('complete', (files) => console.log(\`\${files.length} file(s) processed\`))

queue.addMany(files)
queue.start()

// queue.pause(), queue.resume(), queue.clear(), queue.destroy()
// queue.getQueue(), queue.getPending(), queue.getCompleted(), queue.getFailed()
// queue.isRunning(), queue.isPaused(), queue.getProgress()`}
          language="typescript"
        />
      </Section>

      {/* Validation */}
      <Section title="Validation Functions">
        <CodeBlock
          code={`function createValidator(config: ValidatorConfig): {
  validate(file: File, existingFiles?: FileItem[]): Promise<ValidationResult>
  validateMany(files: File[], existingFiles?: FileItem[]): Promise<BatchValidationResult>
}

function validateFileSize(file: File, options: { min?: number; max?: number }): ValidationResult
function validateFileType(file: File, options: { allowed?: string[]; blocked?: string[] }): ValidationResult
function validateImageDimensions(
  file: File,
  options: { minWidth?: number; minHeight?: number; maxWidth?: number; maxHeight?: number }
): Promise<ValidationResult>

const validators: {
  fileName(pattern: RegExp): Validator
  extension(allowed: string[]): Validator
  aspectRatio(options: { min?: number; max?: number; exact?: number }): Validator
  noDuplicates(): Validator
}

interface ValidationResult {
  valid: boolean
  errors: Array<{ code: string; message: string; file: File }>
}`}
          language="typescript"
        />
      </Section>

      {/* Preview functions */}
      <Section title="Preview Functions">
        <H3>createImagePreview / createBlobPreview</H3>
        <CodeBlock
          code={`function createImagePreview(file: File, options?: PreviewOptions): Promise<ImagePreviewResult>
function createBlobPreview(file: File): ImagePreviewResult

interface PreviewOptions {
  maxWidth?: number   // default 200
  maxHeight?: number  // default 200
  quality?: number    // default 0.8
  type?: 'image/jpeg' | 'image/png' | 'image/webp' // default 'image/jpeg'
}

interface ImagePreviewResult {
  url: string
  width: number
  height: number
  revoke: () => void
}`}
          language="typescript"
        />

        <H3>getImageDimensions / calculateFitDimensions</H3>
        <CodeBlock
          code={`function getImageDimensions(file: File): Promise<{ width: number; height: number }>
function calculateFitDimensions(
  width: number,
  height: number,
  maxWidth: number,
  maxHeight: number
): { width: number; height: number }`}
          language="typescript"
        />

        <H3>compressImage</H3>
        <CodeBlock
          code={`function compressImage(file: File, options?: CompressOptions): Promise<File>

interface CompressOptions {
  maxWidth?: number   // default 1920
  maxHeight?: number  // default 1080
  quality?: number    // default 0.8
  type?: 'image/jpeg' | 'image/png' | 'image/webp' // default 'image/jpeg'
}`}
          language="typescript"
        />
      </Section>

      {/* Utility functions */}
      <Section title="Utility Functions">
        <CodeBlock
          code={`// Size formatting
function formatFileSize(bytes: number): string        // 1536 -> '1.50 KB'
function parseFileSize(size: string): number          // '5MB' -> 5242880 (NaN if invalid)
function formatSpeed(bytesPerSecond: number): string  // 1048576 -> '1.00 MB/s'
function formatTime(seconds: number): string          // 65 -> '1:05'

// File type checks
function isImage(file: File): boolean
function isVideo(file: File): boolean
function isAudio(file: File): boolean
function isPDF(file: File): boolean
function getFileExtension(file: File | string): string // 'photo.JPG' -> 'jpg'
function getFileCategory(file: File): FileCategory     // 'image' | 'video' | 'audio' | 'document' | 'archive' | 'other'

// MIME types and accept patterns
function getMimeType(extension: string): string
function getExtensionFromMime(mime: string): string
function matchesMimePattern(type: string, pattern: string): boolean
function matchesFileType(file: { name: string; type: string }, pattern: string): boolean
function matchesAnyFileType(file: { name: string; type: string }, patterns: string[] | string): boolean

// File reading
function readAsDataURL(file: File): Promise<string>
function readAsText(file: File, encoding?: string): Promise<string>
function readAsArrayBuffer(file: Blob): Promise<ArrayBuffer>
function readAsJSON<T = unknown>(file: File): Promise<T>

// Errors
function isUploadError(error: unknown): error is UploadError
function createUploadError(code: UploadErrorCode, message: string, file?: FileItem, response?: unknown, statusCode?: number): UploadError
// ...plus createFileTooLargeError, createNetworkError, createServerError and the other create*Error helpers`}
          language="typescript"
        />
      </Section>

      {/* Types */}
      <Section title="Types">
        <CodeBlock
          code={`type FileStatus =
  | 'pending' | 'validating' | 'ready' | 'uploading' | 'processing'
  | 'completed' | 'error' | 'cancelled' | 'paused'

interface FileItem {
  readonly id: string
  readonly file: File
  readonly name: string
  readonly size: number
  readonly type: string
  status: FileStatus
  progress: number      // 0-100 (100 only when completed)
  uploadedBytes: number
  width?: number
  height?: number
  preview?: string
  chunks?: ChunkInfo[]
  currentChunk?: number
  totalChunks?: number
  response?: unknown
  error?: UploadError
  metadata: Record<string, unknown>
  readonly addedAt: Date
  startedAt?: Date
  completedAt?: Date
}

interface UploadProgress {
  file: FileItem
  loaded: number
  total: number
  percentage: number
  speed: number         // bytes per second
  remainingTime: number // seconds
  currentChunk?: number
  totalChunks?: number
}

interface OverallProgress {
  totalFiles: number
  completedFiles: number
  failedFiles: number
  totalBytes: number
  uploadedBytes: number
  percentage: number
  speed: number
  remainingTime: number
}

interface UploadError extends Error {
  code: UploadErrorCode
  file?: FileItem
  response?: unknown
  statusCode?: number
}

interface UploadState {
  fileId: string
  fileName: string
  fileSize: number
  uploadedBytes: number
  chunks: ChunkInfo[]
  metadata: Record<string, unknown>
}

interface Validator {
  name: string
  validate: (file: File, existingFiles: FileItem[]) => void | Promise<void>
}`}
          language="typescript"
        />
      </Section>

      {/* Events */}
      <Section title="Events">
        <H3>Uploader Events</H3>
        <Table
          head={['Event', 'Arguments']}
          rows={[
            ['add', '(file: FileItem)'],
            ['reject', '(file: File, error: UploadError)'],
            ['remove', '(file: FileItem)'],
            ['start', '(file: FileItem)'],
            ['progress', '(progress: UploadProgress)'],
            ['chunkComplete', '(file: FileItem, chunkIndex: number, totalChunks: number)'],
            ['complete', '(file: FileItem, response: unknown)'],
            ['error', '(file: FileItem, error: UploadError)'],
            ['pause', '(file: FileItem)'],
            ['resume', '(file: FileItem)'],
            ['cancel', '(file: FileItem)'],
            ['allComplete', '(files: FileItem[]) - the completed files'],
            ['preview', '(file: FileItem) - generatePreview: file.preview, width and height are set'],
          ]}
        />

        <H3>Queue Events</H3>
        <Table
          head={['Event', 'Arguments']}
          rows={[
            ['start / pause / resume', '()'],
            ['progress', '(progress: OverallProgress)'],
            ['fileStart', '(file: FileItem)'],
            ['fileComplete', '(file: FileItem, response: unknown)'],
            ['fileError', '(file: FileItem, error: UploadError)'],
            ['complete', '(files: FileItem[])'],
          ]}
        />
      </Section>

      {/* Error codes */}
      <Section title="Error Codes">
        <Table
          head={['Code', 'Description']}
          rows={[
            ['FILE_TOO_LARGE', 'File exceeds maxFileSize'],
            ['FILE_TOO_SMALL', 'File is below minFileSize'],
            ['INVALID_TYPE', 'File type not allowed (or blocked)'],
            ['MAX_FILES_EXCEEDED', 'maxFiles reached'],
            ['INVALID_DIMENSIONS', 'Image dimensions outside the limits'],
            ['VALIDATION_FAILED', 'A validator or onAdd rejected the file'],
            ['NETWORK_ERROR', 'Network request failed'],
            ['SERVER_ERROR', 'Server answered with a non-2xx status (statusCode and response are set)'],
            ['TIMEOUT', 'Request exceeded timeout'],
            ['CANCELLED', 'Upload was aborted'],
            ['CHUNK_FAILED', 'A chunk still failed after retryChunks retries'],
            ['UNKNOWN', 'Any other error (e.g. a throwing endpoint/headers function)'],
          ]}
        />
      </Section>
    </Page>
  )
}
