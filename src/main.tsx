import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './styles/index.css'
import './styles/v23.css'
import './styles/v30.css'
import App from './App'
import { AppErrorBoundary } from './components/AppErrorBoundary'
import { captureInstallPrompt } from './utils/pwaInstall'

captureInstallPrompt()

// Register offline Service Worker with update detection in production builds
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('./sw.js')
      .then((reg) => {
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

    let refreshing = false
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (refreshing) return
      refreshing = true
      window.location.reload()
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
