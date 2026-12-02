/**
 * Real-browser image checks (Chromium): real image decoding, canvas drawing and
 * encoding, and object URLs that are revoked once they are no longer needed.
 * Run with `npm run test:browser`.
 */
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import {
  compressImage,
  createBlobPreview,
  createImagePreview,
  createUploader,
  getImageDimensions,
  validateImageDimensions,
} from '../../src/index'
import { imageSize, pngFile, serverLog, trackObjectURLs, uniqueKey } from './helpers'

let urls: ReturnType<typeof trackObjectURLs>

beforeEach(() => {
  urls = trackObjectURLs()
})

afterEach(() => {
  urls.restore()
})

/** A revoked object URL no longer resolves. */
const resolves = (url: string) =>
  fetch(url).then(
    () => true,
    () => false
  )

const broken = () => new File(['not an image'], 'broken.png', { type: 'image/png' })

describe('previews', () => {
  test('createImagePreview scales into the bounds and revokes its object URL', async () => {
    const preview = await createImagePreview(await pngFile(400, 300))
    expect(preview).toMatchObject({ width: 200, height: 150 })
    expect(preview.url).toMatch(/^data:image\/jpeg;base64,/)
    expect(await imageSize(preview.url)).toEqual({ width: 200, height: 150 })
    expect(urls.created).toHaveLength(2) // dimensions + drawing
    expect(urls.live()).toEqual([])
    for (const url of urls.created) expect(await resolves(url)).toBe(false)
  })

  test('createImagePreview of a broken image rejects and still revokes', async () => {
    await expect(createImagePreview(broken())).rejects.toThrow('Failed to load image')
    expect(urls.created.length).toBeGreaterThan(0)
    expect(urls.live()).toEqual([])
  })

  test('createImagePreview honours type and keeps small images at their size', async () => {
    const preview = await createImagePreview(await pngFile(40, 30), { type: 'image/png' })
    expect(preview.url).toMatch(/^data:image\/png;base64,/)
    expect(await imageSize(preview.url)).toEqual({ width: 40, height: 30 })
    expect(urls.live()).toEqual([])
  })

  test('createBlobPreview hands out a working object URL until revoke()', async () => {
    const preview = createBlobPreview(await pngFile(64, 48))
    expect(preview.url).toMatch(/^blob:/)
    expect(await imageSize(preview.url)).toEqual({ width: 64, height: 48 })
    expect(urls.live()).toEqual([preview.url])
    preview.revoke()
    expect(urls.live()).toEqual([])
    expect(await resolves(preview.url)).toBe(false)
  })

  test('an uploader with generatePreview sets preview, width and height without leaking URLs', async () => {
    const uploader = createUploader({
      endpoint: '/__test/upload',
      autoUpload: false,
      generatePreview: true,
      previewOptions: { maxWidth: 100, maxHeight: 100 },
    })
    try {
      const previewed: string[] = []
      uploader.on('preview', (file) => previewed.push(file.name))
      const item = uploader.addFile(await pngFile(300, 150, 'wide.png'))
      uploader.addFile(broken())
      await expect.poll(() => previewed).toEqual(['wide.png'])
      expect(item).toMatchObject({ width: 300, height: 150 })
      expect(await imageSize(item.preview!)).toEqual({ width: 100, height: 50 })
      await expect.poll(() => urls.live()).toEqual([])
    } finally {
      uploader.destroy()
    }
  })
})

describe('dimensions and compression', () => {
  test('getImageDimensions reads the natural size and revokes on success and failure', async () => {
    expect(await getImageDimensions(await pngFile(321, 123))).toEqual({ width: 321, height: 123 })
    await expect(getImageDimensions(broken())).rejects.toThrow()
    expect(urls.created).toHaveLength(2)
    expect(urls.live()).toEqual([])
  })

  test('validateImageDimensions checks the real size', async () => {
    const image = await pngFile(800, 600)
    expect(await validateImageDimensions(image, { maxWidth: 1000, minHeight: 500 })).toEqual({
      valid: true,
      errors: [],
    })
    const tooWide = await validateImageDimensions(image, { maxWidth: 640 })
    expect(tooWide.valid).toBe(false)
    expect(tooWide.errors[0]!.code).toBe('INVALID_DIMENSIONS')
    expect((await validateImageDimensions(broken(), { maxWidth: 10 })).valid).toBe(false)
    expect(urls.live()).toEqual([])
  })

  test('upload-time validation with image limits uses the real dimensions', async () => {
    const key = uniqueKey('dimensions')
    const uploader = createUploader({
      endpoint: `/__test/upload?key=${key}`,
      autoUpload: false,
      maxImageWidth: 500,
    })
    try {
      const small = uploader.addFile(await pngFile(400, 300, 'small.png'))
      const large = uploader.addFile(await pngFile(600, 300, 'large.png'))
      await uploader.uploadAll()
      expect([small.status, large.status]).toEqual(['completed', 'error'])
      expect(large.error?.code).toBe('INVALID_DIMENSIONS')
      expect(large.error?.message).toContain('Width 600px exceeds maximum 500px')
      // Only the valid image was sent.
      expect((await serverLog(key)).requests).toHaveLength(1)
      expect(urls.live()).toEqual([])
    } finally {
      uploader.destroy()
    }
  })

  test('compressImage encodes a smaller JPEG within the bounds and revokes', async () => {
    const compressed = await compressImage(await pngFile(1000, 500, 'photo.png'), {
      maxWidth: 200,
      maxHeight: 200,
      quality: 0.5,
    })
    expect(compressed.name).toBe('photo.jpeg')
    expect(compressed.type).toBe('image/jpeg')
    const url = URL.createObjectURL(compressed)
    expect(await imageSize(url)).toEqual({ width: 200, height: 100 })
    URL.revokeObjectURL(url)
    expect(urls.live()).toEqual([])
  })
})
