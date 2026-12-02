// Smoke test against the installed archive (ESM). Runs in plain Node: no DOM.
import assert from 'node:assert/strict'
import http from 'node:http'
import {
  createUploader,
  createUploadQueue,
  matchesFileType,
  formatFileSize,
  parseFileSize,
} from '@oxog/filekit'
import * as core from '@oxog/filekit'
import * as react from '@oxog/filekit/react'
import { File as BufferFile } from 'node:buffer'
import { createRequire } from 'node:module'

// Node 18 has no global File (node:buffer has one)
const File = globalThis.File ?? BufferFile
const pkg = createRequire(import.meta.url)('@oxog/filekit/package.json')

assert.match(pkg.version, /^\d+\.\d+\.\d+/)
assert.equal(typeof react.useUploader, 'function')
assert.equal(typeof react.DropZone, 'function')
assert.equal(typeof core.createDropZone, 'function')

// Utilities
assert.equal(formatFileSize(1536), '1.50 KB')
assert.equal(parseFileSize('10 MB'), 10 * 1024 * 1024)
assert.equal(matchesFileType({ name: 'Report.PDF', type: '' }, '.pdf'), true)
assert.equal(matchesFileType({ name: 'photo.jpg', type: '' }, 'image/*'), true)

// Invalid numbers that used to hang chunking are rejected up front
assert.throws(() => createUploader({ endpoint: '/x', chunkSize: Number.NaN }), /chunkSize/)

// Chunked upload over real HTTP (Node's fetch/FormData)
const received = []
const server = http.createServer((req, res) => {
  const body = []
  req.on('data', (c) => body.push(c))
  req.on('end', () => {
    const text = Buffer.concat(body).toString('latin1')
    if (req.headers['content-type']?.startsWith('application/json')) {
      received.push({ merge: JSON.parse(text) })
      res.end(JSON.stringify({ url: '/files/1' }))
    } else {
      received.push({ index: Number(/name="chunkIndex"\r\n\r\n(\d+)/.exec(text)?.[1]) })
      res.end('{}')
    }
  })
})
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
const url = `http://127.0.0.1:${server.address().port}/upload`

try {
  const uploader = createUploader({ endpoint: url, chunked: true, chunkSize: 4, parallelChunks: 2 })
  const percentages = []
  uploader.on('progress', (p) => percentages.push(p.percentage))
  const item = uploader.addFile(new File(['0123456789'], 'ten.txt', { type: 'text/plain' }))
  await uploader.upload(item.id)

  assert.equal(item.status, 'completed', item.error?.message)
  assert.deepEqual(item.response, { url: '/files/1' })
  assert.deepEqual(
    received
      .filter((r) => 'index' in r)
      .map((r) => r.index)
      .sort(),
    [0, 1, 2]
  )
  assert.equal(received.at(-1).merge.totalChunks, 3)
  assert.ok(percentages.every((p) => p >= 0 && p <= 99))
  assert.equal(item.progress, 100)

  // Zero-byte file: one empty chunk + merge
  received.length = 0
  const empty = uploader.addFile(new File([], 'empty.txt', { type: 'text/plain' }))
  await uploader.upload(empty.id)
  assert.equal(empty.status, 'completed')
  assert.equal(received.filter((r) => 'index' in r).length, 1)

  // Queue honours `concurrent`
  const queue = createUploadQueue({ endpoint: url, chunked: true, concurrent: 2 })
  for (let i = 0; i < 4; i++) queue.add(new File(['abc'], `q${i}.txt`, { type: 'text/plain' }))
  const done = new Promise((resolve) => queue.on('complete', resolve))
  queue.start()
  const files = await done
  assert.equal(files.length, 4)
} finally {
  server.close()
}

console.log('smoke.mjs ok')
