import { DEFAULT_BASIC_COLLECTIONS, WEEKLY_BASICS_BOARD } from './catalog'
import { STARTER_RECIPES } from './recipes'
import type { AppState, WeekTemplate } from '../types'
import { buildSyncedShoppingList, normalizeKey } from '../utils/ingredients'
import { generateHouseholdCode } from '../utils/sync'

export const DEFAULT_WEEK_TEMPLATES: WeekTemplate[] = [
  {
    id: 'tpl-family-classics',
    name: 'Familien-Klassiker (4 Tage)',
    emoji: '🍝',
    updatedAt: '2026-01-01T00:00:00.000Z',
    meals: [
      { recipeId: 'spaghetti-bolognese', dayIndex: 0, slot: 'main', servings: 4 },
      { recipeId: 'ofengemuese-feta', dayIndex: 1, slot: 'main', servings: 4 },
      { recipeId: 'haehnchen-gemuese-curry', dayIndex: 2, slot: 'main', servings: 4 },
      { recipeId: 'klassische-pfannkuchen', dayIndex: 3, slot: 'main', servings: 4 },
    ],
  },
  {
    id: 'tpl-sport-protein',
    name: 'Schnell & Proteinreich',
    emoji: '💪',
    updatedAt: '2026-01-01T00:00:00.000Z',
    meals: [
      { recipeId: 'high-protein-haehnchen-bowl', dayIndex: 0, slot: 'main', servings: 4 },
      { recipeId: 'wraps-selbstbelegen', dayIndex: 1, slot: 'main', servings: 4 },
      { recipeId: 'lachs-reis-brokkoli', dayIndex: 2, slot: 'main', servings: 4 },
      { recipeId: 'thunfisch-protein-wraps', dayIndex: 3, slot: 'main', servings: 4 },
    ],
  },
  {
    id: 'tpl-budget-easy',
    name: 'Günstig & Stressfrei',
    emoji: '€',
    updatedAt: '2026-01-01T00:00:00.000Z',
    meals: [
      { recipeId: 'tomaten-sahne-pasta', dayIndex: 0, slot: 'main', servings: 4 },
      { recipeId: 'kartoffelsuppe', dayIndex: 1, slot: 'main', servings: 8, note: 'Für 2 Tage gekocht' },
      { recipeId: 'kartoffelsuppe', dayIndex: 2, slot: 'main', servings: 4, isLeftover: true, note: 'Reste vom Vortag' },
      { recipeId: 'gebratener-eierreis', dayIndex: 3, slot: 'main', servings: 4 },
    ],
  },
]

