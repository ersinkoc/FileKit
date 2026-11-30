# Chunked Uploads

FileKit supports chunked uploads for handling large files efficiently. This guide covers how to configure and use chunked uploads.

## Overview

Chunked uploads split large files into smaller pieces and upload them in parallel. This provides:

- **Resumable uploads**: If a connection drops, only the failed chunks need to be re-uploaded
- **Better reliability**: Smaller requests are less likely to fail
- **Parallel uploads**: Multiple chunks can be uploaded simultaneously
- **Progress granularity**: More accurate progress tracking

## Basic Configuration

```typescript
import { createUploader } from '@oxog/filekit'

const uploader = createUploader({
  endpoint: '/api/upload/chunk',
  chunked: true,
  chunkSize: 5 * 1024 * 1024, // 5MB chunks
  parallelChunks: 3,          // Upload 3 chunks at a time
  retryChunks: 3,             // Retry failed chunks 3 times
})
```

## Configuration Options

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `chunked` | `boolean` | `false` | Enable chunked uploads |
| `chunkSize` | `number` | `1048576` | Size of each chunk in bytes (1MB) |
| `parallelChunks` | `number` | `1` | Maximum number of chunk requests in flight |
| `retryChunks` | `number` | `3` | Retries per failed chunk (exponential backoff: 1s, 2s, 4s, ...) |
| `chunkEndpoint` | `string` | `endpoint` | URL for chunk requests |
| `mergeEndpoint` | `string` | `endpoint` | URL for the final merge request |
| `timeout` | `number` | `0` | Per-request timeout in ms (0 = none) |

Chunks are sliced lazily from the `File` (`file.slice(start, end)`), so large
files are never read into memory as a whole. A zero-byte file is sent as a
single empty chunk.

## Server Requirements

### Chunk requests

Each chunk is sent as `multipart/form-data` (method from `method`, default `POST`)
to `chunkEndpoint` (or `endpoint`) with these fields:

| Field | Description |
|-------|-------------|
| `file` (or `fieldName`) | The chunk bytes |
| `chunkIndex` | Zero-based chunk index |
| `totalChunks` | Number of chunks |
| `chunkOffset` | Byte offset of this chunk in the file |
| `fileId` | Upload id (stable across `resumeFromState`) |
| `fileName` | Client-provided file name — **never trust it**: sanitize it server-side |
| `fileSize` | Total file size in bytes |

Chunks may arrive in any order (and, after a network error, a chunk may be sent
again); write each one at `chunkOffset`.

### Merge request

After every chunk succeeded, a JSON `POST` is sent to `mergeEndpoint` (or `endpoint`):

```json
{ "fileId": "...", "fileName": "...", "totalChunks": 3, "fileSize": 12345, "metadata": {} }
```

Its response body (JSON, text, or empty) becomes `file.response`.

### Example Server Handler (Express + multer)

```javascript
import multer from 'multer'
import fs from 'node:fs'
import path from 'node:path'

const upload = multer({ storage: multer.memoryStorage() })

app.post('/api/upload/chunk', upload.single('file'), (req, res) => {
  if (req.is('application/json')) return res.status(400).end()
  const { fileId, chunkOffset } = req.body
  // Never use the client file name for paths: derive the storage name yourself
  const target = path.join('uploads', `${fileId.replace(/[^\w-]/g, '')}.part`)
  const fd = fs.openSync(target, fs.existsSync(target) ? 'r+' : 'w')
  fs.writeSync(fd, req.file.buffer, 0, req.file.size, Number(chunkOffset))
  fs.closeSync(fd)
  res.json({ ok: true })
})

app.post('/api/upload/merge', express.json(), (req, res) => {
  const { fileId, fileSize } = req.body
  const part = path.join('uploads', `${String(fileId).replace(/[^\w-]/g, '')}.part`)
  if (fs.statSync(part).size !== fileSize) return res.status(409).json({ error: 'incomplete' })
  res.json({ success: true })
})
```

