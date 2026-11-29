import { CATEGORIES, GROCERY_CATALOG, type CatalogItem } from '../data/catalog'
import type {
  CategoryId,
  CookingGoal,
  IngredientSpec,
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
  const norm = normalizeKey(name)
  const exact = GROCERY_CATALOG.find(
    (c) => normalizeKey(c.name) === norm || c.name.toLowerCase() === clean
  )
  if (exact) return exact

  return GROCERY_CATALOG.find(
    (c) =>
      c.name.toLowerCase().includes(clean) ||
      clean.includes(c.name.toLowerCase()) ||
      c.keywords?.some((kw) => clean.includes(kw) || kw.includes(clean))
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
  const recipeMap = new Map(recipes.map((r) => [r.id, r]))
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
    if (meal.deletedAt || meal.cooked) continue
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

export interface KitchenRecipeMatch {
  recipe: Recipe
  haveCount: number
  totalCount: number
  haveFreshCount: number
  missingIngredients: IngredientSpec[]
  score: number
  reasons: string[]
}

/**
 * Matches recipes against your Kühlschrank (fridge) + Trockenschublade (dry staples)
 * weighted by chosen cooking goals (e.g. "Nach dem Sport / Protein", "Reste verwerten", "Schnell").
 */
export function matchRecipesToKitchen(
  recipes: Recipe[],
  pantry: PantryInventory,
  goals: CookingGoal[]
): KitchenRecipeMatch[] {
  const drySet = new Set(pantry.dryStapleKeys)
  const fridgeSet = new Set(pantry.fridgeKeys)

  const matches: KitchenRecipeMatch[] = recipes.map((recipe) => {
    const missingIngredients: IngredientSpec[] = []
    let haveCount = 0
    let haveFreshCount = 0

    for (const ing of recipe.ingredients) {
      const key = normalizeKey(ing.name)
      if (fridgeSet.has(key)) {
        haveCount++
        haveFreshCount++
      } else if (drySet.has(key)) {
        haveCount++
      } else {
        missingIngredients.push(ing)
      }
    }

    const totalCount = Math.max(1, recipe.ingredients.length)
    const coverage = haveCount / totalCount
    let score = coverage * 55 + haveFreshCount * 14
    const reasons: string[] = []

    if (haveFreshCount > 0) {
      reasons.push(`Nutzt ${haveFreshCount}× Kühlschrank`)
    }
    if (missingIngredients.length === 0) {
      score += 30
      reasons.unshift('Alles da!')
    } else if (missingIngredients.length === 1) {
      score += 15
    }

    if (goals.includes('leftovers')) {
      score += haveFreshCount * 18 + coverage * 25
    }
    if (goals.includes('protein')) {
      if (recipe.proteinGrams >= 30) {
        score += 38
        reasons.push(`💪 ${recipe.proteinGrams} g Protein`)
      } else if (recipe.proteinGrams >= 22) {
        score += 16
      } else {
        score -= 15
      }
    }
    if (goals.includes('quick')) {
      if (recipe.prepMinutes <= 20) {
        score += 32
        reasons.push(`⚡ ${recipe.prepMinutes} Min.`)
      } else if (recipe.prepMinutes <= 25) {
        score += 12
      } else {
        score -= 18
      }
    }
    if (goals.includes('basic')) {
      if (recipe.tier === 'basic') {
        score += 24
        reasons.push('€ Günstig')
      }
    }
    if (goals.includes('veggie')) {
      if (recipe.tags.includes('Vegetarisch')) {
        score += 35
      } else {
        score -= 50
      }
    }

    return {
      recipe,
      haveCount,
      totalCount,
      haveFreshCount,
      missingIngredients,
      score,
      reasons: reasons.slice(0, 3),
    }
  })

  return matches.sort((a, b) => b.score - a.score)
}

/**
 * Dynamically composes a custom "Kühlschrank-Gericht" directly from whatever fresh items
 * the user currently has + assumed dry-drawer staples, tailored to their goal!
 */
export function buildDynamicFridgeRecipe(
  pantry: PantryInventory,
  goals: CookingGoal[],
  servings: number
): Recipe | null {
  const fridgeItems = pantry.fridgeKeys
    .map((k) => GROCERY_CATALOG.find((c) => normalizeKey(c.name) === k))
    .filter((x): x is CatalogItem => Boolean(x))

  if (fridgeItems.length < 2) return null

  const drySet = new Set(pantry.dryStapleKeys)
  const veggies = fridgeItems.filter((i) => i.fridgeGroup === 'gemuese')
  const fruits = fridgeItems.filter((i) => i.fridgeGroup === 'obst')
  const proteins = fridgeItems.filter((i) => {
    if (goals.includes('veggie') && i.category === 'meat' && normalizeKey(i.name) !== 'tofu') {
      return false
    }
    return i.isProtein || i.fridgeGroup === 'protein'
  })
  const dairy = fridgeItems.filter((i) => i.fridgeGroup === 'kuehlung')

  const isProteinFocus = goals.includes('protein')
  const isQuick = goals.includes('quick')

  // Case A: Sweet high-protein / fruit bowl if fruits + quark/joghurt are present and no savory veggies
  const hasQuarkOrJog = fridgeItems.some(
    (i) => normalizeKey(i.name) === 'quark-skyr' || normalizeKey(i.name) === 'joghurt'
  )
  if (fruits.length >= 1 && hasQuarkOrJog && veggies.length === 0) {
    const used = [...fruits.slice(0, 2), ...fridgeItems.filter((i) => normalizeKey(i.name) === 'quark-skyr' || normalizeKey(i.name) === 'joghurt').slice(0, 1)]
    const ingredients: IngredientSpec[] = used.map((u) => ({
      name: u.name,
      amount: u.defaultAmount ?? 1,
      unit: u.defaultUnit ?? 'Stk',
      category: u.category,
    }))
    if (drySet.has(normalizeKey('Haferflocken'))) {
      ingredients.push({ name: 'Haferflocken', amount: 60 * servings, unit: 'g', category: 'pantry' })
    }
    return {
      id: `fridge-idea-${Date.now()}`,
      title: isProteinFocus ? 'Schnelle Protein-Obst-Bowl' : 'Frische Kühlschrank-Bowl',
      subtitle: `Direkt aus deinem Kühlschrank (${used.map((u) => u.name).join(', ')})`,
      coverAccent: '#516B8A',
      coverEmoji: '🥣',
      prepMinutes: 8,
      defaultServings: servings,
      proteinGrams: isProteinFocus ? 32 : 20,
      tier: 'basic',
      mealTypes: ['breakfast', 'main'],
      tags: ['Schnell', 'Vegetarisch', 'Basic', ...(isProteinFocus ? ['Proteinreich'] : [])],
      ingredients,
      steps: [
        'Quark/Joghurt mit einem kleinen Schluck Wasser oder Milch cremig rühren.',
        `${fruits.map((f) => f.name).join(' und ')} waschen und mundgerecht schneiden.`,
        'Mit Haferflocken und optional Zimt oder Honig aus der Schublade toppen.',
      ],
      isCustom: true,
    }
  }

  // Case B: Savory pan / bowl / oven tray from fridge veggies + protein + dry carb
  const chosenVeggies = veggies.slice(0, 3)
  const chosenProtein = proteins[0] ?? dairy.find((d) => ['Feta', 'Mozzarella', 'Frischkäse'].includes(d.name))
  const baseCarb = drySet.has(normalizeKey('Reis'))
    ? { name: 'Reis', amount: 80 * servings, unit: 'g' as Unit, category: 'pantry' as CategoryId }
    : drySet.has(normalizeKey('Penne / Nudeln'))
      ? { name: 'Penne / Nudeln', amount: 110 * servings, unit: 'g' as Unit, category: 'pantry' as CategoryId }
      : drySet.has(normalizeKey('Spaghetti'))
        ? { name: 'Spaghetti', amount: 110 * servings, unit: 'g' as Unit, category: 'pantry' as CategoryId }
        : null

  const ingredients: IngredientSpec[] = []
  if (chosenProtein) {
    ingredients.push({
      name: chosenProtein.name,
      amount: chosenProtein.defaultUnit === 'g' ? 125 * servings : Math.max(1, Math.ceil(servings / 2)),
      unit: chosenProtein.defaultUnit ?? 'Stk',
      category: chosenProtein.category,
    })
  }
  for (const v of chosenVeggies) {
    ingredients.push({
      name: v.name,
      amount: v.defaultUnit === 'g' ? 100 * servings : Math.max(1, Math.ceil(servings / 2)),
      unit: v.defaultUnit ?? 'Stk',
      category: v.category,
    })
  }
  if (baseCarb) ingredients.push(baseCarb)
  if (drySet.has(normalizeKey('Olivenöl'))) {
    ingredients.push({ name: 'Olivenöl', amount: 2, unit: 'EL', category: 'spices' })
  }
  if (drySet.has(normalizeKey('Sojasauce'))) {
    ingredients.push({ name: 'Sojasauce', amount: 2, unit: 'EL', category: 'spices' })
  }

  const vegNames = chosenVeggies.map((v) => v.name).join(' & ')
  const title = chosenProtein
    ? `${isProteinFocus ? 'High-Protein ' : ''}${chosenProtein.name}-Pfanne${vegNames ? ` mit ${vegNames}` : ''}`
    : `Schnelle ${vegNames || 'Kühlschrank'}-Pfanne${baseCarb ? ` mit ${baseCarb.name}` : ''}`

  return {
    id: `fridge-idea-${Date.now()}`,
    title,
    subtitle: 'Dynamisch aus deinem Kühlschrank & deiner Trockenschublade zusammengestellt',
    coverAccent: isProteinFocus ? '#2B7A54' : '#C87B1A',
    coverEmoji: isProteinFocus ? '💪' : '🍳',
    prepMinutes: isQuick ? 18 : 25,
    defaultServings: servings,
    proteinGrams: chosenProtein ? (isProteinFocus ? 38 : 28) : 16,
    tier: 'basic',
    mealTypes: ['main', 'lunch', 'dinner'],
    tags: [
      'Schnell',
      'Basic',
      ...(isProteinFocus || chosenProtein?.isProtein ? ['Proteinreich'] : []),
      ...(goals.includes('veggie') || chosenProtein?.category !== 'meat' ? ['Vegetarisch'] : []),
    ],
    ingredients,
    steps: [
      baseCarb
        ? `${baseCarb.name} aus der Trockenschublade nach Packungsanleitung kochen.`
        : 'Alle frischen Zutaten aus dem Kühlschrank waschen und mundgerecht schneiden.',
      chosenProtein
        ? `${chosenProtein.name} in etwas Öl kräftig anbraten und würzen.`
        : 'Öl in einer großen Pfanne erhitzen.',
      `${chosenVeggies.map((v) => v.name).join(', ') || 'Gemüse'} dazugeben und 6–8 Minuten bissfest mitbraten.`,
      `Mit Gewürzen${drySet.has(normalizeKey('Sojasauce')) ? ' und einem Schuss Sojasauce' : ''} aus deiner Schublade abschmecken und heiß servieren.`,
    ],
    isCustom: true,
  }
}

/**
 * Compresses a camera or gallery photo directly in the browser to a lightweight ~30–50 KB JPEG Data URL.
 */
export function compressImageFile(file: File, maxWidth = 640, quality = 0.72): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(new Error('Bild konnte nicht gelesen werden.'))
    reader.onload = () => {
      const img = new Image()
      img.onerror = () => reject(new Error('Ungültiges Bildformat.'))
      img.onload = () => {
        const scale = Math.min(1, maxWidth / Math.max(1, img.width))
        const w = Math.round(img.width * scale)
        const h = Math.round(img.height * scale)
        const canvas = document.createElement('canvas')
        canvas.width = w
        canvas.height = h
        const ctx = canvas.getContext('2d')
        if (!ctx) {
          resolve(String(reader.result))
          return
        }
        ctx.drawImage(img, 0, 0, w, h)
        resolve(canvas.toDataURL('image/jpeg', quality))
      }
      img.src = String(reader.result)
    }
    reader.readAsDataURL(file)
  })
}

