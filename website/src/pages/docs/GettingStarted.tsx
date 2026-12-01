import { Link } from 'react-router-dom'
import CodeBlock from '../../components/CodeBlock'
import { Page, Section, P, C, Table, Bullets } from '../../components/DocsUI'

export default function GettingStarted() {
  return (
    <Page title="Getting Started" intro="Learn how to install and use FileKit in your project.">
      <Section title="Installation">
        <P>Install FileKit using your preferred package manager:</P>
        <div className="space-y-4">
          <CodeBlock code="npm install @oxog/filekit" language="bash" filename="npm" />
          <CodeBlock code="yarn add @oxog/filekit" language="bash" filename="yarn" />
          <CodeBlock code="pnpm add @oxog/filekit" language="bash" filename="pnpm" />
        </div>
        <P>
          The package has no runtime dependencies. React is an optional peer dependency (React 17+), only
          needed for <C>@oxog/filekit/react</C>.
        </P>
      </Section>

      <Section title="Quick Start">
        <P>Create an uploader instance, listen to its events and add files from a file input:</P>
        <CodeBlock
          code={`import { createUploader } from '@oxog/filekit'

// Create an uploader instance
const uploader = createUploader({
  endpoint: '/api/upload',
  maxFileSize: 10 * 1024 * 1024, // 10MB
  allowedTypes: ['image/*', 'application/pdf'],
  maxFiles: 5,
})

// Listen to events
uploader.on('add', (file) => {
  console.log('File added:', file.name)
})

uploader.on('reject', (file, error) => {
  console.warn('Rejected:', file.name, error.code)
})

uploader.on('progress', ({ file, percentage }) => {
  console.log(\`\${file.name}: \${percentage}%\`)
})

uploader.on('complete', (file, response) => {
  console.log('Upload complete:', file.name, response)
})

uploader.on('error', (file, error) => {
  console.error('Upload failed:', file.name, error.message)
})

// Add files from an input element, then upload them
const input = document.querySelector<HTMLInputElement>('input[type="file"]')!
input.addEventListener('change', () => {
  if (!input.files) return
  uploader.addFiles(input.files)
  void uploader.uploadAll()
})`}
          language="typescript"
          filename="index.ts"
          showLineNumbers
        />
        <P>
          Each file is sent as <C>multipart/form-data</C> in the <C>file</C> field (change it with{' '}
          <C>fieldName</C>). The parsed JSON response (or the response text) is passed to{' '}
          <C>complete</C> and stored in <C>file.response</C>.
        </P>
      </Section>

      <Section title="React Quick Start">
        <P>FileKit provides React hooks and components in <C>@oxog/filekit/react</C>:</P>
        <CodeBlock
          code={`import { useUploader, DropZone, FileList } from '@oxog/filekit/react'

function FileUpload() {
  const {
    files,
    addFiles,
    uploadAll,
    removeFile,
    progress,
    isUploading,
  } = useUploader({
    endpoint: '/api/upload',
    maxFileSize: 10 * 1024 * 1024,
    allowedTypes: ['image/*'],
  })

  return (
    <div className="upload-container">
      {/* onDrop hands the files to the useUploader instance above */}
      <DropZone onDrop={addFiles} allowedTypes={['image/*']} multiple>
        {({ isDragActive }) => (
          <div className={isDragActive ? 'active' : ''}>
            {isDragActive
              ? 'Drop files here...'
              : 'Drag files here or click to browse'}
          </div>
        )}
      </DropZone>

      <FileList
        files={files}
        onRemove={(file) => removeFile(file.id)}
        showPreview
        showProgress
      />

      <button
        onClick={() => uploadAll()}
        disabled={isUploading || files.length === 0}
      >
        {isUploading
          ? \`Uploading... \${progress.percentage}%\`
          : 'Upload All'}
      </button>
    </div>
  )
}

export default FileUpload`}
          language="tsx"
          filename="FileUpload.tsx"
          showLineNumbers
        />
      </Section>

      <Section title="Configuration">
        <P>The most common options (see the <Link to="/docs/api" className="text-violet-400 hover:underline">API reference</Link> for all of them):</P>
        <Table
          head={['Option', 'Type', 'Default', 'Description']}
          rows={[
            ['endpoint', 'string | (file) => string', 'required', 'Upload URL or function returning the URL'],
            ['maxFileSize', 'number', 'no limit', 'Maximum file size in bytes'],
            ['allowedTypes', 'string[]', 'all types', 'Accepted types: MIME types, wildcards (image/*) and extensions (.pdf)'],
            ['maxFiles', 'number', 'no limit', 'Maximum number of files in the uploader'],
            ['autoUpload', 'boolean', 'false', 'Start uploading as soon as a file is added'],
            ['sequential', 'boolean', 'false', 'uploadAll() uploads one file at a time'],
            ['headers', 'object | (file) => object', 'none', 'Extra request headers'],
            ['withCredentials', 'boolean', 'false', 'Send cookies with cross-origin requests'],
          ]}
        />
      </Section>

      <Section title="Browser Support">
        <P>
          The package is compiled to ES2020 and uses <C>XMLHttpRequest</C>, <C>fetch</C>,{' '}
          <C>FormData</C> and <C>AbortController</C>, so it needs a browser with ES2020 support:
        </P>
        <Bullets>
          <li>Chrome / Edge 80+</li>
          <li>Firefox 74+</li>
          <li>Safari 13.1+</li>
        </Bullets>
      </Section>

      <section>
        <h2 className="text-2xl font-semibold text-white mb-4">Next Steps</h2>
        <div className="grid sm:grid-cols-2 gap-4">
          {[
            { to: '/docs/upload', title: 'Upload Guide', text: 'Learn about upload configuration and events' },
            { to: '/docs/dropzone', title: 'Drop Zone', text: 'Add drag and drop file uploads' },
            { to: '/docs/validation', title: 'Validation', text: 'Validate files before upload' },
            { to: '/docs/react', title: 'React Integration', text: 'Use hooks and components in React' },
          ].map((item) => (
            <Link
              key={item.to}
              to={item.to}
              className="block p-4 rounded-lg bg-zinc-900 border border-zinc-800 hover:border-violet-500/50 transition-colors"
            >
              <h3 className="text-white font-medium mb-1">{item.title}</h3>
              <p className="text-zinc-400 text-sm">{item.text}</p>
            </Link>
          ))}
        </div>
      </section>
    </Page>
  )
}
