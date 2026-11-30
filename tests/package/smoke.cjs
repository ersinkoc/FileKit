// CommonJS consumers + server-side rendering of the React adapter.
const assert = require('node:assert/strict')
const filekit = require('@oxog/filekit')
const filekitReact = require('@oxog/filekit/react')
const React = require('react')
const { renderToString } = require('react-dom/server')

// Node 18 has no global File (node:buffer has one)
const File = globalThis.File ?? require('node:buffer').File

assert.equal(typeof filekit.createUploader, 'function')
assert.equal(typeof filekitReact.FileList, 'function')

const uploader = filekit.createUploader({ endpoint: '/upload', maxFileSize: 5 })
const rejected = []
uploader.on('reject', (file, error) => rejected.push(`${file.name}:${error.code}`))
uploader.addFiles([new File(['ok'], 'a.txt'), new File(['too large'], 'b.txt')])
assert.deepEqual(rejected, ['b.txt:FILE_TOO_LARGE'])
assert.equal(uploader.getFiles().length, 1)

// SSR: rendering must not touch window/document
const html = renderToString(
  React.createElement(
    filekitReact.DropZone,
    { endpoint: '/upload', className: 'zone' },
    React.createElement('p', null, 'Drop files here')
  )
)
assert.match(html, /Drop files here/)
assert.match(html, /type="file"/)

function App() {
  const { files } = filekitReact.useUploader({ endpoint: '/upload' })
  return React.createElement('span', null, `${files.length} files`)
}
assert.match(renderToString(React.createElement(App)), /0 files/)

console.log('smoke.cjs ok')
