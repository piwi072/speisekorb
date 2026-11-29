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

export type StoreType = 'supermarket' | 'drogerie' | 'bakery'

export type SupermarketId = 'standard' | 'rewe' | 'edeka' | 'aldi' | 'lidl' | 'dm'

export type BudgetTier = 'basic' | 'normal'

export type MealMode = 'single' | 'three_meals'

export type PlanLayout = 'flexible' | 'days'

export type MealSlot = 'main' | 'breakfast' | 'lunch' | 'dinner'

export type CookingGoal = 'leftovers' | 'protein' | 'quick' | 'basic' | 'veggie'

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

export type TabId = 'dishes' | 'plan' | 'kitchen' | 'shopping' | 'household'

export interface IngredientSpec {
  name: string
  amount: number
  unit: Unit
  category: CategoryId
  note?: string
}

export interface Recipe {
  id: string
  title: string
  subtitle: string
  image?: string // Only set if exact matching photo or user-uploaded photo
  coverAccent?: string // Editorial card color if no exact photo
  coverEmoji?: string
  prepMinutes: number
  defaultServings: number
  proteinGrams: number // per serving, for post-workout / High-Protein filter
  tier: BudgetTier
  mealTypes: MealSlot[]
  tags: string[]
  ingredients: IngredientSpec[]
  steps: string[]
  sourceUrl?: string
  isCustom?: boolean
  favorite?: boolean
  updatedAt?: string
}

export interface PlannedMeal {
  id: string
  recipeId: string
  dayIndex: number // 0 .. days-1 (used in 'days' layout)
  slot: MealSlot
  servings: number
  note?: string
  addedBy?: string
  cooked?: boolean
  ownedIngredientKeys?: string[] // Ingredients user already has at home for THIS meal (e.g. Reis, Nudeln)
  updatedAt: string
  deletedAt?: string
}

export interface ShoppingItem {
  id: string
  name: string
  normalizedKey: string
  amount?: number
  unit?: Unit
  displayAmount?: string // e.g. "2 Pack." after smart supermarket package math
  packHint?: string // e.g. "375 g für Rezepte · ~125 g Rest für die Woche"
  specification?: string
  category: CategoryId
  store: StoreType
  checked: boolean
  checkedAt?: string
  sourceRecipes: string[]
  sourceType: 'recipe' | 'staple' | 'manual'
  addedBy?: string
  isManual?: boolean
  icon: string
  updatedAt: string
  deletedAt?: string
}

export interface BasicBoardItem {
  id: string
  name: string
  amount: number
  unit: Unit
  category: CategoryId
  store: StoreType
  icon: string
  specification?: string
}

export interface BasicCollectionItem {
  name: string
  amount?: number
  unit?: Unit
  category: CategoryId
  store?: StoreType
  icon: string
  specification?: string
}

export interface BasicCollection {
  id: string
  name: string
  description: string
  emoji: string
  items: BasicCollectionItem[]
}

export interface PurchaseRecord {
  id: string
  itemName: string
  normalizedKey: string
  category: CategoryId
  icon: string
  quantity: number
  unit?: Unit
  sourceType: 'staple' | 'recipe' // Isolates everyday Frühstück/Abendbrot/Haushalt usage from recipes!
  purchasedAt: string // ISO date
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
}

export interface PlannerSettings {
  peopleCount: number // 1 .. 12
  daysCount: number // 1 .. 14
  planLayout: PlanLayout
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

export interface PantryInventory {
  dryStapleKeys: string[] // Gelerntes Gewürz- & Dauer-Basis-Regal
  fridgeKeys: string[] // Frisches & Vorräte zu Hause (Gemüse, Obst, Butter, Milch, Eier, Käse...)
  updatedAt: string
}

export interface AppState {
  version: number
  updatedAt: string
  household: HouseholdInfo
  settings: PlannerSettings
  recipes: Recipe[]
  plannedMeals: PlannedMeal[]
  shoppingItems: ShoppingItem[]
  dismissedAutoKeys: string[] // Synced & persisted! Prevents bought recipe items from reappearing
  pantry: PantryInventory
  votes: Record<string, string[]> // recipeId -> array of memberIds who want this dish this week
  weeklyBasics: BasicBoardItem[] // Fully customizable Bring-style quick-add everyday basics!
  basicCollections: BasicCollection[]
  purchaseHistory: PurchaseRecord[]
  spendHistory: SpendRecord[]
  reminders: ReminderSetting[]
}
