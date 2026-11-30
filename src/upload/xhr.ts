import type { FileItem, UploadCallbacks, UploaderConfig, XHRUploadHandle } from '../types'
import {
  createNetworkError,
  createServerError,
  createTimeoutError,
  createCancelledError,
  createUnknownError,
} from '../errors'

function parseResponse(text: string): unknown {
  try {
    return JSON.parse(text) as unknown
  } catch {
    return text
  }
}

/**
 * Upload a file using XMLHttpRequest.
 *
 * Progress is reported in bytes of the file (the multipart overhead of the
 * request body is scaled out), so `loaded` never exceeds `file.size`.
 * `abort()` cancels the request and rejects the promise with a `CANCELLED`
 * error without calling `onError`.
 */
export function uploadWithXHR(
  file: FileItem,
  config: UploaderConfig,
  callbacks: UploadCallbacks
): XHRUploadHandle {
  let xhr: XMLHttpRequest | undefined
  let settled = false
  let rejectPromise!: (error: Error) => void

  const promise = new Promise<unknown>((resolve, reject) => {
    rejectPromise = reject

    const fail = (error: ReturnType<typeof createNetworkError>) => {
      if (settled) return
      settled = true
      callbacks.onError?.(error)
      reject(error)
    }

    try {
      // Determine endpoint
      const endpoint =
        typeof config.endpoint === 'function' ? config.endpoint(file) : config.endpoint

      // Create FormData
      const formData = new FormData()
      formData.append(config.fieldName ?? 'file', file.file, file.name)

      // Apply transformRequest if provided
      const finalFormData = config.transformRequest
        ? config.transformRequest(formData, file)
        : formData

      const headers =
        typeof config.headers === 'function' ? config.headers(file) : config.headers

      const request = new XMLHttpRequest()
      xhr = request

      // Configure XHR
      request.open(config.method ?? 'POST', endpoint, true)

      if (headers) {
        for (const [key, value] of Object.entries(headers)) {
          request.setRequestHeader(key, value)
        }
      }

      // Set credentials
      request.withCredentials = config.withCredentials ?? false

      // Set timeout
      if (config.timeout) {
        request.timeout = config.timeout
      }

      // Track upload progress
      request.upload.addEventListener('progress', (event) => {
        if (settled || !event.lengthComputable || !(event.total > 0)) return
        const ratio = Math.min(1, Math.max(0, event.loaded / event.total))
        const loaded = Math.round(ratio * file.size)
        callbacks.onProgress?.(loaded, file.size)
      })

      // Handle completion
      request.onload = () => {
        if (settled) return

        const response = parseResponse(request.responseText)
        if (request.status >= 200 && request.status < 300) {
          settled = true
          callbacks.onComplete?.(response)
          resolve(response)
        } else {
          fail(createServerError(request.status, response, file))
        }
      }

      // Handle network error
      request.onerror = () => {
        fail(createNetworkError(file))
      }

      // Handle timeout
      request.ontimeout = () => {
        fail(createTimeoutError(file))
      }

      // Handle an abort not initiated through abort() (e.g. by the browser)
      request.onabort = () => {
        fail(createCancelledError(file))
      }

      // Send request
      request.send(finalFormData)
    } catch (error) {
      // endpoint/headers/transformRequest callbacks or XHR setup threw
      fail(createUnknownError(error, file))
    }
  })

  return {
    abort: () => {
      if (settled) return
      settled = true
      rejectPromise(createCancelledError(file))
      xhr?.abort()
    },
    promise,
  }
}