/**
 * Optional free Gemini Vision recognition for Kühlschrank photos (uses user's own free AI Studio API key).
 */
export async function detectFridgeItemsWithGemini(
  imageDataUrl: string,
  apiKey: string
): Promise<string[]> {
  const base64 = imageDataUrl.split(',')[1]
  if (!base64) return []

  const knownNames = GROCERY_CATALOG.filter((c) => c.isFresh).map((c) => c.name)
  const prompt = `Erkenne sichtbare Lebensmittel (Obst, Gemüse, Milchprodukte, Fleisch, Eier) auf diesem Kühlschrank-Foto. Antworte NUR als JSON-Array mit deutschen Namen aus dieser Liste (oder kurzen deutschen Namen falls nicht enthalten): ${knownNames.join(', ')}`

  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(apiKey.trim())}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [
          {
            parts: [
              { text: prompt },
              { inline_data: { mime_type: 'image/jpeg', data: base64 } },
            ],
          },
        ],
      }),
    }
  )

  if (!res.ok) {
    throw new Error('KI-Erkennung fehlgeschlagen — prüfe deinen Gemini API-Key oder tippe Zutaten einfach manuell an.')
  }

  const json = (await res.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>
  }
  const text = json.candidates?.[0]?.content?.parts?.[0]?.text ?? ''
  const arrMatch = text.match(/\[[\s\S]*\]/)
  if (!arrMatch) return []
  const parsed = JSON.parse(arrMatch[0]) as unknown
  if (!Array.isArray(parsed)) return []
  return parsed.map(String).filter(Boolean)
}

