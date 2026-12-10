import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { SUPERMARKETS } from '../data/catalog'
import { createInitialState, createJoiningState } from '../data/defaultState'
import type {
  AppState,
  BasicBoardItem,
  BasicCollection,
  CategoryId,
  CustomShoppingList,
  LoyaltyCard,
  MealSlot,
  PlannerSettings,
  Recipe,
  ReminderSetting,
  ShoppingItem,
  StoreType,
  Unit,
} from '../types'
import { createId } from '../utils/id'
import { buildSyncedShoppingList, normalizeKey } from '../utils/ingredients'
import { restampBackupForCloud, restampRestoredSnapshot } from '../utils/merge'
import { parseBackupJson } from '../utils/migrate'
import {
  hasActiveWebPushSubscription,
  sendLocalNotification,
  syncExistingWebPushSubscription,
  triggerHouseholdWebPush,
} from '../utils/notifications'
import { parseQuickAddEntries } from '../utils/smartItemMeta'
import {
  getJoinParamsFromUrl,
  HouseholdSyncClient,
  loadCurrentMemberId,
  loadGeminiApiKey,
  loadLocalState,
  loadTheme,
  saveCurrentMemberId,
  saveGeminiApiKey,
  saveLocalState,
  saveLocalSupabaseConfig,
  saveTheme,
  type SyncStatus,
} from '../utils/sync'
import { createSamplePurchaseHistory } from '../utils/tracker'
import { getIsoWeekKey, resolveMealWeekKey } from '../utils/weekCalendar'
import { updatePantryWithTimestamps } from './pantryHelpers'
import {
  applyAddShoppingItem,
  applyAutoFillWeek,
  applyCancelShopping,
  applyCompleteShopping,
  applyDeleteRecipe,
  applyLoadWeekTemplate,
  applyMovePlannedMeal,
  applyQuickPlanNewDish,
  applyReceiptScanToState,
  applyRemovePlannedMeal,
  applySavePlanFromDetail,
  applySaveWeekTemplate,
  applyToggleMealCooked,
  applyUpdateRecipeFamilyNote,
  applyUpdateShoppingItem,
  createQuickRecipe,
  type ReceiptScanCommitPayload,
  type SavePlanPayload,
} from './stateActions'

const MEMBER_COLORS = ['#D8523A', '#2B7A54', '#C87B1A', '#3A6684', '#7E5742', '#52796F']

export interface ToastState {
  message: string
  canUndo?: boolean
}

