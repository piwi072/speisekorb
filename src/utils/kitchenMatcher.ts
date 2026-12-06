import { DRY_DRAWER_STAPLES, GROCERY_CATALOG, type CatalogItem } from '../data/catalog'
import type {
  CategoryId,
  CookingGoal,
  IngredientSpec,
  PantryInventory,
  PurchaseRecord,
  Recipe,
  ShoppingItem,
  Unit,
} from '../types'
import { callGeminiJson } from './gemini'
import { createId } from './id'
import {
  buildCanonicalKeySet,
  getCatalogItemByNormKey,
  inferItemMeta,
  isExactCatalogMatch,
  isLongLastingIngredient,
  normalizeKey,
  resolveCanonicalCatalogKey,
} from './ingredients'
import { getRecentlyBoughtItems } from './tracker'

const DRY_DRAWER_BY_KEY = new Map(DRY_DRAWER_STAPLES.map((d) => [normalizeKey(d.name), d]))

/**
 * Resolves a normalized pantry key back to a clean German display label & icon
 * without corrupting words like Sauerkraut or Baguette via naive umlaut substitution.
 */
export function prettyLabelForKey(key: string): { name: string; label: string; icon: string } {
  const catMatch =
    getCatalogItemByNormKey(key) ?? getCatalogItemByNormKey(resolveCanonicalCatalogKey(key))
  if (catMatch) {
    return {
      name: catMatch.name,
      label: catMatch.shortLabel ?? catMatch.name,
      icon: catMatch.icon,
    }
  }
  const dryMatch = DRY_DRAWER_BY_KEY.get(key)
  if (dryMatch) {
    return {
      name: dryMatch.name,
      label: dryMatch.shortLabel ?? dryMatch.name,
      icon: dryMatch.icon,
    }
  }

  const readable = key.replace(/-/g, ' ').replace(/\s+/g, ' ').trim()
  const capitalized = readable
    ? readable
        .split(' ')
        .map((w) => (w ? w.charAt(0).toUpperCase() + w.slice(1) : w))
        .join(' ')
    : key
  return { name: capitalized, label: capitalized, icon: inferItemMeta(capitalized).icon }
}

export interface KitchenRecipeMatch {
  recipe: Recipe
  haveCount: number
  totalCount: number
  haveFreshCount: number
  haveRecentCount: number
  recentMatchedNames: string[]
  missingIngredients: IngredientSpec[]
  score: number
  reasons: string[]
}

export interface KitchenMatchOptions {
  purchaseHistory?: PurchaseRecord[]
  shoppingItems?: ShoppingItem[]
  maxRecentDays?: number
  now?: Date
}

/**
 * Matches recipes against your fresh items at home + learned Gewürzregal + recently bought /
 * freshly checked-off items, weighted by chosen cooking goals.
 */
