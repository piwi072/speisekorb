import type {
  AppState,
  CategoryId,
  MealSlot,
  PlannedMeal,
  PurchaseRecord,
  ShoppingItem,
  StoreType,
  SupermarketId,
  Unit,
  WeekTemplate,
} from '../types'
import { createId, secureRandomIndex } from '../utils/id'
import type { ScannedReceiptItem } from '../utils/receipt'
import {
  buildSyncedShoppingList,
  formatAmount,
  inferItemMeta,
  isLongLastingIngredient,
  normalizeKey,
} from '../utils/ingredients'
import { updatePantryWithTimestamps } from './pantryHelpers'

export interface SavePlanPayload {
  mealId?: string
  recipeId: string
  servings: number
  dayIndex: number
  slot: MealSlot
  note: string
  cookForTwoDays?: boolean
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
  const ingKeys = new Set(recipe?.ingredients.map((i) => normalizeKey(i.name)) ?? [])
  const dismissedAutoKeys = prev.dismissedAutoKeys.filter((k) => !ingKeys.has(k))

  const pantry = updatePantryWithTimestamps(
    prev.pantry,
    {
      addDry: payload.learnedSpicesToAdd,
      removeDry: payload.spicesToBuy,
      removeFridge: payload.fridgeKeysToRemove,
    },
    now
  )

  const mainId = payload.mealId ?? createId('plan')
  const daysCount = Math.max(1, prev.settings.daysCount)
  const nextDayIndex = (payload.dayIndex + 1) % daysCount
  const existingLeftover = prev.plannedMeals.find(
    (m) => !m.deletedAt && m.parentMealId === mainId
  )

