import { useEffect, useRef, type ReactNode } from 'react'
import type { PreviewOptions, ImageDimensions } from '../../../types'
import { useImagePreview } from '../hooks/useImagePreview'

export interface ImagePreviewProps extends PreviewOptions {
  file: File | null

  // Fallback
  fallback?: ReactNode

  // Loading
  loading?: ReactNode

  // Callbacks
  onLoad?: (dimensions: ImageDimensions) => void
  onError?: (error: Error) => void

  // Customization
  className?: string
  alt?: string
}

export function ImagePreview({
  file,
  maxWidth,
  maxHeight,
  quality,
  type,
  fallback,
  loading,
  onLoad,
  onError,
  className,
  alt = 'Preview',
}: ImagePreviewProps) {
  const { preview, isLoading, error, dimensions } = useImagePreview(file, {
    maxWidth,
    maxHeight,
    quality,
    type,
  })

  // Handle callbacks (once per result, not on every render)
  const onLoadRef = useRef(onLoad)
  const onErrorRef = useRef(onError)
  onLoadRef.current = onLoad
  onErrorRef.current = onError

  useEffect(() => {
    if (dimensions) onLoadRef.current?.(dimensions)
  }, [dimensions])

  useEffect(() => {
    if (error) onErrorRef.current?.(error)
  }, [error])

  // Loading state
  if (isLoading) {
    return <>{loading ?? <div className={className}>Loading...</div>}</>
  }

  // Error state
  if (error || !preview) {
    return <>{fallback ?? null}</>
  }

  // Render preview
  return (
    <img
      src={preview}
      alt={alt}
      className={className}
      style={{
        maxWidth: maxWidth ?? 'auto',
        maxHeight: maxHeight ?? 'auto',
        objectFit: 'contain',
      }}
    />
  )
}
