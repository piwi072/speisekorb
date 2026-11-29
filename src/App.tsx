import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Bell,
  CalendarDays,
  ShoppingBasket,
  Users,
  UtensilsCrossed,
  X,
} from 'lucide-react'
import { DishDetailSheet } from './components/DishDetailSheet'
import { DishOverview } from './components/DishOverview'
import { HouseholdHub } from './components/HouseholdHub'
import { RecipeEditorModal } from './components/RecipeEditorModal'
import { ShoppingList } from './components/ShoppingList'
import { WeekPlanner } from './components/WeekPlanner'
import { createInitialState } from './data/defaultState'
import type {
  AppState,
  CategoryId,
  MealSlot,
  PlannedMeal,
  PlannerSettings,
  PurchaseRecord,
  Recipe,
  ReminderSetting,
  ShoppingItem,
  StarterPack,
  TabId,
  Unit,
} from './types'
import {
  buildSyncedShoppingList,
  inferCategoryAndIcon,
  normalizeKey,
} from './utils/ingredients'
import { getActiveReminderNow, sendLocalNotification } from './utils/notifications'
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
} from './utils/sync'
import { createSamplePurchaseHistory } from './utils/tracker'

const MEMBER_COLORS = ['#D8523A', '#2B7A54', '#C97E1B', '#3E6B89', '#7E5742', '#52796F']

