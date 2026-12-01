import { useState } from 'react'
import { Upload, File, X, CheckCircle, AlertCircle, Loader2, Image, FileText, Film, Music, Pause, Play, RotateCcw } from 'lucide-react'
import { motion, AnimatePresence } from 'framer-motion'
import { formatFileSize } from '@oxog/filekit'
import { useUploader, useDropZone, ImagePreview } from '@oxog/filekit/react'
import { useTheme } from '../context/ThemeContext'
import { DEMO_ENDPOINT, installDemoServer } from '../lib/demoServer'
import clsx from 'clsx'

export interface LivePlaygroundConfig {
  /** Max file size in bytes */
  maxFileSize?: number
  /** Accepted types (allowedTypes); empty or undefined = all */
  allowedTypes?: string[]
  chunked?: boolean
  autoUpload?: boolean
}

function getFileIcon(type: string) {
  if (type.startsWith('image/')) return Image
  if (type.startsWith('video/')) return Film
  if (type.startsWith('audio/')) return Music
  if (type.includes('pdf') || type.includes('document')) return FileText
  return File
}

/**
 * Live demo built on the real @oxog/filekit uploader (useUploader + useDropZone).
 * Requests go to an in-page demo endpoint (see lib/demoServer), so files never
 * leave the browser.
 */
