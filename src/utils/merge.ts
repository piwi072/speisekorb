import { STARTER_RECIPES } from '../data/recipes'
import type {
  AppState,
  BasicBoardItem,
  BasicCollection,
  CustomItemTemplate,
  PantryInventory,
  PlannedMeal,
  PurchaseRecord,
  Recipe,
  ShoppingItem,
  SpendRecord,
  WeekTemplate,
} from '../types'
import { buildSyncedShoppingList, normalizeKey } from './ingredients'

const STARTER_RECIPE_IDS = new Set(STARTER_RECIPES.map((r) => r.id))

function mergeByIdTimestamp<T extends { id: string; updatedAt?: string; deletedAt?: string }>(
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
      if (remoteTs > localTs) {
        map.set(item.id, item)
      } else if (remoteTs === localTs) {
        // On an exact timestamp tie, tombstones take precedence so deletions never resurrect
        if (item.deletedAt && !existing.deletedAt) {
          map.set(item.id, item)
        } else if (!existing.deletedAt) {
          map.set(item.id, item)
        }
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
 * Per-key timestamp merge for dryStapleKeys and fridgeKeys:
 * Concurrent edits to different pantry items on different phones both survive!
 */
export function mergePantryInventories(
  local: PantryInventory,
  remote: PantryInventory
): PantryInventory {
  const remoteDefaultWins = (remote?.updatedAt ?? '') >= (local?.updatedAt ?? '')
  const localTsMap = local?.itemTimestamps ?? {}
  const remoteTsMap = remote?.itemTimestamps ?? {}
  const mergedTsMap: Record<string, string> = { ...localTsMap }

  for (const [k, ts] of Object.entries(remoteTsMap)) {
    if (!mergedTsMap[k] || ts >= mergedTsMap[k]) {
      mergedTsMap[k] = ts
    }
  }

  const resolveKeySet = (
    prefix: 'dry' | 'fridge',
    localArr: string[],
    remoteArr: string[]
  ): string[] => {
    const localSet = new Set(localArr)
    const remoteSet = new Set(remoteArr)
    const candidates = new Set<string>([...localArr, ...remoteArr])
    for (const prefixed of Object.keys(mergedTsMap)) {
      if (prefixed.startsWith(`${prefix}:`)) {
        candidates.add(prefixed.slice(prefix.length + 1))
      }
    }

    const result: string[] = []
    for (const key of candidates) {
      const lTs = localTsMap[`${prefix}:${key}`]
      const rTs = remoteTsMap[`${prefix}:${key}`]
      const inLocal = localSet.has(key)
      const inRemote = remoteSet.has(key)

      let present: boolean
      if (lTs && rTs) {
        present = rTs >= lTs ? inRemote : inLocal
      } else if (rTs) {
        present = inRemote
      } else if (lTs) {
        present = inLocal
      } else {
        present = remoteDefaultWins ? inRemote : inLocal
      }

      if (present) result.push(key)
    }
    return result
  }

  const cutoffIso = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString()
  const prunedTsMap: Record<string, string> = {}
  for (const [k, ts] of Object.entries(mergedTsMap)) {
    if (ts >= cutoffIso) prunedTsMap[k] = ts
  }

  return {
    dryStapleKeys: resolveKeySet('dry', local?.dryStapleKeys ?? [], remote?.dryStapleKeys ?? []),
    fridgeKeys: resolveKeySet('fridge', local?.fridgeKeys ?? [], remote?.fridgeKeys ?? []),
    itemTimestamps: prunedTsMap,
    updatedAt: remoteDefaultWins ? remote.updatedAt : local.updatedAt,
  }
}

/**
 * Conflict-free item-level merge for multi-phone family sync:
 * - Shopping items, planned meals, custom recipes (with delete tombstones!), basics, collections & week templates merge per item by updatedAt.
 * - Pantry keys merge per individual ingredient via itemTimestamps.
 * - Reconciles auto-generated shopping list items against merged meals + merged pantry.
 */
export function mergeAppStates(local: AppState, remote: AppState): AppState {
  const remoteIsNewer = (remote.updatedAt ?? '') >= (local.updatedAt ?? '')

  // Prune tombstones older than 14 days so state stays compact
  const cutoffIso = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000).toISOString()

  const rawMergedShopping = mergeByIdTimestamp<ShoppingItem>(
    local.shoppingItems ?? [],
    remote.shoppingItems ?? []
  ).filter((i) => !i.deletedAt || i.deletedAt > cutoffIso)

  const mergedMeals = mergeByIdTimestamp<PlannedMeal>(
    local.plannedMeals ?? [],
    remote.plannedMeals ?? []
  ).filter((m) => !m.deletedAt || m.deletedAt > cutoffIso)

  const mergedRecipes = mergeByIdTimestamp<Recipe>(
    local.recipes ?? [],
    remote.recipes ?? []
  ).filter((r) => !r.deletedAt || r.deletedAt > cutoffIso)

  const mergedTemplates = mergeByIdTimestamp<WeekTemplate>(
    local.weekTemplates ?? [],
    remote.weekTemplates ?? []
  ).filter((t) => !t.deletedAt || t.deletedAt > cutoffIso)

  const mergedBasics = mergeByIdTimestamp<BasicBoardItem>(
    local.weeklyBasics ?? [],
    remote.weeklyBasics ?? []
  ).filter((b) => !b.deletedAt || b.deletedAt > cutoffIso)

  const mergedCollections = mergeByIdTimestamp<BasicCollection>(
    local.basicCollections ?? [],
    remote.basicCollections ?? []
  ).filter((c) => !c.deletedAt || c.deletedAt > cutoffIso)

  const mergedCustomItems = mergeByIdTimestamp<CustomItemTemplate>(
    local.customItems ?? [],
    remote.customItems ?? []
  ).filter((c) => !c.deletedAt || c.deletedAt > cutoffIso)

  const mergedCustomLists = mergeByIdTimestamp(
    local.customLists ?? [],
    remote.customLists ?? []
  ).filter((l) => !l.deletedAt || l.deletedAt > cutoffIso)

  const mergedLoyaltyCards = mergeByIdTimestamp(
    local.loyaltyCards ?? [],
    remote.loyaltyCards ?? []
  ).filter((c) => !c.deletedAt || c.deletedAt > cutoffIso)

  const mergedHistory = unionById<PurchaseRecord>(
    local.purchaseHistory ?? [],
    remote.purchaseHistory ?? []
  )
    .sort((a, b) => a.purchasedAt.localeCompare(b.purchasedAt))
    .slice(-600)

  const mergedSpend = unionById<SpendRecord>(
    local.spendHistory ?? [],
    remote.spendHistory ?? []
  )
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 60)

  const mergedPantry = mergePantryInventories(local.pantry, remote.pantry)

  const mergedVotesDemoCleared = Boolean(local.votesDemoCleared || remote.votesDemoCleared)
  const filterSideVotes = (
    src: Record<string, string[]> | undefined,
    wasCleared: boolean | undefined
  ): Record<string, string[]> => {
    const out: Record<string, string[]> = {}
    for (const [recipeId, memberIds] of Object.entries(src ?? {})) {
      if (!Array.isArray(memberIds) || memberIds.length === 0) continue
      if (mergedVotesDemoCleared && !wasCleared && STARTER_RECIPE_IDS.has(recipeId)) continue
      out[recipeId] = memberIds
    }
    return out
  }
  const cleanLocalVotes = filterSideVotes(local.votes, local.votesDemoCleared)
  const cleanRemoteVotes = filterSideVotes(remote.votes, remote.votesDemoCleared)
  const mergedVotes: Record<string, string[]> = remoteIsNewer
    ? { ...cleanLocalVotes, ...cleanRemoteVotes }
    : { ...cleanRemoteVotes, ...cleanLocalVotes }

  // Prevent stale dismissedAutoKeys from an older offline device from swallowing newly replanned meals
  const newerDismissedSet = new Set(
    (remoteIsNewer ? remote.dismissedAutoKeys : local.dismissedAutoKeys) ?? []
  )
  const olderUpdatedAt = (remoteIsNewer ? local.updatedAt : remote.updatedAt) ?? ''
  const recipeById = new Map(mergedRecipes.filter((r) => !r.deletedAt).map((r) => [r.id, r]))
  const reactivatedByNewerMeal = new Set<string>()
  for (const meal of mergedMeals) {
    if (meal.deletedAt || meal.cooked || meal.isLeftover) continue
    if ((meal.updatedAt ?? '') > olderUpdatedAt) {
      const recipe = recipeById.get(meal.recipeId)
      if (recipe) {
        for (const ing of recipe.ingredients) {
          reactivatedByNewerMeal.add(normalizeKey(ing.name))
        }
      }
    }
  }
  const liveOpenShoppingKeys = new Set(
    rawMergedShopping
      .filter((i) => !i.deletedAt && !i.checked && !i.listId)
      .map((i) => i.normalizedKey)
  )
  const activeUncookedMealsCount = mergedMeals.filter((m) => !m.deletedAt && !m.cooked).length

  const mergedDismissed =
    newerDismissedSet.size === 0 && activeUncookedMealsCount === 0
      ? []
      : Array.from(
          new Set([...(local.dismissedAutoKeys ?? []), ...(remote.dismissedAutoKeys ?? [])])
        ).filter((key) => {
          if (liveOpenShoppingKeys.has(key)) return false
          if (reactivatedByNewerMeal.has(key) && !newerDismissedSet.has(key)) return false
          return true
        })

  const reconciledShopping = buildSyncedShoppingList(
    mergedMeals,
    mergedRecipes,
    mergedPantry,
    rawMergedShopping,
    mergedDismissed
  )

  const baseHousehold = remoteIsNewer ? remote.household : local.household
  const localKeyTs = local.household?.geminiApiKeyUpdatedAt ?? ''
  const remoteKeyTs = remote.household?.geminiApiKeyUpdatedAt ?? ''
  let mergedGeminiKey = baseHousehold.geminiApiKey
  let mergedGeminiKeyTs = baseHousehold.geminiApiKeyUpdatedAt

  if (localKeyTs || remoteKeyTs) {
    if (remoteKeyTs >= localKeyTs) {
      mergedGeminiKey = remote.household?.geminiApiKey
      mergedGeminiKeyTs = remote.household?.geminiApiKeyUpdatedAt
    } else {
      mergedGeminiKey = local.household?.geminiApiKey
      mergedGeminiKeyTs = local.household?.geminiApiKeyUpdatedAt
    }
  } else if (!mergedGeminiKey) {
    mergedGeminiKey = remote.household?.geminiApiKey || local.household?.geminiApiKey
  }

  const localPing = local.household?.latestPing ?? null
  const remotePing = remote.household?.latestPing ?? null
  const mergedLatestPing =
    localPing && remotePing
      ? remotePing.sentAt >= localPing.sentAt
        ? remotePing
        : localPing
      : remotePing ?? localPing

  const mergedHousehold = {
    ...baseHousehold,
    latestPing: mergedLatestPing,
    geminiApiKey: mergedGeminiKey,
    geminiApiKeyUpdatedAt: mergedGeminiKeyTs,
  }

  return {
    version: Math.max(local.version ?? 2, remote.version ?? 2),
    updatedAt: remoteIsNewer ? remote.updatedAt : local.updatedAt,
    household: mergedHousehold,
    settings: remoteIsNewer ? remote.settings : local.settings,
    recipes: mergedRecipes,
    plannedMeals: mergedMeals,
    weekTemplates: mergedTemplates,
    shoppingItems: reconciledShopping,
    customLists: mergedCustomLists,
    loyaltyCards: mergedLoyaltyCards,
    dismissedAutoKeys: mergedDismissed,
    pantry: mergedPantry,
    votes: mergedVotes,
    votesDemoCleared: mergedVotesDemoCleared,
    weeklyBasics: mergedBasics,
    basicCollections: mergedCollections,
    customItems: mergedCustomItems,
    purchaseHistory: mergedHistory,
    spendHistory: mergedSpend,
    reminders: remoteIsNewer ? (remote.reminders ?? local.reminders) : (local.reminders ?? remote.reminders),
  }
}

