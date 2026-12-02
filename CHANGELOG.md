# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Documentation

- README examples are now tested (`tests/readme/readme-examples.test.tsx`, with a
  drift guard): the Quick Start blocks run verbatim against an in-memory transport,
  the Events and Drop Zone blocks are type-checked from README.md under `strict`,
  and every imported name is checked against its entry point. The Quick Start
  examples no longer leave the `uploadAll()` promise floating (`await
  uploader.uploadAll()`, `onClick={() => void uploadAll()}`).

## [1.2.3] - 2026-12-02

### Added
- Real-browser test suite (`npm run test:browser`, `vitest.config.browser.mts`, `tests/browser`;
  Vitest browser mode with Playwright's Chromium): files dragged from disk onto
  `createDropZone` and `<DropZone>` (trusted drag events, dropped folders skipped, drag state
  across child elements, refused drops), the native file chooser behind the drop zones,
  `<FileInput>` and `useFileSelect`, real image decoding for previews, dimensions and
  compression with every object URL revoked, `XMLHttpRequest` and chunked `fetch` uploads
  against a local server (progress, server errors, retries, `Retry-After`, `cancel()`
  aborting the request in flight, pause/resume, timeouts), and the React adapter under
  StrictMode. It runs in the `Browser tests` workflow, not in `npm run check`; locally
  `PW_CHANNEL=chrome npm run test:browser` uses an installed Chrome.

### Fixed
- Preview and compression options given as `undefined` replaced the defaults instead of
  falling back to them. `<ImagePreview file={file} />` without `maxWidth`/`maxHeight` drew a
  0x0 canvas and rendered a broken image (`src="data:,"`, `onLoad` with `NaN` dimensions),
  and without `type`/`quality` it encoded a full-quality PNG instead of the default JPEG at
  0.8; `compressImage(file, { type: undefined })` threw a `TypeError`. `createImagePreview`
  and `compressImage` now ignore `undefined` options.

## [1.2.2] - 2026-12-02

### Fixed
- Chunk uploads retried every failed request, including permanent client errors: a
  `413 Payload Too Large` or `401` was sent `retryChunks` more times with backoff before
  the error was reported. Only network errors, timeouts, `408`, `429` and `5xx` are
  retried now. For `429` and `503`, a `Retry-After` header (seconds or HTTP date) sets
  the wait before the retry; cross-origin it is only readable when the server lists it in
  `Access-Control-Expose-Headers`, otherwise the exponential backoff is used.
- `createUploadQueue` retried a whole file (`retries` times) after a permanent client error
  such as `403` or `413`. It now uses the same rule as chunk retries: only network
  errors, timeouts, `408`, `429` and `5xx` are retried.
- `validators.extension(['.tar.gz'])` never matched, because only the last extension
  (`gz`) was compared. Allowed extensions are now also matched as file-name suffixes,
  case-insensitively.
- Under React StrictMode, `useUploader`, `useDropZone` and `FileKitProvider` destroyed
  their uploader during the mount-time effect re-run and kept using the destroyed
  instance: files added while mounting were dropped (and the hook state could still
  list them). The uploader is now destroyed only after a real unmount (one microtask
  after the cleanup), and a fresh one is created if an effect re-run finds it destroyed.

### Internal
- The chunk retry/cancel regression test uses fake timers instead of waiting 1.1 s of
  real time.

## [1.2.1] - 2026-12-02

### Fixed
- Type checks threw a `TypeError` for files whose extension is the name of an
  `Object.prototype` member (`notes.constructor`, `a.__proto__`) and that the browser
  reports without a MIME type: `addFile` rejected them with `UNKNOWN` even when they
  were allowed, and `validateFileType` / `createValidator().validate()` threw instead of
  returning a result. `getMimeType` and `getExtensionFromMime` now only look up their own
  table entries, so such files are treated as `application/octet-stream`.
- Dropping a folder on `createDropZone` or `useDropZone` added it as a file: browsers list
  a dropped folder in `dataTransfer.files` as an unreadable entry, so its upload failed.
  Folders are now skipped, as documented for `acceptDirectories`.
- `validators.fileName(pattern)` accepted and rejected the same file name alternately when
  the pattern had the `g` or `y` flag (`RegExp#test` keeps `lastIndex`). The pattern is now
  matched from the start every time.

## [1.2.0] - 2026-12-02

### Changed
- `@types/react` is declared as an optional peer dependency (like `react`): the
  types of `@oxog/filekit/react` import React's types, which React 19 no longer
  bundles.
- Exported functions, components and classes keep their names in the minified
  build (`DropZone.name === 'DropZone'`); 1.1.1 renamed them to one or two letters.
- The top-level `types` field now points to `./dist/index.d.cts`, matching `main`
  (`./dist/index.cjs`); `exports` already gave each format its own types.
- `@oxog/filekit/react` now has types under TypeScript's `moduleResolution: "node"`
  too (`typesVersions`).
- `engines.node` is `>=18` (was `>=18.0.0`, same range).

### Internal
- Tooling: adopted oxog-standard (managed CI and Trusted Publishing release
  workflow, ESLint 10 flat config with typescript-eslint recommended-type-checked
  and the React hooks rules, packed-archive checks with publint and Are The Types
  Wrong). The intentional "create the uploader once" hook dependencies are
  annotated instead of changed.

## [1.1.1] - 2026-12-01

### Fixed

- `generatePreview: true` filled `file.preview` (and `width`/`height`) asynchronously without telling anyone, so `useUploader` components did not show the preview until some unrelated event re-rendered them. The uploader now emits a new `preview` event (`(file: FileItem)`) once the preview is ready, and `useUploader` re-renders on it. Files removed before their preview finishes do not emit it.
- Files the browser reports without a MIME type were rejected with `has invalid type ""`. `INVALID_TYPE` messages now say `has unknown type (extension ".xyz")` (or `(no extension)`); `blockedTypes` and `validateFileType()` (which used to print `application/octet-stream`) use the same wording.

## [1.1.0] - 2026-11-30

### Fixed

- **Chunked uploads**
  - A zero-byte file sent no chunk at all (only the merge request); it is now sent as one empty chunk.
  - Pausing and quickly resuming started a second upload loop: every chunk was uploaded twice and progress reached 200%. Chunks that are uploaded or in flight are never sent again, and `uploadedBytes` is computed from the uploaded chunks.
  - `resumeFromState()` was ineffective: the next `upload()` replaced the restored chunks and re-sent the whole file under a new `fileId`. Only the missing chunks are sent now, with the saved `fileId`. Invalid state (wrong size, broken chunk layout, empty chunk list) throws instead of producing `NaN` progress.
  - `cancel()` / `removeFile()` did not abort in-flight `fetch` requests or pending retry timers, and progress events kept arriving after the cancel.
  - `parallelChunks` is a real concurrency limit (worker pool) instead of batches that waited for the slowest chunk.
  - An empty (or non-JSON) merge response was reported as an upload failure (`Unexpected end of JSON input`).
  - `fieldName`, `timeout` and `transformRequest` were ignored in chunked mode.
  - Chunk/merge failures now carry the HTTP `statusCode` and response; network failures map to `NETWORK_ERROR`, timeouts to `TIMEOUT`.
- **Uploader**
  - With `maxFiles` set, every accepted file failed at upload time with `MAX_FILES_EXCEEDED` (the file counted against itself). Custom validators (e.g. `validators.noDuplicates()`) likewise saw the file itself and rejected every file; they now see only the files added before it.
  - `cancel()` and `removeFile()` emitted an `error` event (and briefly set status `error`) for the cancelled upload. Cancellation now only emits `cancel`.
  - `pause()` on a non-chunked upload left the request running (the file completed while "paused") and `resume()` started a second, duplicate request. The request is now aborted on pause and restarted on resume. `upload()` on a paused file resumes it instead of starting a second upload.
  - Progress could exceed 100% (the multipart request body is larger than the file) and reached 100% before the server responded. File progress is now 0–99% in flight and 100% only on completion, is monotonic, and never `NaN`. `getProgress()` reports 100% for completed zero-byte files.
  - An `endpoint`/`headers`/`transformRequest` function that threw left the file stuck in `uploading`; it now fails with an error event.
  - `allComplete` never fired when the last running upload failed, and fired while other files were still paused; it now fires once no file has outstanding work.
  - An async `transformFile` result was swallowed on error and its new `name`/`size`/`type` were ignored (so chunking and progress used the original size, and `autoUpload` could send the original file). Uploads now wait for the transform; failures are reported. `onAdd` returning a `Promise<false>` now removes the file.
  - `cancel()` on a completed file marked it `cancelled`.
  - `chunkSize: NaN` (e.g. from `parseFileSize('5 MiB')`) or `parallelChunks: 0.5` passed validation and froze the page in an endless loop. Numeric options are validated (`NaN`, fractional chunk sizes below 1, negative `retryChunks` are rejected) and `setConfig()` validates updates.
- **Validation**: `allowedTypes`/`blockedTypes` (and `validateFileType`, `FileInput accept`) now follow the HTML `accept` attribute: extension patterns (`.pdf`, `.tar.gz`) match the file name case-insensitively, MIME parameters are ignored, and a missing browser MIME type is derived from the extension. Previously `.pdf` rejected a `report.pdf` without a MIME type, and `blockedTypes: ['.exe']` let `setup.exe` through. The blocked-type error message names the blocked type.
- **Upload queue**: `concurrent` was ignored (files were uploaded one at a time). Cancelled files are no longer reported as completed or retried, `autoUpload` in the queue config no longer bypasses the queue, and `clear()`/`destroy()` stop pending retry timers.
- **Drop zone**
  - Clicking the drop zone never opened the file dialog: the click dispatched on the hidden input bubbled back to the zone, whose `preventDefault()` cancelled it.
  - The zone flickered/deactivated while dragging over child elements in browsers that report `relatedTarget = null` on `dragleave`; nested drag targets are tracked now, and `onDragEnter` fires once per entry.
  - `multiple: false` was ignored for dropped files.
  - Dragged files with an unknown MIME type (or matched only by extension) were shown as rejected.
- **React**
  - The README example `<DropZone onDrop={addFiles}>` did not compile (`onDrop` did not exist and `endpoint` was required). `DropZone` now accepts `onDrop(files: File[])` to hand files to another uploader, with `endpoint` optional in that case; `useDropZone` gained `onFilesSelected`.
  - `DropZone` subscribed `onUploadStart` on every render (duplicate calls with inline callbacks).
  - `useUploader`, `useDropZone` and `DropZone` captured the config of the first render; later callbacks/options were ignored. The uploader is now kept in sync with the latest props.
  - `useFileSelect` left its hidden `<input>` in `document.body` after unmount.
  - `ImagePreview` called `onLoad`/`onError` on every render; `useImagePreview` kept the previous preview when switched to a non-image.
- **Docs**: the README vanilla example read `file.name` from the progress payload (a type error; it printed `undefined`), the README documented nonexistent options (`retries`, a `ChunkedConfig` object with `enabled`/`minSize`), a nonexistent `dropzone.on()` API and an unachievable bundle size; the docs used the wrong package name (`@anthropic/filekit`), wrong chunk defaults and a chunk wire format (headers) that was never sent.

### Added

- `reject` event and `onReject` option: files skipped by `addFile`/`addFiles` (size, type, `maxFiles`, `onAdd`) are reported instead of silently dropped.
- `matchesFileType()` / `matchesAnyFileType()` helpers with `accept` attribute semantics.
- `chunkOffset` field in chunk requests, so servers can write chunks at the right offset in any order.
- `RetryOptions.signal` to abort retries and backoff timers.

### Changed

- `@oxog/filekit/react` shares the core code with `@oxog/filekit` (one shared chunk) instead of bundling its own copy.
- `exports` exposes `./package.json`; `repository`/`bugs` point at `github.com/ersinkoc/FileKit`.
- `cancel()` no longer emits `error`; pausing a non-chunked upload restarts it from the beginning on resume.
- Progress `percentage` stays at 99% until the server responds.
- `setConfig()` throws (and keeps the previous config) for invalid values.

### Deprecated

- `DropZoneConfig.acceptDirectories` was never implemented and is ignored.

## [1.0.0] - 2025-12-30

### Added

- Initial release
- Core uploader with progress tracking and events
- Drop zone for drag and drop file uploads
- File validation (size, type, custom validators)
- Chunked upload support for large files
- Image preview generation and compression
- Upload queue with concurrency control
- React hooks: `useUploader`, `useDropZone`, `useFileSelect`, `useImagePreview`
- React components: `DropZone`, `FileInput`, `FileList`, `UploadProgress`, `ImagePreview`
- Full TypeScript support with strict mode
- Zero runtime dependencies
- Comprehensive documentation website
