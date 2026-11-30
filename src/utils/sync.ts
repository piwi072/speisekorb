import type { RealtimeChannel, SupabaseClient } from '@supabase/supabase-js'
import type { AppState, TabId } from '../types'
import { secureRandomIndex } from './id'
import { mergeAppStates, mergedDiffersFromRemote } from './merge'
import { migrateAppState } from './migrate'

const STORAGE_STATE_KEY = 'speisekorb_state_v2'
const STORAGE_MEMBER_KEY = 'speisekorb_current_member_v1'
const STORAGE_SUPABASE_KEY = 'speisekorb_supabase_cfg_v1'
const STORAGE_GEMINI_KEY = 'speisekorb_gemini_key_v1'
const STORAGE_THEME_KEY = 'speisekorb_theme_v1'
const STORAGE_ACTIVE_TAB_KEY = 'speisekorb_active_tab_v1'

const VALID_TABS = new Set<TabId>(['dishes', 'plan', 'kitchen', 'shopping', 'household'])
let memoryActiveTab: TabId | null = null

export function loadActiveTab(): TabId | null {
  try {
    if (typeof sessionStorage !== 'undefined') {
      const fromSession = sessionStorage.getItem(STORAGE_ACTIVE_TAB_KEY)
      if (fromSession && VALID_TABS.has(fromSession as TabId)) {
        return fromSession as TabId
      }
    }
  } catch {
    // ignore
  }
  try {
    if (typeof localStorage !== 'undefined' && typeof localStorage.getItem === 'function') {
      const fromLocal = localStorage.getItem(STORAGE_ACTIVE_TAB_KEY)
      if (fromLocal && VALID_TABS.has(fromLocal as TabId)) {
        return fromLocal as TabId
      }
    }
  } catch {
    // ignore
  }
  return memoryActiveTab
}

export function saveActiveTab(tab: TabId): void {
  if (!VALID_TABS.has(tab)) return
  memoryActiveTab = tab
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.setItem(STORAGE_ACTIVE_TAB_KEY, tab)
    }
  } catch {
    // ignore
  }
  try {
    if (typeof localStorage !== 'undefined' && typeof localStorage.setItem === 'function') {
      localStorage.setItem(STORAGE_ACTIVE_TAB_KEY, tab)
    }
  } catch {
    // ignore
  }
}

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
    return migrateAppState(JSON.parse(raw))
  } catch {
    return null
  }
}

