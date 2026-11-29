import { DEFAULT_STARTER_PACKS } from './catalog'
import { STARTER_RECIPES } from './recipes'
import type { AppState } from '../types'
import { buildSyncedShoppingList, normalizeKey } from '../utils/ingredients'
import { generateHouseholdCode } from '../utils/sync'
import { createSamplePurchaseHistory } from '../utils/tracker'

export function createInitialState(customCode?: string): AppState {
  const defaultPantry = [
    'Salz',
    'Pfeffer',
    'Olivenöl',
    'Rapsöl / Bratöl',
    'Gemüsebrühe',
    'Paprikapulver',
    'Oregano',
    'Zimt',
    'Mehl',
    'Zucker',
  ].map(normalizeKey)

  const initialPlanned = [
    {
      id: 'plan-init-1',
      recipeId: 'spaghetti-bolognese',
      dayIndex: 0,
      slot: 'main' as const,
      servings: 4,
      note: 'Gerne mit frischem Basilikum',
      addedBy: 'Person 1',
    },
    {
      id: 'plan-init-2',
      recipeId: 'ofengemuese-feta',
      dayIndex: 1,
      slot: 'main' as const,
      servings: 4,
      addedBy: 'Person 2',
    },
  ]

  const initialManualItems = [
    {
      id: 'manual-init-1',
      name: 'Frischkäse',
      normalizedKey: normalizeKey('Frischkäse'),
      amount: 1,
      unit: 'Becher' as const,
      specification: 'Natur oder Kräuter',
      category: 'dairy' as const,
      checked: false,
      sourceRecipes: [],
      addedBy: 'Person 2',
      isManual: true,
      estimatedPrice: 1.7,
      icon: '🧀',
    },
    {
      id: 'manual-init-2',
      name: 'Küchenrolle',
      normalizedKey: normalizeKey('Küchenrolle'),
      amount: 1,
      unit: 'Pack.' as const,
      category: 'household' as const,
      checked: false,
      sourceRecipes: [],
      addedBy: 'Person 1',
      isManual: true,
      estimatedPrice: 2.6,
      icon: '🧻',
    },
  ]

  const shoppingItems = buildSyncedShoppingList(
    initialPlanned,
    STARTER_RECIPES,
    defaultPantry,
    initialManualItems
  )

  return {
    version: 1,
    updatedAt: new Date().toISOString(),
    household: {
      name: 'Unser Haushalt',
      code: (customCode || generateHouseholdCode()).toUpperCase(),
      members: [
        { id: 'm1', name: 'Person 1', avatar: '🧑‍🍳', color: '#D8523A' },
        { id: 'm2', name: 'Person 2', avatar: '🥗', color: '#2B7A54' },
        { id: 'm3', name: 'Person 3', avatar: '🍝', color: '#C97E1B' },
        { id: 'm4', name: 'Person 4', avatar: '🥑', color: '#3E6B89' },
      ],
      activeShopper: null,
    },
    settings: {
      peopleCount: 4,
      daysCount: 5,
      mealMode: 'single',
      budgetEnabled: true,
      weeklyBudget: 85,
      budgetTier: 'normal',
      supermarket: 'rewe',
    },
    recipes: STARTER_RECIPES,
    plannedMeals: initialPlanned,
    shoppingItems,
    pantryKeys: defaultPantry,
    starterPacks: DEFAULT_STARTER_PACKS,
    purchaseHistory: createSamplePurchaseHistory(),
    spendHistory: [],
    reminders: [
      {
        id: 'rem-evening',
        label: 'Unterwegs kurz einkaufen?',
        days: [2, 4],
        time: '17:30',
        enabled: true,
        hint: 'Auf dem Heimweg kurz prüfen, ob noch Artikel auf der Liste stehen.',
      },
      {
        id: 'rem-weekend',
        label: 'Wochenplan & Großeinkauf planen',
        days: [6],
        time: '10:00',
        enabled: false,
        hint: 'Gemeinsam Gerichte für die nächste Woche auswählen.',
      },
    ],
  }
}
