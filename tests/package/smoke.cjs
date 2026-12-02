// CommonJS consumers + server-side rendering of the React adapter.
const assert = require('node:assert/strict')
const filekit = require('@oxog/filekit')
const filekitReact = require('@oxog/filekit/react')
const React = require('react')

// react-dom is not a peer (the adapter never imports it), so scripts/check-package.mjs
// does not install it; add the version matching the installed react for SSR.
function requireReactDomServer() {
  try {
    return require('react-dom/server')
  } catch {
    const { execFileSync } = require('node:child_process')
    const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm'
    execFileSync(
      npm,
      [
        'install',
        '--prefer-offline',
        '--ignore-scripts',
        '--no-audit',
        '--no-fund',
        '--no-package-lock',
        `react-dom@${React.version}`,
      ],
      { stdio: 'inherit', shell: process.platform === 'win32' }
    )
    return require('react-dom/server')
  }
}
const { renderToString } = requireReactDomServer()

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
