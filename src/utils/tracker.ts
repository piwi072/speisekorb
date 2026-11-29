import type { PurchaseRecord, ShoppingItem } from '../types'

export interface ConsumptionInsight {
  normalizedKey: string
  itemName: string
  category: PurchaseRecord['category']
  icon: string
  totalPurchases: number
  perWeek: number
  avgIntervalDays: number
  daysSinceLast: number
  dueScore: number // >= 1.0 means likely needed now
  status: 'overdue' | 'due_soon' | 'stocked'
  lastPurchasedAt: string
}

const MS_PER_DAY = 1000 * 60 * 60 * 24

/**
 * Calculates household consumption rhythms from purchase history.
 * E.g. if Frischkäse is bought ~1.5x per week (~every 4.7 days) and last bought 5 days ago,
 * it surfaces automatically as "Wahrscheinlich bald leer".
 */
export function computeConsumptionInsights(
  history: PurchaseRecord[],
  now = new Date()
): ConsumptionInsight[] {
  const byKey = new Map<string, PurchaseRecord[]>()
  for (const rec of history) {
    const list = byKey.get(rec.normalizedKey) ?? []
    list.push(rec)
    byKey.set(rec.normalizedKey, list)
  }

  const insights: ConsumptionInsight[] = []

  for (const [normalizedKey, records] of byKey.entries()) {
    if (records.length < 2) continue // Need at least 2 purchases to estimate a rhythm

    const sorted = [...records].sort(
      (a, b) => new Date(a.purchasedAt).getTime() - new Date(b.purchasedAt).getTime()
    )
    const latest = sorted[sorted.length - 1]
    const firstTime = new Date(sorted[0].purchasedAt).getTime()
    const lastTime = new Date(latest.purchasedAt).getTime()

    // Compute average interval between purchases
    let totalGapDays = 0
    let gapCount = 0
    for (let i = 1; i < sorted.length; i++) {
      const gap = (new Date(sorted[i].purchasedAt).getTime() - new Date(sorted[i - 1].purchasedAt).getTime()) / MS_PER_DAY
      if (gap >= 0.5) {
        totalGapDays += gap
        gapCount++
      }
    }

    const spanDays = Math.max(7, (now.getTime() - firstTime) / MS_PER_DAY)
    const totalUnits = sorted.reduce((acc, r) => acc + Math.max(1, r.quantity || 1), 0)
    const perWeek = Math.round((totalUnits / (spanDays / 7)) * 10) / 10

    const avgIntervalDays =
      gapCount > 0
        ? Math.max(2, Math.round((totalGapDays / gapCount) * 10) / 10)
        : Math.max(3, Math.round((7 / Math.max(0.25, perWeek)) * 10) / 10)

    const daysSinceLast = Math.max(0, Math.round(((now.getTime() - lastTime) / MS_PER_DAY) * 10) / 10)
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
    })
  }

  return insights.sort((a, b) => b.dueScore - a.dueScore)
}

export function getSmartRestockSuggestions(
  history: PurchaseRecord[],
  currentShoppingItems: ShoppingItem[],
  pantryKeys: string[]
): ConsumptionInsight[] {
  const activeKeys = new Set(
    currentShoppingItems.filter((i) => !i.checked).map((i) => i.normalizedKey)
  )
  const pantrySet = new Set(pantryKeys)

  return computeConsumptionInsights(history).filter(
    (insight) =>
      insight.dueScore >= 0.72 &&
      !activeKeys.has(insight.normalizedKey) &&
      !pantrySet.has(insight.normalizedKey)
  )
}

export function formatPerWeek(perWeek: number): string {
  return `${perWeek.toFixed(1).replace('.', ',')}× / Woche`
}

/**
 * Generates realistic 30-day sample purchase history so users can try out the
 * consumption tracker immediately (and clear it anytime with 1 tap).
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
    { name: 'Eier', key: 'eier', cat: 'dairy', icon: '🥚', days: [26, 19, 12, 6], qty: 1, unit: 'Pack.' },
    { name: 'Gouda', key: 'gouda', cat: 'dairy', icon: '🧀', days: [28, 21, 14, 7], qty: 1, unit: 'Pack.' },
    { name: 'Brot', key: 'brot', cat: 'bakery', icon: '🍞', days: [28, 23, 18, 13, 9, 4], qty: 1, unit: 'Stk' },
    { name: 'Bananen', key: 'bananen', cat: 'produce', icon: '🍌', days: [25, 18, 11, 5], qty: 1, unit: 'Bund' },
    { name: 'Küchenrolle', key: 'kuechenrolle', cat: 'household', icon: '🧻', days: [30, 15], qty: 1, unit: 'Pack.' },
  ]

  const records: PurchaseRecord[] = []
  entries.forEach((e, idx) => {
    e.days.forEach((d, j) => {
      records.push({
        id: `demo-${idx}-${j}`,
        itemName: e.name,
        normalizedKey: e.key,
        category: e.cat,
        icon: e.icon,
        quantity: e.qty ?? 1,
        unit: e.unit,
        purchasedAt: daysAgo(d),
      })
    })
  })

  return records
}
