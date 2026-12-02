import { CATEGORIES, GROCERY_CATALOG, type CatalogItem } from '../data/catalog'
import type {
  CategoryId,
  CustomItemTemplate,
  PantryInventory,
  PlanLayout,
  PlannedMeal,
  Recipe,
  ShoppingItem,
  StoreType,
  Unit,
} from '../types'
import { inferUnknownItemDetails } from './smartItemMeta'
import { getIsoWeekKey, getWeekKeyForOffset, resolveMealWeekKey } from './weekCalendar'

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

export interface CatalogIndexEntry {
  item: CatalogItem
  normKey: string
  lowerName: string
  keywordsLower: string[]
  keywordsNorm: string[]
}

const CATALOG_INDEX: CatalogIndexEntry[] = []
const CATALOG_ENTRY_MAP = new WeakMap<CatalogItem, CatalogIndexEntry>()
const CATALOG_BY_NAME_NORM = new Map<string, CatalogItem>()
const CATALOG_BY_EXACT_NORM = new Map<string, CatalogItem>()
const CATALOG_BY_EXACT_LOWER = new Map<string, CatalogItem>()

for (const item of GROCERY_CATALOG) {
  const lowerName = item.name.toLowerCase()
  const normKey = normalizeKey(item.name)
  const keywordsLower = (item.keywords ?? []).map((kw) => kw.toLowerCase())
  const keywordsNorm = (item.keywords ?? []).map((kw) => normalizeKey(kw))
  const entry: CatalogIndexEntry = { item, normKey, lowerName, keywordsLower, keywordsNorm }
  CATALOG_INDEX.push(entry)
  CATALOG_ENTRY_MAP.set(item, entry)

  if (!CATALOG_BY_NAME_NORM.has(normKey)) {
    CATALOG_BY_NAME_NORM.set(normKey, item)
  }
  if (!CATALOG_BY_EXACT_NORM.has(normKey)) {
    CATALOG_BY_EXACT_NORM.set(normKey, item)
  }
  if (!CATALOG_BY_EXACT_LOWER.has(lowerName)) {
    CATALOG_BY_EXACT_LOWER.set(lowerName, item)
  }
  for (let i = 0; i < keywordsLower.length; i++) {
    if (!CATALOG_BY_EXACT_LOWER.has(keywordsLower[i])) {
      CATALOG_BY_EXACT_LOWER.set(keywordsLower[i], item)
    }
    if (!CATALOG_BY_EXACT_NORM.has(keywordsNorm[i])) {
      CATALOG_BY_EXACT_NORM.set(keywordsNorm[i], item)
    }
  }
}

export const CATALOG_SEARCH_INDEX: readonly CatalogIndexEntry[] = CATALOG_INDEX

export function getCatalogItemByNormKey(normKey: string): CatalogItem | undefined {
  return CATALOG_BY_NAME_NORM.get(normKey)
}

/**
 * Resolves exact German catalog synonyms (e.g. "lachs" -> "lachsfilet", "karotten" -> "moehren",
 * "haehnchen" -> "haehnchenbrust") in O(1) while leaving non-catalog/custom keys untouched.
 */
export function resolveCanonicalCatalogKey(nameOrKey: string): string {
  const norm = normalizeKey(nameOrKey)
  if (!norm) return ''
  const exact = CATALOG_BY_EXACT_NORM.get(norm)
  if (!exact) return norm
  return CATALOG_ENTRY_MAP.get(exact)?.normKey ?? norm
}

export function buildCanonicalKeySet(keys: Iterable<string>): Set<string> {
  const set = new Set<string>()
  for (const k of keys) {
    if (!k) continue
    set.add(k)
    const canonical = resolveCanonicalCatalogKey(k)
    if (canonical) set.add(canonical)
  }
  return set
}

export function lookupCatalogItem(name: string): CatalogItem | undefined {
  const clean = name.toLowerCase().trim()
  if (!clean) return undefined
  const norm = normalizeKey(name)

  // 1. O(1) exact name or exact keyword match
  const exact = CATALOG_BY_EXACT_LOWER.get(clean) ?? CATALOG_BY_EXACT_NORM.get(norm)
  if (exact) return exact

  // 2. Clean singular/plural or word-boundary match (never match 1-2 char substrings like "ei" in "reis")
  if (clean.length < 3) return undefined
  for (const entry of CATALOG_INDEX) {
    const cLower = entry.lowerName
    if (clean.length >= 4 && cLower.includes(clean)) return entry.item
    if (cLower.length >= 4 && clean.includes(cLower)) return entry.item
    for (const kw of entry.keywordsLower) {
      if ((kw.length >= 4 && clean.includes(kw)) || (clean.length >= 4 && kw.includes(clean))) {
        return entry.item
      }
    }
  }
  return undefined
}

