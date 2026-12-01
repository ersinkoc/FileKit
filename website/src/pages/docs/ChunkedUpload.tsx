import CodeBlock from '../../components/CodeBlock'
import { Page, Section, P, C, Table, Bullets } from '../../components/DocsUI'

export default function ChunkedUpload() {
  return (
    <Page title="Chunked Upload" intro="Upload large files in chunks, with parallel requests, per-chunk retries, pause/resume and resumable state.">
      <Section title="Why Chunked Uploads?">
        <P>Chunked uploads split a file into smaller requests:</P>
        <Bullets>
          <li><strong>Reliability</strong> - if a chunk fails, only that chunk is retried</li>
          <li><strong>Resumability</strong> - uploaded chunks are remembered, so a paused, failed or saved upload continues with the missing chunks</li>
          <li><strong>Memory</strong> - each request only references a slice of the file (<C>File.slice</C>); the file is never read into memory as a whole</li>
          <li><strong>Request limits</strong> - each request stays below server body-size and timeout limits</li>
        </Bullets>
      </Section>

      <Section title="Basic Usage">
        <P>Set <C>chunked: true</C>. Every file added to this uploader is then sent in chunks:</P>
        <CodeBlock
          code={`import { createUploader } from '@oxog/filekit'

const uploader = createUploader({
  endpoint: '/api/upload',
  chunked: true,
  chunkSize: 5 * 1024 * 1024, // 5MB chunks
})

const item = uploader.addFile(largeFile)
await uploader.upload(item.id)`}
          language="typescript"
          filename="basic.ts"
        />
      </Section>

      <Section title="Configuration Options">
        <P>Chunking is configured with top-level uploader options:</P>
        <Table
          head={['Option', 'Type', 'Default', 'Description']}
          rows={[
            ['chunked', 'boolean', 'false', 'Upload files in chunks'],
            ['chunkSize', 'number', '1MB (1048576)', 'Size of each chunk in bytes'],
            ['parallelChunks', 'number', '1', 'Maximum number of chunk requests in flight at the same time'],
            ['retryChunks', 'number', '3', 'Retries per chunk, with exponential backoff (1s, 2s, 4s, ...)'],
            ['chunkEndpoint', 'string', 'endpoint', 'URL for chunk requests'],
            ['mergeEndpoint', 'string', 'endpoint', 'URL for the final merge request'],
          ]}
        />
        <P>
          <C>fieldName</C>, <C>method</C>, <C>headers</C>, <C>withCredentials</C>, <C>timeout</C> (per
          request) and <C>transformRequest</C> apply to chunk requests as well.
        </P>
      </Section>

      <Section title="Advanced Configuration">
        <CodeBlock
          code={`import { createUploader } from '@oxog/filekit'

const uploader = createUploader({
  endpoint: '/api/upload',
  chunked: true,
  chunkSize: 10 * 1024 * 1024, // 10MB
  parallelChunks: 3,           // up to 3 chunk requests at once
  retryChunks: 5,              // retry each chunk up to 5 times
  chunkEndpoint: '/api/upload/chunk',
  mergeEndpoint: '/api/upload/complete',
  timeout: 60_000,             // per request
  headers: { Authorization: 'Bearer <token>' },
})`}
          language="typescript"
          filename="advanced.ts"
        />
        <P>
          To chunk only large files, use two uploaders (or call <C>setConfig({'{'} chunked {'}'})</C> before
          uploading); there is no size threshold option.
        </P>
      </Section>

      <Section title="Chunk Events">
        <P>
          <C>chunkComplete</C> fires after each successful chunk. <C>progress</C> is updated per completed
          chunk and includes <C>currentChunk</C> (chunks done) and <C>totalChunks</C>:
        </P>
        <CodeBlock
          code={`uploader.on('chunkComplete', (file, chunkIndex, totalChunks) => {
  console.log(\`\${file.name}: chunk \${chunkIndex + 1}/\${totalChunks} uploaded\`)
})

uploader.on('progress', ({ file, percentage, currentChunk, totalChunks }) => {
  console.log(\`\${file.name}: \${percentage}% (\${currentChunk}/\${totalChunks} chunks)\`)
})

uploader.on('error', (file, error) => {
  // A chunk that still fails after retryChunks retries fails the upload
  // with code CHUNK_FAILED (statusCode is set for HTTP errors)
  console.error(file.name, error.code, error.statusCode, error.message)
})`}
          language="typescript"
          filename="events.ts"
        />
      </Section>

      <Section title="Chunk Info Object">
        <P>The chunk layout is available as <C>file.chunks</C>:</P>
        <Table
          head={['Property', 'Type', 'Description']}
          rows={[
            ['index', 'number', 'Zero-based chunk index'],
            ['start', 'number', 'Start byte offset in the file'],
            ['end', 'number', 'End byte offset (exclusive)'],
            ['size', 'number', 'Size of this chunk in bytes'],
            ['uploaded', 'boolean', 'Whether the chunk was uploaded successfully'],
            ['retries', 'number', 'Number of retries so far'],
          ]}
        />
      </Section>

      <Section title="Wire Format">
        <P>
          Each chunk is a <C>multipart/form-data</C> request (default method <C>POST</C>) to{' '}
          <C>chunkEndpoint</C> with these fields:
        </P>
        <Table
          head={['Field', 'Description']}
          rows={[
            ['file', 'The chunk bytes (field name = fieldName option, file name = original name)'],
            ['chunkIndex', 'Chunk index (0-based)'],
            ['totalChunks', 'Total number of chunks'],
            ['chunkOffset', 'Byte offset of the chunk in the file'],
            ['fileId', 'Upload identifier (the same for all chunks of a file)'],
            ['fileName', 'Original file name'],
            ['fileSize', 'Total file size in bytes'],
          ]}
        />
        <P>
          Chunks can arrive in any order when <C>parallelChunks</C> is above 1. A zero-byte file is sent as
          one empty chunk. After all chunks succeeded, FileKit sends a <C>POST</C> to{' '}
          <C>mergeEndpoint</C> with a JSON body{' '}
          <C>{'{ fileId, fileName, totalChunks, fileSize, metadata }'}</C>. The merge response (JSON, text or
          empty) becomes the file's <C>response</C>.
        </P>
      </Section>

      <Section title="Server-Side Implementation">
        <P>
          An example Express server (using <C>multer</C> for the multipart parsing) that writes each chunk
          at its offset and finishes the file on merge:
        </P>
        <CodeBlock
          code={`import express from 'express'
import multer from 'multer'
import { open, rename, stat, mkdir } from 'node:fs/promises'
import path from 'node:path'

const app = express()
const upload = multer({ storage: multer.memoryStorage() })
const UPLOAD_DIR = path.resolve('uploads')
await mkdir(UPLOAD_DIR, { recursive: true })

// fileId comes from the client: never use it in a path unchecked
const partPath = (fileId: string) => {
  if (!/^[\\w-]+$/.test(fileId)) throw new Error('invalid fileId')
  return path.join(UPLOAD_DIR, \`\${fileId}.part\`)
}

// Chunk requests (multipart/form-data)
app.post('/api/upload/chunk', upload.single('file'), async (req, res) => {
  try {
    const { fileId, chunkOffset } = req.body as Record<string, string>
    const offset = Number(chunkOffset)
    if (!req.file || !Number.isInteger(offset) || offset < 0) {
      res.status(400).json({ error: 'bad chunk' })
      return
    }
    const file = partPath(fileId)
    await (await open(file, 'a')).close() // create the file if it is missing
    const handle = await open(file, 'r+')
    try {
      await handle.write(req.file.buffer, 0, req.file.size, offset)
    } finally {
      await handle.close()
    }
    res.json({ ok: true })
  } catch {
    res.status(400).json({ error: 'bad chunk' })
  }
})

// Merge request (JSON)
app.post('/api/upload/complete', express.json(), async (req, res) => {
  try {
    const { fileId, fileName, fileSize } = req.body as {
      fileId: string
      fileName: string
      fileSize: number
    }
    const { size } = await stat(partPath(fileId))
    if (size !== fileSize) {
      res.status(409).json({ error: \`expected \${fileSize} bytes, got \${size}\` })
      return
    }
    const finalName = \`\${fileId}-\${path.basename(fileName)}\`
    await rename(partPath(fileId), path.join(UPLOAD_DIR, finalName))
    res.json({ ok: true, file: finalName, size })
  } catch {
    res.status(400).json({ error: 'merge failed' })
  }
})

app.listen(3000)`}
          language="typescript"
          filename="server.ts"
          showLineNumbers
        />
      </Section>

      <Section title="Resumable Uploads">
        <P>
          Within a page session, <C>pause()</C>/<C>resume()</C> and <C>retry()</C> after an error continue
          with the missing chunks. To resume after a page reload, save <C>getState()</C> and restore it
          with <C>resumeFromState()</C> on the re-selected file; the next <C>upload()</C> only sends the
          chunks that are not marked as uploaded, using the saved <C>fileId</C>:
        </P>
        <CodeBlock
          code={`import { createUploader, type UploadState } from '@oxog/filekit'

const uploader = createUploader({
  endpoint: '/api/upload',
  chunked: true,
  chunkSize: 5 * 1024 * 1024,
})

// Save the state after every chunk
uploader.on('chunkComplete', (file) => {
  const state = uploader.getState(file.id)
  if (state) {
    localStorage.setItem(\`upload:\${file.name}:\${file.size}\`, JSON.stringify(state))
  }
})

uploader.on('complete', (file) => {
  localStorage.removeItem(\`upload:\${file.name}:\${file.size}\`)
})

// Later (e.g. after a reload): the user selects the same file again
async function uploadWithResume(selected: File) {
  const item = uploader.addFile(selected)
  const saved = localStorage.getItem(\`upload:\${selected.name}:\${selected.size}\`)
  if (saved) {
    // Throws if the state does not match the file (size / chunk layout)
    uploader.resumeFromState(item.id, JSON.parse(saved) as UploadState)
  }
  await uploader.upload(item.id) // only missing chunks are sent
}`}
          language="typescript"
          filename="resumable.ts"
        />
      </Section>

      <Section title="Best Practices">
        <Bullets>
          <li><strong>Chunk size</strong> - stay below your server's request body limit; smaller chunks mean more requests, larger chunks mean more data to re-send on a retry.</li>
          <li><strong>Parallel chunks</strong> - the default is 1; a few parallel requests can improve throughput, but your server must accept chunks in any order (use <C>chunkOffset</C>).</li>
          <li><strong>Validate on the server</strong> - treat <C>fileId</C> and <C>fileName</C> as untrusted input and check the final size in the merge handler.</li>
          <li><strong>Cleanup</strong> - delete incomplete <C>.part</C> files on the server after some time.</li>
        </Bullets>
      </Section>
    </Page>
  )
}