export function matchRecipesToKitchen(
  recipes: Recipe[],
  pantry: PantryInventory,
  goals: CookingGoal[],
  options: KitchenMatchOptions = {}
): KitchenRecipeMatch[] {
  const drySet = new Set<string>()
  for (const k of pantry.dryStapleKeys) {
    drySet.add(k)
    drySet.add(resolveCanonicalCatalogKey(k))
  }
  const fridgeSet = new Set<string>()
  for (const k of pantry.fridgeKeys) {
    fridgeSet.add(k)
    fridgeSet.add(resolveCanonicalCatalogKey(k))
  }

  const recentItems = getRecentlyBoughtItems(
    options.purchaseHistory ?? [],
    options.shoppingItems ?? [],
    pantry,
    { maxAgeDays: options.maxRecentDays ?? 7, now: options.now }
  )
  const recentByKey = new Map<string, (typeof recentItems)[number]>()
  for (const r of recentItems) {
    recentByKey.set(r.normalizedKey, r)
    const canonical = resolveCanonicalCatalogKey(r.normalizedKey)
    if (!recentByKey.has(canonical)) recentByKey.set(canonical, r)
  }

  const matches: KitchenRecipeMatch[] = recipes
    .filter((recipe) => !recipe.deletedAt && recipe.ingredients.length > 0)
    .map((recipe) => {
      const missingIngredients: IngredientSpec[] = []
      const recentMatchedNames: string[] = []
      let haveCount = 0
      let haveFreshCount = 0
      let haveRecentCount = 0
      let recentFreshnessBonus = 0

      for (const ing of recipe.ingredients) {
        const key = normalizeKey(ing.name)
        const canonicalKey = resolveCanonicalCatalogKey(key)
        const recent = recentByKey.get(key) ?? recentByKey.get(canonicalKey)

        if (fridgeSet.has(key) || fridgeSet.has(canonicalKey)) {
          haveCount++
          haveFreshCount++
          if (recent) {
            haveRecentCount++
            recentMatchedNames.push(ing.name)
            recentFreshnessBonus += recent.isPerishable && recent.daysAgo <= 5 ? 12 : 6
          }
        } else if (drySet.has(key) || drySet.has(canonicalKey)) {
          haveCount++
          if (recent && recent.source === 'cart') {
            haveRecentCount++
            recentMatchedNames.push(ing.name)
            recentFreshnessBonus += 4
          }
        } else if (recent) {
          // Freshly checked-off in cart ("Im Wagen") or bought recently & not yet marked consumed
          haveCount++
          if (recent.isPerishable || ing.category !== 'spices') {
            haveFreshCount++
          }
          haveRecentCount++
          recentMatchedNames.push(ing.name)
          recentFreshnessBonus += recent.isPerishable && recent.daysAgo <= 5 ? 14 : 7
        } else {
          missingIngredients.push(ing)
        }
      }

      const totalCount = Math.max(1, recipe.ingredients.length)
      const coverage = haveCount / totalCount
      let score = coverage * 55 + haveFreshCount * 14 + recentFreshnessBonus
      const reasons: string[] = []

      if (recentMatchedNames.length > 0) {
        const label =
          recentMatchedNames.length === 1
            ? `🛒 Frisch: ${recentMatchedNames[0]}`
            : `🛒 Frisch: ${recentMatchedNames.slice(0, 2).join(' & ')}`
        reasons.push(label)
      } else if (haveFreshCount > 0) {
        reasons.push(`Nutzt ${haveFreshCount}× Frisches`)
      }

      if (missingIngredients.length === 0) {
        score += 30
        reasons.unshift('Alles da!')
      } else if (missingIngredients.length === 1) {
        score += 15
      }

      if (goals.includes('leftovers')) {
        score += haveFreshCount * 18 + haveRecentCount * 6 + coverage * 25
      }
      if (goals.includes('protein')) {
        const effectiveProt = recipe.nutrition?.protein ?? recipe.proteinGrams
        const hasProtLabel =
          Boolean(recipe.nutritionLabels?.includes('Proteinreich')) ||
          recipe.tags.includes('Proteinreich')
        if (effectiveProt >= 28 || hasProtLabel) {
          score += 38
          reasons.push(
            recipe.nutrition?.protein
              ? `💪 ${recipe.nutrition.protein} g Protein`
              : !recipe.isCustom && effectiveProt >= 28
                ? `💪 ${effectiveProt} g Protein`
                : '💪 Proteinreich'
          )
        } else if (effectiveProt >= 22) {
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
        haveRecentCount,
        recentMatchedNames,
        missingIngredients,
        score,
        reasons: reasons.slice(0, 3),
      }
    })

  return matches.sort((a, b) => b.score - a.score)
}

/**
 * Dynamically composes a custom "Küche-Gericht" directly from fresh items at home
 * + recently bought/checked items + learned spices, prioritizing freshest purchases first.
 */
export function buildDynamicFridgeRecipe(
  pantry: PantryInventory,
  goals: CookingGoal[],
  servings: number,
  options: KitchenMatchOptions = {}
): Recipe | null {
  const recentItems = getRecentlyBoughtItems(
    options.purchaseHistory ?? [],
    options.shoppingItems ?? [],
    pantry,
    { maxAgeDays: options.maxRecentDays ?? 7, now: options.now }
  )
  const recentRank = new Map<string, number>()
  recentItems.forEach((item, idx) => {
    const canonical = resolveCanonicalCatalogKey(item.normalizedKey)
    if (!recentRank.has(canonical)) recentRank.set(canonical, idx)
  })

  // Prioritize recently bought/checked items first, followed by existing fridge keys
  const combinedKeys = Array.from(
    new Set([
      ...recentItems.map((r) => resolveCanonicalCatalogKey(r.normalizedKey)),
      ...pantry.fridgeKeys.map((k) => resolveCanonicalCatalogKey(k)),
    ])
  )

  const fridgeItems = combinedKeys
    .map((k) => getCatalogItemByNormKey(k))
    .filter((x): x is CatalogItem => Boolean(x))
    .sort((a, b) => {
      const ra = recentRank.get(normalizeKey(a.name)) ?? Number.MAX_SAFE_INTEGER
      const rb = recentRank.get(normalizeKey(b.name)) ?? Number.MAX_SAFE_INTEGER
      return ra - rb
    })

  if (fridgeItems.length < 2) return null

  const drySet = new Set(pantry.dryStapleKeys)
  const veggies = fridgeItems.filter((i) => i.fridgeGroup === 'gemuese')
  const fruits = fridgeItems.filter((i) => i.fridgeGroup === 'obst')
  const dairyBowlKeys = new Set([
    'quark',
    'skyr',
    'quark-skyr',
    'joghurt',
    'griechischer-joghurt',
    'kefir',
    'buttermilch',
    'milch',
    'hafermilch',
    'huettenkaese',
    'hüttenkäse',
  ])
  const isPlantProteinItem = (item: CatalogItem) =>
    /tofu|tempeh|seitan|falafel|linse|bohne|kichererbse|ei\b|eier|käse|feta|mozzarella|halloumi|frischkäse/i.test(
      item.name
    )
  const isFishProteinItem = (item: CatalogItem) =>
    /lachs|fisch|garnele|shrimp|forelle|kabeljau|makrele|hering|matjes|thunfisch|seelachs/i.test(
      item.name
    )
  const proteins = fridgeItems.filter((i) => {
    const norm = normalizeKey(i.name)
    if (dairyBowlKeys.has(norm)) return false
    if (goals.includes('veggie') && (i.category === 'meat' || isFishProteinItem(i)) && !isPlantProteinItem(i)) {
      return false
    }
    return i.isProtein || i.fridgeGroup === 'protein'
  })
  const dairy = fridgeItems.filter((i) => i.fridgeGroup === 'kuehlung')

  const isProteinFocus = goals.includes('protein')
  const isQuick = goals.includes('quick')

  const hasQuarkOrJog = fridgeItems.some((i) => dairyBowlKeys.has(normalizeKey(i.name)))
  if (fruits.length >= 1 && hasQuarkOrJog && veggies.length === 0) {
    const used = [
      ...fruits.slice(0, 2),
      ...fridgeItems.filter((i) => dairyBowlKeys.has(normalizeKey(i.name))).slice(0, 1),
    ]
    const ingredients: IngredientSpec[] = used.map((u) => ({
      name: u.name,
      amount: u.defaultAmount ?? 1,
      unit: u.defaultUnit ?? 'Stk',
      category: u.category,
    }))
    return {
      id: createId('fridge-idea'),
      title: isProteinFocus ? 'Schnelle Protein-Obst-Bowl' : 'Frische Vorrats-Bowl',
      subtitle: `Direkt aus deinen Zutaten (${used.map((u) => u.name).join(', ')})`,
      coverEmoji: 'art:breakfast',
      prepMinutes: 8,
      defaultServings: servings,
      proteinGrams: isProteinFocus ? 32 : 0,
      nutritionLabels: isProteinFocus ? ['Proteinreich', 'Leicht'] : ['Leicht'],
      tier: 'basic',
      mealTypes: ['breakfast', 'main'],
      tags: ['Schnell', 'Vegetarisch', 'Frühstück'],
      ingredients,
      steps: [
        'Quark/Joghurt mit einem kleinen Schluck Wasser oder Milch cremig rühren.',
        `${fruits.map((f) => f.name).join(' und ')} waschen und mundgerecht schneiden.`,
        'Optional mit Zimt, Honig oder Haferflocken toppen.',
      ],
      isCustom: true,
    }
  }

  const chosenVeggies = veggies.slice(0, 3)
  const chosenProtein =
    proteins[0] ?? dairy.find((d) => ['Feta', 'Mozzarella', 'Frischkäse', 'Halloumi'].includes(d.name))

  if (!chosenProtein && chosenVeggies.length === 0) {
    return null
  }

  const ingredients: IngredientSpec[] = []
  if (chosenProtein) {
    ingredients.push({
      name: chosenProtein.name,
      amount:
        chosenProtein.defaultUnit === 'g'
          ? 125 * servings
          : Math.max(1, Math.ceil(servings / 2)),
      unit: chosenProtein.defaultUnit ?? ('Stk' as Unit),
      category: chosenProtein.category as CategoryId,
    })
  }
  for (const v of chosenVeggies) {
    ingredients.push({
      name: v.name,
      amount: v.defaultUnit === 'g' ? 100 * servings : Math.max(1, Math.ceil(servings / 2)),
      unit: v.defaultUnit ?? ('Stk' as Unit),
      category: v.category as CategoryId,
    })
  }
  if (drySet.has(normalizeKey('Olivenöl'))) {
    ingredients.push({ name: 'Olivenöl', amount: 2, unit: 'EL', category: 'spices' })
  }
  if (drySet.has(normalizeKey('Sojasauce'))) {
    ingredients.push({ name: 'Sojasauce', amount: 2, unit: 'EL', category: 'spices' })
  }

  const vegNames = chosenVeggies.map((v) => v.name).join(' & ')
  const title = chosenProtein
    ? `${isProteinFocus ? 'High-Protein ' : ''}${chosenProtein.name}-Pfanne${vegNames ? ` mit ${vegNames}` : ''}`
    : `Schnelle ${vegNames}-Pfanne`

  const isProt = Boolean(isProteinFocus || chosenProtein?.isProtein)
  const dietaryTag = !chosenProtein || goals.includes('veggie') || isPlantProteinItem(chosenProtein)
    ? 'Vegetarisch'
    : isFishProteinItem(chosenProtein)
      ? 'Fisch'
      : chosenProtein.category === 'meat'
        ? 'Fleisch'
        : 'Vegetarisch'

  return {
    id: createId('fridge-idea'),
    title,
    subtitle: 'Dynamisch aus deinen frischen Zutaten zusammengestellt',
    coverEmoji: 'art:skillet',
    prepMinutes: isQuick ? 18 : 25,
    defaultServings: servings,
    proteinGrams: isProt ? 32 : 0,
    nutritionLabels: isProt ? ['Proteinreich'] : undefined,
    tier: 'basic',
    mealTypes: ['main', 'lunch', 'dinner'],
    tags: ['Pfanne', 'Schnell', dietaryTag],
    ingredients,
    steps: [
      'Alle frischen Zutaten waschen und mundgerecht schneiden (optional Reis oder Nudeln dazu kochen).',
      chosenProtein
        ? `${chosenProtein.name} in etwas Öl kräftig anbraten und würzen.`
        : 'Öl in einer großen Pfanne erhitzen.',
      `${chosenVeggies.map((v) => v.name).join(', ') || 'Gemüse'} dazugeben und 6–8 Minuten bissfest mitbraten.`,
      `Mit Gewürzen${drySet.has(normalizeKey('Sojasauce')) ? ' und einem Schuss Sojasauce' : ''} abschmecken und heiß servieren.`,
    ],
    isCustom: true,
  }
}

export { compressImageFile } from './image'

export interface DetectedKitchenItem {
  id: string
  name: string
  normalizedKey: string
  storage: 'fridge' | 'dry'
  category: CategoryId
  icon: string
  note?: string
  alreadyInPantry: boolean
  selected: boolean
}

export interface KitchenPhotoAnalysisResult {
  summary?: string
  items: DetectedKitchenItem[]
}

const KITCHEN_NOISE_RE =
  /^(kühlschrank|kuehlschrank|regal|fach|schrank|schublade|tupperdose|tupperware|dose|schüssel|schuessel|teller|topf|pfanne|flasche|glas|becher|beutel|tüte|tuete|folie|plastikbox|verpackung|etikett|behälter|behaelter|karton|netz|korb|tisch|arbeitsplatte|hand|unbekannt|sonstiges)$/i

function extractRawKitchenEntries(raw: unknown): { summary?: string; entries: unknown[] } {
  if (Array.isArray(raw)) {
    return { entries: raw }
  }
  if (raw && typeof raw === 'object') {
    const obj = raw as Record<string, unknown>
    const summary =
      typeof obj.summary === 'string' && obj.summary.trim()
        ? obj.summary.trim().slice(0, 140)
        : undefined
    const arrayCandidate =
      obj.items ??
      obj.ingredients ??
      obj.lebensmittel ??
      obj.zutaten ??
      obj.detected ??
      obj.foods ??
      obj.results
    if (Array.isArray(arrayCandidate)) {
      return { summary, entries: arrayCandidate }
    }
    // Fallback: pick first array property if Gemini invented another German key name
    for (const val of Object.values(obj)) {
      if (Array.isArray(val)) {
        return { summary, entries: val }
      }
    }
  }
  return { entries: [] }
}

/**
 * Sanitizes Gemini Vision responses for fridge/pantry photos into clean German ingredients,
 * normalizing catalog synonyms (e.g. Karotten -> Möhren, Lachs -> Lachsfilet), splitting
 * fresh/fridge items vs dry/spice staples, and marking items already tracked in pantry.
 */
export function sanitizeKitchenPhotoExtraction(
  raw: unknown,
  pantry?: PantryInventory
): KitchenPhotoAnalysisResult {
  const { summary, entries } = extractRawKitchenEntries(raw)
  const existingFridge = buildCanonicalKeySet(pantry?.fridgeKeys ?? [])
  const existingDry = buildCanonicalKeySet(pantry?.dryStapleKeys ?? [])

  const seenCanonical = new Set<string>()
  const items: DetectedKitchenItem[] = []

  for (const entry of entries) {
    let rawName = ''
    let rawStorage = ''
    let rawNote = ''

    if (typeof entry === 'string') {
      rawName = entry.trim()
    } else if (entry && typeof entry === 'object') {
      const o = entry as Record<string, unknown>
      rawName = String(o.name ?? o.item ?? o.label ?? o.zutat ?? '').trim()
      rawStorage = String(o.storage ?? o.location ?? o.ort ?? '').trim().toLowerCase()
      rawNote = String(o.note ?? o.amount ?? o.menge ?? o.hint ?? '').trim()
    }

    if (!rawName || rawName.length < 2) continue
    // Strip leading bullets/numbers if Gemini returned formatted list entries
    const cleanRaw = rawName.replace(/^[-•*\d.)\s]+/, '').trim()
    if (!cleanRaw || cleanRaw.length < 2 || KITCHEN_NOISE_RE.test(cleanRaw)) continue

    const meta = inferItemMeta(cleanRaw)
    const displayName =
      meta.catalog && isExactCatalogMatch(cleanRaw, meta.catalog)
        ? meta.catalog.name
        : cleanRaw.charAt(0).toUpperCase() + cleanRaw.slice(1)

    const normKey = normalizeKey(displayName)
    if (!normKey) continue
    const canonKey = resolveCanonicalCatalogKey(normKey)
    if (seenCanonical.has(canonKey)) continue
    seenCanonical.add(canonKey)

    const isDryByRule = isLongLastingIngredient(displayName, meta.category)
    const storage: 'fridge' | 'dry' =
      isDryByRule || rawStorage === 'dry' || rawStorage === 'spices' || rawStorage === 'gewuerze'
        ? 'dry'
        : 'fridge'

    const alreadyInPantry =
      storage === 'dry'
        ? existingDry.has(normKey) || existingDry.has(canonKey)
        : existingFridge.has(normKey) || existingFridge.has(canonKey)

    items.push({
      id: createId('kscan'),
      name: displayName,
      normalizedKey: normKey,
      storage,
      category: meta.category,
      icon: meta.icon,
      note: rawNote && rawNote.length <= 42 ? rawNote : undefined,
      alreadyInPantry,
      selected: true,
    })
  }

  // Sort newly detected items first so user immediately sees what will be added
  items.sort((a, b) => Number(a.alreadyInPantry) - Number(b.alreadyInPantry))

  return { summary, items }
}

