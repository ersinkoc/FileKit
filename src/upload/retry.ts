import type { RetryOptions } from '../types'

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

      // Wait before retrying
      await delay(baseDelay * Math.pow(2, attempt), signal) // Exponential backoff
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
