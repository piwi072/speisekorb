import { GROCERY_CATALOG } from '../data/catalog'
import type { CategoryId, CustomItemTemplate, ShoppingItem, SupermarketId, Unit } from '../types'
import { callGeminiJson } from './gemini'
import { createId } from './id'
import {
  inferItemMeta,
  isExactCatalogMatch,
  lookupCatalogItem,
  normalizeKey,
} from './ingredients'

export interface ScannedReceiptItem {
  id: string
  rawLabel: string
  name: string
  normalizedKey: string
  quantity: number
  unit: Unit
  category: CategoryId
  icon: string
  price?: number
  selected: boolean
  matchedShoppingItemIds: string[]
  goesToKitchen: boolean
}

export interface ScannedReceiptResult {
  store?: SupermarketId
  totalAmount?: number
  items: ScannedReceiptItem[]
}

interface RawGeminiReceipt {
  store?: unknown
  totalAmount?: unknown
  items?: unknown
}

const VALID_STORES = new Set<SupermarketId>(['rewe', 'edeka', 'aldi', 'lidl', 'dm', 'standard'])

const VALID_CATEGORIES = new Set<CategoryId>([
  'produce',
  'bakery',
  'dairy',
  'meat',
  'pantry',
  'canned',
  'spices',
  'frozen',
  'drinks',
  'household',
])

const VALID_UNITS = new Set<Unit>([
  'g',
  'kg',
  'ml',
  'l',
  'Stk',
  'EL',
  'TL',
  'Pack.',
  'Dose',
  'Bund',
  'Becher',
  'Scheiben',
  'Prise',
])

const RECEIPT_NOISE_RE =
  /^(pfand|leergut|einwegpfand|mehrwegpfand|summe|gesamt|zwischensumme|zu\s*zahlen|bar\b|rückgeld|rueckgeld|ec-cash|girocard|kartenzahlung|visa|mastercard|maestro|kontaktlos|mwst|ust\b|steuer|netto|brutto|rabatt|coupon|vorteil|payback|deutschlandcard|lidl\s*plus|rewe\s*bonus|bon-?nr|kasse\b|tse\b|tragetasche|einkaufstüte|tüte\b)/i

function normalizeReceiptUnit(raw: unknown, fallback?: Unit): Unit {
  const s = String(raw ?? '').trim()
  if (VALID_UNITS.has(s as Unit)) return s as Unit
  const lower = s.toLowerCase()
  if (lower.startsWith('pck') || lower.startsWith('pack')) return 'Pack.'
  if (lower.startsWith('dos')) return 'Dose'
  if (lower.startsWith('bech')) return 'Becher'
  if (lower.startsWith('bun')) return 'Bund'
  if (lower === 'kg') return 'kg'
  if (lower === 'g') return 'g'
  if (lower === 'l') return 'l'
  if (lower === 'ml') return 'ml'
  return fallback ?? 'Stk'
}

function isExactOrWordMatch(a: string, b: string): boolean {
  if (a === b) return true
  const aTokens = a.split('-').filter((t) => t.length >= 3)
  const bTokens = b.split('-').filter((t) => t.length >= 3)
  if (aTokens.length === 0 || bTokens.length === 0) return false
  // Only match multi-word variants when every token of the shorter name appears as a whole word in the longer one
  // (e.g. "bio-milch" <-> "milch", NEVER "tomaten" <-> "tomatenmark" or "butter" <-> "erdnussbutter")
  const [shorter, longer] = aTokens.length <= bTokens.length ? [aTokens, bTokens] : [bTokens, aTokens]
  if (shorter.length === longer.length) return false
  const longerSet = new Set(longer)
  return shorter.every((t) => longerSet.has(t))
}

const NON_KITCHEN_RECEIPT_KEYS = new Set([
  'chips',
  'gummibaerchen',
  'kekse',
  'schokolade',
  'tk-pizza',
  'eiscreme',
  'muesliriegel',
])

/**
 * Matches a normalized receipt item against active shopping list items (both open and checked in cart)
 * so scanning a receipt checks off matching list entries automatically without substring false positives.
 */
