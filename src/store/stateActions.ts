import type {
  AppState,
  CategoryId,
  CustomItemTemplate,
  MealSlot,
  PlannedMeal,
  PurchaseRecord,
  Recipe,
  ShoppingItem,
  StoreType,
  SupermarketId,
  Unit,
  WeekTemplate,
} from '../types'
import { createId, secureRandomIndex } from '../utils/id'
import type { ScannedReceiptItem } from '../utils/receipt'
import {
  buildCanonicalKeySet,
  buildSyncedShoppingList,
  formatAmount,
  inferItemMeta,
  isExactCatalogMatch,
  isLongLastingIngredient,
  normalizeKey,
  resolveCanonicalCatalogKey,
} from '../utils/ingredients'
import { parseSingleQuickEntry } from '../utils/smartItemMeta'
import { getIsoWeekKey, resolveMealWeekKey } from '../utils/weekCalendar'
import { updatePantryWithTimestamps } from './pantryHelpers'

function syncOptsFromState(state: AppState) {
  return {
    planLayout: state.settings.planLayout,
    includeNextWeekInShopping: state.settings.includeNextWeekInShopping,
  }
}

function expandPantryRemovalKeys(
  existingKeys: string[],
  targetKeys: string[] | undefined
): string[] | undefined {
  if (!targetKeys || targetKeys.length === 0) return targetKeys
  const targetCanonical = buildCanonicalKeySet(targetKeys)
  const expanded = new Set<string>(targetKeys)
  for (const existing of existingKeys) {
    if (targetCanonical.has(existing) || targetCanonical.has(resolveCanonicalCatalogKey(existing))) {
      expanded.add(existing)
    }
  }
  return Array.from(expanded)
}

export interface SavePlanPayload {
  mealId?: string
  recipeId: string
  servings: number
  dayIndex: number
  weekKey?: string
  slot: MealSlot
  note: string
  ownedIngredientKeys?: string[]
  learnedSpicesToAdd?: string[]
  spicesToBuy?: string[]
  fridgeKeysToRemove?: string[]
}

export function applySavePlanFromDetail(
  prev: AppState,
  payload: SavePlanPayload,
  actorName: string,
  now = new Date().toISOString()
): AppState {
  const recipe = prev.recipes.find((r) => r.id === payload.recipeId && !r.deletedAt)
  const ingKeys = buildCanonicalKeySet(recipe?.ingredients.map((i) => normalizeKey(i.name)) ?? [])
  const dismissedAutoKeys = prev.dismissedAutoKeys.filter(
    (k) => !ingKeys.has(k) && !ingKeys.has(resolveCanonicalCatalogKey(k))
  )

  const pantry = updatePantryWithTimestamps(
    prev.pantry,
    {
      addDry: payload.learnedSpicesToAdd,
      removeDry: expandPantryRemovalKeys(prev.pantry.dryStapleKeys, payload.spicesToBuy),
      removeFridge: expandPantryRemovalKeys(prev.pantry.fridgeKeys, payload.fridgeKeysToRemove),
    },
    now
  )

  const mainId = payload.mealId ?? createId('plan')
  const targetWeekKey = payload.weekKey ?? getIsoWeekKey()

  let plannedMeals: PlannedMeal[]
  if (payload.mealId) {
    plannedMeals = prev.plannedMeals.map((m) => {
      if (m.id === payload.mealId) {
        return {
          ...m,
          servings: payload.servings,
          dayIndex: payload.dayIndex,
          weekKey: payload.weekKey ?? m.weekKey ?? targetWeekKey,
          slot: payload.slot,
          note: payload.note || undefined,
          ownedIngredientKeys: payload.ownedIngredientKeys ?? m.ownedIngredientKeys,
          updatedAt: now,
        }
      }
      return m
    })
  } else {
    plannedMeals = [
      ...prev.plannedMeals,
      {
        id: mainId,
        recipeId: payload.recipeId,
        dayIndex: payload.dayIndex,
        weekKey: targetWeekKey,
        slot: payload.slot,
        servings: payload.servings,
        note: payload.note || undefined,
        addedBy: actorName,
        cooked: false,
        ownedIngredientKeys: payload.ownedIngredientKeys ?? [],
        updatedAt: now,
      },
    ]
  }

  const shoppingItems = buildSyncedShoppingList(
    plannedMeals,
    prev.recipes,
    pantry,
    prev.shoppingItems,
    dismissedAutoKeys,
    syncOptsFromState(prev)
  )

  return { ...prev, pantry, plannedMeals, shoppingItems, dismissedAutoKeys }
}