const KITCHEN_PHOTO_PROMPT = `Du bist ein präziser deutscher Küchen- & Vorrats-Assistent für eine Familien-Koch-App.
Analysiere dieses Foto (Kühlschrank, Gemüseschublade, Arbeitsplatte, Obstkorb oder Vorratsschrank) sehr sorgfältig.
Lies auch Verpackungen, Becher, Gläser, Flaschen und Etiketten, sofern sie erkennbar sind.
Antworte AUSSCHLIESSLICH als JSON-Objekt mit genau diesem Schema:
{
  "summary": "1 kurzer Satz auf Deutsch, was zu sehen ist (z. B. Kühlschrank-Fach mit Milchprodukten, Gemüse & Eiern)",
  "items": [
    {
      "name": "Sauberer deutscher Lebensmittelname (z. B. Milch, Eier, Paprika, Frischkäse, Olivenöl)",
      "storage": "fridge" oder "dry",
      "note": "optional sehr kurzer Hinweis z. B. 3 Stk, Glas, angebrochen"
    }
  ]
}
Regeln:
- Nenne NUR echte Lebensmittel, Zutaten oder Gewürze — KEINE Tupperdosen, Teller, Regale oder Verpackungsmaterial.
- Markiere frische & gekühlte Sachen (Obst, Gemüse, Milchprodukte, Fleisch, Fisch, Eier, Aufschnitt, Brot, Getränke, Vorräte wie Nudeln/Reis/Dosen) als "fridge" und reine Gewürze, Öle, Essig, Backzutaten oder Saucen (z. B. Olivenöl, Sojasauce, Salz, Curry, Senf) als "dry".
- Bevorzuge wenn passend exakt diese deutschen Namen: `

export async function analyzeKitchenPhotoWithGemini(
  imageDataUrl: string,
  apiKey: string,
  pantry?: PantryInventory
): Promise<KitchenPhotoAnalysisResult> {
  const base64 = imageDataUrl.split(',')[1]
  if (!base64) {
    throw new Error('Ungültiges Bildformat.')
  }
  const mimeMatch = imageDataUrl.match(/^data:([^;]+);base64,/)
  const mimeType = mimeMatch?.[1] ?? 'image/jpeg'

  const knownNames = GROCERY_CATALOG.filter((c) => c.category !== 'household').map((c) => c.name)
  const prompt = `${KITCHEN_PHOTO_PROMPT}${knownNames.join(', ')}`

  const { data } = await callGeminiJson<unknown>(apiKey, [
    { text: prompt },
    { inline_data: { mime_type: mimeType, data: base64 } },
  ])

  return sanitizeKitchenPhotoExtraction(data, pantry)
}

export async function detectFridgeItemsWithGemini(
  imageDataUrl: string,
  apiKey: string
): Promise<string[]> {
  const result = await analyzeKitchenPhotoWithGemini(imageDataUrl, apiKey)
  return result.items.map((item) => item.name)
}