export function LivePlayground({ config = {} }: { config?: LivePlaygroundConfig }) {
  installDemoServer()

  const { theme } = useTheme()
  const [rejected, setRejected] = useState<string[]>([])
  const allowedTypes = config.allowedTypes && config.allowedTypes.length > 0 ? config.allowedTypes : undefined

  const {
    files,
    addFiles,
    removeFile,
    removeAll,
    uploadAll,
    pause,
    resume,
    retry,
    isUploading,
  } = useUploader({
    endpoint: DEMO_ENDPOINT,
    maxFileSize: config.maxFileSize,
    allowedTypes,
    chunked: config.chunked ?? false,
    chunkSize: 1024 * 1024,
    parallelChunks: 3,
    autoUpload: config.autoUpload ?? false,
    onReject: (file, error) => {
      setRejected((prev) => [...prev.slice(-2), `${file.name}: ${error.message}`])
    },
  })

  const { getRootProps, getInputProps, isDragActive, isDragReject } = useDropZone({
    allowedTypes,
    multiple: true,
    onFilesSelected: (selected) => {
      setRejected([])
      addFiles(selected)
    },
  })

  const clearAll = () => {
    removeAll()
    setRejected([])
  }

  const pendingCount = files.filter(f => f.status === 'pending').length
  const completedCount = files.filter(f => f.status === 'completed').length

  return (
    <div className={clsx(
      'rounded-2xl border overflow-hidden',
      theme === 'dark'
        ? 'bg-zinc-900/50 border-zinc-800'
        : 'bg-white border-zinc-200'
    )}>
      {/* Header */}
      <div className={clsx(
        'flex items-center justify-between px-6 py-4 border-b',
        theme === 'dark'
          ? 'bg-zinc-900 border-zinc-800'
          : 'bg-zinc-50 border-zinc-200'
      )}>
        <div className="flex items-center gap-3">
          <div className="p-2 rounded-lg bg-violet-500/10">
            <Upload className="w-5 h-5 text-violet-500" />
          </div>
          <div>
            <h3 className={clsx(
              'font-semibold',
              theme === 'dark' ? 'text-white' : 'text-zinc-900'
            )}>
              Live Playground
            </h3>
            <p className={clsx(
              'text-sm',
              theme === 'dark' ? 'text-zinc-400' : 'text-zinc-500'
            )}>
              Real FileKit uploader, in-page demo endpoint (files stay in your browser)
            </p>
          </div>
        </div>

        {files.length > 0 && (
          <div className="flex items-center gap-3">
            <span className={clsx(
              'text-sm',
              theme === 'dark' ? 'text-zinc-400' : 'text-zinc-500'
            )}>
              {completedCount}/{files.length} uploaded
            </span>
            <button
              onClick={clearAll}
              className={clsx(
                'px-3 py-1.5 text-sm rounded-lg transition-colors',
                theme === 'dark'
                  ? 'text-zinc-400 hover:text-white hover:bg-zinc-800'
                  : 'text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100'
              )}
            >
              Clear All
            </button>
          </div>
        )}
      </div>

      {/* Drop Zone */}
      <div className="p-6">
        <div
          {...getRootProps()}
          className={clsx(
            'relative border-2 border-dashed rounded-xl p-8 text-center transition-all cursor-pointer',
            isDragReject
              ? 'border-red-500 bg-red-500/5'
              : isDragActive
              ? 'border-violet-500 bg-violet-500/5'
              : theme === 'dark'
                ? 'border-zinc-700 hover:border-zinc-600'
                : 'border-zinc-300 hover:border-zinc-400'
          )}
        >
          <input {...getInputProps()} />

          <motion.div
            animate={{ scale: isDragActive ? 1.05 : 1 }}
            className="flex flex-col items-center gap-4"
          >
            <div className={clsx(
              'p-4 rounded-full',
              isDragActive
                ? 'bg-violet-500/20'
                : theme === 'dark'
                  ? 'bg-zinc-800'
                  : 'bg-zinc-100'
            )}>
              <Upload className={clsx(
                'w-8 h-8',
                isDragActive
                  ? 'text-violet-500'
                  : theme === 'dark'
                    ? 'text-zinc-400'
                    : 'text-zinc-500'
              )} />
            </div>
            <div>
              <p className={clsx(
                'font-medium',
                theme === 'dark' ? 'text-white' : 'text-zinc-900'
              )}>
                {isDragActive ? 'Drop files here' : 'Drag & drop files here'}
              </p>
              <p className={clsx(
                'text-sm mt-1',
                theme === 'dark' ? 'text-zinc-400' : 'text-zinc-500'
              )}>
                or click to browse
              </p>
            </div>
          </motion.div>
        </div>

        {rejected.length > 0 && (
          <ul className="mt-4 space-y-1 text-sm text-red-500">
            {rejected.map((message, i) => (
              <li key={i}>{message}</li>
            ))}
          </ul>
        )}

        {/* File List */}
        <AnimatePresence>
          {files.length > 0 && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              className="mt-6 space-y-3"
            >
              {files.map((file) => {
                const FileIcon = getFileIcon(file.type)

                return (
                  <motion.div
                    key={file.id}
                    initial={{ opacity: 0, x: -20 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: 20 }}
                    className={clsx(
                      'flex items-center gap-4 p-4 rounded-xl border',
                      theme === 'dark'
                        ? 'bg-zinc-800/50 border-zinc-700/50'
                        : 'bg-zinc-50 border-zinc-200'
                    )}
                  >
                    {/* Preview/Icon */}
                    <div className={clsx(
                      'w-12 h-12 rounded-lg overflow-hidden flex items-center justify-center shrink-0',
                      theme === 'dark' ? 'bg-zinc-700' : 'bg-zinc-200'
                    )}>
                      <ImagePreview
                        file={file.file}
                        maxWidth={96}
                        maxHeight={96}
                        alt={file.name}
                        className="w-full h-full object-cover"
                        loading={<Loader2 className="w-5 h-5 text-zinc-400 animate-spin" />}
                        fallback={
                          <FileIcon className={clsx(
                            'w-6 h-6',
                            theme === 'dark' ? 'text-zinc-400' : 'text-zinc-500'
                          )} />
                        }
                      />
                    </div>

                    {/* File Info */}
                    <div className="flex-1 min-w-0">
                      <p className={clsx(
                        'font-medium truncate',
                        theme === 'dark' ? 'text-white' : 'text-zinc-900'
                      )}>
                        {file.name}
                      </p>
                      <p className={clsx(
                        'text-sm',
                        theme === 'dark' ? 'text-zinc-400' : 'text-zinc-500'
                      )}>
                        {formatFileSize(file.size)}
                        {file.totalChunks !== undefined && file.status !== 'pending' && (
                          <> &middot; chunk {file.currentChunk ?? 0}/{file.totalChunks}</>
                        )}
                        {(file.status === 'uploading' || file.status === 'paused') && <> &middot; {file.progress}%</>}
                        {file.status === 'paused' && <> &middot; paused</>}
                        {file.status === 'cancelled' && <> &middot; cancelled</>}
                      </p>
                      {file.error && (
                        <p className="text-sm text-red-500 truncate">{file.error.message}</p>
                      )}

                      {/* Progress Bar */}
                      {(file.status === 'uploading' || file.status === 'paused' || file.status === 'completed') && (
                        <div className={clsx(
                          'mt-2 h-1.5 rounded-full overflow-hidden',
                          theme === 'dark' ? 'bg-zinc-700' : 'bg-zinc-200'
                        )}>
                          <motion.div
                            initial={{ width: 0 }}
                            animate={{ width: `${file.progress}%` }}
                            className={clsx(
                              'h-full rounded-full',
                              file.status === 'completed'
                                ? 'bg-green-500'
                                : 'bg-violet-500'
                            )}
                          />
                        </div>
                      )}
                    </div>

                    {/* Status */}
                    <div className="shrink-0">
                      {file.status === 'pending' && (
                        <span className={clsx(
                          'text-sm',
                          theme === 'dark' ? 'text-zinc-400' : 'text-zinc-500'
                        )}>
                          Pending
                        </span>
                      )}
                      {file.status === 'uploading' && (
                        <button
                          onClick={() => pause(file.id)}
                          title="Pause"
                          className="p-1 rounded-lg text-violet-500 hover:bg-violet-500/10"
                        >
                          <Pause className="w-5 h-5" />
                        </button>
                      )}
                      {file.status === 'paused' && (
                        <button
                          onClick={() => resume(file.id)}
                          title="Resume"
                          className="p-1 rounded-lg text-violet-500 hover:bg-violet-500/10"
                        >
                          <Play className="w-5 h-5" />
                        </button>
                      )}
                      {file.status === 'completed' && (
                        <CheckCircle className="w-5 h-5 text-green-500" />
                      )}
                      {file.status === 'error' && (
                        <AlertCircle className="w-5 h-5 text-red-500" />
                      )}
                      {(file.status === 'error' || file.status === 'cancelled') && (
                        <button
                          onClick={() => retry(file.id)}
                          title="Retry"
                          className="p-1 rounded-lg text-zinc-400 hover:text-violet-500"
                        >
                          <RotateCcw className="w-5 h-5" />
                        </button>
                      )}
                    </div>

                    {/* Remove Button */}
                    <button
                      onClick={() => removeFile(file.id)}
                      title="Remove"
                      className={clsx(
                        'p-1.5 rounded-lg transition-colors shrink-0',
                        theme === 'dark'
                          ? 'text-zinc-400 hover:text-white hover:bg-zinc-700'
                          : 'text-zinc-400 hover:text-zinc-900 hover:bg-zinc-200'
                      )}
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </motion.div>
                )
              })}

              {/* Upload Button */}
              {pendingCount > 0 && (
                <motion.button
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  onClick={() => void uploadAll()}
                  disabled={isUploading}
                  className={clsx(
                    'w-full py-3 rounded-xl font-medium transition-colors flex items-center justify-center gap-2',
                    isUploading
                      ? 'bg-violet-500/50 cursor-not-allowed'
                      : 'bg-violet-500 hover:bg-violet-600',
                    'text-white'
                  )}
                >
                  {isUploading ? (
                    <>
                      <Loader2 className="w-5 h-5 animate-spin" />
                      Uploading...
                    </>
                  ) : (
                    <>
                      <Upload className="w-5 h-5" />
                      Upload {pendingCount} {pendingCount === 1 ? 'File' : 'Files'}
                    </>
                  )}
                </motion.button>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  )
}
