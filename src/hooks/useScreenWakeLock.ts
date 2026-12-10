import { useEffect, useState } from 'react'

/**
 * Shared Screen Wake Lock hook with automatic visibilitychange re-acquisition
 * (required on iOS Safari and mobile Chrome whenever the screen turns back on
 * or the user switches back from another app).
 */
export function useScreenWakeLock(enabled: boolean): boolean {
  const [isActive, setIsActive] = useState(false)

  useEffect(() => {
    if (!enabled || typeof navigator === 'undefined' || !('wakeLock' in navigator)) {
      setIsActive(false)
      return
    }

    let sentinel: WakeLockSentinel | null = null
    let cancelled = false

    const acquire = () => {
      if (cancelled || (typeof document !== 'undefined' && document.visibilityState === 'hidden')) {
        return
      }
      navigator.wakeLock
        .request('screen')
        .then((lock) => {
          if (cancelled) {
            void lock.release()
            return
          }
          sentinel = lock
          setIsActive(true)
          lock.addEventListener('release', () => {
            if (!cancelled && sentinel === lock) {
              sentinel = null
              setIsActive(false)
            }
          })
        })
        .catch(() => {
          if (!cancelled) setIsActive(false)
        })
    }

    const onVisibility = () => {
      if (document.visibilityState === 'visible') acquire()
    }

    acquire()
    document.addEventListener('visibilitychange', onVisibility)

    return () => {
      cancelled = true
      document.removeEventListener('visibilitychange', onVisibility)
      if (sentinel) {
        void sentinel.release()
        sentinel = null
      }
      setIsActive(false)
    }
  }, [enabled])

  return isActive
}