## Tracking Progress

Chunked uploads emit additional events for granular progress tracking:

```typescript
uploader.on('chunkComplete', (file, chunkIndex, totalChunks) => {
  console.log(`Chunk ${chunkIndex + 1}/${totalChunks} complete`)
})

uploader.on('progress', (progress) => {
  console.log(`${progress.percentage}% - ${progress.currentChunk}/${progress.totalChunks}`)
})
```

## Pause and Resume

```typescript
// Pause: in-flight chunks finish, no new chunks start
uploader.pause(fileId)

// Resume: continues with the chunks that are not uploaded yet
uploader.resume(fileId)
```

`retry(fileId)` after a failed chunked upload also re-sends only the missing
chunks. `cancel(fileId)` aborts in-flight requests; a later `retry` starts over.

## Saving and Restoring State

For resumability across sessions, save the state and restore it on a new
`FileItem` for the same file:

```typescript
// Get current state
const state = uploader.getState(fileId)

// Save to localStorage
localStorage.setItem(`upload-${file.name}`, JSON.stringify(state))

// Later (e.g. after a reload), add the same file again and restore state
const item = uploader.addFile(file)
const savedState = JSON.parse(localStorage.getItem(`upload-${file.name}`))
uploader.resumeFromState(item.id, savedState) // throws if it does not match the file
await uploader.upload(item.id) // only the missing chunks are sent, with the saved fileId
```

### UploadState Structure

```typescript
interface UploadState {
  fileId: string          // server-side upload id, sent again as `fileId`
  fileName: string
  fileSize: number
  uploadedBytes: number
  chunks: ChunkInfo[]     // { index, start, end, size, uploaded, retries }
  metadata: Record<string, unknown>
}
```

## Best Practices

1. **Choose appropriate chunk size**: 1-10MB is typically optimal. Larger chunks mean fewer requests but more data to re-upload on failure.

2. **Match parallel chunks to connection**: 3-5 parallel chunks works well for most connections. Too many can overwhelm slower connections.

3. **Implement server-side chunk tracking**: The server should track which chunks have been received to support resume.

4. **Handle partial uploads**: Implement cleanup for incomplete uploads that are abandoned.

5. **Use unique file IDs**: FileKit generates unique IDs, but you may want to include user-specific prefixes for your server.

## Example: Full Implementation

```typescript
import { createUploader, formatFileSize } from '@oxog/filekit'

const uploader = createUploader({
  endpoint: '/api/upload/chunk',
  chunked: true,
  chunkSize: 5 * 1024 * 1024,
  parallelChunks: 3,
  retryChunks: 3,
})

// Track progress
uploader.on('progress', (progress) => {
  const { file, percentage, currentChunk, totalChunks, speed, remainingTime } = progress
  console.log(`${file.name}: ${percentage}%`)
  console.log(`Chunk ${currentChunk}/${totalChunks}`)
  console.log(`Speed: ${formatFileSize(speed)}/s`)
  console.log(`ETA: ${Math.round(remainingTime)}s`)
})

// Handle chunk completion
uploader.on('chunkComplete', (file, chunkIndex, totalChunks) => {
  // Save state for resumability
  const state = uploader.getState(file.id)
  localStorage.setItem(`upload-${file.id}`, JSON.stringify(state))
})

// Handle completion
uploader.on('complete', (file) => {
  console.log(`Upload complete: ${file.name}`)
  localStorage.removeItem(`upload-${file.id}`)
})

// Handle errors
uploader.on('error', (file, error) => {
  console.error(`Upload failed: ${file.name}`, error)
  // State is preserved, can retry later
})

// Add file and start upload
const fileInput = document.querySelector('input[type="file"]')
fileInput.addEventListener('change', (e) => {
  const files = e.target.files
  uploader.addFiles(files)
  uploader.uploadAll()
})
```