const UNIT_ALIASES: Array<[RegExp, Unit]> = [
  [/^(kg|kilogramm|kilo)\b/i, 'kg'],
  [/^(g|gr|gramm)\b/i, 'g'],
  [/^(ml|milliliter)\b/i, 'ml'],
  [/^(l|liter)\b/i, 'l'],
  [/^(el|esslöffel|essloeffel)\b/i, 'EL'],
  [/^(tl|teelöffel|teeloeffel)\b/i, 'TL'],
  [/^(dose|dosen)\b/i, 'Dose'],
  [/^(pack\.?|packung|packungen|pck\.?|päckchen|paeckchen)\b/i, 'Pack.'],
  [/^(bund|bünde|buende)\b/i, 'Bund'],
  [/^(becher)\b/i, 'Becher'],
  [/^(scheibe|scheiben)\b/i, 'Scheiben'],
  [/^(prise|prisen)\b/i, 'Prise'],
  [/^(stk\.?|stück|stueck|st\.?)\b/i, 'Stk'],
]

function parseFractionOrNumber(raw: string): number {
  const cleaned = raw.trim().replace(',', '.')
  if (cleaned === '½') return 0.5
  if (cleaned === '¼') return 0.25
  if (cleaned === '¾') return 0.75
  if (cleaned.includes('/')) {
    const [a, b] = cleaned.split('/').map(Number)
    if (a && b) return Math.round((a / b) * 100) / 100
  }
  const n = Number(cleaned)
  return Number.isFinite(n) && n > 0 ? n : 1
}

