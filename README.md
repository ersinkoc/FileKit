# FileKit

Zero-dependency file upload toolkit with drag & drop, chunked transfers, progress tracking, and first-class React support.

[![npm version](https://img.shields.io/npm/v/@oxog/filekit.svg)](https://www.npmjs.com/package/@oxog/filekit)
[![bundle size](https://img.shields.io/bundlephobia/minzip/@oxog/filekit)](https://bundlephobia.com/package/@oxog/filekit)
[![license](https://img.shields.io/npm/l/@oxog/filekit.svg)](https://github.com/ersinkoc/filekit/blob/main/LICENSE)

## Features

- **Zero Dependencies** - No external runtime dependencies
- **TypeScript First** - Written in strict TypeScript with complete type definitions
- **Small Bundle** - `createUploader` ≈ 8 KB, React components + hooks ≈ 10.5 KB (minified + gzipped, tree-shaken)
- **Drag & Drop** - Built-in drop zone with visual feedback
- **Chunked Uploads** - Upload large files in chunks with parallel transfers, retries, pause/resume and resumable state
- **Progress Tracking** - Real-time upload progress with speed and ETA
- **Validation** - File size, type, and custom validators
- **Image Preview** - Generate thumbnails and compress images
- **React Integration** - First-class hooks and components

## Installation

```bash
npm install @oxog/filekit
```

## Quick Start

### Vanilla JavaScript

```typescript
import { createUploader } from '@oxog/filekit'

const uploader = createUploader({
  endpoint: '/api/upload',
  maxFileSize: 10 * 1024 * 1024, // 10MB
  allowedTypes: ['image/*', 'application/pdf'],
})

uploader.on('progress', ({ file, percentage }) => {
  console.log(`${file.name}: ${percentage}%`)
})

uploader.on('complete', (file) => {
  console.log(`Uploaded: ${file.name}`)
})

uploader.on('reject', (file, error) => {
  console.warn(`Rejected ${file.name}: ${error.message}`)
})

// Add files and upload
uploader.addFiles(files)
await uploader.uploadAll()
```

`progress` reports 0–99% while bytes are in flight; a file reaches 100% only
once the server has responded and it is `completed`.

### React

```tsx
import { useUploader, DropZone, FileList } from '@oxog/filekit/react'

function FileUpload() {
  const { files, addFiles, uploadAll, progress, isUploading } = useUploader({
    endpoint: '/api/upload',
    maxFileSize: 10 * 1024 * 1024,
  })

  return (
    <div>
      <DropZone onDrop={addFiles}>
        {({ isDragActive }) => (
          <div>{isDragActive ? 'Drop files here...' : 'Drag files here or click to browse'}</div>
        )}
      </DropZone>

      <FileList files={files} showPreview showProgress />

      <button onClick={() => void uploadAll()} disabled={isUploading}>
        {isUploading ? `Uploading... ${progress.percentage}%` : 'Upload All'}
      </button>
    </div>
  )
}
```

`<DropZone onDrop={...}>` hands the dropped/selected files to your callback (here the
`useUploader` instance). Without `onDrop`, pass `endpoint` and the DropZone uploads
with its own uploader. The React entry renders on the server (SSR) without touching
`window`/`document`.

## Documentation

Visit [filekit.oxog.dev](https://filekit.oxog.dev) for full documentation.

- [Getting Started](https://filekit.oxog.dev/docs/getting-started)
- [Upload Guide](https://filekit.oxog.dev/docs/upload)
- [Drop Zone](https://filekit.oxog.dev/docs/dropzone)
- [Validation](https://filekit.oxog.dev/docs/validation)
- [Chunked Upload](https://filekit.oxog.dev/docs/chunked)
- [Preview](https://filekit.oxog.dev/docs/preview)
- [React Integration](https://filekit.oxog.dev/docs/react)
- [API Reference](https://filekit.oxog.dev/docs/api)

## API Overview

### Core Functions

```typescript
import {
  createUploader,
  createDropZone,
  createValidator,
  createUploadQueue,
} from '@oxog/filekit'
```

### Preview Functions

```typescript
import {
  createImagePreview,
  getImageDimensions,
  compressImage,
} from '@oxog/filekit'
```

### Utility Functions

```typescript
import {
  isImage,
  isVideo,
  formatFileSize,
  parseFileSize,
  getFileExtension,
  readAsDataURL,
  readAsText,
} from '@oxog/filekit'
```

### React Hooks

```typescript
import {
  useUploader,
  useDropZone,
  useFileSelect,
  useImagePreview,
} from '@oxog/filekit/react'
```

### React Components

```typescript
import {
  DropZone,
  FileInput,
  FileList,
  UploadProgress,
  ImagePreview,
} from '@oxog/filekit/react'
```

## Configuration

### Uploader Options

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `endpoint` | `string \| (file) => string` | Required | Upload URL |
| `method` | `'POST' \| 'PUT' \| 'PATCH'` | `'POST'` | HTTP method |
| `fieldName` | `string` | `'file'` | Multipart field name for the file (or chunk) |
| `headers` | `object \| (file) => object` | `{}` | Custom request headers |
| `withCredentials` | `boolean` | `false` | Include cookies in requests |
| `timeout` | `number` | `0` | Request timeout in ms (0 = none) |
| `maxFileSize` | `number` | none | Max file size in bytes |
| `minFileSize` | `number` | none | Min file size in bytes |
| `maxFiles` | `number` | none | Max number of files |
| `allowedTypes` | `string[]` | all types | Accepted types (see below) |
| `blockedTypes` | `string[]` | none | Rejected types (same syntax) |
| `validators` | `Validator[]` | `[]` | Custom validators, run before upload |
| `autoUpload` | `boolean` | `false` | Upload as soon as a file is added |
| `sequential` | `boolean` | `false` | `uploadAll()` uploads one file at a time |
| `chunked` | `boolean` | `false` | Enable chunked uploads (see below) |
| `onReject` | `(file, error) => void` | - | A file was not added (validation, `maxFiles`, `onAdd`) |

`allowedTypes` / `blockedTypes` follow the HTML `accept` attribute: MIME types
(`application/pdf`), wildcards (`image/*`) and extensions (`.pdf`, `.tar.gz`, matched
case-insensitively against the file name). When the browser reports no MIME type, it
is derived from the extension. These checks are a convenience for users: file names
and types are client-controlled, so always validate (and never use the client file
name as a path) on the server.

For a concurrency-limited queue with retries, use `createUploadQueue({ ..., concurrent: 3, retries: 3 })`.

### Chunked Upload Options

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `chunked` | `boolean` | `false` | Enable chunked uploads |
| `chunkSize` | `number` | `1MB` | Size of each chunk in bytes |
| `parallelChunks` | `number` | `1` | Max chunk requests in flight |
| `retryChunks` | `number` | `3` | Retries per chunk (exponential backoff from 1s) |
| `chunkEndpoint` | `string` | `endpoint` | URL for chunk requests |
| `mergeEndpoint` | `string` | `endpoint` | URL for the final JSON merge request |

Each chunk is a multipart request with the fields `file` (or `fieldName`), `chunkIndex`,
`totalChunks`, `chunkOffset`, `fileId`, `fileName` and `fileSize`; see
[docs/chunked-uploads.md](docs/chunked-uploads.md) for the wire format, pause/resume
and `getState()` / `resumeFromState()`.

## Events

### Uploader Events

```typescript
uploader.on('add', (file) => {})
uploader.on('reject', (file, error) => {}) // file was not added
uploader.on('remove', (file) => {})
uploader.on('start', (file) => {})
uploader.on('progress', (progress) => {}) // { file, loaded, total, percentage, speed, remainingTime }
uploader.on('chunkComplete', (file, chunkIndex, totalChunks) => {})
uploader.on('complete', (file, response) => {})
uploader.on('error', (file, error) => {}) // not emitted for cancel()
uploader.on('pause', (file) => {})
uploader.on('resume', (file) => {})
uploader.on('cancel', (file) => {})
uploader.on('preview', (file) => {}) // generatePreview: file.preview/width/height are set
uploader.on('allComplete', (completedFiles) => {})
```

Non-chunked uploads are a single request: `pause()` aborts it and `resume()` starts it again.

### Drop Zone Callbacks

```typescript
const dropZone = createDropZone(element, {
  endpoint: '/api/upload',
  multiple: true,
  onDrop: (items, event) => {},
  onDragEnter: (event) => {},
  onDragOver: (event) => {},
  onDragLeave: (event) => {},
})

dropZone.uploader.on('reject', (file, error) => {})
dropZone.destroy() // removes listeners and the hidden input
```

## Browser Support

- Chrome 60+
- Firefox 55+
- Safari 12+
- Edge 79+

## License

MIT License - see [LICENSE](LICENSE) for details.

## Contributing

Contributions are welcome! Please run `npm run check` before submitting a pull request.

1. Fork the repository
2. Create your feature branch (`git checkout -b feature/amazing-feature`)
3. Commit your changes (`git commit -m 'Add some amazing feature'`)
4. Push to the branch (`git push origin feature/amazing-feature`)
5. Open a Pull Request
