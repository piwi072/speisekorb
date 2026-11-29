export type CategoryId =
  | 'produce'
  | 'bakery'
  | 'dairy'
  | 'meat'
  | 'pantry'
  | 'canned'
  | 'spices'
  | 'frozen'
  | 'drinks'
  | 'household'

export type SupermarketId = 'standard' | 'rewe' | 'edeka' | 'aldi' | 'lidl' | 'dm'

export type BudgetTier = 'basic' | 'normal' | 'genuss'

export type MealMode = 'single' | 'three_meals'

export type MealSlot = 'main' | 'breakfast' | 'lunch' | 'dinner'

export type Unit =
  | 'g'
  | 'kg'
  | 'ml'
  | 'l'
  | 'Stk'
  | 'EL'
  | 'TL'
  | 'Pack.'
  | 'Dose'
  | 'Bund'
  | 'Becher'
  | 'Scheiben'
  | 'Prise'

export type TabId = 'dishes' | 'plan' | 'shopping' | 'household'

export interface IngredientSpec {
  name: string
  amount: number
  unit: Unit
  category: CategoryId
  estimatedPrice?: number // EUR for the recipe's defaultServings
  note?: string
}

export interface Recipe {
  id: string
  title: string
  subtitle: string
  image: string
  prepMinutes: number
  defaultServings: number
  tier: BudgetTier
  mealTypes: MealSlot[]
  tags: string[]
  ingredients: IngredientSpec[]
  steps: string[]
  sourceUrl?: string
  isCustom?: boolean
  favorite?: boolean
}

export interface PlannedMeal {
  id: string
  recipeId: string
  dayIndex: number // 0 .. days-1
  slot: MealSlot
  servings: number
  note?: string
  addedBy?: string
}

export interface ShoppingItem {
  id: string
  name: string
  normalizedKey: string
  amount?: number
  unit?: Unit
  specification?: string
  category: CategoryId
  checked: boolean
  checkedAt?: string
  sourceRecipes: string[]
  addedBy?: string
  isManual?: boolean
  estimatedPrice?: number
  icon: string
}

export interface StarterPackItem {
  name: string
  amount?: number
  unit?: Unit
  category: CategoryId
  icon: string
  estimatedPrice?: number
  specification?: string
}

export interface StarterPack {
  id: string
  name: string
  description: string
  emoji: string
  items: StarterPackItem[]
}

export interface PurchaseRecord {
  id: string
  itemName: string
  normalizedKey: string
  category: CategoryId
  icon: string
  quantity: number
  unit?: Unit
  purchasedAt: string // ISO date
  price?: number
}

export interface SpendRecord {
  id: string
  date: string
  amount: number
  store: SupermarketId
  itemCount: number
}

export interface ReminderSetting {
  id: string
  label: string
  days: number[] // 0=So, 1=Mo, ... 6=Sa
  time: string // "HH:MM"
  enabled: boolean
  hint?: string
}

export interface HouseholdMember {
  id: string
  name: string
  avatar: string
  color: string
}

export interface ActiveShopper {
  memberName: string
  startedAt: string
  store: SupermarketId
  note?: string
}

export interface PlannerSettings {
  peopleCount: number // 1 .. 12 (works for solo, couples, families)
  daysCount: number // 1 .. 14
  mealMode: MealMode
  budgetEnabled: boolean
  weeklyBudget: number
  budgetTier: BudgetTier
  supermarket: SupermarketId
}

export interface HouseholdInfo {
  name: string
  code: string
  members: HouseholdMember[]
  activeShopper: ActiveShopper | null
}

export interface AppState {
  version: number
  updatedAt: string
  household: HouseholdInfo
  settings: PlannerSettings
  recipes: Recipe[]
  plannedMeals: PlannedMeal[]
  shoppingItems: ShoppingItem[]
  pantryKeys: string[] // normalized ingredient keys currently in stock at home
  starterPacks: StarterPack[]
  purchaseHistory: PurchaseRecord[]
  spendHistory: SpendRecord[]
  reminders: ReminderSetting[]
}