  let plannedMeals: PlannedMeal[]
  if (payload.mealId) {
    plannedMeals = prev.plannedMeals.map((m) => {
      if (m.id === payload.mealId) {
        return {
          ...m,
          servings: payload.servings,
          dayIndex: payload.dayIndex,
          slot: payload.slot,
          note: payload.note || undefined,
          ownedIngredientKeys: payload.ownedIngredientKeys ?? m.ownedIngredientKeys,
          updatedAt: now,
        }
      }
      if (m.parentMealId === payload.mealId && payload.cookForTwoDays === false && !m.deletedAt) {
        return { ...m, deletedAt: now, updatedAt: now }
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
        slot: payload.slot,
        servings: payload.servings,
        note:
          payload.note ||
          (payload.cookForTwoDays ? 'Für 2 Tage gekocht' : undefined),
        addedBy: actorName,
        cooked: false,
        ownedIngredientKeys: payload.ownedIngredientKeys ?? [],
        updatedAt: now,
      },
    ]
  }

  if (payload.cookForTwoDays && !existingLeftover) {
    plannedMeals = [
      ...plannedMeals,
      {
        id: createId('plan-leftover'),
        recipeId: payload.recipeId,
        dayIndex: nextDayIndex,
        slot: payload.slot,
        servings: Math.max(1, Math.round(payload.servings / 2)),
        note: 'Reste vom Vortag · schon mitgekauft',
        addedBy: actorName,
        cooked: false,
        isLeftover: true,
        parentMealId: mainId,
        updatedAt: now,
      },
    ]
  }

  const shoppingItems = buildSyncedShoppingList(
    plannedMeals,
    prev.recipes,
    pantry,
    prev.shoppingItems,
    dismissedAutoKeys
  )

  return { ...prev, pantry, plannedMeals, shoppingItems, dismissedAutoKeys }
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
        if (isLongLastingIngredient(ing.name, ing.category)) {
          if (!openOnList.has(k)) learnedSpices.push(k)
          continue
        }

        // Remove consumed ingredients from Kitchen pantry when the meal is cooked
        if (!targetMeal.isLeftover && prev.pantry.fridgeKeys.includes(k)) {
          const meta = inferItemMeta(ing.name, ing.category)
          const pack = meta.catalog?.pack
          const scaled = toBaseAmount(ing.amount * factor, ing.unit)
          const isSmallMultiUseAmount = Boolean(
            pack?.pantryCoversUpTo &&
              scaled.baseUnit === pack.baseUnit &&
              scaled.baseAmount <= pack.pantryCoversUpTo
          )
          if (!isSmallMultiUseAmount) {
            consumedFridgeKeys.push(k)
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

      if (!targetMeal.isLeftover) {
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
    }
  }

  const shoppingItems = buildSyncedShoppingList(
    plannedMeals,
    recipes,
    pantry,
    prev.shoppingItems,
    prev.dismissedAutoKeys
  )
  return { ...prev, recipes, pantry, plannedMeals, shoppingItems }
}

export function applyRemovePlannedMeal(
  prev: AppState,
  mealId: string,
  now = new Date().toISOString()
): AppState {
  const plannedMeals = prev.plannedMeals.map((m) =>
    m.id === mealId || (m.parentMealId === mealId && !m.deletedAt)
      ? { ...m, deletedAt: now, updatedAt: now }
      : m
  )
  const shoppingItems = buildSyncedShoppingList(
    plannedMeals,
    prev.recipes,
    prev.pantry,
    prev.shoppingItems,
    prev.dismissedAutoKeys
  )
  return { ...prev, plannedMeals, shoppingItems }
}

export function applyAutoFillWeek(
  prev: AppState,
  actorName: string,
  now = new Date().toISOString()
): AppState {
  const active = prev.plannedMeals.filter((m) => !m.deletedAt)
  const planned = [...prev.plannedMeals]
  const usedRecipeIds = new Set(active.map((m) => m.recipeId))

  const liveRecipes = prev.recipes.filter((r) => !r.deletedAt)
  const nonBreakfast = liveRecipes.filter((r) => !r.tags.includes('Frühstück'))

  const pool = [...nonBreakfast]
    .filter((r) => (prev.settings.budgetTier === 'basic' ? r.tier === 'basic' : true))
    .sort((a, b) => {
      const voteDiff = (prev.votes[b.id]?.length ?? 0) - (prev.votes[a.id]?.length ?? 0)
      if (voteDiff !== 0) return voteDiff
      return Number(Boolean(b.favorite)) - Number(Boolean(a.favorite))
    })

  const effectivePool = pool.length >= 3 ? pool : nonBreakfast
  const neededCount = Math.max(
    0,
    prev.settings.daysCount - active.filter((m) => !m.cooked).length
  )

  for (let i = 0; i < neededCount; i++) {
    const candidates = effectivePool.filter((r) => !usedRecipeIds.has(r.id))
    const pickFrom = candidates.length > 0 ? candidates : effectivePool
    const pick = pickFrom[0] ?? pickFrom[secureRandomIndex(pickFrom.length)]
    if (!pick) break
    usedRecipeIds.add(pick.id)
    planned.push({
      id: createId('plan-auto'),
      recipeId: pick.id,
      dayIndex: (active.length + i) % Math.max(1, prev.settings.daysCount),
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
    []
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
    prev.dismissedAutoKeys
  )
  return { ...prev, recipes, plannedMeals, shoppingItems }
}

export function applySaveWeekTemplate(
  prev: AppState,
  name: string,
  emoji = '📋',
  now = new Date().toISOString()
): AppState {
  const openMeals = prev.plannedMeals.filter((m) => !m.deletedAt && !m.cooked)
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
      isLeftover: m.isLeftover,
    })),
  }
  return { ...prev, weekTemplates: [tpl, ...(prev.weekTemplates ?? [])] }
}

export function applyLoadWeekTemplate(
  prev: AppState,
  templateId: string,
  actorName: string,
  now = new Date().toISOString()
): AppState {
  const tpl = (prev.weekTemplates ?? []).find((t) => t.id === templateId && !t.deletedAt)
  if (!tpl) return prev

  const liveRecipeIds = new Set(prev.recipes.filter((r) => !r.deletedAt).map((r) => r.id))
  const cleared = prev.plannedMeals.map((m) =>
    m.deletedAt || m.cooked ? m : { ...m, deletedAt: now, updatedAt: now }
  )

  let lastMainId: string | undefined
  let lastMainRecipeId: string | undefined
  const instantiated: PlannedMeal[] = []

  for (const entry of tpl.meals) {
    if (!liveRecipeIds.has(entry.recipeId)) continue
    const id = createId('plan-tpl')
    const isLeftover = Boolean(entry.isLeftover)
    const parentMealId =
      isLeftover && lastMainRecipeId === entry.recipeId ? lastMainId : undefined

    const basePeople = prev.settings.peopleCount
    const servings =
      !isLeftover && entry.note?.includes('2 Tage') ? basePeople * 2 : basePeople

    instantiated.push({
      id,
      recipeId: entry.recipeId,
      dayIndex: entry.dayIndex,
      slot: entry.slot,
      servings,
      note: entry.note,
      addedBy: actorName,
      cooked: false,
      isLeftover,
      parentMealId,
      updatedAt: now,
    })

    if (!isLeftover) {
      lastMainId = id
      lastMainRecipeId = entry.recipeId
    }
  }

  const plannedMeals = [...cleared, ...instantiated]
  const shoppingItems = buildSyncedShoppingList(
    plannedMeals,
    prev.recipes,
    prev.pantry,
    prev.shoppingItems,
    []
  )
  return { ...prev, plannedMeals, shoppingItems, dismissedAutoKeys: [] }
}