/**
 * Checks whether `merged` contains local edits that were not yet present on `remote`,
 * so `HouseholdSyncClient` can write the converged state back once without ping-pong loops.
 */
export function mergedDiffersFromRemote(merged: AppState, remote: AppState): boolean {
  const byId = <T extends { id: string }>(arr: T[] | undefined) =>
    [...(arr ?? [])].sort((a, b) => a.id.localeCompare(b.id))

  const fingerprint = (s: AppState) =>
    JSON.stringify({
      household: s.household,
      settings: s.settings,
      recipes: byId(s.recipes).map((r) => [
        r.id,
        r.updatedAt,
        r.deletedAt,
        r.favorite,
        r.familyNote,
      ]),
      meals: byId(s.plannedMeals).map((m) => [
        m.id,
        m.servings,
        m.cooked,
        m.updatedAt,
        m.deletedAt,
      ]),
      shopping: byId(s.shoppingItems).map((i) => [
        i.id,
        i.amount,
        i.unit,
        i.checked,
        i.specification,
        i.urgency,
        i.photo ? i.photo.length : 0,
        i.listId,
        i.category,
        i.store,
        i.icon,
        i.updatedAt,
        i.deletedAt,
      ]),
      customLists: byId(s.customLists).map((l) => [l.id, l.name, l.emoji, l.updatedAt, l.deletedAt]),
      loyaltyCards: byId(s.loyaltyCards).map((c) => [
        c.id,
        c.name,
        c.cardNumber,
        c.color,
        c.photo ? c.photo.length : 0,
        c.updatedAt,
        c.deletedAt,
      ]),
      dismissed: [...(s.dismissedAutoKeys ?? [])].sort(),
      pantryDry: [...(s.pantry?.dryStapleKeys ?? [])].sort(),
      pantryFridge: [...(s.pantry?.fridgeKeys ?? [])].sort(),
      votes: Object.entries(s.votes ?? {})
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, v]) => [k, [...v].sort()]),
      votesDemoCleared: Boolean(s.votesDemoCleared),
      basics: byId(s.weeklyBasics).map((b) => [b.id, b.name, b.amount, b.updatedAt, b.deletedAt]),
      collections: byId(s.basicCollections).map((c) => [
        c.id,
        c.name,
        c.items.length,
        c.updatedAt,
        c.deletedAt,
      ]),
      customItems: byId(s.customItems).map((c) => [
        c.id,
        c.name,
        c.icon,
        c.defaultAmount,
        c.defaultUnit,
        c.updatedAt,
        c.deletedAt,
      ]),
      templates: byId(s.weekTemplates).map((t) => [t.id, t.updatedAt, t.deletedAt]),
      reminders: byId(s.reminders).map((r) => [r.id, r.label, r.time, r.enabled, [...r.days].sort()]),
      historyLen: (s.purchaseHistory ?? []).length,
      spendLen: (s.spendHistory ?? []).length,
    })

  return fingerprint(merged) !== fingerprint(remote)
}
