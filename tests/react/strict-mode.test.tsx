/**
 * The React adapter under StrictMode: the effect cleanup + re-run it performs
 * on mount must not destroy the uploader that the component keeps using.
 */
import { act, cleanup, fireEvent, render, renderHook } from '@testing-library/react'
import { StrictMode, useEffect, useRef } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  FileKitProvider,
  useDropZone,
  useFileKitContext,
  useUploader,
} from '../../src/adapters/react'
import type { Uploader } from '../../src/types'

afterEach(() => {
  cleanup()
})

const textFile = (name = 'a.txt') => new File(['abc'], name, { type: 'text/plain' })
const flushMicrotasks = () =>
  act(async () => {
    await Promise.resolve()
  })

describe('StrictMode', () => {
  it('useUploader keeps a file added while mounting', async () => {
    let api: ReturnType<typeof useUploader> | null = null
    function Upload() {
      api = useUploader({ endpoint: '/up', autoUpload: false })
      const added = useRef(false)
      const { addFile } = api
      useEffect(() => {
        if (added.current) return
        added.current = true
        addFile(textFile())
      }, [addFile])
      return null
    }
    render(
      <StrictMode>
        <Upload />
      </StrictMode>
    )
    await flushMicrotasks()

    expect(api!.uploader.getFiles()).toHaveLength(1)
    expect(api!.files).toHaveLength(1)
  })

  it('useUploader destroys its uploader only after a real unmount', async () => {
    const { result, unmount } = renderHook(
      () => useUploader({ endpoint: '/up', autoUpload: false }),
      {
        wrapper: StrictMode,
      }
    )
    const destroy = vi.spyOn(result.current.uploader, 'destroy')
    await flushMicrotasks()
    act(() => {
      result.current.addFile(textFile())
    })
    expect(result.current.files).toHaveLength(1)
    expect(destroy).not.toHaveBeenCalled()

    unmount()
    await Promise.resolve()
    expect(destroy).toHaveBeenCalledTimes(1)
  })

  it('useDropZone adds dropped files to a live uploader', async () => {
    let api: ReturnType<typeof useDropZone> | null = null
    function Zone() {
      api = useDropZone({ endpoint: '/up', autoUpload: false })
      return <div data-testid="zone" {...api.getRootProps()} />
    }
    const view = render(
      <StrictMode>
        <Zone />
      </StrictMode>
    )
    await flushMicrotasks()
    const destroy = vi.spyOn(api!.uploader, 'destroy')

    fireEvent.drop(view.getByTestId('zone'), {
      dataTransfer: { files: [textFile()], items: [{ kind: 'file', type: 'text/plain' }] },
    })

    expect(api!.files).toHaveLength(1)
    expect(api!.uploader.getFiles()).toHaveLength(1)
    expect(destroy).not.toHaveBeenCalled()
  })

  it('FileKitProvider gives children an uploader that is not destroyed on mount', async () => {
    let uploader: Uploader | null = null
    function Child() {
      const context = useFileKitContext()
      uploader = context.uploader
      const added = useRef(false)
      useEffect(() => {
        if (added.current) return
        added.current = true
        context.uploader.addFile(textFile('mounted.txt'))
      }, [context.uploader])
      return null
    }
    const view = render(
      <StrictMode>
        <FileKitProvider endpoint="/up" autoUpload={false}>
          <Child />
        </FileKitProvider>
      </StrictMode>
    )
    await flushMicrotasks()
    const destroy = vi.spyOn(uploader!, 'destroy')
    uploader!.addFile(textFile())
    expect(uploader!.getFiles().map((file) => file.name)).toEqual(['mounted.txt', 'a.txt'])

    view.unmount()
    await Promise.resolve()
    expect(destroy).toHaveBeenCalledTimes(1)
  })
})
