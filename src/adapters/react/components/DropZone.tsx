import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react'
import type { FileItem, OverallProgress, UploaderConfig } from '../../../types'
import { useDropZone } from '../hooks/useDropZone'

export interface DropZoneRenderProps {
  isDragActive: boolean
  isDragAccept: boolean
  isDragReject: boolean
  files: FileItem[]
  progress: OverallProgress
  open: () => void
}

// Configuration props that are passed to the uploader
export interface DropZoneConfigProps extends Omit<UploaderConfig, 'endpoint'> {
  /**
   * Upload endpoint of the DropZone's own uploader. Not needed when `onDrop`
   * is used to hand the files to another uploader.
   */
  endpoint?: UploaderConfig['endpoint']
  multiple?: boolean
  clickable?: boolean
}

export interface DropZoneProps extends DropZoneConfigProps {
  children?: ReactNode | ((props: DropZoneRenderProps) => ReactNode)

  // Container props
  className?: string
  style?: CSSProperties

  /**
   * Receives the dropped/selected files. When set, the files are passed to
   * this callback only (e.g. `onDrop={addFiles}` from `useUploader`) and are
   * not added to the DropZone's own uploader.
   */
  onDrop?: (files: File[]) => void

  // Callbacks
  onFilesAdded?: (files: FileItem[]) => void
  onUploadStart?: (file: FileItem) => void
  onUploadProgress?: (progress: { file: FileItem; percentage: number }) => void
  onUploadComplete?: (file: FileItem, response: unknown) => void
  onUploadError?: (file: FileItem, error: Error) => void
  onAllComplete?: (files: FileItem[]) => void

  // Classes for different states
  activeClassName?: string
  acceptClassName?: string
  rejectClassName?: string
}

export function DropZone({
  children,
  className,
  style,
  activeClassName,
  acceptClassName,
  rejectClassName,
  onDrop,
  onFilesAdded,
  onUploadStart,
  onUploadProgress,
  onUploadComplete,
  onUploadError,
  onAllComplete,
  multiple,
  clickable,
  ...uploaderConfig
}: DropZoneProps) {
  const {
    getRootProps,
    getInputProps,
    isDragActive,
    isDragAccept,
    isDragReject,
    files,
    open,
    uploader,
  } = useDropZone({
    ...uploaderConfig,
    multiple,
    clickable,
    onFilesSelected: onDrop,
    // Map component callbacks to uploader config callbacks
    onAdd: onFilesAdded ? (file) => onFilesAdded([file]) : undefined,
    onProgress: onUploadProgress
      ? (progress) => onUploadProgress({ file: progress.file, percentage: progress.percentage })
      : undefined,
    onComplete: onUploadComplete,
    onError: onUploadError,
    onAllComplete,
  })

  // Subscribe once to 'start'; always call the latest onUploadStart prop
  const onUploadStartRef = useRef(onUploadStart)
  onUploadStartRef.current = onUploadStart
  useEffect(() => {
    return uploader.on('start', (file) => onUploadStartRef.current?.(file))
  }, [uploader])

  // Build class names
  const classNames = [
    className,
    isDragActive && activeClassName,
    isDragAccept && acceptClassName,
    isDragReject && rejectClassName,
  ]
    .filter(Boolean)
    .join(' ')

  // Render props
  const renderProps: DropZoneRenderProps = {
    isDragActive,
    isDragAccept,
    isDragReject,
    files,
    progress: uploader.getProgress(),
    open,
  }

  return (
    <div {...getRootProps()} className={classNames || undefined} style={style}>
      <input {...getInputProps()} />
      {typeof children === 'function' ? children(renderProps) : children}
    </div>
  )
}
