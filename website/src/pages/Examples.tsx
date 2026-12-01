import { Link } from 'react-router-dom'
import { Upload, Image, FileText, Video, Layers, Zap } from 'lucide-react'

const examples = [
  {
    icon: Upload,
    title: 'Basic Upload',
    description: 'Simple file upload with progress tracking and validation.',
    code: `import { createUploader } from '@oxog/filekit'

const uploader = createUploader({
  endpoint: '/api/upload',
  maxFileSize: 10 * 1024 * 1024,
})

uploader.on('progress', ({ file, percentage }) => {
  console.log(\`\${file.name}: \${percentage}%\`)
})

uploader.addFile(file)
await uploader.uploadAll()`,
  },
  {
    icon: Image,
    title: 'Image Gallery',
    description: 'Upload images with preview thumbnails and compression.',
    code: `import { createUploader, createImagePreview, compressImage } from '@oxog/filekit'

const uploader = createUploader({
  endpoint: '/api/upload',
  allowedTypes: ['image/*'],
  // Compress before upload (the upload waits for the promise)
  transformFile: (file) => compressImage(file, { maxWidth: 1920, quality: 0.8 }),
})

uploader.on('add', async (item) => {
  // Generate a thumbnail of the compressed file
  const preview = await createImagePreview(item.file, {
    maxWidth: 200,
    maxHeight: 200,
  })
  displayThumbnail(item.id, preview.url)
})`,
  },
  {
    icon: Layers,
    title: 'Drag and Drop',
    description: 'Drop zone with visual feedback that feeds an uploader.',
    code: `import { createDropZone } from '@oxog/filekit'

const dropZone = createDropZone(element, {
  endpoint: '/api/upload',
  allowedTypes: ['image/*', 'application/pdf'],
  multiple: true,
  activeClass: 'drag-active',
  rejectClass: 'drag-reject',
  onDrop: (items) => {
    console.log('Added:', items.map((item) => item.name))
    void dropZone.uploader.uploadAll()
  },
})`,
  },
  {
    icon: Video,
    title: 'Large File Upload',
    description: 'Chunked upload for large video files with resume support.',
    code: `import { createUploader } from '@oxog/filekit'

const uploader = createUploader({
  endpoint: '/api/upload',
  allowedTypes: ['video/*'],
  chunked: true,
  chunkSize: 10 * 1024 * 1024, // 10MB
  parallelChunks: 3,
  retryChunks: 5,
})

uploader.on('chunkComplete', (file, chunkIndex, totalChunks) => {
  console.log(\`Chunk \${chunkIndex + 1}/\${totalChunks}\`)
  // Persist the state to resume later with resumeFromState()
  saveProgress(file.id, uploader.getState(file.id))
})`,
  },
  {
    icon: FileText,
    title: 'Form Integration',
    description: 'Integrate file uploads with form submissions.',
    code: `import { createUploader } from '@oxog/filekit'

const form = document.querySelector('form')!
const uploader = createUploader({
  endpoint: '/api/upload',
  autoUpload: false,
})

form.addEventListener('submit', async (e) => {
  e.preventDefault()

  // Upload files first
  await uploader.uploadAll()

  // IDs returned by the server (here: responses like { id: string })
  const fileIds = uploader
    .getFilesByStatus('completed')
    .map((f) => (f.response as { id: string }).id)

  // Submit form with file IDs
  const data = new FormData(form)
  fileIds.forEach((id) => data.append('files', id))
  await fetch(form.action, { method: 'POST', body: data })
})`,
  },
  {
    icon: Zap,
    title: 'React Component',
    description: 'React implementation with hooks.',
    code: `import { useUploader, DropZone, FileList } from '@oxog/filekit/react'

function FileUpload() {
  const {
    files,
    addFiles,
    uploadAll,
    progress,
    isUploading,
  } = useUploader({
    endpoint: '/api/upload',
    maxFileSize: 10 * 1024 * 1024,
  })

  return (
    <div>
      <DropZone onDrop={addFiles}>
        Drop files here
      </DropZone>
      <FileList files={files} showPreview />
      <button onClick={() => uploadAll()} disabled={isUploading}>
        Upload ({progress.percentage}%)
      </button>
    </div>
  )
}`,
  },
]

export default function Examples() {
  return (
    <div className="py-16">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="text-center mb-16">
          <h1 className="text-3xl font-bold text-white mb-4">Examples</h1>
          <p className="text-zinc-400 max-w-2xl mx-auto">
            Explore common use cases and patterns for FileKit.
          </p>
        </div>

        <div className="grid gap-8 md:grid-cols-2 lg:grid-cols-3">
          {examples.map((example) => (
            <div
              key={example.title}
              className="bg-zinc-900/50 rounded-xl border border-zinc-800 overflow-hidden hover:border-zinc-700 transition-colors"
            >
              <div className="p-6">
                <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-violet-500/10 mb-4">
                  <example.icon className="h-5 w-5 text-violet-400" />
                </div>
                <h3 className="text-lg font-semibold text-white mb-2">{example.title}</h3>
                <p className="text-zinc-400 text-sm mb-4">{example.description}</p>
              </div>
              <div className="bg-zinc-950 border-t border-zinc-800">
                <pre className="p-4 overflow-x-auto text-xs">
                  <code className="text-zinc-400">{example.code}</code>
                </pre>
              </div>
            </div>
          ))}
        </div>

        <div className="mt-16 text-center">
          <p className="text-zinc-400 mb-4">
            Ready to build something amazing?
          </p>
          <Link
            to="/docs/getting-started"
            className="inline-flex items-center justify-center px-6 py-3 rounded-lg bg-violet-500 text-white font-medium hover:bg-violet-600 transition-colors"
          >
            Get Started
          </Link>
        </div>
      </div>
    </div>
  )
}
