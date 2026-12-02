import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import type { FileChooser } from 'playwright'
import { defineConfig, type Plugin } from 'vitest/config'
import { playwright } from '@vitest/browser-playwright'
import type { BrowserCommandContext } from 'vitest/node'

// Real-browser tests (Chromium through Playwright): what happy-dom cannot show,
// such as trusted drag and drop of files from disk (folders included), the file
// chooser, image decoding and canvas, object URLs, and real XMLHttpRequest/fetch
// uploads against a local server (progress, abort, retry, timeouts).
// Run with `npm run test:browser` (CI installs Playwright's Chromium). Locally an
// installed Chrome can be used instead of downloading one:
// `PW_CHANNEL=chrome npm run test:browser`.
const channel = process.env.PW_CHANNEL

// ---------------------------------------------------------------------------
// Upload endpoints (served by the test server under /__test/)
// ---------------------------------------------------------------------------

interface RequestLog {
  /** One entry per request: the path, the chunk index (if any) and how it ended. */
  requests: { path: string; chunkIndex?: number; outcome: 'ok' | 'failed' | 'aborted' }[]
  /** Chunk bytes per upload id and chunk index. */
  chunks: Map<string, Map<number, Buffer>>
  /** Remaining failures per chunk index (`fail=<index>:<times>[:<status>]`). */
  failures: Map<number, { times: number; status: number }>
}

const logs = new Map<string, RequestLog>()

function logFor(key: string): RequestLog {
  let log = logs.get(key)
  if (!log) {
    log = { requests: [], chunks: new Map(), failures: new Map() }
    logs.set(key, log)
  }
  return log
}

function readBody(req: IncomingMessage): Promise<Buffer | null> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = []
    let complete = false
    req.on('data', (chunk: Buffer) => chunks.push(chunk))
    req.on('end', () => {
      complete = true
      resolve(Buffer.concat(chunks))
    })
    // The browser gave up on the request (abort, timeout) before sending it all
    req.on('close', () => {
      if (!complete) resolve(null)
    })
  })
}

/** Parses a multipart body with the platform's own parser. */
async function parseForm(req: IncomingMessage, body: Buffer): Promise<FormData> {
  return new Request('http://localhost/', {
    method: 'POST',
    headers: { 'content-type': req.headers['content-type'] ?? '' },
    body: new Uint8Array(body),
  }).formData()
}

async function describeForm(form: FormData) {
  const fields: Record<string, unknown> = {}
  for (const [name, value] of form) {
    fields[name] =
      typeof value === 'string'
        ? value
        : { name: value.name, type: value.type, size: value.size, text: await value.text() }
  }
  return fields
}

function json(res: ServerResponse, status: number, value: unknown): void {
  res.statusCode = status
  res.setHeader('content-type', 'application/json')
  res.setHeader('cache-control', 'no-store')
  res.end(JSON.stringify(value))
}

/** Holds the response for `ms` unless the client goes away first; resolves false then. */
function hold(res: ServerResponse, ms: number): Promise<boolean> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(true), ms)
    res.on('close', () => {
      clearTimeout(timer)
      resolve(res.writableEnded)
    })
  })
}

