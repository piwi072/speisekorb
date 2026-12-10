import type { RealtimeChannel, SupabaseClient } from '@supabase/supabase-js'
import type { AppState, TabId } from '../types'
import { generateHouseholdCode } from './id'
import { mergeAppStates, mergedDiffersFromRemote } from './merge'
import { migrateAppState } from './migrate'

export { generateHouseholdCode }

const STORAGE_STATE_KEY = 'speisekorb_state_v2'
const STORAGE_MEMBER_KEY = 'speisekorb_current_member_v1'
const STORAGE_SUPABASE_KEY = 'speisekorb_supabase_cfg_v1'
const STORAGE_GEMINI_KEY = 'speisekorb_gemini_key_v1'
const STORAGE_THEME_KEY = 'speisekorb_theme_v1'
const STORAGE_ACTIVE_TAB_KEY = 'speisekorb_active_tab_v1'
const STORAGE_SHOPPING_PREFS_KEY = 'speisekorb_shopping_prefs_v1'

export interface ShoppingUiPrefs {
  viewMode: 'tiles' | 'list'
  storeMode: boolean
}

export type StoreModeState = 'off' | 'auto' | 'manual'

export function isStoreModeActive(mode: StoreModeState, checkedCount: number): boolean {
  return mode === 'manual' || (mode === 'auto' && checkedCount > 0)
}

export function nextStoreModeAfterToggle(
  mode: StoreModeState,
  wasChecked: boolean,
  currentCheckedCount: number
): StoreModeState {
  if (!wasChecked) {
    // Putting any item into the cart always activates Laden-Modus predictably
    return 'auto'
  }
  const remainingChecked = Math.max(0, currentCheckedCount - 1)
  if (remainingChecked === 0) {
    // Putting the last item back out of the cart automatically exits Laden-Modus
    return 'off'
  }
  return mode
}

let memoryShoppingPrefs: ShoppingUiPrefs = { viewMode: 'tiles', storeMode: false }

export function loadShoppingUiPrefs(): ShoppingUiPrefs {
  try {
    if (typeof localStorage !== 'undefined' && typeof localStorage.getItem === 'function') {
      const raw = localStorage.getItem(STORAGE_SHOPPING_PREFS_KEY)
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<ShoppingUiPrefs>
        memoryShoppingPrefs = {
          viewMode: parsed.viewMode === 'list' ? 'list' : 'tiles',
          storeMode: Boolean(parsed.storeMode),
        }
        return memoryShoppingPrefs
      }
    }
  } catch {
    // ignore
  }
  return memoryShoppingPrefs
}

export function saveShoppingUiPrefs(prefs: ShoppingUiPrefs): void {
  memoryShoppingPrefs = {
    viewMode: prefs.viewMode === 'list' ? 'list' : 'tiles',
    storeMode: Boolean(prefs.storeMode),
  }
  try {
    if (typeof localStorage !== 'undefined' && typeof localStorage.setItem === 'function') {
      localStorage.setItem(STORAGE_SHOPPING_PREFS_KEY, JSON.stringify(memoryShoppingPrefs))
    }
  } catch {
    // ignore
  }
}

const VALID_TABS = new Set<TabId>(['dishes', 'plan', 'kitchen', 'shopping', 'household'])
const STORAGE_KITCHEN_SUBTAB_KEY = 'speisekorb_kitchen_subtab_v1'
export type KitchenSubTab = 'cook' | 'fridge' | 'drawer'
const VALID_KITCHEN_SUBTABS = new Set<KitchenSubTab>(['cook', 'fridge', 'drawer'])
let memoryActiveTab: TabId | null = null

export function loadSessionActiveTab(): TabId | null {
  try {
    if (typeof sessionStorage !== 'undefined' && typeof sessionStorage.getItem === 'function') {
      const fromSession = sessionStorage.getItem(STORAGE_ACTIVE_TAB_KEY)
      if (fromSession && VALID_TABS.has(fromSession as TabId)) {
        return fromSession as TabId
      }
    }
  } catch {
    // ignore
  }
  return null
}

