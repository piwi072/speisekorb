import { DEFAULT_BASIC_COLLECTIONS, SUPERMARKETS, WEEKLY_BASICS_BOARD } from '../data/catalog'
import { DEFAULT_WEEK_TEMPLATES } from '../data/defaultState'
import { STARTER_RECIPES } from '../data/recipes'
import type { AppState, SupermarketId } from '../types'
import { generateHouseholdCode } from './id'
import { buildSyncedShoppingList } from './ingredients'

export interface SpeisekorbBackupEnvelope {
  app: 'speisekorb'
  exportedAt: string
  state: AppState
}

/**
 * Safely migrates and normalizes persisted or imported AppState from any older schema (v1/v2+)
 * without losing user recipes, plans, basics, or purchase history.
 */
export function migrateAppState(raw: unknown, depth = 0): AppState | null {
  if (depth > 3 || !raw || typeof raw !== 'object') return null
  const obj = raw as Partial<AppState> & Record<string, unknown>

  // Unwrap backup envelope if user imports a backup file directly
  if (obj.app === 'speisekorb' && obj.state && typeof obj.state === 'object') {
    return migrateAppState(obj.state, depth + 1)
  }

  if (!obj.household || typeof obj.household !== 'object') return null
  if (!Array.isArray(obj.shoppingItems) && !Array.isArray(obj.plannedMeals)) return null

  const now = new Date().toISOString()

  // Ensure starter recipes exist alongside any custom/edited recipes and strip meaningless legacy tags
  const starterMap = new Map(STARTER_RECIPES.map((s) => [s.id, s]))
  const legacyDropTags = new Set(['Klassiker', 'Familie', 'Basic', 'Proteinreich'])

  const incomingRecipes = Array.isArray(obj.recipes) ? obj.recipes : STARTER_RECIPES
  const byRecipeId = new Map(
    incomingRecipes.map((r) => {
      const starter = starterMap.get(r.id)
      const rawTags = Array.isArray(r.tags) ? r.tags : []
      const hadProteinTag = rawTags.includes('Proteinreich')
      const cleanedTags =
        starter && !r.isCustom && !r.updatedAt
          ? starter.tags
          : rawTags.filter((t) => !legacyDropTags.has(t))

      const baseLabels =
        Array.isArray(r.nutritionLabels) && r.nutritionLabels.length > 0
          ? r.nutritionLabels
          : starter && !r.isCustom && !r.updatedAt
            ? starter.nutritionLabels
            : hadProteinTag
              ? (['Proteinreich'] as const)
              : undefined

      const coverEmoji =
        starter && !r.isCustom && !r.updatedAt && starter.coverEmoji
          ? starter.coverEmoji
          : r.coverEmoji

      const upgradedImage =
        typeof r.image === 'string' && /^\.\/images\/[a-z0-9_-]+\.jpg$/i.test(r.image)
          ? r.image.replace(/\.jpg$/i, '.webp')
          : r.image

      return [
        r.id,
        {
          ...r,
          ...(upgradedImage !== undefined ? { image: upgradedImage } : {}),
          tags: cleanedTags,
          ...(baseLabels ? { nutritionLabels: [...baseLabels] } : {}),
          ...(coverEmoji ? { coverEmoji } : {}),
        },
      ] as const
    })
  )
  for (const starter of STARTER_RECIPES) {
    if (!byRecipeId.has(starter.id)) {
      byRecipeId.set(starter.id, starter)
    }
  }
  const recipes = Array.from(byRecipeId.values())

  const rawPantry = (obj.pantry ?? {}) as Partial<AppState['pantry']>
  const rawFridgeKeys = Array.isArray(rawPantry.fridgeKeys) ? rawPantry.fridgeKeys : []
  const migratedFridgeKeys: string[] = []
  for (const k of rawFridgeKeys) {
    if (k === 'quark-skyr') {
      if (!migratedFridgeKeys.includes('quark')) migratedFridgeKeys.push('quark')
      if (!migratedFridgeKeys.includes('skyr')) migratedFridgeKeys.push('skyr')
    } else if (k === 'griechischer-joghurt') {
      if (!migratedFridgeKeys.includes('joghurt')) migratedFridgeKeys.push('joghurt')
    } else if (!migratedFridgeKeys.includes(k)) {
      migratedFridgeKeys.push(k)
    }
  }
  const pantry: AppState['pantry'] = {
    dryStapleKeys: Array.isArray(rawPantry.dryStapleKeys) ? rawPantry.dryStapleKeys : [],
    fridgeKeys: migratedFridgeKeys,
    itemTimestamps:
      rawPantry.itemTimestamps && typeof rawPantry.itemTimestamps === 'object'
        ? rawPantry.itemTimestamps
        : {},
    updatedAt: typeof rawPantry.updatedAt === 'string' ? rawPantry.updatedAt : now,
  }

  const rawSettings = (obj.settings ?? {}) as Partial<AppState['settings']>
  const rawSupermarket = (rawSettings.supermarket ?? 'rewe') as SupermarketId
  const supermarket: SupermarketId = SUPERMARKETS[rawSupermarket] ? rawSupermarket : 'rewe'

  const settings: AppState['settings'] = {
    peopleCount: Math.max(1, Math.min(12, Number(rawSettings.peopleCount) || 4)),
    daysCount: Math.max(1, Math.min(14, Number(rawSettings.daysCount) || 5)),
    planLayout: rawSettings.planLayout === 'days' ? 'days' : 'flexible',
    mealMode: rawSettings.mealMode === 'three_meals' ? 'three_meals' : 'single',
    includeNextWeekInShopping: Boolean(rawSettings.includeNextWeekInShopping),
    budgetEnabled: Boolean(rawSettings.budgetEnabled),
    weeklyBudget: Math.max(10, Number(rawSettings.weeklyBudget) || 90),
    budgetTier: rawSettings.budgetTier === 'basic' ? 'basic' : 'normal',
    supermarket,
    customAisleOrder: Array.isArray(rawSettings.customAisleOrder)
      ? rawSettings.customAisleOrder
      : undefined,
  }

  // Safely strip legacy 2-day leftover rows from older backups/states without breaking existing households
  const rawPlannedMeals = Array.isArray(obj.plannedMeals) ? obj.plannedMeals : []
  const plannedMeals = rawPlannedMeals
    .filter((m) => !(m as { isLeftover?: boolean }).isLeftover)
    .map((m) => {
      const cleaned = { ...m } as (typeof rawPlannedMeals)[number] & {
        isLeftover?: boolean
        parentMealId?: string
      }
      delete cleaned.isLeftover
      delete cleaned.parentMealId
      return cleaned
    })
  const dismissedAutoKeys = Array.isArray(obj.dismissedAutoKeys) ? obj.dismissedAutoKeys : []
  const rawShopping = Array.isArray(obj.shoppingItems) ? obj.shoppingItems : []

  const shoppingItems = (
    obj.version === 2
      ? rawShopping
      : buildSyncedShoppingList(plannedMeals, recipes, pantry, rawShopping, dismissedAutoKeys, {
          planLayout: settings.planLayout,
          includeNextWeekInShopping: settings.includeNextWeekInShopping,
        })
  ).map((item) =>
    item.id === 'manual-init-2' && item.store === 'drogerie'
      ? { ...item, store: 'supermarket' as const }
      : item
  )

  const rawBasics =
    Array.isArray(obj.weeklyBasics) && obj.weeklyBasics.length > 0
      ? obj.weeklyBasics
      : WEEKLY_BASICS_BOARD
  const hasSeparateSkyr = rawBasics.some((b) => b.id === 'basic-skyr' || b.name.toLowerCase() === 'skyr')
  const weeklyBasics = rawBasics.flatMap((b) => {
    const normalized =
      b.id === 'basic-kuechenrolle' && !b.updatedAt && b.store === 'drogerie'
        ? { ...b, store: 'supermarket' as const }
        : b
    if (normalized.id === 'basic-quark' && normalized.name === 'Quark / Skyr' && !normalized.updatedAt) {
      const quarkEntry = { ...normalized, name: 'Quark' }
      if (hasSeparateSkyr) return [quarkEntry]
      return [
        quarkEntry,
        {
          id: 'basic-skyr',
          name: 'Skyr',
          amount: 1,
          unit: 'Becher' as const,
          category: 'dairy' as const,
          store: 'supermarket' as const,
          icon: '🥣',
        },
      ]
    }
    return [normalized]
  })

  const basicCollections = (
    Array.isArray(obj.basicCollections) && obj.basicCollections.length > 0
      ? obj.basicCollections
      : DEFAULT_BASIC_COLLECTIONS
  ).map((col) =>
    col.id === 'col-household' && !col.updatedAt
      ? {
          ...col,
          items: col.items.map((it) =>
            it.name === 'Küchenrolle' && it.store === 'drogerie'
              ? { ...it, store: 'supermarket' as const }
              : it
          ),
        }
      : col
  )

  const rawTemplates =
    Array.isArray(obj.weekTemplates) && obj.weekTemplates.length > 0
      ? obj.weekTemplates
      : DEFAULT_WEEK_TEMPLATES
  const weekTemplates = rawTemplates.map((tpl) => ({
    ...tpl,
    meals: (tpl.meals ?? [])
      .filter((m) => !(m as { isLeftover?: boolean }).isLeftover)
      .map((m) => {
        const cleaned = { ...m } as (typeof tpl.meals)[number] & { isLeftover?: boolean }
        delete cleaned.isLeftover
        return cleaned
      }),
  }))

  const rawVotes: Record<string, string[]> =
    obj.votes && typeof obj.votes === 'object' ? (obj.votes as Record<string, string[]>) : {}
  const alreadyClearedDemoVotes = Boolean(obj.votesDemoCleared)
  const votes: Record<string, string[]> = {}
  for (const [recipeId, memberIds] of Object.entries(rawVotes)) {
    if (!Array.isArray(memberIds)) continue
    if (!alreadyClearedDemoVotes && starterMap.has(recipeId)) continue
    if (memberIds.length > 0) {
      votes[recipeId] = memberIds
    }
  }

  const votesUpdatedAt: Record<string, string> =
    obj.votesUpdatedAt && typeof obj.votesUpdatedAt === 'object'
      ? Object.fromEntries(
          Object.entries(obj.votesUpdatedAt as Record<string, unknown>).filter(
            ([, v]) => typeof v === 'string'
          ) as Array<[string, string]>
        )
      : {}

  const rawCode = typeof obj.household.code === 'string' ? obj.household.code.trim().toUpperCase() : ''

  return {
    version: 2,
    updatedAt: typeof obj.updatedAt === 'string' ? obj.updatedAt : now,
    household: {
      name: String(obj.household.name || 'Unser Haushalt'),
      ...(typeof obj.household.nameUpdatedAt === 'string'
        ? { nameUpdatedAt: obj.household.nameUpdatedAt }
        : {}),
      code: rawCode.length >= 8 ? rawCode : generateHouseholdCode(),
      members:
        Array.isArray(obj.household.members) && obj.household.members.length > 0
          ? obj.household.members
          : [{ id: 'm1', name: 'Person 1', avatar: '🧑‍🍳', color: '#D8523A' }],
      ...(typeof obj.household.membersUpdatedAt === 'string'
        ? { membersUpdatedAt: obj.household.membersUpdatedAt }
        : {}),
      activeShopper: obj.household.activeShopper ?? null,
      ...(typeof obj.household.activeShopperUpdatedAt === 'string'
        ? { activeShopperUpdatedAt: obj.household.activeShopperUpdatedAt }
        : {}),
      latestPing:
        obj.household.latestPing &&
        typeof obj.household.latestPing === 'object' &&
        typeof obj.household.latestPing.message === 'string'
          ? obj.household.latestPing
          : null,
      geminiApiKey:
        typeof obj.household.geminiApiKey === 'string' && obj.household.geminiApiKey.trim()
          ? obj.household.geminiApiKey.trim()
          : undefined,
      geminiApiKeyUpdatedAt:
        typeof obj.household.geminiApiKeyUpdatedAt === 'string'
          ? obj.household.geminiApiKeyUpdatedAt
          : undefined,
    },
    settings,
    ...(typeof obj.settingsUpdatedAt === 'string' ? { settingsUpdatedAt: obj.settingsUpdatedAt } : {}),
    recipes,
    plannedMeals,
    weekTemplates,
    shoppingItems,
    customLists: Array.isArray(obj.customLists) ? obj.customLists : [],
    loyaltyCards: Array.isArray(obj.loyaltyCards) ? obj.loyaltyCards : [],
    dismissedAutoKeys,
    pantry,
    votes,
    votesUpdatedAt,
    votesDemoCleared: true,
    weeklyBasics,
    basicCollections,
    customItems: Array.isArray(obj.customItems) ? obj.customItems : [],
    purchaseHistory: Array.isArray(obj.purchaseHistory) ? obj.purchaseHistory.slice(-600) : [],
    spendHistory: Array.isArray(obj.spendHistory) ? obj.spendHistory.slice(0, 60) : [],
    reminders: Array.isArray(obj.reminders) ? obj.reminders : [],
    ...(typeof obj.remindersUpdatedAt === 'string'
      ? { remindersUpdatedAt: obj.remindersUpdatedAt }
      : {}),
  }
}

export function serializeBackup(state: AppState): string {
  // Never export plaintext API keys inside portable JSON backup files
  const sanitizedState: AppState = {
    ...state,
    household: {
      ...state.household,
      geminiApiKey: undefined,
      geminiApiKeyUpdatedAt: undefined,
    },
  }
  const envelope: SpeisekorbBackupEnvelope = {
    app: 'speisekorb',
    exportedAt: new Date().toISOString(),
    state: sanitizedState,
  }
  return JSON.stringify(envelope, null, 2)
}

export function parseBackupJson(jsonText: string): AppState {
  let parsed: unknown
  try {
    parsed = JSON.parse(jsonText)
  } catch {
    throw new Error('Ungültige JSON-Datei.')
  }
  const migrated = migrateAppState(parsed)
  if (!migrated) {
    throw new Error('Diese Datei ist kein gültiges Speisekorb-Backup.')
  }
  return { ...migrated, updatedAt: new Date().toISOString() }
}