async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const url = new URL(req.url ?? '/', 'http://localhost')
  const query = url.searchParams
  const key = query.get('key') ?? 'default'
  const log = logFor(key)
  const delay = Number(query.get('delay') ?? 0)

  switch (url.pathname) {
    case '/__test/log': {
      json(res, 200, {
        requests: log.requests,
        chunks: Object.fromEntries(
          [...log.chunks].map(([id, chunks]) => [id, [...chunks.keys()].sort((a, b) => a - b)])
        ),
      })
      return
    }
    case '/__test/upload': {
      // A plain (non-chunked) upload: answers with the parsed form fields.
      const body = await readBody(req)
      if (!body) {
        log.requests.push({ path: 'upload', outcome: 'aborted' })
        return
      }
      if (delay && !(await hold(res, delay))) {
        log.requests.push({ path: 'upload', outcome: 'aborted' })
        return
      }
      const status = Number(query.get('status') ?? 200)
      log.requests.push({ path: 'upload', outcome: status < 300 ? 'ok' : 'failed' })
      json(res, status, { fields: await describeForm(await parseForm(req, body)) })
      return
    }
    case '/__test/chunk': {
      for (const rule of query.getAll('fail')) {
        const [index, times, status] = rule.split(':').map(Number)
        if (!log.failures.has(index!))
          log.failures.set(index!, { times: times ?? 1, status: status ?? 503 })
      }
      const body = await readBody(req)
      if (!body) {
        log.requests.push({ path: 'chunk', outcome: 'aborted' })
        return
      }
      const form = await parseForm(req, body)
      const chunkIndex = Number(form.get('chunkIndex'))
      const slow = query.get('slow')?.split(':').map(Number)
      if (slow && slow[0] === chunkIndex && !(await hold(res, slow[1] ?? 60000))) {
        log.requests.push({ path: 'chunk', chunkIndex, outcome: 'aborted' })
        return
      }
      const failure = log.failures.get(chunkIndex)
      if (failure && failure.times > 0) {
        failure.times--
        log.requests.push({ path: 'chunk', chunkIndex, outcome: 'failed' })
        res.setHeader('retry-after', '0')
        json(res, failure.status, { error: 'injected failure' })
        return
      }
      const file = form.get('file') as File
      const fileId = String(form.get('fileId'))
      if (!log.chunks.has(fileId)) log.chunks.set(fileId, new Map())
      log.chunks.get(fileId)!.set(chunkIndex, Buffer.from(await file.arrayBuffer()))
      log.requests.push({ path: 'chunk', chunkIndex, outcome: 'ok' })
      json(res, 200, { ok: true })
      return
    }
    case '/__test/merge': {
      const body = await readBody(req)
      const { fileId, totalChunks, fileSize } = JSON.parse(String(body)) as {
        fileId: string
        totalChunks: number
        fileSize: number
      }
      const parts = log.chunks.get(fileId) ?? new Map<number, Buffer>()
      const missing = Array.from({ length: totalChunks }, (_, i) => i).filter((i) => !parts.has(i))
      const data = Buffer.concat([...parts.keys()].sort((a, b) => a - b).map((i) => parts.get(i)!))
      log.requests.push({ path: 'merge', outcome: missing.length ? 'failed' : 'ok' })
      json(res, missing.length || data.length !== fileSize ? 409 : 200, {
        size: data.length,
        missing,
        text: data.toString('utf8'),
      })
      return
    }
    default:
      json(res, 404, { error: 'not found' })
  }
}

const testServer: Plugin = {
  name: 'filekit-test-endpoints',
  configureServer(server) {
    server.middlewares.use((req, res, next) => {
      if (!req.url?.startsWith('/__test/')) return next()
      handle(req, res).catch((error: unknown) => {
        if (!res.headersSent) json(res, 500, { error: String(error) })
      })
    })
  },
}

// ---------------------------------------------------------------------------
// Trusted drag and drop of real files, and the file chooser
// ---------------------------------------------------------------------------

/** Convert test-frame client coordinates to page coordinates (the frame may be offset or scaled). */
async function toPage(context: BrowserCommandContext, x: number, y: number) {
  const frame = await context.frame()
  const element = await frame.frameElement()
  const box = await element.boundingBox()
  if (!box) throw new Error('The test frame has no box')
  const width = await frame.evaluate(() => window.innerWidth)
  const scale = box.width / width
  return { x: box.x + x * scale, y: box.y + y * scale }
}

export interface DragEntry {
  /** Relative path; a trailing `/` makes a folder. */
  path: string
  content?: string
}

export interface DragStep {
  type: 'dragEnter' | 'dragOver' | 'drop' | 'dragCancel'
  x: number
  y: number
}

