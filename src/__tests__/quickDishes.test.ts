import { describe, expect, it } from 'vitest'
import { createInitialState } from '../data/defaultState'
import {
  applyQuickPlanNewDish,
  applyToggleMealCooked,
  createQuickRecipe,
} from '../store/stateActions'
import { inferDishArtId } from '../utils/dishArt'
import { matchRecipesToKitchen } from '../utils/kitchenMatcher'

describe('Quick-Gerichte — Name reicht, direkt einplanen & abhaken', () => {
  it('creates a valid 0-ingredient Quick-Gericht with optional details defaulted cleanly', () => {
    const quick = createQuickRecipe('  Eier mit Speck  ', 3)
    expect(quick.title).toBe('Eier mit Speck')
    expect(quick.subtitle).toBe('Quick-Gericht')
    expect(quick.prepMinutes).toBe(0)
    expect(quick.proteinGrams).toBe(0)
    expect(quick.defaultServings).toBe(3)
    expect(quick.ingredients).toEqual([])
    expect(quick.steps).toEqual([])
    expect(quick.isCustom).toBe(true)

    expect(inferDishArtId({ title: quick.title })).toBe('breakfast')
    expect(inferDishArtId({ title: 'Brotzeit mit Käse' })).toBe('breakfast')
  })

  it('plans a new Quick-Gericht atomically without polluting the shopping list and reuses existing title on replan', () => {
    let state = createInitialState('KORB-QUICK')
    state = { ...state, plannedMeals: [], shoppingItems: [] }

    // Ignores empty/whitespace titles
    expect(applyQuickPlanNewDish(state, '   ', { dayIndex: 0 }, 'Tester')).toBe(state)

    state = applyQuickPlanNewDish(
      state,
      'Eier mit Speck',
      { dayIndex: 2, slot: 'breakfast', weekKey: '2026-W49' },
      'Tester'
    )

    const liveQuick = state.recipes.filter((r) => !r.deletedAt && r.title === 'Eier mit Speck')
    expect(liveQuick).toHaveLength(1)
    expect(liveQuick[0].ingredients).toHaveLength(0)

    const activeMeals = state.plannedMeals.filter((m) => !m.deletedAt)
    expect(activeMeals).toHaveLength(1)
    expect(activeMeals[0].recipeId).toBe(liveQuick[0].id)
    expect(activeMeals[0].dayIndex).toBe(2)
    expect(activeMeals[0].weekKey).toBe('2026-W49')
    // Zero ingredients -> nothing added to shopping list
    expect(state.shoppingItems.filter((i) => !i.deletedAt)).toHaveLength(0)

    // Re-planning with same title (different casing) reuses existing recipe without duplicating
    state = applyQuickPlanNewDish(
      state,
      'eier mit speck',
      { dayIndex: 4, weekKey: '2026-W49' },
      'Tester'
    )
    expect(
      state.recipes.filter((r) => !r.deletedAt && r.title.toLowerCase() === 'eier mit speck')
    ).toHaveLength(1)
    expect(state.plannedMeals.filter((m) => !m.deletedAt)).toHaveLength(2)

    // Checking off & unchecking Quick-Gericht works cleanly
    const mealId = activeMeals[0].id
    state = applyToggleMealCooked(state, mealId)
    expect(state.plannedMeals.find((m) => m.id === mealId)?.cooked).toBe(true)
    expect(state.recipes.find((r) => r.id === liveQuick[0].id)?.cookedCount).toBe(1)

    state = applyToggleMealCooked(state, mealId)
    expect(state.plannedMeals.find((m) => m.id === mealId)?.cooked).toBe(false)
    expect(state.recipes.find((r) => r.id === liveQuick[0].id)?.cookedCount).toBe(0)
  })

  it('excludes 0-ingredient Quick-Gerichte from kitchen pantry matches', () => {
    const state = createInitialState('KORB-MATCH-QUICK')
    const quick = createQuickRecipe('Eier mit Speck')
    const matches = matchRecipesToKitchen([quick], state.pantry, ['leftovers'], {
      purchaseHistory: state.purchaseHistory,
      shoppingItems: state.shoppingItems,
    })
    expect(matches).toHaveLength(0)
  })
})
