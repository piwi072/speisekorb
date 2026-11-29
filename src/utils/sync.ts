import type { RealtimeChannel, SupabaseClient } from '@supabase/supabase-js'
import { WEEKLY_BASICS_BOARD } from '../data/catalog'
import type { AppState } from '../types'
import { mergeAppStates } from './merge'

const STORAGE_STATE_KEY = 'speisekorb_state_v2'
const STORAGE_MEMBER_KEY = 'speisekorb_current_member_v1'
const STORAGE_SUPABASE_KEY = 'speisekorb_supabase_cfg_v1'
const STORAGE_GEMINI_KEY = 'speisekorb_gemini_key_v1'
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
    const parsed = JSON.parse(raw) as AppState
    if (parsed.version === 2 && parsed.pantry) {
      return {
        ...parsed,
        weeklyBasics:
          Array.isArray(parsed.weeklyBasics) && parsed.weeklyBasics.length > 0
            ? parsed.weeklyBasics
            : WEEKLY_BASICS_BOARD,
      }
    }
    return null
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

export function loadGeminiApiKey(): string {
  try {
    return localStorage.getItem(STORAGE_GEMINI_KEY) ?? ''
  } catch {
    return ''
  }
}

export function saveGeminiApiKey(key: string): void {
  try {
    if (key.trim()) localStorage.setItem(STORAGE_GEMINI_KEY, key.trim())
    else localStorage.removeItem(STORAGE_GEMINI_KEY)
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

/**
 * Generates a memorable yet stronger 10-character household token (e.g. KORB-7492A)
 * satisfying the >= 8 char security policy in supabase/schema.sql.
 */
export function generateHouseholdCode(): string {
  const words = ['KORB', 'TISCH', 'HERD', 'TOPF', 'APFEL', 'BASIL', 'BROT', 'PASTA']
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  const word = words[Math.floor(Math.random() * words.length)]
  let suffix = ''
  for (let i = 0; i < 5; i++) {
    suffix += chars[Math.floor(Math.random() * chars.length)]
  }
  return `${word}-${suffix}`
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
    getLocalState: () => AppState,
    onMergedUpdate: (merged: AppState) => void,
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
    if (cleanCode.length < 8) {
      onStatus('error', 'Haushalts-Code muss mindestens 8 Zeichen lang sein.')
      return
    }

    this.activeCode = cleanCode
    onStatus('connecting')

    void import('@supabase/supabase-js')
      .then(async ({ createClient }) => {
        if (this.disposed) return
        const client = createClient(cfg.url, cfg.anonKey, {
          auth: { persistSession: false },
        })
        this.client = client

        // 1. Initial pull (uses secure RPC if available, falls back to direct query)
        let remoteData: AppState | null = null
        let pullError: string | null = null

        const rpcRes = await client.rpc('get_household_by_code', { p_code: cleanCode })
        if (!rpcRes.error && Array.isArray(rpcRes.data) && rpcRes.data[0]?.data) {
          remoteData = rpcRes.data[0].data as AppState
        } else {
          const fallback = await client
            .from('households')
            .select('data, updated_at')
            .eq('code', cleanCode)
            .maybeSingle()
          if (fallback.error) pullError = fallback.error.message
          else if (fallback.data?.data) remoteData = fallback.data.data as AppState
        }

        if (this.disposed) return
        if (pullError) {
          onStatus('error', pullError)
          return
        }

        if (remoteData && remoteData.version === 2) {
          const merged = mergeAppStates(getLocalState(), remoteData)
          this.lastPushedTimestamp = merged.updatedAt
          onMergedUpdate(merged)
        }
        onStatus('synced')

        // 2. Live realtime subscription with conflict-free item merge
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
              if (!row?.data || row.data.version !== 2) return
              if (row.data.updatedAt && row.data.updatedAt === this.lastPushedTimestamp) {
                return
              }
              const merged = mergeAppStates(getLocalState(), row.data)
              onMergedUpdate(merged)
              onStatus('synced')
            }
          )
          .subscribe((status) => {
            if (this.disposed) return
            if (status === 'SUBSCRIBED') onStatus('synced')
            else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') onStatus('offline')
          })
      })
      .catch((err) => {
        if (this.disposed) return
        onStatus('error', err instanceof Error ? err.message : 'Verbindungsfehler')
      })
  }

  schedulePush(state: AppState, actorName?: string, onStatus?: (status: SyncStatus) => void): void {
    if (!this.client || !this.activeCode) return
    if (this.pushTimer) window.clearTimeout(this.pushTimer)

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
          onStatus?.(error ? 'offline' : 'synced')
        })
    }, 320)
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
