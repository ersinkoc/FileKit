import type { DropZone, DropZoneConfig } from '../types'
import { createUploader } from './uploader'
import { matchesAnyMimePattern } from '../utils/mime'

/**
 * Check whether the types announced during a drag (no file names available
 * yet) can satisfy the accept patterns. Unknown types are accepted here and
 * validated on drop.
 */
export function isDragAcceptable(
  dataTransfer: DataTransfer | null | undefined,
  allowedTypes: string[] | undefined
): boolean {
  if (!dataTransfer || !allowedTypes || allowedTypes.length === 0) {
    return true
  }

  const items = dataTransfer.items
  if (!items) {
    return true
  }

  for (let i = 0; i < items.length; i++) {
    const item = items[i]
    if (!item || item.kind !== 'file' || !item.type) {
      continue
    }
    const hasExtensionPattern = allowedTypes.some((p) => p.trim().startsWith('.'))
    if (!matchesAnyMimePattern(item.type, allowedTypes) && !hasExtensionPattern) {
      return false
    }
  }

  return true
}

/**
 * Files of a drop, without dropped folders. Browsers list a folder in
 * `dataTransfer.files` as an unreadable File; only the matching entry of
 * `dataTransfer.items` tells it apart.
 */
export function getDroppedFiles(dataTransfer: DataTransfer): File[] {
  const files = Array.from(dataTransfer.files)
  const items = dataTransfer.items as DataTransferItemList | undefined
  if (!items) return files
  const fileItems = Array.from(items).filter((item) => item.kind === 'file')
  // `items` and `files` list the dropped entries in the same order
  if (fileItems.length !== files.length) return files
  return files.filter((_, index) => {
    const item = fileItems[index]
    const entry = typeof item?.webkitGetAsEntry === 'function' ? item.webkitGetAsEntry() : null
    return !entry?.isDirectory
  })
}

/**
 * Apply the `multiple` option to a list of files
 */
export function limitFiles(fileList: FileList | File[], multiple: boolean | undefined): File[] {
  const filesArray = Array.from(fileList)
  return multiple === false ? filesArray.slice(0, 1) : filesArray
}

/**
 * Create a drop zone attached to an element
 */
