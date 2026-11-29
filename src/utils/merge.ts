import type { AppState, PlannedMeal, PurchaseRecord, Recipe, ShoppingItem, SpendRecord } from '../types'

function mergeByIdTimestamp<T extends { id: string; updatedAt?: string }>(
  localList: T[],
  remoteList: T[]
): T[] {
  const map = new Map<string, T>()
  for (const item of localList) {
    map.set(item.id, item)
  }
  for (const item of remoteList) {
    const existing = map.get(item.id)
    if (!existing) {
      map.set(item.id, item)
    } else {
      const localTs = existing.updatedAt ?? ''
      const remoteTs = item.updatedAt ?? ''
      if (remoteTs >= localTs) {
        map.set(item.id, item)
      }
    }
  }
  return Array.from(map.values())
}

function unionById<T extends { id: string }>(a: T[], b: T[]): T[] {
  const map = new Map<string, T>()
  for (const x of a) map.set(x.id, x)
  for (const x of b) map.set(x.id, x)
  return Array.from(map.values())
}

/**
 * Conflict-free item-level merge for multi-phone family sync.
 * If Phone A checks off Tomatoes offline while Phone B adds Dish Soap at home,
 * both updates survive without overwriting each other!
 */
export function mergeAppStates(local: AppState, remote: AppState): AppState {
  const remoteIsNewer = (remote.updatedAt ?? '') >= (local.updatedAt ?? '')

  // Prune tombstones older than 14 days so state stays compact
  const cutoffIso = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000).toISOString()

  const mergedShopping = mergeByIdTimestamp<ShoppingItem>(
    local.shoppingItems,
    remote.shoppingItems
  ).filter((i) => !i.deletedAt || i.deletedAt > cutoffIso)

  const mergedMeals = mergeByIdTimestamp<PlannedMeal>(
    local.plannedMeals,
    remote.plannedMeals
  ).filter((m) => !m.deletedAt || m.deletedAt > cutoffIso)

  const mergedRecipes = mergeByIdTimestamp<Recipe>(local.recipes, remote.recipes)

  const mergedHistory = unionById<PurchaseRecord>(
    local.purchaseHistory,
    remote.purchaseHistory
  )
    .sort((a, b) => a.purchasedAt.localeCompare(b.purchasedAt))
    .slice(-600)

  const mergedSpend = unionById<SpendRecord>(local.spendHistory, remote.spendHistory)
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 60)

  const mergedPantry =
    (remote.pantry?.updatedAt ?? '') >= (local.pantry?.updatedAt ?? '')
      ? remote.pantry
      : local.pantry

  const mergedVotes: Record<string, string[]> = remoteIsNewer
    ? { ...local.votes, ...remote.votes }
    : { ...remote.votes, ...local.votes }

  const mergedDismissed = Array.from(
    new Set([...(local.dismissedAutoKeys ?? []), ...(remote.dismissedAutoKeys ?? [])])
  )

  return {
    version: Math.max(local.version, remote.version),
    updatedAt: remoteIsNewer ? remote.updatedAt : local.updatedAt,
    household: remoteIsNewer ? remote.household : local.household,
    settings: remoteIsNewer ? remote.settings : local.settings,
    recipes: mergedRecipes,
    plannedMeals: mergedMeals,
    shoppingItems: mergedShopping,
    dismissedAutoKeys: mergedDismissed,
    pantry: mergedPantry,
    votes: mergedVotes,
    weeklyBasics: remoteIsNewer
      ? (remote.weeklyBasics ?? local.weeklyBasics)
      : (local.weeklyBasics ?? remote.weeklyBasics),
    basicCollections: remoteIsNewer ? remote.basicCollections : local.basicCollections,
    purchaseHistory: mergedHistory,
    spendHistory: mergedSpend,
    reminders: remoteIsNewer ? remote.reminders : local.reminders,
  }
}