export function isPageReloadNavigation(): boolean {
  try {
    if (typeof performance !== 'undefined' && typeof performance.getEntriesByType === 'function') {
      const nav = performance.getEntriesByType('navigation')[0] as
        | { type?: string }
        | undefined
      if (nav?.type === 'reload' || nav?.type === 'back_forward') {
        return true
      }
    }
  } catch {
    // ignore
  }
  return false
}

export function loadActiveTab(): TabId | null {
  const fromSession = loadSessionActiveTab()
  if (fromSession) return fromSession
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

/**
 * Resolves the initial tab on app boot:
 * - Explicit deep-links (?add, ?voice, ?tab) always win.
 * - Pull-to-refresh / reload in the same session stays on the exact tab the user was viewing.
 * - A fresh app launch opens directly on Einkaufen ('shopping').
 */
export function resolveInitialTab(): TabId {
  const params = getJoinParamsFromUrl()
  if (params.quickAdd || params.startVoice) {
    return 'shopping'
  }
  const tabParam = params.tab
  if (tabParam && VALID_TABS.has(tabParam as TabId)) {
    return tabParam as TabId
  }
  const sessionTab = loadSessionActiveTab()
  if (sessionTab) {
    return sessionTab
  }
  if (isPageReloadNavigation()) {
    return loadActiveTab() ?? 'shopping'
  }
  return 'shopping'
}

export function saveActiveTab(tab: TabId): void {
  if (!VALID_TABS.has(tab)) return
  memoryActiveTab = tab
  try {
    if (typeof sessionStorage !== 'undefined' && typeof sessionStorage.setItem === 'function') {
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

export function loadKitchenSubTab(): KitchenSubTab {
  try {
    if (typeof sessionStorage !== 'undefined' && typeof sessionStorage.getItem === 'function') {
      const saved = sessionStorage.getItem(STORAGE_KITCHEN_SUBTAB_KEY)
      if (saved && VALID_KITCHEN_SUBTABS.has(saved as KitchenSubTab)) {
        return saved as KitchenSubTab
      }
    }
  } catch {
    // ignore
  }
  return 'cook'
}

export function saveKitchenSubTab(subTab: KitchenSubTab): void {
  if (!VALID_KITCHEN_SUBTABS.has(subTab)) return
  try {
    if (typeof sessionStorage !== 'undefined' && typeof sessionStorage.setItem === 'function') {
      sessionStorage.setItem(STORAGE_KITCHEN_SUBTAB_KEY, subTab)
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
        shoppingItems: state.shoppingItems.map((i) =>
          i.photo && i.photo.startsWith('data:') && i.photo.length > 60_000
            ? { ...i, photo: undefined }
            : i
        ),
        loyaltyCards: (state.loyaltyCards ?? []).map((c) =>
          c.photo && c.photo.startsWith('data:') && c.photo.length > 90_000
            ? { ...c, photo: undefined }
            : c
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
  try {
    if (
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-color-scheme: dark)').matches
    ) {
      return 'dark'
    }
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
  const env = (import.meta as { env?: Record<string, string | undefined> }).env
  const envUrl = env?.VITE_SUPABASE_URL
  const envKey = env?.VITE_SUPABASE_ANON_KEY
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

export function getJoinParamsFromUrl(): {
  code?: string
  sbUrl?: string
  sbKey?: string
  tab?: string
  quickAdd?: string
  speakList?: boolean
  startVoice?: boolean
  shareTitle?: string
  shareText?: string
  shareUrl?: string
} {
  try {
    const params = new URLSearchParams(window.location.search)
    const speakVal = params.get('speak')?.trim().toLowerCase()
    const voiceVal = params.get('voice')?.trim().toLowerCase()
    return {
      code: params.get('join')?.trim().toUpperCase() || undefined,
      sbUrl: params.get('sb')?.trim() || undefined,
      sbKey: params.get('sk')?.trim() || undefined,
      tab: params.get('tab')?.trim() || undefined,
      quickAdd: params.get('add')?.trim() || undefined,
      speakList: speakVal === '1' || speakVal === 'true',
      startVoice: voiceVal === '1' || voiceVal === 'true',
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

function isNetworkFailure(msg: string): boolean {
  return /fetch|network|offline|timeout|aborted|load failed|connection/i.test(msg)
}

export const SYNC_FETCH_TIMEOUT_MS = 6000

/**
 * Exponential backoff schedule for automatic background reconnect attempts when reception
 * is weak or flaky (4s -> 8s -> 15s -> 30s cap).
 */
export function computeReconnectDelayMs(attempt: number): number {
  const schedule = [4000, 8000, 15000, 30000]
  const idx = Math.max(0, Math.min(schedule.length - 1, Math.floor(attempt)))
  return schedule[idx]
}

/**
 * Wraps fetch with an AbortController timeout so flaky 1-bar supermarket LTE drops cleanly
 * into offline mode within <= 6s instead of hanging for 30-60s.
 */
export function createTimedFetch(
  timeoutMs = SYNC_FETCH_TIMEOUT_MS,
  baseFetch: typeof fetch = (...args) => globalThis.fetch(...args)
): typeof fetch {
  return async (input, init) => {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(new Error('Sync timeout')), timeoutMs)
    const callerSignal = init?.signal
    const onCallerAbort = () => controller.abort(callerSignal?.reason)

    if (callerSignal) {
      if (callerSignal.aborted) {
        clearTimeout(timer)
        controller.abort(callerSignal.reason)
      } else {
        callerSignal.addEventListener('abort', onCallerAbort, { once: true })
      }
    }

    try {
      return await baseFetch(input, { ...init, signal: controller.signal })
    } finally {
      clearTimeout(timer)
      if (callerSignal) {
        callerSignal.removeEventListener('abort', onCallerAbort)
      }
    }
  }
}

function isMissingRpcError(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false
  if (err.code === 'PGRST202' || err.code === '42883') return true
  return /could not find the function|function .* does not exist/i.test(err.message ?? '')
}

function isJoinPlaceholderState(state: AppState): boolean {
  return (
    state.updatedAt === '' &&
    state.shoppingItems.length === 0 &&
    state.plannedMeals.length === 0
  )
}

export class HouseholdSyncClient {
  private client: SupabaseClient | null = null
  private channel: RealtimeChannel | null = null
  private activeCode: string | null = null
  private pushTimer: ReturnType<typeof setTimeout> | null = null
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null
  private reconnectAttempt = 0
  private syncInFlight = false
  private needsResync = false
  private pushInFlight = false
  private queuedPush: { state: AppState; actorName: string } | null = null
  private lastPushedTimestamp = ''
  private cleanupListeners: (() => void) | null = null
  private disposed = false
  private pendingPush = false
  private getLocalStateRef: (() => AppState) | null = null
  private onMergedUpdateRef: ((merged: AppState) => void) | null = null
  private onStatusRef: ((status: SyncStatus, error?: string, pending?: boolean) => void) | null = null
  private readonly clientFactory?: (cfg: SupabaseConfig) => Promise<SupabaseClient>

  constructor(clientFactory?: (cfg: SupabaseConfig) => Promise<SupabaseClient>) {
    this.clientFactory = clientFactory
  }

  private notifyStatus(status: SyncStatus, error?: string): void {
    this.onStatusRef?.(status, error, this.pendingPush)
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer !== null) {
      globalThis.clearTimeout(this.reconnectTimer)
      this.reconnectTimer = null
    }
  }

  private scheduleReconnect(): void {
    if (this.disposed || !this.activeCode) return
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
    if (this.reconnectTimer !== null) return

    const delay = computeReconnectDelayMs(this.reconnectAttempt)
    this.reconnectAttempt = Math.min(this.reconnectAttempt + 1, 6)
    this.reconnectTimer = globalThis.setTimeout(() => {
      this.reconnectTimer = null
      if (this.disposed) return
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
      void this.syncNow()
    }, delay)
  }

  private ensureChannelSubscribed(): void {
    if (!this.client || !this.activeCode || this.channel || this.disposed) return
    const client = this.client
    const cleanCode = this.activeCode

    this.channel = client
      .channel(`speisekorb-sync-${cleanCode}`, {
        config: { broadcast: { self: false } },
      })
      .on('broadcast', { event: 'household_sync' }, (msg) => {
        if (this.disposed) return
        const ts = (msg?.payload as { updatedAt?: string } | undefined)?.updatedAt
        if (ts && ts === this.lastPushedTimestamp) return
        if (this.syncInFlight) {
          this.needsResync = true
          return
        }
        void this.syncNow()
      })
      .subscribe((status) => {
        if (this.disposed) return
        if (status === 'SUBSCRIBED') {
          this.reconnectAttempt = 0
          this.clearReconnectTimer()
          this.notifyStatus(this.pendingPush ? 'connecting' : 'synced')
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          if (this.channel && this.client) {
            void this.client.removeChannel(this.channel)
          }
          this.channel = null
          this.notifyStatus('offline')
          this.scheduleReconnect()
        }
      })
  }

  private async pullAndMerge(
    client: SupabaseClient,
    cleanCode: string,
    getLocalState: () => AppState,
    onMergedUpdate: (merged: AppState) => void
  ): Promise<boolean> {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      this.notifyStatus('offline')
      return false
    }

    let remoteRaw: unknown = null
    let pullError: string | null = null

    try {
      const rpcRes = await client.rpc('get_household_by_code', { p_code: cleanCode })
      if (!rpcRes.error && Array.isArray(rpcRes.data)) {
        remoteRaw = rpcRes.data[0]?.data ?? null
      } else if (isMissingRpcError(rpcRes.error)) {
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
      } else if (rpcRes.error) {
        pullError = rpcRes.error.message
      }
    } catch (err) {
      pullError = err instanceof Error ? err.message : 'Verbindungsfehler'
    }

    if (this.disposed) return false
    if (pullError) {
      if (isNetworkFailure(pullError)) {
        this.notifyStatus('offline')
        this.scheduleReconnect()
      } else {
        this.notifyStatus('error', pullError)
      }
      return false
    }

    this.reconnectAttempt = 0
    this.clearReconnectTimer()

    const remoteData = remoteRaw ? migrateAppState(remoteRaw) : null
    const localState = getLocalState()

    if (!remoteData) {
      // First device creating this household in the cloud -> stamp & seed it immediately
      const seeded = isJoinPlaceholderState(localState)
        ? {
            ...localState,
            updatedAt: new Date().toISOString(),
            household: {
              ...localState.household,
              name:
                localState.household.name === 'Haushalt wird geladen…'
                  ? 'Unser Haushalt'
                  : localState.household.name,
            },
          }
        : localState
      if (seeded !== localState) {
        onMergedUpdate(seeded)
      }
      this.schedulePush(seeded, 'Haushalt')
      return true
    }

    // Fresh phone joining an existing household (?join=CODE or joinHouseholdCode):
    // Adopt remote family state verbatim so demo defaults never overwrite the existing household!
    if (isJoinPlaceholderState(localState) && !this.pendingPush) {
      this.lastPushedTimestamp = remoteData.updatedAt
      onMergedUpdate(remoteData)
      return true
    }

    if (
      !this.pendingPush &&
      remoteData.updatedAt &&
      remoteData.updatedAt === this.lastPushedTimestamp
    ) {
      return true
    }

    const merged = mergeAppStates(localState, remoteData)
    const needsWriteBack = this.pendingPush || mergedDiffersFromRemote(merged, remoteData)
    const finalMerged = needsWriteBack
      ? { ...merged, updatedAt: new Date().toISOString() }
      : merged

    if (!needsWriteBack) {
      this.lastPushedTimestamp = finalMerged.updatedAt
    }
    onMergedUpdate(finalMerged)

    // Write back converged state if local had offline edits missing on remote!
    if (needsWriteBack) {
      this.schedulePush(finalMerged, 'Sync')
    }
    return true
  }

  async syncNow(): Promise<boolean> {
    if (this.disposed || !this.client || !this.activeCode || !this.getLocalStateRef || !this.onMergedUpdateRef) {
      return false
    }
    if (this.syncInFlight) {
      this.needsResync = true
      return false
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      this.notifyStatus('offline')
      return false
    }

    this.syncInFlight = true
    this.needsResync = false
    this.clearReconnectTimer()
    try {
      const ok = await this.pullAndMerge(
        this.client,
        this.activeCode,
        this.getLocalStateRef,
        this.onMergedUpdateRef
      )
      if (ok && !this.disposed) {
        this.ensureChannelSubscribed()
        if (!this.pendingPush) {
          this.notifyStatus('synced')
        }
      }
      return ok
    } finally {
      this.syncInFlight = false
      if (this.needsResync && !this.disposed) {
        this.needsResync = false
        void this.syncNow()
      }
    }
  }

  connect(
    code: string,
    getLocalState: () => AppState,
    onMergedUpdate: (merged: AppState) => void,
    onStatus: (status: SyncStatus, error?: string, pending?: boolean) => void
  ): void {
    this.disconnect()
    this.disposed = false
    this.reconnectAttempt = 0
    this.getLocalStateRef = getLocalState
    this.onMergedUpdateRef = onMergedUpdate
    this.onStatusRef = onStatus

    const cfg = getSupabaseConfig()
    if (!cfg) {
      this.notifyStatus('local')
      return
    }

    const cleanCode = code.trim().toUpperCase()
    if (cleanCode.length < 8) {
      this.notifyStatus('error', 'Haushalts-Code muss mindestens 8 Zeichen lang sein.')
      return
    }

    this.activeCode = cleanCode
    this.notifyStatus(
      typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'connecting'
    )

    const resolveClient = this.clientFactory
      ? this.clientFactory(cfg)
      : import('@supabase/supabase-js').then(({ createClient }) =>
          createClient(cfg.url, cfg.anonKey, {
            auth: { persistSession: false },
            global: { fetch: createTimedFetch(SYNC_FETCH_TIMEOUT_MS) },
          })
        )

    void resolveClient
      .then(async (client) => {
        if (this.disposed) return
        this.client = client

        // Attach wake/network listeners unconditionally so opening the app offline in a supermarket
        // automatically recovers & flushes offline check-offs the moment reception returns!
        if (typeof window !== 'undefined' && typeof document !== 'undefined') {
          const handleWake = () => {
            if (this.disposed || document.visibilityState === 'hidden') return
            this.reconnectAttempt = 0
            this.clearReconnectTimer()
            void this.syncNow()
          }
          const handleOffline = () => {
            if (this.disposed) return
            this.clearReconnectTimer()
            this.notifyStatus('offline')
          }
          window.addEventListener('online', handleWake)
          window.addEventListener('offline', handleOffline)
          document.addEventListener('visibilitychange', handleWake)
          this.cleanupListeners = () => {
            window.removeEventListener('online', handleWake)
            window.removeEventListener('offline', handleOffline)
            document.removeEventListener('visibilitychange', handleWake)
          }
        }

        // Initial pull + convergence write-back (if offline right now, stays ready for reconnect)
        const ok = await this.pullAndMerge(client, cleanCode, getLocalState, onMergedUpdate)
        if (!ok || this.disposed) return

        this.ensureChannelSubscribed()
        if (!this.pendingPush) {
          this.notifyStatus('synced')
        }
      })
      .catch((err) => {
        if (this.disposed) return
        const msg = err instanceof Error ? err.message : 'Verbindungsfehler'
        if (isNetworkFailure(msg)) {
          this.notifyStatus('offline', msg)
          this.scheduleReconnect()
        } else {
          this.notifyStatus('error', msg)
        }
      })
  }

  private async runPushLoop(): Promise<boolean> {
    if (this.pushInFlight || this.disposed) return false
    this.pushInFlight = true
    let lastSuccess = false

    try {
      while (this.queuedPush && !this.disposed) {
        if (!this.client || !this.activeCode || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
          this.pendingPush = true
          this.notifyStatus('offline')
          this.scheduleReconnect()
          lastSuccess = false
          return false
        }

        const { state, actorName } = this.queuedPush
        this.queuedPush = null
        const code = this.activeCode
        const client = this.client
        const actor = actorName || 'Haushalt'
        let pushFailed = false

        try {
          const rpcRes = await client.rpc('upsert_household_by_code', {
            p_code: code,
            p_data: state,
            p_updated_at: state.updatedAt,
            p_updated_by: actor,
          })

          pushFailed = Boolean(rpcRes.error)

          // Only hit legacy direct table fallback when the hardened RPC is genuinely absent (PGRST202)
          if (rpcRes.error && isMissingRpcError(rpcRes.error)) {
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
        } catch {
          pushFailed = true
        }

        if (this.disposed) return false

        if (!pushFailed) {
          this.reconnectAttempt = 0
          this.clearReconnectTimer()
          this.lastPushedTimestamp = state.updatedAt
          this.ensureChannelSubscribed()
          void this.channel?.send({
            type: 'broadcast',
            event: 'household_sync',
            payload: { updatedAt: state.updatedAt, actor },
          })
          lastSuccess = true
        } else {
          // Keep latest state queued for backoff reconnect retry (never tight-loop in finally!)
          if (!this.queuedPush) {
            this.queuedPush = { state, actorName: actor }
          }
          this.pendingPush = true
          this.notifyStatus('offline')
          this.scheduleReconnect()
          lastSuccess = false
          return false
        }
      }

      if (!this.disposed && this.pushTimer === null && !this.queuedPush) {
        this.pendingPush = false
        this.notifyStatus('synced')
      }
      return lastSuccess
    } finally {
      this.pushInFlight = false
      if (lastSuccess && this.queuedPush && !this.disposed && this.pushTimer === null) {
        if (typeof navigator === 'undefined' || navigator.onLine !== false) {
          void this.runPushLoop()
        }
      }
    }
  }

  schedulePush(
    state: AppState,
    actorName?: string,
    onStatus?: (status: SyncStatus, error?: string, pending?: boolean) => void
  ): void {
    if (onStatus) this.onStatusRef = onStatus
    if (!this.activeCode) return

    this.pendingPush = true
    this.queuedPush = { state, actorName: actorName ?? 'Haushalt' }
    if (this.pushTimer !== null) {
      globalThis.clearTimeout(this.pushTimer)
      this.pushTimer = null
    }

    if (!this.client || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
      this.notifyStatus('offline')
      this.scheduleReconnect()
      return
    }

    this.pushTimer = globalThis.setTimeout(() => {
      this.pushTimer = null
      void this.runPushLoop()
    }, 320)
  }

  /**
   * Immediately flushes the given state to Supabase (bypassing the 320ms debounce) —
   * used before dispatching Web Push pings or restoring a backup so peers always read fresh data.
   */
  async flushPushNow(
    state: AppState,
    actorName?: string,
    onStatus?: (status: SyncStatus, error?: string, pending?: boolean) => void
  ): Promise<boolean> {
    if (onStatus) this.onStatusRef = onStatus
    if (!this.activeCode || this.disposed) return false

    this.pendingPush = true
    this.queuedPush = { state, actorName: actorName ?? 'Haushalt' }
    if (this.pushTimer !== null) {
      globalThis.clearTimeout(this.pushTimer)
      this.pushTimer = null
    }

    if (!this.client || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
      this.notifyStatus('offline')
      this.scheduleReconnect()
      return false
    }

    return this.runPushLoop()
  }

  disconnect(): void {
    this.disposed = true
    this.pendingPush = false
    this.syncInFlight = false
    this.needsResync = false
    this.pushInFlight = false
    this.queuedPush = null
    this.reconnectAttempt = 0
    this.clearReconnectTimer()
    if (this.cleanupListeners) {
      this.cleanupListeners()
      this.cleanupListeners = null
    }
    if (this.pushTimer !== null) {
      globalThis.clearTimeout(this.pushTimer)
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