export function saveLocalState(state: AppState): boolean {
  try {
    localStorage.setItem(STORAGE_STATE_KEY, JSON.stringify(state))
    return true
  } catch {
    // Emergency quota fallback: trim old history & oversized inline data URLs so list/plan never fail to save
    try {
      const compact: AppState = {
        ...state,
        purchaseHistory: state.purchaseHistory.slice(-150),
        recipes: state.recipes.map((r) =>
          r.image && r.image.startsWith('data:') && r.image.length > 90_000
            ? { ...r, image: undefined }
            : r
        ),
      }
      localStorage.setItem(STORAGE_STATE_KEY, JSON.stringify(compact))
      return true
    } catch {
      return false
    }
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
 * Generates a cryptographically random, memorable household secret code (e.g. KORB-8F3K9X).
 */
export function generateHouseholdCode(): string {
  const words = ['KORB', 'TISCH', 'HERD', 'TOPF', 'APFEL', 'BASIL', 'BROT', 'PASTA']
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  const word = words[secureRandomIndex(words.length)]
  let suffix = ''
  for (let i = 0; i < 6; i++) {
    suffix += chars[secureRandomIndex(chars.length)]
  }
  return `${word}-${suffix}`
}

export function getJoinParamsFromUrl(): {
  code?: string
  sbUrl?: string
  sbKey?: string
  tab?: string
  shareTitle?: string
  shareText?: string
  shareUrl?: string
} {
  try {
    const params = new URLSearchParams(window.location.search)
    return {
      code: params.get('join')?.trim().toUpperCase() || undefined,
      sbUrl: params.get('sb')?.trim() || undefined,
      sbKey: params.get('sk')?.trim() || undefined,
      tab: params.get('tab')?.trim() || undefined,
      shareTitle: params.get('share_title')?.trim() || undefined,
      shareText: params.get('share_text')?.trim() || undefined,
      shareUrl: params.get('share_url')?.trim() || undefined,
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
  private cleanupListeners: (() => void) | null = null
  private disposed = false

  private async pullAndMerge(
    client: SupabaseClient,
    cleanCode: string,
    getLocalState: () => AppState,
    onMergedUpdate: (merged: AppState) => void,
    onStatus: (status: SyncStatus, error?: string) => void
  ): Promise<boolean> {
    let remoteRaw: unknown = null
    let pullError: string | null = null

    const rpcRes = await client.rpc('get_household_by_code', { p_code: cleanCode })
    if (!rpcRes.error && Array.isArray(rpcRes.data)) {
      remoteRaw = rpcRes.data[0]?.data ?? null
    } else {
      const fallback = await client
        .from('households')
        .select('data, updated_at')
        .eq('code', cleanCode)
        .maybeSingle()
      if (fallback.error && rpcRes.error) {
        pullError = rpcRes.error.message
      } else if (fallback.data?.data) {
        remoteRaw = fallback.data.data
      }
    }

    if (this.disposed) return false
    if (pullError) {
      onStatus('error', pullError)
      return false
    }

    const remoteData = remoteRaw ? migrateAppState(remoteRaw) : null
    const localState = getLocalState()

    if (!remoteData) {
      // First device creating this household in the cloud -> seed it immediately!
      this.schedulePush(localState, 'Haushalt', onStatus)
      return true
    }

    if (remoteData.updatedAt && remoteData.updatedAt === this.lastPushedTimestamp) {
      return true
    }

    const merged = mergeAppStates(localState, remoteData)
    const needsWriteBack = mergedDiffersFromRemote(merged, remoteData)
    const finalMerged = needsWriteBack
      ? { ...merged, updatedAt: new Date().toISOString() }
      : merged

    this.lastPushedTimestamp = finalMerged.updatedAt
    onMergedUpdate(finalMerged)

    // Write back converged state if local had offline edits missing on remote!
    if (needsWriteBack) {
      this.schedulePush(finalMerged, 'Sync', onStatus)
    }
    return true
  }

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

        // 1. Initial pull + convergence write-back
        const ok = await this.pullAndMerge(
          client,
          cleanCode,
          getLocalState,
          onMergedUpdate,
          onStatus
        )
        if (!ok || this.disposed) return
        onStatus('synced')

        // 2. Private code-scoped Broadcast channel (works with revoked direct table SELECT & avoids WS size limits)
        this.channel = client
          .channel(`speisekorb-sync-${cleanCode}`, {
            config: { broadcast: { self: false } },
          })
          .on('broadcast', { event: 'household_sync' }, (msg) => {
            if (this.disposed) return
            const ts = (msg?.payload as { updatedAt?: string } | undefined)?.updatedAt
            if (ts && ts === this.lastPushedTimestamp) return
            void this.pullAndMerge(client, cleanCode, getLocalState, onMergedUpdate, onStatus).then(
              (pulled) => {
                if (pulled && !this.disposed) onStatus('synced')
              }
            )
          })
          .subscribe((status) => {
            if (this.disposed) return
            if (status === 'SUBSCRIBED') onStatus('synced')
            else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') onStatus('offline')
          })

        // 3. Refresh immediately when unlocking phone in the supermarket or regaining signal
        const handleWake = () => {
          if (this.disposed || document.visibilityState === 'hidden') return
          void this.pullAndMerge(client, cleanCode, getLocalState, onMergedUpdate, onStatus).then(
            (pulled) => {
              if (pulled && !this.disposed) onStatus('synced')
            }
          )
        }
        window.addEventListener('online', handleWake)
        document.addEventListener('visibilitychange', handleWake)
        this.cleanupListeners = () => {
          window.removeEventListener('online', handleWake)
          document.removeEventListener('visibilitychange', handleWake)
        }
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

    this.pushTimer = window.setTimeout(async () => {
      if (this.disposed) return
      this.lastPushedTimestamp = state.updatedAt
      const actor = actorName ?? 'Haushalt'

      // Primary path: hardened SECURITY DEFINER RPC
      const rpcRes = await client.rpc('upsert_household_by_code', {
        p_code: code,
        p_data: state,
        p_updated_at: state.updatedAt,
        p_updated_by: actor,
      })

      let pushFailed = Boolean(rpcRes.error)

      // Legacy fallback if user has not re-run updated supabase/schema.sql yet
      if (rpcRes.error) {
        const legacyRes = await client.from('households').upsert(
          {
            code,
            data: state,
            updated_at: state.updatedAt,
            updated_by: actor,
          },
          { onConflict: 'code' }
        )
        pushFailed = Boolean(legacyRes.error)
      }

      if (!pushFailed) {
        void this.channel?.send({
          type: 'broadcast',
          event: 'household_sync',
          payload: { updatedAt: state.updatedAt, actor },
        })
      }

      onStatus?.(pushFailed ? 'offline' : 'synced')
    }, 320)
  }

  disconnect(): void {
    this.disposed = true
    if (this.cleanupListeners) {
      this.cleanupListeners()
      this.cleanupListeners = null
    }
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