export function isExactCatalogMatch(name: string, catalog?: CatalogItem): boolean {
  if (!catalog) return false
  const clean = name.toLowerCase().trim()
  const norm = normalizeKey(name)
  const indexed = CATALOG_ENTRY_MAP.get(catalog)
  if (indexed) {
    return (
      indexed.normKey === norm ||
      indexed.lowerName === clean ||
      indexed.keywordsLower.includes(clean) ||
      indexed.keywordsNorm.includes(norm)
    )
  }
  return (
    normalizeKey(catalog.name) === norm ||
    catalog.name.toLowerCase() === clean ||
    Boolean(catalog.keywords?.some((kw) => kw === clean || normalizeKey(kw) === norm))
  )
}

export function inferItemMeta(
  name: string,
  fallbackCategory?: CategoryId,
  customItems?: CustomItemTemplate[]
): {
  category: CategoryId
  store: StoreType
  icon: string
  defaultAmount: number
  defaultUnit: Unit
  catalog?: CatalogItem
  customItem?: CustomItemTemplate
} {
  const norm = normalizeKey(name)

  // 1. Check household's own learned / custom items ("Meine Sachen") first
  if (customItems && norm) {
    const customMatch = customItems.find(
      (c) => !c.deletedAt && (c.id === norm || normalizeKey(c.name) === norm)
    )
    if (customMatch) {
      const cat = fallbackCategory ?? customMatch.category
      const maybeCatalog = lookupCatalogItem(name)
      return {
        category: cat,
        store: fallbackCategory ? CATEGORIES[fallbackCategory].defaultStore : customMatch.store,
        icon: customMatch.icon,
        defaultAmount: customMatch.defaultAmount,
        defaultUnit: customMatch.defaultUnit,
        catalog: isExactCatalogMatch(name, maybeCatalog) ? maybeCatalog : undefined,
        customItem: customMatch,
      }
    }
  }

  // 2. Exact built-in catalog match (name or exact synonym keyword)
  const match = lookupCatalogItem(name)
  if (match && isExactCatalogMatch(name, match)) {
    const cat = fallbackCategory ?? match.category
    return {
      category: cat,
      store: match.store ?? CATEGORIES[cat].defaultStore,
      icon: match.icon,
      defaultAmount: match.defaultAmount ?? 1,
      defaultUnit: match.defaultUnit ?? 'Stk',
      catalog: match,
    }
  }

  // 3. Smart German stem & department inference (handles compound words like "Kokos-Duschgel",
  // "Nivea Sprühdeo", "Erdbeermarmelade", "Dinkelbrötchen" cleanly without clobbering!)
  const inferred = inferUnknownItemDetails(name, fallbackCategory)
  if (inferred.matchedRule) {
    return {
      category: inferred.category,
      store: inferred.store,
      icon: inferred.icon,
      defaultAmount: inferred.defaultAmount,
      defaultUnit: inferred.defaultUnit,
      catalog: match && match.category === inferred.category ? match : undefined,
    }
  }

  // 4. Fuzzy catalog fallback if no specific keyword rule matched
  if (match) {
    const cat = fallbackCategory ?? match.category
    return {
      category: cat,
      store: match.store ?? CATEGORIES[cat].defaultStore,
      icon: match.icon,
      defaultAmount: match.defaultAmount ?? 1,
      defaultUnit: match.defaultUnit ?? 'Stk',
      catalog: match,
    }
  }

  // 5. Completely unknown custom item -> neutral package icon ('📦'), never false produce ('🥬')
  return {
    category: inferred.category,
    store: inferred.store,
    icon: inferred.icon,
    defaultAmount: inferred.defaultAmount,
    defaultUnit: inferred.defaultUnit,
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

  let formattedNum: string
  if (Number.isInteger(val)) {
    formattedNum = String(val)
  } else if (u === 'kg' || u === 'l') {
    formattedNum = String(Number(val.toFixed(2))).replace('.', ',')
  } else {
    formattedNum = val.toFixed(1).replace('.', ',')
  }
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
  // Culinary spoon conversions when target ingredient has a weight/volume pack (e.g. Butter/Mehl/Parmesan/Milch in EL/TL)
  if (pack && (unit === 'EL' || unit === 'TL')) {
    if (pack.baseUnit === 'ml') {
      return { baseAmount: amount * (unit === 'EL' ? 15 : 5), baseUnit: 'ml' }
    }
    if (pack.baseUnit === 'g') {
      return { baseAmount: amount * (unit === 'EL' ? 15 : 5), baseUnit: 'g' }
    }
  }
  return { baseAmount: amount, baseUnit: unit }
}

/**
 * Smart v2.1 Shopping List Engine:
 * 1. Respects per-meal ownedIngredientKeys (e.g. "Reis hab ich für DIESES Gericht noch da" — without assuming endless Reis forever!).
 * 2. Combines ALL recipes + manual/basic items into ONE tile per canonical ingredient (e.g. Karotten + Möhren).
 * 3. Never duplicates long-lasting spices (e.g. getrocknetes Basilikum / Oregano): if already on the list or needed by 3 recipes -> always 1 Stk!
 * 4. Applies German supermarket package sizes (e.g. 250 g + 125 g Butter = 375 g -> 2 Pack., ~125 g Rest!).
 * 5. Respects learned Gewürzregal (dryStapleKeys) and Kühlschrank (fridgeKeys).
 */
export interface ShoppingSyncOptions {
  planLayout?: PlanLayout
  includeNextWeekInShopping?: boolean
  referenceDate?: Date
}

export function buildSyncedShoppingList(
  plannedMeals: PlannedMeal[],
  recipes: Recipe[],
  pantry: PantryInventory,
  existingItems: ShoppingItem[],
  dismissedAutoKeys: string[],
  options?: ShoppingSyncOptions
): ShoppingItem[] {
  const drySet = buildCanonicalKeySet(pantry.dryStapleKeys)
  const fridgeSet = buildCanonicalKeySet(pantry.fridgeKeys)
  const dismissedSet = buildCanonicalKeySet(dismissedAutoKeys)
  const recipeMap = new Map(recipes.filter((r) => !r.deletedAt).map((r) => [r.id, r]))
  const nowIso = new Date().toISOString()

  const filterByCalendarWeek = options?.planLayout === 'days'
  const refDate = options?.referenceDate ?? new Date()
  const currentWeekKey = filterByCalendarWeek ? getIsoWeekKey(refDate) : ''
  const nextWeekKey =
    filterByCalendarWeek && options?.includeNextWeekInShopping
      ? getWeekKeyForOffset(1, refDate)
      : ''

  const tombstones = existingItems.filter((i) => Boolean(i.deletedAt))
  const customListItems = existingItems.filter((i) => !i.deletedAt && Boolean(i.listId))
  const liveExisting = existingItems.filter((i) => !i.deletedAt && !i.listId)
  const existingByCanonical = new Map<string, ShoppingItem>()
  for (const item of liveExisting) {
    const cKey = resolveCanonicalCatalogKey(item.normalizedKey)
    const prev = existingByCanonical.get(cKey)
    if (!prev || (prev.checked && !item.checked)) {
      existingByCanonical.set(cKey, item)
    }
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
    if (filterByCalendarWeek) {
      const mealWeek = resolveMealWeekKey(meal, currentWeekKey)
      if (mealWeek !== currentWeekKey && (!nextWeekKey || mealWeek !== nextWeekKey)) {
        continue
      }
    }
    const recipe = recipeMap.get(meal.recipeId)
    if (!recipe) continue
    const mealOwnedSet = buildCanonicalKeySet(meal.ownedIngredientKeys ?? [])
    const factor = meal.servings / Math.max(1, recipe.defaultServings)

    for (const ing of recipe.ingredients) {
      const key = normalizeKey(ing.name)
      const canonicalKey = resolveCanonicalCatalogKey(key)
      // User ticked "Hab ich für dieses Gericht noch da" (e.g. Nudeln, Reis, Zwiebeln)
      if (mealOwnedSet.has(key) || mealOwnedSet.has(canonicalKey)) continue

      const meta = inferItemMeta(ing.name, ing.category)
      const longLasting = Boolean(meta.catalog?.longLasting || (ing.category || meta.category) === 'spices')

      // Learned spices / long-lasting basics currently in stock -> skip!
      if (drySet.has(key) || drySet.has(canonicalKey)) continue

      const scaledAmount = ing.amount * factor
      const converted = convertToPackBase(scaledAmount, ing.unit, meta.catalog?.pack)

      const existing = recipeNeed.get(canonicalKey)
      if (existing && existing.baseUnit === converted.baseUnit) {
        existing.baseAmount += converted.baseAmount
        existing.sourceRecipes.add(recipe.title)
        if (ing.note) existing.notes.add(ing.note)
      } else if (!existing) {
        const notes = new Set<string>()
        if (ing.note) notes.add(ing.note)
        recipeNeed.set(canonicalKey, {
          name: isExactCatalogMatch(ing.name, meta.catalog) && meta.catalog ? meta.catalog.name : ing.name,
          normalizedKey: canonicalKey,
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
        // Handle mixed spoon vs weight/volume units even without a pack spec (e.g. 200 g + 2 EL)
        const spoonToG = (u: Unit, amt: number) => (u === 'EL' ? amt * 15 : u === 'TL' ? amt * 5 : null)
        if ((existing.baseUnit === 'g' || existing.baseUnit === 'ml') && (converted.baseUnit === 'EL' || converted.baseUnit === 'TL')) {
          existing.baseAmount += spoonToG(converted.baseUnit, converted.baseAmount) ?? 0
        } else if ((converted.baseUnit === 'g' || converted.baseUnit === 'ml') && (existing.baseUnit === 'EL' || existing.baseUnit === 'TL')) {
          existing.baseAmount = (spoonToG(existing.baseUnit, existing.baseAmount) ?? 0) + converted.baseAmount
          existing.baseUnit = converted.baseUnit
        }
        existing.sourceRecipes.add(recipe.title)
        if (ing.note) existing.notes.add(ing.note)
      }
    }
  }

  const resultByCanonical = new Map<string, ShoppingItem>()

  // 2. Keep all manual / staple items first (never let an older checked item overwrite an open item!)
  for (const item of liveExisting) {
    if (item.isManual) {
      const cKey = resolveCanonicalCatalogKey(item.normalizedKey)
      const prev = resultByCanonical.get(cKey)
      if (!prev || (prev.checked && !item.checked)) {
        resultByCanonical.set(cKey, { ...item })
      }
    }
  }

  // 3. Merge recipe requirements (combining with any existing manual/staple item!)
  for (const [canonicalKey, need] of recipeNeed.entries()) {
    const manualItem = resultByCanonical.get(canonicalKey)
    const prevAuto = existingByCanonical.get(canonicalKey)

    if (!manualItem && dismissedSet.has(canonicalKey)) {
      continue
    }

    // Long-lasting spices/oils (e.g. getrocknetes Basilikum, Oregano, Backpulver):
    // NEVER duplicate or stack! One jar/pack covers all planned recipes cleanly.
    if (need.longLasting) {
      const recipeList = Array.from(need.sourceRecipes)
      if (manualItem) {
        resultByCanonical.set(canonicalKey, {
          ...manualItem,
          amount: manualItem.amount ?? 1,
          unit: manualItem.unit ?? 'Stk',
          displayAmount: formatAmount(manualItem.amount ?? 1, manualItem.unit ?? 'Stk'),
          packHint: 'Schon auf Liste — reicht für Rezept(e)',
          sourceRecipes: recipeList,
        })
      } else {
        resultByCanonical.set(canonicalKey, {
          id: prevAuto?.id ?? `auto-${canonicalKey}`,
          name: need.name,
          normalizedKey: prevAuto?.normalizedKey ?? canonicalKey,
          amount: 1,
          unit: need.catalog?.defaultUnit ?? 'Stk',
          displayAmount: formatAmount(1, need.catalog?.defaultUnit ?? 'Stk'),
          packHint: '1 Glas/Pack. reicht auf Vorrat',
          specification: prevAuto?.specification,
          urgency: prevAuto?.urgency,
          photo: prevAuto?.photo,
          category: prevAuto?.category ?? need.category,
          store: prevAuto?.store ?? need.store,
          checked: prevAuto?.checked ?? false,
          checkedAt: prevAuto?.checkedAt,
          sourceRecipes: recipeList,
          sourceType: 'recipe',
          isManual: false,
          icon: prevAuto?.icon ?? need.icon,
          updatedAt: prevAuto?.updatedAt ?? nowIso,
        })
      }
      continue
    }

    const pack = need.catalog?.pack
    let effectiveBaseNeeded = need.baseAmount
    let fridgeReduced = false

    // If the item is currently in the Kühlschrank (e.g. Butter ist da!) and NOT manually requested:
    if (fridgeSet.has(canonicalKey) && !manualItem) {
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
      if (manualItem.amount && manualItem.unit) {
        const manualConverted = convertToPackBase(manualItem.amount, manualItem.unit, pack)
        if (pack && need.baseUnit === pack.baseUnit && manualConverted.baseUnit === pack.baseUnit) {
          const recipePacks = Math.ceil(effectiveBaseNeeded / pack.size)
          const recipeSurplus = recipePacks * pack.size - effectiveBaseNeeded
          const extraNeededForStaple = Math.max(0, manualConverted.baseAmount - recipeSurplus)
          totalBase = effectiveBaseNeeded + extraNeededForStaple
        } else if (manualConverted.baseUnit === need.baseUnit) {
          // Non-pack items (e.g. manual 4 Stk Paprika + recipe 2 Stk Paprika -> 6 Stk, never shrink!)
          totalBase = effectiveBaseNeeded + manualConverted.baseAmount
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
      resultByCanonical.set(canonicalKey, {
        ...manualItem,
        amount: finalAmount,
        unit: finalUnit,
        displayAmount,
        packHint,
        sourceRecipes: recipeList,
      })
    } else {
      // If a newly planned meal increased the needed quantity beyond what was already checked off, reopen!
      const prevWasChecked = Boolean(prevAuto?.checked)
      const prevAmount = prevAuto?.amount ?? 0
      const needIncreasedWhileChecked =
        prevWasChecked && prevAuto?.unit === finalUnit && finalAmount > prevAmount
      const nextChecked = needIncreasedWhileChecked ? false : prevWasChecked

      resultByCanonical.set(canonicalKey, {
        id: prevAuto?.id ?? `auto-${canonicalKey}`,
        name: need.name,
        normalizedKey: prevAuto?.normalizedKey ?? canonicalKey,
        amount: finalAmount,
        unit: finalUnit,
        displayAmount,
        packHint,
        specification:
          prevAuto?.specification ?? (need.notes.size > 0 ? Array.from(need.notes).join(', ') : undefined),
        urgency: prevAuto?.urgency,
        photo: prevAuto?.photo,
        category: prevAuto?.category ?? need.category,
        store: prevAuto?.store ?? need.store,
        checked: nextChecked,
        checkedAt: nextChecked ? prevAuto?.checkedAt : undefined,
        sourceRecipes: recipeList,
        sourceType: 'recipe',
        isManual: false,
        icon: prevAuto?.icon ?? need.icon,
        updatedAt: needIncreasedWhileChecked ? nowIso : (prevAuto?.updatedAt ?? nowIso),
      })
    }
  }

  return [...Array.from(resultByCanonical.values()), ...customListItems, ...tombstones]
}

export interface ShoppingItemMetaLine {
  kind: 'recipe' | 'surplus' | 'note' | 'source'
  text: string
}

const QTY_UNIT_SPACE_RE =
  /([~+]?\d+(?:[.,]\d+)?)\s+(kg|g|ml|l|Stk\.?|Pack\.?|Becher|Dose|Dosen|Bund|EL|TL|Scheiben|Prise|Glas\/Pack\.?|Glas|Gläser)\b/gi

/**
 * Replaces breaking spaces inside quantity+unit pairs (e.g. "375 g", "~125 g", "1 Pack.")
 * with non-breaking spaces (\u00A0) so quantities never tear apart across two lines on narrow phones.
 */
export function keepUnitsTogether(text: string): string {
  return text.replace(QTY_UNIT_SPACE_RE, '$1\u00A0$2')
}

/**
 * Splits a shopping item's packHint, specification, and recipe sources into clean individual
 * lines so recipe requirements, Rest/Vorrat notes, and dish names each appear on their own line.
 */
export function formatShoppingItemMetaLines(
  item: Pick<ShoppingItem, 'packHint' | 'specification' | 'sourceRecipes'>
): ShoppingItemMetaLine[] {
  const lines: ShoppingItemMetaLine[] = []
  const seen = new Set<string>()

  const pushLine = (kind: ShoppingItemMetaLine['kind'], raw: string) => {
    const cleaned = raw.trim()
    if (!cleaned) return
    const key = cleaned.toLowerCase()
    if (seen.has(key)) return
    seen.add(key)
    lines.push({ kind, text: keepUnitsTogether(cleaned) })
  }

  if (item.packHint) {
    const parts = item.packHint
      .split(/\s*[·—]\s*/)
      .map((p) => p.trim())
      .filter(Boolean)
    for (const part of parts) {
      const isSurplus = /rest|vorrat|kühlschrank|reicht/i.test(part)
      pushLine(isSurplus ? 'surplus' : 'recipe', part)
    }
  }

  if (item.specification?.trim()) {
    pushLine('note', item.specification.trim())
  }

  if (item.sourceRecipes && item.sourceRecipes.length > 0) {
    pushLine('source', item.sourceRecipes.join(', '))
  }

  return lines
}

