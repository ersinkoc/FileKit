import CodeBlock from '../../components/CodeBlock'
import { Page, Section, P, C, Table } from '../../components/DocsUI'

export default function ReactGuide() {
  return (
    <Page title="React Integration" intro="Hooks and components for React 17+, exported from @oxog/filekit/react.">
      <Section title="Installation">
        <P>
          The React adapter is part of the main package (React is an optional peer dependency). It shares
          its core code with <C>@oxog/filekit</C>:
        </P>
        <CodeBlock code={`npm install @oxog/filekit`} language="bash" filename="terminal" />
        <CodeBlock
          code={`import {
  // Hooks
  useUploader,
  useDropZone,
  useFileSelect,
  useImagePreview,

  // Components
  DropZone,
  FileInput,
  FileList,
  UploadProgress,
  ImagePreview,

  // Context
  FileKitProvider,
  useFileKitContext,
} from '@oxog/filekit/react'`}
          language="typescript"
          filename="imports.ts"
        />
      </Section>

      <Section title="useUploader Hook">
        <P>
          <C>useUploader(config)</C> creates one uploader for the component (destroyed on unmount), keeps it
          in sync with the latest config/callbacks and re-renders on every upload event (and when a{' '}
          <C>generatePreview</C> preview is ready):
        </P>
        <CodeBlock
          code={`import { useUploader } from '@oxog/filekit/react'

function Uploader() {
  const {
    files,            // FileItem[]
    addFile,          // (file: File) => FileItem
    addFiles,         // (files: File[] | FileList) => FileItem[]
    removeFile,       // (fileId: string) => void
    removeAll,        // () => void
    upload,           // (fileId?: string) => Promise<void>
    uploadAll,        // () => Promise<void>
    pause,            // (fileId?: string) => void
    resume,           // (fileId?: string) => void
    cancel,           // (fileId?: string) => void, all uploads without an id
    retry,            // (fileId?: string) => void, all failed uploads without an id
    isUploading,      // boolean
    isPaused,         // boolean
    progress,         // OverallProgress
    getFilesByStatus, // (status: FileStatus) => FileItem[]
    setConfig,        // (config: Partial<UploaderConfig>) => void
    uploader,         // the underlying Uploader instance
  } = useUploader({
    endpoint: '/api/upload',
    maxFileSize: 10 * 1024 * 1024,
    allowedTypes: ['image/*', 'application/pdf'],
  })

  return (
    <div>
      <input type="file" multiple onChange={(e) => e.target.files && addFiles(e.target.files)} />
      <ul>
        {files.map((file) => (
          <li key={file.id}>
            {file.name} - {file.status} {file.progress}%
            <button onClick={() => removeFile(file.id)}>Remove</button>
          </li>
        ))}
      </ul>
      <button onClick={() => uploadAll()} disabled={isUploading}>
        Upload ({progress.percentage}%)
      </button>
      <button onClick={() => (isPaused ? resume() : pause())}>{isPaused ? 'Resume' : 'Pause'}</button>
      <button onClick={() => cancel()}>Cancel all</button>
      <button onClick={() => retry()}>Retry failed</button>
    </div>
  )
}`}
          language="tsx"
          filename="useUploader.tsx"
          showLineNumbers
        />
      </Section>

      <Section title="useUploader Options">
        <P>All uploader options are supported. The most common:</P>
        <Table
          head={['Option', 'Type', 'Description']}
          rows={[
            ['endpoint', 'string | (file) => string', 'Upload endpoint URL (required)'],
            ['maxFileSize', 'number', 'Maximum file size in bytes'],
            ['allowedTypes', 'string[]', 'Accepted MIME types, wildcards and extensions'],
            ['maxFiles', 'number', 'Maximum number of files'],
            ['autoUpload', 'boolean', 'Upload as soon as a file is added'],
            ['chunked', 'boolean', 'Upload in chunks (see Chunked Upload)'],
            ['onAdd', '(file: FileItem) => void | boolean | Promise<boolean>', 'File added; return false to reject it'],
            ['onReject', '(file: File, error: UploadError) => void', 'File rejected by validation'],
            ['onProgress', '(progress: UploadProgress) => void', 'Progress update'],
            ['onComplete', '(file: FileItem, response: unknown) => void', 'Upload completed'],
            ['onError', '(file: FileItem, error: UploadError) => void', 'Upload failed'],
            ['onAllComplete', '(files: FileItem[]) => void', 'No file has outstanding work any more'],
          ]}
        />
      </Section>

      <Section title="useDropZone Hook">
        <P>
          <C>useDropZone</C> returns props for your own drop area. Without <C>onFilesSelected</C> the files
          go to the hook's own uploader (then <C>endpoint</C> is required); with it, the files are handed
          to your callback instead:
        </P>
        <CodeBlock
          code={`import { useDropZone, useUploader } from '@oxog/filekit/react'

function DropArea() {
  const { files, addFiles, uploadAll } = useUploader({
    endpoint: '/api/upload',
    maxFileSize: 10 * 1024 * 1024,
  })

  const {
    getRootProps,
    getInputProps,
    isDragActive,
    isDragAccept,
    isDragReject,
    open,
  } = useDropZone({
    allowedTypes: ['image/*'],
    multiple: true,
    onFilesSelected: addFiles,
  })

  return (
    <div>
      <div
        {...getRootProps()}
        className={[
          'dropzone',
          isDragActive && 'active',
          isDragAccept && 'accept',
          isDragReject && 'reject',
        ].filter(Boolean).join(' ')}
      >
        <input {...getInputProps()} />
        {isDragActive ? <p>Drop the files here...</p> : <p>Drag files here, or click to select</p>}
      </div>
      <button onClick={open}>Browse...</button>
      <p>{files.length} file(s)</p>
      <button onClick={() => uploadAll()}>Upload</button>
    </div>
  )
}`}
          language="tsx"
          filename="useDropZone.tsx"
          showLineNumbers
        />
      </Section>

      <Section title="DropZone Component">
        <P>
          A ready-made drop zone with render props. Pass <C>onDrop</C> to hand the files to another
          uploader (e.g. <C>addFiles</C> from <C>useUploader</C>); otherwise it uploads with its own uploader
          and needs <C>endpoint</C>:
        </P>
        <CodeBlock
          code={`import { DropZone } from '@oxog/filekit/react'

function Upload() {
  return (
    <DropZone
      endpoint="/api/upload"
      allowedTypes={['image/*', 'application/pdf']}
      maxFileSize={10 * 1024 * 1024}
      maxFiles={5}
      autoUpload
      className="dropzone"
      activeClassName="dropzone--active"
      rejectClassName="dropzone--reject"
      onUploadComplete={(file, response) => console.log('Uploaded:', file.name, response)}
      onUploadError={(file, error) => console.error(file.name, error.message)}
    >
      {({ isDragActive, files, progress, open }) => (
        <div>
          <p>{isDragActive ? 'Drop here!' : 'Drag files or click to browse'}</p>
          <button type="button" onClick={(e) => { e.stopPropagation(); open() }}>
            Browse
          </button>
          <p>{files.length} file(s), {progress.percentage}%</p>
        </div>
      )}
    </DropZone>
  )
}`}
          language="tsx"
          filename="DropZone.tsx"
        />
      </Section>

      <Section title="FileInput Component">
        <P>
          A file input that checks <C>accept</C>, <C>maxFileSize</C> and <C>maxFiles</C> before calling{' '}
          <C>onChange</C> with the valid files; rejected files are passed to <C>onError</C>:
        </P>
        <CodeBlock
          code={`import { FileInput, useUploader } from '@oxog/filekit/react'

function Picker() {
  const { addFiles } = useUploader({ endpoint: '/api/upload' })

  return (
    <FileInput
      accept="image/*,.pdf"
      multiple
      maxFiles={5}
      maxFileSize={10 * 1024 * 1024}
      onChange={(files) => addFiles(files)}
      onError={(errors) => errors.forEach((e) => console.warn(e.file.name, e.code, e.message))}
      className="file-input"
    >
      <button type="button">Choose files</button>
    </FileInput>
  )
}`}
          language="tsx"
          filename="FileInput.tsx"
        />
      </Section>

      <Section title="FileList Component">
        <P>
          Lists files with preview, size, progress and status (all shown by default). The callbacks receive
          the <C>FileItem</C>:
        </P>
        <CodeBlock
          code={`import { FileList, useUploader } from '@oxog/filekit/react'

function Files() {
  const { files, removeFile, retry, cancel } = useUploader({
    endpoint: '/api/upload',
    generatePreview: true,
  })

  return (
    <>
      <FileList
        files={files}
        showPreview
        showProgress
        showSize
        showStatus
        previewSize={48}
        onRemove={(file) => removeFile(file.id)}
        onRetry={(file) => retry(file.id)}
        onCancel={(file) => cancel(file.id)}
      />

      {/* Or render each item yourself */}
      <FileList
        files={files}
        renderItem={(file, actions) => (
          <div>
            {file.preview && <img src={file.preview} alt="" width={40} />}
            <span>{file.name}</span>
            <progress value={file.progress} max={100} />
            {file.status === 'error' && <button onClick={actions.retry}>Retry</button>}
            <button onClick={actions.remove}>Remove</button>
          </div>
        )}
        onRemove={(file) => removeFile(file.id)}
        onRetry={(file) => retry(file.id)}
      />
    </>
  )
}`}
          language="tsx"
          filename="FileList.tsx"
        />
      </Section>

      <Section title="UploadProgress Component">
        <P>Displays an <C>OverallProgress</C> as a progress bar:</P>
        <CodeBlock
          code={`import { UploadProgress, useUploader } from '@oxog/filekit/react'

function Progress() {
  const { progress, isUploading } = useUploader({ endpoint: '/api/upload' })

  if (!isUploading) return null

  return (
    <UploadProgress
      progress={progress}
      showPercentage   // default true
      showSpeed        // default false
      showRemaining    // default false
      showFileCount    // default false
      showBytes        // default false
      className="upload-progress"
      barClassName="upload-progress__bar"
    />
  )
}`}
          language="tsx"
          filename="UploadProgress.tsx"
        />
      </Section>

      <Section title="useImagePreview Hook">
        <P>Creates a preview data URL for an image file (or <C>null</C> for other files):</P>
        <CodeBlock
          code={`import { useImagePreview } from '@oxog/filekit/react'

function Thumbnail({ file }: { file: File | null }) {
  const { preview, isLoading, error, dimensions } = useImagePreview(file, {
    maxWidth: 200,
    maxHeight: 200,
  })

  if (isLoading) return <div>Loading...</div>
  if (error) return <div>Error: {error.message}</div>
  if (!preview) return null

  return (
    <figure>
      <img src={preview} alt="Preview" />
      {dimensions && <figcaption>{dimensions.width}x{dimensions.height}</figcaption>}
    </figure>
  )
}`}
          language="tsx"
          filename="useImagePreview.tsx"
        />
      </Section>

      <Section title="ImagePreview Component">
        <CodeBlock
          code={`import { ImagePreview } from '@oxog/filekit/react'

function Preview({ file }: { file: File }) {
  return (
    <ImagePreview
      file={file}
      maxWidth={300}
      maxHeight={300}
      className="preview-image"
      alt={file.name}
      loading={<span>Loading...</span>}
      fallback={<span>No preview</span>}
      onLoad={(dimensions) => console.log('Preview size:', dimensions)}
      onError={(error) => console.error(error)}
    />
  )
}`}
          language="tsx"
          filename="ImagePreview.tsx"
        />
      </Section>

      <Section title="useFileSelect Hook">
        <P>Opens a file dialog without rendering an input yourself:</P>
        <CodeBlock
          code={`import { useFileSelect } from '@oxog/filekit/react'

function SelectButton() {
  const { open, files, clear } = useFileSelect({
    multiple: true,
    accept: 'image/*,.pdf',
    onSelect: (selected) => console.log('Selected:', selected.map((f) => f.name)),
  })

  return (
    <div>
      <button onClick={open}>Select files</button>
      {files.length > 0 && (
        <>
          <p>{files.length} file(s) selected</p>
          <button onClick={clear}>Clear</button>
        </>
      )}
    </div>
  )
}`}
          language="tsx"
          filename="useFileSelect.tsx"
        />
      </Section>

      <Section title="Complete Example">
        <CodeBlock
          code={`import { useUploader, DropZone, FileList, UploadProgress } from '@oxog/filekit/react'

export function FileUploader() {
  const {
    files,
    addFiles,
    removeFile,
    uploadAll,
    cancel,
    retry,
    progress,
    isUploading,
  } = useUploader({
    endpoint: '/api/upload',
    maxFileSize: 50 * 1024 * 1024,
    allowedTypes: ['image/*', 'video/*', 'application/pdf'],
    maxFiles: 20,
    generatePreview: true,
    onReject: (file, error) => alert(\`\${file.name}: \${error.message}\`),
    onAllComplete: (completed) => console.log(\`\${completed.length} file(s) uploaded\`),
  })

  const pending = files.filter((f) => f.status === 'pending').length

  return (
    <div className="uploader">
      <DropZone onDrop={addFiles} allowedTypes={['image/*', 'video/*', 'application/pdf']} className="dropzone">
        {({ isDragActive }) => (
          <p>{isDragActive ? 'Drop files here...' : 'Drag & drop files, or click to select'}</p>
        )}
      </DropZone>

      {isUploading && <UploadProgress progress={progress} showSpeed showRemaining />}

      <FileList
        files={files}
        onRemove={(file) => removeFile(file.id)}
        onRetry={(file) => retry(file.id)}
        onCancel={(file) => cancel(file.id)}
      />

      <button onClick={() => uploadAll()} disabled={isUploading || pending === 0}>
        Upload {pending} file(s)
      </button>
      {isUploading && <button onClick={() => cancel()}>Cancel</button>}
    </div>
  )
}`}
          language="tsx"
          filename="CompleteExample.tsx"
          showLineNumbers
        />
      </Section>

      <Section title="TypeScript Support">
        <P>Prop and result types are exported from <C>@oxog/filekit/react</C>, core types from <C>@oxog/filekit</C>:</P>
        <CodeBlock
          code={`import type {
  UseUploaderResult,
  UseDropZoneConfig,
  UseDropZoneResult,
  UseFileSelectResult,
  FileSelectOptions,
  UseImagePreviewResult,
  DropZoneProps,
  DropZoneRenderProps,
  FileInputProps,
  FileListProps,
  FileListActions,
  UploadProgressProps,
  ImagePreviewProps,
  FileKitProviderProps,
} from '@oxog/filekit/react'

import type {
  FileItem,
  FileStatus,
  UploadProgress,
  OverallProgress,
  UploadError,
  UploaderConfig,
} from '@oxog/filekit'

const config: UploaderConfig = { endpoint: '/api/upload' }
const isDone = (file: FileItem): boolean => file.status === 'completed'`}
          language="typescript"
          filename="types.ts"
        />
      </Section>
    </Page>
  )
}
