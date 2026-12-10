import type { BasicBoardItem, PantryInventory, PurchaseRecord, ShoppingItem } from '../types'
import {
  buildCanonicalKeySet,
  getCatalogItemByNormKey,
  normalizeKey,
  resolveCanonicalCatalogKey,
} from './ingredients'

export interface ConsumptionInsight {
  normalizedKey: string
  itemName: string
  category: PurchaseRecord['category']
  icon: string
  totalPurchases: number
  perWeek: number
  avgIntervalDays: number
  daysSinceLast: number
  dueScore: number
  status: 'overdue' | 'due_soon' | 'stocked'
  lastPurchasedAt: string
  isolatedStaple: boolean
  surplusNote?: string
}

const MS_PER_DAY = 1000 * 60 * 60 * 24

function normalizePurchaseCount(rec: PurchaseRecord): number {
  const qty = Number(rec.quantity) || 1
  // Never sum raw gram/ml weights (e.g. 500 g Tomaten -> 500×/Woche) as purchase counts!
  if (rec.unit === 'g' || rec.unit === 'ml') {
    const canonical = resolveCanonicalCatalogKey(rec.normalizedKey)
    const pack = getCatalogItemByNormKey(canonical)?.pack
    if (pack && pack.baseUnit === rec.unit && pack.size > 0) {
      return Math.max(1, Math.round((qty / pack.size) * 10) / 10)
    }
    return 1
  }
  // Multi-piece everyday packs like "6 Stk Brötchen" or "5 Stk Bananen" represent 1 shopping purchase, not 6 trips
  if (rec.unit === 'Stk' && qty >= 4) {
    return 1
  }
  return Math.max(1, Math.min(10, qty))
}

/**
 * Computes weekly consumption insights, explicitly isolating everyday basics
 * (Frühstück, Abendbrot, Haushalt — sourceType === 'staple') from one-off recipe buys!
 */
export function computeConsumptionInsights(
  history: PurchaseRecord[],
  options: { onlyStaples?: boolean; now?: Date } = {}
): ConsumptionInsight[] {
  const { onlyStaples = true, now = new Date() } = options
  const filtered = onlyStaples
    ? history.filter((r) => r.sourceType === 'staple')
    : history

  const byKey = new Map<string, PurchaseRecord[]>()
  for (const rec of filtered) {
    const cKey = resolveCanonicalCatalogKey(rec.normalizedKey)
    if (!cKey) continue
    const list = byKey.get(cKey) ?? []
    list.push(rec)
    byKey.set(cKey, list)
  }

  const insights: ConsumptionInsight[] = []

  for (const [normalizedKey, records] of byKey.entries()) {
    if (records.length < 2) continue

    const sorted = [...records].sort(
      (a, b) => new Date(a.purchasedAt).getTime() - new Date(b.purchasedAt).getTime()
    )
    const latest = sorted[sorted.length - 1]
    const firstTime = new Date(sorted[0].purchasedAt).getTime()
    const lastTime = new Date(latest.purchasedAt).getTime()
    if (!Number.isFinite(firstTime) || !Number.isFinite(lastTime)) continue

    let totalGapDays = 0
    let gapCount = 0
    for (let i = 1; i < sorted.length; i++) {
      const gap =
        (new Date(sorted[i].purchasedAt).getTime() -
          new Date(sorted[i - 1].purchasedAt).getTime()) /
        MS_PER_DAY
      if (gap >= 0.5) {
        totalGapDays += gap
        gapCount++
      }
    }

    const spanDays = Math.max(7, (now.getTime() - firstTime) / MS_PER_DAY)
    const totalUnits = sorted.reduce((acc, r) => acc + normalizePurchaseCount(r), 0)
    const perWeek = Math.round((totalUnits / (spanDays / 7)) * 10) / 10

    const avgIntervalDays =
      gapCount > 0
        ? Math.max(2, Math.round((totalGapDays / gapCount) * 10) / 10)
        : Math.max(3, Math.round((7 / Math.max(0.25, perWeek)) * 10) / 10)

    const daysSinceLast = Math.max(
      0,
      Math.round(((now.getTime() - lastTime) / MS_PER_DAY) * 10) / 10
    )
    const dueScore = daysSinceLast / avgIntervalDays

    const status: ConsumptionInsight['status'] =
      dueScore >= 0.95 ? 'overdue' : dueScore >= 0.72 ? 'due_soon' : 'stocked'

    insights.push({
      normalizedKey,
      itemName: latest.itemName,
      category: latest.category,
      icon: latest.icon,
      totalPurchases: sorted.length,
      perWeek,
      avgIntervalDays,
      daysSinceLast,
      dueScore,
      status,
      lastPurchasedAt: latest.purchasedAt,
      isolatedStaple: onlyStaples,
    })
  }

  return insights.sort((a, b) => b.dueScore - a.dueScore)
}