export function App() {
  const [state, setState] = useState<AppState>(() => {
    const urlParams = getJoinParamsFromUrl()
    if (urlParams.sbUrl && urlParams.sbKey) {
      saveLocalSupabaseConfig(urlParams.sbUrl, urlParams.sbKey)
    }

    const saved = loadLocalState()
    if (saved && saved.version === 1) {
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

  const [activeTab, setActiveTab] = useState<TabId>(() => {
    const tabParam = getJoinParamsFromUrl().tab
    if (tabParam === 'shopping' || tabParam === 'plan' || tabParam === 'household' || tabParam === 'dishes') {
      return tabParam
    }
    return 'dishes'
  })

  const [currentMemberId, setCurrentMemberId] = useState<string>(() => {
    return loadCurrentMemberId() || 'm1'
  })

  const [theme, setTheme] = useState<'light' | 'dark'>(() => loadTheme())
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('local')
  const [syncError, setSyncError] = useState<string | null>(null)
  const [syncVersion, setSyncVersion] = useState(0)

  const [detailTarget, setDetailTarget] = useState<{ recipe: Recipe; meal?: PlannedMeal } | null>(
    null
  )
  const [editorTarget, setEditorTarget] = useState<{ open: boolean; recipe: Recipe | null }>({
    open: false,
    recipe: null,
  })
  const [dismissedAutoIds, setDismissedAutoIds] = useState<string[]>([])
  const [toast, setToast] = useState<string | null>(() => {
    const code = getJoinParamsFromUrl().code
    return code ? `Haushalt ${code} verbunden!` : null
  })
  const [dismissedReminderId, setDismissedReminderId] = useState<string | null>(null)
  const [nowTick, setNowTick] = useState(() => new Date())

  const syncClientRef = useRef<HouseholdSyncClient | null>(null)
  const toastTimerRef = useRef<number | null>(null)
  const notifiedReminderRef = useRef<string | null>(null)

  const showToast = useCallback((msg: string) => {
    setToast(msg)
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current)
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2800)
  }, [])

  const currentMember = useMemo(() => {
    return (
      state.household.members.find((m) => m.id === currentMemberId) ||
      state.household.members[0] || {
        id: 'm1',
        name: 'Haushalt',
        avatar: '🧑‍🍳',
        color: '#D8523A',
      }
    )
  }, [state.household.members, currentMemberId])

  // Clean URL query params after reading invite links
  useEffect(() => {
    const params = getJoinParamsFromUrl()
    if (params.code || params.sbUrl || params.sbKey) {
      const clean = new URL(window.location.href)
      clean.search = ''
      window.history.replaceState({}, '', clean.toString())
    }
    if (params.code) {
      const t = window.setTimeout(() => setToast(null), 3000)
      return () => window.clearTimeout(t)
    }
  }, [])

  // Apply light/dark theme attribute
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme)
    saveTheme(theme)
  }, [theme])

  // Persist locally on every state update
  useEffect(() => {
    saveLocalState(state)
  }, [state])

  // Realtime household sync connection
  useEffect(() => {
    const client = new HouseholdSyncClient()
    syncClientRef.current = client
    client.connect(
      state.household.code,
      (remoteState) => {
        setState((local) => {
          if (remoteState.updatedAt && remoteState.updatedAt > local.updatedAt) {
            return remoteState
          }
          return local
        })
      },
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

  // Periodic reminder tick (every 60s)
  useEffect(() => {
    const id = window.setInterval(() => setNowTick(new Date()), 60_000)
    return () => window.clearInterval(id)
  }, [])

  const activeReminder = useMemo(() => {
    const found = getActiveReminderNow(state.reminders, nowTick)
    if (!found || found.id === dismissedReminderId) return null
    return found
  }, [state.reminders, nowTick, dismissedReminderId])

  useEffect(() => {
    if (!activeReminder) return
    const key = `${activeReminder.id}-${nowTick.toDateString()}`
    if (notifiedReminderRef.current === key) return
    notifiedReminderRef.current = key
    const openCount = state.shoppingItems.filter((i) => !i.checked).length
    if (openCount > 0) {
      sendLocalNotification(
        `🛒 ${activeReminder.label}`,
        `${openCount} Artikel stehen auf eurer Speisekorb-Liste.`
      )
    }
  }, [activeReminder, nowTick, state.shoppingItems])

  // Centralized state updater that stamps updatedAt and schedules cloud sync
  const commitState = useCallback(
    (updater: (prev: AppState) => AppState) => {
      setState((prev) => {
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

  const rebuildShopping = useCallback(
    (
      plannedMeals: PlannedMeal[],
      recipes: Recipe[],
      pantryKeys: string[],
      existingItems: ShoppingItem[],
      dismissed: string[]
    ): ShoppingItem[] => {
      const dismissedSet = new Set(dismissed)
      return buildSyncedShoppingList(plannedMeals, recipes, pantryKeys, existingItems).filter(
        (item) => item.isManual || !dismissedSet.has(item.id)
      )
    },
    []
  )

  // --- Dish & Week Plan Actions ---
  const handleQuickPlanRecipe = (recipe: Recipe) => {
    commitState((prev) => {
      const usedDays = new Set(prev.plannedMeals.map((m) => m.dayIndex))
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
      }

      // Un-dismiss auto ingredients required by this newly added recipe
      const ingKeys = new Set(recipe.ingredients.map((i) => normalizeKey(i.name)))
      const nextDismissed = dismissedAutoIds.filter(
        (id) => !Array.from(ingKeys).some((k) => id.startsWith(`auto-${k}__`))
      )
      if (nextDismissed.length !== dismissedAutoIds.length) {
        setDismissedAutoIds(nextDismissed)
      }

      const plannedMeals = [...prev.plannedMeals, newMeal]
      const shoppingItems = rebuildShopping(
        plannedMeals,
        prev.recipes,
        prev.pantryKeys,
        prev.shoppingItems,
        nextDismissed
      )
      return { ...prev, plannedMeals, shoppingItems }
    })
    showToast(`${recipe.title} (${state.settings.peopleCount} Pers.) eingeplant`)
  }

  const handleSavePlanFromDetail = (payload: {
    mealId?: string
    recipeId: string
    servings: number
    dayIndex: number
    slot: MealSlot
    note: string
  }) => {
    commitState((prev) => {
      let plannedMeals: PlannedMeal[]
      if (payload.mealId) {
        plannedMeals = prev.plannedMeals.map((m) =>
          m.id === payload.mealId
            ? {
                ...m,
                servings: payload.servings,
                dayIndex: payload.dayIndex,
                slot: payload.slot,
                note: payload.note || undefined,
              }
            : m
        )
      } else {
        plannedMeals = [
          ...prev.plannedMeals,
          {
            id: `plan-${Date.now()}`,
            recipeId: payload.recipeId,
            dayIndex: payload.dayIndex,
            slot: payload.slot,
            servings: payload.servings,
            note: payload.note || undefined,
            addedBy: currentMember.name,
          },
        ]
      }

      const shoppingItems = rebuildShopping(
        plannedMeals,
        prev.recipes,
        prev.pantryKeys,
        prev.shoppingItems,
        dismissedAutoIds
      )
      return { ...prev, plannedMeals, shoppingItems }
    })
    showToast('Wochenplan & Einkaufsliste aktualisiert')
  }

  const handleChangePlannedServings = (mealId: string, servings: number) => {
    commitState((prev) => {
      const plannedMeals = prev.plannedMeals.map((m) =>
        m.id === mealId ? { ...m, servings } : m
      )
      const shoppingItems = rebuildShopping(
        plannedMeals,
        prev.recipes,
        prev.pantryKeys,
        prev.shoppingItems,
        dismissedAutoIds
      )
      return { ...prev, plannedMeals, shoppingItems }
    })
  }

  const handleRemovePlanned = (mealId: string) => {
    commitState((prev) => {
      const plannedMeals = prev.plannedMeals.filter((m) => m.id !== mealId)
      const shoppingItems = rebuildShopping(
        plannedMeals,
        prev.recipes,
        prev.pantryKeys,
        prev.shoppingItems,
        dismissedAutoIds
      )
      return { ...prev, plannedMeals, shoppingItems }
    })
    showToast('Gericht aus dem Plan entfernt')
  }

  const handleAddMealToSlot = (recipeId: string, dayIndex: number, slot: MealSlot) => {
    commitState((prev) => {
      const plannedMeals = [
        ...prev.plannedMeals,
        {
          id: `plan-${Date.now()}`,
          recipeId,
          dayIndex,
          slot,
          servings: prev.settings.peopleCount,
          addedBy: currentMember.name,
        },
      ]
      const shoppingItems = rebuildShopping(
        plannedMeals,
        prev.recipes,
        prev.pantryKeys,
        prev.shoppingItems,
        dismissedAutoIds
      )
      return { ...prev, plannedMeals, shoppingItems }
    })
    showToast('Gericht hinzugefügt — Zutaten ergänzt!')
  }

  const handleAutoFillWeek = () => {
    commitState((prev) => {
      const planned = [...prev.plannedMeals]
      const usedRecipeIds = new Set(planned.map((m) => m.recipeId))
      const tierPool = prev.recipes.filter((r) => {
        if (prev.settings.budgetTier === 'basic') return r.tier === 'basic'
        if (prev.settings.budgetTier === 'normal') return r.tier !== 'genuss'
        return true
      })
      const pool = tierPool.length >= 3 ? tierPool : prev.recipes

      for (let d = 0; d < prev.settings.daysCount; d++) {
        const hasMain = planned.some(
          (m) => m.dayIndex === d && (prev.settings.mealMode === 'single' || m.slot === 'dinner' || m.slot === 'main')
        )
        if (!hasMain) {
          const candidates = pool.filter(
            (r) => !usedRecipeIds.has(r.id) && !r.tags.includes('Frühstück')
          )
          const fallback = pool.filter((r) => !r.tags.includes('Frühstück'))
          const pickFrom = candidates.length > 0 ? candidates : fallback
          const pick = pickFrom[Math.floor(Math.random() * pickFrom.length)]
          if (pick) {
            usedRecipeIds.add(pick.id)
            planned.push({
              id: `plan-auto-${d}-${Date.now()}`,
              recipeId: pick.id,
              dayIndex: d,
              slot: prev.settings.mealMode === 'single' ? 'main' : 'dinner',
              servings: prev.settings.peopleCount,
              addedBy: currentMember.name,
            })
          }
        }
      }

      setDismissedAutoIds([])
      const shoppingItems = rebuildShopping(
        planned,
        prev.recipes,
        prev.pantryKeys,
        prev.shoppingItems,
        []
      )
      return { ...prev, plannedMeals: planned, shoppingItems }
    })
    showToast('Leere Tage passend zu eurer Stufe gefüllt!')
  }

  const handleClearWeek = () => {
    setDismissedAutoIds([])
    commitState((prev) => {
      const shoppingItems = rebuildShopping([], prev.recipes, prev.pantryKeys, prev.shoppingItems, [])
      return { ...prev, plannedMeals: [], shoppingItems }
    })
    showToast('Wochenplan geleert')
  }

  const handleUpdateSettings = (patch: Partial<PlannerSettings>) => {
    commitState((prev) => ({
      ...prev,
      settings: { ...prev.settings, ...patch },
    }))
  }

  const handleApplyPeopleToAll = (count: number) => {
    commitState((prev) => {
      const plannedMeals = prev.plannedMeals.map((m) => ({ ...m, servings: count }))
      const shoppingItems = rebuildShopping(
        plannedMeals,
        prev.recipes,
        prev.pantryKeys,
        prev.shoppingItems,
        dismissedAutoIds
      )
      return { ...prev, plannedMeals, shoppingItems }
    })
    showToast(`Alle geplanten Gerichte auf ${count} Pers. angepasst`)
  }

  const handleToggleFavorite = (recipeId: string) => {
    commitState((prev) => ({
      ...prev,
      recipes: prev.recipes.map((r) =>
        r.id === recipeId ? { ...r, favorite: !r.favorite } : r
      ),
    }))
  }

  const handleSaveRecipe = (recipe: Recipe) => {
    commitState((prev) => {
      const exists = prev.recipes.some((r) => r.id === recipe.id)
      const recipes = exists
        ? prev.recipes.map((r) => (r.id === recipe.id ? recipe : r))
        : [recipe, ...prev.recipes]
      const shoppingItems = rebuildShopping(
        prev.plannedMeals,
        recipes,
        prev.pantryKeys,
        prev.shoppingItems,
        dismissedAutoIds
      )
      return { ...prev, recipes, shoppingItems }
    })
    showToast(`„${recipe.title}“ gespeichert!`)
  }

  const handleDeleteRecipe = (recipeId: string) => {
    commitState((prev) => {
      const recipes = prev.recipes.filter((r) => r.id !== recipeId)
      const plannedMeals = prev.plannedMeals.filter((m) => m.recipeId !== recipeId)
      const shoppingItems = rebuildShopping(
        plannedMeals,
        recipes,
        prev.pantryKeys,
        prev.shoppingItems,
        dismissedAutoIds
      )
      return { ...prev, recipes, plannedMeals, shoppingItems }
    })
    showToast('Gericht gelöscht')
  }

  const handleTogglePantry = (name: string) => {
    const key = normalizeKey(name)
    commitState((prev) => {
      const exists = prev.pantryKeys.includes(key)
      const pantryKeys = exists
        ? prev.pantryKeys.filter((k) => k !== key)
        : [...prev.pantryKeys, key]
      const shoppingItems = rebuildShopping(
        prev.plannedMeals,
        prev.recipes,
        pantryKeys,
        prev.shoppingItems,
        dismissedAutoIds
      )
      return { ...prev, pantryKeys, shoppingItems }
    })
  }

  // --- Shopping List Actions ---
  const handleToggleShoppingItem = (itemId: string) => {
    commitState((prev) => ({
      ...prev,
      shoppingItems: prev.shoppingItems.map((item) =>
        item.id === itemId
          ? {
              ...item,
              checked: !item.checked,
              checkedAt: !item.checked ? new Date().toISOString() : undefined,
            }
          : item
      ),
    }))
  }

  const handleAddManualItem = (payload: {
    name: string
    amount?: number
    unit?: Unit
    specification?: string
    category?: CategoryId
  }) => {
    const cleanName = payload.name.trim()
    if (!cleanName) return
    const key = normalizeKey(cleanName)
    const meta = inferCategoryAndIcon(cleanName, payload.category)

    commitState((prev) => {
      // If identical unchecked item already exists, bump its amount instead of duplicating
      const existing = prev.shoppingItems.find(
        (i) => !i.checked && i.normalizedKey === key
      )
      if (existing) {
        return {
          ...prev,
          shoppingItems: prev.shoppingItems.map((i) =>
            i.id === existing.id
              ? {
                  ...i,
                  amount: (i.amount ?? 1) + (payload.amount ?? 1),
                }
              : i
          ),
        }
      }

      const newItem: ShoppingItem = {
        id: `manual-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: cleanName.charAt(0).toUpperCase() + cleanName.slice(1),
        normalizedKey: key,
        amount: payload.amount ?? 1,
        unit: payload.unit ?? 'Stk',
        specification: payload.specification,
        category: payload.category ?? meta.category,
        checked: false,
        sourceRecipes: [],
        addedBy: currentMember.name,
        isManual: true,
        estimatedPrice: meta.estimatedPrice,
        icon: meta.icon,
      }
      return { ...prev, shoppingItems: [newItem, ...prev.shoppingItems] }
    })
    showToast(`${cleanName} hinzugefügt`)
  }

  const handleUpdateShoppingItem = (itemId: string, patch: Partial<ShoppingItem>) => {
    commitState((prev) => ({
      ...prev,
      shoppingItems: prev.shoppingItems.map((i) => (i.id === itemId ? { ...i, ...patch } : i)),
    }))
  }

  const handleDeleteShoppingItem = (itemId: string) => {
    if (itemId.startsWith('auto-')) {
      setDismissedAutoIds((prev) => [...prev, itemId])
    }
    commitState((prev) => ({
      ...prev,
      shoppingItems: prev.shoppingItems.filter((i) => i.id !== itemId),
    }))
  }

  const handleAddPackItem = (packId: string, itemName: string) => {
    const pack = state.starterPacks.find((p) => p.id === packId)
    const entry = pack?.items.find((i) => i.name === itemName)
    if (!entry) return
    handleAddManualItem({
      name: entry.name,
      amount: entry.amount,
      unit: entry.unit,
      specification: entry.specification,
      category: entry.category,
    })
  }

  const handleAddEntirePack = (packId: string) => {
    const pack = state.starterPacks.find((p) => p.id === packId)
    if (!pack) return
    let added = 0
    commitState((prev) => {
      const openKeys = new Set(
        prev.shoppingItems.filter((i) => !i.checked).map((i) => i.normalizedKey)
      )
      const additions: ShoppingItem[] = []
      for (const entry of pack.items) {
        const key = normalizeKey(entry.name)
        if (openKeys.has(key)) continue
        added++
        additions.push({
          id: `manual-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          name: entry.name,
          normalizedKey: key,
          amount: entry.amount ?? 1,
          unit: entry.unit ?? 'Stk',
          specification: entry.specification,
          category: entry.category,
          checked: false,
          sourceRecipes: [],
          addedBy: currentMember.name,
          isManual: true,
          estimatedPrice: entry.estimatedPrice ?? 1.8,
          icon: entry.icon,
        })
      }
      return { ...prev, shoppingItems: [...additions, ...prev.shoppingItems] }
    })
    if (added > 0) {
      showToast(`${pack.name}: ${added} Artikel hinzugefügt!`)
    }
  }

  const handleSaveCustomPack = (pack: StarterPack) => {
    commitState((prev) => ({
      ...prev,
      starterPacks: [pack, ...prev.starterPacks],
    }))
    showToast(`Paket „${pack.name}“ gespeichert`)
  }

  const handleCompleteShopping = (actualSpend?: number) => {
    const checked = state.shoppingItems.filter((i) => i.checked)
    if (checked.length === 0) return

    const checkedAutoIds = checked.filter((i) => !i.isManual).map((i) => i.id)
    if (checkedAutoIds.length > 0) {
      setDismissedAutoIds((prev) => Array.from(new Set([...prev, ...checkedAutoIds])))
    }

    const nowIso = new Date().toISOString()
    const newRecords: PurchaseRecord[] = checked.map((item) => ({
      id: `hist-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      itemName: item.name,
      normalizedKey: item.normalizedKey,
      category: item.category,
      icon: item.icon,
      quantity: 1,
      unit: item.unit,
      purchasedAt: nowIso,
      price: item.estimatedPrice,
    }))

    commitState((prev) => ({
      ...prev,
      shoppingItems: prev.shoppingItems.filter((i) => !i.checked),
      purchaseHistory: [...prev.purchaseHistory, ...newRecords].slice(-500),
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
          ].slice(0, 50)
        : prev.spendHistory,
      household: {
        ...prev.household,
        activeShopper:
          prev.household.activeShopper?.memberName === currentMember.name
            ? null
            : prev.household.activeShopper,
      },
    }))
    showToast(`Einkauf abgeschlossen (${checked.length} Artikel im Tracker gespeichert)!`)
  }

  const handleToggleShoppingNow = () => {
    commitState((prev) => ({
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
  }

  // --- Household & Reminder Actions ---
  const handleSelectMember = (memberId: string) => {
    setCurrentMemberId(memberId)
    saveCurrentMemberId(memberId)
    const found = state.household.members.find((m) => m.id === memberId)
    if (found) showToast(`Aktiv als ${found.name}`)
  }

  const handleAddMember = (name: string, avatar: string) => {
    commitState((prev) => {
      const nextMembers = [
        ...prev.household.members,
        {
          id: `m-${Date.now()}`,
          name,
          avatar,
          color: MEMBER_COLORS[prev.household.members.length % MEMBER_COLORS.length],
        },
      ]
      return {
        ...prev,
        household: { ...prev.household, members: nextMembers },
      }
    })
  }

  const handleRenameMember = (memberId: string, name: string) => {
    commitState((prev) => ({
      ...prev,
      household: {
        ...prev.household,
        members: prev.household.members.map((m) => (m.id === memberId ? { ...m, name } : m)),
      },
    }))
  }

  const handleRemoveMember = (memberId: string) => {
    commitState((prev) => {
      const remaining = prev.household.members.filter((m) => m.id !== memberId)
      if (remaining.length === 0) return prev
      return {
        ...prev,
        household: { ...prev.household, members: remaining },
      }
    })
  }

  const handleJoinHouseholdCode = (code: string) => {
    commitState((prev) => ({
      ...prev,
      household: { ...prev.household, code },
    }))
    setSyncVersion((v) => v + 1)
    showToast(`Mit Haushalt ${code} verbunden`)
  }

  const openShoppingCount = state.shoppingItems.filter((i) => !i.checked).length

  return (
    <div className="app-shell">
      {/* Sticky Top Header */}
      <header className="app-header">
        <div className="app-header-inner">
          <div className="brand">
            <img src="./icon-192.png" alt="Speisekorb Logo" className="brand-logo" />
            <div className="brand-text">
              <span className="brand-name">Speisekorb</span>
              <span className="brand-sub">
                {state.household.name} · {state.settings.peopleCount}{' '}
                {state.settings.peopleCount === 1 ? 'Person' : 'Personen'}
              </span>
            </div>
          </div>

          <nav className="desktop-nav" aria-label="Hauptnavigation">
            <button
              type="button"
              className={`desktop-nav-btn ${activeTab === 'dishes' ? 'active' : ''}`}
              onClick={() => setActiveTab('dishes')}
            >
              <UtensilsCrossed size={16} />
              Gerichte
            </button>
            <button
              type="button"
              className={`desktop-nav-btn ${activeTab === 'plan' ? 'active' : ''}`}
              onClick={() => setActiveTab('plan')}
            >
              <CalendarDays size={16} />
              Wochenplan
            </button>
            <button
              type="button"
              className={`desktop-nav-btn ${activeTab === 'shopping' ? 'active' : ''}`}
              onClick={() => setActiveTab('shopping')}
            >
              <ShoppingBasket size={16} />
              Einkaufen
              {openShoppingCount > 0 && (
                <span className="nav-badge-inline">{openShoppingCount}</span>
              )}
            </button>
            <button
              type="button"
              className={`desktop-nav-btn ${activeTab === 'household' ? 'active' : ''}`}
              onClick={() => setActiveTab('household')}
            >
              <Users size={16} />
              Haushalt
            </button>
          </nav>

          <div className="header-actions">
            <button
              type="button"
              className="sync-pill"
              onClick={() => setActiveTab('household')}
              title="Sync-Status & Haushalt"
            >
              <span className={`sync-dot ${syncStatus}`} />
              <span>{syncStatus === 'synced' ? 'Live' : 'Lokal'}</span>
            </button>
            <button
              type="button"
              className="member-pill"
              onClick={() => setActiveTab('household')}
              title="Profil wechseln"
            >
              <span
                className="member-avatar-sm"
                style={{ background: `${currentMember.color}22` }}
              >
                {currentMember.avatar}
              </span>
              <span>{currentMember.name}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="app-main">
        {/* Due Shopping Reminder Banner */}
        {activeReminder && (
          <div className="banner banner-reminder">
            <div className="banner-text">
              <Bell size={18} color="var(--ochre)" />
              <span>
                <strong>{activeReminder.label}</strong> ({activeReminder.time} Uhr) —{' '}
                {openShoppingCount > 0
                  ? `${openShoppingCount} Artikel auf eurer Liste.`
                  : 'Aktuell ist die Liste leer.'}
              </span>
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              {activeTab !== 'shopping' && (
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => setActiveTab('shopping')}
                >
                  Liste öffnen
                </button>
              )}
              <button
                type="button"
                className="btn btn-ghost btn-icon"
                aria-label="Reminder ausblenden"
                onClick={() => setDismissedReminderId(activeReminder.id)}
              >
                <X size={16} />
              </button>
            </div>
          </div>
        )}

        {activeTab === 'dishes' && (
          <DishOverview
            recipes={state.recipes}
            plannedMeals={state.plannedMeals}
            pantryKeys={state.pantryKeys}
            defaultServings={state.settings.peopleCount}
            budgetTier={state.settings.budgetTier}
            onOpenDetail={(recipe) => {
              const existing = state.plannedMeals.find((m) => m.recipeId === recipe.id)
              setDetailTarget({ recipe, meal: existing })
            }}
            onQuickPlan={handleQuickPlanRecipe}
            onChangePlannedServings={handleChangePlannedServings}
            onRemovePlanned={handleRemovePlanned}
            onToggleFavorite={handleToggleFavorite}
            onOpenNewRecipe={() => setEditorTarget({ open: true, recipe: null })}
            onJumpToShopping={() => setActiveTab('shopping')}
          />
        )}

        {activeTab === 'plan' && (
          <WeekPlanner
            settings={state.settings}
            recipes={state.recipes}
            plannedMeals={state.plannedMeals}
            shoppingItems={state.shoppingItems}
            pantryKeys={state.pantryKeys}
            onUpdateSettings={handleUpdateSettings}
            onApplyPeopleToAll={handleApplyPeopleToAll}
            onOpenDishDetail={(recipe, meal) => setDetailTarget({ recipe, meal })}
            onAddMealToSlot={handleAddMealToSlot}
            onRemoveMeal={handleRemovePlanned}
            onAutoFillWeek={handleAutoFillWeek}
            onClearWeek={handleClearWeek}
            onTogglePantryKey={handleTogglePantry}
            onJumpToShopping={() => setActiveTab('shopping')}
          />
        )}

        {activeTab === 'shopping' && (
          <ShoppingList
            items={state.shoppingItems}
            supermarket={state.settings.supermarket}
            starterPacks={state.starterPacks}
            purchaseHistory={state.purchaseHistory}
            pantryKeys={state.pantryKeys}
            activeShopper={state.household.activeShopper}
            currentMemberName={currentMember.name}
            onChangeSupermarket={(store) => handleUpdateSettings({ supermarket: store })}
            onToggleItem={handleToggleShoppingItem}
            onAddManualItem={handleAddManualItem}
            onUpdateItem={handleUpdateShoppingItem}
            onDeleteItem={handleDeleteShoppingItem}
            onAddPackItem={handleAddPackItem}
            onAddEntirePack={handleAddEntirePack}
            onSaveCustomPack={handleSaveCustomPack}
            onCompleteShopping={handleCompleteShopping}
            onToggleShoppingNow={handleToggleShoppingNow}
            onNotifyToast={showToast}
          />
        )}

        {activeTab === 'household' && (
          <HouseholdHub
            state={state}
            currentMemberId={currentMember.id}
            syncStatus={syncStatus}
            syncError={syncError}
            theme={theme}
            onSelectMember={handleSelectMember}
            onUpdateHouseholdName={(name) =>
              commitState((prev) => ({
                ...prev,
                household: { ...prev.household, name },
              }))
            }
            onAddMember={handleAddMember}
            onRenameMember={handleRenameMember}
            onRemoveMember={handleRemoveMember}
            onJoinHouseholdCode={handleJoinHouseholdCode}
            onReconnectSync={() => setSyncVersion((v) => v + 1)}
            onToggleReminder={(id) =>
              commitState((prev) => ({
                ...prev,
                reminders: prev.reminders.map((r) =>
                  r.id === id ? { ...r, enabled: !r.enabled } : r
                ),
              }))
            }
            onUpdateReminder={(id, patch) =>
              commitState((prev) => ({
                ...prev,
                reminders: prev.reminders.map((r) => (r.id === id ? { ...r, ...patch } : r)),
              }))
            }
            onAddReminder={(rem: ReminderSetting) =>
              commitState((prev) => ({
                ...prev,
                reminders: [...prev.reminders, rem],
              }))
            }
            onDeleteReminder={(id) =>
              commitState((prev) => ({
                ...prev,
                reminders: prev.reminders.filter((r) => r.id !== id),
              }))
            }
            onTogglePantry={handleTogglePantry}
            onResetTrackerHistory={(loadDemo) => {
              commitState((prev) => ({
                ...prev,
                purchaseHistory: loadDemo ? createSamplePurchaseHistory() : [],
              }))
              showToast(loadDemo ? 'Beispieldaten geladen' : 'Verbrauchsverlauf geleert')
            }}
            onToggleTheme={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
            onNotifyToast={showToast}
          />
        )}
      </main>

      {/* Mobile Bottom Navigation */}
      <nav className="bottom-nav" aria-label="Mobile Navigation">
        <button
          type="button"
          className={`bottom-nav-btn ${activeTab === 'dishes' ? 'active' : ''}`}
          onClick={() => setActiveTab('dishes')}
        >
          <UtensilsCrossed size={21} />
          <span>Gerichte</span>
        </button>
        <button
          type="button"
          className={`bottom-nav-btn ${activeTab === 'plan' ? 'active' : ''}`}
          onClick={() => setActiveTab('plan')}
        >
          <CalendarDays size={21} />
          <span>Plan</span>
        </button>
        <button
          type="button"
          className={`bottom-nav-btn ${activeTab === 'shopping' ? 'active' : ''}`}
          onClick={() => setActiveTab('shopping')}
        >
          <ShoppingBasket size={21} />
          <span>Einkaufen</span>
          {openShoppingCount > 0 && <span className="nav-badge">{openShoppingCount}</span>}
        </button>
        <button
          type="button"
          className={`bottom-nav-btn ${activeTab === 'household' ? 'active' : ''}`}
          onClick={() => setActiveTab('household')}
        >
          <Users size={21} />
          <span>Haushalt</span>
        </button>
      </nav>

      {/* Dish Detail & Cooking Mode Modal */}
      {detailTarget && (
        <DishDetailSheet
          recipe={
            state.recipes.find((r) => r.id === detailTarget.recipe.id) ?? detailTarget.recipe
          }
          existingPlan={detailTarget.meal}
          defaultServings={state.settings.peopleCount}
          daysCount={state.settings.daysCount}
          mealMode={state.settings.mealMode}
          pantryKeys={state.pantryKeys}
          onClose={() => setDetailTarget(null)}
          onSavePlan={handleSavePlanFromDetail}
          onRemovePlan={handleRemovePlanned}
          onTogglePantry={handleTogglePantry}
          onToggleFavorite={handleToggleFavorite}
          onEditRecipe={(r) => {
            setDetailTarget(null)
            setEditorTarget({ open: true, recipe: r })
          }}
          onDeleteRecipe={(id) => {
            handleDeleteRecipe(id)
            setDetailTarget(null)
          }}
        />
      )}

      {/* Custom Recipe & URL/Text Import Modal */}
      {editorTarget.open && (
        <RecipeEditorModal
          initialRecipe={editorTarget.recipe}
          onClose={() => setEditorTarget({ open: false, recipe: null })}
          onSave={handleSaveRecipe}
        />
      )}

      {/* Toast */}
      {toast && (
        <div className="toast" role="status" aria-live="polite">
          {toast}
        </div>
      )}
    </div>
  )
}

export default App
