import { useEffect, useRef, useState } from 'react'
import type { Uploader } from '../../../types'

/**
 * The uploader a hook (or provider) owns.
 *
 * It is destroyed once the component unmounts, but not when React only runs
 * the effect cleanups and then the effects again (StrictMode in development,
 * a subtree that is hidden and shown): the cleanup defers `destroy()` by a
 * microtask and the re-run cancels it, so files and uploads survive. If the
 * uploader was destroyed anyway, the re-run creates a fresh one.
 */
export function useOwnedUploader(create: () => Uploader): Uploader {
  const [uploader, setUploader] = useState(create)
  const createRef = useRef(create)
  const owner = useRef({ uploader, scheduled: false, destroyed: false })

  useEffect(() => {
    createRef.current = create
  })

  useEffect(() => {
    const state = owner.current
    state.scheduled = false
    if (state.destroyed) {
      state.destroyed = false
      state.uploader = createRef.current()
      setUploader(state.uploader)
    }
    return () => {
      state.scheduled = true
      queueMicrotask(() => {
        if (!state.scheduled) return
        state.scheduled = false
        state.destroyed = true
        state.uploader.destroy()
      })
    }
  }, [])

  return uploader
}
