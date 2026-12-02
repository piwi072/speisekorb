import { useEffect, useRef } from 'react'

let activeScrollLocks = 0
let savedScrollStyles: {
  overflow: string
  bodyOverscroll: string
  htmlOverscroll: string
} | null = null

const escapeCloseStack: Array<() => void> = []

/**
 * Closes the topmost active modal on Escape key press and ref-counts background scroll lock
 * so modal-to-modal transitions and nested overlays never corrupt body overflow.
 * Uses a ref for `onClose` so typing inside modal inputs never re-triggers body scroll lock.
 */
export function useEscapeClose(onClose: () => void, active = true): void {
  const onCloseRef = useRef(onClose)
  useEffect(() => {
    onCloseRef.current = onClose
  }, [onClose])

  useEffect(() => {
    if (!active) return

    if (activeScrollLocks === 0) {
      savedScrollStyles = {
        overflow: document.body.style.overflow,
        bodyOverscroll: document.body.style.overscrollBehaviorY,
        htmlOverscroll: document.documentElement.style.overscrollBehaviorY,
      }
      document.body.style.overflow = 'hidden'
      document.body.style.overscrollBehaviorY = 'none'
      document.documentElement.style.overscrollBehaviorY = 'none'
    }
    activeScrollLocks += 1

    const invokeClose = () => onCloseRef.current()
    escapeCloseStack.push(invokeClose)

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && escapeCloseStack[escapeCloseStack.length - 1] === invokeClose) {
        e.preventDefault()
        invokeClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
      const stackIdx = escapeCloseStack.lastIndexOf(invokeClose)
      if (stackIdx >= 0) escapeCloseStack.splice(stackIdx, 1)

      activeScrollLocks = Math.max(0, activeScrollLocks - 1)
      if (activeScrollLocks === 0 && savedScrollStyles) {
        document.body.style.overflow = savedScrollStyles.overflow
        document.body.style.overscrollBehaviorY = savedScrollStyles.bodyOverscroll
        document.documentElement.style.overscrollBehaviorY = savedScrollStyles.htmlOverscroll
        savedScrollStyles = null
      }
    }
  }, [active])
}

const overlayBackStack: Array<() => void> = []

/**
 * Intercepts Android Chrome / mobile swipe-back & hardware back button while an overlay
 * or nested modal subview is open, popping only the topmost layer instead of exiting the PWA.
 */
export function useOverlayBackGuard(hasOverlay: boolean, onBackClose: () => void): void {
  const onBackRef = useRef(onBackClose)
  useEffect(() => {
    onBackRef.current = onBackClose
  }, [onBackClose])

  useEffect(() => {
    if (!hasOverlay || typeof window === 'undefined') return
    let poppedByBrowser = false
    const guardId = Math.random().toString(36).slice(2)
    window.history.pushState({ speisekorbOverlay: guardId }, '')

    const invokeBack = () => {
      poppedByBrowser = true
      onBackRef.current()
    }
    overlayBackStack.push(invokeBack)

    const handlePopState = () => {
      if (overlayBackStack[overlayBackStack.length - 1] !== invokeBack) return
      invokeBack()
    }

    window.addEventListener('popstate', handlePopState)
    return () => {
      window.removeEventListener('popstate', handlePopState)
      const idx = overlayBackStack.lastIndexOf(invokeBack)
      if (idx >= 0) overlayBackStack.splice(idx, 1)
      if (!poppedByBrowser && window.history.state?.speisekorbOverlay === guardId) {
        window.history.back()
      }
    }
  }, [hasOverlay])
}
