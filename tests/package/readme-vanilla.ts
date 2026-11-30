// The README's vanilla example, type-checked against the packed archive.
import { createUploader } from '@oxog/filekit'

declare const files: File[]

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
void uploader.uploadAll()