export function applyMovePlannedMeal(
  prev: AppState,
  mealId: string,
  target: { dayIndex: number; slot?: MealSlot; weekKey?: string },
  now = new Date().toISOString()
): AppState {
  const daysCount = Math.max(1, prev.settings.daysCount)
  const clampedDay = Math.max(0, Math.min(daysCount - 1, target.dayIndex))
  const plannedMeals = prev.plannedMeals.map((m) =>
    m.id === mealId
      ? {
          ...m,
          dayIndex: clampedDay,
          ...(target.slot ? { slot: target.slot } : {}),
          ...(target.weekKey ? { weekKey: target.weekKey } : {}),
          updatedAt: now,
        }
      : m
  )
  const shoppingItems = buildSyncedShoppingList(
    plannedMeals,
    prev.recipes,
    prev.pantry,
    prev.shoppingItems,
    prev.dismissedAutoKeys,
    syncOptsFromState(prev)
  )
  return { ...prev, plannedMeals, shoppingItems }
}

function toBaseAmount(amount: number, unit: Unit): { baseAmount: number; baseUnit: Unit } {
  if (unit === 'kg') return { baseAmount: amount * 1000, baseUnit: 'g' }
  if (unit === 'l') return { baseAmount: amount * 1000, baseUnit: 'ml' }
  return { baseAmount: amount, baseUnit: unit }
}

export function applyToggleMealCooked(
  prev: AppState,
  mealId: string,
  now = new Date().toISOString()
): AppState {
  const targetMeal = prev.plannedMeals.find((m) => m.id === mealId)
  const becomingCooked = Boolean(targetMeal && !targetMeal.cooked)

  const plannedMeals = prev.plannedMeals.map((m) =>
    m.id === mealId ? { ...m, cooked: !m.cooked, updatedAt: now } : m
  )

  let pantry = prev.pantry
  let recipes = prev.recipes

  if (becomingCooked && targetMeal) {
    const recipe = prev.recipes.find((r) => r.id === targetMeal.recipeId && !r.deletedAt)
    if (recipe) {
      const openOnList = new Set(
        prev.shoppingItems.filter((i) => !i.deletedAt && !i.checked).map((i) => i.normalizedKey)
      )
      const factor = targetMeal.servings / Math.max(1, recipe.defaultServings)
      const learnedSpices: string[] = []
      const consumedFridgeKeys: string[] = []

      for (const ing of recipe.ingredients) {
        const k = normalizeKey(ing.name)
        const canonK = resolveCanonicalCatalogKey(k)
        if (isLongLastingIngredient(ing.name, ing.category)) {
          if (!openOnList.has(k)) learnedSpices.push(k)
          continue
        }

        // Remove consumed ingredients (including exact catalog synonyms like lachs/lachsfilet) when cooked
        const matchingFridgeKeys = prev.pantry.fridgeKeys.filter(
          (fk) => fk === k || resolveCanonicalCatalogKey(fk) === canonK
        )
        if (matchingFridgeKeys.length > 0) {
          const meta = inferItemMeta(ing.name, ing.category)
          const pack = meta.catalog?.pack
          const scaled = toBaseAmount(ing.amount * factor, ing.unit)
          const isSmallMultiUseAmount = Boolean(
            pack?.pantryCoversUpTo &&
              scaled.baseUnit === pack.baseUnit &&
              scaled.baseAmount <= pack.pantryCoversUpTo
          )
          if (!isSmallMultiUseAmount) {
            consumedFridgeKeys.push(...matchingFridgeKeys)
          }
        }
      }

      if (learnedSpices.length > 0 || consumedFridgeKeys.length > 0) {
        pantry = updatePantryWithTimestamps(
          prev.pantry,
          { addDry: learnedSpices, removeFridge: consumedFridgeKeys },
          now
        )
      }

      recipes = prev.recipes.map((r) =>
        r.id === recipe.id
          ? {
              ...r,
              cookedCount: (r.cookedCount ?? 0) + 1,
              lastCookedAt: now,
              updatedAt: now,
            }
          : r
      )
    }
  } else if (!becomingCooked && targetMeal) {
    // Re-opening a cooked meal reverts the cookedCount increment cleanly
    recipes = prev.recipes.map((r) =>
      r.id === targetMeal.recipeId && (r.cookedCount ?? 0) > 0
        ? {
            ...r,
            cookedCount: Math.max(0, (r.cookedCount ?? 0) - 1),
            updatedAt: now,
          }
        : r
    )
  }

  const shoppingItems = buildSyncedShoppingList(
    plannedMeals,
    recipes,
    pantry,
    prev.shoppingItems,
    prev.dismissedAutoKeys,
    syncOptsFromState(prev)
  )
  return { ...prev, recipes, pantry, plannedMeals, shoppingItems }
}

export function applyRemovePlannedMeal(
  prev: AppState,
  mealId: string,
  now = new Date().toISOString()
): AppState {
  const plannedMeals = prev.plannedMeals.map((m) =>
    m.id === mealId ? { ...m, deletedAt: now, updatedAt: now } : m
  )
  const shoppingItems = buildSyncedShoppingList(
    plannedMeals,
    prev.recipes,
    prev.pantry,
    prev.shoppingItems,
    prev.dismissedAutoKeys,
    syncOptsFromState(prev)
  )
  return { ...prev, plannedMeals, shoppingItems }
}

