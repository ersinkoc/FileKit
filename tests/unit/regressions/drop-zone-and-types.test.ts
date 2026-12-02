/**
 * Regression tests for the drop zone (click-to-open, nested drag targets,
 * `multiple`) and accept-attribute type matching.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createDropZone } from '../../../src/core/drop-zone'
import { createUploader } from '../../../src/core/uploader'
import { validateFileType } from '../../../src/validation/type'
import { getMimeType, matchesAnyFileType, matchesFileType } from '../../../src/utils/mime'

function dragEvent(
  type: string,
  init: { files?: File[]; relatedTarget?: EventTarget | null } = {}
) {
  const event = new Event(type, { bubbles: true, cancelable: true }) as DragEvent
  const files = init.files ?? []
  Object.defineProperty(event, 'dataTransfer', {
    value: {
      files,
      items: files.map((f) => ({ kind: 'file', type: f.type })),
      dropEffect: 'none',
    },
  })
  Object.defineProperty(event, 'relatedTarget', { value: init.relatedTarget ?? null })
  return event
}

describe('drop zone', () => {
  let element: HTMLElement

  afterEach(() => {
    element?.remove()
  })

  function setup(config: Partial<Parameters<typeof createDropZone>[1]> = {}) {
    element = document.createElement('div')
    const child = document.createElement('span')
    element.appendChild(child)
    document.body.appendChild(element)
    const zone = createDropZone(element, { endpoint: '/up', ...config })
    return { zone, child }
  }

  it('does not cancel the click that opens the file dialog', () => {
    const { zone } = setup()
    const input = element.querySelector('input[type="file"]') as HTMLInputElement
    const prevented: boolean[] = []
    input.addEventListener('click', (e) => {
      // Inspect after the zone's bubbling listener ran
      setTimeout(() => prevented.push(e.defaultPrevented))
    })
    let inputClicks = 0
    input.addEventListener('click', () => inputClicks++)

    // What open() does internally
    const click = new MouseEvent('click', { bubbles: true, cancelable: true })
    input.dispatchEvent(click)

    expect(click.defaultPrevented).toBe(false)
    expect(inputClicks).toBe(1)
    zone.destroy()
  })

  it('stays active while the pointer moves over child elements (relatedTarget null)', () => {
    const { zone, child } = setup({ activeClass: 'active' })
    const files = [new File(['a'], 'a.txt', { type: 'text/plain' })]

    element.dispatchEvent(dragEvent('dragenter', { files }))
    child.dispatchEvent(dragEvent('dragenter', { files }))
    // Some browsers (e.g. Safari) report relatedTarget = null here
    element.dispatchEvent(dragEvent('dragleave', { files }))

    expect(zone.isDragActive()).toBe(true)
    expect(element.classList.contains('active')).toBe(true)

    child.dispatchEvent(dragEvent('dragleave', { files }))
    expect(zone.isDragActive()).toBe(false)
    expect(element.classList.contains('active')).toBe(false)
    zone.destroy()
  })

  it('onDragEnter fires once per zone entry, not for every child', () => {
    const onDragEnter = vi.fn()
    const { zone, child } = setup({ onDragEnter })

    element.dispatchEvent(dragEvent('dragenter'))
    child.dispatchEvent(dragEvent('dragenter'))

    expect(onDragEnter).toHaveBeenCalledTimes(1)
    zone.destroy()
  })

  it('multiple: false only accepts the first dropped file', () => {
    const onDrop = vi.fn()
    const { zone } = setup({ multiple: false, onDrop })
    const files = [
      new File(['a'], 'a.txt', { type: 'text/plain' }),
      new File(['b'], 'b.txt', { type: 'text/plain' }),
    ]

    element.dispatchEvent(dragEvent('drop', { files }))

    expect(zone.uploader.getFiles().map((f) => f.name)).toEqual(['a.txt'])
    expect(onDrop.mock.calls[0]?.[0]).toHaveLength(1)
    zone.destroy()
  })

  it('skips dropped folders (listed in dataTransfer.files as unreadable files)', () => {
    const onDrop = vi.fn()
    const { zone } = setup({ multiple: false, onDrop })
    const folder = new File([], 'photos', { type: '' })
    const photo = new File(['a'], 'a.jpg', { type: 'image/jpeg' })
    const event = new Event('drop', { bubbles: true, cancelable: true }) as DragEvent
    Object.defineProperty(event, 'dataTransfer', {
      value: {
        files: [folder, photo],
        items: [folder, photo].map((f) => ({
          kind: 'file',
          type: f.type,
          webkitGetAsEntry: () => ({ isDirectory: f === folder, isFile: f !== folder }),
        })),
        dropEffect: 'none',
      },
    })

    element.dispatchEvent(event)

    expect(zone.uploader.getFiles().map((f) => f.name)).toEqual(['a.jpg'])
    expect(onDrop.mock.calls[0]?.[0]).toHaveLength(1)
    zone.destroy()
  })

  it('accepts dragged files with an unknown MIME type (validated on drop)', () => {
    const { zone } = setup({ allowedTypes: ['.pdf'] })
    element.dispatchEvent(dragEvent('dragenter', { files: [new File(['%PDF'], 'a.pdf')] }))
    expect(zone.isDragAccept()).toBe(true)
    zone.destroy()
  })
})

describe('accept-attribute type matching', () => {
  const file = (name: string, type = '') => new File(['x'], name, { type })

  it('matches extensions against the file name, case-insensitively', () => {
    expect(matchesFileType(file('Report.PDF'), '.pdf')).toBe(true)
    expect(matchesFileType(file('archive.tar.gz', 'application/gzip'), '.tar.gz')).toBe(true)
    expect(matchesFileType(file('notes.pdf.txt', 'text/plain'), '.pdf')).toBe(false)
    expect(matchesFileType(file('.pdf'), '.pdf')).toBe(false)
  })

  it('guesses the MIME type from the extension when the browser reports none', () => {
    expect(matchesFileType(file('photo.JPG'), 'image/*')).toBe(true)
    expect(matchesFileType(file('doc.pdf'), 'application/pdf')).toBe(true)
    expect(matchesFileType(file('noext'), 'image/*')).toBe(false)
  })

  it('treats extensions named like Object.prototype keys as unknown types', () => {
    expect(getMimeType('constructor')).toBe('application/octet-stream')
    expect(getMimeType('__proto__')).toBe('application/octet-stream')
    expect(matchesFileType(file('notes.constructor'), 'image/*')).toBe(false)
    expect(
      validateFileType(file('notes.__proto__'), { blocked: ['application/x-msdownload'] }).valid
    ).toBe(true)
    const uploader = createUploader({ endpoint: '/up', blockedTypes: ['.exe'], autoUpload: false })
    expect(uploader.addFiles([file('notes.constructor')])).toHaveLength(1)
  })

  it('ignores MIME parameters and supports accept strings', () => {
    expect(matchesFileType(file('a.txt', 'text/plain; charset=utf-8'), 'text/plain')).toBe(true)
    expect(matchesAnyFileType(file('a.png', 'image/png'), 'application/pdf, image/*')).toBe(true)
    expect(matchesAnyFileType(file('a.png', 'image/png'), ' , ')).toBe(false)
  })

  it('is used by the uploader and validateFileType', () => {
    const uploader = createUploader({ endpoint: '/up', allowedTypes: ['.pdf'] })
    expect(() => uploader.addFile(file('report.pdf'))).not.toThrow()
    expect(validateFileType(file('report.pdf'), { allowed: ['.pdf'] }).valid).toBe(true)
    expect(validateFileType(file('setup.exe'), { blocked: ['.exe'] }).valid).toBe(false)
  })
})
