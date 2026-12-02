import type { RetryOptions, UploadError } from '../types'

/**
 * Whether a failed request is worth sending again: network errors, timeouts,
 * 408, 429 and 5xx are; other 4xx answers (400, 401, 403, 404, 413, 415, 422,
 * ...) will not change on a retry.
 */
export function isRetryable(error: unknown): boolean {
  const status = (error as Partial<UploadError> | null)?.statusCode
  if (typeof status !== 'number') return true
  return status === 408 || status === 429 || status >= 500
}

/**
 * Default retry options
 */
const DEFAULT_RETRY_OPTIONS: RetryOptions = {
  maxRetries: 3,
  delay: 1000,
  shouldRetry: () => true,
}

function abortError(signal: AbortSignal): unknown {
  return signal.reason ?? new Error('Aborted')
}

/**
 * Execute a function with retry logic and exponential backoff
 * (`delay`, `2 * delay`, `4 * delay`, ...).
 *
 * When `signal` is aborted, no further attempts are made and a pending
 * backoff timer is cleared immediately.
 */
export async function withRetry<T>(
  fn: () => Promise<T>,
  options: Partial<RetryOptions> = {}
): Promise<T> {
  const opts = { ...DEFAULT_RETRY_OPTIONS, ...options }
  const maxRetries = Math.max(0, Math.floor(opts.maxRetries) || 0)
  const baseDelay = Math.max(0, opts.delay) || 0
  const { signal } = opts
  let lastError: unknown

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    if (signal?.aborted) {
      throw abortError(signal)
    }

    try {
      return await fn()
    } catch (error) {
      lastError = error

      // Check if we should retry
      if (attempt >= maxRetries || signal?.aborted) {
        break
      }

      if (opts.shouldRetry && !opts.shouldRetry(error, attempt)) {
        break
      }

      // Wait before retrying: the delay asked for (e.g. Retry-After), else exponential backoff
      const requested = opts.retryDelay?.(error, attempt)
      const wait =
        requested !== undefined && requested >= 0 ? requested : baseDelay * Math.pow(2, attempt)
      await delay(wait, signal)
    }
  }

  throw lastError
}

/**
 * Delay for a specified number of milliseconds; rejects early when `signal` aborts
 */
function delay(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(abortError(signal))
      return
    }

    const onAbort = () => {
      clearTimeout(timer)
      reject(abortError(signal as AbortSignal))
    }

    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)

    signal?.addEventListener('abort', onAbort, { once: true })
  })
}
