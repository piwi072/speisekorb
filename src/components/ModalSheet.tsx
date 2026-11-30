import { useEffect, useRef, type ReactNode } from 'react'

interface ModalSheetProps {
  onClose: () => void
  children: ReactNode
  sheetClassName?: string
  ariaLabelledBy?: string
}

/**
 * Reusable mobile-first Bottom Sheet / Desktop Modal with smooth swipe-down-to-close
 * and pull-to-refresh prevention so swiping down closes the sheet cleanly instead of
 * reloading the PWA.
 */
export function ModalSheet({
  onClose,
  children,
  sheetClassName,
  ariaLabelledBy,
}: ModalSheetProps) {
  const backdropRef = useRef<HTMLDivElement | null>(null)
  const sheetRef = useRef<HTMLDivElement | null>(null)
  const onCloseRef = useRef(onClose)

  useEffect(() => {
    onCloseRef.current = onClose
  }, [onClose])

  useEffect(() => {
    const sheet = sheetRef.current
    const backdrop = backdropRef.current
    if (!sheet) return

    let tracking = false
    let dragging = false
    let startX = 0
    let startY = 0
    let startTime = 0
    let currentDy = 0
    let startedOnHandle = false
    let closing = false

    const resetVisuals = (animate: boolean) => {
      sheet.style.transition = animate ? 'transform 0.2s cubic-bezier(0.2, 0.9, 0.3, 1)' : 'none'
      sheet.style.transform = ''
      if (backdrop) {
        backdrop.style.transition = animate ? 'background-color 0.2s ease' : 'none'
        backdrop.style.backgroundColor = ''
      }
      if (animate) {
        window.setTimeout(() => {
          if (sheetRef.current) sheetRef.current.style.transition = ''
          if (backdropRef.current) backdropRef.current.style.transition = ''
        }, 210)
      }
    }

    const onTouchStart = (e: TouchEvent) => {
      if (closing || e.touches.length !== 1) return
      const target = e.target as HTMLElement | null
      if (!target) return

      // Never hijack interactive controls like sliders or custom image cropper canvas
      if (
        target.closest('[data-no-sheet-drag="true"]') ||
        target.closest('input[type="range"]') ||
        target.tagName === 'SELECT'
      ) {
        return
      }

      const touch = e.touches[0]
      startX = touch.clientX
      startY = touch.clientY
      startTime = Date.now()
      currentDy = 0
      dragging = false

      const modalBody = sheet.querySelector('.modal-body') as HTMLElement | null
      const inBody = Boolean(modalBody && modalBody.contains(target))
      startedOnHandle = !inBody || Boolean(target.closest('.sheet-grabber-hit, .modal-header'))

      // Only allow swipe-down when starting on header/grabber OR when body is scrolled to the very top
      tracking = startedOnHandle || !modalBody || modalBody.scrollTop <= 1
    }

    const onTouchMove = (e: TouchEvent) => {
      if (!tracking || closing || e.touches.length !== 1) return
      const touch = e.touches[0]
      const dx = touch.clientX - startX
      const dy = touch.clientY - startY

      if (!dragging) {
        // Horizontal gesture (e.g. scrolling horizontal chip strips): abort sheet drag
        if (Math.abs(dx) > Math.abs(dy) && Math.abs(dx) > 8) {
          tracking = false
          return
        }
        // Upward scroll inside body: abort sheet drag
        if (dy < -6) {
          tracking = false
          return
        }
        if (dy > 8) {
          const modalBody = sheet.querySelector('.modal-body') as HTMLElement | null
          if (!startedOnHandle && modalBody && modalBody.scrollTop > 1) {
            tracking = false
            return
          }
          dragging = true
          sheet.style.transition = 'none'
          if (backdrop) backdrop.style.transition = 'none'
        } else {
          return
        }
      }

      if (dy <= 0) {
        currentDy = 0
        sheet.style.transform = 'translateY(0px)'
        return
      }

      // Prevent native browser pull-to-refresh while dragging the sheet downward
      if (e.cancelable) {
        e.preventDefault()
      }

      currentDy = dy
      sheet.style.transform = `translateY(${dy}px)`
      if (backdrop) {
        const progress = Math.min(1, dy / 320)
        backdrop.style.backgroundColor = `rgba(20, 17, 15, ${(0.56 * (1 - progress * 0.65)).toFixed(3)})`
      }
    }

    const finishDrag = () => {
      if (!tracking) return
      tracking = false
      if (!dragging) return
      dragging = false

      const elapsed = Math.max(1, Date.now() - startTime)
      const velocity = currentDy / elapsed

      if (currentDy > 85 || (velocity > 0.45 && currentDy > 28)) {
        closing = true
        sheet.style.transition = 'transform 0.16s cubic-bezier(0.3, 0, 0.8, 0.6), opacity 0.16s ease'
        sheet.style.transform = 'translateY(105%)'
        sheet.style.opacity = '0.6'
        if (backdrop) {
          backdrop.style.transition = 'background-color 0.16s ease'
          backdrop.style.backgroundColor = 'rgba(20, 17, 15, 0)'
        }
        window.setTimeout(() => onCloseRef.current(), 155)
      } else {
        resetVisuals(true)
      }
    }

    // Non-passive touchmove is essential to cancel mobile Chrome/Safari pull-to-refresh
    sheet.addEventListener('touchstart', onTouchStart, { passive: true })
    sheet.addEventListener('touchmove', onTouchMove, { passive: false })
    sheet.addEventListener('touchend', finishDrag, { passive: true })
    sheet.addEventListener('touchcancel', finishDrag, { passive: true })

    return () => {
      sheet.removeEventListener('touchstart', onTouchStart)
      sheet.removeEventListener('touchmove', onTouchMove)
      sheet.removeEventListener('touchend', finishDrag)
      sheet.removeEventListener('touchcancel', finishDrag)
    }
  }, [])

  return (
    <div
      ref={backdropRef}
      className="modal-backdrop"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby={ariaLabelledBy}
    >
      <div
        ref={sheetRef}
        className={sheetClassName ? `modal-sheet ${sheetClassName}` : 'modal-sheet'}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sheet-grabber-hit" aria-hidden="true">
          <div className="sheet-grabber" />
        </div>
        {children}
      </div>
    </div>
  )
}
