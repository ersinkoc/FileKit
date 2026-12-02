/**
 * Real-browser drop zone checks (Chromium): files dragged from disk through the
 * DevTools protocol (trusted drag events whose DataTransfer holds real files and
 * folders), the native file chooser and the hidden input.
 * Run with `npm run test:browser`.
 */
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { userEvent } from 'vitest/browser'
import { createDropZone } from '../../src/index'
import type { DropZone, DropZoneConfig, FileItem, UploadError } from '../../src/index'
import { center, commands, dropOn, frames } from './helpers'

let zoneElement: HTMLElement
let child: HTMLElement
const zones: DropZone[] = []

beforeEach(() => {
  document.body.innerHTML = `
    <div id="zone" style="width: 400px; height: 240px; margin: 40px; background: #eee; padding: 40px; box-sizing: border-box">
      <div id="child" style="width: 160px; height: 80px; background: #ccc">child</div>
    </div>
    <div id="outside" style="width: 400px; height: 100px; margin: 40px; background: #fafafa"></div>
  `
  zoneElement = document.getElementById('zone')!
  child = document.getElementById('child')!
})

afterEach(async () => {
  zones.splice(0).forEach((zone) => zone.destroy())
  document.body.replaceChildren()
  await commands.cleanupFiles()
})

function zone(config: Partial<DropZoneConfig> = {}) {
  const dropped: { items: FileItem[]; trusted: boolean }[] = []
  const rejected: { name: string; code: string }[] = []
  const instance = createDropZone(zoneElement, {
    endpoint: '/__test/upload',
    autoUpload: false,
    activeClass: 'active',
    acceptClass: 'accept',
    rejectClass: 'reject',
    onDrop: (items, event) => dropped.push({ items, trusted: event.isTrusted }),
    onReject: (file: File, error: UploadError) =>
      rejected.push({ name: file.name, code: error.code }),
    ...config,
  })
  zones.push(instance)
  return { instance, dropped, rejected }
}

const classes = () => [...zoneElement.classList].sort()

