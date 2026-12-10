import type { SupabaseClient } from '@supabase/supabase-js'
import { describe, expect, it } from 'vitest'
import { createInitialState, createJoiningState } from '../data/defaultState'
import { STARTER_RECIPES } from '../data/recipes'
import type { AppState } from '../types'
import { mergeAppStates } from '../utils/merge'
import { migrateAppState } from '../utils/migrate'
import {
  clearLocalSupabaseConfig,
  HouseholdSyncClient,
  loadTheme,
  saveLocalState,
  saveLocalSupabaseConfig,
  type SyncStatus,
} from '../utils/sync'

function installMemoryStorage(): {
  store: Map<string, string>
  restore: () => void
} {
  const prev = (globalThis as unknown as { localStorage?: Storage }).localStorage
  const store = new Map<string, string>()
  const mockStorage: Storage = {
    get length() {
      return store.size
    },
    clear() {
      store.clear()
    },
    getItem(key: string) {
      return store.has(key) ? (store.get(key) ?? null) : null
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null
    },
    removeItem(key: string) {
      store.delete(key)
    },
    setItem(key: string, value: string) {
      store.set(key, String(value))
    },
  }
  Object.defineProperty(globalThis, 'localStorage', {
    value: mockStorage,
    configurable: true,
    writable: true,
  })
  return {
    store,
    restore: () => {
      if (prev === undefined) {
        delete (globalThis as unknown as { localStorage?: Storage }).localStorage
      } else {
        Object.defineProperty(globalThis, 'localStorage', {
          value: prev,
          configurable: true,
          writable: true,
        })
      }
    },
  }
}

function flushMicrotasks(ticks = 6): Promise<void> {
  return new Promise((resolve) => {
    let remaining = ticks
    const step = () => {
      remaining -= 1
      if (remaining <= 0) resolve()
      else queueMicrotask(step)
    }
    queueMicrotask(step)
  })
}

function createMockSupabase(options: {
  onRpc: (fn: string, params: Record<string, unknown>) => Promise<{ data?: unknown; error: { code?: string; message: string } | null }>
  onLegacyFrom?: () => {
    select: () => { eq: () => { maybeSingle: () => Promise<{ data: unknown; error: { message: string } | null }> } }
    upsert: (row: unknown, opts?: unknown) => Promise<{ error: { message: string } | null }>
  }
}) {
  let broadcastHandler: ((msg: { payload?: { updatedAt?: string } }) => void) | null = null
  const broadcastsSent: unknown[] = []

  const channelObj = {
    on(_type: string, _filter: unknown, cb: (msg: { payload?: { updatedAt?: string } }) => void) {
      broadcastHandler = cb
      return channelObj
    },
    subscribe(cb?: (status: string) => void) {
      cb?.('SUBSCRIBED')
      return channelObj
    },
    async send(payload: unknown) {
      broadcastsSent.push(payload)
      return 'ok'
    },
  }

  const client = {
    rpc: (fn: string, params: Record<string, unknown>) => options.onRpc(fn, params),
    from: () =>
      options.onLegacyFrom
        ? options.onLegacyFrom()
        : {
            select: () => ({
              eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }),
            }),
            upsert: async () => ({ error: null }),
          },
    channel: () => channelObj,
    removeChannel: async () => 'ok',
  }

  return {
    client: client as unknown as SupabaseClient,
    broadcastsSent,
    emitBroadcast(updatedAt: string) {
      broadcastHandler?.({ payload: { updatedAt } })
    },
  }
}