export function matchReceiptItemToShoppingList(
  cleanName: string,
  shoppingItems: ShoppingItem[]
): string[] {
  const norm = normalizeKey(cleanName)
  if (!norm) return []
  const exactCatalog = lookupCatalogItem(cleanName)
  const catalogNorm =
    exactCatalog && isExactCatalogMatch(cleanName, exactCatalog)
      ? normalizeKey(exactCatalog.name)
      : null

  const matchedIds: string[] = []
  for (const item of shoppingItems) {
    if (item.deletedAt || item.listId) continue
    const itemNorm = item.normalizedKey || normalizeKey(item.name)
    if (itemNorm === norm || (catalogNorm && itemNorm === catalogNorm)) {
      matchedIds.push(item.id)
      continue
    }

    const itemCatalog = lookupCatalogItem(item.name)
    if (
      exactCatalog &&
      itemCatalog &&
      isExactCatalogMatch(cleanName, exactCatalog) &&
      isExactCatalogMatch(item.name, itemCatalog) &&
      exactCatalog.name === itemCatalog.name
    ) {
      matchedIds.push(item.id)
      continue
    }

    if (isExactOrWordMatch(norm, itemNorm)) {
      matchedIds.push(item.id)
    }
  }

  return matchedIds
}

export function sanitizeReceiptExtraction(
  raw: RawGeminiReceipt,
  currentShoppingItems: ShoppingItem[],
  customItems?: CustomItemTemplate[]
): ScannedReceiptResult {
  const rawStore = String(raw.store ?? '')
    .trim()
    .toLowerCase()
  let store: SupermarketId | undefined
  if (VALID_STORES.has(rawStore as SupermarketId)) {
    store = rawStore as SupermarketId
  } else if (rawStore.includes('rewe')) {
    store = 'rewe'
  } else if (rawStore.includes('edeka') || rawStore.includes('netto')) {
    store = 'edeka'
  } else if (rawStore.includes('aldi')) {
    store = 'aldi'
  } else if (rawStore.includes('lidl') || rawStore.includes('kaufland')) {
    store = 'lidl'
  } else if (rawStore.includes('dm') || rawStore.includes('rossmann')) {
    store = 'dm'
  }

  const parsedTotal = Number(String(raw.totalAmount ?? '').replace(',', '.'))
  const totalAmount =
    Number.isFinite(parsedTotal) && parsedTotal > 0 && parsedTotal < 2000
      ? Math.round(parsedTotal * 100) / 100
      : undefined

  const mergedByKey = new Map<string, ScannedReceiptItem>()

  if (Array.isArray(raw.items)) {
    for (const entry of raw.items) {
      if (!entry || typeof entry !== 'object') continue
      const o = entry as Record<string, unknown>
      const rawName = String(o.name ?? '').trim()
      const rawLabel = String(o.rawLabel ?? rawName).trim()
      if (!rawName || rawName.length < 2) continue
      if (RECEIPT_NOISE_RE.test(rawName) || RECEIPT_NOISE_RE.test(rawLabel)) continue

      const meta = inferItemMeta(rawName, undefined, customItems)
      const displayName =
        meta.customItem?.name ??
        (meta.catalog && isExactCatalogMatch(rawName, meta.catalog)
          ? meta.catalog.name
          : rawName.charAt(0).toUpperCase() + rawName.slice(1))

      const normalizedKey = normalizeKey(displayName)
      if (!normalizedKey) continue

      const rawCat = String(o.category ?? '').trim() as CategoryId
      const category: CategoryId =
        meta.customItem || meta.catalog
          ? meta.category
          : VALID_CATEGORIES.has(rawCat)
            ? rawCat
            : meta.category

      const qtyRaw = Number(String(o.quantity ?? '1').replace(',', '.'))
      const quantity =
        Number.isFinite(qtyRaw) && qtyRaw > 0 && qtyRaw <= 50 ? Math.round(qtyRaw * 100) / 100 : 1
      const unit = normalizeReceiptUnit(
        o.unit,
        meta.customItem?.defaultUnit ?? meta.catalog?.defaultUnit ?? 'Stk'
      )

      const priceRaw = Number(String(o.price ?? '').replace(',', '.'))
      const price =
        Number.isFinite(priceRaw) && priceRaw > 0 && priceRaw < 500
          ? Math.round(priceRaw * 100) / 100
          : undefined

      const goesToKitchen =
        category !== 'household' &&
        category !== 'drinks' &&
        !NON_KITCHEN_RECEIPT_KEYS.has(normalizedKey)
      const matchedIds = matchReceiptItemToShoppingList(displayName, currentShoppingItems)

      const existing = mergedByKey.get(normalizedKey)
      if (existing) {
        if (existing.unit === unit) {
          existing.quantity = Math.round((existing.quantity + quantity) * 100) / 100
        }
        if (price !== undefined) {
          existing.price =
            existing.price !== undefined
              ? Math.round((existing.price + price) * 100) / 100
              : price
        }
        existing.matchedShoppingItemIds = Array.from(
          new Set([...existing.matchedShoppingItemIds, ...matchedIds])
        )
      } else {
        mergedByKey.set(normalizedKey, {
          id: createId('bon'),
          rawLabel,
          name: displayName,
          normalizedKey,
          quantity,
          unit,
          category,
          icon: meta.icon,
          price,
          selected: true,
          matchedShoppingItemIds: matchedIds,
          goesToKitchen,
        })
      }
    }
  }

  return {
    store,
    totalAmount,
    items: Array.from(mergedByKey.values()),
  }
}

