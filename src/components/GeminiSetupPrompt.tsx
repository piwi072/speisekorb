import { Sparkles } from 'lucide-react'

interface GeminiSetupPromptProps {
  title?: string
  description: string
  actionLabel?: string
  onOpenSetup?: () => void
  compact?: boolean
}

export function GeminiSetupPrompt({
  title = 'Kostenlose Gemini-KI benötigt',
  description,
  actionLabel = 'KI jetzt einrichten',
  onOpenSetup,
  compact = false,
}: GeminiSetupPromptProps) {
  return (
    <div
      className={compact ? 'kitchen-scan-error' : 'surface-card'}
      style={
        compact
          ? {
              background: 'var(--ochre-soft)',
              color: 'var(--ink-primary)',
              border: '1px solid rgba(200, 123, 26, 0.28)',
            }
          : {
              padding: '12px 14px',
              background: 'var(--ochre-soft)',
              borderColor: 'rgba(200, 123, 26, 0.3)',
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
            }
      }
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700, fontSize: '0.84rem' }}>
        <Sparkles size={15} color="var(--ochre)" />
        <span>{title}</span>
      </div>
      <p className="muted-note" style={{ margin: 0, lineHeight: 1.45, color: 'var(--ink-secondary)' }}>
        {description}
      </p>
      {onOpenSetup && (
        <div>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={onOpenSetup}
          >
            <Sparkles size={14} /> {actionLabel}
          </button>
        </div>
      )}
    </div>
  )
}