export function applyAutoFillWeek(
  prev: AppState,
  actorName: string,
  now = new Date().toISOString(),
  weekKey?: string
): AppState {
  const currentWeekKey = getIsoWeekKey()
  const targetWeekKey = weekKey ?? currentWeekKey
  const activeInWeek = prev.plannedMeals.filter(
    (m) =>
      !m.deletedAt &&
      (prev.settings.planLayout !== 'days' ||
        resolveMealWeekKey(m, currentWeekKey) === targetWeekKey)
  )
  const planned = [...prev.plannedMeals]
  const usedRecipeIds = new Set(activeInWeek.map((m) => m.recipeId))

  const liveRecipes = prev.recipes.filter((r) => !r.deletedAt)
  const nonBreakfast = liveRecipes.filter((r) => !r.tags.includes('Frühstück'))
  const effectivePool = nonBreakfast.length >= 3 ? nonBreakfast : liveRecipes

  const daysCount = Math.max(1, prev.settings.daysCount)
  const occupiedDays = new Set(activeInWeek.filter((m) => !m.cooked).map((m) => m.dayIndex))
  const emptyDayIndices: number[] = []
  for (let d = 0; d < daysCount; d++) {
    if (!occupiedDays.has(d)) emptyDayIndices.push(d)
  }

  const neededCount = Math.max(
    0,
    daysCount - activeInWeek.filter((m) => !m.cooked).length
  )

  for (let i = 0; i < neededCount; i++) {
    const candidates = effectivePool.filter((r) => !usedRecipeIds.has(r.id))
    const pool = candidates.length > 0 ? candidates : effectivePool
    if (pool.length === 0) break

    // Respect family votes first, then randomly pick among favorites or general pool via secureRandomIndex
    const voted = pool
      .filter((r) => (prev.votes[r.id]?.length ?? 0) > 0)
      .sort((a, b) => (prev.votes[b.id]?.length ?? 0) - (prev.votes[a.id]?.length ?? 0))
    const favorites = pool.filter((r) => Boolean(r.favorite))

    let pick: (typeof pool)[number]
    if (voted.length > 0) {
      const topVotes = prev.votes[voted[0].id]?.length ?? 0
      const topTied = voted.filter((r) => (prev.votes[r.id]?.length ?? 0) === topVotes)
      pick = topTied[secureRandomIndex(topTied.length)]
    } else if (favorites.length > 0 && secureRandomIndex(3) > 0) {
      pick = favorites[secureRandomIndex(favorites.length)]
    } else {
      pick = pool[secureRandomIndex(pool.length)]
    }

    usedRecipeIds.add(pick.id)
    const dayIndex =
      emptyDayIndices[i] !== undefined
        ? emptyDayIndices[i]
        : (activeInWeek.length + i) % daysCount
    planned.push({
      id: createId('plan-auto'),
      recipeId: pick.id,
      dayIndex,
      weekKey: targetWeekKey,
      slot: prev.settings.mealMode === 'single' ? 'main' : 'dinner',
      servings: prev.settings.peopleCount,
      addedBy: actorName,
      cooked: false,
      updatedAt: now,
    })
  }

  const shoppingItems = buildSyncedShoppingList(
    planned,
    prev.recipes,
    prev.pantry,
    prev.shoppingItems,
    [],
    syncOptsFromState(prev)
  )
  return { ...prev, plannedMeals: planned, shoppingItems, dismissedAutoKeys: [] }
}

export function applyDeleteRecipe(
  prev: AppState,
  recipeId: string,
  now = new Date().toISOString()
): AppState {
  // Tombstone deletion so custom recipes NEVER resurrect during multi-phone CRDT sync!
  const recipes = prev.recipes.map((r) =>
    r.id === recipeId ? { ...r, deletedAt: now, updatedAt: now } : r
  )
  const plannedMeals = prev.plannedMeals.map((m) =>
    m.recipeId === recipeId && !m.deletedAt ? { ...m, deletedAt: now, updatedAt: now } : m
  )
  const shoppingItems = buildSyncedShoppingList(
    plannedMeals,
    recipes,
    prev.pantry,
    prev.shoppingItems,
    prev.dismissedAutoKeys,
    syncOptsFromState(prev)
  )
  return { ...prev, recipes, plannedMeals, shoppingItems }
}

