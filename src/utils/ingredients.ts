import { CATEGORIES, GROCERY_CATALOG } from '../data/catalog'
import type {
  CategoryId,
  IngredientSpec,
  PlannedMeal,
  Recipe,
  ShoppingItem,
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

export function lookupCatalogItem(name: string) {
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

export function inferCategoryAndIcon(name: string, fallbackCategory?: CategoryId): {
  category: CategoryId
  icon: string
  estimatedPrice: number
} {
  const match = lookupCatalogItem(name)
  if (match) {
    return {
      category: fallbackCategory ?? match.category,
      icon: match.icon,
      estimatedPrice: match.estimatedPrice,
    }
  }

  const lower = name.toLowerCase()
  if (/spül|papier|seife|beutel|folie|schwamm|wasch|putz|zahnpasta|shampoo|dusch|reiniger|tücher/.test(lower)) {
    return { category: 'household', icon: '🧽', estimatedPrice: 2.5 }
  }
  if (/wasser|saft|cola|bier|wein|schorle|limo|tee|mate/.test(lower)) {
    return { category: 'drinks', icon: '🧃', estimatedPrice: 2.0 }
  }
  if (/tk|tiefkühl|eis|pommes/.test(lower)) {
    return { category: 'frozen', icon: '❄️', estimatedPrice: 2.4 }
  }
  if (/käse|milch|butter|sahne|joghurt|quark|ei|frischkäse|mozzarella|feta|schmand|creme/.test(lower)) {
    return { category: 'dairy', icon: '🧀', estimatedPrice: 1.9 }
  }
  if (/fleisch|hack|hähnchen|pute|schwein|rind|lachs|fisch|wurst|schinken|speck|schnitzel|tofu/.test(lower)) {
    return { category: 'meat', icon: '🥩', estimatedPrice: 4.5 }
  }
  if (/brot|brötchen|baguette|toast|wrap|bun|croissant|kuchen/.test(lower)) {
    return { category: 'bakery', icon: '🥖', estimatedPrice: 2.2 }
  }
  if (/dose|tomatenmark|pesto|bohnen|mais|oliven|kokosmilch|apfelmus|glas/.test(lower)) {
    return { category: 'canned', icon: '🥫', estimatedPrice: 1.5 }
  }
  if (/salz|pfeffer|öl|essig|gewürz|paprika.*pulver|curry|zimt|brühe|sojasauce|ketchup|senf|oregano|kümmel/.test(lower)) {
    return { category: 'spices', icon: '🧂', estimatedPrice: 1.5 }
  }
  if (/nudel|spaghetti|pasta|reis|mehl|zucker|linsen|hafer|müsli|kaffee|marmelade|honig|nüsse/.test(lower)) {
    return { category: 'pantry', icon: '🍝', estimatedPrice: 1.8 }
  }

  const cat = fallbackCategory ?? 'produce'
  return {
    category: cat,
    icon: CATEGORIES[cat]?.emoji ?? '🛒',
    estimatedPrice: 1.8,
  }
}

export function formatAmount(amount?: number, unit?: Unit): string {
  if (amount === undefined || amount === null || Number.isNaN(amount)) return ''
  let val = amount
  let u = unit

  // Auto-convert large grams / ml into kg / l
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

export function estimateRecipeCost(recipe: Recipe, servings: number): number {
  const factor = servings / Math.max(1, recipe.defaultServings)
  const base = recipe.ingredients.reduce((acc, ing) => {
    const fallback = inferCategoryAndIcon(ing.name, ing.category).estimatedPrice
    return acc + (ing.estimatedPrice ?? fallback * 0.65)
  }, 0)
  return Math.round(base * factor * 100) / 100
}

function toBaseUnit(amount: number, unit: Unit): { amount: number; unit: Unit } {
  if (unit === 'kg') return { amount: amount * 1000, unit: 'g' }
  if (unit === 'l') return { amount: amount * 1000, unit: 'ml' }
  return { amount, unit }
}

/**
 * Merges all planned meals into shopping items while preserving:
 * - manually added items & starter-pack items
 * - existing checked status & user specifications
 * - subtracting items marked as currently in the kitchen pantry
 */
export function buildSyncedShoppingList(
  plannedMeals: PlannedMeal[],
  recipes: Recipe[],
  pantryKeys: string[],
  existingItems: ShoppingItem[]
): ShoppingItem[] {
  const pantrySet = new Set(pantryKeys)
  const recipeMap = new Map(recipes.map((r) => [r.id, r]))

  // Aggregate ingredients from planned meals
  const merged = new Map<
    string,
    {
      name: string
      normalizedKey: string
      amount: number
      unit: Unit
      category: CategoryId
      sourceRecipes: Set<string>
      estimatedPrice: number
      notes: Set<string>
      icon: string
    }
  >()

  for (const meal of plannedMeals) {
    const recipe = recipeMap.get(meal.recipeId)
    if (!recipe) continue
    const factor = meal.servings / Math.max(1, recipe.defaultServings)

    for (const ing of recipe.ingredients) {
      const key = normalizeKey(ing.name)
      if (pantrySet.has(key)) continue // Already in the kitchen!

      const scaledAmount = ing.amount * factor
      const base = toBaseUnit(scaledAmount, ing.unit)
      const meta = inferCategoryAndIcon(ing.name, ing.category)
      const scaledPrice = (ing.estimatedPrice ?? meta.estimatedPrice * 0.65) * factor

      // Combine same ingredient if unit is compatible; otherwise keep unit suffix in merge key
      const mergeKey = `${key}__${base.unit}`
      const current = merged.get(mergeKey)
      if (current) {
        current.amount += base.amount
        current.estimatedPrice += scaledPrice
        current.sourceRecipes.add(recipe.title)
        if (ing.note) current.notes.add(ing.note)
      } else {
        const notes = new Set<string>()
        if (ing.note) notes.add(ing.note)
        merged.set(mergeKey, {
          name: ing.name,
          normalizedKey: key,
          amount: base.amount,
          unit: base.unit,
          category: ing.category || meta.category,
          sourceRecipes: new Set([recipe.title]),
          estimatedPrice: scaledPrice,
          notes,
          icon: meta.icon,
        })
      }
    }
  }

  // Keep manual items (including starter packs & utensils) untouched unless merged
  const manualItems = existingItems.filter((item) => item.isManual)
  const existingAutoById = new Map(
    existingItems.filter((item) => !item.isManual).map((item) => [item.id, item])
  )

  const autoItems: ShoppingItem[] = []
  for (const [mergeKey, entry] of merged.entries()) {
    const id = `auto-${mergeKey}`
    const prev = existingAutoById.get(id)
    const cleanAmount =
      entry.unit === 'Stk' || entry.unit === 'Dose' || entry.unit === 'Pack.' || entry.unit === 'Becher' || entry.unit === 'Bund'
        ? Math.ceil(entry.amount * 2) / 2
        : Math.round(entry.amount)

    autoItems.push({
      id,
      name: entry.name,
      normalizedKey: entry.normalizedKey,
      amount: cleanAmount,
      unit: entry.unit,
      specification: prev?.specification ?? (entry.notes.size > 0 ? Array.from(entry.notes).join(', ') : undefined),
      category: prev?.category ?? entry.category,
      checked: prev?.checked ?? false,
      checkedAt: prev?.checkedAt,
      sourceRecipes: Array.from(entry.sourceRecipes),
      isManual: false,
      estimatedPrice: Math.round(entry.estimatedPrice * 100) / 100,
      icon: entry.icon,
    })
  }

  return [...manualItems, ...autoItems]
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
    .replace(/^[-•*·\d.)\s]+(?=[0-9½¼¾]|[a-zA-ZäöüÄÖÜ])/, (m) => {
      // Keep leading numbers that are actual quantities (e.g. "500 g Hackfleisch"), strip bullets/list markers like "- " or "1) "
      return /^[-•*·\s]+$|^\d+[.)]\s+$/.test(m) ? '' : m
    })
    .trim()
  if (!cleaned || cleaned.length < 2) return null

  let amount = 1
  let unit: Unit = 'Stk'
  let rest = cleaned

  // Match leading quantity e.g. "500 g", "1,5 kg", "1/2 TL", "½ Bund", "200ml"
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

  // Extract optional note in parentheses e.g. "Hackfleisch (oder Veggie)"
  let note: string | undefined
  const noteMatch = rest.match(/\(([^)]+)\)/)
  if (noteMatch) {
    note = noteMatch[1].trim()
    rest = rest.replace(noteMatch[0], '').trim()
  }

  const name = rest.replace(/^[,\-–:\s]+|[,\-–:\s]+$/g, '').trim()
  if (!name) return null

  const meta = inferCategoryAndIcon(name)
  return {
    name: name.charAt(0).toUpperCase() + name.slice(1),
    amount,
    unit,
    category: meta.category,
    estimatedPrice: meta.estimatedPrice,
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
  image?: string
}

/**
 * Parses pasted German recipe text (from Chefkoch, Instagram, WhatsApp, etc.)
 * into an editable recipe draft.
 */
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

    // Heuristic auto-detect: short lines or lines starting with amounts are ingredients, long sentences are steps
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
    const isRecipe =
      type === 'Recipe' || (Array.isArray(type) && type.includes('Recipe'))
    if (isRecipe) return obj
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
            const obj = step as Record<string, unknown>
            if (typeof obj.text === 'string') steps.push(obj.text.trim())
            else if (Array.isArray(obj.itemListElement)) {
              for (const sub of obj.itemListElement) {
                if (sub && typeof sub === 'object' && typeof (sub as Record<string, unknown>).text === 'string') {
                  steps.push(String((sub as Record<string, unknown>).text).trim())
                }
              }
            }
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
      // Try next script block
    }
  }

  return null
}

