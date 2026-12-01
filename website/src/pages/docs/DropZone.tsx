import { Link } from 'react-router-dom'
import CodeBlock from '../../components/CodeBlock'
import { Page, Section, P, C, Table, Bullets } from '../../components/DocsUI'

export default function DropZonePage() {
  return (
    <Page title="Drop Zone" intro="Turn any element into a drag and drop (and click to browse) upload area.">
      <Section title="Creating a Drop Zone">
        <P>
          <C>createDropZone(element, config)</C> attaches drag and drop and click handlers to an element and
          creates an uploader with the same config. Dropped or selected files are added to{' '}
          <C>dropZone.uploader</C>:
        </P>
        <CodeBlock
          code={`import { createDropZone } from '@oxog/filekit'

const element = document.getElementById('dropzone')!

const dropZone = createDropZone(element, {
  endpoint: '/api/upload',
  allowedTypes: ['image/*', 'application/pdf'],
  maxFileSize: 10 * 1024 * 1024,
  autoUpload: true,
  onDrop: (items) => {
    console.log(\`\${items.length} file(s) added\`)
  },
})

dropZone.uploader.on('complete', (file) => {
  console.log('Uploaded:', file.name)
})`}
          language="typescript"
          filename="dropzone.ts"
        />
      </Section>

      <Section title="Configuration Options">
        <P>
          All <Link to="/docs/upload" className="text-violet-400 hover:underline">uploader options</Link> (
          <C>endpoint</C> is required), plus:
        </P>
        <Table
          head={['Option', 'Type', 'Default', 'Description']}
          rows={[
            ['multiple', 'boolean', 'true', 'Accept several files; with false only the first dropped/selected file is used'],
            ['clickable', 'boolean', 'true', 'Open the file dialog when the element is clicked'],
            ['activeClass', 'string', '-', 'Class added while files are dragged over the element'],
            ['acceptClass', 'string', '-', 'Class added while the dragged files look acceptable'],
            ['rejectClass', 'string', '-', 'Class added while the dragged files do not match allowedTypes'],
            ['onDragEnter / onDragOver / onDragLeave', '(event: DragEvent) => void', '-', 'Drag callbacks'],
            ['onDrop', '(files: FileItem[], event: DragEvent) => void', '-', 'Called with the accepted files after a drop or a file dialog selection'],
          ]}
        />
        <P>
          During a drag the browser only exposes MIME types, not file names, so accept/reject feedback is
          based on <C>allowedTypes</C> MIME patterns; files with an unknown type (or matched only by an
          extension pattern) are shown as acceptable and validated on drop. <C>acceptDirectories</C> is
          deprecated and ignored.
        </P>
      </Section>

      <Section title="Drag Callbacks">
        <CodeBlock
          code={`import { createDropZone } from '@oxog/filekit'

const dropZone = createDropZone(element, {
  endpoint: '/api/upload',
  onDragEnter: () => console.log('Files entered the drop zone'),
  onDragOver: (event) => console.log('Dragging at', event.clientX, event.clientY),
  onDragLeave: () => console.log('Files left the drop zone'),
  onDrop: (items) => console.log('Added:', items.map((item) => item.name)),
})

// Files rejected by validation are reported by the uploader
dropZone.uploader.on('reject', (file, error) => {
  console.warn(\`\${file.name}: \${error.message}\`)
})`}
          language="typescript"
          filename="events.ts"
        />
        <P>
          <C>onDragEnter</C> fires once per drag entry (moving over child elements does not re-trigger it)
          and <C>onDragLeave</C> only when the drag leaves the element.
        </P>
      </Section>

      <Section title="Visual Feedback">
        <P>Let the drop zone toggle CSS classes during a drag:</P>
        <CodeBlock
          code={`import { createDropZone } from '@oxog/filekit'

const dropZone = createDropZone(element, {
  endpoint: '/api/upload',
  allowedTypes: ['image/*'],
  activeClass: 'drag-active',
  acceptClass: 'drag-accept',
  rejectClass: 'drag-reject',
})

// The same state is available as methods
console.log(dropZone.isDragActive(), dropZone.isDragAccept(), dropZone.isDragReject())`}
          language="typescript"
          filename="visual-feedback.ts"
        />
        <P>Example CSS for the drop zone:</P>
        <CodeBlock
          code={`.dropzone {
  border: 2px dashed #d1d5db;
  border-radius: 8px;
  padding: 40px;
  text-align: center;
  cursor: pointer;
  transition: all 0.2s ease;
}

.dropzone.drag-active {
  border-color: #8b5cf6;
  background-color: rgba(139, 92, 246, 0.05);
}

.dropzone.drag-accept {
  border-color: #10b981;
  background-color: rgba(16, 185, 129, 0.05);
}

.dropzone.drag-reject {
  border-color: #ef4444;
  background-color: rgba(239, 68, 68, 0.05);
}`}
          language="css"
          filename="dropzone.css"
        />
      </Section>

      <Section title="Methods">
        <CodeBlock
          code={`// Open the file dialog programmatically
dropZone.open()

// Drag state
dropZone.isDragActive()
dropZone.isDragAccept()
dropZone.isDragReject()

// The underlying uploader
dropZone.uploader.getFiles()
await dropZone.uploader.uploadAll()

// Remove listeners, the hidden input and the classes, and destroy the uploader
dropZone.destroy()`}
          language="typescript"
          filename="methods.ts"
        />
      </Section>

      <Section title="Accessibility">
        <P>
          The drop zone handles mouse clicks and drag and drop. It does not add keyboard handling or ARIA
          attributes; make the element focusable and open the dialog on <kbd className="px-2 py-1 bg-zinc-800 rounded text-zinc-300">Enter</kbd> or{' '}
          <kbd className="px-2 py-1 bg-zinc-800 rounded text-zinc-300">Space</kbd> yourself:
        </P>
        <CodeBlock
          code={`<div
  id="dropzone"
  class="dropzone"
  role="button"
  tabindex="0"
  aria-label="Upload files: drop files here or press Enter to browse"
>
  <p>Drag & drop files here, or click to browse</p>
</div>`}
          language="html"
          filename="accessibility.html"
        />
        <CodeBlock
          code={`element.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault()
    dropZone.open()
  }
})`}
          language="typescript"
          filename="keyboard.ts"
        />
      </Section>

      <Section title="Complete Example">
        <CodeBlock
          code={`import { createDropZone, formatFileSize, type FileItem } from '@oxog/filekit'

const dropElement = document.getElementById('dropzone')!
const fileListElement = document.getElementById('file-list')!
const uploadButton = document.getElementById('upload-btn') as HTMLButtonElement

const dropZone = createDropZone(dropElement, {
  endpoint: '/api/upload',
  allowedTypes: ['image/*', 'application/pdf'],
  maxFileSize: 10 * 1024 * 1024,
  maxFiles: 10,
  activeClass: 'drag-active',
  rejectClass: 'drag-reject',
  onDrop: () => render(),
})

const { uploader } = dropZone

function render() {
  fileListElement.replaceChildren(
    ...uploader.getFiles().map((file: FileItem) => {
      const li = document.createElement('li')
      li.textContent = \`\${file.name} (\${formatFileSize(file.size)}) - \${file.status} \${file.progress}%\`
      return li
    })
  )
  uploadButton.disabled = uploader.getFilesByStatus('pending').length === 0
}

uploader.on('progress', render)
uploader.on('complete', render)
uploader.on('error', render)
uploader.on('reject', (file, error) => alert(error.message))

uploadButton.addEventListener('click', () => {
  void uploader.uploadAll()
})

render()`}
          language="typescript"
          filename="complete-example.ts"
          showLineNumbers
        />
        <Bullets>
          <li>The click handler ignores the synthetic click on its own hidden input, so the file dialog opens normally.</li>
          <li><C>onDrop</C> is also called for files picked in the file dialog.</li>
        </Bullets>
      </Section>
    </Page>
  )
}
