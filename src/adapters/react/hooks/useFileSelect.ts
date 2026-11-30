import { useCallback, useEffect, useRef, useState } from 'react'

export interface FileSelectOptions {
  multiple?: boolean
  accept?: string
  onSelect?: (files: File[]) => void
}

export interface UseFileSelectResult {
  open: () => void
  files: File[]
  clear: () => void
}

export function useFileSelect(options: FileSelectOptions = {}): UseFileSelectResult {
  const [files, setFiles] = useState<File[]>([])
  const inputRef = useRef<HTMLInputElement | null>(null)
  const optionsRef = useRef(options)
  optionsRef.current = options

  // Remove the hidden input on unmount
  useEffect(() => {
    return () => {
      inputRef.current?.remove()
      inputRef.current = null
    }
  }, [])

  // Create hidden input on demand
  const getInput = useCallback(() => {
    if (!inputRef.current) {
      const input = document.createElement('input')
      input.type = 'file'
      input.style.display = 'none'
      document.body.appendChild(input)
      inputRef.current = input
    }

    const input = inputRef.current
    input.multiple = options.multiple ?? false
    if (options.accept) {
      input.accept = options.accept
    } else {
      input.removeAttribute('accept')
    }

    return input
  }, [options.multiple, options.accept])

  // Open file dialog
  const open = useCallback(() => {
    const input = getInput()

    input.onchange = () => {
      const selectedFiles = input.files
      if (selectedFiles && selectedFiles.length > 0) {
        const filesArray = Array.from(selectedFiles)
        setFiles(filesArray)
        optionsRef.current.onSelect?.(filesArray)
      }
      input.value = ''
    }

    input.click()
  }, [getInput])

  // Clear selected files
  const clear = useCallback(() => {
    setFiles([])
  }, [])

  return {
    open,
    files,
    clear,
  }
}