export function createInitialState(customCode?: string): AppState {
  const now = new Date().toISOString()

  // Echte Dauer-Basics & Gewürzregal (werden vorausgesetzt & lernen automatisch mit; Nudeln/Reis kommen normal auf die Liste!)
  const defaultDryDrawer = [
    'Zucker',
    'Backpulver',
    'Salz',
    'Pfeffer',
    'Olivenöl',
    'Rapsöl / Bratöl',
    'Essig',
    'Gemüsebrühe',
    'Paprikapulver',
    'Oregano',
    'Zimt',
  ].map(normalizeKey)

  // Beispiel-Kühlschrank-Start (Butter & Eier sind z. B. schon da!)
  const defaultFridge = ['Butter', 'Eier', 'Zwiebeln', 'Knoblauch'].map(normalizeKey)

  const initialPlanned = [
    {
      id: 'plan-init-1',
      recipeId: 'spaghetti-bolognese',
      dayIndex: 0,
      slot: 'main' as const,
      servings: 4,
      note: 'Gerne mit frischem Basilikum',
      addedBy: 'Person 1',
      cooked: false,
      updatedAt: now,
    },
    {
      id: 'plan-init-2',
      recipeId: 'ofengemuese-feta',
      dayIndex: 1,
      slot: 'main' as const,
      servings: 4,
      addedBy: 'Person 2',
      cooked: false,
      updatedAt: now,
    },
  ]

  const initialManualItems = [
    {
      id: 'manual-init-1',
      name: 'Frischkäse',
      normalizedKey: normalizeKey('Frischkäse'),
      amount: 1,
      unit: 'Becher' as const,
      displayAmount: '1 Becher',
      specification: 'Kräuter oder Natur',
      category: 'dairy' as const,
      store: 'supermarket' as const,
      checked: false,
      sourceRecipes: [],
      sourceType: 'staple' as const,
      addedBy: 'Person 2',
      isManual: true,
      icon: '🧀',
      updatedAt: now,
    },
    {
      id: 'manual-init-2',
      name: 'Küchenrolle',
      normalizedKey: normalizeKey('Küchenrolle'),
      amount: 1,
      unit: 'Pack.' as const,
      displayAmount: '1 Pack.',
      category: 'household' as const,
      store: 'supermarket' as const,
      checked: false,
      sourceRecipes: [],
      sourceType: 'staple' as const,
      addedBy: 'Person 1',
      isManual: true,
      icon: '🧻',
      updatedAt: now,
    },
  ]

  const pantry = {
    dryStapleKeys: defaultDryDrawer,
    fridgeKeys: defaultFridge,
    itemTimestamps: {},
    updatedAt: now,
  }

  const shoppingItems = buildSyncedShoppingList(
    initialPlanned,
    STARTER_RECIPES,
    pantry,
    initialManualItems,
    []
  )

  return {
    version: 2,
    updatedAt: now,
    household: {
      name: 'Unser Haushalt',
      code: (customCode || generateHouseholdCode()).toUpperCase(),
      members: [
        { id: 'm1', name: 'Person 1', avatar: '🧑‍🍳', color: '#D8523A' },
        { id: 'm2', name: 'Person 2', avatar: '🥗', color: '#2B7A54' },
        { id: 'm3', name: 'Person 3', avatar: '🍝', color: '#C87B1A' },
        { id: 'm4', name: 'Person 4', avatar: '🥑', color: '#3A6684' },
      ],
      activeShopper: null,
    },
    settings: {
      peopleCount: 4,
      daysCount: 5,
      planLayout: 'flexible',
      mealMode: 'single',
      budgetEnabled: false,
      weeklyBudget: 90,
      budgetTier: 'normal',
      supermarket: 'rewe',
    },
    recipes: STARTER_RECIPES,
    plannedMeals: initialPlanned,
    weekTemplates: DEFAULT_WEEK_TEMPLATES,
    shoppingItems,
    dismissedAutoKeys: [],
    pantry,
    votes: {},
    votesDemoCleared: true,
    weeklyBasics: WEEKLY_BASICS_BOARD,
    basicCollections: DEFAULT_BASIC_COLLECTIONS,
    // Start clean (no misleading fake purchase history on Day 1 — demo can be toggled in Household)
    purchaseHistory: [],
    spendHistory: [],
    reminders: [
      {
        id: 'rem-evening',
        label: 'Auf dem Rückweg kurz einkaufen?',
        days: [2, 4],
        time: '17:30',
        enabled: true,
        hint: 'Kurz prüfen, was auf der gemeinsamen Einkaufsliste steht.',
      },
    ],
  }
}

/**
 * Neutral placeholder state used when a fresh phone joins an existing household via ?join=CODE
 * or switches codes via joinHouseholdCode(). Uses epoch-empty timestamps and zero demo items so
 * remote household data always wins cleanly on first cloud sync without overwriting the family.
 */
export function createJoiningState(code: string): AppState {
  return {
    version: 2,
    updatedAt: '',
    household: {
      name: 'Haushalt wird geladen…',
      code: code.trim().toUpperCase(),
      members: [{ id: 'm1', name: 'Person 1', avatar: '🧑‍🍳', color: '#D8523A' }],
      activeShopper: null,
    },
    settings: {
      peopleCount: 4,
      daysCount: 5,
      planLayout: 'flexible',
      mealMode: 'single',
      budgetEnabled: false,
      weeklyBudget: 90,
      budgetTier: 'normal',
      supermarket: 'rewe',
    },
    recipes: STARTER_RECIPES,
    plannedMeals: [],
    weekTemplates: DEFAULT_WEEK_TEMPLATES,
    shoppingItems: [],
    customLists: [],
    loyaltyCards: [],
    dismissedAutoKeys: [],
    pantry: {
      dryStapleKeys: [],
      fridgeKeys: [],
      itemTimestamps: {},
      updatedAt: '',
    },
    votes: {},
    votesUpdatedAt: {},
    votesDemoCleared: true,
    weeklyBasics: WEEKLY_BASICS_BOARD,
    basicCollections: DEFAULT_BASIC_COLLECTIONS,
    customItems: [],
    purchaseHistory: [],
    spendHistory: [],
    reminders: [],
  }
}
