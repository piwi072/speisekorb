/**
 * Pure ISO-8601 week key helpers (Monday-first, e.g. "2026-W49") with zero circular dependencies.
 * Used by WeekPlanner, PlanQuickCheckModal, exportShare, stateActions, and shopping auto-sync.
 */

function getMondayOfDate(date: Date): Date {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate())
  const dayOfWeek = d.getDay() // 0=Sun..6=Sat
  const diffToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek
  d.setDate(d.getDate() + diffToMonday)
  return d
}

/**
 * Computes the ISO-8601 week key (e.g. "2026-W49") for a local calendar date.
 * Handles year boundaries cleanly (Dec 29..Jan 3 belong to the ISO year of their Thursday).
 */
export function getIsoWeekKey(date: Date = new Date()): string {
  const utc = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()))
  const dayNum = utc.getUTCDay() || 7 // Mon=1 .. Sun=7
  utc.setUTCDate(utc.getUTCDate() + 4 - dayNum) // Nearest Thursday determines ISO week-year
  const isoYear = utc.getUTCFullYear()
  const yearStart = new Date(Date.UTC(isoYear, 0, 1))
  const weekNo = Math.ceil(((utc.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7)
  return `${isoYear}-W${String(weekNo).padStart(2, '0')}`
}

/**
 * Computes the ISO week key for a week offset relative to baseDate (0 = this week, 1 = next week, -1 = last week).
 */
export function getWeekKeyForOffset(weekOffset: number, baseDate: Date = new Date()): string {
  const monday = getMondayOfDate(baseDate)
  monday.setDate(monday.getDate() + weekOffset * 7)
  return getIsoWeekKey(monday)
}

/**
 * Resolves a planned meal's ISO week key, defaulting legacy meals without weekKey to the current week.
 */
export function resolveMealWeekKey(
  meal: { weekKey?: string },
  currentWeekKey: string = getIsoWeekKey()
): string {
  return meal.weekKey && /^\d{4}-W\d{2}$/.test(meal.weekKey) ? meal.weekKey : currentWeekKey
}

/**
 * Extracts the numeric calendar week (e.g. "2026-W09" -> 9) for compact "KW 9" display.
 */
export function parseIsoWeekNumber(weekKey: string): number | null {
  const match = weekKey.match(/^\d{4}-W(\d{2})$/)
  return match ? Number(match[1]) : null
}