/**
 * Returns weekly everyday restock suggestions, checking:
 * - Is it already in the fridge or dry pantry? -> skip!
 * - Is it already on the shopping list (or already covered by recipe pack surplus)? -> skip or annotate!
 */
export function getSmartRestockSuggestions(
  history: PurchaseRecord[],
  currentShoppingItems: ShoppingItem[],
  pantry: PantryInventory
): ConsumptionInsight[] {
  const liveItems = currentShoppingItems.filter((i) => !i.deletedAt && !i.checked && !i.listId)
  const activeByKey = new Map(
    liveItems.map((i) => [resolveCanonicalCatalogKey(i.normalizedKey), i])
  )
  const pantrySet = buildCanonicalKeySet([...pantry.dryStapleKeys, ...pantry.fridgeKeys])

  return computeConsumptionInsights(history, { onlyStaples: true })
    .filter((insight) => {
      if (insight.dueScore < 0.72) return false
      if (pantrySet.has(insight.normalizedKey)) return false
      const onList = activeByKey.get(insight.normalizedKey)
      // If already on the list as a staple/manual item, no need to suggest again
      if (onList?.isManual) return false
      // If on the list from recipes and leaves a surplus for the week, it's already covered!
      if (onList && onList.packHint?.includes('Rest')) return false
      return true
    })
    .map((insight) => {
      const onList = activeByKey.get(insight.normalizedKey)
      if (onList) {
        return {
          ...insight,
          surplusNote: 'Steht fürs Rezept drauf — +1 für Alltag?',
        }
      }
      return insight
    })
}

export function formatPerWeek(perWeek: number): string {
  return `${perWeek.toFixed(1).replace('.', ',')}× / Woche`
}

export interface RecentQuickItem {
  normalizedKey: string
  itemName: string
  category: PurchaseRecord['category']
  icon: string
  unit?: PurchaseRecord['unit']
  lastPurchasedAt: string
}

/**
 * Returns the most recently purchased unique items NOT currently open on the shopping list,
 * giving an instant Bring!-style "Zuletzt gekauft" 1-tap strip right after your very first trip!
 */
export function getRecentUniquePurchases(
  history: PurchaseRecord[],
  currentShoppingItems: ShoppingItem[],
  limit = 10,
  excludeKeys?: Iterable<string>
): RecentQuickItem[] {
  const openKeys = new Set(
    currentShoppingItems.filter((i) => !i.deletedAt && !i.checked).map((i) => i.normalizedKey)
  )
  const excluded = excludeKeys ? new Set(excludeKeys) : null
  const sorted = [...history].sort((a, b) => b.purchasedAt.localeCompare(a.purchasedAt))
  const seen = new Set<string>()
  const result: RecentQuickItem[] = []

  for (const rec of sorted) {
    if (
      seen.has(rec.normalizedKey) ||
      openKeys.has(rec.normalizedKey) ||
      excluded?.has(rec.normalizedKey)
    ) {
      continue
    }
    seen.add(rec.normalizedKey)
    result.push({
      normalizedKey: rec.normalizedKey,
      itemName: rec.itemName,
      category: rec.category,
      icon: rec.icon,
      unit: rec.unit,
      lastPurchasedAt: rec.purchasedAt,
    })
    if (result.length >= limit) break
  }

  return result
}

export interface RecentBoughtItem {
  normalizedKey: string
  itemName: string
  category: PurchaseRecord['category']
  icon: string
  purchasedAt: string
  daysAgo: number
  source: 'cart' | 'history'
  isPerishable: boolean
}

