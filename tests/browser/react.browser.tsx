/**
 * Real-browser checks of the React adapter under StrictMode (Chromium): files
 * dragged from disk onto <DropZone>, the native file chooser behind <FileInput>
 * and useFileSelect, real uploads from useUploader and image previews.
 * Run with `npm run test:browser`.
 */
import { StrictMode, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { userEvent } from 'vitest/browser'
import {
  DropZone,
  FileInput,
  ImagePreview,
  useFileSelect,
  useUploader,
  type UseUploaderResult,
} from '../../src/adapters/react'
import type { FileItem } from '../../src/index'
import {
  commands,
  dropOn,
  center,
  frames,
  pngFile,
  serverLog,
  trackObjectURLs,
  uniqueKey,
} from './helpers'

let container: HTMLElement
let root: Root | null = null

beforeEach(() => {
  container = document.createElement('div')
  document.body.append(container)
})

afterEach(async () => {
  root?.unmount()
  root = null
  document.body.replaceChildren()
  await commands.cleanupFiles()
})

function render(node: ReactNode) {
  root = createRoot(container)
  root.render(<StrictMode>{node}</StrictMode>)
}

const byTestId = (id: string) => container.querySelector<HTMLElement>(`[data-testid="${id}"]`)

describe('<DropZone> in StrictMode', () => {
  test('files dragged from disk are added once, folders skipped, and uploaded', async () => {
    const key = uniqueKey('react-drop')
    const added: string[] = []
    const completed: string[] = []
    let latest: FileItem[] = []
    render(
      <DropZone
        endpoint={`/__test/upload?key=${key}`}
        autoUpload
        className="zone"
        activeClassName="active"
        acceptClassName="accept"
        style={{ width: 300, height: 200, padding: 40, background: '#eee' }}
        onFilesAdded={(items) => added.push(...items.map((item) => item.name))}
        onUploadComplete={(file) => completed.push(file.name)}
      >
        {({ files }) => {
          latest = files
          return <div data-testid="inner">inner</div>
        }}
      </DropZone>
    )
    await expect.poll(() => byTestId('inner')).not.toBeNull()
    const zone = container.querySelector('.zone')!
    const { x, y } = center(zone)
    await commands.dragFiles(
      [{ path: 'a.txt', content: 'aaa' }, { path: 'dir/' }, { path: 'b.txt', content: 'bb' }],
      [
        { type: 'dragEnter', x, y },
        { type: 'dragOver', x, y },
      ]
    )
    await expect.poll(() => zone.className).toBe('zone active accept')
    // Over the inner element and back keeps the zone active.
    await commands.dragContinue([{ type: 'dragOver', ...center(byTestId('inner')!) }])
    await commands.dragContinue([{ type: 'dragOver', x: x + 100, y: y + 60 }])
    await frames()
    expect(zone.className).toBe('zone active accept')
    await commands.dragContinue([{ type: 'drop', x: x + 100, y: y + 60 }])
    await expect.poll(() => zone.className).toBe('zone')

    await expect.poll(() => completed.sort(), { timeout: 10000 }).toEqual(['a.txt', 'b.txt'])
    expect(added.sort()).toEqual(['a.txt', 'b.txt'])
    expect(latest.map((file) => file.name).sort()).toEqual(['a.txt', 'b.txt'])
    const log = await serverLog(key)
    expect(log.requests).toEqual([
      { path: 'upload', outcome: 'ok' },
      { path: 'upload', outcome: 'ok' },
    ])
  })

  test('onDrop receives the dropped files; a click opens the file chooser once', async () => {
    const dropped: string[][] = []
    render(
      <DropZone
        onDrop={(files) => dropped.push(files.map((file) => file.name))}
        style={{ width: 300, height: 200, background: '#eee' }}
        allowedTypes={['text/plain']}
      >
        <span data-testid="label">Drop files here</span>
      </DropZone>
    )
    await expect.poll(() => byTestId('label')).not.toBeNull()
    await commands.dragFiles([{ path: 'x.txt', content: 'x' }], dropOn(byTestId('label')!))
    await expect.poll(() => dropped).toEqual([['x.txt']])

    await commands.armFileChooser([{ name: 'chosen.txt', mimeType: 'text/plain', content: 'c' }])
    await userEvent.click(byTestId('label')!)
    await expect.poll(() => dropped).toEqual([['x.txt'], ['chosen.txt']])
    const chooser = await commands.fileChooser()
    expect(chooser).toMatchObject({ count: 1, multiple: [true], accept: ['text/plain'] })
  })
})

describe('<FileInput> and useFileSelect', () => {
  test('<FileInput> with children opens one chooser per click and validates the choice', async () => {
    const changes: string[][] = []
    const errors: string[][] = []
    render(
      <FileInput
        multiple
        accept=".txt"
        maxFileSize={5}
        onChange={(files) => changes.push(files.map((file) => file.name))}
        onError={(list) => errors.push(list.map((error) => `${error.file?.name}:${error.code}`))}
      >
        <button type="button" data-testid="pick">
          Pick files
        </button>
      </FileInput>
    )
    await expect.poll(() => byTestId('pick')).not.toBeNull()
    await commands.armFileChooser([
      { name: 'ok.txt', mimeType: 'text/plain', content: 'ok' },
      { name: 'big.txt', mimeType: 'text/plain', content: 'too big' },
      { name: 'photo.png', mimeType: 'image/png', content: 'p' },
    ])
    await userEvent.click(byTestId('pick')!)
    await expect.poll(() => changes).toEqual([['ok.txt']])
    expect(errors).toEqual([['big.txt:FILE_TOO_LARGE', 'photo.png:INVALID_TYPE']])
    const chooser = await commands.fileChooser()
    expect(chooser).toMatchObject({ count: 1, multiple: [true], accept: ['.txt'] })
  })

  test('useFileSelect opens a chooser from a button and removes its input on unmount', async () => {
    let selected: File[] = []
    function Picker() {
      const { open, files } = useFileSelect({ accept: 'image/*' })
      selected = files
      return (
        <button type="button" data-testid="open" onClick={open}>
          Open
        </button>
      )
    }
    render(<Picker />)
    await expect.poll(() => byTestId('open')).not.toBeNull()
    await commands.armFileChooser([{ name: 'pic.png', mimeType: 'image/png', content: 'p' }])
    await userEvent.click(byTestId('open')!)
    await expect.poll(() => selected.map((file) => file.name)).toEqual(['pic.png'])
    expect(await commands.fileChooser()).toMatchObject({
      count: 1,
      multiple: [false],
      accept: ['image/*'],
    })
    expect(document.querySelectorAll('input[type="file"]')).toHaveLength(1)
    root!.unmount()
    root = null
    expect(document.querySelectorAll('input[type="file"]')).toHaveLength(0)
  })
})

describe('useUploader in StrictMode', () => {
  test('a chunked upload with a retried chunk completes; unmounting aborts the next one', async () => {
    const key = uniqueKey('react-upload')
    let api: UseUploaderResult | null = null
    function Uploader() {
      api = useUploader({
        endpoint: `/__test/upload?key=${key}`,
        chunked: true,
        chunkSize: 4,
        chunkEndpoint: `/__test/chunk?key=${key}&fail=1:1:503&slow=4:60000`,
        mergeEndpoint: `/__test/merge?key=${key}`,
      })
      return (
        <ul>
          {api.files.map((item) => (
            <li key={item.id} data-testid={item.status}>
              {item.name} {item.progress}%
            </li>
          ))}
        </ul>
      )
    }
    render(<Uploader />)
    // StrictMode's effect cleanup and re-run on mount must leave the uploader usable.
    await expect.poll(() => api).not.toBeNull()
    await frames()
    const first = api!.addFile(new File(['abcdefghijkl'], 'twelve.txt'))
    await expect.poll(() => byTestId('pending')?.textContent).toBe('twelve.txt 0%')
    const files = [first]
    await api!.upload(files[0]!.id)
    await expect.poll(() => byTestId('completed')?.textContent).toBe('twelve.txt 100%')
    expect(files[0]!.response).toMatchObject({ text: 'abcdefghijkl' })

    // A second file whose chunk 4 the server holds: unmounting aborts it.
    const second = api!.addFile(new File(['abcdefghijklmnopqrst'], 'twenty.txt'))
    void api!.upload(second.id)
    await expect
      .poll(async () => (await serverLog(key)).requests.filter((r) => r.chunkIndex === 3).length)
      .toBe(1)
    root!.unmount()
    root = null
    await expect
      .poll(async () => (await serverLog(key)).requests.at(-1))
      .toEqual({ path: 'chunk', chunkIndex: 4, outcome: 'aborted' })
  })
})

describe('<ImagePreview> in StrictMode', () => {
  test('renders a scaled preview and leaves no object URL behind', async () => {
    const urls = trackObjectURLs()
    try {
      const loaded: { width: number; height: number }[] = []
      const file = await pngFile(500, 250)
      render(
        <ImagePreview
          file={file}
          maxWidth={100}
          maxHeight={100}
          onLoad={(size) => loaded.push(size)}
          alt="preview"
        />
      )
      await expect.poll(() => container.querySelector('img')?.complete).toBe(true)
      const image = container.querySelector('img')!
      expect(image.src).toMatch(/^data:image\/jpeg;base64,/)
      expect([image.naturalWidth, image.naturalHeight]).toEqual([100, 50])
      expect(loaded).toEqual([{ width: 100, height: 50 }])
      // StrictMode starts the preview twice; every object URL is revoked.
      expect(urls.created.length).toBeGreaterThanOrEqual(2)
      await expect.poll(() => urls.live()).toEqual([])
    } finally {
      urls.restore()
    }
  })

  test('without size or type props it uses the default preview options (200px JPEG)', async () => {
    render(<ImagePreview file={await pngFile(500, 250)} alt="preview" />)
    await expect.poll(() => container.querySelector('img')?.complete).toBe(true)
    const image = container.querySelector('img')!
    expect(image.src).toMatch(/^data:image\/jpeg;base64,/)
    expect([image.naturalWidth, image.naturalHeight]).toEqual([200, 100])
  })
})
