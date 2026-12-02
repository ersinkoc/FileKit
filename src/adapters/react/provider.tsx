import { useEffect, useMemo, type ReactNode } from 'react'
import type { UploaderConfig } from '../../types'
import { createUploader } from '../../core/uploader'
import { FileKitContext } from './context'
import { useOwnedUploader } from './hooks/useOwnedUploader'

export interface FileKitProviderProps extends UploaderConfig {
  children: ReactNode
}

export function FileKitProvider({ children, ...config }: FileKitProviderProps) {
  // Created once (and destroyed after unmount); the effect below syncs later config
  const uploader = useOwnedUploader(() => createUploader(config))

  // Update config when props change
  useEffect(() => {
    uploader.setConfig(config)
  }, [config, uploader])

  const value = useMemo(
    () => ({
      uploader,
      config,
    }),
    [uploader, config]
  )

  return <FileKitContext.Provider value={value}>{children}</FileKitContext.Provider>
}