export function applySaveWeekTemplate(
  prev: AppState,
  name: string,
  emoji = '📋',
  now = new Date().toISOString(),
  weekKey?: string
): AppState {
  const currentWeekKey = getIsoWeekKey()
  const targetWeekKey = weekKey ?? currentWeekKey
  const openMeals = prev.plannedMeals.filter(
    (m) =>
      !m.deletedAt &&
      !m.cooked &&
      (prev.settings.planLayout !== 'days' ||
        !weekKey ||
        resolveMealWeekKey(m, currentWeekKey) === targetWeekKey)
  )
  if (openMeals.length === 0) return prev

  const tpl: WeekTemplate = {
    id: createId('tpl'),
    name: name.trim(),
    emoji,
    updatedAt: now,
    meals: openMeals.map((m) => ({
      recipeId: m.recipeId,
      dayIndex: m.dayIndex,
      slot: m.slot,
      servings: m.servings,
      note: m.note,
    })),
  }
  return { ...prev, weekTemplates: [tpl, ...(prev.weekTemplates ?? [])] }
}

export function applyLoadWeekTemplate(
  prev: AppState,
  templateId: string,
  actorName: string,
  now = new Date().toISOString(),
  weekKey?: string
): AppState {
  const tpl = (prev.weekTemplates ?? []).find((t) => t.id === templateId && !t.deletedAt)
  if (!tpl) return prev

  const currentWeekKey = getIsoWeekKey()
  const targetWeekKey = weekKey ?? currentWeekKey
  const liveRecipeIds = new Set(prev.recipes.filter((r) => !r.deletedAt).map((r) => r.id))
  const cleared = prev.plannedMeals.map((m) => {
    if (m.deletedAt || m.cooked) return m
    if (
      prev.settings.planLayout === 'days' &&
      weekKey &&
      resolveMealWeekKey(m, currentWeekKey) !== targetWeekKey
    ) {
      return m
    }
    return { ...m, deletedAt: now, updatedAt: now }
  })

  const instantiated: PlannedMeal[] = []
  for (const entry of tpl.meals) {
    if (!liveRecipeIds.has(entry.recipeId)) continue
    instantiated.push({
      id: createId('plan-tpl'),
      recipeId: entry.recipeId,
      dayIndex: entry.dayIndex,
      weekKey: targetWeekKey,
      slot: entry.slot,
      servings: prev.settings.peopleCount,
      note: entry.note,
      addedBy: actorName,
      cooked: false,
      updatedAt: now,
    })
  }

  const plannedMeals = [...cleared, ...instantiated]
  const shoppingItems = buildSyncedShoppingList(
    plannedMeals,
    prev.recipes,
    prev.pantry,
    prev.shoppingItems,
    [],
    syncOptsFromState(prev)
  )
  return { ...prev, plannedMeals, shoppingItems, dismissedAutoKeys: [] }
}

export function upsertCustomItemTemplate(
  existingList: CustomItemTemplate[] | undefined,
  template: Omit<CustomItemTemplate, 'updatedAt' | 'deletedAt'>,
  now: string
): CustomItemTemplate[] {
  const list = existingList ?? []
  const idx = list.findIndex((c) => c.id === template.id)
  const stamped: CustomItemTemplate = {
    ...template,
    updatedAt: now,
    deletedAt: undefined,
  }
  if (idx >= 0) {
    return list.map((c, i) => (i === idx ? stamped : c))
  }
  return [stamped, ...list].slice(0, 250)
}

