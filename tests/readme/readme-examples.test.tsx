/**
 * README examples. The Quick Start blocks are reproduced below verbatim between
 * `README` markers (imports omitted: they are hoisted to the top of this file and
 * point at the package source) and run in happy-dom. No request leaves the
 * process: tests/setup.ts replaces XMLHttpRequest (the upload transport) with an
 * in-memory fake that reports progress and answers 200. No real file is read
 * either: the examples get in-memory `File` objects.
 *
 * The "Events" and "Drop Zone Callbacks" blocks list handlers with unused
 * parameters (`(file) => {}`), which this repo's `noUnusedParameters` rejects, so
 * they are taken from README.md itself and type-checked in memory under `strict`
 * against the package source; their behaviour is checked next to them. The
 * drift guard at the bottom fails when the README changes without this file, and
 * checks that every name a README block imports is exported by its entry point.
 */
import { describe, it, expect, vi, afterEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import ts from 'typescript'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { createUploader, createDropZone, type UploadProgress } from '../../src/index'
import { useUploader, DropZone, FileList } from '../../src/adapters/react/index'
import { sleep } from '../helpers/fake-server'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

const readme = readFileSync(resolve(process.cwd(), 'README.md'), 'utf8')
const blocks = [...readme.matchAll(/```(?:typescript|ts|tsx|js|javascript)\n([\s\S]*?)```/g)].map(
  (m) => m[1]!
)
const EVENTS_BLOCK = blocks.find((block) => block.startsWith("uploader.on('add'"))!
const DROP_ZONE_BLOCK = blocks.find((block) => block.startsWith('const dropZone = createDropZone('))!

/**
 * Type-checks `code` as a module next to the tests under `strict`, with
 * `@oxog/filekit` resolved to the package source. Nothing is written to disk.
 */
function typeCheck(code: string): string[] {
  const fileName = resolve(process.cwd(), 'tests/readme/readme-block.ts')
  const options: ts.CompilerOptions = {
    strict: true,
    noEmit: true,
    skipLibCheck: true,
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    lib: ['lib.es2022.d.ts', 'lib.dom.d.ts', 'lib.dom.iterable.d.ts'],
    types: [],
    paths: { '@oxog/filekit': [resolve(process.cwd(), 'src/index.ts')] },
  }
  const host = ts.createCompilerHost(options)
  const getSourceFile = host.getSourceFile.bind(host)
  host.getSourceFile = (name, version, ...rest) =>
    name === fileName
      ? ts.createSourceFile(name, code, version)
      : getSourceFile(name, version, ...rest)
  const fileExists = host.fileExists.bind(host)
  host.fileExists = (name) => name === fileName || fileExists(name)
  const program = ts.createProgram([fileName], options, host)
  const source = program.getSourceFile(fileName)
  return [
    ...program.getSyntacticDiagnostics(source),
    ...program.getSemanticDiagnostics(source),
  ].map((d) => ts.flattenDiagnosticMessageText(d.messageText, '\n'))
}

function file(name: string, type: string, size = 1024): File {
  return new File(['x'.repeat(size)], name, { type })
}

describe('README examples', () => {
  it('Quick Start: Vanilla JavaScript', async () => {
    const logs: string[] = []
    vi.spyOn(console, 'log').mockImplementation((line: string) => {
      logs.push(line)
    })
    const warnings: string[] = []
    vi.spyOn(console, 'warn').mockImplementation((line: string) => {
      warnings.push(line)
    })
    const files = [
      file('photo.png', 'image/png'),
      file('invoice.pdf', 'application/pdf'),
      file('notes.txt', 'text/plain'),
      file('huge.png', 'image/png', 11 * 1024 * 1024),
    ]
    // README:begin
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
    // README:end
    expect(warnings).toHaveLength(2)
    expect(warnings[0]).toMatch(/^Rejected notes\.txt: /)
    expect(warnings[1]).toMatch(/^Rejected huge\.png: /)
    expect(logs.filter((line) => line.startsWith('Uploaded: '))).toEqual([
      'Uploaded: photo.png',
      'Uploaded: invoice.pdf',
    ])
    // `progress` reports 0-99% while bytes are in flight (the fake XHR reports
    // 100% of the bytes sent); 100% only once the file is `completed`
    const progress = logs.filter((line) => !line.startsWith('Uploaded: '))
    expect(progress.length).toBeGreaterThan(0)
    for (const line of progress) {
      const percentage = Number(/: (\d+)%$/.exec(line)![1])
      expect(percentage).toBeLessThanOrEqual(99)
    }
    expect(uploader.getFiles().map((item) => [item.name, item.status, item.progress])).toEqual([
      ['photo.png', 'completed', 100],
      ['invoice.pdf', 'completed', 100],
    ])
  })

  it('Quick Start: React', async () => {
    // README:begin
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
    // README:end
    render(<FileUpload />)
    const zone = screen.getByText('Drag files here or click to browse').parentElement!
    const dropped = file('dropped.txt', 'text/plain', 3)
    const dataTransfer = {
      files: [dropped],
      items: [{ kind: 'file', type: dropped.type }],
      dropEffect: 'none',
    }

    fireEvent.dragEnter(zone, { dataTransfer })
    expect(screen.getByText('Drop files here...')).toBeTruthy()

    // The DropZone hands the files to the useUploader instance (`onDrop={addFiles}`)
    fireEvent.drop(zone, { dataTransfer })
    expect(screen.getByText('dropped.txt')).toBeTruthy()
    expect(screen.getByText('Drag files here or click to browse')).toBeTruthy()

    await act(async () => {
      fireEvent.click(screen.getByText('Upload All'))
      await sleep(40)
    })
    expect(screen.getByText('completed')).toBeTruthy()
    expect(screen.getByText('Upload All')).toBeTruthy()
  })

  it('Events: Uploader Events (type-checked from README.md)', () => {
    expect(
      typeCheck(
        `import type { Uploader } from '@oxog/filekit'\ndeclare const uploader: Uploader\n${EVENTS_BLOCK}`
      )
    ).toEqual([])
    // A wrong event name or handler shape is caught
    expect(
      typeCheck(
        `import type { Uploader } from '@oxog/filekit'\ndeclare const uploader: Uploader\nuploader.on('done', (file) => {})`
      )
    ).not.toEqual([])
  }, 30_000)

  it('Events: the progress payload and the completed file', async () => {
    const uploader = createUploader({ endpoint: '/api/upload' })
    const progress: UploadProgress[] = []
    const completed: unknown[][] = []
    uploader.on('progress', (event) => progress.push(event))
    uploader.on('complete', (...args) => completed.push(args))
    const all = vi.fn()
    uploader.on('allComplete', all)
    uploader.addFile(file('a.txt', 'text/plain'))
    await uploader.uploadAll()
    // { file, loaded, total, percentage, speed, remainingTime }
    expect(Object.keys(progress[0]!)).toEqual(
      expect.arrayContaining(['file', 'loaded', 'total', 'percentage', 'speed', 'remainingTime'])
    )
    expect(completed).toHaveLength(1)
    expect(completed[0]![1]).toEqual({ success: true, url: 'https://example.com/file' })
    expect(all).toHaveBeenCalledWith(uploader.getFiles())
  })

  it('Drop Zone Callbacks (type-checked from README.md)', () => {
    expect(
      typeCheck(
        `import { createDropZone } from '@oxog/filekit'\ndeclare const element: HTMLElement\n${DROP_ZONE_BLOCK}`
      )
    ).toEqual([])
  }, 30_000)

  it('Drop Zone Callbacks: onDrop gets the added items and the event; destroy() cleans up', () => {
    const element = document.createElement('div')
    document.body.append(element)
    const onDrop = vi.fn()
    const dropZone = createDropZone(element, { endpoint: '/api/upload', multiple: true, onDrop })
    const inputs = () => document.querySelectorAll('input[type="file"]').length
    expect(inputs()).toBe(1)

    const dropped = file('a.txt', 'text/plain', 3)
    fireEvent.drop(element, { dataTransfer: { files: [dropped], items: [], dropEffect: 'none' } })
    expect(onDrop).toHaveBeenCalledTimes(1)
    const [items, event] = onDrop.mock.calls[0]!
    expect((items as { file: File }[]).map((item) => item.file)).toEqual([dropped])
    expect(event).toBeInstanceOf(Event)
    expect(dropZone.uploader.getFiles()).toHaveLength(1)

    // destroy() removes the listeners and the hidden input
    dropZone.destroy()
    expect(inputs()).toBe(0)
    fireEvent.drop(element, { dataTransfer: { files: [dropped], items: [], dropEffect: 'none' } })
    expect(onDrop).toHaveBeenCalledTimes(1)
    element.remove()
  })
})

describe('README drift guard', () => {
  /** `import ... from '...'` statements, also over several lines. */
  const IMPORT = /^import\b[^;]*?\bfrom '([^']+)'$/gm
  const normalize = (text: string) => text.replace(IMPORT, '').replace(/\s+/g, ' ').trim()
  /** README blocks that are checked from README.md itself, each with the reason. */
  const FROM_README = new Map([
    [normalize(EVENTS_BLOCK), 'Events: empty handlers; type-checked from README.md above'],
    [normalize(DROP_ZONE_BLOCK), 'Drop Zone Callbacks: empty handlers; type-checked from README.md above'],
  ])

  it('every README example is reproduced verbatim in this file', () => {
    const source = readFileSync(
      resolve(process.cwd(), 'tests/readme/readme-examples.test.tsx'),
      'utf8'
    )
    const reproduced = [...source.matchAll(/\/\/ README:begin\n([\s\S]*?)\/\/ README:end/g)].map(
      (m) => normalize(m[1]!)
    )
    const code = blocks.map(normalize).filter((text) => text !== '')
    expect(code.filter((text) => FROM_README.has(text))).toEqual([...FROM_README.keys()])
    for (const text of code) {
      if (!FROM_README.has(text)) expect(reproduced, text.slice(0, 60)).toContain(text)
    }
    // 9 blocks: 2 Quick Start examples, 5 import lists (checked below), Events, Drop Zone
    expect(blocks).toHaveLength(9)
    expect(code).toHaveLength(4)
    expect(reproduced).toHaveLength(2)
  })

  it('every name a README block imports is exported by that entry point', async () => {
    const entries: Record<string, Record<string, unknown>> = {
      '@oxog/filekit': await import('../../src/index'),
      '@oxog/filekit/react': await import('../../src/adapters/react/index'),
    }
    const imports = blocks.flatMap((block) => [...block.matchAll(IMPORT)].map((m) => m[0]))
    expect(imports).toHaveLength(7)
    let checked = 0
    for (const statement of imports) {
      const from = /from '([^']+)'$/.exec(statement)![1]!
      const entry = entries[from]
      expect(entry, `unknown entry ${from}`).toBeDefined()
      const names = /\{([^}]*)\}/
        .exec(statement)![1]!
        .split(',')
        .map((name) => name.trim())
        .filter((name) => name !== '')
      for (const name of names) {
        expect(entry, `${name} from ${from}`).toHaveProperty(name)
        expect(typeof entry![name], `${name} from ${from}`).toBe('function')
        checked++
      }
    }
    expect(checked).toBe(27)
  })
})