export async function extractReceiptWithGemini(
  imageDataUrl: string,
  apiKey: string,
  currentShoppingItems: ShoppingItem[],
  customItems?: CustomItemTemplate[]
): Promise<ScannedReceiptResult> {
  const cleanKey = apiKey.trim()
  if (!cleanKey) {
    throw new Error(
      'Für den Kassenbon-Scan bitte einmal den kostenlosen Google AI Studio API-Key unter Profil & Haushalt → Admin hinterlegen.'
    )
  }

  const base64 = imageDataUrl.split(',')[1]
  if (!base64) {
    throw new Error('Ungültiges Bildformat.')
  }
  const mimeMatch = imageDataUrl.match(/^data:([^;]+);base64,/)
  const mimeType = mimeMatch?.[1] ?? 'image/jpeg'

  const catalogHints = GROCERY_CATALOG.map((c) => c.name).join(', ')
  const customHints = (customItems ?? [])
    .filter((c) => !c.deletedAt)
    .map((c) => c.name)
    .slice(0, 25)
    .join(', ')
  const openListHints = currentShoppingItems
    .filter((i) => !i.deletedAt)
    .map((i) => i.name)
    .slice(0, 40)
    .join(', ')

  const prompt = `Du bist ein präziser deutscher Kassenbon- & eBon-Leser für eine Familien-Einkaufs-App.
Lies alle gekauften Produkte sowie die Endsumme (SUMME / GESAMT / ZU ZAHLEN in EUR) aus diesem Kassenbon-Foto oder digitalen Kassenbon-Screenshot aus.
Übersetze kryptische Supermarkt-Abkürzungen (z. B. "JA! FRISCHK. D.RAHM" -> "Frischkäse", "BIO HAFERDRINK" -> "Hafermilch", "RISPENTOMATEN" -> "Tomaten", "DTSCH. MARKENBUTTER" -> "Butter", "TOILETTENPAPIER 3-LAG" -> "Toilettenpapier") in saubere deutsche Lebensmittel-/Haushaltsnamen!
Nutze wenn passend exakt diese bekannten Standardnamen: ${catalogHints}${customHints ? `, ${customHints}` : ''}
${openListHints ? `Auf unserer Einkaufsliste standen aktuell: ${openListHints}` : ''}

Ignoriere komplett: Pfand, Leergut, Rabattzeilen, Payback/Bonus, MwSt-Aufschlüsselung, EC-/Kartenzahlungs-Belegzeilen und Tragetaschen.

Antworte AUSSCHLIESSLICH als JSON-Objekt mit diesem Schema:
{
  "store": "rewe | edeka | aldi | lidl | dm | standard",
  "totalAmount": 48.95,
  "items": [
    {
      "rawLabel": "Text auf dem Bon",
      "name": "Sauberer Artikelname (z. B. Frischkäse, Milch, Bananen)",
      "quantity": 1,
      "unit": "Stk | Pack. | g | kg | l | ml | Becher | Dose | Bund",
      "category": "produce | bakery | dairy | meat | pantry | canned | spices | frozen | drinks | household",
      "price": 1.49
    }
  ]
}
Hinweis zu quantity: Wenn auf dem Bon z. B. "2 x 1,29" steht, ist quantity = 2 und unit = "Stk" oder "Pack.". Wenn ein Einzelartikel "250g Butter" heißt, ist es 1 gekaufte Packung (quantity = 1, unit = "Pack.").`

  const { data } = await callGeminiJson<RawGeminiReceipt>(cleanKey, [
    { text: prompt },
    { inline_data: { mime_type: mimeType, data: base64 } },
  ])

  const sanitized = sanitizeReceiptExtraction(data, currentShoppingItems, customItems)
  if (sanitized.items.length === 0 && !sanitized.totalAmount) {
    throw new Error(
      'Auf dem Bild konnten keine Kassenbon-Artikel erkannt werden. Bitte achte auf gute Lesbarkeit.'
    )
  }
  return sanitized
}
