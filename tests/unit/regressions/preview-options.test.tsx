/**
 * Regression: options passed as `undefined` replaced the defaults instead of
 * falling back to them. `<ImagePreview file={file} />` (which passes every
 * option, `undefined` when the prop is not set) drew a 0x0 canvas (`data:,`, a
 * broken image) and encoded PNG instead of the default JPEG; `compressImage` with
 * `type: undefined` threw. Found by the real-browser suite
 * (tests/browser/react.browser.tsx).
 */
import { cleanup, render, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { ImagePreview } from '../../../src/adapters/react'
import { compressImage } from '../../../src/preview/compress'
import { createImagePreview } from '../../../src/preview/image-preview'

afterEach(() => {
  cleanup()
})

// tests/setup.ts: images load as 100x100 and toDataURL/toBlob are recorded.
const image = () => new File(['img'], 'photo.png', { type: 'image/png' })

describe('undefined options fall back to the defaults', () => {
  it('createImagePreview', async () => {
    const preview = await createImagePreview(image(), {
      maxWidth: undefined,
      maxHeight: undefined,
      quality: undefined,
      type: undefined,
    })
    expect(preview).toMatchObject({ width: 100, height: 100 })
    expect(HTMLCanvasElement.prototype.toDataURL).toHaveBeenCalledWith('image/jpeg', 0.8)
  })

  it('compressImage', async () => {
    const compressed = await compressImage(image(), {
      maxWidth: undefined,
      maxHeight: undefined,
      quality: undefined,
      type: undefined,
    })
    expect(compressed.type).toBe('image/jpeg')
    expect(compressed.name).toBe('photo.jpeg')
    expect(HTMLCanvasElement.prototype.toBlob).toHaveBeenCalledWith(
      expect.any(Function),
      'image/jpeg',
      0.8
    )
  })

  it('<ImagePreview> without size or type props', async () => {
    const loaded: unknown[] = []
    render(<ImagePreview file={image()} onLoad={(size) => loaded.push(size)} />)
    await waitFor(() => expect(loaded).toEqual([{ width: 100, height: 100 }]))
    expect(HTMLCanvasElement.prototype.toDataURL).toHaveBeenCalledWith('image/jpeg', 0.8)
  })
})