const NON_KITCHEN_CATEGORIES = new Set<PurchaseRecord['category']>(['household', 'drinks'])
const PERISHABLE_CATEGORIES = new Set<PurchaseRecord['category']>([
  'produce',
  'meat',
  'dairy',
  'bakery',
])

/**
 * Unifies freshly checked-off cart items ("Im Wagen") and recently completed purchases / receipt scans
 * (within `maxAgeDays`, default 7 days) so Kitchen recipe suggestions immediately reflect what you just bought —
 * without mutating `purchaseHistory` prematurely and while respecting pantry consumption timestamps.
 */
export function getRecentlyBoughtItems(
  history: PurchaseRecord[],
  currentShoppingItems: ShoppingItem[],
  pantry?: PantryInventory,
  options: { maxAgeDays?: number; cartMaxAgeDays?: number; now?: Date } = {}
): RecentBoughtItem[] {
  const { maxAgeDays = 7, cartMaxAgeDays = 2, now = new Date() } = options
  const nowMs = now.getTime()
  const fridgeSet = buildCanonicalKeySet(pantry?.fridgeKeys ?? [])
  const drySet = buildCanonicalKeySet(pantry?.dryStapleKeys ?? [])
  const tsMap = pantry?.itemTimestamps ?? {}

  const openListKeys = buildCanonicalKeySet(
    currentShoppingItems
      .filter((i) => !i.deletedAt && !i.checked && !i.listId)
      .map((i) => i.normalizedKey)
  )

  const byKey = new Map<string, RecentBoughtItem>()

  const upsert = (candidate: RecentBoughtItem) => {
    const cKey = resolveCanonicalCatalogKey(candidate.normalizedKey)
    const existing = byKey.get(cKey)
    if (
      !existing ||
      candidate.purchasedAt > existing.purchasedAt ||
      (candidate.purchasedAt === existing.purchasedAt && candidate.source === 'cart')
    ) {
      byKey.set(cKey, candidate)
    }
  }

  // 1. Freshly checked-off edible items currently in cart ("Im Wagen")
  for (const item of currentShoppingItems) {
    if (item.deletedAt || !item.checked || item.listId) continue
    if (NON_KITCHEN_CATEGORIES.has(item.category)) continue
    const tsIso = item.checkedAt ?? item.updatedAt
    const tsMs = new Date(tsIso).getTime()
    if (!Number.isFinite(tsMs)) continue
    const daysAgo = Math.max(0, (nowMs - tsMs) / MS_PER_DAY)
    if (daysAgo > cartMaxAgeDays) continue

    upsert({
      normalizedKey: item.normalizedKey,
      itemName: item.name,
      category: item.category,
      icon: item.icon,
      purchasedAt: tsIso,
      daysAgo: Math.round(daysAgo * 10) / 10,
      source: 'cart',
      isPerishable: PERISHABLE_CATEGORIES.has(item.category),
    })
  }

  // 2. Recent purchases from completed trips & scanned Kassenbons
  for (const rec of history) {
    if (NON_KITCHEN_CATEGORIES.has(rec.category)) continue
    const cKey = resolveCanonicalCatalogKey(rec.normalizedKey)
    if (openListKeys.has(rec.normalizedKey) || openListKeys.has(cKey)) continue

    const tsMs = new Date(rec.purchasedAt).getTime()
    if (!Number.isFinite(tsMs)) continue
    const daysAgo = Math.max(0, (nowMs - tsMs) / MS_PER_DAY)
    if (daysAgo > maxAgeDays) continue

    // If the user explicitly consumed or removed this item from Kitchen AFTER buying it, respect that!
    const inPantry =
      fridgeSet.has(rec.normalizedKey) ||
      fridgeSet.has(cKey) ||
      drySet.has(rec.normalizedKey) ||
      drySet.has(cKey)
    if (!inPantry) {
      const tsCandidates = [
        tsMap[`fridge:${rec.normalizedKey}`],
        tsMap[`fridge:${cKey}`],
        tsMap[`dry:${rec.normalizedKey}`],
        tsMap[`dry:${cKey}`],
      ].filter((t): t is string => Boolean(t))
      const latestPantryAction = tsCandidates.sort().pop()
      if (latestPantryAction && latestPantryAction > rec.purchasedAt) {
        continue
      }
    }

    upsert({
      normalizedKey: cKey,
      itemName: rec.itemName,
      category: rec.category,
      icon: rec.icon,
      purchasedAt: rec.purchasedAt,
      daysAgo: Math.round(daysAgo * 10) / 10,
      source: 'history',
      isPerishable: PERISHABLE_CATEGORIES.has(rec.category),
    })
  }

  return Array.from(byKey.values()).sort((a, b) => b.purchasedAt.localeCompare(a.purchasedAt))
}

