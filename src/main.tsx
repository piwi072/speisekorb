import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './styles/index.css'
import './styles/v23.css'
import './styles/v30.css'
import App from './App'
import { AppErrorBoundary } from './components/AppErrorBoundary'
import { setCachedSwRegistration } from './utils/notifications'
import { captureInstallPrompt } from './utils/pwaInstall'

captureInstallPrompt()

// Register offline Service Worker with seamless background activation in production builds
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    const hadController = Boolean(navigator.serviceWorker.controller)
    let refreshing = false

    navigator.serviceWorker
      .register('./sw.js', { updateViaCache: 'none' })
      .then((reg) => {
        setCachedSwRegistration(reg)

        const notifyWaiting = (worker: ServiceWorker | null) => {
          if (!worker) return
          window.dispatchEvent(
            new CustomEvent('speisekorb-sw-update', { detail: { worker } })
          )
        }

        if (reg.waiting) {
          notifyWaiting(reg.waiting)
        }

        reg.addEventListener('updatefound', () => {
          const installing = reg.installing
          if (!installing) return
          installing.addEventListener('statechange', () => {
            if (installing.state === 'installed' && navigator.serviceWorker.controller) {
              notifyWaiting(installing)
            }
          })
        })
      })
      .catch(() => {
        // Ignore registration errors in restricted previews
      })

    navigator.serviceWorker.ready
      .then((reg) => setCachedSwRegistration(reg))
      .catch(() => {})

    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (refreshing) return
      // On fresh app launch (or when a previous SW was just replaced), reload once to pick up new assets;
      // avoid jarring mid-session reloads while shopping.
      if (hadController && performance.now() < 4500) {
        refreshing = true
        window.location.reload()
      }
    })
  })
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AppErrorBoundary>
      <App />
    </AppErrorBoundary>
  </StrictMode>
)
