import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type HTMLAttributes,
  type InputHTMLAttributes,
  type DragEvent as ReactDragEvent,
  type MouseEvent as ReactMouseEvent,
  type ChangeEvent as ReactChangeEvent,
} from 'react'
import type { DropZoneConfig, FileItem, Uploader, UploaderConfig } from '../../../types'
import { createUploader } from '../../../core/uploader'
import { useOwnedUploader } from './useOwnedUploader'
import { getDroppedFiles, isDragAcceptable, limitFiles } from '../../../core/drop-zone'

/**
 * Options for useDropZone. `endpoint` is only required when the hook's own
 * uploader is used; pass `onFilesSelected` to hand dropped/selected files to
 * something else (e.g. a `useUploader` instance) instead.
 */
export type UseDropZoneConfig = Omit<DropZoneConfig, 'endpoint'> & {
  endpoint?: UploaderConfig['endpoint']
  /**
   * Receives the dropped/selected files. When set, files are NOT added to the
   * hook's internal uploader.
   */
  onFilesSelected?: (files: File[]) => void
}

const missingEndpoint = (): string => {
  throw new Error('endpoint is required to upload files')
}

export interface UseDropZoneResult {
  // Props to spread
  getRootProps: () => HTMLAttributes<HTMLElement>
  getInputProps: () => InputHTMLAttributes<HTMLInputElement>

  // State
  isDragActive: boolean
  isDragAccept: boolean
  isDragReject: boolean

  // Files
  files: FileItem[]

  // Open dialog
  open: () => void

  // Uploader access
  uploader: Uploader
}

export function useDropZone(config: UseDropZoneConfig): UseDropZoneResult {
  const [isDragActive, setIsDragActive] = useState(false)
  const [isDragAccept, setIsDragAccept] = useState(false)
  const [isDragReject, setIsDragReject] = useState(false)
  const [files, setFiles] = useState<FileItem[]>([])

  const inputRef = useRef<HTMLInputElement | null>(null)
  const dragCounter = useRef(0)
  const configRef = useRef(config)
  configRef.current = config

  // Create uploader
  // Created once (and destroyed after unmount); the effect below syncs later config
  const uploader = useOwnedUploader(() =>
    createUploader({ ...config, endpoint: config.endpoint ?? missingEndpoint })
  )

  // Keep the uploader in sync with the latest props (callbacks, limits, ...)
  useEffect(() => {
    const { onFilesSelected: _onFilesSelected, ...rest } = config
    uploader.setConfig({ ...rest, endpoint: config.endpoint ?? missingEndpoint })
  })

  // Update files state
  const updateFiles = useCallback(() => {
    setFiles([...uploader.getFiles()])
  }, [uploader])

  // Subscribe to uploader events
  useEffect(() => {
    const unsubscribers = [
      uploader.on('add', updateFiles),
      uploader.on('remove', updateFiles),
      uploader.on('complete', updateFiles),
      uploader.on('error', updateFiles),
      uploader.on('progress', updateFiles),
    ]
    updateFiles()

    return () => {
      unsubscribers.forEach((unsub) => unsub())
    }
  }, [uploader, updateFiles])

  // Check if files are acceptable
  const checkAcceptable = useCallback(
    (dataTransfer: DataTransfer): boolean => isDragAcceptable(dataTransfer, config.allowedTypes),
    [config.allowedTypes]
  )

  // Hand files to onFilesSelected, or add them to the internal uploader
  const acceptFiles = useCallback(
    (fileList: FileList | File[]): FileItem[] => {
      const selected = limitFiles(fileList, configRef.current.multiple)
      if (selected.length === 0) return []
      const external = configRef.current.onFilesSelected
      if (external) {
        external(selected)
        return []
      }
      const items = uploader.addFiles(selected)
      updateFiles()
      return items
    },
    [uploader, updateFiles]
  )

  // Handle drag enter
  const handleDragEnter = useCallback(
    (event: ReactDragEvent) => {
      event.preventDefault()
      event.stopPropagation()

      dragCounter.current++
      if (dragCounter.current > 1) return // entering a child element

      if (event.dataTransfer) {
        const acceptable = checkAcceptable(event.dataTransfer)
        setIsDragActive(true)
        setIsDragAccept(acceptable)
        setIsDragReject(!acceptable)
      }

      config.onDragEnter?.(event.nativeEvent)
    },
    [config, checkAcceptable]
  )

  // Handle drag over
  const handleDragOver = useCallback(
    (event: ReactDragEvent) => {
      event.preventDefault()
      event.stopPropagation()

      if (event.dataTransfer) {
        event.dataTransfer.dropEffect = isDragAccept ? 'copy' : 'none'
      }

      config.onDragOver?.(event.nativeEvent)
    },
    [config, isDragAccept]
  )

  // Handle drag leave
  const handleDragLeave = useCallback(
    (event: ReactDragEvent) => {
      event.preventDefault()
      event.stopPropagation()

      dragCounter.current = Math.max(0, dragCounter.current - 1)

      if (dragCounter.current === 0) {
        setIsDragActive(false)
        setIsDragAccept(false)
        setIsDragReject(false)
      }

      config.onDragLeave?.(event.nativeEvent)
    },
    [config]
  )

  // Handle drop
  const handleDrop = useCallback(
    (event: ReactDragEvent) => {
      event.preventDefault()
      event.stopPropagation()

      dragCounter.current = 0
      setIsDragActive(false)
      setIsDragAccept(false)
      setIsDragReject(false)

      if (!event.dataTransfer) return

      const droppedFiles = getDroppedFiles(event.dataTransfer)
      if (droppedFiles.length > 0) {
        const items = acceptFiles(droppedFiles)
        config.onDrop?.(items, event.nativeEvent)
      }
    },
    [acceptFiles, config]
  )

  // Handle click
  const handleClick = useCallback(
    (event: ReactMouseEvent) => {
      // Ignore the click that bubbles up from the hidden input itself
      if (config.clickable === false || event.target === inputRef.current) return
      event.stopPropagation()
      inputRef.current?.click()
    },
    [config.clickable]
  )

  // Handle input change
  const handleInputChange = useCallback(
    (event: ReactChangeEvent<HTMLInputElement>) => {
      const selectedFiles = event.target.files
      if (selectedFiles && selectedFiles.length > 0) {
        acceptFiles(selectedFiles)
      }
      // Reset input
      event.target.value = ''
    },
    [acceptFiles]
  )

  // Open file dialog
  const open = useCallback(() => {
    inputRef.current?.click()
  }, [])

  // Get root props
  const getRootProps = useCallback(
    (): HTMLAttributes<HTMLElement> => ({
      onDragEnter: handleDragEnter,
      onDragOver: handleDragOver,
      onDragLeave: handleDragLeave,
      onDrop: handleDrop,
      onClick: handleClick,
    }),
    [handleDragEnter, handleDragOver, handleDragLeave, handleDrop, handleClick]
  )

  // Get input props
  const getInputProps = useCallback(
    (): InputHTMLAttributes<HTMLInputElement> & { ref: (el: HTMLInputElement | null) => void } => ({
      ref: (el: HTMLInputElement | null) => {
        inputRef.current = el
      },
      type: 'file',
      multiple: config.multiple ?? true,
      accept: config.allowedTypes?.join(','),
      style: { display: 'none' },
      onChange: handleInputChange,
    }),
    [config.multiple, config.allowedTypes, handleInputChange]
  )

  return {
    getRootProps,
    getInputProps,
    isDragActive,
    isDragAccept,
    isDragReject,
    files,
    open,
    uploader,
  }
}