export function parseIngredientLine(line: string): IngredientSpec | null {
  const cleaned = line
    .replace(/^[-•*·\d.)\s]+(?=[0-9½¼¾]|[a-zA-ZäöüÄÖÜ])/, (m) =>
      /^[-•*·\s]+$|^\d+[.)]\s+$/.test(m) ? '' : m
    )
    .trim()
  if (!cleaned || cleaned.length < 2) return null

  let amount = 1
  let unit: Unit = 'Stk'
  let rest = cleaned

  const qtyMatch = rest.match(/^(\d+(?:[.,]\d+)?|\d+\/\d+|[½¼¾])\s*(.*)$/)
  if (qtyMatch) {
    amount = parseFractionOrNumber(qtyMatch[1])
    rest = qtyMatch[2].trim()
    for (const [regex, mappedUnit] of UNIT_ALIASES) {
      const uMatch = rest.match(regex)
      if (uMatch) {
        unit = mappedUnit
        rest = rest.slice(uMatch[0].length).replace(/^[.,:\s]+/, '').trim()
        break
      }
    }
  }

  let note: string | undefined
  const noteMatch = rest.match(/\(([^)]+)\)/)
  if (noteMatch) {
    note = noteMatch[1].trim()
    rest = rest.replace(noteMatch[0], '').trim()
  }

  const name = rest.replace(/^[,\-–:\s]+|[,\-–:\s]+$/g, '').trim()
  if (!name) return null

  const meta = inferItemMeta(name)
  return {
    name: meta.catalog?.name ?? name.charAt(0).toUpperCase() + name.slice(1),
    amount,
    unit,
    category: meta.category,
    note,
  }
}