export interface BasicAddSuggestion {
  normalizedKey: string
  itemName: string
  category: PurchaseRecord['category']
  icon: string
  unit?: PurchaseRecord['unit']
  perWeek: number
  avgIntervalDays: number
  totalPurchases: number
}

export interface BasicRemoveSuggestion {
  basicId: string
  name: string
  normalizedKey: string
  icon: string
  perWeek: number
  totalPurchases: number
  reason: string
}

export interface WeeklyBasicsCuration {
  toAdd: BasicAddSuggestion[]
  toRemove: BasicRemoveSuggestion[]
  hasEnoughHistory: boolean
  trackedWeeks: number
}

/**
 * Curates "Wochen-Basics & Alltag" (everything bought every 1–2 weeks, isolated from recipes):
 * - Suggests adding frequently bought everyday staples (bought >= 2× and >= 0.5× / week -> every 1–2 weeks)
 *   that are not yet on the Wochen-Basics board.
 * - Once >= 14 days and >= 3 shopping trips are tracked, suggests removing rarely bought basics
 *   (bought < 0.45× / week or never bought in that period) so the board stays clean and relevant.
 */
export function getWeeklyBasicsRecommendations(
  history: PurchaseRecord[],
  weeklyBasics: BasicBoardItem[],
  options: { now?: Date } = {}
): WeeklyBasicsCuration {
  const { now = new Date() } = options
  const stapleHistory = history.filter((r) => r.sourceType === 'staple')
  if (stapleHistory.length === 0) {
    return { toAdd: [], toRemove: [], hasEnoughHistory: false, trackedWeeks: 0 }
  }

  const timestamps = stapleHistory
    .map((r) => new Date(r.purchasedAt).getTime())
    .filter((t) => Number.isFinite(t))
  if (timestamps.length === 0) {
    return { toAdd: [], toRemove: [], hasEnoughHistory: false, trackedWeeks: 0 }
  }
  const earliest = Math.min(...timestamps)
  const spanDays = Math.max(1, (now.getTime() - earliest) / MS_PER_DAY)
  const trackedWeeks = Math.max(1, Math.round(spanDays / 7))
  const distinctDays = new Set(stapleHistory.map((r) => r.purchasedAt.slice(0, 10))).size
  const hasEnoughHistory = spanDays >= 14 && distinctDays >= 3

  const insights = computeConsumptionInsights(stapleHistory, { onlyStaples: true, now })
  const insightByKey = new Map(insights.map((i) => [i.normalizedKey, i]))

  const liveBasics = weeklyBasics.filter((b) => !b.deletedAt)
  const basicKeys = buildCanonicalKeySet(liveBasics.map((b) => normalizeKey(b.name)))

  // 1. Frequently bought everyday staples (every 1–2 weeks) missing from Wochen-Basics
  const toAdd: BasicAddSuggestion[] = insights
    .filter(
      (ins) =>
        !basicKeys.has(ins.normalizedKey) &&
        ins.totalPurchases >= 2 &&
        ins.perWeek >= 0.5 &&
        ins.avgIntervalDays <= 16
    )
    .sort((a, b) => b.perWeek - a.perWeek)
    .slice(0, 6)
    .map((ins) => {
      const latestRec = stapleHistory
        .filter((r) => resolveCanonicalCatalogKey(r.normalizedKey) === ins.normalizedKey)
        .sort((a, b) => b.purchasedAt.localeCompare(a.purchasedAt))[0]
      return {
        normalizedKey: ins.normalizedKey,
        itemName: ins.itemName,
        category: ins.category,
        icon: ins.icon,
        unit: latestRec?.unit,
        perWeek: ins.perWeek,
        avgIntervalDays: ins.avgIntervalDays,
        totalPurchases: ins.totalPurchases,
      }
    })

  // 2. Rarely bought basics (> 2 weeks interval or never purchased during tracked period)
  const toRemove: BasicRemoveSuggestion[] = []
  if (hasEnoughHistory) {
    const countByKey = new Map<string, number>()
    for (const rec of stapleHistory) {
      const cKey = resolveCanonicalCatalogKey(rec.normalizedKey)
      countByKey.set(cKey, (countByKey.get(cKey) ?? 0) + 1)
    }

    for (const basic of liveBasics) {
      const key = resolveCanonicalCatalogKey(normalizeKey(basic.name))
      const ins = insightByKey.get(key)
      const rawCount = countByKey.get(key) ?? 0
      const effectivePerWeek = ins
        ? ins.perWeek
        : Math.round((rawCount / Math.max(2, spanDays / 7)) * 10) / 10

      if (effectivePerWeek < 0.45) {
        const reason =
          rawCount === 0
            ? `In ${trackedWeeks} Wo. nicht gekauft`
            : rawCount === 1
              ? `Nur 1× in ${trackedWeeks} Wo.`
              : `Nur ca. alle ${Math.round(ins?.avgIntervalDays ?? 21)} Tage`

        toRemove.push({
          basicId: basic.id,
          name: basic.name,
          normalizedKey: key,
          icon: basic.icon,
          perWeek: effectivePerWeek,
          totalPurchases: rawCount,
          reason,
        })
      }
    }
  }

  return {
    toAdd,
    toRemove: toRemove.slice(0, 6),
    hasEnoughHistory,
    trackedWeeks,
  }
}