describe('Welle 4 — Sync Engine, Quota Resilience, Theme & WebP Migration', () => {
  it('serializes pushes in order without overlapping overwrites and drains latest queued state', async () => {
    const { restore } = installMemoryStorage()
    saveLocalSupabaseConfig('https://example.supabase.co', 'anon-key-test')

    try {
      let localState = createInitialState('KORB-QUEUE-01')
      const pushedTimestamps: string[] = []
      let releaseFirstPush: (() => void) | null = null

      const mock = createMockSupabase({
        onRpc: async (fn, params) => {
          if (fn === 'get_household_by_code') {
            return { data: [{ data: localState }], error: null }
          }
          if (fn === 'upsert_household_by_code') {
            const ts = String(params.p_updated_at)
            pushedTimestamps.push(ts)
            if (pushedTimestamps.length === 1) {
              await new Promise<void>((resolve) => {
                releaseFirstPush = resolve
              })
            }
            return { data: null, error: null }
          }
          return { data: null, error: null }
        },
      })

      const sync = new HouseholdSyncClient(async () => mock.client)
      const statuses: SyncStatus[] = []
      sync.connect(
        'KORB-QUEUE-01',
        () => localState,
        (merged) => {
          localState = merged
        },
        (s) => statuses.push(s)
      )
      await flushMicrotasks()

      const s1: AppState = { ...localState, updatedAt: '2026-10-01T10:00:01.000Z' }
      const s2: AppState = { ...localState, updatedAt: '2026-10-01T10:00:02.000Z' }
      const s3: AppState = { ...localState, updatedAt: '2026-10-01T10:00:03.000Z' }

      // Start first push (blocks on releaseFirstPush)
      const p1 = sync.flushPushNow(s1, 'A')
      await flushMicrotasks()
      expect(pushedTimestamps).toEqual([s1.updatedAt])

      // Queue two newer edits while first push is in-flight -> s2 coalesces into s3, never overlapping!
      void sync.flushPushNow(s2, 'A')
      void sync.flushPushNow(s3, 'A')
      expect(pushedTimestamps).toEqual([s1.updatedAt])

      // Release first push -> loop drains latest queued s3 cleanly in strict order
      releaseFirstPush!()
      await p1
      await flushMicrotasks()

      expect(pushedTimestamps).toEqual([s1.updatedAt, s3.updatedAt])
      expect(statuses[statuses.length - 1]).toBe('synced')

      sync.disconnect()
    } finally {
      clearLocalSupabaseConfig()
      restore()
    }
  })

  it('only falls back to legacy table on PGRST202/42883 and never tight-loops on transient 500 errors', async () => {
    const { restore } = installMemoryStorage()
    saveLocalSupabaseConfig('https://example.supabase.co', 'anon-key-test')

    try {
      let localState = createInitialState('KORB-ERR-01')
      let legacyTableHits = 0
      let upsertCalls = 0
      let rpcErrorCode: string | undefined = '500'

      const mock = createMockSupabase({
        onRpc: async (fn) => {
          if (fn === 'get_household_by_code') {
            return { data: [{ data: localState }], error: null }
          }
          if (fn === 'upsert_household_by_code') {
            upsertCalls += 1
            return {
              data: null,
              error: { code: rpcErrorCode, message: 'Server error' },
            }
          }
          return { data: null, error: null }
        },
        onLegacyFrom: () => ({
          select: () => ({
            eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }),
          }),
          upsert: async () => {
            legacyTableHits += 1
            return { error: null }
          },
        }),
      })

      const sync = new HouseholdSyncClient(async () => mock.client)
      const statuses: SyncStatus[] = []
      sync.connect(
        'KORB-ERR-01',
        () => localState,
        (merged) => {
          localState = merged
        },
        (s) => statuses.push(s)
      )
      await flushMicrotasks()

      // Transient 500: must NOT hit legacy households table AND must NOT tight-loop retries
      const ok500 = await sync.flushPushNow(
        { ...localState, updatedAt: '2026-10-01T11:00:00.000Z' },
        'A'
      )
      await flushMicrotasks(10)
      expect(ok500).toBe(false)
      expect(legacyTableHits).toBe(0)
      expect(upsertCalls).toBe(1) // Proof: no infinite retry loop!
      expect(statuses[statuses.length - 1]).toBe('offline')

      // Missing hardened RPC (PGRST202): legitimately falls back to legacy households table
      rpcErrorCode = 'PGRST202'
      const okLegacy = await sync.flushPushNow(
        { ...localState, updatedAt: '2026-10-01T11:05:00.000Z' },
        'A'
      )
      expect(okLegacy).toBe(true)
      expect(legacyTableHits).toBe(1)

      sync.disconnect()
    } finally {
      clearLocalSupabaseConfig()
      restore()
    }
  })

  it('queues needsResync when a broadcast arrives mid-pull and adopts remote verbatim for join placeholders', async () => {
    const { restore } = installMemoryStorage()
    saveLocalSupabaseConfig('https://example.supabase.co', 'anon-key-test')

    try {
      const remoteV1 = createInitialState('KORB-JOIN-99')
      remoteV1.household.name = 'Familie Bergmann'
      remoteV1.updatedAt = '2026-10-02T08:00:00.000Z'

      const remoteV2: AppState = {
        ...remoteV1,
        household: { ...remoteV1.household, name: 'Familie Bergmann Updated' },
        updatedAt: '2026-10-02T08:01:00.000Z',
      }

      let localState = createJoiningState('KORB-JOIN-99')
      let pullCount = 0
      let releaseSecondPull: (() => void) | null = null

      const mock = createMockSupabase({
        onRpc: async (fn) => {
          if (fn === 'get_household_by_code') {
            pullCount += 1
            if (pullCount === 1) {
              return { data: [{ data: remoteV1 }], error: null }
            }
            if (pullCount === 2) {
              await new Promise<void>((resolve) => {
                releaseSecondPull = resolve
              })
              return { data: [{ data: remoteV1 }], error: null }
            }
            return { data: [{ data: remoteV2 }], error: null }
          }
          return { data: null, error: null }
        },
      })

      const sync = new HouseholdSyncClient(async () => mock.client)
      sync.connect(
        'KORB-JOIN-99',
        () => localState,
        (merged) => {
          localState = merged
        },
        () => {}
      )
      await flushMicrotasks()

      // Join placeholder adopted remote verbatim without overwriting family name
      expect(localState.household.name).toBe('Familie Bergmann')
      expect(pullCount).toBe(1)

      // Start pull #2 (blocks), emit broadcast mid-pull -> sets needsResync -> automatically triggers pull #3!
      const p2 = sync.syncNow()
      await flushMicrotasks()
      mock.emitBroadcast(remoteV2.updatedAt)
      releaseSecondPull!()
      await p2
      await flushMicrotasks(10)

      expect(pullCount).toBe(3)
      expect(localState.household.name).toBe('Familie Bergmann Updated')

      sync.disconnect()
    } finally {
      clearLocalSupabaseConfig()
      restore()
    }
  })

  it('strips oversized inline loyaltyCard & shoppingItem photos cleanly on localStorage quota overflow', () => {
    const prev = (globalThis as unknown as { localStorage?: Storage }).localStorage
    let attempts = 0
    let savedPayload = ''

    const quotaStorage: Storage = {
      length: 0,
      clear() {},
      getItem() {
        return null
      },
      key() {
        return null
      },
      removeItem() {},
      setItem(_key: string, val: string) {
        attempts += 1
        if (attempts === 1) {
          throw new Error('QuotaExceededError')
        }
        savedPayload = val
      },
    }

    Object.defineProperty(globalThis, 'localStorage', {
      value: quotaStorage,
      configurable: true,
      writable: true,
    })

    try {
      const state = createInitialState('KORB-QUOTA')
      const hugeDataUrl = `data:image/jpeg;base64,${'A'.repeat(110_000)}`
      state.loyaltyCards = [
        {
          id: 'card-1',
          name: 'REWE Bonus',
          cardNumber: '12345678',
          color: '#CC071E',
          emoji: '🔴',
          photo: hugeDataUrl,
          updatedAt: '2026-10-01T00:00:00.000Z',
        },
      ]
      state.shoppingItems = [
        {
          id: 'item-1',
          name: 'Milch',
          normalizedKey: 'milch',
          amount: 1,
          unit: 'l',
          category: 'dairy',
          store: 'supermarket',
          icon: '🥛',
          checked: false,
          sourceRecipes: [],
          sourceType: 'manual',
          isManual: true,
          updatedAt: '2026-10-01T00:00:00.000Z',
          photo: hugeDataUrl,
        },
      ]

      const saved = saveLocalState(state)
      expect(saved).toBe(true)
      expect(attempts).toBe(2)

      const parsed = JSON.parse(savedPayload) as AppState
      expect(parsed.loyaltyCards).toHaveLength(1)
      expect(parsed.loyaltyCards?.[0].cardNumber).toBe('12345678')
      expect(parsed.loyaltyCards?.[0].photo).toBeUndefined()
      expect(parsed.shoppingItems[0].photo).toBeUndefined()
    } finally {
      if (prev === undefined) {
        delete (globalThis as unknown as { localStorage?: Storage }).localStorage
      } else {
        Object.defineProperty(globalThis, 'localStorage', {
          value: prev,
          configurable: true,
          writable: true,
        })
      }
    }
  })

  it('migrates legacy starter .jpg paths to .webp and respects prefers-color-scheme in loadTheme', () => {
    // All starter recipes must use .webp (zero .jpg references remaining)
    const legacyJpgRecipes = STARTER_RECIPES.filter((r) => r.image?.endsWith('.jpg'))
    expect(legacyJpgRecipes).toHaveLength(0)

    // Existing saved phone states referencing ./images/pasta.jpg upgrade cleanly to .webp
    const legacy = createInitialState('KORB-WEBP')
    const raw = {
      ...legacy,
      recipes: legacy.recipes.map((r) =>
        r.id === 'spaghetti-bolognese' ? { ...r, image: './images/pasta.jpg', updatedAt: '2026-01-01T00:00:00.000Z' } : r
      ),
    }
    const migrated = migrateAppState(raw)
    expect(migrated?.recipes.find((r) => r.id === 'spaghetti-bolognese')?.image).toBe(
      './images/pasta.webp'
    )

    // loadTheme respects OS prefers-color-scheme: dark when nothing is stored
    const { restore } = installMemoryStorage()
    const prevWindow = (globalThis as unknown as { window?: unknown }).window
    Object.defineProperty(globalThis, 'window', {
      value: {
        matchMedia: (q: string) => ({ matches: q.includes('dark') }),
      },
      configurable: true,
      writable: true,
    })
    try {
      expect(loadTheme()).toBe('dark')
    } finally {
      if (prevWindow === undefined) {
        delete (globalThis as unknown as { window?: unknown }).window
      } else {
        Object.defineProperty(globalThis, 'window', {
          value: prevWindow,
          configurable: true,
          writable: true,
        })
      }
      restore()
    }
  })

  it('never lets untouched Person 1-4 or default household name overwrite real family names', () => {
    const freshBase = createInitialState('KORB-FAMILY')
    const fresh: AppState = {
      ...freshBase,
      updatedAt: '2026-12-10T12:00:00.000Z',
      household: {
        ...freshBase.household,
        name: 'Unser Haushalt',
        nameUpdatedAt: undefined,
        membersUpdatedAt: undefined,
      },
    }

    const family: AppState = {
      ...createInitialState('KORB-FAMILY'),
      updatedAt: '2026-12-09T12:00:00.000Z',
      household: {
        code: 'KORB-FAMILY',
        name: 'Familie Weber',
        members: [
          { id: 'm1', name: 'Papa', avatar: '🧑‍🍳', color: '#D8523A' },
          { id: 'm2', name: 'Mama', avatar: '🥗', color: '#2B7A54' },
          { id: 'm3', name: 'Tim', avatar: '🍝', color: '#C87B1A' },
          { id: 'm4', name: 'Lisa', avatar: '🥑', color: '#3A6684' },
        ],
        activeShopper: null,
        nameUpdatedAt: undefined,
        membersUpdatedAt: undefined,
      },
    }

    // Direction 1: Fresh phone (Person 1-4, newer updatedAt) merges with older v3.6 cloud state
    const mergedFromFresh = mergeAppStates(fresh, family)
    expect(mergedFromFresh.household.name).toBe('Familie Weber')
    expect(mergedFromFresh.household.members.map((m) => m.name)).toEqual([
      'Papa',
      'Mama',
      'Tim',
      'Lisa',
    ])

    // Direction 2: Family phone receives fresh phone push with newer updatedAt
    const mergedOntoFamily = mergeAppStates(family, fresh)
    expect(mergedOntoFamily.household.name).toBe('Familie Weber')
    expect(mergedOntoFamily.household.members.map((m) => m.name)).toEqual([
      'Papa',
      'Mama',
      'Tim',
      'Lisa',
    ])

    // Explicit rename with newer membersUpdatedAt / nameUpdatedAt propagates cleanly
    const renamed: AppState = {
      ...family,
      updatedAt: '2026-12-10T13:00:00.000Z',
      household: {
        ...family.household,
        name: 'Weber-Bande',
        nameUpdatedAt: '2026-12-10T13:00:00.000Z',
        membersUpdatedAt: '2026-12-10T13:00:00.000Z',
        members: family.household.members.map((m) =>
          m.id === 'm3' ? { ...m, name: 'Timo' } : m
        ),
      },
    }
    const mergedRename = mergeAppStates(family, renamed)
    expect(mergedRename.household.name).toBe('Weber-Bande')
    expect(mergedRename.household.members.map((m) => m.name)).toEqual([
      'Papa',
      'Mama',
      'Timo',
      'Lisa',
    ])
  })
})