export interface ImportedRecipeDraft {
  title: string
  subtitle: string
  prepMinutes: number
  defaultServings: number
  ingredients: IngredientSpec[]
  steps: string[]
  sourceUrl?: string
}

export function parseRecipeFromText(rawText: string): ImportedRecipeDraft {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)

  if (lines.length === 0) {
    return {
      title: 'Neues Gericht',
      subtitle: 'Importiertes Rezept',
      prepMinutes: 25,
      defaultServings: 4,
      ingredients: [],
      steps: [],
    }
  }

  let title = 'Importiertes Gericht'
  let defaultServings = 4
  let prepMinutes = 25
  const ingredients: IngredientSpec[] = []
  const steps: string[] = []
  let mode: 'auto' | 'ingredients' | 'steps' = 'auto'

  lines.forEach((line, idx) => {
    const lower = line.toLowerCase()
    if (/^(zutaten|einkaufsliste|ingredients)\s*:?$/i.test(lower)) {
      mode = 'ingredients'
      return
    }
    if (/^(zubereitung|anleitung|schritte|instructions|so geht)/i.test(lower)) {
      mode = 'steps'
      return
    }

    const servMatch = lower.match(/(\d+)\s*(personen|portionen|pers\.?|servings)/)
    if (servMatch) {
      defaultServings = Math.max(1, Math.min(12, Number(servMatch[1])))
      if (line.length < 28) return
    }

    const timeMatch = lower.match(/(\d+)\s*(min\.?|minuten)/)
    if (timeMatch && line.length < 30) {
      prepMinutes = Math.max(5, Math.min(180, Number(timeMatch[1])))
      return
    }

    if (idx === 0 && !/^\d/.test(line) && line.length <= 70) {
      title = line.replace(/^#+\s*/, '')
      return
    }

    if (mode === 'steps') {
      steps.push(line.replace(/^\d+[.)]\s*/, ''))
      return
    }
    if (mode === 'ingredients') {
      const parsed = parseIngredientLine(line)
      if (parsed) ingredients.push(parsed)
      return
    }

    if (line.length > 75 && /[.!?]$/.test(line)) {
      steps.push(line.replace(/^\d+[.)]\s*/, ''))
    } else {
      const parsed = parseIngredientLine(line)
      if (parsed) ingredients.push(parsed)
    }
  })

  return {
    title,
    subtitle: 'Aus Text importiert — frei anpassbar',
    prepMinutes,
    defaultServings,
    ingredients,
    steps: steps.length > 0 ? steps : ['Zutaten vorbereiten und nach Geschmack zubereiten.'],
  }
}

