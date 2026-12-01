import CodeBlock from '../../components/CodeBlock'
import { Page, Section, P, C, Table, Bullets } from '../../components/DocsUI'

export default function Validation() {
  return (
    <Page title="Validation" intro="Validate files before upload with built-in rules, built-in validators and your own validators.">
      <Section title="Built-in Validation">
        <P>The uploader checks files in two steps:</P>
        <Bullets>
          <li>
            <strong>When a file is added</strong> (synchronously): <C>maxFiles</C>, <C>maxFileSize</C>,{' '}
            <C>minFileSize</C>, <C>allowedTypes</C> and <C>blockedTypes</C>. <C>addFile()</C> throws for a
            rejected file; <C>addFiles()</C> skips it. Both emit <C>reject</C> and call <C>onReject</C>.
          </li>
          <li>
            <strong>Before the upload starts</strong> (async): the same size/type checks, image dimension
            limits (<C>minImageWidth</C>, <C>maxImageWidth</C>, <C>minImageHeight</C>,{' '}
            <C>maxImageHeight</C>) and custom <C>validators</C>. A failure sets the file's status to{' '}
            <C>error</C> and emits <C>error</C>.
          </li>
        </Bullets>
        <CodeBlock
          code={`import { createUploader, isUploadError } from '@oxog/filekit'

const uploader = createUploader({
  endpoint: '/api/upload',
  maxFileSize: 10 * 1024 * 1024, // 10MB
  minFileSize: 1024,             // 1KB
  allowedTypes: ['image/*', 'application/pdf', '.docx'],
  blockedTypes: ['image/svg+xml'],
  maxFiles: 5,
})

try {
  uploader.addFile(largeFile)
} catch (error) {
  if (isUploadError(error)) {
    console.log(error.code)    // 'FILE_TOO_LARGE'
    console.log(error.message) // 'File "video.mp4" exceeds maximum size of 10 MB'
  }
}`}
          language="typescript"
          filename="built-in.ts"
        />
        <P>
          Type patterns follow the HTML <C>accept</C> attribute: exact MIME types (<C>application/pdf</C>),
          wildcards (<C>image/*</C>) and extensions (<C>.pdf</C>, <C>.tar.gz</C>, matched
          case-insensitively against the file name). When the browser reports no MIME type, it is derived
          from the extension. Client-side checks are a convenience only: always validate uploads on the
          server too.
        </P>
      </Section>

      <Section title="Creating a Validator">
        <P>
          <C>createValidator</C> runs the same rules outside an uploader. It collects all errors instead
          of stopping at the first one:
        </P>
        <CodeBlock
          code={`import { createValidator } from '@oxog/filekit'

const validator = createValidator({
  maxFileSize: 5 * 1024 * 1024,
  allowedTypes: ['image/jpeg', 'image/png'],
  maxImageWidth: 4096,
  maxImageHeight: 4096,
})

// Validate a single file
const result = await validator.validate(file)
if (!result.valid) {
  for (const error of result.errors) {
    console.log(error.code, error.message)
  }
}

// Validate several files at once
const { valid, invalid } = await validator.validateMany(files)
console.log(\`\${valid.length} valid, \${invalid.length} invalid\`)
for (const { file: rejected, errors } of invalid) {
  console.log(rejected.name, errors.map((e) => e.code))
}`}
          language="typescript"
          filename="validator.ts"
        />
      </Section>

      <Section title="Custom Validators">
        <P>
          A validator is an object with a <C>name</C> and a <C>validate(file, existingFiles)</C> function
          that throws (or rejects) to fail. <C>existingFiles</C> contains the files added before this one.
          Failures are reported with code <C>VALIDATION_FAILED</C>.
        </P>
        <CodeBlock
          code={`import { createUploader, type Validator } from '@oxog/filekit'

const noSpacesInName: Validator = {
  name: 'noSpacesInName',
  validate: (file) => {
    if (file.name.includes(' ')) {
      throw new Error('File name must not contain spaces')
    }
  },
}

const uniqueOnServer: Validator = {
  name: 'uniqueOnServer',
  validate: async (file) => {
    const res = await fetch(\`/api/files/exists?name=\${encodeURIComponent(file.name)}\`)
    const { exists } = (await res.json()) as { exists: boolean }
    if (exists) {
      throw new Error('A file with this name already exists')
    }
  },
}

const uploader = createUploader({
  endpoint: '/api/upload',
  validators: [noSpacesInName, uniqueOnServer],
})

uploader.on('error', (file, error) => {
  if (error.code === 'VALIDATION_FAILED') {
    // 'File "my file.txt" failed validation "noSpacesInName": File name must not contain spaces'
    console.log(error.message)
  }
})`}
          language="typescript"
          filename="custom.ts"
        />
      </Section>

      <Section title="Built-in Validator Functions">
        <P>The <C>validators</C> object provides ready-made validators:</P>
        <CodeBlock
          code={`import { createUploader, validators } from '@oxog/filekit'

const uploader = createUploader({
  endpoint: '/api/upload',
  validators: [
    // File name must match a regular expression
    validators.fileName(/^[a-z0-9_-]+\\.[a-z]+$/i),

    // Allowed file extensions (with or without the dot)
    validators.extension(['.jpg', '.png', 'pdf']),

    // Image aspect ratio: exact (1% tolerance) or a min/max range
    validators.aspectRatio({ exact: 16 / 9 }),
    validators.aspectRatio({ min: 0.5, max: 2 }),

    // Reject a file with the same name and size as an earlier file
    validators.noDuplicates(),
  ],
})`}
          language="typescript"
          filename="built-in-validators.ts"
        />
      </Section>

      <Section title="Image Validation">
        <P>
          Image dimension limits apply to image files only (other files skip them). The dimensions are read
          by loading the image in the browser:
        </P>
        <CodeBlock
          code={`import { createUploader, validateImageDimensions, getImageDimensions } from '@oxog/filekit'

// As uploader options (checked before the upload starts)
const uploader = createUploader({
  endpoint: '/api/upload',
  allowedTypes: ['image/*'],
  minImageWidth: 800,
  minImageHeight: 600,
  maxImageWidth: 4096,
  maxImageHeight: 4096,
})

// Standalone
const result = await validateImageDimensions(imageFile, {
  minWidth: 800,
  maxWidth: 4096,
})
console.log(result.valid, result.errors)

const { width, height } = await getImageDimensions(imageFile)
console.log(\`\${width}x\${height}\`)`}
          language="typescript"
          filename="image-validation.ts"
        />
      </Section>

      <Section title="Standalone Size and Type Checks">
        <CodeBlock
          code={`import { validateFileSize, validateFileType, matchesAnyFileType } from '@oxog/filekit'

const report = new File(['%PDF-1.7'], 'Report.PDF') // no MIME type

validateFileSize(report, { max: 1024 }).valid // true
validateFileType(report, { allowed: ['.pdf'] }).valid // true (extension, case-insensitive)
validateFileType(report, { allowed: ['application/pdf'] }).valid // true (type derived from .pdf)
validateFileType(report, { blocked: ['.pdf'] }).valid // false

// Same rules as the HTML accept attribute
matchesAnyFileType(report, 'image/*, .pdf') // true`}
          language="typescript"
          filename="standalone.ts"
        />
      </Section>

      <Section title="Handling Rejections">
        <CodeBlock
          code={`import { createUploader } from '@oxog/filekit'

const uploader = createUploader({
  endpoint: '/api/upload',
  maxFileSize: 10 * 1024 * 1024,
  allowedTypes: ['image/*'],
  // Files rejected when they are added
  onReject: (file, error) => {
    showToast(\`\${file.name}: \${error.message}\`)
  },
  // Files that fail later (dimension limits, custom validators, upload errors)
  onError: (file, error) => {
    showToast(\`\${file.name} failed: \${error.message}\`)
  },
})

function showToast(message: string) {
  console.log(message)
}

// addFiles() returns only the accepted files
const accepted = uploader.addFiles(files)
console.log(\`\${accepted.length} of \${files.length} files accepted\`)`}
          language="typescript"
          filename="error-handling.ts"
        />
      </Section>

      <Section title="Error Codes">
        <Table
          head={['Code', 'Description']}
          rows={[
            ['FILE_TOO_LARGE', 'File exceeds maxFileSize'],
            ['FILE_TOO_SMALL', 'File is below minFileSize'],
            ['INVALID_TYPE', 'File type not in allowedTypes, or in blockedTypes'],
            ['MAX_FILES_EXCEEDED', 'maxFiles reached'],
            ['INVALID_DIMENSIONS', "Image dimensions don't meet the limits (or could not be read)"],
            ['VALIDATION_FAILED', 'A custom or built-in validator (or onAdd returning false) rejected the file'],
          ]}
        />
      </Section>
    </Page>
  )
}
