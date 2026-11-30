import { useSyncExternalStore } from 'react'

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

let deferredPrompt: BeforeInstallPromptEvent | null = null
const listeners = new Set<() => void>()

function emit() {
  for (const l of listeners) l()
}

export function captureInstallPrompt(): void {
  if (typeof window === 'undefined') return

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault()
    deferredPrompt = e as BeforeInstallPromptEvent
    emit()
  })

  window.addEventListener('appinstalled', () => {
    deferredPrompt = null
    emit()
  })
}

export function usePwaInstallPrompt(): {
  canInstall: boolean
  triggerInstall: () => Promise<boolean>
} {
  const hasPrompt = useSyncExternalStore(
    (cb) => {
      listeners.add(cb)
      return () => listeners.delete(cb)
    },
    () => deferredPrompt !== null,
    () => false
  )

  const triggerInstall = async (): Promise<boolean> => {
    if (!deferredPrompt) return false
    const promptEvent = deferredPrompt
    deferredPrompt = null
    emit()
    await promptEvent.prompt()
    const choice = await promptEvent.userChoice
    return choice.outcome === 'accepted'
  }

  return { canInstall: hasPrompt, triggerInstall }
}
