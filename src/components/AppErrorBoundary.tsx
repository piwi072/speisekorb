import { Component, type ErrorInfo, type ReactNode } from 'react'

interface Props {
  children: ReactNode
}

interface State {
  hasError: boolean
  message: string
}

const STORAGE_KEY = 'speisekorb_state_v2'

export class AppErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, message: '' }

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error?.message || 'Unerwarteter Fehler in der Oberfläche.',
    }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Speisekorb ErrorBoundary:', error, info.componentStack)
  }

  handleDownloadBackup = () => {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY)
      if (!raw) return
      const blob = new Blob([raw], { type: 'application/json;charset=utf-8' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `speisekorb-notfall-backup-${new Date().toISOString().slice(0, 10)}.json`
      document.body.appendChild(a)
      a.click()
      a.remove()
      URL.revokeObjectURL(url)
    } catch {
      // Ignore storage access errors
    }
  }

  render() {
    if (!this.state.hasError) return this.props.children

    const hasLocalState = (() => {
      try {
        return Boolean(window.localStorage.getItem(STORAGE_KEY))
      } catch {
        return false
      }
    })()

    return (
      <main
        className="app-main"
        style={{
          minHeight: '100dvh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: 20,
        }}
      >
        <section
          className="surface-card"
          role="alert"
          style={{
            maxWidth: 440,
            width: '100%',
            padding: 24,
            display: 'flex',
            flexDirection: 'column',
            gap: 14,
          }}
        >
          <div style={{ fontSize: '2rem', lineHeight: 1 }} aria-hidden="true">
            🧺
          </div>
          <h1 style={{ fontSize: '1.2rem', margin: 0 }}>
            Huch — da ist etwas kurz hängen geblieben
          </h1>
          <p className="muted-note" style={{ margin: 0, lineHeight: 1.5 }}>
            Deine Einkaufsliste, Rezepte und dein Vorrat sind sicher lokal gespeichert. Lade die
            App einfach neu oder sichere vorher ein Backup.
          </p>
          {this.state.message && (
            <code
              style={{
                fontSize: '0.75rem',
                padding: '8px 10px',
                borderRadius: 'var(--radius-sm)',
                background: 'var(--bg-subtle)',
                color: 'var(--ink-secondary)',
                wordBreak: 'break-word',
              }}
            >
              {this.state.message}
            </code>
          )}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginTop: 4 }}>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => window.location.reload()}
            >
              App neu laden
            </button>
            {hasLocalState && (
              <button
                type="button"
                className="btn btn-secondary"
                onClick={this.handleDownloadBackup}
              >
                Lokales Backup sichern
              </button>
            )}
          </div>
        </section>
      </main>
    )
  }
}
