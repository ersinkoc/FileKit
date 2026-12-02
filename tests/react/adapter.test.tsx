/**
 * Tests for the React adapter (hooks + components).
 */
import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  DropZone,
  FileInput,
  FileKitProvider,
  FileList,
  ImagePreview,
  UploadProgress,
  useDropZone,
  useFileKitContext,
  useFileSelect,
  useImagePreview,
  useUploader,
} from '../../src/adapters/react'
import type { FileItem } from '../../src/types'
import { sleep } from '../helpers/fake-server'

afterEach(() => {
  cleanup()
})

const textFile = (content = 'abc', name = 'file.txt') =>
  new File([content], name, { type: 'text/plain' })

function dropEvent(files: File[]) {
  return {
    dataTransfer: {
      files,
      items: files.map((f) => ({ kind: 'file', type: f.type })),
      dropEffect: 'none',
    },
  }
}

describe('README example: <DropZone onDrop={addFiles}> with useUploader', () => {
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

  it('hands dropped files to the external uploader', async () => {
    render(<FileUpload />)
    const zone = screen.getByText('Drag files here or click to browse').parentElement as HTMLElement

    fireEvent.dragEnter(zone, dropEvent([textFile()]))
    expect(screen.getByText('Drop files here...')).toBeTruthy()

    fireEvent.drop(zone, dropEvent([textFile('abc', 'dropped.txt')]))
    expect(screen.getByText('dropped.txt')).toBeTruthy()

    await act(async () => {
      fireEvent.click(screen.getByText('Upload All'))
      await sleep(40)
    })
    expect(screen.getByText('completed')).toBeTruthy()
  })
})

describe('DropZone', () => {
  it('calls onUploadStart once per upload across re-renders', async () => {
    const onUploadStart = vi.fn()
    const onUploadComplete = vi.fn()
    const { rerender, container } = render(
      <DropZone endpoint="/up" autoUpload onUploadStart={(f) => onUploadStart(f)}>
        drop
      </DropZone>
    )
    // New inline callbacks on every render
    rerender(
      <DropZone
        endpoint="/up"
        autoUpload
        onUploadStart={(f) => onUploadStart(f)}
        onUploadComplete={onUploadComplete}
      >
        drop
      </DropZone>
    )
    rerender(
      <DropZone
        endpoint="/up"
        autoUpload
        onUploadStart={(f) => onUploadStart(f)}
        onUploadComplete={onUploadComplete}
      >
        drop
      </DropZone>
    )

    await act(async () => {
      fireEvent.drop(container.firstChild as HTMLElement, dropEvent([textFile()]))
      await sleep(40)
    })

    expect(onUploadStart).toHaveBeenCalledTimes(1)
    // Callback added in a later render is used (config kept in sync)
    expect(onUploadComplete).toHaveBeenCalledTimes(1)
  })

  it('applies state classes and respects multiple={false}', () => {
    const onFilesAdded = vi.fn()
    const { container } = render(
      <DropZone
        endpoint="/up"
        multiple={false}
        className="zone"
        activeClassName="active"
        onFilesAdded={onFilesAdded}
      >
        drop
      </DropZone>
    )
    const zone = container.firstChild as HTMLElement

    fireEvent.dragEnter(zone, dropEvent([textFile()]))
    expect(zone.className).toBe('zone active')
    fireEvent.dragLeave(zone, dropEvent([textFile()]))
    expect(zone.className).toBe('zone')

    fireEvent.drop(zone, dropEvent([textFile('a', 'a.txt'), textFile('b', 'b.txt')]))
    expect(onFilesAdded).toHaveBeenCalledTimes(1)
  })

  it('renders on the server without touching the DOM', async () => {
    const { renderToString } = await import('react-dom/server')
    const html = renderToString(<DropZone endpoint="/up">drop here</DropZone>)
    expect(html).toContain('drop here')
  })
})

