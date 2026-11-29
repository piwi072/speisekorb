import type { RealtimeChannel, SupabaseClient } from '@supabase/supabase-js'
import type { AppState } from '../types'

const STORAGE_STATE_KEY = 'speisekorb_state_v1'
const STORAGE_MEMBER_KEY = 'speisekorb_current_member_v1'
const STORAGE_SUPABASE_KEY = 'speisekorb_supabase_cfg_v1'
const STORAGE_THEME_KEY = 'speisekorb_theme_v1'

export interface SupabaseConfig {
  url: string
  anonKey: string
  source: 'env' | 'local'
}

export type SyncStatus = 'local' | 'connecting' | 'synced' | 'offline' | 'error'

export function loadLocalState(): AppState | null {
  try {
    const raw = localStorage.getItem(STORAGE_STATE_KEY)
    if (!raw) return null
    return JSON.parse(raw) as AppState
  } catch {
    return null
  }
}

export function saveLocalState(state: AppState): void {
  try {
    localStorage.setItem(STORAGE_STATE_KEY, JSON.stringify(state))
  } catch {
    // Ignore storage quota errors
  }
}

export function loadCurrentMemberId(): string | null {
  try {
    return localStorage.getItem(STORAGE_MEMBER_KEY)
  } catch {
    return null
  }
}

export function saveCurrentMemberId(memberId: string): void {
  try {
    localStorage.setItem(STORAGE_MEMBER_KEY, memberId)
  } catch {
    // ignore
  }
}

export function loadTheme(): 'light' | 'dark' {
  try {
    const saved = localStorage.getItem(STORAGE_THEME_KEY)
    if (saved === 'dark' || saved === 'light') return saved
  } catch {
    // ignore
  }
  return 'light'
}

export function saveTheme(theme: 'light' | 'dark'): void {
  try {
    localStorage.setItem(STORAGE_THEME_KEY, theme)
  } catch {
    // ignore
  }
}

export function getSupabaseConfig(): SupabaseConfig | null {
  const envUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined
  const envKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined
  if (envUrl && envKey) {
    return { url: envUrl.trim(), anonKey: envKey.trim(), source: 'env' }
  }

  try {
    const raw = localStorage.getItem(STORAGE_SUPABASE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as { url?: string; anonKey?: string }
    if (parsed.url && parsed.anonKey) {
      return { url: parsed.url.trim(), anonKey: parsed.anonKey.trim(), source: 'local' }
    }
  } catch {
    // ignore
  }
  return null
}

export function saveLocalSupabaseConfig(url: string, anonKey: string): void {
  localStorage.setItem(
    STORAGE_SUPABASE_KEY,
    JSON.stringify({ url: url.trim(), anonKey: anonKey.trim() })
  )
}

export function clearLocalSupabaseConfig(): void {
  localStorage.removeItem(STORAGE_SUPABASE_KEY)
}

export function generateHouseholdCode(): string {
  const words = ['KORB', 'TISCH', 'HERD', 'TOPF', 'APFEL', 'BASIL', 'BROT', 'PASTA']
  const word = words[Math.floor(Math.random() * words.length)]
  const num = Math.floor(100 + Math.random() * 900)
  return `${word}-${num}`
}

export function getJoinParamsFromUrl(): {
  code?: string
  sbUrl?: string
  sbKey?: string
  tab?: string
} {
  try {
    const params = new URLSearchParams(window.location.search)
    return {
      code: params.get('join')?.trim().toUpperCase() || undefined,
      sbUrl: params.get('sb')?.trim() || undefined,
      sbKey: params.get('sk')?.trim() || undefined,
      tab: params.get('tab')?.trim() || undefined,
    }
  } catch {
    return {}
  }
}

export function buildInviteLink(code: string, includeLocalConfig = false): string {
  const url = new URL(window.location.href)
  url.search = ''
  url.searchParams.set('join', code.toUpperCase())
  if (includeLocalConfig) {
    const cfg = getSupabaseConfig()
    if (cfg && cfg.source === 'local') {
      url.searchParams.set('sb', cfg.url)
      url.searchParams.set('sk', cfg.anonKey)
    }
  }
  return url.toString()
}

export class HouseholdSyncClient {
  private client: SupabaseClient | null = null
  private channel: RealtimeChannel | null = null
  private activeCode: string | null = null
  private pushTimer: number | null = null
  private lastPushedTimestamp = ''
  private disposed = false

  connect(
    code: string,
    onRemoteUpdate: (state: AppState) => void,
    onStatus: (status: SyncStatus, error?: string) => void
  ): void {
    this.disconnect()
    this.disposed = false
    const cfg = getSupabaseConfig()
    if (!cfg) {
      onStatus('local')
      return
    }

    const cleanCode = code.trim().toUpperCase()
    if (cleanCode.length < 4) {
      onStatus('local')
      return
    }

    this.activeCode = cleanCode
    onStatus('connecting')

    void import('@supabase/supabase-js')
      .then(({ createClient }) => {
        if (this.disposed) return
        const client = createClient(cfg.url, cfg.anonKey, {
          auth: { persistSession: false },
        })
        this.client = client

        // 1. Initial pull
        void client
          .from('households')
          .select('data, updated_at')
          .eq('code', cleanCode)
          .maybeSingle()
          .then(({ data, error }) => {
            if (this.disposed) return
            if (error) {
              onStatus('error', error.message)
              return
            }
            if (data?.data) {
              const remoteState = data.data as AppState
              if (remoteState.updatedAt) {
                this.lastPushedTimestamp = remoteState.updatedAt
              }
              onRemoteUpdate(remoteState)
            }
            onStatus('synced')
          })

        // 2. Live realtime subscription
        this.channel = client
          .channel(`household-${cleanCode}`)
          .on(
            'postgres_changes',
            {
              event: '*',
              schema: 'public',
              table: 'households',
              filter: `code=eq.${cleanCode}`,
            },
            (payload) => {
              if (this.disposed) return
              const row = payload.new as { data?: AppState } | undefined
              if (!row?.data) return
              if (row.data.updatedAt && row.data.updatedAt === this.lastPushedTimestamp) {
                return
              }
              onRemoteUpdate(row.data)
              onStatus('synced')
            }
          )
          .subscribe((status) => {
            if (this.disposed) return
            if (status === 'SUBSCRIBED') {
              onStatus('synced')
            } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
              onStatus('offline')
            }
          })
      })
      .catch((err) => {
        if (this.disposed) return
        onStatus('error', err instanceof Error ? err.message : 'Verbindungsfehler')
      })
  }

  schedulePush(state: AppState, actorName?: string, onStatus?: (status: SyncStatus) => void): void {
    if (!this.client || !this.activeCode) return
    if (this.pushTimer) {
      window.clearTimeout(this.pushTimer)
    }

    const code = this.activeCode
    const client = this.client

    this.pushTimer = window.setTimeout(() => {
      this.lastPushedTimestamp = state.updatedAt
      void client
        .from('households')
        .upsert(
          {
            code,
            data: state,
            updated_at: state.updatedAt,
            updated_by: actorName ?? 'Haushalt',
          },
          { onConflict: 'code' }
        )
        .then(({ error }) => {
          if (error) {
            onStatus?.('offline')
          } else {
            onStatus?.('synced')
          }
        })
    }, 350)
  }

  disconnect(): void {
    this.disposed = true
    if (this.pushTimer) {
      window.clearTimeout(this.pushTimer)
      this.pushTimer = null
    }
    if (this.channel && this.client) {
      void this.client.removeChannel(this.channel)
    }
    this.channel = null
    this.client = null
    this.activeCode = null
  }
}