export function applyAddShoppingItem(
  prev: AppState,
  payload: {
    name: string
    amount?: number
    unit?: Unit
    specification?: string
    category?: CategoryId
    store?: StoreType
    sourceType?: 'staple' | 'manual' | 'recipe'
  },
  actorName: string,
  now = new Date().toISOString()
): { nextState: AppState; alreadyOnListNotice: boolean } {
  const cleanName = payload.name.trim()
  const key = normalizeKey(cleanName)
  const meta = inferItemMeta(cleanName, payload.category)
  const longLasting = isLongLastingIngredient(cleanName, payload.category)
  let alreadyOnListNotice = false

  const dismissedAutoKeys = prev.dismissedAutoKeys.filter((k) => k !== key)

  // Putting an item on the shopping list means it's needed/empty -> sync out of Kitchen pantry!
  const removeDry = longLasting && prev.pantry.dryStapleKeys.includes(key) ? [key] : []
  const removeFridge = prev.pantry.fridgeKeys.includes(key) ? [key] : []
  const pantry =
    removeDry.length > 0 || removeFridge.length > 0
      ? updatePantryWithTimestamps(prev.pantry, { removeDry, removeFridge }, now)
      : prev.pantry

  const existingIdx = prev.shoppingItems.findIndex(
    (i) => !i.deletedAt && !i.checked && i.normalizedKey === key
  )

  let shoppingItems: ShoppingItem[]
  if (existingIdx >= 0) {
    const existing = prev.shoppingItems[existingIdx]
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
      id: createId(`manual-${key}`),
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
      addedBy: actorName,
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

  return {
    nextState: { ...prev, pantry, shoppingItems: mergedList, dismissedAutoKeys },
    alreadyOnListNotice,
  }
}

export function applyCompleteShopping(
  prev: AppState,
  currentMemberName: string,
  actualSpend?: number,
  nowIso = new Date().toISOString()
): AppState {
  const checked = prev.shoppingItems.filter((i) => !i.deletedAt && i.checked)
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
  const dismissedAutoKeys = Array.from(
    new Set([
      ...prev.dismissedAutoKeys,
      ...checked.filter((c) => !c.isManual).map((c) => c.normalizedKey),
    ])
  )

  const addDry: string[] = []
  const addFridge: string[] = []
  for (const item of checked) {
    if (isLongLastingIngredient(item.name, item.category)) {
      addDry.push(item.normalizedKey)
    } else if (item.category !== 'household' && item.category !== 'drinks') {
      // All bought edible foods (produce, dairy, meat, bakery, canned, frozen, pantry) appear as "Da" in Kitchen!
      addFridge.push(item.normalizedKey)
    }
  }

  const pantry = updatePantryWithTimestamps(prev.pantry, { addDry, addFridge }, nowIso)

  return {
    ...prev,
    dismissedAutoKeys,
    pantry,
    shoppingItems: prev.shoppingItems.map((i) =>
      checkedIds.has(i.id) ? { ...i, deletedAt: nowIso, updatedAt: nowIso } : i
    ),
    purchaseHistory: [...prev.purchaseHistory, ...newRecords].slice(-600),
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
      activeShopper:
        prev.household.activeShopper?.memberName === currentMemberName
          ? null
          : prev.household.activeShopper,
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
    ? prev.shoppingItems.filter((i) => !i.deletedAt && i.checked)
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
        dismissedAutoKeys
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