interface ChooserReport {
  count: number
  multiple: boolean[]
  accept: (string | null)[]
}

/**
 * Per browser session (test files run in parallel, each in its own page): the
 * temporary folders with dragged files, the files of the drag in progress (for
 * `dragContinue`) and what the file choosers reported.
 */
interface SessionState {
  dirs: string[]
  dragged: string[]
  chooser: ChooserReport
}

const sessions = new Map<string, SessionState>()

function stateOf(context: BrowserCommandContext): SessionState {
  let state = sessions.get(context.sessionId)
  if (!state) {
    state = { dirs: [], dragged: [], chooser: { count: 0, multiple: [], accept: [] } }
    sessions.set(context.sessionId, state)
  }
  return state
}

function removeDirs(state: SessionState): void {
  for (const dir of state.dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
}

process.once('exit', () => sessions.forEach(removeDirs))

async function dispatchDrag(context: BrowserCommandContext, steps: DragStep[]): Promise<void> {
  const files = stateOf(context).dragged
  const session = await context.page.context().newCDPSession(context.page)
  try {
    for (const step of steps) {
      const point = await toPage(context, step.x, step.y)
      await session.send('Input.dispatchDragEvent', {
        type: step.type,
        x: point.x,
        y: point.y,
        data: { items: [], files, dragOperationsMask: 1 },
      })
    }
  } finally {
    await session.detach()
  }
}

export default defineConfig({
  plugins: [testServer],
  test: {
    include: ['tests/browser/**/*.browser.{ts,tsx}'],
    testTimeout: 30000,
    browser: {
      enabled: true,
      headless: true,
      provider: playwright(channel ? { launchOptions: { channel } } : {}),
      viewport: { width: 800, height: 600 },
      screenshotFailures: false,
      commands: {
        /**
         * Drags real files from disk over the page (Chrome DevTools Protocol, the
         * same path as a drag from the file manager): trusted dragenter/dragover/drop
         * events whose DataTransfer holds the files, folders included.
         */
        async dragFiles(context, entries: DragEntry[], steps: DragStep[]) {
          const state = stateOf(context)
          const dir = mkdtempSync(join(tmpdir(), 'filekit-drag-'))
          state.dirs.push(dir)
          state.dragged = entries.map((entry) => {
            const path = join(dir, entry.path)
            if (entry.path.endsWith('/')) mkdirSync(path, { recursive: true })
            else {
              mkdirSync(dirname(path), { recursive: true })
              writeFileSync(path, entry.content ?? '')
            }
            return path.replace(/\/$/, '')
          })
          await dispatchDrag(context, steps)
        },
        /** More steps of the drag started by `dragFiles` (same files). */
        async dragContinue(context, steps: DragStep[]) {
          await dispatchDrag(context, steps)
        },
        /** Removes the files written by `dragFiles`. */
        cleanupFiles(context) {
          removeDirs(stateOf(context))
        },
        /**
         * Answers the next file chooser the page opens (it must be opened by a
         * trusted click) with these files; `fileChooser()` reports what was opened.
         */
        armFileChooser(context, files: { name: string; mimeType: string; content: string }[]) {
          const chooser: ChooserReport = { count: 0, multiple: [], accept: [] }
          stateOf(context).chooser = chooser
          context.page.removeAllListeners('filechooser')
          context.page.on('filechooser', (fileChooser: FileChooser) => {
            chooser.count++
            chooser.multiple.push(fileChooser.isMultiple())
            void fileChooser
              .element()
              .getAttribute('accept')
              .then((accept) => chooser.accept.push(accept))
            void fileChooser.setFiles(
              files.map((file) => ({
                name: file.name,
                mimeType: file.mimeType,
                buffer: Buffer.from(file.content),
              }))
            )
          })
        },
        fileChooser(context) {
          context.page.removeAllListeners('filechooser')
          return stateOf(context).chooser
        },
      },
      instances: [{ browser: 'chromium' }],
    },
  },
})
