import { CATEGORIES, SUPERMARKETS } from '../data/catalog'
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

function formatIcsDateLocal(date: Date, hhmm: string): string {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  const [hh, mm] = hhmm.split(':').map((x) => x.padStart(2, '0'))
  return `${y}${m}${d}T${hh}${mm}00`
}

export function buildWeekPlanIcs(
  plannedMeals: PlannedMeal[],
  recipes: Recipe[],
  householdName = 'Speisekorb',
  baseDate = new Date()
): string {
  const recipeMap = new Map(recipes.filter((r) => !r.deletedAt).map((r) => [r.id, r]))
  const active = plannedMeals.filter((m) => !m.deletedAt && !m.cooked)

  // Align dayIndex 0 to Monday of current week (or today if flexible)
  const dayOfWeek = baseDate.getDay() // 0=Sun..6=Sat
  const diffToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek
  const monday = new Date(baseDate)
  monday.setHours(0, 0, 0, 0)
  monday.setDate(baseDate.getDate() + diffToMonday)

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Speisekorb//Wochenplan//DE',
    'CALSCALE:GREGORIAN',
  ]

  active.forEach((meal, idx) => {
    const recipe = recipeMap.get(meal.recipeId)
    if (!recipe) return
    const eventDay = new Date(monday)
    eventDay.setDate(monday.getDate() + (meal.dayIndex ?? idx))

    const startHhMm =
      meal.slot === 'breakfast' ? '08:30' : meal.slot === 'lunch' ? '12:30' : '18:30'
    const endHhMm =
      meal.slot === 'breakfast' ? '09:15' : meal.slot === 'lunch' ? '13:15' : '19:30'

    const prefix = meal.isLeftover ? '🍱 Reste: ' : '🍽️ '
    const summary = `${prefix}${recipe.title} (${meal.servings} Pers.)`
    const descParts = [
      `${householdName} · ${meal.isLeftover ? 'Reste vom Vortag (0 Min.)' : `${recipe.prepMinutes} Min.`}`,
      meal.note ? `Notiz: ${meal.note}` : '',
      meal.isLeftover
        ? ''
        : `Zutaten: ${recipe.ingredients.map((i) => i.name).join(', ')}`,
    ].filter(Boolean)

    lines.push(
      'BEGIN:VEVENT',
      `UID:speisekorb-meal-${meal.id}@speisekorb.app`,
      `DTSTART:${formatIcsDateLocal(eventDay, startHhMm)}`,
      `DTEND:${formatIcsDateLocal(eventDay, endHhMm)}`,
      `SUMMARY:${summary.replace(/[,;]/g, ' ')}`,
      `DESCRIPTION:${descParts.join('\\n').replace(/[,;]/g, ' ')}`,
      'END:VEVENT'
    )
  })

  lines.push('END:VCALENDAR')
  return lines.join('\r\n')
}

export function downloadWeekPlanIcs(
  plannedMeals: PlannedMeal[],
  recipes: Recipe[],
  householdName?: string
): void {
  const ics = buildWeekPlanIcs(plannedMeals, recipes, householdName)
  const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = 'speisekorb-wochenplan.ics'
  a.click()
  URL.revokeObjectURL(url)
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