function parseIsoDurationMinutes(iso?: string): number {
  if (!iso || typeof iso !== 'string') return 30
  const hMatch = iso.match(/(\d+)H/i)
  const mMatch = iso.match(/(\d+)M/i)
  const mins = (hMatch ? Number(hMatch[1]) * 60 : 0) + (mMatch ? Number(mMatch[1]) : 0)
  return mins > 0 ? mins : 30
}

function extractRecipeFromJsonLd(html: string, url: string): ImportedRecipeDraft | null {
  const scriptRegex = /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi
  let match: RegExpExecArray | null

  const findRecipeObject = (node: unknown): Record<string, unknown> | null => {
    if (!node || typeof node !== 'object') return null
    if (Array.isArray(node)) {
      for (const item of node) {
        const found = findRecipeObject(item)
        if (found) return found
      }
      return null
    }
    const obj = node as Record<string, unknown>
    const type = obj['@type']
    if (type === 'Recipe' || (Array.isArray(type) && type.includes('Recipe'))) return obj
    if (obj['@graph']) return findRecipeObject(obj['@graph'])
    return null
  }

  while ((match = scriptRegex.exec(html)) !== null) {
    try {
      const parsed = JSON.parse(match[1].trim())
      const recipeObj = findRecipeObject(parsed)
      if (!recipeObj) continue

      const title = String(recipeObj.name ?? 'Importiertes Rezept').trim()
      const description = String(recipeObj.description ?? 'Aus dem Internet importiert').slice(0, 95)
      const rawYield = Array.isArray(recipeObj.recipeYield)
        ? recipeObj.recipeYield[0]
        : recipeObj.recipeYield
      const yieldNum = Number(String(rawYield ?? '4').match(/\d+/)?.[0] ?? 4)
      const prepMinutes = parseIsoDurationMinutes(
        String(recipeObj.totalTime ?? recipeObj.cookTime ?? recipeObj.prepTime ?? '')
      )
      const rawIngredients = Array.isArray(recipeObj.recipeIngredient)
        ? recipeObj.recipeIngredient.map(String)
        : []
      const ingredients = rawIngredients
        .map(parseIngredientLine)
        .filter((x): x is IngredientSpec => Boolean(x))

      const rawInstructions = recipeObj.recipeInstructions
      const steps: string[] = []
      if (typeof rawInstructions === 'string') {
        steps.push(...rawInstructions.split(/\r?\n/).map((s) => s.trim()).filter(Boolean))
      } else if (Array.isArray(rawInstructions)) {
        for (const step of rawInstructions) {
          if (typeof step === 'string') steps.push(step.trim())
          else if (step && typeof step === 'object') {
            const o = step as Record<string, unknown>
            if (typeof o.text === 'string') steps.push(o.text.trim())
          }
        }
      }

      return {
        title,
        subtitle: description || 'Aus dem Internet importiert',
        prepMinutes,
        defaultServings: Math.max(1, Math.min(12, yieldNum)),
        ingredients,
        steps: steps.length > 0 ? steps : ['Zutaten nach Anleitung zubereiten.'],
        sourceUrl: url,
      }
    } catch {
      // Next script
    }
  }
  return null
}

export async function importRecipeFromUrl(url: string): Promise<ImportedRecipeDraft> {
  const cleanUrl = url.trim()
  if (!/^https?:\/\//i.test(cleanUrl)) {
    throw new Error('Bitte gib eine gültige URL ein (beginnend mit https://).')
  }

  try {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 6000)
    const res = await fetch(cleanUrl, { signal: controller.signal })
    clearTimeout(timer)
    if (res.ok) {
      const html = await res.text()
      const extracted = extractRecipeFromJsonLd(html, cleanUrl)
      if (extracted && extracted.ingredients.length > 0) return extracted
    }
  } catch {
    // Expected for CORS-restricted sites
  }

  throw new Error(
    'Diese Website blockiert den direkten Abruf im Browser (CORS). Kopiere einfach Zutaten & Text der Seite in den Tab „Text-Import“ — das funktioniert bei 100 % aller Rezepte sofort!'
  )
}