export function applyAddShoppingItem(
  prev: AppState,
  payload: {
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
  },
  actorName: string,
  now = new Date().toISOString()
): { nextState: AppState; alreadyOnListNotice: boolean; addedKey: string } {
  const parsed =
    payload.amount === undefined && payload.sourceType !== 'recipe'
      ? parseSingleQuickEntry(payload.name)
      : null

  const cleanName = (parsed?.name ?? payload.name).trim()
  const key = normalizeKey(cleanName)
  if (!cleanName || !key) {
    return { nextState: prev, alreadyOnListNotice: false, addedKey: '' }
  }

  const targetListId = payload.listId?.trim() || undefined
  const meta = inferItemMeta(cleanName, payload.category, prev.customItems)
  const longLasting = isLongLastingIngredient(cleanName, payload.category)
  let alreadyOnListNotice = false

  const exactCatalog = isExactCatalogMatch(cleanName, meta.catalog)
  const displayName =
    meta.customItem?.name ??
    (exactCatalog && meta.catalog
      ? meta.catalog.name
      : cleanName.charAt(0).toUpperCase() + cleanName.slice(1))

  const explicitAmount = payload.amount ?? parsed?.explicitAmount
  const explicitUnit = payload.unit ?? parsed?.explicitUnit
  const specification = payload.specification ?? parsed?.specification ?? meta.customItem?.specification

  // Avoid silly "1 g Erdbeeren" when user types "einmal Erdbeeren" or "2x Erdbeeren"
  let resolvedUnit: Unit = explicitUnit ?? meta.defaultUnit ?? 'Stk'
  let amt: number
  if (
    explicitAmount !== undefined &&
    explicitUnit === undefined &&
    (meta.defaultUnit === 'g' || meta.defaultUnit === 'ml') &&
    explicitAmount < 20
  ) {
    resolvedUnit = 'Pack.'
    amt = explicitAmount
  } else {
    amt = explicitAmount ?? (explicitUnit ? 1 : meta.defaultAmount ?? 1)
  }

  const category = payload.category ?? meta.category
  const store = payload.store ?? meta.store
  const icon = payload.icon ?? meta.icon

  const canonKey = resolveCanonicalCatalogKey(key)
  const dismissedAutoKeys = targetListId
    ? prev.dismissedAutoKeys
    : prev.dismissedAutoKeys.filter(
        (k) => k !== key && resolveCanonicalCatalogKey(k) !== canonKey
      )

  // Putting an item on the main shopping list means it's needed/empty -> sync out of Kitchen pantry!
  const removeDry =
    !targetListId && longLasting
      ? prev.pantry.dryStapleKeys.filter(
          (k) => k === key || resolveCanonicalCatalogKey(k) === canonKey
        )
      : []
  const removeFridge = !targetListId
    ? prev.pantry.fridgeKeys.filter(
        (k) => k === key || resolveCanonicalCatalogKey(k) === canonKey
      )
    : []
  const pantry =
    removeDry.length > 0 || removeFridge.length > 0
      ? updatePantryWithTimestamps(prev.pantry, { removeDry, removeFridge }, now)
      : prev.pantry

  const sameList = (i: ShoppingItem) => (i.listId || undefined) === targetListId
  const openIdx = prev.shoppingItems.findIndex(
    (i) => !i.deletedAt && !i.checked && sameList(i) && i.normalizedKey === key
  )
  const checkedIdx =
    openIdx === -1
      ? prev.shoppingItems.findIndex(
          (i) => !i.deletedAt && i.checked && sameList(i) && i.normalizedKey === key
        )
      : -1

  let shoppingItems: ShoppingItem[]
  if (openIdx >= 0) {
    const existing = prev.shoppingItems[openIdx]
    if (longLasting && !targetListId) {
      alreadyOnListNotice = true
      shoppingItems = prev.shoppingItems
    } else {
      const existingUnit = existing.unit ?? resolvedUnit
      const increment =
        existingUnit === resolvedUnit
          ? amt
          : existingUnit === 'g' || existingUnit === 'ml'
            ? 250
            : 1
      const nextAmount = (existing.amount ?? 1) + increment
      shoppingItems = prev.shoppingItems.map((item, idx) =>
        idx === openIdx
          ? {
              ...item,
              amount: nextAmount,
              unit: existingUnit,
              displayAmount: formatAmount(nextAmount, existingUnit),
              specification: specification ?? item.specification,
              urgency: payload.urgency ?? item.urgency,
              photo: payload.photo ?? item.photo,
              icon: payload.icon ?? item.icon,
              isManual: true,
              sourceType: payload.sourceType ?? item.sourceType,
              updatedAt: now,
            }
          : item
      )
    }
  } else if (checkedIdx >= 0) {
    // Item was in cart ("Im Wagen") -> uncheck & bring right back onto the open shopping list!
    const prevChecked = prev.shoppingItems[checkedIdx]
    const reactivated: ShoppingItem = {
      ...prevChecked,
      name: displayName,
      amount: amt,
      unit: resolvedUnit,
      displayAmount: formatAmount(amt, resolvedUnit),
      specification: specification ?? prevChecked.specification,
      urgency: payload.urgency ?? prevChecked.urgency,
      photo: payload.photo ?? prevChecked.photo,
      listId: targetListId,
      category,
      store,
      icon,
      checked: false,
      checkedAt: undefined,
      isManual: true,
      sourceType: payload.sourceType ?? 'manual',
      addedBy: actorName,
      updatedAt: now,
    }
    shoppingItems = [
      reactivated,
      ...prev.shoppingItems.filter((_, idx) => idx !== checkedIdx),
    ]
  } else {
    const newItem: ShoppingItem = {
      id: createId(`manual-${key}`),
      name: displayName,
      normalizedKey: key,
      amount: amt,
      unit: resolvedUnit,
      displayAmount: formatAmount(amt, resolvedUnit),
      specification,
      urgency: payload.urgency,
      photo: payload.photo,
      listId: targetListId,
      category,
      store,
      checked: false,
      sourceRecipes: [],
      sourceType: payload.sourceType ?? 'manual',
      addedBy: actorName,
      isManual: true,
      icon,
      updatedAt: now,
    }
    shoppingItems = [newItem, ...prev.shoppingItems]
  }

  // Remember custom / non-catalog items in "Meine Sachen" across all household phones
  let customItems = prev.customItems
  if (!exactCatalog && payload.sourceType !== 'recipe') {
    const existingCustom = meta.customItem
    customItems = upsertCustomItemTemplate(
      prev.customItems,
      {
        id: key,
        name: displayName,
        icon: payload.icon ?? existingCustom?.icon ?? icon,
        defaultAmount: existingCustom?.defaultAmount ?? amt,
        defaultUnit: existingCustom?.defaultUnit ?? resolvedUnit,
        category: payload.category ?? existingCustom?.category ?? category,
        store: payload.store ?? existingCustom?.store ?? store,
        specification: specification ?? existingCustom?.specification,
      },
      now
    )
  }

  const mergedList = buildSyncedShoppingList(
    prev.plannedMeals,
    prev.recipes,
    pantry,
    shoppingItems,
    dismissedAutoKeys,
    syncOptsFromState(prev)
  )

  return {
    nextState: {
      ...prev,
      pantry,
      shoppingItems: mergedList,
      dismissedAutoKeys,
      customItems,
    },
    alreadyOnListNotice,
    addedKey: key,
  }
}