describe('useDropZone', () => {
  it('keeps nested dragenter/dragleave balanced', () => {
    function Zone() {
      const { getRootProps, getInputProps, isDragActive, files } = useDropZone({ endpoint: '/up' })
      return (
        <div {...getRootProps()} data-testid="zone">
          <input {...getInputProps()} data-testid="input" />
          <span data-testid="child">{isDragActive ? 'active' : 'idle'}</span>
          <span>{files.length} files</span>
        </div>
      )
    }
    render(<Zone />)
    const zone = screen.getByTestId('zone')
    const child = screen.getByTestId('child')

    fireEvent.dragEnter(zone, dropEvent([textFile()]))
    fireEvent.dragEnter(child, dropEvent([textFile()]))
    fireEvent.dragLeave(zone, dropEvent([textFile()]))
    expect(child.textContent).toBe('active')
    fireEvent.dragLeave(child, dropEvent([textFile()]))
    expect(child.textContent).toBe('idle')

    fireEvent.drop(zone, dropEvent([textFile()]))
    expect(screen.getByText('1 files')).toBeTruthy()
  })

  it('does not re-trigger the input when its own click bubbles to the root', () => {
    function Zone() {
      const { getRootProps, getInputProps } = useDropZone({ endpoint: '/up' })
      return (
        <div {...getRootProps()} data-testid="zone">
          <input {...getInputProps()} data-testid="input" />
        </div>
      )
    }
    render(<Zone />)
    const input = screen.getByTestId('input')
    const clicks = vi.fn()
    input.addEventListener('click', clicks)

    fireEvent.click(screen.getByTestId('zone'))
    expect(clicks).toHaveBeenCalledTimes(1)
  })
})

describe('useUploader', () => {
  it('tracks files and progress through an upload', async () => {
    const { result } = renderHook(() => useUploader({ endpoint: '/up' }))

    act(() => {
      result.current.addFiles([textFile()])
    })
    expect(result.current.files).toHaveLength(1)

    await act(async () => {
      await result.current.uploadAll()
    })

    expect(result.current.progress.percentage).toBe(100)
    expect(result.current.progress.completedFiles).toBe(1)
    expect(result.current.isUploading).toBe(false)
  })

  it('uses the latest callbacks passed on re-render', async () => {
    const first = vi.fn()
    const second = vi.fn()
    const { result, rerender } = renderHook(
      ({ onComplete }) => useUploader({ endpoint: '/up', onComplete }),
      { initialProps: { onComplete: first } }
    )
    rerender({ onComplete: second })

    await act(async () => {
      const [item] = result.current.addFiles([textFile()])
      await result.current.upload(item?.id)
    })

    expect(first).not.toHaveBeenCalled()
    expect(second).toHaveBeenCalledTimes(1)
  })

  it('removes files and queries them by status', () => {
    const { result } = renderHook(() => useUploader({ endpoint: '/up' }))

    let ids: string[] = []
    act(() => {
      ids = result.current
        .addFiles([textFile('a', 'a.txt'), textFile('b', 'b.txt'), textFile('c', 'c.txt')])
        .map((f) => f.id)
    })
    expect(result.current.getFilesByStatus('pending')).toHaveLength(3)

    act(() => result.current.removeFile(ids[0] as string))
    expect(result.current.files.map((f) => f.id)).toEqual(ids.slice(1))

    act(() => result.current.removeAll())
    expect(result.current.files).toHaveLength(0)
    expect(result.current.getFilesByStatus('pending')).toHaveLength(0)
  })
})

describe('useFileSelect', () => {
  it('removes its hidden input on unmount and reports selections', () => {
    const onSelect = vi.fn()
    const { result, unmount } = renderHook(() => useFileSelect({ multiple: true, onSelect }))

    const clickSpy = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => {})
    act(() => result.current.open())
    clickSpy.mockRestore()

    const input = document.body.querySelector('input[type="file"]') as HTMLInputElement
    expect(input).toBeTruthy()
    Object.defineProperty(input, 'files', { value: [textFile()], configurable: true })
    act(() => {
      input.onchange?.(new Event('change'))
    })
    expect(onSelect).toHaveBeenCalledTimes(1)
    expect(result.current.files).toHaveLength(1)

    unmount()
    expect(document.body.querySelector('input[type="file"]')).toBeNull()
  })
})