describe('createDropZone: files dragged from disk', () => {
  test('a drop adds the files and skips folders', async () => {
    const { instance, dropped } = zone()
    await commands.dragFiles(
      [
        { path: 'notes.txt', content: 'hello' },
        { path: 'photos/' },
        { path: 'data.json', content: '{"a":1}' },
      ],
      dropOn(zoneElement)
    )
    await frames()
    expect(dropped).toHaveLength(1)
    expect(dropped[0]!.trusted).toBe(true)
    const files = instance.uploader.getFiles()
    expect(files.map((file) => [file.name, file.size, file.type])).toEqual([
      ['notes.txt', 5, 'text/plain'],
      ['data.json', 7, 'application/json'],
    ])
    expect(await files[0]!.file.text()).toBe('hello')
    expect(classes()).toEqual([])
    expect(instance.isDragActive()).toBe(false)
  })

  test('a drop of only a folder adds nothing and calls no onDrop', async () => {
    const { instance, dropped } = zone()
    await commands.dragFiles([{ path: 'folder/' }], dropOn(zoneElement))
    await frames()
    expect(dropped).toEqual([])
    expect(instance.uploader.getFiles()).toEqual([])
  })

  test('drag state follows the pointer across child elements and out of the zone', async () => {
    const { instance } = zone()
    const inZone = { x: center(zoneElement).x + 120, y: center(zoneElement).y + 60 }
    const onChild = center(child)
    const outside = center(document.getElementById('outside')!)
    await commands.dragFiles(
      [{ path: 'a.txt', content: 'a' }],
      [
        { type: 'dragEnter', ...inZone },
        { type: 'dragOver', ...inZone },
      ]
    )
    expect(classes()).toEqual(['accept', 'active'])
    // Into the child element and back: dragenter/dragleave pairs for each element.
    for (const point of [onChild, inZone, onChild, inZone]) {
      await commands.dragContinue([{ type: 'dragOver', ...point }])
      expect(classes(), `at ${point.x},${point.y}`).toEqual(['accept', 'active'])
      expect(instance.isDragActive()).toBe(true)
    }
    await commands.dragContinue([{ type: 'dragOver', ...onChild }])
    await commands.dragContinue([{ type: 'dragOver', ...outside }])
    expect(classes()).toEqual([])
    expect(instance.isDragActive()).toBe(false)
    // Back in, and dropped on the child element.
    await commands.dragContinue([{ type: 'dragOver', ...onChild }])
    expect(classes()).toEqual(['accept', 'active'])
    expect(instance.uploader.getFiles()).toEqual([])
    await commands.dragContinue([{ type: 'drop', ...onChild }])
    expect(classes()).toEqual([])
    expect(instance.uploader.getFiles().map((file) => file.name)).toEqual(['a.txt'])
  })

  test('types that allowedTypes excludes mark the drag as rejected; the browser refuses the drop', async () => {
    const { instance, rejected } = zone({ allowedTypes: ['image/*'] })
    const point = center(zoneElement)
    await commands.dragFiles(
      [{ path: 'notes.txt', content: 'x' }],
      [
        { type: 'dragEnter', ...point },
        { type: 'dragOver', ...point },
      ]
    )
    expect(classes()).toEqual(['active', 'reject'])
    expect(instance.isDragReject()).toBe(true)
    // dropEffect 'none' makes the browser refuse the drop: no drop event, a dragleave instead.
    await commands.dragContinue([{ type: 'drop', ...point }])
    await frames()
    expect(classes()).toEqual([])
    expect(rejected).toEqual([])
    expect(instance.uploader.getFiles()).toEqual([])

    // A drop that gets through (an accepted type) is still validated per file.
    await commands.dragFiles([{ path: 'photo.png', content: 'not really a png' }], dropOn(child))
    await frames()
    expect(instance.uploader.getFiles().map((file) => file.name)).toEqual(['photo.png'])
    expect(rejected).toEqual([])
  })

  test('multiple: false keeps the first dropped file', async () => {
    const { instance } = zone({ multiple: false })
    await commands.dragFiles(
      [
        { path: 'first.txt', content: '1' },
        { path: 'second.txt', content: '2' },
      ],
      dropOn(zoneElement)
    )
    await frames()
    expect(instance.uploader.getFiles().map((file) => file.name)).toEqual(['first.txt'])
  })

  test('a drop on a destroyed zone is left to the browser (no files, no listeners)', async () => {
    const { instance, dropped } = zone()
    instance.destroy()
    let defaultPrevented: boolean | null = null
    const onDrop = (event: DragEvent) => {
      defaultPrevented = event.defaultPrevented
      // Keep the browser from navigating to the dropped file.
      event.preventDefault()
    }
    const allow = (event: DragEvent) => event.preventDefault()
    document.addEventListener('dragover', allow)
    document.addEventListener('drop', onDrop)
    try {
      await commands.dragFiles([{ path: 'a.txt', content: 'a' }], dropOn(zoneElement))
      await frames()
    } finally {
      document.removeEventListener('dragover', allow)
      document.removeEventListener('drop', onDrop)
    }
    expect(defaultPrevented).toBe(false)
    expect(dropped).toEqual([])
    expect(zoneElement.querySelector('input')).toBeNull()
  })
})

describe('createDropZone: the file dialog', () => {
  test('a click on the zone opens the file chooser; the chosen files are added', async () => {
    const { instance, dropped } = zone({ allowedTypes: ['.txt', 'image/*'] })
    await commands.armFileChooser([
      { name: 'one.txt', mimeType: 'text/plain', content: 'one' },
      { name: 'two.png', mimeType: 'image/png', content: 'two' },
    ])
    await userEvent.click(child)
    await expect.poll(() => instance.uploader.getFiles().length).toBe(2)
    const chooser = await commands.fileChooser()
    expect(chooser.count).toBe(1)
    expect(chooser.multiple).toEqual([true])
    expect(chooser.accept).toEqual(['.txt,image/*'])
    expect(instance.uploader.getFiles().map((file) => file.name)).toEqual(['one.txt', 'two.png'])
    expect(dropped).toHaveLength(1)
    // The input is reset, so choosing the same file again fires change again.
    expect(zoneElement.querySelector('input')!.value).toBe('')
  })

  test('multiple: false opens a single-file chooser; open() works from a button', async () => {
    const { instance } = zone({ multiple: false, clickable: false })
    const button = document.createElement('button')
    button.textContent = 'Browse'
    button.addEventListener('click', () => instance.open())
    document.body.append(button)
    await commands.armFileChooser([{ name: 'only.txt', mimeType: 'text/plain', content: '1' }])
    // clickable: false: a click on the zone opens nothing.
    await userEvent.click(child)
    await frames()
    expect((await commands.fileChooser()).count).toBe(0)
    await commands.armFileChooser([{ name: 'only.txt', mimeType: 'text/plain', content: '1' }])
    await userEvent.click(button)
    await expect.poll(() => instance.uploader.getFiles().length).toBe(1)
    const chooser = await commands.fileChooser()
    expect(chooser).toMatchObject({ count: 1, multiple: [false] })
  })
})