export function applyUpdateShoppingItem(
  prev: AppState,
  itemId: string,
  patch: Partial<ShoppingItem>,
  now = new Date().toISOString()
): AppState {
  let updatedTarget: ShoppingItem | null = null
  const shoppingItems = prev.shoppingItems.map((i) => {
    if (i.id !== itemId) return i
    const next: ShoppingItem = { ...i, ...patch, updatedAt: now }
    if (patch.amount !== undefined || patch.unit !== undefined) {
      next.displayAmount = formatAmount(next.amount, next.unit)
    }
    if ('listId' in patch) {
      next.listId = patch.listId || undefined
      if (next.listId) {
        next.isManual = true
      }
    }
    updatedTarget = next
    return next
  })

  if (!updatedTarget) return prev
  const target: ShoppingItem = updatedTarget

  // Persist customized icon / store / department / default unit into household's customItems
  // whenever user edits an item's metadata or when it's already a custom item
  const meta = inferItemMeta(target.name, undefined, prev.customItems)
  const exactCatalog = isExactCatalogMatch(target.name, meta.catalog)
  const metadataCustomized =
    patch.icon !== undefined ||
    patch.category !== undefined ||
    patch.store !== undefined

  let customItems = prev.customItems
  if (!exactCatalog || metadataCustomized || Boolean(meta.customItem)) {
    customItems = upsertCustomItemTemplate(
      prev.customItems,
      {
        id: target.normalizedKey,
        name: target.name,
        icon: target.icon,
        defaultAmount: target.amount ?? meta.defaultAmount ?? 1,
        defaultUnit: target.unit ?? meta.defaultUnit ?? 'Stk',
        category: target.category,
        store: target.store,
        specification: target.specification,
      },
      now
    )
  }

  return {
    ...prev,
    shoppingItems,
    customItems,
  }
}

