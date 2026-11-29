import { CATEGORIES, GROCERY_CATALOG, type CatalogItem } from '../data/catalog'
import type {
  CategoryId,
  PantryInventory,
  PlannedMeal,
  Recipe,
  ShoppingItem,
  StoreType,
  Unit,
} from '../types'

export function normalizeKey(name: string): string {
  return name
    .toLowerCase()
    .trim()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

export function lookupCatalogItem(name: string): CatalogItem | undefined {
  const clean = name.toLowerCase().trim()
  if (!clean) return undefined
  const norm = normalizeKey(name)

  // 1. Exact name or exact keyword match
  const exact = GROCERY_CATALOG.find(
    (c) =>
      normalizeKey(c.name) === norm ||
      c.name.toLowerCase() === clean ||
      c.keywords?.some((kw) => kw === clean || normalizeKey(kw) === norm)
  )
  if (exact) return exact

  // 2. Clean singular/plural or word-boundary match (never match 1-2 char substrings like "ei" in "reis")
  if (clean.length < 3) return undefined
  return GROCERY_CATALOG.find((c) => {
    const cLower = c.name.toLowerCase()
    if (clean.length >= 4 && cLower.includes(clean)) return true
    if (cLower.length >= 4 && clean.includes(cLower)) return true
    return c.keywords?.some(
      (kw) => (kw.length >= 4 && clean.includes(kw)) || (clean.length >= 4 && kw.includes(clean))
    )
  })
}

export function isExactCatalogMatch(name: string, catalog?: CatalogItem): boolean {
  if (!catalog) return false
  const clean = name.toLowerCase().trim()
  const norm = normalizeKey(name)
  return (
    normalizeKey(catalog.name) === norm ||
    catalog.name.toLowerCase() === clean ||
    Boolean(catalog.keywords?.some((kw) => kw === clean || normalizeKey(kw) === norm))
  )
}

export function inferItemMeta(
  name: string,
  fallbackCategory?: CategoryId
): {
  category: CategoryId
  store: StoreType
  icon: string
  catalog?: CatalogItem
} {
  const match = lookupCatalogItem(name)
  if (match) {
    const cat = fallbackCategory ?? match.category
    return {
      category: cat,
      store: match.store ?? CATEGORIES[cat].defaultStore,
      icon: match.icon,
      catalog: match,
    }
  }

  const lower = name.toLowerCase()
  if (/spül|papier|seife|beutel|folie|schwamm|wasch|putz|zahnpasta|shampoo|dusch|reiniger|tücher/.test(lower)) {
    return { category: 'household', store: 'drogerie', icon: '🧽' }
  }
  if (/brot|brötchen|baguette|croissant|brezel/.test(lower)) {
    return { category: 'bakery', store: 'bakery', icon: '🥖' }
  }
  if (/wasser|saft|cola|bier|wein|schorle|limo|tee|mate/.test(lower)) {
    return { category: 'drinks', store: 'supermarket', icon: '🧃' }
  }
  if (/tk|tiefkühl|eis|pommes/.test(lower)) {
    return { category: 'frozen', store: 'supermarket', icon: '❄️' }
  }
  if (/käse|milch|butter|sahne|joghurt|quark|skyr|ei|frischkäse|mozzarella|feta|schmand|creme/.test(lower)) {
    return { category: 'dairy', store: 'supermarket', icon: '🧀' }
  }
  if (/fleisch|hack|hähnchen|pute|schwein|rind|lachs|fisch|wurst|schinken|speck|schnitzel|tofu|thunfisch/.test(lower)) {
    return { category: 'meat', store: 'supermarket', icon: '🥩' }
  }
  if (/dose|tomatenmark|pesto|bohnen|mais|oliven|kokosmilch|apfelmus|glas/.test(lower)) {
    return { category: 'canned', store: 'supermarket', icon: '🥫' }
  }
  if (/salz|pfeffer|öl|essig|gewürz|paprika.*pulver|curry|zimt|brühe|sojasauce|ketchup|senf|oregano|kümmel/.test(lower)) {
    return { category: 'spices', store: 'supermarket', icon: '🧂' }
  }
  if (/nudel|spaghetti|pasta|reis|mehl|zucker|backpulver|linsen|hafer|müsli|kaffee|marmelade|honig|nüsse/.test(lower)) {
    return { category: 'pantry', store: 'supermarket', icon: '🍝' }
  }

  const cat = fallbackCategory ?? 'produce'
  return {
    category: cat,
    store: CATEGORIES[cat].defaultStore,
    icon: CATEGORIES[cat]?.emoji ?? '🛒',
  }
}

export function formatAmount(amount?: number, unit?: Unit): string {
  if (amount === undefined || amount === null || Number.isNaN(amount)) return ''
  let val = amount
  let u = unit

  if (u === 'g' && val >= 1000) {
    val = Math.round((val / 1000) * 100) / 100
    u = 'kg'
  } else if (u === 'ml' && val >= 1000) {
    val = Math.round((val / 1000) * 100) / 100
    u = 'l'
  } else {
    val = Math.round(val * 10) / 10
  }

  const formattedNum = Number.isInteger(val) ? String(val) : val.toFixed(1).replace('.', ',')
  return u ? `${formattedNum} ${u}` : formattedNum
}

export function formatEuro(value: number): string {
  return value.toLocaleString('de-DE', { style: 'currency', currency: 'EUR' })
}

export function isLongLastingIngredient(name: string, fallbackCategory?: CategoryId): boolean {
  const meta = inferItemMeta(name, fallbackCategory)
  return Boolean(meta.catalog?.longLasting || meta.category === 'spices')
}

function convertToPackBase(
  amount: number,
  unit: Unit,
  pack?: CatalogItem['pack']
): { baseAmount: number; baseUnit: Unit } {
  if (unit === 'kg') return { baseAmount: amount * 1000, baseUnit: 'g' }
  if (unit === 'l') return { baseAmount: amount * 1000, baseUnit: 'ml' }
  if (pack && (unit === pack.packUnit || unit === 'Pack.' || unit === 'Becher')) {
    return { baseAmount: amount * pack.size, baseUnit: pack.baseUnit }
  }
  return { baseAmount: amount, baseUnit: unit }
}

/**
 * Smart v2.1 Shopping List Engine:
 * 1. Respects per-meal ownedIngredientKeys (e.g. "Reis hab ich für DIESES Gericht noch da" — without assuming endless Reis forever!).
 * 2. Combines ALL recipes + manual/basic items into ONE tile per ingredient.
 * 3. Never duplicates long-lasting spices (e.g. getrocknetes Basilikum / Oregano): if already on the list or needed by 3 recipes -> always 1 Stk!
 * 4. Applies German supermarket package sizes (e.g. 250 g + 125 g Butter = 375 g -> 2 Pack., ~125 g Rest!).
 * 5. Respects learned Gewürzregal (dryStapleKeys) and Kühlschrank (fridgeKeys).
 */
export function buildSyncedShoppingList(
  plannedMeals: PlannedMeal[],
  recipes: Recipe[],
  pantry: PantryInventory,
  existingItems: ShoppingItem[],
  dismissedAutoKeys: string[]
): ShoppingItem[] {
  const drySet = new Set(pantry.dryStapleKeys)
  const fridgeSet = new Set(pantry.fridgeKeys)
  const dismissedSet = new Set(dismissedAutoKeys)
  const recipeMap = new Map(recipes.filter((r) => !r.deletedAt).map((r) => [r.id, r]))
  const nowIso = new Date().toISOString()

  const tombstones = existingItems.filter((i) => Boolean(i.deletedAt))
  const liveExisting = existingItems.filter((i) => !i.deletedAt)
  const existingByKey = new Map<string, ShoppingItem>()
  for (const item of liveExisting) {
    existingByKey.set(item.normalizedKey, item)
  }

  // 1. Aggregate all uncooked planned meal ingredients by canonical key
  const recipeNeed = new Map<
    string,
    {
      name: string
      normalizedKey: string
      baseAmount: number
      baseUnit: Unit
      category: CategoryId
      store: StoreType
      icon: string
      catalog?: CatalogItem
      longLasting: boolean
      sourceRecipes: Set<string>
      notes: Set<string>
    }
  >()

  for (const meal of plannedMeals) {
    if (meal.deletedAt || meal.cooked || meal.isLeftover) continue
    const recipe = recipeMap.get(meal.recipeId)
    if (!recipe) continue
    const mealOwnedSet = new Set(meal.ownedIngredientKeys ?? [])
    const factor = meal.servings / Math.max(1, recipe.defaultServings)

    for (const ing of recipe.ingredients) {
      const key = normalizeKey(ing.name)
      // User ticked "Hab ich für dieses Gericht noch da" (e.g. Nudeln, Reis, Zwiebeln)
      if (mealOwnedSet.has(key)) continue

      const meta = inferItemMeta(ing.name, ing.category)
      const longLasting = Boolean(meta.catalog?.longLasting || (ing.category || meta.category) === 'spices')

      // Learned spices / long-lasting basics currently in stock -> skip!
      if (drySet.has(key)) continue

      const scaledAmount = ing.amount * factor
      const converted = convertToPackBase(scaledAmount, ing.unit, meta.catalog?.pack)

      const existing = recipeNeed.get(key)
      if (existing && existing.baseUnit === converted.baseUnit) {
        existing.baseAmount += converted.baseAmount
        existing.sourceRecipes.add(recipe.title)
        if (ing.note) existing.notes.add(ing.note)
      } else if (!existing) {
        const notes = new Set<string>()
        if (ing.note) notes.add(ing.note)
        recipeNeed.set(key, {
          name: meta.catalog?.name ?? ing.name,
          normalizedKey: key,
          baseAmount: converted.baseAmount,
          baseUnit: converted.baseUnit,
          category: ing.category || meta.category,
          store: meta.store,
          icon: meta.icon,
          catalog: meta.catalog,
          longLasting,
          sourceRecipes: new Set([recipe.title]),
          notes,
        })
      } else {
        existing.sourceRecipes.add(recipe.title)
      }
    }
  }

  const resultByKey = new Map<string, ShoppingItem>()

  // 2. Keep all manual / staple items first
  for (const item of liveExisting) {
    if (item.isManual) {
      resultByKey.set(item.normalizedKey, { ...item })
    }
  }

  // 3. Merge recipe requirements (combining with any existing manual/staple item!)
  for (const [key, need] of recipeNeed.entries()) {
    const manualItem = resultByKey.get(key)
    const prevAuto = existingByKey.get(key)

    if (!manualItem && dismissedSet.has(key)) {
      continue
    }

    // Long-lasting spices/oils (e.g. getrocknetes Basilikum, Oregano, Backpulver):
    // NEVER duplicate or stack! One jar/pack covers all planned recipes cleanly.
    if (need.longLasting) {
      const recipeList = Array.from(need.sourceRecipes)
      if (manualItem) {
        resultByKey.set(key, {
          ...manualItem,
          amount: manualItem.amount ?? 1,
          unit: manualItem.unit ?? 'Stk',
          displayAmount: formatAmount(manualItem.amount ?? 1, manualItem.unit ?? 'Stk'),
          packHint: 'Schon auf Liste — reicht für Rezept(e)',
          sourceRecipes: recipeList,
        })
      } else {
        resultByKey.set(key, {
          id: prevAuto?.id ?? `auto-${key}`,
          name: need.name,
          normalizedKey: key,
          amount: 1,
          unit: need.catalog?.defaultUnit ?? 'Stk',
          displayAmount: formatAmount(1, need.catalog?.defaultUnit ?? 'Stk'),
          packHint: '1 Glas/Pack. reicht auf Vorrat',
          specification: prevAuto?.specification,
          category: prevAuto?.category ?? need.category,
          store: prevAuto?.store ?? need.store,
          checked: prevAuto?.checked ?? false,
          checkedAt: prevAuto?.checkedAt,
          sourceRecipes: recipeList,
          sourceType: 'recipe',
          isManual: false,
          icon: need.icon,
          updatedAt: prevAuto?.updatedAt ?? nowIso,
        })
      }
      continue
    }

    const pack = need.catalog?.pack
    let effectiveBaseNeeded = need.baseAmount
    let fridgeReduced = false

    // If the item is currently in the Kühlschrank (e.g. Butter ist da!) and NOT manually requested:
    if (fridgeSet.has(key) && !manualItem) {
      if (pack?.pantryCoversUpTo && need.baseUnit === pack.baseUnit) {
        if (effectiveBaseNeeded <= pack.pantryCoversUpTo) {
          continue
        }
        effectiveBaseNeeded -= pack.pantryCoversUpTo
        fridgeReduced = true
      } else {
        continue
      }
    }

    let totalBase = effectiveBaseNeeded
    let includesStaple = false
    if (manualItem && !manualItem.checked) {
      includesStaple = true
      if (pack && need.baseUnit === pack.baseUnit && manualItem.amount && manualItem.unit) {
        const manualConverted = convertToPackBase(manualItem.amount, manualItem.unit, pack)
        if (manualConverted.baseUnit === pack.baseUnit) {
          const recipePacks = Math.ceil(effectiveBaseNeeded / pack.size)
          const recipeSurplus = recipePacks * pack.size - effectiveBaseNeeded
          const extraNeededForStaple = Math.max(0, manualConverted.baseAmount - recipeSurplus)
          totalBase = effectiveBaseNeeded + extraNeededForStaple
        }
      }
    }

    let finalAmount: number
    let finalUnit: Unit
    let displayAmount: string
    let packHint: string | undefined

    if (pack && need.baseUnit === pack.baseUnit) {
      const packsNeeded = Math.max(1, Math.ceil(totalBase / pack.size))
      const boughtTotal = packsNeeded * pack.size
      const surplus = Math.round(boughtTotal - effectiveBaseNeeded)

      finalAmount = packsNeeded
      finalUnit = pack.packUnit
      displayAmount = formatAmount(packsNeeded, pack.packUnit)

      const neededLabel = formatAmount(Math.round(effectiveBaseNeeded), pack.baseUnit)
      if (includesStaple && surplus >= Math.round(pack.size * 0.25)) {
        packHint = `${neededLabel} Rezepte · ~${formatAmount(surplus, pack.baseUnit)} Rest für Alltag`
      } else if (surplus >= Math.round(pack.size * 0.25)) {
        packHint = `${neededLabel} benötigt · ~${formatAmount(surplus, pack.baseUnit)} Rest`
      } else if (fridgeReduced) {
        packHint = `Teilweise im Kühlschrank · +${displayAmount}`
      } else {
        packHint = `${neededLabel} benötigt`
      }
    } else {
      finalAmount =
        need.baseUnit === 'Stk' ||
        need.baseUnit === 'Dose' ||
        need.baseUnit === 'Pack.' ||
        need.baseUnit === 'Becher' ||
        need.baseUnit === 'Bund'
          ? Math.ceil(totalBase * 2) / 2
          : Math.round(totalBase)
      finalUnit = need.baseUnit
      displayAmount = formatAmount(finalAmount, finalUnit)
      if (includesStaple) {
        packHint = 'Rezepte + Alltag kombiniert'
      }
    }

    const recipeList = Array.from(need.sourceRecipes)

    if (manualItem) {
      resultByKey.set(key, {
        ...manualItem,
        amount: finalAmount,
        unit: finalUnit,
        displayAmount,
        packHint,
        sourceRecipes: recipeList,
      })
    } else {
      resultByKey.set(key, {
        id: prevAuto?.id ?? `auto-${key}`,
        name: need.name,
        normalizedKey: key,
        amount: finalAmount,
        unit: finalUnit,
        displayAmount,
        packHint,
        specification:
          prevAuto?.specification ?? (need.notes.size > 0 ? Array.from(need.notes).join(', ') : undefined),
        category: prevAuto?.category ?? need.category,
        store: prevAuto?.store ?? need.store,
        checked: prevAuto?.checked ?? false,
        checkedAt: prevAuto?.checkedAt,
        sourceRecipes: recipeList,
        sourceType: 'recipe',
        isManual: false,
        icon: need.icon,
        updatedAt: prevAuto?.updatedAt ?? nowIso,
      })
    }
  }

  return [...Array.from(resultByKey.values()), ...tombstones]
}

export {
  buildDynamicFridgeRecipe,
  compressImageFile,
  detectFridgeItemsWithGemini,
  matchRecipesToKitchen,
  type KitchenRecipeMatch,
} from './kitchenMatcher'
export {
  importRecipeFromImage,
  importRecipeFromTextSmart,
  importRecipeFromUrl,
  parseIngredientLine,
  parseRecipeFromText,
  type ImportedRecipeDraft,
} from './recipeImport'
