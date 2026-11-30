import { useEffect, useRef } from 'react'

/**
 * Closes a modal on Escape key press and locks background scroll while open.
 * Uses a ref for `onClose` so typing inside modal inputs never re-triggers body scroll lock.
 */
export function useEscapeClose(onClose: () => void, active = true): void {
  const onCloseRef = useRef(onClose)
  useEffect(() => {
    onCloseRef.current = onClose
  }, [onClose])

  useEffect(() => {
    if (!active) return
    const prevOverflow = document.body.style.overflow
    const prevBodyOverscroll = document.body.style.overscrollBehaviorY
    const prevHtmlOverscroll = document.documentElement.style.overscrollBehaviorY
    document.body.style.overflow = 'hidden'
    document.body.style.overscrollBehaviorY = 'none'
    document.documentElement.style.overscrollBehaviorY = 'none'

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      document.body.style.overflow = prevOverflow
      document.body.style.overscrollBehaviorY = prevBodyOverscroll
      document.documentElement.style.overscrollBehaviorY = prevHtmlOverscroll
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [active])
}

/**
 * Intercepts Android Chrome / mobile swipe-back & hardware back button while an overlay
 * or profile subview is open, closing the sheet instead of exiting the installed PWA.
 */
export function useOverlayBackGuard(hasOverlay: boolean, onBackClose: () => void): void {
  const onBackRef = useRef(onBackClose)
  useEffect(() => {
    onBackRef.current = onBackClose
  }, [onBackClose])

  useEffect(() => {
    if (!hasOverlay || typeof window === 'undefined') return
    let poppedByBrowser = false
    window.history.pushState({ speisekorbOverlay: true }, '')

    const handlePopState = () => {
      poppedByBrowser = true
      onBackRef.current()
    }

    window.addEventListener('popstate', handlePopState)
    return () => {
      window.removeEventListener('popstate', handlePopState)
      if (!poppedByBrowser && window.history.state?.speisekorbOverlay) {
        window.history.back()
      }
    }
  }, [hasOverlay])
}
