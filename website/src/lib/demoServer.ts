/**
 * In-page "upload server" for the live demo.
 *
 * The site is static, so there is no real upload endpoint. The demo uses the
 * real @oxog/filekit uploader; only requests to DEMO_ENDPOINT are answered in
 * the page (after a delay that simulates a network) instead of being sent.
 * No file data leaves the browser. All other requests are untouched.
 *
 * - chunked uploads use fetch()       -> window.fetch is wrapped
 * - single-request uploads use XHR    -> window.XMLHttpRequest is wrapped
 */

const PREFIX = '/__filekit-demo__/'
export const DEMO_ENDPOINT = `${PREFIX}upload`

/** Simulated upload speed */
const BYTES_PER_SECOND = 2 * 1024 * 1024
const MIN_LATENCY_MS = 300

let installed = false

function isDemoUrl(url: string | URL): boolean {
  try {
    return new URL(String(url), window.location.href).pathname.startsWith(PREFIX)
  } catch {
    return false
  }
}

function bodySize(body: unknown): number {
  if (body instanceof Blob) return body.size
  if (typeof body === 'string') return body.length
  if (body instanceof FormData) {
    let size = 0
    body.forEach((value) => {
      size += typeof value === 'string' ? value.length : value.size
    })
    return size
  }
  return 0
}

function latency(size: number): number {
  return MIN_LATENCY_MS + (size / BYTES_PER_SECOND) * 1000
}

function respond(body: unknown): Record<string, unknown> {
  if (body instanceof FormData) {
    const fileId = body.get('fileId')
    if (fileId !== null) {
      // chunk request
      return { ok: true, fileId, chunkIndex: Number(body.get('chunkIndex')) }
    }
    const file = Array.from(body.values()).find((v): v is File => v instanceof File)
    return { ok: true, name: file?.name, size: file?.size }
  }
  if (typeof body === 'string') {
    // merge request (JSON)
    try {
      const { fileName, fileSize, totalChunks } = JSON.parse(body) as Record<string, unknown>
      return { ok: true, name: fileName, size: fileSize, chunks: totalChunks }
    } catch {
      return { ok: true }
    }
  }
  return { ok: true }
}

function wait(ms: number, signal?: AbortSignal | null): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('The operation was aborted.', 'AbortError'))
      return
    }
    const timer = window.setTimeout(resolve, ms)
    signal?.addEventListener('abort', () => {
      window.clearTimeout(timer)
      reject(new DOMException('The operation was aborted.', 'AbortError'))
    })
  })
}

export function installDemoServer(): void {
  if (installed || typeof window === 'undefined') return
  installed = true

  // fetch (chunk and merge requests)
  const realFetch = window.fetch.bind(window)
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = input instanceof Request ? input.url : input
    if (!isDemoUrl(url)) return realFetch(input, init)

    await wait(latency(bodySize(init?.body)), init?.signal)
    return new Response(JSON.stringify(respond(init?.body)), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    })
  }

  // XMLHttpRequest (single-request uploads)
  const RealXHR = window.XMLHttpRequest

  class DemoXHR extends RealXHR {
    private demo = false
    private demoTimers: number[] = []
    private demoStatus = 0
    private demoResponse = ''

    open(method: string, url: string | URL, async = true, username?: string | null, password?: string | null): void {
      this.demo = isDemoUrl(url)
      if (!this.demo) super.open(method, url, async, username, password)
    }

    setRequestHeader(name: string, value: string): void {
      if (!this.demo) super.setRequestHeader(name, value)
    }

    // Overrides the native getter for demo requests
    get status(): number {
      return this.demo ? this.demoStatus : super.status
    }

    // Overrides the native getter for demo requests
    get responseText(): string {
      return this.demo ? this.demoResponse : super.responseText
    }

    send(body?: Document | XMLHttpRequestBodyInit | null): void {
      if (!this.demo) {
        super.send(body)
        return
      }

      const total = bodySize(body)
      const duration = latency(total)
      const steps = Math.max(1, Math.round(duration / 100))

      for (let i = 1; i <= steps; i++) {
        this.demoTimers.push(
          window.setTimeout(() => {
            this.upload.dispatchEvent(
              new ProgressEvent('progress', { lengthComputable: true, loaded: (total * i) / steps, total })
            )
          }, (duration * i) / steps)
        )
      }

      this.demoTimers.push(
        window.setTimeout(() => {
          this.demoStatus = 200
          this.demoResponse = JSON.stringify(respond(body))
          this.dispatchEvent(new ProgressEvent('load'))
        }, duration + 50)
      )
    }

    abort(): void {
      if (!this.demo) {
        super.abort()
        return
      }
      this.demoTimers.forEach((timer) => window.clearTimeout(timer))
      this.demoTimers = []
    }
  }

  window.XMLHttpRequest = DemoXHR
}
