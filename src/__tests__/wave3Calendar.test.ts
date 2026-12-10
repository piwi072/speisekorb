import { describe, expect, it } from 'vitest'
import { createInitialState } from '../data/defaultState'
import { STARTER_RECIPES } from '../data/recipes'
import {
  applyAutoFillWeek,
  applyMovePlannedMeal,
  applySavePlanFromDetail,
  applyToggleMealCooked,
} from '../store/stateActions'
import { formatWeekPlanText } from '../utils/exportShare'
import { buildSyncedShoppingList } from '../utils/ingredients'
import { migrateAppState } from '../utils/migrate'
import {
  getIsoWeekKey,
  getWeekKeyForOffset,
  parseIsoWeekNumber,
  resolveMealWeekKey,
} from '../utils/weekCalendar'

describe('Welle 3 — Real ISO Week Calendar, Rescheduling & Cleanup', () => {
  it('computes accurate ISO-8601 week keys across year boundaries', () => {
    // 2026-01-01 is Thursday -> ISO week 2026-W01
    expect(getIsoWeekKey(new Date(2026, 0, 1))).toBe('2026-W01')
    // 2026-12-31 is Thursday -> ISO week 2026-W53
    expect(getIsoWeekKey(new Date(2026, 11, 31))).toBe('2026-W53')
    // 2025-12-29 (Mon) belongs to ISO week 2026-W01
    expect(getIsoWeekKey(new Date(2025, 11, 29))).toBe('2026-W01')
    // 2027-01-03 (Sun) still belongs to ISO week 2026-W53
    expect(getIsoWeekKey(new Date(2027, 0, 3))).toBe('2026-W53')
    // 2027-01-04 (Mon) starts ISO week 2027-W01
    expect(getIsoWeekKey(new Date(2027, 0, 4))).toBe('2027-W01')

    expect(parseIsoWeekNumber('2026-W01')).toBe(1)
    expect(parseIsoWeekNumber('2026-W53')).toBe(53)
    expect(getWeekKeyForOffset(1, new Date(2026, 11, 31))).toBe('2027-W01')
    expect(resolveMealWeekKey({}, '2026-W01')).toBe('2026-W01')
    expect(resolveMealWeekKey({ weekKey: '2026-W12' }, '2026-W01')).toBe('2026-W12')
  })

  it('scopes shopping sync to active week in calendar mode unless includeNextWeekInShopping is enabled', () => {
    const refDate = new Date(2026, 4, 6) // 2026-W19
    const currentWeek = getIsoWeekKey(refDate)
    const nextWeek = getWeekKeyForOffset(1, refDate)
    const farWeek = getWeekKeyForOffset(2, refDate)

    let state = createInitialState('KORB-CAL')
    state = {
      ...state,
      plannedMeals: [
        {
          id: 'meal-now',
          recipeId: 'spaghetti-bolognese',
          dayIndex: 1,
          weekKey: currentWeek,
          slot: 'main',
          servings: 4,
          addedBy: 'Tester',
          cooked: false,
          updatedAt: '2026-05-06T00:00:00.000Z',
        },
        {
          id: 'meal-next',
          recipeId: 'linsen-dal',
          dayIndex: 2,
          weekKey: nextWeek,
          slot: 'main',
          servings: 4,
          addedBy: 'Tester',
          cooked: false,
          updatedAt: '2026-05-06T00:00:00.000Z',
        },
        {
          id: 'meal-far',
          recipeId: 'haehnchen-brokkoli-reis',
          dayIndex: 3,
          weekKey: farWeek,
          slot: 'main',
          servings: 4,
          addedBy: 'Tester',
          cooked: false,
          updatedAt: '2026-05-06T00:00:00.000Z',
        },
      ],
      shoppingItems: [],
    }

    // Calendar mode without next week opt-in -> only current week ingredients
    const currentOnly = buildSyncedShoppingList(
      state.plannedMeals,
      state.recipes,
      state.pantry,
      [],
      [],
      { planLayout: 'days', includeNextWeekInShopping: false, referenceDate: refDate }
    )
    expect(currentOnly.some((i) => i.normalizedKey === 'spaghetti')).toBe(true)
    expect(currentOnly.some((i) => i.name.toLowerCase().includes('rote linsen'))).toBe(false)
    expect(currentOnly.some((i) => i.name.toLowerCase().includes('brokkoli'))).toBe(false)

    // Calendar mode WITH next week opt-in -> current + next week, still excluding far week
    const withNext = buildSyncedShoppingList(
      state.plannedMeals,
      state.recipes,
      state.pantry,
      [],
      [],
      { planLayout: 'days', includeNextWeekInShopping: true, referenceDate: refDate }
    )
    expect(withNext.some((i) => i.normalizedKey === 'spaghetti')).toBe(true)
    expect(withNext.some((i) => i.name.toLowerCase().includes('rote linsen'))).toBe(true)
    expect(withNext.some((i) => i.name.toLowerCase().includes('brokkoli'))).toBe(false)
  })

  it('moves planned meals across days and weeks with 1-tap applyMovePlannedMeal and re-syncs shopping list', () => {
    const currentWeek = getIsoWeekKey()
    const nextWeek = getWeekKeyForOffset(1)
    let state = createInitialState('KORB-MOVE')
    state = {
      ...state,
      settings: {
        ...state.settings,
        planLayout: 'days',
        includeNextWeekInShopping: false,
      },
      plannedMeals: [],
      shoppingItems: [],
    }

    state = applySavePlanFromDetail(
      state,
      {
        recipeId: 'spaghetti-bolognese',
        servings: 4,
        dayIndex: 0,
        weekKey: currentWeek,
        slot: 'main',
        note: '',
      },
      'Tester'
    )
    const mealId = state.plannedMeals[0].id
    expect(state.shoppingItems.some((i) => !i.deletedAt && i.normalizedKey === 'spaghetti')).toBe(
      true
    )

    // Move to Wednesday same week -> still on shopping list
    state = applyMovePlannedMeal(state, mealId, { dayIndex: 2, weekKey: currentWeek })
    expect(state.plannedMeals[0].dayIndex).toBe(2)
    expect(state.plannedMeals[0].weekKey).toBe(currentWeek)
    expect(state.shoppingItems.some((i) => !i.deletedAt && i.normalizedKey === 'spaghetti')).toBe(
      true
    )

    // Move to next week while next-week shopping is off -> removed from this week's list
    state = applyMovePlannedMeal(state, mealId, { dayIndex: 1, weekKey: nextWeek })
    expect(state.plannedMeals[0].dayIndex).toBe(1)
    expect(state.plannedMeals[0].weekKey).toBe(nextWeek)
    expect(state.shoppingItems.some((i) => !i.deletedAt && i.normalizedKey === 'spaghetti')).toBe(
      false
    )
  })

  it('decrements cookedCount back when unchecking a meal as cooked', () => {
    let state = createInitialState('KORB-COOK-UNDO')
    state = { ...state, plannedMeals: [], shoppingItems: [] }
    state = applySavePlanFromDetail(
      state,
      {
        recipeId: 'spaghetti-bolognese',
        servings: 4,
        dayIndex: 0,
        slot: 'main',
        note: '',
      },
      'Tester'
    )
    const mealId = state.plannedMeals[0].id
    const initialCount = state.recipes.find((r) => r.id === 'spaghetti-bolognese')?.cookedCount ?? 0

    state = applyToggleMealCooked(state, mealId)
    expect(state.plannedMeals[0].cooked).toBe(true)
    expect(state.recipes.find((r) => r.id === 'spaghetti-bolognese')?.cookedCount).toBe(
      initialCount + 1
    )

    // Unchecking restores cookedCount instead of staying permanently incremented
    state = applyToggleMealCooked(state, mealId)
    expect(state.plannedMeals[0].cooked).toBe(false)
    expect(state.recipes.find((r) => r.id === 'spaghetti-bolognese')?.cookedCount).toBe(
      initialCount
    )
  })

  it('fills empty calendar days in applyAutoFillWeek without duplicating recipes and prioritizes votes', () => {
    const targetWeek = getWeekKeyForOffset(1)
    let state = createInitialState('KORB-AUTOFILL')
    state = {
      ...state,
      settings: { ...state.settings, planLayout: 'days', daysCount: 5, mealMode: 'single' },
      votes: { 'linsen-dal': ['m-1', 'm-2'] },
      plannedMeals: [
        {
          id: 'existing-day-1',
          recipeId: 'spaghetti-bolognese',
          dayIndex: 1,
          weekKey: targetWeek,
          slot: 'main',
          servings: 4,
          addedBy: 'Tester',
          cooked: false,
          updatedAt: '2026-05-06T00:00:00.000Z',
        },
      ],
      shoppingItems: [],
    }

    state = applyAutoFillWeek(state, 'Tester', undefined, targetWeek)
    const weekMeals = state.plannedMeals.filter((m) => !m.deletedAt && m.weekKey === targetWeek)
    expect(weekMeals).toHaveLength(5)
    // Existing Tuesday meal is preserved and all 5 days 0..4 are filled once
    expect(new Set(weekMeals.map((m) => m.dayIndex))).toEqual(new Set([0, 1, 2, 3, 4]))
    // No duplicate recipes within the filled week
    expect(new Set(weekMeals.map((m) => m.recipeId)).size).toBe(5)
    // Highly voted recipe gets picked
    expect(weekMeals.some((m) => m.recipeId === 'linsen-dal')).toBe(true)
  })

  it('strips legacy isLeftover/parentMealId entries cleanly during migration and excludes meat recipes from Vegetarisch', () => {
    const legacy = createInitialState('KORB-MIG')
    const rawWithLeftovers = {
      ...legacy,
      plannedMeals: [
        {
          id: 'm1',
          recipeId: 'spaghetti-bolognese',
          dayIndex: 0,
          slot: 'main',
          servings: 4,
          addedBy: 'A',
          cooked: false,
          isLeftover: false,
        },
        {
          id: 'm2',
          recipeId: 'spaghetti-bolognese',
          dayIndex: 1,
          slot: 'main',
          servings: 4,
          addedBy: 'A',
          cooked: false,
          isLeftover: true,
          parentMealId: 'm1',
        },
      ],
    }

    const migrated = migrateAppState(rawWithLeftovers)
    expect(migrated).not.toBeNull()
    expect(migrated!.plannedMeals).toHaveLength(1)
    expect('isLeftover' in migrated!.plannedMeals[0]).toBe(false)
    expect('parentMealId' in migrated!.plannedMeals[0]).toBe(false)

    // Meat-containing recipes must never carry the 'Vegetarisch' tag
    const schupfnudel = STARTER_RECIPES.find((r) => r.id === 'schupfnudel-sauerkraut-pfanne')
    const blechpizza = STARTER_RECIPES.find((r) => r.id === 'hausgemachte-blechpizza')
    expect(schupfnudel?.tags.includes('Vegetarisch')).toBe(false)
    expect(blechpizza?.tags.includes('Vegetarisch')).toBe(false)

    // formatWeekPlanText filters by weekKey cleanly
    const week20Date = new Date(2026, 4, 13) // 2026-W20
    const text = formatWeekPlanText(
      [
        {
          id: 'w1',
          recipeId: 'linsen-dal',
          dayIndex: 0,
          weekKey: '2026-W20',
          slot: 'main',
          servings: 4,
          addedBy: 'A',
          cooked: false,
          updatedAt: '2026-05-06T00:00:00.000Z',
        },
        {
          id: 'w2',
          recipeId: 'spaghetti-bolognese',
          dayIndex: 1,
          weekKey: '2026-W21',
          slot: 'main',
          servings: 4,
          addedBy: 'A',
          cooked: false,
          updatedAt: '2026-05-06T00:00:00.000Z',
        },
      ],
      STARTER_RECIPES,
      { householdName: 'Test', daysCount: 7, weekOffset: 0, baseDate: week20Date }
    )
    expect(text).toContain('Linsen')
    expect(text).not.toContain('Spaghetti Bolognese')
  })
})