describe('useImagePreview / ImagePreview', () => {
  const image = () => new File(['img'], 'photo.png', { type: 'image/png' })

  it('clears a previous preview when switching to a non-image', async () => {
    const { result, rerender } = renderHook(({ file }) => useImagePreview(file), {
      initialProps: { file: image() },
    })
    // FileReader finishes on its own schedule (slower under load): wait for the preview
    await waitFor(() => expect(result.current.preview).toMatch(/^data:/))

    rerender({ file: textFile() })
    expect(result.current.preview).toBeNull()
    expect(result.current.error?.message).toBe('File is not an image')
  })

  it('calls onLoad once, not on every render', async () => {
    const onLoad = vi.fn()
    const file = image()
    const { rerender } = render(<ImagePreview file={file} onLoad={onLoad} />)
    await waitFor(() => expect(onLoad).toHaveBeenCalled())
    rerender(<ImagePreview file={file} onLoad={onLoad} className="x" />)
    rerender(<ImagePreview file={file} onLoad={onLoad} className="y" />)

    expect(onLoad).toHaveBeenCalledTimes(1)
    expect(screen.getByAltText('Preview')).toBeTruthy()
  })
})

describe('FileInput', () => {
  it('validates accept (incl. extensions) and maxFileSize', () => {
    const onChange = vi.fn()
    const onError = vi.fn()
    const { container } = render(
      <FileInput accept=".pdf, image/*" maxFileSize={10} onChange={onChange} onError={onError} />
    )
    const input = container.querySelector('input') as HTMLInputElement
    Object.defineProperty(input, 'files', {
      value: [
        new File(['%PDF'], 'doc.pdf', { type: '' }),
        new File(['x'], 'a.txt', { type: 'text/plain' }),
        new File(['x'.repeat(20)], 'big.png', { type: 'image/png' }),
      ],
    })
    fireEvent.change(input)

    expect(onChange.mock.calls[0]?.[0].map((f: File) => f.name)).toEqual(['doc.pdf'])
    expect(onError.mock.calls[0]?.[0].map((e: { code: string }) => e.code)).toEqual([
      'INVALID_TYPE',
      'FILE_TOO_LARGE',
    ])
  })
})

describe('FileList and UploadProgress', () => {
  it('renders items, progress and actions', () => {
    const onRemove = vi.fn()
    const file = {
      id: '1',
      name: 'a.txt',
      size: 2048,
      status: 'error',
      progress: 0,
    } as unknown as FileItem
    render(<FileList files={[file]} onRemove={onRemove} onRetry={() => {}} />)
    fireEvent.click(screen.getByText('Remove'))
    expect(onRemove).toHaveBeenCalledWith(file)
    expect(screen.getByText('Retry')).toBeTruthy()
    expect(screen.getByText('2.00 KB')).toBeTruthy()

    render(
      <UploadProgress
        progress={{
          totalFiles: 2,
          completedFiles: 1,
          failedFiles: 0,
          totalBytes: 100,
          uploadedBytes: 50,
          percentage: 50,
          speed: 10,
          remainingTime: 5,
        }}
        showSpeed
        showRemaining
        showFileCount
        showBytes
      />
    )
    expect(screen.getByText('50%')).toBeTruthy()
    expect(screen.getByText('0:05 remaining')).toBeTruthy()
  })
})

describe('FileKitProvider', () => {
  it('provides a shared uploader', () => {
    let uploaderFiles = -1
    function Consumer() {
      const { uploader } = useFileKitContext()
      uploaderFiles = uploader.getFiles().length
      return null
    }
    render(
      <FileKitProvider endpoint="/up">
        <Consumer />
      </FileKitProvider>
    )
    expect(uploaderFiles).toBe(0)

    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(() => renderHook(() => useFileKitContext())).toThrow(/FileKitProvider/)
    consoleError.mockRestore()
  })
})
