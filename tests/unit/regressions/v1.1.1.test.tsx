/**
 * Regression tests for 1.1.1:
 * - `generatePreview` announces the finished preview with a `preview` event and
 *   `useUploader` re-renders with it.
 * - INVALID_TYPE messages for files the browser gave no MIME type.
 */
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { createUploader } from '../../../src/core/uploader'
import { useUploader } from '../../../src/adapters/react'
import { validateFileType } from '../../../src/validation/type'
import { createInvalidTypeError } from '../../../src/errors'
import type { FileItem, UploadError } from '../../../src/types'
import { sleep } from '../../helpers/fake-server'

afterEach(() => {
  cleanup()
})

const png = (name = 'photo.png') => new File(['img'], name, { type: 'image/png' })
const untyped = (name: string) => new File(['x'], name, { type: '' })

describe('generatePreview: preview event', () => {
  it('emits `preview` once file.preview, width and height are set', async () => {
    const uploader = createUploader({ endpoint: '/up', generatePreview: true })
    const seen: Array<Pick<FileItem, 'preview' | 'width' | 'height'>> = []
    uploader.on('preview', (file) => {
      seen.push({ preview: file.preview, width: file.width, height: file.height })
    })

    const item = uploader.addFile(png())
    expect(item.preview).toBeUndefined()

    await waitFor(() => expect(seen).toHaveLength(1))
    expect(seen[0]?.preview).toMatch(/^data:image\//)
    expect(seen[0]?.width).toBe(100)
    expect(seen[0]?.height).toBe(100)
    expect(item.preview).toBe(seen[0]?.preview)
  })

  it('does not emit for non-images, failed previews or removed files', async () => {
    const uploader = createUploader({ endpoint: '/up', generatePreview: true })
    const seen: string[] = []
    uploader.on('preview', (file) => seen.push(file.name))

    uploader.addFile(new File(['t'], 'notes.txt', { type: 'text/plain' }))
    uploader.addFile(png('error.png')) // the test Image mock fails names containing "error"
    const removed = uploader.addFile(png('removed.png'))
    uploader.removeFile(removed.id)

    await sleep(50)
    expect(seen).toEqual([])
  })

  it('useUploader re-renders with the preview when it is ready', async () => {
    let add: ((file: File) => FileItem) | undefined
    function Previews() {
      const { files, addFile } = useUploader({ endpoint: '/up', generatePreview: true })
      add = addFile
      return (
        <ul>
          {files.map((file) =>
            file.preview ? (
              <li key={file.id}>
                <img alt={file.name} src={file.preview} />
              </li>
            ) : (
              <li key={file.id}>loading {file.name}</li>
            )
          )}
        </ul>
      )
    }

    render(<Previews />)
    act(() => {
      add?.(png())
    })
    expect(screen.getByText('loading photo.png')).toBeTruthy()

    const img = await screen.findByAltText('photo.png')
    expect(img.getAttribute('src')).toMatch(/^data:image\//)
  })
})

describe('INVALID_TYPE message without a MIME type', () => {
  it('names the extension instead of an empty type (allowedTypes)', () => {
    const uploader = createUploader({ endpoint: '/up', allowedTypes: ['image/*'] })
    let error: UploadError | undefined
    try {
      uploader.addFile(untyped('data.xyz'))
    } catch (e) {
      error = e as UploadError
    }
    expect(error?.code).toBe('INVALID_TYPE')
    expect(error?.message).toBe(
      'File "data.xyz" has unknown type (extension ".xyz"). Allowed types: image/*'
    )
    expect(error?.message).not.toContain('""')
  })

  it('handles names without an extension', () => {
    expect(createInvalidTypeError(untyped('README'), ['.md']).message).toBe(
      'File "README" has unknown type (no extension). Allowed types: .md'
    )
  })

  it('keeps the MIME type in the message when there is one', () => {
    expect(createInvalidTypeError(png(), ['application/pdf']).message).toBe(
      'File "photo.png" has invalid type "image/png". Allowed types: application/pdf'
    )
  })

  it('blockedTypes reports the extension for untyped files', () => {
    const uploader = createUploader({ endpoint: '/up', blockedTypes: ['.exe'] })
    expect(() => uploader.addFile(untyped('setup.exe'))).toThrow(
      'File "setup.exe" has blocked type "unknown" (extension ".exe")'
    )
    const typed = createUploader({ endpoint: '/up', blockedTypes: ['image/*'] })
    expect(() => typed.addFile(png())).toThrow('File "photo.png" has blocked type "image/png"')
  })

  it('validateFileType does not pretend the type is application/octet-stream', () => {
    expect(validateFileType(untyped('data.xyz'), { allowed: ['image/*'] }).errors[0]?.message).toBe(
      'File of unknown type (extension ".xyz") is not in the allowed types: image/*'
    )
    expect(validateFileType(untyped('setup.exe'), { blocked: ['.exe'] }).errors[0]?.message).toBe(
      'File of unknown type (extension ".exe") is not allowed'
    )
    expect(validateFileType(png(), { allowed: ['.pdf'] }).errors[0]?.message).toBe(
      'File type "image/png" is not in the allowed types: .pdf'
    )
  })
})
