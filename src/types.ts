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

export type SupermarketId = 'standard' | 'rewe' | 'edeka' | 'aldi' | 'lidl' | 'dm' | 'custom'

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

export type NutritionLabel = 'Proteinreich' | 'Sättigend' | 'Leicht' | 'Ballaststoffreich'

export interface RecipeNutrition {
  kcal?: number
  protein?: number
  carbs?: number
  fat?: number
}

export interface Recipe {
  id: string
  title: string
  subtitle: string
  image?: string // Only set if exact matching photo or user-uploaded photo
  coverAccent?: string // Editorial card color if no exact photo
  coverEmoji?: string // Optional art override (e.g. 'art:pizza') or custom emoji
  prepMinutes: number
  defaultServings: number
  proteinGrams: number // 0 if unspecified; kept numeric for backwards compatibility
  nutritionLabels?: NutritionLabel[] // Optional descriptive badges (e.g. Proteinreich, Sättigend)
  nutrition?: RecipeNutrition // Optional exact numbers per serving
  tier: BudgetTier
  mealTypes: MealSlot[]
  tags: string[]
  ingredients: IngredientSpec[]
  steps: string[]
  sourceUrl?: string
  familyNote?: string // Persistent household cooking note (e.g. "400 g Nudeln reichen für uns")
  isCustom?: boolean
  favorite?: boolean
  cookedCount?: number
  lastCookedAt?: string
  updatedAt?: string
  deletedAt?: string
}

export interface PlannedMeal {
  id: string
  recipeId: string
  dayIndex: number // 0 .. days-1 (used in 'days' layout)
  weekKey?: string // ISO week e.g. "2026-W49" (omitted defaults to current week)
  slot: MealSlot
  servings: number
  note?: string
  addedBy?: string
  cooked?: boolean
  ownedIngredientKeys?: string[] // Ingredients user already has at home for THIS meal (e.g. Reis, Nudeln)
  updatedAt: string
  deletedAt?: string
}

export interface WeekTemplateMeal {
  recipeId: string
  dayIndex: number
  slot: MealSlot
  servings: number
  note?: string
}

export interface WeekTemplate {
  id: string
  name: string
  emoji: string
  meals: WeekTemplateMeal[]
  updatedAt: string
  deletedAt?: string
}

export type ItemUrgency = 'urgent' | 'offer' | 'whenever'

export interface ShoppingItem {
  id: string
  name: string
  normalizedKey: string
  amount?: number
  unit?: Unit
  displayAmount?: string // e.g. "2 Pack." after smart supermarket package math
  packHint?: string // e.g. "375 g für Rezepte · ~125 g Rest für die Woche"
  specification?: string
  urgency?: ItemUrgency // Bring!-style priority label: urgent ("Dringend"), offer ("Im Angebot"), whenever ("Wenn's passt")
  photo?: string // Compact compressed product photo data URL to prevent wrong purchases
  listId?: string // undefined = Hauptliste ("Einkauf"); otherwise CustomShoppingList.id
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

export interface CustomShoppingList {
  id: string
  name: string
  emoji: string
  updatedAt: string
  deletedAt?: string
}

export interface LoyaltyCard {
  id: string
  name: string
  cardNumber?: string
  color: string
  emoji: string
  photo?: string
  note?: string
  updatedAt: string
  deletedAt?: string
}

export interface HouseholdPing {
  id: string
  memberName: string
  message: string
  sentAt: string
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
  updatedAt?: string
  deletedAt?: string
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
  updatedAt?: string
  deletedAt?: string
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
  includeNextWeekInShopping?: boolean // Opt-in: include next ISO week's planned meals in shopping list
  budgetEnabled: boolean
  weeklyBudget: number
  budgetTier: BudgetTier
  supermarket: SupermarketId
  customAisleOrder?: CategoryId[]
}

export interface HouseholdInfo {
  name: string
  nameUpdatedAt?: string
  code: string
  members: HouseholdMember[]
  membersUpdatedAt?: string
  activeShopper: ActiveShopper | null
  activeShopperUpdatedAt?: string
  latestPing?: HouseholdPing | null
  geminiApiKey?: string // Shared securely across this household via code-scoped Supabase RPC
  geminiApiKeyUpdatedAt?: string
}

export interface PantryInventory {
  dryStapleKeys: string[] // Gelerntes Gewürz- & Dauer-Basis-Regal
  fridgeKeys: string[] // Frisches & Vorräte zu Hause (Gemüse, Obst, Butter, Milch, Eier, Käse...)
  itemTimestamps?: Record<string, string> // Per-key timestamps ("dry:oregano" / "fridge:butter") for conflict-free multi-phone sync
  updatedAt: string
}

export interface CustomItemTemplate {
  id: string // normalizedKey
  name: string
  icon: string
  defaultAmount: number
  defaultUnit: Unit
  category: CategoryId
  store: StoreType
  specification?: string
  updatedAt: string
  deletedAt?: string
}

export interface AppState {
  version: number
  updatedAt: string
  household: HouseholdInfo
  settings: PlannerSettings
  settingsUpdatedAt?: string
  recipes: Recipe[]
  plannedMeals: PlannedMeal[]
  weekTemplates: WeekTemplate[]
  shoppingItems: ShoppingItem[]
  customLists?: CustomShoppingList[]
  loyaltyCards?: LoyaltyCard[]
  dismissedAutoKeys: string[] // Synced & persisted! Prevents bought recipe items from reappearing
  pantry: PantryInventory
  votes: Record<string, string[]> // recipeId -> array of memberIds who want this dish this week
  votesUpdatedAt?: Record<string, string> // Per-recipe vote timestamps so un-voting never resurrects on sync
  votesDemoCleared?: boolean // One-time migration flag ensuring preview demo likes stay cleared
  weeklyBasics: BasicBoardItem[] // Fully customizable Bring-style quick-add everyday basics!
  basicCollections: BasicCollection[]
  customItems?: CustomItemTemplate[] // Learned & custom household items ("Meine Sachen") synced across phones
  purchaseHistory: PurchaseRecord[]
  spendHistory: SpendRecord[]
  reminders: ReminderSetting[]
  remindersUpdatedAt?: string
}
