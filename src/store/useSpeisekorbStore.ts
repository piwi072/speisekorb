import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createInitialState } from '../data/defaultState'
import type {
  AppState,
  BasicCollection,
  CategoryId,
  MealSlot,
  PlannedMeal,
  PlannerSettings,
  PurchaseRecord,
  Recipe,
  ReminderSetting,
  ShoppingItem,
  StoreType,
  Unit,
} from '../types'
import {
  buildSyncedShoppingList,
  formatAmount,
  inferItemMeta,
  isLongLastingIngredient,
  normalizeKey,
} from '../utils/ingredients'
import {
  getJoinParamsFromUrl,
  HouseholdSyncClient,
  loadCurrentMemberId,
  loadLocalState,
  loadTheme,
  saveCurrentMemberId,
  saveLocalState,
  saveLocalSupabaseConfig,
  saveTheme,
  type SyncStatus,
} from '../utils/sync'
import { createSamplePurchaseHistory } from '../utils/tracker'

const MEMBER_COLORS = ['#D8523A', '#2B7A54', '#C87B1A', '#3A6684', '#7E5742', '#52796F']

export interface ToastState {
  message: string
  canUndo?: boolean
}

export function useSpeisekorbStore() {
  const [state, setState] = useState<AppState>(() => {
    const urlParams = getJoinParamsFromUrl()
    if (urlParams.sbUrl && urlParams.sbKey) {
      saveLocalSupabaseConfig(urlParams.sbUrl, urlParams.sbKey)
    }

    const saved = loadLocalState()
    if (saved) {
      if (urlParams.code && urlParams.code !== saved.household.code) {
        return {
          ...saved,
          household: { ...saved.household, code: urlParams.code },
        }
      }
      return saved
    }
    return createInitialState(urlParams.code)
  })

  const [currentMemberId, setCurrentMemberId] = useState<string>(
    () => loadCurrentMemberId() || 'm1'
  )
  const [theme, setTheme] = useState<'light' | 'dark'>(() => loadTheme())
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('local')
  const [syncError, setSyncError] = useState<string | null>(null)
  const [syncVersion, setSyncVersion] = useState(0)
  const [toast, setToast] = useState<ToastState | null>(() => {
    const code = getJoinParamsFromUrl().code
    return code ? { message: `Haushalt ${code} verbunden!` } : null
  })

  const stateRef = useRef(state)
  const undoSnapshotRef = useRef<AppState | null>(null)
  const syncClientRef = useRef<HouseholdSyncClient | null>(null)
  const toastTimerRef = useRef<number | null>(null)

  useEffect(() => {
    stateRef.current = state
    saveLocalState(state)
  }, [state])

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme)
    saveTheme(theme)
  }, [theme])

  // Clean invite query params cleanly without triggering cascading state renders
  useEffect(() => {
    const params = getJoinParamsFromUrl()
    if (params.code || params.sbUrl || params.sbKey) {
      const clean = new URL(window.location.href)
      clean.search = ''
      window.history.replaceState({}, '', clean.toString())
    }
    if (params.code) {
      const t = window.setTimeout(() => setToast(null), 3200)
      return () => window.clearTimeout(t)
    }
  }, [])

  // Conflict-free Supabase Realtime connection
  useEffect(() => {
    const client = new HouseholdSyncClient()
    syncClientRef.current = client
    client.connect(
      state.household.code,
      () => stateRef.current,
      (merged) => setState(merged),
      (status, error) => {
        setSyncStatus(status)
        setSyncError(error ?? null)
      }
    )
    return () => {
      client.disconnect()
      syncClientRef.current = null
    }
  }, [state.household.code, syncVersion])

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

  const showToast = useCallback((message: string, canUndo = false) => {
    setToast({ message, canUndo })
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current)
    toastTimerRef.current = window.setTimeout(() => setToast(null), canUndo ? 4200 : 2800)
  }, [])

  const commit = useCallback(
    (updater: (prev: AppState) => AppState, opts?: { undoable?: boolean }) => {
      setState((prev) => {
        if (opts?.undoable) {
          undoSnapshotRef.current = prev
        }
        const next: AppState = {
          ...updater(prev),
          updatedAt: new Date().toISOString(),
        }
        syncClientRef.current?.schedulePush(next, currentMember.name, setSyncStatus)
        return next
      })
    },
    [currentMember.name]
  )

  const handleUndo = useCallback(() => {
    const snap = undoSnapshotRef.current
    if (!snap) return
    undoSnapshotRef.current = null
    const restored: AppState = { ...snap, updatedAt: new Date().toISOString() }
    setState(restored)
    syncClientRef.current?.schedulePush(restored, currentMember.name, setSyncStatus)
    setToast({ message: 'Rückgängig gemacht' })
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current)
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2000)
  }, [currentMember.name])

  // Live filtered arrays (excluding tombstones)
  const livePlannedMeals = useMemo(
    () => state.plannedMeals.filter((m) => !m.deletedAt),
    [state.plannedMeals]
  )
  const liveShoppingItems = useMemo(
    () => state.shoppingItems.filter((i) => !i.deletedAt),
    [state.shoppingItems]
  )

  // --- Dish & Week Actions ---
  const quickPlanRecipe = useCallback(
    (recipe: Recipe) => {
      const now = new Date().toISOString()
      commit(
        (prev) => {
          const active = prev.plannedMeals.filter((m) => !m.deletedAt)
          const usedDays = new Set(active.map((m) => m.dayIndex))
          let targetDay = 0
          for (let d = 0; d < prev.settings.daysCount; d++) {
            if (!usedDays.has(d)) {
              targetDay = d
              break
            }
          }
          const slot: MealSlot =
            prev.settings.mealMode === 'single'
              ? 'main'
              : recipe.mealTypes.includes('breakfast') && !recipe.mealTypes.includes('dinner')
                ? 'breakfast'
                : 'dinner'

          const newMeal: PlannedMeal = {
            id: `plan-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            recipeId: recipe.id,
            dayIndex: targetDay,
            slot,
            servings: prev.settings.peopleCount,
            addedBy: currentMember.name,
            cooked: false,
            updatedAt: now,
          }

          // Re-enable any previously dismissed ingredients needed by this new recipe
          const ingKeys = new Set(recipe.ingredients.map((i) => normalizeKey(i.name)))
          const dismissedAutoKeys = prev.dismissedAutoKeys.filter((k) => !ingKeys.has(k))

          const plannedMeals = [...prev.plannedMeals, newMeal]
          const shoppingItems = buildSyncedShoppingList(
            plannedMeals,
            prev.recipes,
            prev.pantry,
            prev.shoppingItems,
            dismissedAutoKeys
          )
          return { ...prev, plannedMeals, shoppingItems, dismissedAutoKeys }
        },
        { undoable: true }
      )
      showToast(`${recipe.title} (${stateRef.current.settings.peopleCount} Pers.) eingeplant`, true)
    },
    [commit, currentMember.name, showToast]
  )

  const savePlanFromDetail = useCallback(
    (payload: {
      mealId?: string
      recipeId: string
      servings: number
      dayIndex: number
      slot: MealSlot
      note: string
      ownedIngredientKeys?: string[]
      learnedSpicesToAdd?: string[]
      spicesToBuy?: string[]
    }) => {
      const now = new Date().toISOString()
      commit(
        (prev) => {
          const recipe = prev.recipes.find((r) => r.id === payload.recipeId)
          const ingKeys = new Set(recipe?.ingredients.map((i) => normalizeKey(i.name)) ?? [])
          const dismissedAutoKeys = prev.dismissedAutoKeys.filter((k) => !ingKeys.has(k))

          // Update learned spice rack based on user's check:
          // - Spices marked as "Hab ich da" -> remembered permanently in dryStapleKeys
          // - Spices marked as "Kaufen (leer)" -> removed from dryStapleKeys until purchased!
          const nextDry = new Set(prev.pantry.dryStapleKeys)
          for (const k of payload.learnedSpicesToAdd ?? []) nextDry.add(k)
          for (const k of payload.spicesToBuy ?? []) nextDry.delete(k)
          const pantry = {
            ...prev.pantry,
            dryStapleKeys: Array.from(nextDry),
            updatedAt: now,
          }

          const plannedMeals = payload.mealId
            ? prev.plannedMeals.map((m) =>
                m.id === payload.mealId
                  ? {
                      ...m,
                      servings: payload.servings,
                      dayIndex: payload.dayIndex,
                      slot: payload.slot,
                      note: payload.note || undefined,
                      ownedIngredientKeys: payload.ownedIngredientKeys ?? m.ownedIngredientKeys,
                      updatedAt: now,
                    }
                  : m
              )
            : [
                ...prev.plannedMeals,
                {
                  id: `plan-${Date.now()}`,
                  recipeId: payload.recipeId,
                  dayIndex: payload.dayIndex,
                  slot: payload.slot,
                  servings: payload.servings,
                  note: payload.note || undefined,
                  addedBy: currentMember.name,
                  cooked: false,
                  ownedIngredientKeys: payload.ownedIngredientKeys ?? [],
                  updatedAt: now,
                },
              ]

          const shoppingItems = buildSyncedShoppingList(
            plannedMeals,
            prev.recipes,
            pantry,
            prev.shoppingItems,
            dismissedAutoKeys
          )
          return { ...prev, pantry, plannedMeals, shoppingItems, dismissedAutoKeys }
        },
        { undoable: true }
      )
      showToast('Eingeplant & Einkaufsliste aktualisiert', true)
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
          prev.dismissedAutoKeys
        )
        return { ...prev, plannedMeals, shoppingItems }
      })
    },
    [commit]
  )

  const toggleMealCooked = useCallback(
    (mealId: string) => {
      const now = new Date().toISOString()
      commit(
        (prev) => {
          const targetMeal = prev.plannedMeals.find((m) => m.id === mealId)
          const becomingCooked = Boolean(targetMeal && !targetMeal.cooked)

          const plannedMeals = prev.plannedMeals.map((m) =>
            m.id === mealId ? { ...m, cooked: !m.cooked, updatedAt: now } : m
          )

          // Auto-learn spices used in a dish once you cook it (unless currently open on the shopping list!)
          let pantry = prev.pantry
          if (becomingCooked && targetMeal) {
            const recipe = prev.recipes.find((r) => r.id === targetMeal.recipeId)
            if (recipe) {
              const openOnList = new Set(
                prev.shoppingItems
                  .filter((i) => !i.deletedAt && !i.checked)
                  .map((i) => i.normalizedKey)
              )
              const nextDry = new Set(prev.pantry.dryStapleKeys)
              for (const ing of recipe.ingredients) {
                const k = normalizeKey(ing.name)
                if (isLongLastingIngredient(ing.name, ing.category) && !openOnList.has(k)) {
                  nextDry.add(k)
                }
              }
              pantry = { ...prev.pantry, dryStapleKeys: Array.from(nextDry), updatedAt: now }
            }
          }

          const shoppingItems = buildSyncedShoppingList(
            plannedMeals,
            prev.recipes,
            pantry,
            prev.shoppingItems,
            prev.dismissedAutoKeys
          )
          return { ...prev, pantry, plannedMeals, shoppingItems }
        },
        { undoable: true }
      )
      showToast('Als gekocht markiert — Gewürze gemerkt!', true)
    },
    [commit, showToast]
  )

  const removePlannedMeal = useCallback(
    (mealId: string) => {
      const now = new Date().toISOString()
      commit(
        (prev) => {
          const plannedMeals = prev.plannedMeals.map((m) =>
            m.id === mealId ? { ...m, deletedAt: now, updatedAt: now } : m
          )
          const shoppingItems = buildSyncedShoppingList(
            plannedMeals,
            prev.recipes,
            prev.pantry,
            prev.shoppingItems,
            prev.dismissedAutoKeys
          )
          return { ...prev, plannedMeals, shoppingItems }
        },
        { undoable: true }
      )
      showToast('Aus dem Plan entfernt', true)
    },
    [commit, showToast]
  )

  const addMealToSlot = useCallback(
    (recipeId: string, dayIndex: number, slot: MealSlot) => {
      const now = new Date().toISOString()
      commit((prev) => {
        const recipe = prev.recipes.find((r) => r.id === recipeId)
        const ingKeys = new Set(recipe?.ingredients.map((i) => normalizeKey(i.name)) ?? [])
        const dismissedAutoKeys = prev.dismissedAutoKeys.filter((k) => !ingKeys.has(k))
        const plannedMeals: PlannedMeal[] = [
          ...prev.plannedMeals,
          {
            id: `plan-${Date.now()}`,
            recipeId,
            dayIndex,
            slot,
            servings: prev.settings.peopleCount,
            addedBy: currentMember.name,
            cooked: false,
            updatedAt: now,
          },
        ]
        const shoppingItems = buildSyncedShoppingList(
          plannedMeals,
          prev.recipes,
          prev.pantry,
          prev.shoppingItems,
          dismissedAutoKeys
        )
        return { ...prev, plannedMeals, shoppingItems, dismissedAutoKeys }
      })
      showToast('Gericht hinzugefügt — Zutaten ergänzt')
    },
    [commit, currentMember.name, showToast]
  )

  const autoFillWeek = useCallback(() => {
    const now = new Date().toISOString()
    commit(
      (prev) => {
        const active = prev.plannedMeals.filter((m) => !m.deletedAt)
        const planned = [...prev.plannedMeals]
        const usedRecipeIds = new Set(active.map((m) => m.recipeId))

        // Prefer top family-voted recipes first!
        const pool = [...prev.recipes]
          .filter((r) => !r.tags.includes('Frühstück'))
          .filter((r) => (prev.settings.budgetTier === 'basic' ? r.tier === 'basic' : true))
          .sort((a, b) => (prev.votes[b.id]?.length ?? 0) - (prev.votes[a.id]?.length ?? 0))

        const effectivePool = pool.length >= 3 ? pool : prev.recipes.filter((r) => !r.tags.includes('Frühstück'))

        const neededCount = Math.max(0, prev.settings.daysCount - active.filter((m) => !m.cooked).length)
        for (let i = 0; i < neededCount; i++) {
          const candidates = effectivePool.filter((r) => !usedRecipeIds.has(r.id))
          const pickFrom = candidates.length > 0 ? candidates : effectivePool
          const pick = pickFrom[0] ?? pickFrom[Math.floor(Math.random() * pickFrom.length)]
          if (!pick) break
          usedRecipeIds.add(pick.id)
          planned.push({
            id: `plan-auto-${i}-${Date.now()}`,
            recipeId: pick.id,
            dayIndex: (active.length + i) % prev.settings.daysCount,
            slot: prev.settings.mealMode === 'single' ? 'main' : 'dinner',
            servings: prev.settings.peopleCount,
            addedBy: currentMember.name,
            cooked: false,
            updatedAt: now,
          })
        }

        const shoppingItems = buildSyncedShoppingList(
          planned,
          prev.recipes,
          prev.pantry,
          prev.shoppingItems,
          []
        )
        return { ...prev, plannedMeals: planned, shoppingItems, dismissedAutoKeys: [] }
      },
      { undoable: true }
    )
    showToast('Woche mit Favoriten & Wünschen aufgefüllt!', true)
  }, [commit, currentMember.name, showToast])

  const clearWeek = useCallback(() => {
    const now = new Date().toISOString()
    commit(
      (prev) => {
        const plannedMeals = prev.plannedMeals.map((m) =>
          m.deletedAt ? m : { ...m, deletedAt: now, updatedAt: now }
        )
        const shoppingItems = buildSyncedShoppingList(
          plannedMeals,
          prev.recipes,
          prev.pantry,
          prev.shoppingItems,
          []
        )
        return { ...prev, plannedMeals, shoppingItems, dismissedAutoKeys: [] }
      },
      { undoable: true }
    )
    showToast('Wochenplan geleert', true)
  }, [commit, showToast])

  const toggleVote = useCallback(
    (recipeId: string) => {
      commit((prev) => {
        const current = prev.votes[recipeId] ?? []
        const hasVoted = current.includes(currentMember.id)
        const nextVotes = hasVoted
          ? current.filter((id) => id !== currentMember.id)
          : [...current, currentMember.id]
        return {
          ...prev,
          votes: { ...prev.votes, [recipeId]: nextVotes },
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
    (recipe: Recipe) => {
      const now = new Date().toISOString()
      const stamped = { ...recipe, updatedAt: now }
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
          prev.dismissedAutoKeys
        )
        return { ...prev, recipes, shoppingItems }
      })
      showToast(`„${recipe.title}“ gespeichert!`)
    },
    [commit, showToast]
  )

  const deleteRecipe = useCallback(
    (recipeId: string) => {
      const now = new Date().toISOString()
      commit(
        (prev) => {
          const recipes = prev.recipes.filter((r) => r.id !== recipeId)
          const plannedMeals = prev.plannedMeals.map((m) =>
            m.recipeId === recipeId ? { ...m, deletedAt: now, updatedAt: now } : m
          )
          const shoppingItems = buildSyncedShoppingList(
            plannedMeals,
            recipes,
            prev.pantry,
            prev.shoppingItems,
            prev.dismissedAutoKeys
          )
          return { ...prev, recipes, plannedMeals, shoppingItems }
        },
        { undoable: true }
      )
      showToast('Gericht gelöscht', true)
    },
    [commit, showToast]
  )

  const updateSettings = useCallback(
    (patch: Partial<PlannerSettings>) => {
      commit((prev) => ({ ...prev, settings: { ...prev.settings, ...patch } }))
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
          prev.dismissedAutoKeys
        )
        return { ...prev, plannedMeals, shoppingItems }
      })
      showToast(`Alle offenen Gerichte auf ${count} Pers. gestellt`)
    },
    [commit, showToast]
  )

  // --- Pantry (Trockenschublade & Kühlschrank) ---
  const toggleDryStaple = useCallback(
    (name: string) => {
      const key = normalizeKey(name)
      const now = new Date().toISOString()
      commit((prev) => {
        const exists = prev.pantry.dryStapleKeys.includes(key)
        const dryStapleKeys = exists
          ? prev.pantry.dryStapleKeys.filter((k) => k !== key)
          : [...prev.pantry.dryStapleKeys, key]
        const pantry = { ...prev.pantry, dryStapleKeys, updatedAt: now }
        const shoppingItems = buildSyncedShoppingList(
          prev.plannedMeals,
          prev.recipes,
          pantry,
          prev.shoppingItems,
          prev.dismissedAutoKeys
        )
        return { ...prev, pantry, shoppingItems }
      })
    },
    [commit]
  )

  const toggleFridgeItem = useCallback(
    (name: string) => {
      const key = normalizeKey(name)
      const now = new Date().toISOString()
      commit((prev) => {
        const exists = prev.pantry.fridgeKeys.includes(key)
        const fridgeKeys = exists
          ? prev.pantry.fridgeKeys.filter((k) => k !== key)
          : [...prev.pantry.fridgeKeys, key]
        const pantry = { ...prev.pantry, fridgeKeys, updatedAt: now }
        const shoppingItems = buildSyncedShoppingList(
          prev.plannedMeals,
          prev.recipes,
          pantry,
          prev.shoppingItems,
          prev.dismissedAutoKeys
        )
        return { ...prev, pantry, shoppingItems }
      })
    },
    [commit]
  )

  const addFridgeItemsBulk = useCallback(
    (names: string[]) => {
      const now = new Date().toISOString()
      commit((prev) => {
        const nextSet = new Set(prev.pantry.fridgeKeys)
        for (const n of names) {
          const k = normalizeKey(n)
          if (k) nextSet.add(k)
        }
        const pantry = { ...prev.pantry, fridgeKeys: Array.from(nextSet), updatedAt: now }
        const shoppingItems = buildSyncedShoppingList(
          prev.plannedMeals,
          prev.recipes,
          pantry,
          prev.shoppingItems,
          prev.dismissedAutoKeys
        )
        return { ...prev, pantry, shoppingItems }
      })
    },
    [commit]
  )

  // --- Shopping List Actions ---
  const addShoppingItem = useCallback(
    (payload: {
      name: string
      amount?: number
      unit?: Unit
      specification?: string
      category?: CategoryId
      store?: StoreType
      sourceType?: 'staple' | 'manual' | 'recipe'
    }) => {
      const cleanName = payload.name.trim()
      if (!cleanName) return
      const key = normalizeKey(cleanName)
      const meta = inferItemMeta(cleanName, payload.category)
      const now = new Date().toISOString()

      const longLasting = isLongLastingIngredient(cleanName, payload.category)
      let alreadyOnListNotice = false

      commit((prev) => {
        const dismissedAutoKeys = prev.dismissedAutoKeys.filter((k) => k !== key)
        // If user manually puts a spice/long-lasting basic on the list (e.g. "Basilikum getrocknet ist leer"),
        // mark it as currently empty in dryStapleKeys until purchased so all recipes recognize it's on the list!
        const pantry =
          longLasting && prev.pantry.dryStapleKeys.includes(key)
            ? {
                ...prev.pantry,
                dryStapleKeys: prev.pantry.dryStapleKeys.filter((k) => k !== key),
                updatedAt: now,
              }
            : prev.pantry

        const existingIdx = prev.shoppingItems.findIndex(
          (i) => !i.deletedAt && !i.checked && i.normalizedKey === key
        )

        let shoppingItems: ShoppingItem[]
        if (existingIdx >= 0) {
          const existing = prev.shoppingItems[existingIdx]
          // Don't double-add long-lasting spices if already on the list!
          if (longLasting) {
            alreadyOnListNotice = true
            shoppingItems = prev.shoppingItems
          } else {
            const nextAmount = (existing.amount ?? 1) + (payload.amount ?? 1)
            const unit = existing.unit ?? payload.unit ?? meta.catalog?.defaultUnit ?? 'Stk'
            shoppingItems = prev.shoppingItems.map((item, idx) =>
              idx === existingIdx
                ? {
                    ...item,
                    amount: nextAmount,
                    unit,
                    displayAmount: formatAmount(nextAmount, unit),
                    isManual: true,
                    sourceType: payload.sourceType ?? item.sourceType,
                    updatedAt: now,
                  }
                : item
            )
          }
        } else {
          const amt = payload.amount ?? meta.catalog?.defaultAmount ?? 1
          const unit = payload.unit ?? meta.catalog?.defaultUnit ?? 'Stk'
          const newItem: ShoppingItem = {
            id: `manual-${key}-${Date.now()}`,
            name: meta.catalog?.name ?? cleanName.charAt(0).toUpperCase() + cleanName.slice(1),
            normalizedKey: key,
            amount: amt,
            unit,
            displayAmount: formatAmount(amt, unit),
            specification: payload.specification,
            category: payload.category ?? meta.category,
            store: payload.store ?? meta.store,
            checked: false,
            sourceRecipes: [],
            sourceType: payload.sourceType ?? 'manual',
            addedBy: currentMember.name,
            isManual: true,
            icon: meta.icon,
            updatedAt: now,
          }
          shoppingItems = [newItem, ...prev.shoppingItems]
        }

        const mergedList = buildSyncedShoppingList(
          prev.plannedMeals,
          prev.recipes,
          pantry,
          shoppingItems,
          dismissedAutoKeys
        )
        return { ...prev, pantry, shoppingItems: mergedList, dismissedAutoKeys }
      })
      showToast(
        alreadyOnListNotice
          ? `${cleanName} steht schon auf der Einkaufsliste`
          : `${cleanName} auf der Liste`
      )
    },
    [commit, currentMember.name, showToast]
  )

  const markEmptyAndBuy = useCallback(
    (name: string, from: 'dry' | 'fridge') => {
      const key = normalizeKey(name)
      const now = new Date().toISOString()
      commit((prev) => {
        const pantry =
          from === 'dry'
            ? {
                ...prev.pantry,
                dryStapleKeys: prev.pantry.dryStapleKeys.filter((k) => k !== key),
                updatedAt: now,
              }
            : {
                ...prev.pantry,
                fridgeKeys: prev.pantry.fridgeKeys.filter((k) => k !== key),
                updatedAt: now,
              }
        return { ...prev, pantry }
      })
      addShoppingItem({ name, sourceType: 'staple' })
    },
    [commit, addShoppingItem]
  )

  const toggleShoppingItem = useCallback(
    (itemId: string) => {
      const now = new Date().toISOString()
      const target = stateRef.current.shoppingItems.find((i) => i.id === itemId)
      commit(
        (prev) => ({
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
        }),
        { undoable: true }
      )
      if (target) {
        showToast(
          target.checked ? `${target.name} wieder offen` : `${target.name} im Wagen`,
          true
        )
      }
    },
    [commit, showToast]
  )

  const updateShoppingItem = useCallback(
    (itemId: string, patch: Partial<ShoppingItem>) => {
      const now = new Date().toISOString()
      commit((prev) => ({
        ...prev,
        shoppingItems: prev.shoppingItems.map((i) => {
          if (i.id !== itemId) return i
          const next = { ...i, ...patch, updatedAt: now }
          if (patch.amount !== undefined || patch.unit !== undefined) {
            next.displayAmount = formatAmount(next.amount, next.unit)
          }
          return next
        }),
      }))
    },
    [commit]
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
      const col = stateRef.current.basicCollections.find((c) => c.id === collectionId)
      if (!col) return
      let added = 0
      const now = new Date().toISOString()
      commit((prev) => {
        const openKeys = new Set(
          prev.shoppingItems.filter((i) => !i.deletedAt && !i.checked).map((i) => i.normalizedKey)
        )
        const additions: ShoppingItem[] = []
        for (const entry of col.items) {
          const key = normalizeKey(entry.name)
          if (openKeys.has(key)) continue
          added++
          const amt = entry.amount ?? 1
          const unit = entry.unit ?? 'Stk'
          additions.push({
            id: `manual-${key}-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
            name: entry.name,
            normalizedKey: key,
            amount: amt,
            unit,
            displayAmount: formatAmount(amt, unit),
            specification: entry.specification,
            category: entry.category,
            store: entry.store ?? 'supermarket',
            checked: false,
            sourceRecipes: [],
            sourceType: 'staple',
            addedBy: currentMember.name,
            isManual: true,
            icon: entry.icon,
            updatedAt: now,
          })
        }
        const merged = buildSyncedShoppingList(
          prev.plannedMeals,
          prev.recipes,
          prev.pantry,
          [...additions, ...prev.shoppingItems],
          prev.dismissedAutoKeys
        )
        return { ...prev, shoppingItems: merged }
      })
      if (added > 0) showToast(`${col.name}: ${added} Artikel ergänzt`)
    },
    [commit, currentMember.name, showToast]
  )

  const saveCustomCollection = useCallback(
    (col: BasicCollection) => {
      commit((prev) => ({ ...prev, basicCollections: [col, ...prev.basicCollections] }))
      showToast(`„${col.name}“ gespeichert`)
    },
    [commit, showToast]
  )

  const completeShopping = useCallback(
    (actualSpend?: number) => {
      const checked = stateRef.current.shoppingItems.filter((i) => !i.deletedAt && i.checked)
      if (checked.length === 0) return

      const nowIso = new Date().toISOString()
      const newRecords: PurchaseRecord[] = checked.map((item) => ({
        id: `hist-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        itemName: item.name,
        normalizedKey: item.normalizedKey,
        category: item.category,
        icon: item.icon,
        quantity: Math.max(1, Math.round(item.amount ?? 1)),
        unit: item.unit,
        // Isolate everyday basics (staples/manual) from one-off recipe ingredients!
        sourceType: item.sourceType === 'recipe' && !item.isManual ? 'recipe' : 'staple',
        purchasedAt: nowIso,
      }))

      commit(
        (prev) => {
          const checkedIds = new Set(checked.map((c) => c.id))
          const dismissedAutoKeys = Array.from(
            new Set([
              ...prev.dismissedAutoKeys,
              ...checked.filter((c) => !c.isManual).map((c) => c.normalizedKey),
            ])
          )
          // Bought fresh items enter Kühlschrank; bought spices/oils/baking basics are automatically learned back into Gewürzregal!
          const nextFridge = new Set(prev.pantry.fridgeKeys)
          const nextDry = new Set(prev.pantry.dryStapleKeys)
          for (const item of checked) {
            if (isLongLastingIngredient(item.name, item.category)) {
              nextDry.add(item.normalizedKey)
            } else if (item.category === 'produce' || item.category === 'dairy' || item.category === 'meat') {
              nextFridge.add(item.normalizedKey)
            }
          }

          return {
            ...prev,
            dismissedAutoKeys,
            pantry: {
              dryStapleKeys: Array.from(nextDry),
              fridgeKeys: Array.from(nextFridge),
              updatedAt: nowIso,
            },
            shoppingItems: prev.shoppingItems.map((i) =>
              checkedIds.has(i.id) ? { ...i, deletedAt: nowIso, updatedAt: nowIso } : i
            ),
            purchaseHistory: [...prev.purchaseHistory, ...newRecords].slice(-600),
            spendHistory: actualSpend
              ? [
                  {
                    id: `spend-${Date.now()}`,
                    date: nowIso,
                    amount: actualSpend,
                    store: prev.settings.supermarket,
                    itemCount: checked.length,
                  },
                  ...prev.spendHistory,
                ].slice(0, 60)
              : prev.spendHistory,
            household: {
              ...prev.household,
              activeShopper:
                prev.household.activeShopper?.memberName === currentMember.name
                  ? null
                  : prev.household.activeShopper,
            },
          }
        },
        { undoable: true }
      )
      showToast(`Einkauf abgeschlossen (${checked.length} Artikel im Kühlschrank & Tracker)`, true)
    },
    [commit, currentMember.name, showToast]
  )

  const toggleShoppingNow = useCallback(() => {
    commit((prev) => ({
      ...prev,
      household: {
        ...prev.household,
        activeShopper: prev.household.activeShopper
          ? null
          : {
              memberName: currentMember.name,
              startedAt: new Date().toISOString(),
              store: prev.settings.supermarket,
            },
      },
    }))
  }, [commit, currentMember.name])

  // --- Household & Admin Actions ---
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
      commit((prev) => ({ ...prev, household: { ...prev.household, name } }))
    },
    [commit]
  )

  const addMember = useCallback(
    (name: string, avatar: string) => {
      commit((prev) => ({
        ...prev,
        household: {
          ...prev.household,
          members: [
            ...prev.household.members,
            {
              id: `m-${Date.now()}`,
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
      commit((prev) => ({
        ...prev,
        household: {
          ...prev.household,
          members: prev.household.members.map((m) => (m.id === memberId ? { ...m, name } : m)),
        },
      }))
    },
    [commit]
  )

  const removeMember = useCallback(
    (memberId: string) => {
      commit((prev) => {
        const remaining = prev.household.members.filter((m) => m.id !== memberId)
        if (remaining.length === 0) return prev
        return { ...prev, household: { ...prev.household, members: remaining } }
      })
    },
    [commit]
  )

  const joinHouseholdCode = useCallback(
    (code: string) => {
      commit((prev) => ({ ...prev, household: { ...prev.household, code } }))
      setSyncVersion((v) => v + 1)
      showToast(`Haushalt ${code} verbunden`)
    },
    [commit, showToast]
  )

  const reconnectSync = useCallback(() => setSyncVersion((v) => v + 1), [])

  const updateReminder = useCallback(
    (id: string, patch: Partial<ReminderSetting>) => {
      commit((prev) => ({
        ...prev,
        reminders: prev.reminders.map((r) => (r.id === id ? { ...r, ...patch } : r)),
      }))
    },
    [commit]
  )

  const addReminder = useCallback(
    (rem: ReminderSetting) => {
      commit((prev) => ({ ...prev, reminders: [...prev.reminders, rem] }))
    },
    [commit]
  )

  const deleteReminder = useCallback(
    (id: string) => {
      commit((prev) => ({ ...prev, reminders: prev.reminders.filter((r) => r.id !== id) }))
    },
    [commit]
  )

  const resetTrackerHistory = useCallback(
    (loadDemo: boolean) => {
      commit((prev) => ({
        ...prev,
        purchaseHistory: loadDemo ? createSamplePurchaseHistory() : [],
      }))
      showToast(loadDemo ? 'Beispiel-Analyse geladen' : 'Verbrauchsverlauf zurückgesetzt')
    },
    [commit, showToast]
  )

  const toggleTheme = useCallback(() => {
    setTheme((t) => (t === 'light' ? 'dark' : 'light'))
  }, [])

  return {
    state,
    livePlannedMeals,
    liveShoppingItems,
    currentMember,
    theme,
    syncStatus,
    syncError,
    toast,
    showToast,
    handleUndo,
    quickPlanRecipe,
    savePlanFromDetail,
    changePlannedServings,
    toggleMealCooked,
    removePlannedMeal,
    addMealToSlot,
    autoFillWeek,
    clearWeek,
    toggleVote,
    toggleFavorite,
    saveRecipe,
    deleteRecipe,
    updateSettings,
    applyPeopleToAll,
    toggleDryStaple,
    toggleFridgeItem,
    addFridgeItemsBulk,
    markEmptyAndBuy,
    addShoppingItem,
    toggleShoppingItem,
    updateShoppingItem,
    deleteShoppingItem,
    addEntireCollection,
    saveCustomCollection,
    completeShopping,
    toggleShoppingNow,
    selectMember,
    updateHouseholdName,
    addMember,
    renameMember,
    removeMember,
    joinHouseholdCode,
    reconnectSync,
    updateReminder,
    addReminder,
    deleteReminder,
    resetTrackerHistory,
    toggleTheme,
  }
}