/**
 * Fetches a recipe URL and extracts Schema.org/Recipe JSON-LD.
 * Uses direct fetch first, then a public CORS reader fallback so Chefkoch & blogs work in the browser.
 */
export async function importRecipeFromUrl(url: string): Promise<ImportedRecipeDraft> {
  const cleanUrl = url.trim()
  if (!/^https?:\/\//i.test(cleanUrl)) {
    throw new Error('Bitte gib eine gültige URL ein (beginnend mit https://).')
  }

  const endpoints = [
    cleanUrl,
    `https://api.allorigins.win/raw?url=${encodeURIComponent(cleanUrl)}`,
    `https://corsproxy.io/?${encodeURIComponent(cleanUrl)}`,
  ]

  let lastError = 'Die Seite konnte nicht direkt geladen werden.'
  for (const endpoint of endpoints) {
    try {
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), 7500)
      const res = await fetch(endpoint, { signal: controller.signal })
      clearTimeout(timer)
      if (!res.ok) continue
      const html = await res.text()
      const extracted = extractRecipeFromJsonLd(html, cleanUrl)
      if (extracted && extracted.ingredients.length > 0) {
        return extracted
      }
      lastError = 'Auf dieser Seite wurden keine strukturierten Rezeptdaten (Schema.org) gefunden.'
    } catch {
      lastError = 'Die Website blockiert den direkten Abruf — kopiere einfach Zutaten & Text in den Text-Import.'
    }
  }

  throw new Error(lastError)
}