export function applyCompleteShopping(
  prev: AppState,
  currentMemberName: string,
  actualSpend?: number,
  nowIso = new Date().toISOString(),
  listId?: string
): AppState {
  const targetListId = listId || undefined
  const checked = prev.shoppingItems.filter(
    (i) => !i.deletedAt && i.checked && (i.listId || undefined) === targetListId
  )
  if (checked.length === 0) return prev

  const newRecords: PurchaseRecord[] = checked.map((item) => ({
    id: createId('hist'),
    itemName: item.name,
    normalizedKey: item.normalizedKey,
    category: item.category,
    icon: item.icon,
    quantity: Math.max(1, Math.round(item.amount ?? 1)),
    unit: item.unit,
    sourceType: item.sourceType === 'recipe' && !item.isManual ? 'recipe' : 'staple',
    purchasedAt: nowIso,
  }))

  const checkedIds = new Set(checked.map((c) => c.id))
  const dismissedAutoKeys = targetListId
    ? prev.dismissedAutoKeys
    : Array.from(
        new Set([
          ...prev.dismissedAutoKeys,
          ...checked.filter((c) => !c.isManual).map((c) => c.normalizedKey),
        ])
      )

  const addDry: string[] = []
  const addFridge: string[] = []
  if (!targetListId) {
    for (const item of checked) {
      if (isLongLastingIngredient(item.name, item.category)) {
        addDry.push(item.normalizedKey)
      } else if (item.category !== 'household' && item.category !== 'drinks') {
        // All bought edible foods (produce, dairy, meat, bakery, canned, frozen, pantry) appear as "Da" in Kitchen!
        addFridge.push(item.normalizedKey)
      }
    }
  }

  const pantry =
    addDry.length > 0 || addFridge.length > 0
      ? updatePantryWithTimestamps(prev.pantry, { addDry, addFridge }, nowIso)
      : prev.pantry

  const clearsActiveShopper =
    !targetListId && prev.household.activeShopper?.memberName === currentMemberName

  return {
    ...prev,
    dismissedAutoKeys,
    pantry,
    shoppingItems: prev.shoppingItems.map((i) =>
      checkedIds.has(i.id) ? { ...i, deletedAt: nowIso, updatedAt: nowIso } : i
    ),
    purchaseHistory: targetListId
      ? prev.purchaseHistory
      : [...prev.purchaseHistory, ...newRecords].slice(-600),
    spendHistory: actualSpend
      ? [
          {
            id: createId('spend'),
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
      activeShopper: clearsActiveShopper ? null : prev.household.activeShopper,
      ...(clearsActiveShopper ? { activeShopperUpdatedAt: nowIso } : {}),
    },
  }
}

/**
 * Cancels an active shopping trip: moves every checked item in the target list
 * back onto the open shopping list (1 tap instead of manually unchecking each item)
 * and clears the current member's activeShopper banner.
 */
export function applyCancelShopping(
  prev: AppState,
  currentMemberName: string,
  listId?: string,
  nowIso = new Date().toISOString()
): { nextState: AppState; restoredCount: number } {
  const targetListId = listId || undefined
  let restoredCount = 0

  const shoppingItems = prev.shoppingItems.map((i) => {
    if (!i.deletedAt && i.checked && (i.listId || undefined) === targetListId) {
      restoredCount++
      return {
        ...i,
        checked: false,
        checkedAt: undefined,
        updatedAt: nowIso,
      }
    }
    return i
  })

  if (restoredCount === 0) {
    return { nextState: prev, restoredCount: 0 }
  }

  const clearsActiveShopper =
    !targetListId && prev.household.activeShopper?.memberName === currentMemberName

  return {
    restoredCount,
    nextState: {
      ...prev,
      shoppingItems,
      household: {
        ...prev.household,
        activeShopper: clearsActiveShopper ? null : prev.household.activeShopper,
        ...(clearsActiveShopper ? { activeShopperUpdatedAt: nowIso } : {}),
      },
    },
  }
}

export interface ReceiptScanCommitPayload {
  items: ScannedReceiptItem[]
  actualSpend?: number
  detectedStore?: SupermarketId
  updateKitchen: boolean
  updateShoppingList: boolean
  alsoCompleteCheckedItems?: boolean
}

/**
 * Applies a scanned Kassenbon / eBon screenshot to Kitchen pantry, Shopping List,
 * Purchase History, and Spend History in one conflict-free atomic update.
 */
export function applyReceiptScanToState(
  prev: AppState,
  payload: ReceiptScanCommitPayload,
  currentMemberName: string,
  nowIso = new Date().toISOString()
): AppState {
  const selected = payload.items.filter((i) => i.selected)
  const extraChecked = payload.alsoCompleteCheckedItems
    ? prev.shoppingItems.filter((i) => !i.deletedAt && i.checked && !i.listId)
    : []

  if (selected.length === 0 && extraChecked.length === 0 && !payload.actualSpend) {
    return prev
  }

  // 1. Update Kitchen ("Was ist da?")
  let pantry = prev.pantry
  if (payload.updateKitchen) {
    const addDry: string[] = []
    const addFridge: string[] = []

    for (const item of selected) {
      if (isLongLastingIngredient(item.name, item.category)) {
        addDry.push(item.normalizedKey)
      } else if (item.goesToKitchen && item.category !== 'household' && item.category !== 'drinks') {
        addFridge.push(item.normalizedKey)
      }
    }
    for (const cartItem of extraChecked) {
      if (isLongLastingIngredient(cartItem.name, cartItem.category)) {
        addDry.push(cartItem.normalizedKey)
      } else if (cartItem.category !== 'household' && cartItem.category !== 'drinks') {
        addFridge.push(cartItem.normalizedKey)
      }
    }

    if (addDry.length > 0 || addFridge.length > 0) {
      pantry = updatePantryWithTimestamps(prev.pantry, { addDry, addFridge }, nowIso)
    }
  }

  // 2. Update Shopping List (check off & clear matched items + optional checked cart items)
  const completedIds = new Set<string>()
  const boughtRecipeOrAutoKeys = new Set<string>(prev.dismissedAutoKeys)

  if (payload.updateShoppingList) {
    for (const item of selected) {
      for (const id of item.matchedShoppingItemIds) {
        completedIds.add(id)
      }
      boughtRecipeOrAutoKeys.add(item.normalizedKey)
    }
    for (const cartItem of extraChecked) {
      completedIds.add(cartItem.id)
      if (!cartItem.isManual) {
        boughtRecipeOrAutoKeys.add(cartItem.normalizedKey)
      }
    }
  }

  const dismissedAutoKeys = Array.from(boughtRecipeOrAutoKeys)
  const rawShopping = prev.shoppingItems.map((i) =>
    completedIds.has(i.id) ? { ...i, checked: true, deletedAt: nowIso, updatedAt: nowIso } : i
  )
  const shoppingItems = payload.updateShoppingList
    ? buildSyncedShoppingList(
        prev.plannedMeals,
        prev.recipes,
        pantry,
        rawShopping,
        dismissedAutoKeys,
        syncOptsFromState(prev)
      )
    : prev.shoppingItems

  // 3. Record purchase history (without double-counting items that were both in cart & on receipt)
  const recordedKeys = new Set<string>()
  const newRecords: PurchaseRecord[] = []

  for (const item of selected) {
    recordedKeys.add(item.normalizedKey)
    const matchedListEntry = prev.shoppingItems.find((s) =>
      item.matchedShoppingItemIds.includes(s.id)
    )
    newRecords.push({
      id: createId('hist'),
      itemName: item.name,
      normalizedKey: item.normalizedKey,
      category: item.category,
      icon: item.icon,
      quantity: Math.max(1, Math.round(item.quantity || 1)),
      unit: item.unit,
      sourceType:
        matchedListEntry && matchedListEntry.sourceType === 'recipe' && !matchedListEntry.isManual
          ? 'recipe'
          : 'staple',
      purchasedAt: nowIso,
    })
  }

  for (const cartItem of extraChecked) {
    if (recordedKeys.has(cartItem.normalizedKey)) continue
    recordedKeys.add(cartItem.normalizedKey)
    newRecords.push({
      id: createId('hist'),
      itemName: cartItem.name,
      normalizedKey: cartItem.normalizedKey,
      category: cartItem.category,
      icon: cartItem.icon,
      quantity: Math.max(1, Math.round(cartItem.amount ?? 1)),
      unit: cartItem.unit,
      sourceType: cartItem.sourceType === 'recipe' && !cartItem.isManual ? 'recipe' : 'staple',
      purchasedAt: nowIso,
    })
  }

  const totalItemCount = Math.max(1, newRecords.length)

  return {
    ...prev,
    dismissedAutoKeys,
    pantry,
    shoppingItems,
    purchaseHistory: [...prev.purchaseHistory, ...newRecords].slice(-600),
    spendHistory:
      payload.actualSpend && payload.actualSpend > 0
        ? [
            {
              id: createId('spend'),
              date: nowIso,
              amount: payload.actualSpend,
              store: payload.detectedStore ?? prev.settings.supermarket,
              itemCount: totalItemCount,
            },
            ...prev.spendHistory,
          ].slice(0, 60)
        : prev.spendHistory,
    household: {
      ...prev.household,
      activeShopper:
        prev.household.activeShopper?.memberName === currentMemberName
          ? null
          : prev.household.activeShopper,
    },
  }
}

export function applyUpdateRecipeFamilyNote(
  prev: AppState,
  recipeId: string,
  familyNote: string,
  nowIso = new Date().toISOString()
): AppState {
  const clean = familyNote.trim()
  return {
    ...prev,
    recipes: prev.recipes.map((r) =>
      r.id === recipeId
        ? {
            ...r,
            familyNote: clean || undefined,
            updatedAt: nowIso,
          }
        : r
    ),
  }
}

export function createQuickRecipe(title: string, defaultServings = 4): Recipe {
  const cleanTitle = title.trim()
  return {
    id: createId('custom'),
    title: cleanTitle,
    subtitle: 'Quick-Gericht',
    prepMinutes: 0,
    defaultServings: Math.max(1, Math.min(12, Math.round(defaultServings) || 4)),
    proteinGrams: 0,
    tier: 'normal',
    mealTypes: ['main', 'lunch', 'dinner'],
    tags: [],
    ingredients: [],
    steps: [],
    isCustom: true,
    favorite: false,
  }
}

export function applyQuickPlanNewDish(
  prev: AppState,
  title: string,
  target: { dayIndex: number; slot?: MealSlot; weekKey?: string },
  actorName: string,
  now = new Date().toISOString()
): AppState {
  const cleanTitle = title.trim()
  if (!cleanTitle) return prev

  const existing = prev.recipes.find(
    (r) => !r.deletedAt && r.title.trim().toLowerCase() === cleanTitle.toLowerCase()
  )
  const targetRecipe = existing ?? {
    ...createQuickRecipe(cleanTitle, prev.settings.peopleCount),
    updatedAt: now,
  }
  const recipes = existing ? prev.recipes : [targetRecipe, ...prev.recipes]

  return applySavePlanFromDetail(
    { ...prev, recipes },
    {
      recipeId: targetRecipe.id,
      servings: prev.settings.peopleCount,
      dayIndex: target.dayIndex,
      weekKey: target.weekKey,
      slot: target.slot ?? (prev.settings.mealMode === 'single' ? 'main' : 'dinner'),
      note: '',
    },
    actorName,
    now
  )
}

