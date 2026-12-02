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
    let lockAxis: 'none' | 'x' | 'y' = 'none'
    let inHorizontalStrip = false
    let startX = 0
    let startY = 0
    let startTime = 0
    let currentDy = 0
    let startedOnHandle = false
    let closing = false

    const HORIZONTAL_SCROLL_SELECTOR =
      '.chip-row, .recent-strip, .receipt-thumb-strip, .store-filter-bar, .calendar-week-strip, .aisle-jump-strip, .cook-step-dots'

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

    const onBackdropTouchMove = (e: TouchEvent) => {
      // Never allow dragging the dimmed backdrop to rubber-band or scroll the page underneath
      if (e.target === backdrop && e.cancelable) {
        e.preventDefault()
      }
    }

    const onTouchStart = (e: TouchEvent) => {
      if (closing || e.touches.length !== 1) return
      const target = e.target as HTMLElement | null
      if (!target) return

      // Never hijack interactive controls like inputs, textareas, selects, sliders, or custom image cropper canvas
      if (
        target.closest('[data-no-sheet-drag="true"]') ||
        target.closest('input, textarea, select, [contenteditable="true"]')
      ) {
        tracking = false
        return
      }

      const touch = e.touches[0]
      startX = touch.clientX
      startY = touch.clientY
      startTime = Date.now()
      currentDy = 0
      dragging = false
      lockAxis = 'none'
      inHorizontalStrip = Boolean(target.closest(HORIZONTAL_SCROLL_SELECTOR))

      const modalBody = sheet.querySelector('.modal-body') as HTMLElement | null
      const inBody = Boolean(modalBody && modalBody.contains(target))
      startedOnHandle = !inBody || Boolean(target.closest('.sheet-grabber-hit, .modal-header'))

      tracking = true
    }

    const onTouchMove = (e: TouchEvent) => {
      if (!tracking || closing || e.touches.length !== 1) return
      const touch = e.touches[0]
      const dx = touch.clientX - startX
      const dy = touch.clientY - startY
      const modalBody = sheet.querySelector('.modal-body') as HTMLElement | null
      const bodyScrollable = Boolean(modalBody && modalBody.scrollHeight > modalBody.clientHeight + 2)

      if (!dragging) {
        if (lockAxis === 'none' && (Math.abs(dx) > 6 || Math.abs(dy) > 6)) {
          lockAxis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y'
        }

        if (lockAxis === 'x') {
          // Allow intentional horizontal scrolling on chip strips; block sloppy viewport wobble everywhere else
          if (!inHorizontalStrip && e.cancelable) {
            e.preventDefault()
          }
          return
        }

        // Upward drag: allow smooth body scroll only when body actually overflows; otherwise block cheap bounce
        if (dy < -6) {
          if ((!bodyScrollable || startedOnHandle) && e.cancelable) {
            e.preventDefault()
          }
          return
        }

        if (dy > 8) {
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
      lockAxis = 'none'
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

    // Non-passive touchmove is essential to cancel mobile Chrome/Safari rubber-band & pull-to-refresh
    backdrop?.addEventListener('touchmove', onBackdropTouchMove, { passive: false })
    sheet.addEventListener('touchstart', onTouchStart, { passive: true })
    sheet.addEventListener('touchmove', onTouchMove, { passive: false })
    sheet.addEventListener('touchend', finishDrag, { passive: true })
    sheet.addEventListener('touchcancel', finishDrag, { passive: true })

    return () => {
      backdrop?.removeEventListener('touchmove', onBackdropTouchMove)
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