/**
 * Optional 30-day sample data (isolated everyday staples) for users who want to test the analytics right away.
 */
export function createSamplePurchaseHistory(now = new Date()): PurchaseRecord[] {
  const daysAgo = (d: number) => new Date(now.getTime() - d * MS_PER_DAY).toISOString()

  const entries: Array<{
    name: string
    key: string
    cat: PurchaseRecord['category']
    icon: string
    days: number[]
    qty?: number
    unit?: PurchaseRecord['unit']
  }> = [
    { name: 'Frischkäse', key: 'frischkaese', cat: 'dairy', icon: '🧀', days: [28, 24, 19, 14, 10, 5], qty: 1, unit: 'Becher' },
    { name: 'Butter', key: 'butter', cat: 'dairy', icon: '🧈', days: [27, 20, 13, 7], qty: 1, unit: 'Pack.' },
    { name: 'Milch', key: 'milch', cat: 'dairy', icon: '🥛', days: [29, 25, 21, 16, 12, 8, 4], qty: 2, unit: 'l' },
    { name: 'Gouda', key: 'gouda', cat: 'dairy', icon: '🧀', days: [28, 21, 14, 7], qty: 1, unit: 'Pack.' },
    { name: 'Brot', key: 'brot', cat: 'bakery', icon: '🍞', days: [28, 23, 18, 13, 9, 4], qty: 1, unit: 'Stk' },
    { name: 'Bananen', key: 'bananen', cat: 'produce', icon: '🍌', days: [25, 18, 11, 5], qty: 1, unit: 'Bund' },
    { name: 'Küchenrolle', key: 'kuechenrolle', cat: 'household', icon: '🧻', days: [30, 15], qty: 1, unit: 'Pack.' },
    { name: 'Hafermilch', key: 'hafermilch', cat: 'dairy', icon: '🥛', days: [27, 20, 13, 6], qty: 1, unit: 'l' },
    { name: 'Toastbrot', key: 'toastbrot', cat: 'bakery', icon: '🍞', days: [26, 17, 8], qty: 1, unit: 'Pack.' },
  ]

  const records: PurchaseRecord[] = []
  entries.forEach((e, idx) => {
    e.days.forEach((d, j) => {
      records.push({
        id: `demo-staple-${idx}-${j}`,
        itemName: e.name,
        normalizedKey: e.key,
        category: e.cat,
        icon: e.icon,
        quantity: e.qty ?? 1,
        unit: e.unit,
        sourceType: 'staple',
        purchasedAt: daysAgo(d),
      })
    })
  })

  return records
}
