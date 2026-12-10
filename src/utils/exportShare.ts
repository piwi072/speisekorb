import { CATEGORIES, PLAN_DAY_NAMES, SUPERMARKETS } from '../data/catalog'
import type {
  AppState,
  CategoryId,
  PlannedMeal,
  Recipe,
  ShoppingItem,
  SupermarketId,
} from '../types'
import { formatAmount } from './ingredients'
import { serializeBackup } from './migrate'
import { getIsoWeekKey, getWeekKeyForOffset, resolveMealWeekKey } from './weekCalendar'

export function resolveAisleOrder(
  supermarket: SupermarketId,
  customAisleOrder?: CategoryId[]
): CategoryId[] {
  if (supermarket === 'custom' && customAisleOrder && customAisleOrder.length > 0) {
    const seen = new Set(customAisleOrder)
    const missing = SUPERMARKETS.standard.aisleOrder.filter((c) => !seen.has(c))
    return [...customAisleOrder, ...missing]
  }
  return SUPERMARKETS[supermarket]?.aisleOrder ?? SUPERMARKETS.standard.aisleOrder
}

/**
 * Formats open shopping items either as a structured WhatsApp/family-chat checklist
 * grouped by supermarket aisle, or as clean 1-per-line items ready to paste into Bring!,
 * Apple Erinnerungen, or Notizen.
 */
export function formatShoppingListText(
  items: ShoppingItem[],
  options: {
    mode?: 'grouped' | 'plain'
    supermarket?: SupermarketId
    customAisleOrder?: CategoryId[]
    title?: string
  } = {}
): string {
  const {
    mode = 'grouped',
    supermarket = 'standard',
    customAisleOrder,
    title = 'Einkaufsliste',
  } = options

  const open = items.filter((i) => !i.deletedAt && !i.checked)
  if (open.length === 0) return `${title}: aktuell nichts offen.`

  const aisleOrder = resolveAisleOrder(supermarket, customAisleOrder)

  if (mode === 'plain') {
    const sorted = [...open].sort(
      (a, b) => aisleOrder.indexOf(a.category) - aisleOrder.indexOf(b.category)
    )
    return sorted
      .map((item) => {
        const qty = item.displayAmount || formatAmount(item.amount, item.unit)
        const spec = item.specification ? ` (${item.specification})` : ''
        return qty ? `${qty} ${item.name}${spec}` : `${item.name}${spec}`
      })
      .join('\n')
  }

  const byCat = new Map<CategoryId, ShoppingItem[]>()
  for (const item of open) {
    const arr = byCat.get(item.category) ?? []
    arr.push(item)
    byCat.set(item.category, arr)
  }

  const lines: string[] = [`🛒 ${title} (${open.length})`]
  for (const catId of aisleOrder) {
    const catItems = byCat.get(catId)
    if (!catItems || catItems.length === 0) continue
    const cat = CATEGORIES[catId]
    lines.push('')
    lines.push(`${cat.emoji} ${cat.label}:`)
    for (const item of catItems) {
      const qty = item.displayAmount || formatAmount(item.amount, item.unit)
      const extra = [qty, item.specification].filter(Boolean).join(' · ')
      lines.push(`• ${item.name}${extra ? ` (${extra})` : ''}`)
    }
  }
  return lines.join('\n')
}

export interface CalendarDayInfo {
  dayIndex: number
  weekdayShort: string
  weekdayLong: string
  dayNumber: number
  dateLabel: string
  isToday: boolean
}

const SHORT_MON_FIRST = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So']

/**
 * Generates simple, real calendar days (Monday-first) for the in-app week calendar.
 */
export function getWeekCalendarDays(
  daysCount: number,
  weekOffset = 0,
  baseDate = new Date()
): CalendarDayInfo[] {
  const today = new Date(baseDate)
  today.setHours(0, 0, 0, 0)
  const dayOfWeek = today.getDay() // 0=Sun..6=Sat
  const diffToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek

  const monday = new Date(today)
  monday.setDate(today.getDate() + diffToMonday + weekOffset * 7)

  const count = Math.max(1, Math.min(14, daysCount))
  const result: CalendarDayInfo[] = []

  for (let i = 0; i < count; i++) {
    const d = new Date(monday)
    d.setDate(monday.getDate() + i)
    const dd = String(d.getDate()).padStart(2, '0')
    const mm = String(d.getMonth() + 1).padStart(2, '0')
    result.push({
      dayIndex: i,
      weekdayShort: SHORT_MON_FIRST[i % 7],
      weekdayLong: i < 7 ? PLAN_DAY_NAMES[i] : `${PLAN_DAY_NAMES[i % 7]} (W2)`,
      dayNumber: d.getDate(),
      dateLabel: `${dd}.${mm}.`,
      isToday: d.getTime() === today.getTime(),
    })
  }
  return result
}

/**
 * Formats the current meal plan as clean, readable text for WhatsApp / family chat.
 */
export function formatWeekPlanText(
  plannedMeals: PlannedMeal[],
  recipes: Recipe[],
  options: {
    householdName?: string
    daysCount?: number
    weekOffset?: number
    baseDate?: Date
  } = {}
): string {
  const {
    householdName = 'Speisekorb',
    daysCount = 7,
    weekOffset = 0,
    baseDate = new Date(),
  } = options

  const currentWeekKey = getIsoWeekKey(baseDate)
  const targetWeekKey = getWeekKeyForOffset(weekOffset, baseDate)
  const recipeMap = new Map(recipes.filter((r) => !r.deletedAt).map((r) => [r.id, r]))
  const active = plannedMeals.filter(
    (m) => !m.deletedAt && !m.cooked && resolveMealWeekKey(m, currentWeekKey) === targetWeekKey
  )
  if (active.length === 0) return `📅 Wochenplan (${householdName}): noch keine Gerichte geplant.`

  const days = getWeekCalendarDays(daysCount, weekOffset, baseDate)
  const rangeLabel = `${days[0].dateLabel} – ${days[days.length - 1].dateLabel}`
  const lines: string[] = [`📅 Wochenplan ${householdName} (${rangeLabel})`]

  for (const day of days) {
    const dayMeals = active.filter((m) => m.dayIndex === day.dayIndex)
    if (dayMeals.length === 0) continue
    const items = dayMeals
      .map((m) => {
        const r = recipeMap.get(m.recipeId)
        if (!r) return null
        return `${r.title} (${m.servings} Pers.)`
      })
      .filter(Boolean)
    if (items.length > 0) {
      lines.push(`• ${day.weekdayShort} ${day.dateLabel}: ${items.join(' · ')}`)
    }
  }

  return lines.join('\n')
}

export function downloadBackupFile(state: AppState): void {
  const json = serializeBackup(state)
  const dateStr = new Date().toISOString().slice(0, 10)
  const blob = new Blob([json], { type: 'application/json;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `speisekorb-backup-${dateStr}.json`
  a.click()
  URL.revokeObjectURL(url)
}