export function createDropZone(
  element: HTMLElement,
  config: DropZoneConfig
): DropZone {
  const uploader = createUploader(config)

  let dragActive = false
  let dragAccept = false
  let dragReject = false
  let hiddenInput: HTMLInputElement | null = null
  // Elements the current drag has entered (dragenter/dragleave fire for every
  // child element, and relatedTarget is null in some browsers)
  let dragTargets: EventTarget[] = []

  // Create hidden file input
  function createHiddenInput(): HTMLInputElement {
    const input = document.createElement('input')
    input.type = 'file'
    input.multiple = config.multiple ?? true
    input.style.display = 'none'

    if (config.allowedTypes && config.allowedTypes.length > 0) {
      input.accept = config.allowedTypes.join(',')
    }

    input.addEventListener('change', handleInputChange)
    element.appendChild(input)

    return input
  }

  // Handle file input change
  function handleInputChange(event: Event): void {
    const input = event.target as HTMLInputElement
    if (input.files && input.files.length > 0) {
      addFiles(input.files)
      input.value = '' // Reset for next selection
    }
  }

  // Add files from the file dialog
  function addFiles(fileList: FileList): void {
    const items = uploader.addFiles(limitFiles(fileList, config.multiple))
    const event =
      typeof DragEvent === 'function' ? new DragEvent('drop') : (new Event('drop') as DragEvent)
    config.onDrop?.(items, event)
  }

  // Check if files are acceptable
  function checkAcceptable(dataTransfer: DataTransfer): boolean {
    return isDragAcceptable(dataTransfer, config.allowedTypes)
  }

  function resetDragState(): void {
    dragTargets = []
    dragActive = false
    dragAccept = false
    dragReject = false
    updateClasses()
  }

  // Update visual classes
  function updateClasses(): void {
    if (config.activeClass) {
      element.classList.toggle(config.activeClass, dragActive)
    }
    if (config.acceptClass) {
      element.classList.toggle(config.acceptClass, dragAccept)
    }
    if (config.rejectClass) {
      element.classList.toggle(config.rejectClass, dragReject)
    }
  }

  // Handle drag enter
  function handleDragEnter(event: DragEvent): void {
    event.preventDefault()
    event.stopPropagation()

    if (event.target && !dragTargets.includes(event.target)) {
      dragTargets.push(event.target)
    }

    const wasActive = dragActive
    dragActive = true

    if (wasActive) {
      return // Entering a child element of an already active zone
    }

    if (event.dataTransfer) {
      const acceptable = checkAcceptable(event.dataTransfer)
      dragAccept = acceptable
      dragReject = !acceptable
    }

    updateClasses()
    config.onDragEnter?.(event)
  }

  // Handle drag over
  function handleDragOver(event: DragEvent): void {
    event.preventDefault()
    event.stopPropagation()

    if (event.dataTransfer) {
      event.dataTransfer.dropEffect = dragAccept ? 'copy' : 'none'
    }

    config.onDragOver?.(event)
  }

  // Handle drag leave
  function handleDragLeave(event: DragEvent): void {
    event.preventDefault()
    event.stopPropagation()

    // Only deactivate if leaving the element entirely
    dragTargets = dragTargets.filter(
      (target) => target !== event.target && target instanceof Node && element.contains(target)
    )
    const relatedTarget = event.relatedTarget as Node | null
    if (dragTargets.length > 0 || (relatedTarget && element.contains(relatedTarget))) {
      return
    }

    resetDragState()
    config.onDragLeave?.(event)
  }

  // Handle drop
  function handleDrop(event: DragEvent): void {
    event.preventDefault()
    event.stopPropagation()

    resetDragState()

    if (!event.dataTransfer) {
      return
    }

    const files = limitFiles(getDroppedFiles(event.dataTransfer), config.multiple)
    if (files.length > 0) {
      const items = uploader.addFiles(files)
      config.onDrop?.(items, event)
    }
  }

  // Handle click
  function handleClick(event: MouseEvent): void {
    // The synthetic click on the hidden input bubbles up to the zone: let it
    // through, otherwise preventDefault() would cancel the file dialog.
    if (config.clickable === false || (hiddenInput && event.target === hiddenInput)) {
      return
    }

    event.preventDefault()
    open()
  }

  // Open file dialog
  function open(): void {
    if (!hiddenInput) {
      hiddenInput = createHiddenInput()
    }
    hiddenInput.click()
  }

  // Add event listeners
  element.addEventListener('dragenter', handleDragEnter)
  element.addEventListener('dragover', handleDragOver)
  element.addEventListener('dragleave', handleDragLeave)
  element.addEventListener('drop', handleDrop)
  element.addEventListener('click', handleClick)

  // Create hidden input
  hiddenInput = createHiddenInput()

  // State getters
  function isDragActive(): boolean {
    return dragActive
  }

  function isDragAccept(): boolean {
    return dragAccept
  }

  function isDragReject(): boolean {
    return dragReject
  }

  // Cleanup
  function destroy(): void {
    element.removeEventListener('dragenter', handleDragEnter)
    element.removeEventListener('dragover', handleDragOver)
    element.removeEventListener('dragleave', handleDragLeave)
    element.removeEventListener('drop', handleDrop)
    element.removeEventListener('click', handleClick)

    if (hiddenInput) {
      hiddenInput.removeEventListener('change', handleInputChange)
      hiddenInput.remove()
      hiddenInput = null
    }

    dragTargets = []

    // Remove classes
    if (config.activeClass) element.classList.remove(config.activeClass)
    if (config.acceptClass) element.classList.remove(config.acceptClass)
    if (config.rejectClass) element.classList.remove(config.rejectClass)

    uploader.destroy()
  }

  return {
    uploader,
    isDragActive,
    isDragAccept,
    isDragReject,
    open,
    destroy,
  }
}
