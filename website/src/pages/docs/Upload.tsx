import CodeBlock from '../../components/CodeBlock'
import { Page, Section, P, C, Table, Bullets } from '../../components/DocsUI'

export default function Upload() {
  return (
    <Page title="Upload" intro="The core uploader: adding files, uploading, events, progress, pause, cancel and retry.">
      <Section title="Creating an Uploader">
        <P>
          Use <C>createUploader</C> to create an uploader instance. <C>endpoint</C> is required; invalid
          options (for example a negative <C>maxFileSize</C> or <C>chunkSize: NaN</C>) throw immediately.
        </P>
        <CodeBlock
          code={`import { createUploader } from '@oxog/filekit'

const uploader = createUploader({
  endpoint: '/api/upload',
  maxFileSize: 10 * 1024 * 1024, // 10MB
  allowedTypes: ['image/*', 'application/pdf'],
  maxFiles: 10,
})`}
          language="typescript"
          filename="uploader.ts"
        />
      </Section>

      <Section title="Adding Files">
        <P>
          Add files with <C>addFile</C> or <C>addFiles</C>. Size, type and <C>maxFiles</C> are checked
          synchronously: <C>addFile</C> throws an <C>UploadError</C> for a rejected file, while{' '}
          <C>addFiles</C> skips it. Both report rejected files through the <C>reject</C> event and the{' '}
          <C>onReject</C> option.
        </P>
        <CodeBlock
          code={`// Add a single file (throws if the file is rejected)
const item = uploader.addFile(file)
console.log(item.id, item.name, item.status) // status: 'pending'

// Add multiple files (rejected files are skipped)
const items = uploader.addFiles(files)

// Rejected files are reported here
uploader.on('reject', (rejected, error) => {
  console.warn(\`\${rejected.name}: \${error.code} - \${error.message}\`)
})

// Get all files
const allFiles = uploader.getFiles()

// Get a specific file by ID
const sameItem = uploader.getFile(item.id)

// Get files by status
const pendingFiles = uploader.getFilesByStatus('pending')
const completedFiles = uploader.getFilesByStatus('completed')`}
          language="typescript"
          filename="adding-files.ts"
        />
      </Section>

      <Section title="Uploading Files">
        <P>
          Upload a single file or all files. <C>uploadAll()</C> uploads every file whose status is{' '}
          <C>pending</C>, <C>ready</C> or <C>error</C>, in parallel unless <C>sequential</C> is set.
          Image dimension limits and custom <C>validators</C> run right before the upload; a file that
          fails them ends in status <C>error</C>.
        </P>
        <CodeBlock
          code={`import { createUploader } from '@oxog/filekit'

// Upload a single file
await uploader.upload(fileItem.id)

// Upload all pending files (resolves when they have settled)
await uploader.uploadAll()

// Auto-upload when files are added
const autoUploader = createUploader({
  endpoint: '/api/upload',
  autoUpload: true,
})

// Sequential upload (one at a time)
const sequentialUploader = createUploader({
  endpoint: '/api/upload',
  sequential: true,
})`}
          language="typescript"
          filename="uploading.ts"
        />
      </Section>

      <Section title="Events">
        <P>
          <C>on()</C> returns an unsubscribe function; <C>off()</C> removes a handler. Every event has a
          matching callback option (<C>onAdd</C>, <C>onProgress</C>, <C>onComplete</C>, <C>onError</C>,{' '}
          <C>onReject</C>, <C>onAllComplete</C>, ...).
        </P>
        <CodeBlock
          code={`import type { FileItem } from '@oxog/filekit'

// File added
uploader.on('add', (file) => {
  console.log('Added:', file.name)
})

// Upload started
uploader.on('start', (file) => {
  console.log('Started:', file.name)
})

// Progress update (UploadProgress object)
uploader.on('progress', ({ file, loaded, total, percentage }) => {
  console.log(\`\${file.name}: \${percentage}% (\${loaded} / \${total} bytes)\`)
})

// Upload completed
uploader.on('complete', (file, response) => {
  console.log('Complete:', file.name, response)
})

// Upload failed
uploader.on('error', (file, error) => {
  console.error('Error:', file.name, error.code, error.message)
})

// Upload cancelled (cancel() / removeFile() do not emit 'error')
uploader.on('cancel', (file) => {
  console.log('Cancelled:', file.name)
})

// Fired once no file has outstanding work
uploader.on('allComplete', (completedFiles) => {
  console.log(\`\${completedFiles.length} file(s) uploaded\`)
})

// Unsubscribe
const unsubscribe = uploader.on('add', (file) => console.log(file.name))
unsubscribe()

// ...or with off()
const handler = (file: FileItem) => console.log(file.name)
uploader.on('remove', handler)
uploader.off('remove', handler)`}
          language="typescript"
          filename="events.ts"
        />
        <P>
          Other events: <C>remove</C>, <C>pause</C>, <C>resume</C>, <C>reject</C>,{' '}
          <C>chunkComplete</C> (chunked uploads) and <C>preview</C> (<C>generatePreview</C>: the
          file's preview is ready).
        </P>
      </Section>

      <Section title="Progress Tracking">
        <P>
          A file's <C>progress</C> goes from 0 to 99 while the request is in flight and becomes 100 only
          when the server has responded. Progress never goes backwards and never exceeds 100.
        </P>
        <CodeBlock
          code={`import { formatFileSize, formatSpeed, formatTime } from '@oxog/filekit'

// Overall progress across all files
const progress = uploader.getProgress()

console.log({
  totalFiles: progress.totalFiles,
  completedFiles: progress.completedFiles,
  failedFiles: progress.failedFiles,
  totalBytes: progress.totalBytes,
  uploadedBytes: progress.uploadedBytes,
  percentage: progress.percentage,
})

// Per-file progress events
uploader.on('progress', (p) => {
  console.log({
    name: p.file.name,
    percentage: p.percentage,
    uploaded: formatFileSize(p.loaded),
    speed: formatSpeed(p.speed), // bytes per second
    remaining: formatTime(p.remainingTime), // seconds
  })
})`}
          language="typescript"
          filename="progress.ts"
        />
      </Section>

      <Section title="Pause, Cancel and Retry">
        <Bullets>
          <li>
            <C>pause()</C> on a chunked upload lets in-flight chunks finish and sends the rest on{' '}
            <C>resume()</C>. A non-chunked upload is a single request: pausing aborts it and{' '}
            <C>resume()</C> starts it again from the beginning.
          </li>
          <li><C>cancel()</C> aborts the request and sets the status to <C>cancelled</C>.</li>
          <li>
            <C>retry()</C> re-uploads files with status <C>error</C> or <C>cancelled</C>. A failed chunked
            upload keeps its uploaded chunks and only sends the missing ones.
          </li>
          <li>Called without an ID, these methods apply to all matching files.</li>
        </Bullets>
        <CodeBlock
          code={`// Pause / resume one file or all files
uploader.pause(fileItem.id)
uploader.resume(fileItem.id)
uploader.pause()
uploader.resume()

// Cancel a specific upload, or every uploading/paused file
uploader.cancel(fileItem.id)
uploader.cancel()

// Retry a failed or cancelled upload, or all of them
uploader.retry(fileItem.id)
uploader.retry()`}
          language="typescript"
          filename="cancel-retry.ts"
        />
        <P>
          Failed chunks are retried automatically (<C>retryChunks</C>, default 3, with exponential backoff
          starting at 1s). Non-chunked uploads are not retried automatically; use <C>retry()</C> or an{' '}
          <C>createUploadQueue</C> with <C>retries</C>.
        </P>
      </Section>

      <Section title="File Management">
        <CodeBlock
          code={`// Remove a file (aborts its upload if one is running)
uploader.removeFile(fileItem.id)

// Remove all files
uploader.removeAll()

// Remove completed files
const completed = uploader.getFilesByStatus('completed')
completed.forEach((f) => uploader.removeFile(f.id))

// Attach metadata (sent with the merge request of chunked uploads)
const item = uploader.addFile(file)
item.metadata['category'] = 'documents'
item.metadata['userId'] = 123`}
          language="typescript"
          filename="file-management.ts"
        />
      </Section>

      <Section title="Dynamic Configuration">
        <P>
          <C>endpoint</C> and <C>headers</C> can be functions of the file. Extra form fields can be added
          with <C>transformRequest</C>.
        </P>
        <CodeBlock
          code={`import { createUploader } from '@oxog/filekit'

// Dynamic endpoint based on the file
const uploader = createUploader({
  endpoint: (file) => {
    const category = String(file.metadata['category'] ?? 'default')
    return \`/api/upload/\${category}\`
  },
})

// Dynamic headers and extra form fields
const uploaderWithAuth = createUploader({
  endpoint: '/api/upload',
  headers: () => ({
    Authorization: \`Bearer \${getAuthToken()}\`,
  }),
  transformRequest: (formData, file) => {
    formData.append('category', String(file.metadata['category'] ?? ''))
    return formData
  },
})

// Update configuration at runtime (validated; invalid values throw)
uploader.setConfig({
  maxFiles: 20,
  maxFileSize: 50 * 1024 * 1024, // 50MB
})

// Get current configuration
const config = uploader.getConfig()`}
          language="typescript"
          filename="dynamic-config.ts"
        />
      </Section>

      <Section title="Cleanup">
        <CodeBlock
          code={`// Abort running uploads (without error events), revoke blob: previews,
// remove all files and all event listeners
uploader.destroy()`}
          language="typescript"
          filename="cleanup.ts"
        />
      </Section>

      <section>
        <h2 className="text-2xl font-semibold text-white mb-4">File Item Properties</h2>
        <Table
          head={['Property', 'Type', 'Description']}
          rows={[
            ['id', 'string', 'Unique identifier for the file'],
            ['file', 'File', 'The File object (after transformFile, if set)'],
            ['name / size / type', 'string / number / string', 'File name, size in bytes and MIME type'],
            ['status', 'FileStatus', "'pending' | 'validating' | 'ready' | 'uploading' | 'processing' | 'completed' | 'error' | 'cancelled' | 'paused'"],
            ['progress', 'number', 'Upload progress (0-100; 100 only when completed)'],
            ['uploadedBytes', 'number', 'Bytes uploaded so far'],
            ['preview', 'string | undefined', 'Preview data URL (with generatePreview: true)'],
            ['chunks / totalChunks', 'ChunkInfo[] / number', 'Chunk layout of chunked uploads'],
            ['response', 'unknown', 'Parsed server response after upload'],
            ['error', 'UploadError | undefined', 'Error of a failed upload'],
            ['metadata', 'Record<string, unknown>', 'Custom metadata'],
            ['addedAt / startedAt / completedAt', 'Date', 'Timestamps'],
          ]}
        />
      </section>
    </Page>
  )
}