export function useSpeisekorbStore() {
  const [state, setState] = useState<AppState>(() => {
    const urlParams = getJoinParamsFromUrl()
    if (urlParams.sbUrl && urlParams.sbKey && /^https:\/\//i.test(urlParams.sbUrl)) {
      saveLocalSupabaseConfig(urlParams.sbUrl, urlParams.sbKey)
    }

    const saved = loadLocalState()
    let base: AppState
    if (saved) {
      if (urlParams.code && urlParams.code !== saved.household.code) {
        saveGeminiApiKey('')
        base = createJoiningState(urlParams.code)
      } else {
        base = saved
      }
    } else if (urlParams.code) {
      base = createJoiningState(urlParams.code)
    } else {
      base = createInitialState()
    }

    // Siri / iOS Kurzbefehle URL-Shortcut: ?add=Milch,2x Eier
    if (urlParams.quickAdd) {
      const entries = parseQuickAddEntries(urlParams.quickAdd)
      if (entries.length > 0) {
        const now = new Date().toISOString()
        const memberId = loadCurrentMemberId() || 'm1'
        const actor =
          base.household.members.find((m) => m.id === memberId)?.name ||
          base.household.members[0]?.name ||
          'Person 1'
        let next = base
        for (const entry of entries) {
          next = applyAddShoppingItem(
            next,
            {
              name: entry.name,
              amount: entry.explicitAmount,
              unit: entry.explicitUnit,
              specification: entry.specification,
              sourceType: 'staple',
            },
            actor,
            now
          ).nextState
        }
        return { ...next, updatedAt: now }
      }
    }

    return base
  })

  const [currentMemberId, setCurrentMemberId] = useState<string>(
    () => loadCurrentMemberId() || 'm1'
  )
  const [theme, setTheme] = useState<'light' | 'dark'>(() => loadTheme())
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('local')
  const [syncError, setSyncError] = useState<string | null>(null)
  const [hasPendingSync, setHasPendingSync] = useState(false)
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine !== false
  )
  const [syncVersion, setSyncVersion] = useState(0)
  const [toast, setToast] = useState<ToastState | null>(() => {
    const params = getJoinParamsFromUrl()
    if (params.quickAdd) {
      const count = parseQuickAddEntries(params.quickAdd).length
      if (count > 0) {
        return {
          message:
            count === 1
              ? `„${parseQuickAddEntries(params.quickAdd)[0].name}“ auf die Liste gesetzt!`
              : `${count} Artikel per Kurzbefehl ergänzt!`,
        }
      }
    }
    return params.code ? { message: `Haushalt ${params.code} wird verbunden…` } : null
  })

  const stateRef = useRef(state)
  const undoSnapshotRef = useRef<AppState | null>(null)
  const syncClientRef = useRef<HouseholdSyncClient | null>(null)
  const toastTimerRef = useRef<number | null>(null)
  const hasRemoteHydratedRef = useRef(false)
  const quotaWarnedRef = useRef(false)

  useEffect(() => {
    stateRef.current = state
    const ok = saveLocalState(state)
    if (!ok && !quotaWarnedRef.current) {
      quotaWarnedRef.current = true
      setToast({
        message: 'Lokaler Speicher voll — bitte große Produkt- oder Kartenfotos verkleinern.',
      })
    } else if (ok) {
      quotaWarnedRef.current = false
    }
  }, [state])

  useEffect(() => {
    if (typeof window === 'undefined') return
    const onOnline = () => setIsOnline(true)
    const onOffline = () => setIsOnline(false)
    window.addEventListener('online', onOnline)
    window.addEventListener('offline', onOffline)
    return () => {
      window.removeEventListener('online', onOnline)
      window.removeEventListener('offline', onOffline)
    }
  }, [])

  useEffect(() => {
    if (typeof navigator === 'undefined') return
    const storage = navigator.storage
    if (storage && typeof storage.persist === 'function') {
      void storage.persist().catch(() => {
        // Best-effort hint so mobile browsers keep PWA localStorage longer
      })
    }
  }, [])

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme)
    document.documentElement.style.colorScheme = theme
    const hex = theme === 'dark' ? '#171513' : '#FAF8F4'
    document
      .querySelectorAll('meta[name="theme-color"]')
      .forEach((el) => el.setAttribute('content', hex))
    saveTheme(theme)
  }, [theme])

  // Clean invite/share/quick-add/voice query params after initial read without cascading state renders
  useEffect(() => {
    const params = getJoinParamsFromUrl()
    if (
      params.code ||
      params.sbUrl ||
      params.sbKey ||
      params.tab ||
      params.quickAdd ||
      params.speakList ||
      params.startVoice ||
      params.shareUrl ||
      params.shareText ||
      params.shareTitle
    ) {
      const clean = new URL(window.location.href)
      clean.search = ''
      window.history.replaceState({}, '', clean.toString())
    }
    if (params.code || params.quickAdd) {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current)
      toastTimerRef.current = window.setTimeout(() => setToast(null), 3200)
    }
  }, [])

  const currentMember = useMemo(() => {
    return (
      state.household.members.find((m) => m.id === currentMemberId) ||
      state.household.members[0] || {
        id: 'm1',
        name: 'Person 1',
        avatar: '🧑‍🍳',
        color: '#D8523A',
      }
    )
  }, [state.household.members, currentMemberId])

  const currentMemberNameRef = useRef(currentMember.name)
  const lastNotifiedShopperRef = useRef<string | null>(
    state.household.activeShopper?.startedAt ?? null
  )
  const lastNotifiedPingRef = useRef<string | null>(state.household.latestPing?.id ?? null)

  useEffect(() => {
    currentMemberNameRef.current = currentMember.name
  }, [currentMember.name])

  // Keep an already-existing Web Push subscription linked to the active household & member name
  // (never calls pushManager.subscribe outside a click gesture, which iOS Safari blocks)
  useEffect(() => {
    if (typeof window === 'undefined' || !('Notification' in window)) return
    if (Notification.permission !== 'granted') return
    void syncExistingWebPushSubscription(state.household.code, currentMember.name)
  }, [state.household.code, currentMember.name])

  const showToast = useCallback((message: string, canUndo = false) => {
    setToast({ message, canUndo })
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current)
    toastTimerRef.current = window.setTimeout(() => setToast(null), canUndo ? 3200 : 2400)
  }, [])

  const handleSyncStatus = useCallback(
    (status: SyncStatus, error?: string, pending?: boolean) => {
      setSyncStatus(status)
      setSyncError(error ?? null)
      if (pending !== undefined) setHasPendingSync(pending)
    },
    []
  )

  // Hardened RPC + Broadcast Realtime sync
  useEffect(() => {
    hasRemoteHydratedRef.current = false
    const client = new HouseholdSyncClient()
    syncClientRef.current = client
    client.connect(
      state.household.code,
      () => stateRef.current,
      (merged) => {
        const prev = stateRef.current
        const shopper = merged.household.activeShopper
        let showedBannerToast = false
        const shouldMirrorLocalNotif =
          !hasActiveWebPushSubscription() &&
          (typeof document === 'undefined' || document.visibilityState === 'hidden')

        if (
          shopper &&
          shopper.startedAt !== lastNotifiedShopperRef.current &&
          shopper.memberName !== currentMemberNameRef.current
        ) {
          lastNotifiedShopperRef.current = shopper.startedAt
          const ageMs = Date.now() - new Date(shopper.startedAt).getTime()
          // Tolerate up to 60s of clock skew across family phones
          if (ageMs >= -60_000 && ageMs < 25 * 60 * 1000) {
            const storeLabel = SUPERMARKETS[shopper.store]?.label ?? 'Supermarkt'
            const openCount = merged.shoppingItems.filter(
              (i) => !i.deletedAt && !i.checked && !i.listId
            ).length
            if (shouldMirrorLocalNotif) {
              sendLocalNotification(
                `🛒 ${shopper.memberName} geht zu ${storeLabel}`,
                openCount > 0
                  ? `${openCount} Artikel offen — braucht noch jemand was?`
                  : 'Braucht noch jemand etwas? Schnell in Speisekorb ergänzen!',
                { tag: 'speisekorb-shopper', url: './?tab=shopping' }
              )
            }
            showToast(`🛒 ${shopper.memberName} geht gerade zu ${storeLabel}!`)
            showedBannerToast = true
          }
        } else if (!shopper) {
          lastNotifiedShopperRef.current = null
        }

        // Bring!-style family quick ping alert
        const ping = merged.household.latestPing
        if (
          ping &&
          ping.id !== lastNotifiedPingRef.current &&
          ping.memberName !== currentMemberNameRef.current
        ) {
          lastNotifiedPingRef.current = ping.id
          const ageMs = Date.now() - new Date(ping.sentAt).getTime()
          if (ageMs >= -60_000 && ageMs < 25 * 60 * 1000) {
            if (shouldMirrorLocalNotif) {
              sendLocalNotification(`💬 ${ping.memberName}`, ping.message, {
                tag: `speisekorb-ping-${ping.id}`,
                url: './?tab=shopping',
              })
            }
            if (!showedBannerToast) {
              showToast(`💬 ${ping.memberName}: ${ping.message}`)
              showedBannerToast = true
            }
          }
        }

        // Live partner shopping activity toast (skip initial connect sync)
        if (hasRemoteHydratedRef.current && !showedBannerToast) {
          const prevOpenById = new Map(
            prev.shoppingItems.filter((i) => !i.deletedAt && !i.checked).map((i) => [i.id, i])
          )
          const newlyAdded = merged.shoppingItems.filter(
            (i) =>
              !i.deletedAt &&
              !i.checked &&
              !prevOpenById.has(i.id) &&
              i.addedBy &&
              i.addedBy !== currentMemberNameRef.current
          )
          const newlyChecked = merged.shoppingItems.filter(
            (i) => !i.deletedAt && i.checked && prevOpenById.has(i.id)
          )
          if (newlyAdded.length === 1) {
            showToast(`${newlyAdded[0].addedBy} hat „${newlyAdded[0].name}“ ergänzt`)
          } else if (newlyAdded.length > 1) {
            showToast(`${newlyAdded[0].addedBy} hat ${newlyAdded.length} Artikel ergänzt`)
          } else if (newlyChecked.length === 1) {
            showToast(`✓ „${newlyChecked[0].name}“ wurde abgehakt`)
          } else if (newlyChecked.length > 1) {
            showToast(`✓ ${newlyChecked.length} Artikel wurden abgehakt`)
          }
        }
        hasRemoteHydratedRef.current = true

        stateRef.current = merged
        setState(merged)
      },
      handleSyncStatus
    )
    return () => {
      client.disconnect()
      syncClientRef.current = null
    }
  }, [state.household.code, syncVersion, showToast, handleSyncStatus])

  const commit = useCallback(
    (updater: (prev: AppState) => AppState, opts?: { undoable?: boolean }): AppState => {
      const prev = stateRef.current
      if (opts?.undoable) {
        undoSnapshotRef.current = prev
      }
      const next: AppState = {
        ...updater(prev),
        updatedAt: new Date().toISOString(),
      }
      stateRef.current = next
      setState(next)
      syncClientRef.current?.schedulePush(next, currentMember.name, handleSyncStatus)
      return next
    },
    [currentMember.name, handleSyncStatus]
  )

  const handleUndo = useCallback(() => {
    const snap = undoSnapshotRef.current
    if (!snap) return
    undoSnapshotRef.current = null
    const restored = restampRestoredSnapshot(stateRef.current, snap, new Date().toISOString())
    stateRef.current = restored
    setState(restored)
    syncClientRef.current?.schedulePush(restored, currentMember.name, handleSyncStatus)
    setToast({ message: 'Rückgängig gemacht' })
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current)
    toastTimerRef.current = window.setTimeout(() => setToast(null), 1800)
  }, [currentMember.name, handleSyncStatus])

  // Live filtered arrays (excluding CRDT delete tombstones)
  const liveRecipes = useMemo(
    () => state.recipes.filter((r) => !r.deletedAt),
    [state.recipes]
  )
  const livePlannedMeals = useMemo(
    () => state.plannedMeals.filter((m) => !m.deletedAt),
    [state.plannedMeals]
  )
  const liveShoppingItems = useMemo(
    () => state.shoppingItems.filter((i) => !i.deletedAt),
    [state.shoppingItems]
  )
  const liveWeeklyBasics = useMemo(
    () => state.weeklyBasics.filter((b) => !b.deletedAt),
    [state.weeklyBasics]
  )
  const liveBasicCollections = useMemo(
    () => state.basicCollections.filter((c) => !c.deletedAt),
    [state.basicCollections]
  )
  const liveWeekTemplates = useMemo(
    () => (state.weekTemplates ?? []).filter((t) => !t.deletedAt),
    [state.weekTemplates]
  )
  const liveCustomItems = useMemo(
    () => (state.customItems ?? []).filter((c) => !c.deletedAt),
    [state.customItems]
  )
  const liveCustomLists = useMemo(
    () => (state.customLists ?? []).filter((l) => !l.deletedAt),
    [state.customLists]
  )
  const liveLoyaltyCards = useMemo(
    () => (state.loyaltyCards ?? []).filter((c) => !c.deletedAt),
    [state.loyaltyCards]
  )

  // --- Dish & Week Actions ---
  const savePlanFromDetail = useCallback(
    (payload: SavePlanPayload) => {
      commit((prev) => applySavePlanFromDetail(prev, payload, currentMember.name), {
        undoable: true,
      })
      showToast('Eingeplant', true)
    },
    [commit, currentMember.name, showToast]
  )

  const changePlannedServings = useCallback(
    (mealId: string, servings: number) => {
      const now = new Date().toISOString()
      commit((prev) => {
        const plannedMeals = prev.plannedMeals.map((m) =>
          m.id === mealId ? { ...m, servings, updatedAt: now } : m
        )
        const shoppingItems = buildSyncedShoppingList(
          plannedMeals,
          prev.recipes,
          prev.pantry,
          prev.shoppingItems,
          prev.dismissedAutoKeys,
          {
            planLayout: prev.settings.planLayout,
            includeNextWeekInShopping: prev.settings.includeNextWeekInShopping,
          }
        )
        return { ...prev, plannedMeals, shoppingItems }
      })
    },
    [commit]
  )

  const movePlannedMeal = useCallback(
    (mealId: string, target: { dayIndex: number; slot?: MealSlot; weekKey?: string }) => {
      commit((prev) => applyMovePlannedMeal(prev, mealId, target), { undoable: true })
      showToast('Verschoben', true)
    },
    [commit, showToast]
  )

  const toggleMealCooked = useCallback(
    (mealId: string) => {
      const wasCooked = Boolean(
        stateRef.current.plannedMeals.find((m) => m.id === mealId)?.cooked
      )
      commit((prev) => applyToggleMealCooked(prev, mealId), { undoable: true })
      showToast(wasCooked ? 'Wieder im Plan' : 'Als gekocht abgehakt', true)
    },
    [commit, showToast]
  )

  const removePlannedMeal = useCallback(
    (mealId: string) => {
      commit((prev) => applyRemovePlannedMeal(prev, mealId), { undoable: true })
      showToast('Aus Plan entfernt', true)
    },
    [commit, showToast]
  )

  const autoFillWeek = useCallback(
    (weekKey?: string) => {
      commit((prev) => applyAutoFillWeek(prev, currentMember.name, undefined, weekKey), {
        undoable: true,
      })
      showToast('Woche vorgeschlagen', true)
    },
    [commit, currentMember.name, showToast]
  )

  const clearWeek = useCallback(
    (weekKey?: string) => {
      const now = new Date().toISOString()
      const currentWeekKey = getIsoWeekKey()
      commit(
        (prev) => {
          const plannedMeals = prev.plannedMeals.map((m) => {
            if (m.deletedAt) return m
            if (
              prev.settings.planLayout === 'days' &&
              weekKey &&
              resolveMealWeekKey(m, currentWeekKey) !== weekKey
            ) {
              return m
            }
            return { ...m, deletedAt: now, updatedAt: now }
          })
          const shoppingItems = buildSyncedShoppingList(
            plannedMeals,
            prev.recipes,
            prev.pantry,
            prev.shoppingItems,
            [],
            {
              planLayout: prev.settings.planLayout,
              includeNextWeekInShopping: prev.settings.includeNextWeekInShopping,
            }
          )
          return { ...prev, plannedMeals, shoppingItems, dismissedAutoKeys: [] }
        },
        { undoable: true }
      )
      showToast('Wochenplan geleert', true)
    },
    [commit, showToast]
  )

  const saveWeekTemplate = useCallback(
    (name: string, emoji = '📋', weekKey?: string) => {
      if (!name.trim()) return
      commit((prev) => applySaveWeekTemplate(prev, name, emoji, undefined, weekKey))
      showToast(`Wochenvorlage „${name.trim()}“ gespeichert!`)
    },
    [commit, showToast]
  )

  const loadWeekTemplate = useCallback(
    (templateId: string, weekKey?: string) => {
      const found = (stateRef.current.weekTemplates ?? []).find((t) => t.id === templateId)
      commit(
        (prev) => applyLoadWeekTemplate(prev, templateId, currentMember.name, undefined, weekKey),
        { undoable: true }
      )
      if (found) showToast(`Vorlage „${found.name}“ geladen!`, true)
    },
    [commit, currentMember.name, showToast]
  )

  const deleteWeekTemplate = useCallback(
    (templateId: string) => {
      const now = new Date().toISOString()
      commit(
        (prev) => ({
          ...prev,
          weekTemplates: (prev.weekTemplates ?? []).map((t) =>
            t.id === templateId ? { ...t, deletedAt: now, updatedAt: now } : t
          ),
        }),
        { undoable: true }
      )
      showToast('Wochenvorlage entfernt', true)
    },
    [commit, showToast]
  )

  const toggleVote = useCallback(
    (recipeId: string) => {
      const now = new Date().toISOString()
      commit((prev) => {
        const current = prev.votes[recipeId] ?? []
        const hasVoted = current.includes(currentMember.id)
        const nextVotes = hasVoted
          ? current.filter((id) => id !== currentMember.id)
          : [...current, currentMember.id]
        const nextVotesMap = { ...prev.votes }
        if (nextVotes.length > 0) {
          nextVotesMap[recipeId] = nextVotes
        } else {
          delete nextVotesMap[recipeId]
        }
        return {
          ...prev,
          votes: nextVotesMap,
          votesUpdatedAt: { ...(prev.votesUpdatedAt ?? {}), [recipeId]: now },
        }
      })
    },
    [commit, currentMember.id]
  )

  const toggleFavorite = useCallback(
    (recipeId: string) => {
      const now = new Date().toISOString()
      commit((prev) => ({
        ...prev,
        recipes: prev.recipes.map((r) =>
          r.id === recipeId ? { ...r, favorite: !r.favorite, updatedAt: now } : r
        ),
      }))
    },
    [commit]
  )

  const saveRecipe = useCallback(
    (recipe: Recipe, options?: { silent?: boolean }) => {
      const now = new Date().toISOString()
      const stamped: Recipe = { ...recipe, deletedAt: undefined, updatedAt: now }
      commit((prev) => {
        const exists = prev.recipes.some((r) => r.id === recipe.id)
        const recipes = exists
          ? prev.recipes.map((r) => (r.id === recipe.id ? stamped : r))
          : [stamped, ...prev.recipes]
        const shoppingItems = buildSyncedShoppingList(
          prev.plannedMeals,
          recipes,
          prev.pantry,
          prev.shoppingItems,
          prev.dismissedAutoKeys,
          {
            planLayout: prev.settings.planLayout,
            includeNextWeekInShopping: prev.settings.includeNextWeekInShopping,
          }
        )
        return { ...prev, recipes, shoppingItems }
      })
      if (!options?.silent) {
        showToast(`„${recipe.title}“ gespeichert!`)
      }
    },
    [commit, showToast]
  )

  const createQuickDish = useCallback(
    (title: string): Recipe | null => {
      const clean = title.trim()
      if (!clean) return null
      const existing = stateRef.current.recipes.find(
        (r) => !r.deletedAt && r.title.trim().toLowerCase() === clean.toLowerCase()
      )
      if (existing) {
        showToast(`„${existing.title}“ gibt es schon`)
        return existing
      }
      const recipe = createQuickRecipe(clean, stateRef.current.settings.peopleCount)
      saveRecipe(recipe)
      return recipe
    },
    [saveRecipe, showToast]
  )

  const quickPlanNewDish = useCallback(
    (title: string, target: { dayIndex: number; slot?: MealSlot; weekKey?: string }) => {
      const clean = title.trim()
      if (!clean) return
      commit((prev) => applyQuickPlanNewDish(prev, clean, target, currentMember.name), {
        undoable: true,
      })
      showToast(`„${clean}“ eingeplant`, true)
    },
    [commit, currentMember.name, showToast]
  )

  const markRecipeCooked = useCallback(
    (recipeId: string) => {
      const now = new Date().toISOString()
      commit((prev) => ({
        ...prev,
        recipes: prev.recipes.map((r) =>
          r.id === recipeId
            ? {
                ...r,
                cookedCount: (r.cookedCount ?? 0) + 1,
                lastCookedAt: now,
                updatedAt: now,
              }
            : r
        ),
      }))
      showToast('Guten Appetit! Als gekocht gezählt 🍽️')
    },
    [commit, showToast]
  )

  const deleteRecipe = useCallback(
    (recipeId: string) => {
      commit((prev) => applyDeleteRecipe(prev, recipeId), { undoable: true })
      showToast('Gericht gelöscht', true)
    },
    [commit, showToast]
  )

  const updateSettings = useCallback(
    (patch: Partial<PlannerSettings>) => {
      const now = new Date().toISOString()
      commit((prev) => {
        const nextSettings = { ...prev.settings, ...patch }
        const shouldResyncShopping =
          patch.planLayout !== undefined || patch.includeNextWeekInShopping !== undefined
        const shoppingItems = shouldResyncShopping
          ? buildSyncedShoppingList(
              prev.plannedMeals,
              prev.recipes,
              prev.pantry,
              prev.shoppingItems,
              prev.dismissedAutoKeys,
              {
                planLayout: nextSettings.planLayout,
                includeNextWeekInShopping: nextSettings.includeNextWeekInShopping,
              }
            )
          : prev.shoppingItems
        return {
          ...prev,
          settings: nextSettings,
          settingsUpdatedAt: now,
          shoppingItems,
        }
      })
    },
    [commit]
  )

  const applyPeopleToAll = useCallback(
    (count: number) => {
      const now = new Date().toISOString()
      commit((prev) => {
        const plannedMeals = prev.plannedMeals.map((m) =>
          m.deletedAt || m.cooked ? m : { ...m, servings: count, updatedAt: now }
        )
        const shoppingItems = buildSyncedShoppingList(
          plannedMeals,
          prev.recipes,
          prev.pantry,
          prev.shoppingItems,
          prev.dismissedAutoKeys,
          {
            planLayout: prev.settings.planLayout,
            includeNextWeekInShopping: prev.settings.includeNextWeekInShopping,
          }
        )
        return { ...prev, plannedMeals, shoppingItems }
      })
      showToast(`Alle offenen Gerichte auf ${count} Pers. gestellt`)
    },
    [commit, showToast]
  )

  // --- Pantry (Gewürzregal & Kühlschrank mit Einzel-Timestamps) ---
  const toggleDryStaple = useCallback(
    (name: string) => {
      const key = normalizeKey(name)
      if (!key) return
      const now = new Date().toISOString()
      commit((prev) => {
        const exists = prev.pantry.dryStapleKeys.includes(key)
        const pantry = updatePantryWithTimestamps(
          prev.pantry,
          exists ? { removeDry: [key] } : { addDry: [key] },
          now
        )
        const shoppingItems = buildSyncedShoppingList(
          prev.plannedMeals,
          prev.recipes,
          pantry,
          prev.shoppingItems,
          prev.dismissedAutoKeys,
          {
            planLayout: prev.settings.planLayout,
            includeNextWeekInShopping: prev.settings.includeNextWeekInShopping,
          }
        )
        return { ...prev, pantry, shoppingItems }
      })
    },
    [commit]
  )

  const toggleFridgeItem = useCallback(
    (name: string) => {
      const key = normalizeKey(name)
      if (!key) return
      const now = new Date().toISOString()
      commit((prev) => {
        const exists = prev.pantry.fridgeKeys.includes(key)
        const pantry = updatePantryWithTimestamps(
          prev.pantry,
          exists ? { removeFridge: [key] } : { addFridge: [key] },
          now
        )
        const shoppingItems = buildSyncedShoppingList(
          prev.plannedMeals,
          prev.recipes,
          pantry,
          prev.shoppingItems,
          prev.dismissedAutoKeys,
          {
            planLayout: prev.settings.planLayout,
            includeNextWeekInShopping: prev.settings.includeNextWeekInShopping,
          }
        )
        return { ...prev, pantry, shoppingItems }
      })
    },
    [commit]
  )

  const addFridgeItemsBulk = useCallback(
    (names: string[]) => {
      const now = new Date().toISOString()
      const keys = names.map(normalizeKey).filter(Boolean)
      if (keys.length === 0) return
      commit((prev) => {
        const pantry = updatePantryWithTimestamps(prev.pantry, { addFridge: keys }, now)
        const shoppingItems = buildSyncedShoppingList(
          prev.plannedMeals,
          prev.recipes,
          pantry,
          prev.shoppingItems,
          prev.dismissedAutoKeys,
          {
            planLayout: prev.settings.planLayout,
            includeNextWeekInShopping: prev.settings.includeNextWeekInShopping,
          }
        )
        return { ...prev, pantry, shoppingItems }
      })
    },
    [commit]
  )

  const addPantryItemsBulk = useCallback(
    (payload: { fridge?: string[]; dry?: string[] }) => {
      const now = new Date().toISOString()
      const addFridge = (payload.fridge ?? []).map(normalizeKey).filter(Boolean)
      const addDry = (payload.dry ?? []).map(normalizeKey).filter(Boolean)
      if (addFridge.length === 0 && addDry.length === 0) return
      commit(
        (prev) => {
          const pantry = updatePantryWithTimestamps(prev.pantry, { addFridge, addDry }, now)
          const shoppingItems = buildSyncedShoppingList(
            prev.plannedMeals,
            prev.recipes,
            pantry,
            prev.shoppingItems,
            prev.dismissedAutoKeys,
            {
              planLayout: prev.settings.planLayout,
              includeNextWeekInShopping: prev.settings.includeNextWeekInShopping,
            }
          )
          return { ...prev, pantry, shoppingItems }
        },
        { undoable: true }
      )
      const total = addFridge.length + addDry.length
      showToast(
        `${total} ${total === 1 ? 'Zutat' : 'Zutaten'} in den Vorrat übernommen`,
        true
      )
    },
    [commit, showToast]
  )

  // --- Shopping List Actions ---
  const addShoppingItem = useCallback(
    (payload: {
      name: string
      amount?: number
      unit?: Unit
      specification?: string
      urgency?: ShoppingItem['urgency']
      photo?: string
      listId?: string
      category?: CategoryId
      store?: StoreType
      icon?: string
      sourceType?: 'staple' | 'manual' | 'recipe'
    }) => {
      const cleanName = payload.name.trim()
      if (!cleanName) return
      let alreadyOnListNotice = false
      commit((prev) => {
        const res = applyAddShoppingItem(prev, payload, currentMember.name)
        alreadyOnListNotice = res.alreadyOnListNotice
        return res.nextState
      })
      if (alreadyOnListNotice) {
        showToast(`${cleanName} ist schon auf der Liste`)
      }
    },
    [commit, currentMember.name, showToast]
  )

  const addShoppingItemsBulk = useCallback(
    (names: string[], sourceType: 'staple' | 'manual' | 'recipe' = 'recipe') => {
      const cleanNames = names.map((n) => n.trim()).filter(Boolean)
      if (cleanNames.length === 0) return
      const now = new Date().toISOString()
      commit(
        (prev) => {
          let next = prev
          for (const name of cleanNames) {
            next = applyAddShoppingItem(next, { name, sourceType }, currentMember.name, now).nextState
          }
          return next
        },
        { undoable: true }
      )
      showToast(`${cleanNames.length} Zutaten auf der Liste`, true)
    },
    [commit, currentMember.name, showToast]
  )

  const markEmptyAndBuy = useCallback(
    (name: string, from: 'dry' | 'fridge') => {
      const key = normalizeKey(name)
      const now = new Date().toISOString()
      commit(
        (prev) => {
          const withoutPantry: AppState = {
            ...prev,
            pantry: updatePantryWithTimestamps(
              prev.pantry,
              from === 'dry' ? { removeDry: [key] } : { removeFridge: [key] },
              now
            ),
          }
          return applyAddShoppingItem(
            withoutPantry,
            { name, sourceType: 'staple' },
            currentMember.name,
            now
          ).nextState
        },
        { undoable: true }
      )
      showToast(`${name} auf der Liste`, true)
    },
    [commit, currentMember.name, showToast]
  )

  const toggleShoppingItem = useCallback(
    (itemId: string) => {
      const now = new Date().toISOString()
      commit((prev) => ({
        ...prev,
        shoppingItems: prev.shoppingItems.map((i) =>
          i.id === itemId
            ? {
                ...i,
                checked: !i.checked,
                checkedAt: !i.checked ? now : undefined,
                updatedAt: now,
              }
            : i
        ),
      }))
    },
    [commit]
  )

  const updateShoppingItem = useCallback(
    (itemId: string, patch: Partial<ShoppingItem>) => {
      commit((prev) => applyUpdateShoppingItem(prev, itemId, patch))
    },
    [commit]
  )

  const deleteCustomItem = useCallback(
    (customId: string) => {
      const now = new Date().toISOString()
      commit(
        (prev) => ({
          ...prev,
          customItems: (prev.customItems ?? []).map((c) =>
            c.id === customId ? { ...c, deletedAt: now, updatedAt: now } : c
          ),
        }),
        { undoable: true }
      )
      showToast('Aus eigenen Sachen entfernt', true)
    },
    [commit, showToast]
  )

  const deleteShoppingItem = useCallback(
    (itemId: string) => {
      const now = new Date().toISOString()
      const target = stateRef.current.shoppingItems.find((i) => i.id === itemId)
      commit(
        (prev) => {
          const dismissedAutoKeys =
            target && !target.isManual
              ? Array.from(new Set([...prev.dismissedAutoKeys, target.normalizedKey]))
              : prev.dismissedAutoKeys
          return {
            ...prev,
            dismissedAutoKeys,
            shoppingItems: prev.shoppingItems.map((i) =>
              i.id === itemId ? { ...i, deletedAt: now, updatedAt: now } : i
            ),
          }
        },
        { undoable: true }
      )
      showToast(`${target?.name ?? 'Artikel'} entfernt`, true)
    },
    [commit, showToast]
  )

  const addEntireCollection = useCallback(
    (collectionId: string) => {
      const col = stateRef.current.basicCollections.find(
        (c) => c.id === collectionId && !c.deletedAt
      )
      if (!col) return
      let added = 0
      const now = new Date().toISOString()
      commit((prev) => {
        const openMainKeys = new Set(
          prev.shoppingItems
            .filter((i) => !i.deletedAt && !i.checked && !i.listId)
            .map((i) => i.normalizedKey)
        )
        let next = prev
        for (const entry of col.items) {
          const key = normalizeKey(entry.name)
          if (!key || openMainKeys.has(key)) continue
          openMainKeys.add(key)
          added++
          next = applyAddShoppingItem(
            next,
            {
              name: entry.name,
              amount: entry.amount ?? 1,
              unit: entry.unit ?? 'Stk',
              category: entry.category,
              store: entry.store ?? 'supermarket',
              icon: entry.icon,
              specification: entry.specification,
              sourceType: 'staple',
            },
            currentMember.name,
            now
          ).nextState
        }
        return next
      })
      if (added > 0) showToast(`${col.name}: ${added} Artikel ergänzt`)
    },
    [commit, currentMember.name, showToast]
  )

  const saveBasicBoardItem = useCallback(
    (item: BasicBoardItem) => {
      const now = new Date().toISOString()
      const stamped: BasicBoardItem = { ...item, deletedAt: undefined, updatedAt: now }
      commit((prev) => {
        const exists = prev.weeklyBasics.some((b) => b.id === item.id)
        const weeklyBasics = exists
          ? prev.weeklyBasics.map((b) => (b.id === item.id ? stamped : b))
          : [stamped, ...prev.weeklyBasics]
        return { ...prev, weeklyBasics }
      })
      showToast(`Basic „${item.name}“ gespeichert`)
    },
    [commit, showToast]
  )

  const deleteBasicBoardItem = useCallback(
    (id: string) => {
      const now = new Date().toISOString()
      commit(
        (prev) => ({
          ...prev,
          weeklyBasics: prev.weeklyBasics.map((b) =>
            b.id === id ? { ...b, deletedAt: now, updatedAt: now } : b
          ),
        }),
        { undoable: true }
      )
      showToast('Aus Wochen-Basics entfernt', true)
    },
    [commit, showToast]
  )

  const saveCustomCollection = useCallback(
    (col: BasicCollection) => {
      const now = new Date().toISOString()
      const stamped: BasicCollection = { ...col, deletedAt: undefined, updatedAt: now }
      commit((prev) => {
        const exists = prev.basicCollections.some((c) => c.id === col.id)
        const basicCollections = exists
          ? prev.basicCollections.map((c) => (c.id === col.id ? stamped : c))
          : [stamped, ...prev.basicCollections]
        return { ...prev, basicCollections }
      })
      showToast(`„${col.name}“ gespeichert`)
    },
    [commit, showToast]
  )

  const deleteBasicCollection = useCallback(
    (id: string) => {
      const now = new Date().toISOString()
      commit(
        (prev) => ({
          ...prev,
          basicCollections: prev.basicCollections.map((c) =>
            c.id === id ? { ...c, deletedAt: now, updatedAt: now } : c
          ),
        }),
        { undoable: true }
      )
      showToast('Sammlung entfernt', true)
    },
    [commit, showToast]
  )

  const completeShopping = useCallback(
    (actualSpend?: number, listId?: string) => {
      const targetListId = listId || undefined
      const checkedCount = stateRef.current.shoppingItems.filter(
        (i) => !i.deletedAt && i.checked && (i.listId || undefined) === targetListId
      ).length
      if (checkedCount === 0) return
      commit(
        (prev) =>
          applyCompleteShopping(
            prev,
            currentMember.name,
            actualSpend,
            new Date().toISOString(),
            targetListId
          ),
        {
          undoable: true,
        }
      )
      showToast(`Einkauf erledigt (${checkedCount} Artikel)`, true)
    },
    [commit, currentMember.name, showToast]
  )

  const cancelShopping = useCallback(
    (listId?: string) => {
      const targetListId = listId || undefined
      const checkedCount = stateRef.current.shoppingItems.filter(
        (i) => !i.deletedAt && i.checked && (i.listId || undefined) === targetListId
      ).length
      if (checkedCount === 0) return
      commit(
        (prev) =>
          applyCancelShopping(
            prev,
            currentMember.name,
            targetListId,
            new Date().toISOString()
          ).nextState,
        {
          undoable: true,
        }
      )
      showToast(
        checkedCount === 1
          ? 'Einkauf abgebrochen (1 Artikel zurück auf Liste)'
          : `Einkauf abgebrochen (${checkedCount} Artikel zurück auf Liste)`,
        true
      )
    },
    [commit, currentMember.name, showToast]
  )

  const saveCustomList = useCallback(
    (list: CustomShoppingList) => {
      const now = new Date().toISOString()
      const stamped: CustomShoppingList = { ...list, deletedAt: undefined, updatedAt: now }
      commit((prev) => {
        const current = prev.customLists ?? []
        const exists = current.some((l) => l.id === list.id)
        const customLists = exists
          ? current.map((l) => (l.id === list.id ? stamped : l))
          : [...current, stamped]
        return { ...prev, customLists }
      })
      showToast(`Liste „${list.name}“ gespeichert`)
    },
    [commit, showToast]
  )

  const deleteCustomList = useCallback(
    (id: string) => {
      const now = new Date().toISOString()
      commit(
        (prev) => ({
          ...prev,
          customLists: (prev.customLists ?? []).map((l) =>
            l.id === id ? { ...l, deletedAt: now, updatedAt: now } : l
          ),
          // Soft-delete items belonging exclusively to that deleted list
          shoppingItems: prev.shoppingItems.map((i) =>
            i.listId === id && !i.deletedAt ? { ...i, deletedAt: now, updatedAt: now } : i
          ),
        }),
        { undoable: true }
      )
      showToast('Liste gelöscht', true)
    },
    [commit, showToast]
  )

  const saveLoyaltyCard = useCallback(
    (card: LoyaltyCard) => {
      const now = new Date().toISOString()
      const stamped: LoyaltyCard = { ...card, deletedAt: undefined, updatedAt: now }
      commit((prev) => {
        const current = prev.loyaltyCards ?? []
        const exists = current.some((c) => c.id === card.id)
        const loyaltyCards = exists
          ? current.map((c) => (c.id === card.id ? stamped : c))
          : [stamped, ...current]
        return { ...prev, loyaltyCards }
      })
      showToast(`Kundenkarte „${card.name}“ gespeichert`)
    },
    [commit, showToast]
  )

  const deleteLoyaltyCard = useCallback(
    (id: string) => {
      const now = new Date().toISOString()
      commit(
        (prev) => ({
          ...prev,
          loyaltyCards: (prev.loyaltyCards ?? []).map((c) =>
            c.id === id ? { ...c, deletedAt: now, updatedAt: now } : c
          ),
        }),
        { undoable: true }
      )
      showToast('Kundenkarte entfernt', true)
    },
    [commit, showToast]
  )

  const sendHouseholdPing = useCallback(
    (message: string) => {
      const clean = message.trim()
      if (!clean) return
      const pingId = createId('ping')
      const sentAt = new Date().toISOString()
      lastNotifiedPingRef.current = pingId
      const next = commit((prev) => ({
        ...prev,
        household: {
          ...prev.household,
          latestPing: {
            id: pingId,
            memberName: currentMember.name,
            message: clean,
            sentAt,
          },
        },
      }))
      const dispatchPush = () =>
        void triggerHouseholdWebPush({
          householdCode: next.household.code,
          senderName: currentMember.name,
          title: `💬 ${currentMember.name}`,
          body: clean,
          tag: `speisekorb-ping-${pingId}`,
          url: './?tab=shopping',
        })
      const client = syncClientRef.current
      if (client) {
        void client.flushPushNow(next, currentMember.name, handleSyncStatus).finally(dispatchPush)
      } else {
        dispatchPush()
      }
      showToast('Nachricht an die Familie gesendet!')
    },
    [commit, currentMember.name, handleSyncStatus, showToast]
  )

  const applyReceiptScan = useCallback(
    (payload: ReceiptScanCommitPayload) => {
      const selectedCount = payload.items.filter((i) => i.selected).length
      commit((prev) => applyReceiptScanToState(prev, payload, currentMember.name), {
        undoable: true,
      })
      if (selectedCount > 0) {
        showToast(`Kassenbon übernommen (${selectedCount} Artikel)`, true)
      } else if (payload.actualSpend) {
        showToast('Ausgabe gespeichert', true)
      }
    },
    [commit, currentMember.name, showToast]
  )

  const updateRecipeFamilyNote = useCallback(
    (recipeId: string, familyNote: string) => {
      commit((prev) => applyUpdateRecipeFamilyNote(prev, recipeId, familyNote))
      showToast(familyNote.trim() ? 'Familien-Notiz gespeichert' : 'Notiz entfernt')
    },
    [commit, showToast]
  )

  const toggleShoppingNow = useCallback(() => {
    const cur = stateRef.current
    const isStarting = !cur.household.activeShopper
    const startedAt = new Date().toISOString()

    const next = commit((prev) => ({
      ...prev,
      household: {
        ...prev.household,
        activeShopperUpdatedAt: startedAt,
        activeShopper: prev.household.activeShopper
          ? null
          : {
              memberName: currentMember.name,
              startedAt,
              store: prev.settings.supermarket,
            },
      },
    }))

    if (isStarting) {
      lastNotifiedShopperRef.current = startedAt
      const storeLabel = SUPERMARKETS[next.settings.supermarket]?.label ?? 'Supermarkt'
      const openCount = next.shoppingItems.filter(
        (i) => !i.deletedAt && !i.checked && !i.listId
      ).length
      const dispatchPush = () =>
        void triggerHouseholdWebPush({
          householdCode: next.household.code,
          senderName: currentMember.name,
          title: `🛒 ${currentMember.name} geht zu ${storeLabel}`,
          body:
            openCount > 0
              ? `${openCount} Artikel offen — braucht noch jemand was?`
              : 'Braucht noch jemand was? Schnell in Speisekorb ergänzen!',
          tag: 'speisekorb-shopper',
          url: './?tab=shopping',
        })
      const client = syncClientRef.current
      if (client) {
        void client.flushPushNow(next, currentMember.name, handleSyncStatus).finally(dispatchPush)
      } else {
        dispatchPush()
      }
    }
  }, [commit, currentMember.name, handleSyncStatus])

  // --- Household, Backup & Admin Actions ---
  const selectMember = useCallback(
    (memberId: string) => {
      setCurrentMemberId(memberId)
      saveCurrentMemberId(memberId)
      const found = stateRef.current.household.members.find((m) => m.id === memberId)
      if (found) showToast(`Aktiv als ${found.name}`)
    },
    [showToast]
  )

  const updateHouseholdName = useCallback(
    (name: string) => {
      const now = new Date().toISOString()
      commit((prev) => ({
        ...prev,
        household: { ...prev.household, name, nameUpdatedAt: now },
      }))
    },
    [commit]
  )

  const addMember = useCallback(
    (name: string, avatar: string) => {
      const now = new Date().toISOString()
      commit((prev) => ({
        ...prev,
        household: {
          ...prev.household,
          membersUpdatedAt: now,
          members: [
            ...prev.household.members,
            {
              id: createId('m'),
              name,
              avatar,
              color: MEMBER_COLORS[prev.household.members.length % MEMBER_COLORS.length],
            },
          ],
        },
      }))
    },
    [commit]
  )

  const renameMember = useCallback(
    (memberId: string, name: string) => {
      const now = new Date().toISOString()
      commit((prev) => ({
        ...prev,
        household: {
          ...prev.household,
          membersUpdatedAt: now,
          members: prev.household.members.map((m) => (m.id === memberId ? { ...m, name } : m)),
        },
      }))
    },
    [commit]
  )

  const removeMember = useCallback(
    (memberId: string) => {
      const now = new Date().toISOString()
      commit(
        (prev) => {
          const remaining = prev.household.members.filter((m) => m.id !== memberId)
          if (remaining.length === 0) return prev
          return {
            ...prev,
            household: { ...prev.household, members: remaining, membersUpdatedAt: now },
          }
        },
        { undoable: true }
      )
      showToast('Mitglied entfernt', true)
    },
    [commit, showToast]
  )

  const joinHouseholdCode = useCallback(
    (code: string) => {
      const cleanCode = code.trim().toUpperCase()
      if (cleanCode.length < 8) return
      const cur = stateRef.current
      if (
        cleanCode === cur.household.code &&
        cur.updatedAt !== '' &&
        (cur.shoppingItems.length > 0 || cur.plannedMeals.length > 0)
      ) {
        setSyncVersion((v) => v + 1)
        showToast(`Haushalt ${cleanCode} wird neu synchronisiert…`)
        return
      }
      // Clear local Gemini key & reset to neutral join placeholder so previous household data never overwrites target!
      saveGeminiApiKey('')
      const placeholder = createJoiningState(cleanCode)
      stateRef.current = placeholder
      setState(placeholder)
      setSyncVersion((v) => v + 1)
      showToast(`Haushalt ${cleanCode} wird verbunden…`)
    },
    [showToast]
  )

  const reconnectSync = useCallback(() => setSyncVersion((v) => v + 1), [])

  const syncNow = useCallback(() => {
    void syncClientRef.current?.syncNow().then((ok) => {
      if (ok) showToast('Synchronisiert')
    })
  }, [showToast])

  const updateReminder = useCallback(
    (id: string, patch: Partial<ReminderSetting>) => {
      const now = new Date().toISOString()
      commit((prev) => ({
        ...prev,
        reminders: prev.reminders.map((r) => (r.id === id ? { ...r, ...patch } : r)),
        remindersUpdatedAt: now,
      }))
    },
    [commit]
  )

  const addReminder = useCallback(
    (rem: ReminderSetting) => {
      const now = new Date().toISOString()
      commit((prev) => ({
        ...prev,
        reminders: [...prev.reminders, rem],
        remindersUpdatedAt: now,
      }))
    },
    [commit]
  )

  const deleteReminder = useCallback(
    (id: string) => {
      const now = new Date().toISOString()
      commit(
        (prev) => ({
          ...prev,
          reminders: prev.reminders.filter((r) => r.id !== id),
          remindersUpdatedAt: now,
        }),
        { undoable: true }
      )
      showToast('Erinnerung gelöscht', true)
    },
    [commit, showToast]
  )

  const resetTrackerHistory = useCallback(
    (loadDemo: boolean) => {
      commit(
        (prev) => ({
          ...prev,
          purchaseHistory: loadDemo ? createSamplePurchaseHistory() : [],
        }),
        { undoable: true }
      )
      showToast(loadDemo ? 'Beispiel-Analyse geladen' : 'Verbrauchsverlauf zurückgesetzt', true)
    },
    [commit, showToast]
  )

  const restoreFromBackup = useCallback(
    (jsonText: string) => {
      const parsed = parseBackupJson(jsonText)
      const now = new Date().toISOString()
      // Preserve active household Gemini key if backup stripped it (security hygiene) and target code matches
      const cur = stateRef.current
      const sameHousehold = parsed.household.code === cur.household.code
      const restored = restampBackupForCloud(
        {
          ...parsed,
          household: {
            ...parsed.household,
            geminiApiKey:
              parsed.household.geminiApiKey ??
              (sameHousehold ? cur.household.geminiApiKey : undefined),
            geminiApiKeyUpdatedAt:
              parsed.household.geminiApiKeyUpdatedAt ??
              (sameHousehold ? cur.household.geminiApiKeyUpdatedAt : undefined),
          },
        },
        now
      )
      undoSnapshotRef.current = cur
      stateRef.current = restored
      setState(restored)

      const client = syncClientRef.current
      if (client && sameHousehold) {
        void client.flushPushNow(restored, currentMember.name, handleSyncStatus)
      } else {
        setSyncVersion((v) => v + 1)
      }
      showToast('Backup erfolgreich wiederhergestellt!', true)
    },
    [currentMember.name, handleSyncStatus, showToast]
  )

  const updateHouseholdGeminiKey = useCallback(
    (rawKey: string) => {
      const clean = rawKey.trim()
      const now = new Date().toISOString()
      saveGeminiApiKey(clean)
      commit((prev) => ({
        ...prev,
        household: {
          ...prev.household,
          geminiApiKey: clean || undefined,
          geminiApiKeyUpdatedAt: now,
        },
      }))
    },
    [commit]
  )

  const effectiveGeminiKey = useMemo(() => {
    if (state.household.geminiApiKeyUpdatedAt) {
      return state.household.geminiApiKey?.trim() ?? ''
    }
    return state.household.geminiApiKey?.trim() || loadGeminiApiKey()
  }, [state.household.geminiApiKey, state.household.geminiApiKeyUpdatedAt])

  const toggleTheme = useCallback(() => {
    setTheme((t) => (t === 'light' ? 'dark' : 'light'))
  }, [])

  return {
    state,
    liveRecipes,
    livePlannedMeals,
    liveShoppingItems,
    liveWeeklyBasics,
    liveBasicCollections,
    liveWeekTemplates,
    liveCustomItems,
    liveCustomLists,
    liveLoyaltyCards,
    currentMember,
    effectiveGeminiKey,
    theme,
    isOnline,
    syncStatus,
    syncError,
    hasPendingSync,
    toast,
    showToast,
    handleUndo,
    savePlanFromDetail,
    changePlannedServings,
    movePlannedMeal,
    toggleMealCooked,
    removePlannedMeal,
    autoFillWeek,
    clearWeek,
    saveWeekTemplate,
    loadWeekTemplate,
    deleteWeekTemplate,
    toggleVote,
    toggleFavorite,
    saveRecipe,
    createQuickDish,
    quickPlanNewDish,
    markRecipeCooked,
    updateRecipeFamilyNote,
    deleteRecipe,
    updateSettings,
    applyPeopleToAll,
    toggleDryStaple,
    toggleFridgeItem,
    addFridgeItemsBulk,
    addPantryItemsBulk,
    markEmptyAndBuy,
    addShoppingItem,
    addShoppingItemsBulk,
    toggleShoppingItem,
    updateShoppingItem,
    deleteShoppingItem,
    deleteCustomItem,
    saveBasicBoardItem,
    deleteBasicBoardItem,
    addEntireCollection,
    saveCustomCollection,
    deleteBasicCollection,
    completeShopping,
    cancelShopping,
    saveCustomList,
    deleteCustomList,
    saveLoyaltyCard,
    deleteLoyaltyCard,
    sendHouseholdPing,
    applyReceiptScan,
    toggleShoppingNow,
    selectMember,
    updateHouseholdName,
    updateHouseholdGeminiKey,
    addMember,
    renameMember,
    removeMember,
    joinHouseholdCode,
    reconnectSync,
    syncNow,
    updateReminder,
    addReminder,
    deleteReminder,
    resetTrackerHistory,
    restoreFromBackup,
    toggleTheme,
  }
}
