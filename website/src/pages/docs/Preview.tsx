import CodeBlock from '../../components/CodeBlock'
import { Page, Section, P, C, Bullets } from '../../components/DocsUI'

export default function Preview() {
  return (
    <Page title="Preview" intro="Image previews, dimensions, compression, file readers and file helpers.">
      <Section title="Image Preview">
        <P>
          <C>createImagePreview</C> draws a resized copy of an image on a canvas and returns it as a data
          URL with its size. It rejects with <C>File is not an image</C> for other files:
        </P>
        <CodeBlock
          code={`import { createImagePreview } from '@oxog/filekit'

const preview = await createImagePreview(imageFile)

const img = document.createElement('img')
img.src = preview.url // data:image/jpeg;base64,...
img.width = preview.width
img.height = preview.height
document.body.appendChild(img)`}
          language="typescript"
          filename="preview.ts"
        />
      </Section>

      <Section title="Preview Options">
        <P>
          The preview keeps the aspect ratio and fits inside <C>maxWidth</C> x <C>maxHeight</C> (default
          200 x 200, JPEG, quality 0.8). Smaller images are not enlarged.
        </P>
        <CodeBlock
          code={`import { createImagePreview, createBlobPreview } from '@oxog/filekit'

const preview = await createImagePreview(imageFile, {
  maxWidth: 300,
  maxHeight: 300,
  quality: 0.9,      // 0 - 1, for JPEG/WebP
  type: 'image/webp', // 'image/jpeg' | 'image/png' | 'image/webp'
})

// Faster: an object URL of the original file (no resizing; width/height are 0).
// Call revoke() when you no longer need it.
const blobPreview = createBlobPreview(imageFile)
console.log(blobPreview.url) // blob:...
blobPreview.revoke()`}
          language="typescript"
          filename="options.ts"
        />
      </Section>

      <Section title="Image Dimensions">
        <CodeBlock
          code={`import { getImageDimensions, calculateFitDimensions } from '@oxog/filekit'

const { width, height } = await getImageDimensions(imageFile)
console.log(\`Image size: \${width}x\${height}\`)

// Fit 4000x3000 into 1920x1080, keeping the aspect ratio
calculateFitDimensions(4000, 3000, 1920, 1080) // { width: 1440, height: 1080 }`}
          language="typescript"
          filename="dimensions.ts"
        />
      </Section>

      <Section title="Image Compression">
        <P>
          <C>compressImage</C> resizes an image to fit <C>maxWidth</C> x <C>maxHeight</C> (default 1920 x
          1080) and re-encodes it (default <C>image/jpeg</C>, quality 0.8). The returned <C>File</C> gets the
          extension of the output type, e.g. <C>photo.png</C> becomes <C>photo.jpeg</C>.
        </P>
        <CodeBlock
          code={`import { compressImage, formatFileSize } from '@oxog/filekit'

const compressed = await compressImage(imageFile, {
  maxWidth: 1920,
  maxHeight: 1080,
  quality: 0.8,
  type: 'image/jpeg',
})

console.log(\`\${formatFileSize(imageFile.size)} -> \${formatFileSize(compressed.size)}\`)`}
          language="typescript"
          filename="compress.ts"
        />
        <P>Compress every image before it is uploaded with <C>transformFile</C> (sync or async):</P>
        <CodeBlock
          code={`import { createUploader, compressImage, isImage } from '@oxog/filekit'

const uploader = createUploader({
  endpoint: '/api/upload',
  transformFile: (file) => (isImage(file) ? compressImage(file, { maxWidth: 2048 }) : file),
})`}
          language="typescript"
          filename="compress-before-upload.ts"
        />
      </Section>

      <Section title="Reading File Contents">
        <CodeBlock
          code={`import { readAsDataURL, readAsText, readAsArrayBuffer, readAsJSON } from '@oxog/filekit'

const dataUrl = await readAsDataURL(file) // 'data:...;base64,...'
const text = await readAsText(file) // UTF-8 by default
const latin1 = await readAsText(file, 'iso-8859-1')
const buffer = await readAsArrayBuffer(file)
const config = await readAsJSON<{ name: string }>(file) // throws on invalid JSON

console.log(dataUrl.length, text, latin1, buffer.byteLength, config.name)`}
          language="typescript"
          filename="reading.ts"
        />
      </Section>

      <Section title="File Utilities">
        <CodeBlock
          code={`import {
  isImage,
  isVideo,
  isAudio,
  isPDF,
  getFileExtension,
  getFileCategory,
  getMimeType,
  getExtensionFromMime,
  formatFileSize,
  parseFileSize,
  formatSpeed,
  formatTime,
} from '@oxog/filekit'

const photo = new File([''], 'Holiday.JPG', { type: 'image/jpeg' })

isImage(photo) // true
isVideo(photo) // false
isAudio(photo) // false
isPDF(photo) // false

getFileExtension(photo) // 'jpg'
getFileExtension('archive.tar.gz') // 'gz'
getFileCategory(photo) // 'image' ('image' | 'video' | 'audio' | 'document' | 'archive' | 'other')

getMimeType('pdf') // 'application/pdf'
getExtensionFromMime('image/png') // 'png'

formatFileSize(1536) // '1.50 KB'
formatFileSize(1048576) // '1.00 MB'
parseFileSize('5MB') // 5242880
parseFileSize('1.5 GB') // 1610612736
formatSpeed(1048576) // '1.00 MB/s'
formatTime(65) // '1:05'
formatTime(3665) // '1:01:05'`}
          language="typescript"
          filename="utilities.ts"
        />
      </Section>

      <Section title="Preview with Uploader">
        <P>
          With <C>generatePreview: true</C> the uploader creates a preview for every image it accepts and
          stores it in <C>file.preview</C> (a data URL, using <C>previewOptions</C>), together with{' '}
          <C>file.width</C> and <C>file.height</C>. The preview is generated asynchronously; the{' '}
          <C>preview</C> event fires once it is ready (since 1.1.1; <C>useUploader</C> re-renders on it):
        </P>
        <CodeBlock
          code={`import { createUploader } from '@oxog/filekit'

const uploader = createUploader({
  endpoint: '/api/upload',
  allowedTypes: ['image/*'],
  generatePreview: true,
  previewOptions: { maxWidth: 160, maxHeight: 160 },
})

const gallery = document.getElementById('gallery')!

uploader.on('add', (item) => {
  const figure = document.createElement('figure')
  figure.id = \`file-\${item.id}\`
  figure.textContent = item.name
  gallery.appendChild(figure)
})

uploader.on('preview', (item) => {
  const img = document.createElement('img')
  img.src = item.preview!
  img.alt = \`\${item.name} (\${item.width}×\${item.height})\`
  document.getElementById(\`file-\${item.id}\`)?.prepend(img)
})

uploader.on('remove', (item) => {
  document.getElementById(\`file-\${item.id}\`)?.remove()
})`}
          language="typescript"
          filename="with-uploader.ts"
          showLineNumbers
        />
      </Section>

      <Section title="Memory Management">
        <Bullets>
          <li><C>createImagePreview</C> returns a data URL; it holds no object URL and <C>revoke()</C> is a no-op.</li>
          <li><C>createBlobPreview</C> returns an object URL: call <C>revoke()</C> when the preview is no longer shown.</li>
          <li><C>removeFile()</C> and <C>destroy()</C> revoke <C>blob:</C> URLs stored in <C>file.preview</C>.</li>
          <li>For long lists, generate small previews lazily (only for visible items).</li>
        </Bullets>
        <CodeBlock
          code={`import { createBlobPreview, type ImagePreviewResult } from '@oxog/filekit'

const previews = new Map<string, ImagePreviewResult>()

uploader.on('add', (item) => {
  if (item.type.startsWith('image/')) {
    previews.set(item.id, createBlobPreview(item.file))
  }
})

uploader.on('remove', (item) => {
  previews.get(item.id)?.revoke()
  previews.delete(item.id)
})`}
          language="typescript"
          filename="memory.ts"
        />
      </Section>
    </Page>
  )
}
