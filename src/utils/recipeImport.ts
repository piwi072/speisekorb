import type { BudgetTier, IngredientSpec, NutritionLabel, RecipeNutrition, Unit } from '../types'
import { extractRecipeWithGemini } from './gemini'
import { inferItemMeta, isExactCatalogMatch, lookupCatalogItem } from './ingredients'
import { getSupabaseConfig } from './sync'
import {
  extractVideoKeyframes,
  MAX_INLINE_VIDEO_BYTES,
  readFileAsDataUrl,
} from './video'

const UNIT_ALIASES: Array<[RegExp, Unit]> = [
  [/^(kg|kilogramm|kilo)\b\.?/i, 'kg'],
  [/^(g|gr|gramm)\b\.?/i, 'g'],
  [/^(ml|milliliter)\b\.?/i, 'ml'],
  [/^(l|liter)\b\.?/i, 'l'],
  [/^(el|esslöffel|essloeffel|eßlöffel)\b\.?/i, 'EL'],
  [/^(tl|teelöffel|teeloeffel)\b\.?/i, 'TL'],
  [/^(msp\.?|messerspitze[n]?|prise(?:\(n\))?|prisen)\b\.?/i, 'Prise'],
  [/^(dose(?:\(n\))?|dosen)\b\.?/i, 'Dose'],
  [/^(pack\.?|packung(?:en)?|pck\.?|päckchen|paeckchen|pkt\.?|tüte(?:\(n\))?|tüten)\b\.?/i, 'Pack.'],
  [/^(bund|bünde|buende|bd\.?)\b\.?/i, 'Bund'],
  [/^(becher|bch\.?)\b\.?/i, 'Becher'],
  [/^(scheibe(?:\(n\))?|scheiben)\b\.?/i, 'Scheiben'],
  [/^(stk\.?|stück(?:\(e\))?|stueck|st\.?|zehe(?:\(n\))?|zehen|stange(?:\(n\))?|glas|gläser|tasse(?:\(n\))?|tassen|kopf|köpfe|handvoll)\b\.?/i, 'Stk'],
]

const SOFT_QUANTITY_PREFIX =
  /^(etwas|ein\s+wenig|ein\s+schuss|eine\s+prise|n\.\s*b\.|nach\s+bedarf|nach\s+geschmack|evtl\.?|optional)\s+/i

const INGREDIENT_SUBHEADING_RE =
  /^(für\s+(den|die|das)\s+.+|außerdem|ausserdem|zum\s+(bestäuben|bestaeuben|verzieren|garnieren|anbraten|braten|backen|servieren|wälzen|waelzen|beträufeln|tränken)|dazu|topping|glasur|guss|füllung|fuellung|teig|sauce|soße|sosse|dressing|marinade|beilage)\s*:?$/i

const STOP_SECTION_RE =
  /^(#+\s*)?(kommentare|bewertungen|nährwerte|naehrwerte|ähnliche\s+rezepte|aehnliche\s+rezepte|weitere\s+rezepte|beliebte\s+rezepte|das\s+könnte\s+dir|mehr\s+zum\s+thema|rezept[\s-]kategorien|rezept[\s-]tags|empfohlene\s+rezepte|chefkoch\s+plus|community|drucken|rezept\s+drucken|rezept\s+teilen|rezept\s+bewerten|über\s+den\s+autor|mehr\s+von)\b/i

const NOISE_LINE_RE =
  /^(chefkoch|rezepte?|magazin|video|videos|community|anmelden|registrieren|login|menü|menu|suche|suchen|drucken|teilen|merken|speichern|bewerten|kommentieren|umrechnen|portionen\s*(anpassen|umrechnen)?|einkaufsliste|auf\s+die\s+einkaufsliste|zur\s+einkaufsliste|schwierigkeitsgrad|arbeitszeit|koch-\/?backzeit|ruhezeit|gesamtzeit|kalorien|kcal|eiweiß|fett|kohlenhydrate|werbung|anzeige|datenschutz|impressum|cookies?|agb|newsletter|abonnieren|folgen|pdf|whatsapp|pinterest|facebook|instagram|copy|kopieren|zurück|weiter|mehr\s+anzeigen|alle\s+anzeigen|zutaten\s+bestellen|rewe|edeka|bring!?|amazon|plus|minus|simpel|normal|pfiffig)\b/i

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&#x27;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&auml;/g, 'ä')
    .replace(/&ouml;/g, 'ö')
    .replace(/&uuml;/g, 'ü')
    .replace(/&Auml;/g, 'Ä')
    .replace(/&Ouml;/g, 'Ö')
    .replace(/&Uuml;/g, 'Ü')
    .replace(/&szlig;/g, 'ß')
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
    .replace(/\s+/g, ' ')
    .trim()
}

function stripMarkdownNoise(rawLine: string): { text: string; wasLinkOnly: boolean } {
  const trimmed = rawLine.trim()
  // Pure Markdown image or pure URL
  if (/^!\[[^\]]*\]\([^)]+\)$/.test(trimmed)) return { text: '', wasLinkOnly: true }
  if (/^https?:\/\/\S+$/i.test(trimmed)) return { text: '', wasLinkOnly: true }
  if (/^[-*_=\s]{3,}$/.test(trimmed)) return { text: '', wasLinkOnly: true }

  // Line consisting ONLY of markdown links (typical website navigation bar)
  const withoutLinks = trimmed
    .replace(/!\[[^\]]*\]\([^)]+\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '')
    .replace(/[|•·»›/\\\-*\s]+/g, '')
  const wasLinkOnly = /\[[^\]]+\]\([^)]+\)/.test(trimmed) && withoutLinks.length === 0

  const text = trimmed
    .replace(/!\[[^\]]*\]\([^)]+\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[*_`~]/g, '')
    .replace(/\t+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

  return { text, wasLinkOnly }
}

function parseFractionOrNumber(raw: string): number {
  const cleaned = raw.trim().replace(',', '.').replace(/[–-].*$/, '')
  if (cleaned === '½') return 0.5
  if (cleaned === '¼') return 0.25
  if (cleaned === '¾') return 0.75
  if (cleaned === '⅓') return 0.33
  if (cleaned === '⅔') return 0.67
  if (cleaned.includes('/')) {
    const [a, b] = cleaned.split('/').map(Number)
    if (a && b) return Math.round((a / b) * 100) / 100
  }
  const n = Number(cleaned)
  return Number.isFinite(n) && n > 0 ? n : 1
}

/**
 * Checks whether a standalone line is ONLY a quantity/unit (common when copy-pasting
 * two-column Chefkoch ingredient tables where "250 g" and "Mehl" land on consecutive lines).
 */
function isStandaloneQuantityLine(line: string): boolean {
  const s = line.trim().replace(/^ca\.?\s+/i, '')
  if (!s || s.length > 22) return false
  if (/^(etwas|n\.\s*b\.|nach\s+bedarf|ein\s+wenig)$/i.test(s)) return true
  const m = s.match(/^(\d+(?:[.,]\d+)?(?:\s*[–-]\s*\d+(?:[.,]\d+)?)?|\d+\/\d+|[½¼¾⅓⅔])\s*(.*)$/)
  if (!m) return false
  const rest = m[2].trim()
  if (!rest) return true
  return UNIT_ALIASES.some(([re]) => {
    const u = rest.match(re)
    return Boolean(u && u[0].length === rest.length)
  })
}

function isLikelyNoiseLine(line: string): boolean {
  const lower = line.toLowerCase().trim()
  if (!lower || lower.length < 2) return true
  if (NOISE_LINE_RE.test(lower)) return true
  if (STOP_SECTION_RE.test(lower)) return true
  if (/https?:\/\/|www\.|\.de\b|\.com\b/i.test(lower)) return true
  if (/^\d+[.,]\d+\s*\/\s*5\b|bewertung|sterne|★|☆/.test(lower)) return true
  if (/^(für\s+)?\d+\s*(personen|portionen|pers\.?|stück|stueck|stk\.?|plätzchen|blech)/i.test(lower)) return true
  if (/^\d+\s*(kcal|kj)\b/i.test(lower)) return true
  if (/^[+\-×x=÷\d\s.,/]+$/.test(lower)) return true
  return false
}

export function parseIngredientLine(
  line: string,
  options: { requireSignal?: boolean } = {}
): IngredientSpec | null {
  const { requireSignal = false } = options
  const decoded = decodeHtmlEntities(line).replace(/\t+/g, ' ').replace(/\s+/g, ' ').trim()
  const cleaned = decoded
    .replace(/^[-•*·\d.)\s]+(?=[0-9½¼¾⅓⅔]|[a-zA-ZäöüÄÖÜ])/, (m) =>
      /^[-•*·\s]+$|^\d+[.)]\s+$/.test(m) ? '' : m
    )
    .replace(/^ca\.?\s+/i, '')
    .trim()

  if (!cleaned || cleaned.length < 2 || cleaned.length > 95) return null
  if (INGREDIENT_SUBHEADING_RE.test(cleaned)) return null
  if (isLikelyNoiseLine(cleaned)) return null
  if (/[?!]$/.test(cleaned)) return null

  let amount = 1
  let unit: Unit = 'Stk'
  let rest = cleaned
  let hasQuantitySignal = false

  if (SOFT_QUANTITY_PREFIX.test(rest)) {
    hasQuantitySignal = true
    unit = 'Prise'
    rest = rest.replace(SOFT_QUANTITY_PREFIX, '').trim()
  } else {
    const qtyMatch = rest.match(
      /^(\d+(?:[.,]\d+)?(?:\s*[–-]\s*\d+(?:[.,]\d+)?)?|\d+\/\d+|[½¼¾⅓⅔])\s*(.*)$/
    )
    if (qtyMatch) {
      hasQuantitySignal = true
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
  }

  // Extract parenthetical notes like "(Type 405)" or "(weich)"
  let note: string | undefined
  const noteMatch = rest.match(/\(([^)]+)\)/)
  if (noteMatch) {
    note = noteMatch[1].trim()
    rest = rest.replace(noteMatch[0], '').trim()
  }

  // Extract Chefkoch comma-notes like "Butter, weich" or "Zucker, zum Wälzen"
  const commaIdx = rest.indexOf(',')
  if (commaIdx > 1) {
    const afterComma = rest.slice(commaIdx + 1).trim()
    const beforeComma = rest.slice(0, commaIdx).trim()
    if (beforeComma.length >= 2 && afterComma.length > 0 && afterComma.length <= 42) {
      note = note ? `${note}, ${afterComma}` : afterComma
      rest = beforeComma
    }
  }

  // Remove trailing "zum Bestäuben" / "für die Form" preparation hints into note
  const prepHintMatch = rest.match(/\s+(zum\s+\S+(?:\s+\S+)?|für\s+d(?:ie|en|as)\s+\S+)$/i)
  if (prepHintMatch) {
    const hint = prepHintMatch[1].trim()
    note = note ? `${note}, ${hint}` : hint
    rest = rest.slice(0, prepHintMatch.index).trim()
  }

  const name = rest.replace(/^[,\-–:\s]+|[,\-–:\s]+$/g, '').trim()
  if (!name || name.length < 2) return null
  if (/^\d+$/.test(name)) return null
  if (isLikelyNoiseLine(name)) return null
  if (name.split(/\s+/).length > 6) return null

  const catalogMatch = lookupCatalogItem(name)
  if (requireSignal && !hasQuantitySignal) {
    // In strict auto-mode without a "Zutaten" header, only accept short recognized food names
    if (!catalogMatch || name.split(/\s+/).length > 3) return null
  }

  const meta = inferItemMeta(name)
  // Preserve specific ingredient names like "Vanillezucker" or "Puderzucker" instead of collapsing to "Zucker"
  const displayName =
    meta.catalog && isExactCatalogMatch(name, meta.catalog)
      ? meta.catalog.name
      : name.charAt(0).toUpperCase() + name.slice(1)

  return {
    name: displayName,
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
  proteinGrams?: number
  nutritionLabels?: NutritionLabel[]
  nutrition?: RecipeNutrition
  tier?: BudgetTier
  tags?: string[]
  ingredients: IngredientSpec[]
  steps: string[]
  sourceUrl?: string
  usedAi?: boolean
}

function cleanRecipeTitle(raw: string): string {
  return raw
    .replace(/^#+\s*/, '')
    .replace(/^Title:\s*/i, '')
    .replace(/\s*[|–-]\s*(chefkoch(\.de)?|eatsmarter|simply\s*yummy|backen\.de|lecker\.de|rezept.*)$/i, '')
    .replace(/\s+von\s+\S+\s*$/i, '')
    .trim()
}

export function parseRecipeFromText(rawText: string): ImportedRecipeDraft {
  const rawLines = rawText.split(/\r?\n/)
  const cleanedLines: Array<{ text: string; isHeading: boolean; wasLinkOnly: boolean }> = []

  for (const raw of rawLines) {
    const isHeading = /^#{1,3}\s+/.test(raw.trim())
    const { text, wasLinkOnly } = stripMarkdownNoise(raw)
    if (!text) continue
    cleanedLines.push({
      text: decodeHtmlEntities(text.replace(/^#+\s*/, '')),
      isHeading,
      wasLinkOnly,
    })
  }

  if (cleanedLines.length === 0) {
    return {
      title: 'Neues Gericht',
      subtitle: 'Importiertes Rezept',
      prepMinutes: 25,
      defaultServings: 4,
      ingredients: [],
      steps: [],
    }
  }

  const INGREDIENTS_HEADER_RE = /^(zutaten|einkaufsliste|ingredients)(\s+für\s+.+)?\s*:?$/i

  const hasExplicitIngredientsHeader = cleanedLines.some(
    (l) => !l.wasLinkOnly && INGREDIENTS_HEADER_RE.test(l.text)
  )

  let title = 'Importiertes Gericht'
  let titleFound = false
  let defaultServings = 4
  let prepMinutes = 25
  const ingredients: IngredientSpec[] = []
  const steps: string[] = []
  let mode: 'header' | 'auto' | 'ingredients' | 'steps' = hasExplicitIngredientsHeader
    ? 'header'
    : 'auto'

  // Pick a clean title from the top lines (prefer markdown H1 or first clean non-nav line)
  const headingCandidate = cleanedLines.find(
    (l) =>
      l.isHeading &&
      !l.wasLinkOnly &&
      !isLikelyNoiseLine(l.text) &&
      !/^(zutaten|zubereitung|anleitung|ingredients|instructions)\b/i.test(l.text) &&
      l.text.length >= 3 &&
      l.text.length <= 75
  )
  if (headingCandidate) {
    title = cleanRecipeTitle(headingCandidate.text)
    titleFound = true
  }

  for (let i = 0; i < cleanedLines.length; i++) {
    const entry = cleanedLines[i]
    const line = entry.text
    const lower = line.toLowerCase()

    // Section transitions
    if (INGREDIENTS_HEADER_RE.test(lower) && !entry.wasLinkOnly) {
      const inlineServ = lower.match(/(\d+)\s*(personen|portionen|pers\.?|servings)/)
      if (inlineServ) {
        defaultServings = Math.max(1, Math.min(12, Number(inlineServ[1])))
      }
      mode = 'ingredients'
      continue
    }

    if (/^(zubereitung|anleitung|schritte|instructions|so\s+geht'?s?)\s*:?$/i.test(lower) && !entry.wasLinkOnly) {
      mode = 'steps'
      continue
    }

    if ((mode === 'ingredients' || mode === 'steps') && STOP_SECTION_RE.test(lower)) {
      if (ingredients.length > 0 || steps.length > 0) {
        break
      }
      continue
    }

    // Extract servings & prep time anywhere before steps
    if (mode !== 'steps') {
      const servMatch = lower.match(/(\d+)\s*(personen|portionen|pers\.?|servings)/)
      const timeMatch = lower.match(/(?:arbeitszeit|gesamtzeit|zeit)?\s*(?:ca\.?\s*)?(\d+)\s*(min\.?|minuten)/)
      if (servMatch) {
        defaultServings = Math.max(1, Math.min(12, Number(servMatch[1])))
      }
      if (timeMatch && line.length < 48) {
        prepMinutes = Math.max(5, Math.min(180, Number(timeMatch[1])))
      }
      if ((servMatch && line.length < 40) || (timeMatch && line.length < 48)) {
        continue
      }
    }

    if (entry.wasLinkOnly) continue

    // Fallback title detection from first clean line before Zutaten
    if (
      !titleFound &&
      (mode === 'header' || (mode === 'auto' && i <= 3)) &&
      !/^\d/.test(line) &&
      !isLikelyNoiseLine(line) &&
      !INGREDIENT_SUBHEADING_RE.test(line) &&
      line.length >= 3 &&
      line.length <= 75 &&
      !/[.!?]$/.test(line)
    ) {
      const cleanedTitle = cleanRecipeTitle(line)
      if (cleanedTitle.length >= 3) {
        title = cleanedTitle
        titleFound = true
        continue
      }
    }

    // In header mode (we know a "Zutaten" heading comes later), NEVER parse pre-header text as ingredients!
    if (mode === 'header') {
      continue
    }

    if (mode === 'steps') {
      if (isLikelyNoiseLine(line)) continue
      const cleanStep = line.replace(/^[-•*]\s*|\d+[.)]\s*/, '').trim()
      if (cleanStep.length >= 12) {
        steps.push(cleanStep)
      }
      continue
    }

    if (mode === 'ingredients') {
      if (INGREDIENT_SUBHEADING_RE.test(line)) continue

      // Handle Chefkoch 2-line split: line i = "250 g", line i+1 = "Mehl"
      if (isStandaloneQuantityLine(line) && i + 1 < cleanedLines.length) {
        const nextLine = cleanedLines[i + 1].text
        if (
          !cleanedLines[i + 1].wasLinkOnly &&
          !INGREDIENT_SUBHEADING_RE.test(nextLine) &&
          !STOP_SECTION_RE.test(nextLine.toLowerCase()) &&
          !/^(zubereitung|anleitung)\b/i.test(nextLine)
        ) {
          const combined = parseIngredientLine(`${line} ${nextLine}`)
          if (combined) {
            ingredients.push(combined)
            i++
            continue
          }
        }
      }

      const parsed = parseIngredientLine(line)
      if (parsed) ingredients.push(parsed)
      continue
    }

    // Auto mode (no explicit "Zutaten" heading in pasted text): be strict!
    if (line.length > 75 && /[.!?]$/.test(line)) {
      if (!isLikelyNoiseLine(line)) {
        steps.push(line.replace(/^\d+[.)]\s*/, ''))
      }
    } else if (isStandaloneQuantityLine(line) && i + 1 < cleanedLines.length) {
      const combined = parseIngredientLine(`${line} ${cleanedLines[i + 1].text}`, {
        requireSignal: true,
      })
      if (combined) {
        ingredients.push(combined)
        i++
      }
    } else {
      const parsed = parseIngredientLine(line, { requireSignal: true })
      if (parsed) ingredients.push(parsed)
    }
  }

  // Deduplicate identical consecutive noise or exact duplicates
  const seenKeys = new Set<string>()
  const uniqueIngredients = ingredients.filter((ing) => {
    const sig = `${ing.name.toLowerCase()}|${ing.amount}|${ing.unit}`
    if (seenKeys.has(sig)) return false
    seenKeys.add(sig)
    return true
  })

  return {
    title,
    subtitle: 'Aus Text importiert — frei anpassbar',
    prepMinutes,
    defaultServings,
    ingredients: uniqueIngredients,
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

function collectInstructionSteps(rawInstructions: unknown, out: string[]): void {
  if (!rawInstructions) return
  if (typeof rawInstructions === 'string') {
    const parts = decodeHtmlEntities(rawInstructions.replace(/<[^>]+>/g, '\n'))
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 6)
    out.push(...parts)
    return
  }
  if (Array.isArray(rawInstructions)) {
    for (const entry of rawInstructions) {
      collectInstructionSteps(entry, out)
    }
    return
  }
  if (typeof rawInstructions === 'object') {
    const obj = rawInstructions as Record<string, unknown>
    if (typeof obj.text === 'string' && obj.text.trim()) {
      out.push(decodeHtmlEntities(obj.text.replace(/<[^>]+>/g, ' ')))
    } else if (Array.isArray(obj.itemListElement)) {
      collectInstructionSteps(obj.itemListElement, out)
    }
  }
}

export function extractRecipeFromJsonLd(html: string, url: string): ImportedRecipeDraft | null {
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
    if (
      type === 'Recipe' ||
      (typeof type === 'string' && type.endsWith('/Recipe')) ||
      (Array.isArray(type) && type.some((t) => t === 'Recipe' || String(t).endsWith('/Recipe')))
    ) {
      return obj
    }
    if (obj['@graph']) return findRecipeObject(obj['@graph'])
    if (obj.mainEntity) return findRecipeObject(obj.mainEntity)
    return null
  }

  while ((match = scriptRegex.exec(html)) !== null) {
    try {
      const parsed = JSON.parse(match[1].trim())
      const recipeObj = findRecipeObject(parsed)
      if (!recipeObj) continue

      const title = cleanRecipeTitle(decodeHtmlEntities(String(recipeObj.name ?? 'Importiertes Rezept')))
      const description = decodeHtmlEntities(
        String(recipeObj.description ?? 'Aus dem Internet importiert')
      ).slice(0, 95)
      const rawYield = Array.isArray(recipeObj.recipeYield)
        ? recipeObj.recipeYield[0]
        : recipeObj.recipeYield
      const yieldStr = String(rawYield ?? '4')
      const yieldNum = Number(yieldStr.match(/\d+/)?.[0] ?? 4)
      const sensibleServings = /stück|stueck|plätzchen|kekse/i.test(yieldStr) && yieldNum > 12
        ? 4
        : Math.max(1, Math.min(12, yieldNum))

      const prepMinutes = parseIsoDurationMinutes(
        String(recipeObj.totalTime ?? recipeObj.cookTime ?? recipeObj.prepTime ?? '')
      )
      const rawIngredients = Array.isArray(recipeObj.recipeIngredient)
        ? recipeObj.recipeIngredient.map(String)
        : []
      const ingredients = rawIngredients
        .map((line) => parseIngredientLine(line))
        .filter((x): x is IngredientSpec => Boolean(x))

      const steps: string[] = []
      collectInstructionSteps(recipeObj.recipeInstructions, steps)

      return {
        title,
        subtitle: description || 'Aus dem Internet importiert',
        prepMinutes,
        defaultServings: sensibleServings,
        ingredients,
        steps: steps.length > 0 ? steps : ['Zutaten nach Anleitung zubereiten.'],
        sourceUrl: url,
      }
    } catch {
      // Next script block
    }
  }
  return null
}

async function fetchWithTimeout(url: string, timeoutMs = 6500): Promise<Response> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    return await fetch(url, { signal: controller.signal })
  } finally {
    clearTimeout(timer)
  }
}

function htmlToReadableText(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, '\n')
    .replace(/<style[\s\S]*?<\/style>/gi, '\n')
    .replace(/<nav[\s\S]*?<\/nav>/gi, '\n')
    .replace(/<footer[\s\S]*?<\/footer>/gi, '\n')
    .replace(/<[^>]+>/g, '\n')
    .replace(/\n{2,}/g, '\n')
    .trim()
}

export type SocialRecipeSource = 'instagram' | 'tiktok' | 'youtube'

/**
 * Extracts and normalizes a URL even if the user pasted a full Instagram/TikTok share snippet
 * (e.g. "Schau dir dieses Reel an https://www.instagram.com/reel/ABC123/") or omitted "https://".
 */
export function normalizeRecipeUrl(raw: string): string {
  const trimmed = raw.trim()
  if (!trimmed) return ''
  const embedded = trimmed.match(/https?:\/\/[^\s<>"]+/)
  if (embedded) {
    return embedded[0].replace(/[),.;!?]+$/, '')
  }
  if (/^(?:www\.)?(?:instagram\.com|instagr\.am|tiktok\.com|vm\.tiktok\.com|youtu\.be|youtube\.com)\//i.test(trimmed)) {
    return `https://${trimmed.replace(/^\/+/, '')}`
  }
  return trimmed
}

/**
 * Detects whether a recipe URL points to Instagram, TikTok, or YouTube Shorts/Video.
 */
export function detectSocialRecipeSource(rawUrl?: string): SocialRecipeSource | null {
  if (!rawUrl) return null
  const normalized = normalizeRecipeUrl(rawUrl)
  if (!/^https?:\/\//i.test(normalized)) return null
  try {
    const host = new URL(normalized).hostname.toLowerCase().replace(/^www\./, '')
    if (host === 'instagram.com' || host.endsWith('.instagram.com') || host === 'instagr.am') {
      return 'instagram'
    }
    if (host === 'tiktok.com' || host.endsWith('.tiktok.com')) {
      return 'tiktok'
    }
    if (host === 'youtube.com' || host.endsWith('.youtube.com') || host === 'youtu.be') {
      return 'youtube'
    }
  } catch {
    return null
  }
  return null
}

/**
 * Parses a quick comma- or newline-separated ingredient list (e.g. "500g Gnocchi, 200g Frischkäse, Babyspinat")
 * into structured IngredientSpecs for fast Instagram recipe entry.
 */
export function parseQuickIngredientsInput(raw: string): IngredientSpec[] {
  const tokens = raw
    .split(/\r?\n|[,;]+/)
    .map((t) => t.trim())
    .filter(Boolean)

  const seen = new Set<string>()
  const out: IngredientSpec[] = []

  for (const token of tokens) {
    const cleanToken = token.replace(/^[-•*·\s]+/, '').trim()
    if (!cleanToken) continue

    const hasExplicitQty =
      /^(?:ca\.?\s+)?(?:\d|[½¼¾⅓⅔]|etwas\b|ein\s+wenig\b|ein\s+schuss\b|eine\s+prise\b)/i.test(
        cleanToken
      )

    if (hasExplicitQty) {
      const parsed = parseIngredientLine(cleanToken)
      if (parsed) {
        const sig = `${parsed.name.toLowerCase()}|${parsed.amount}|${parsed.unit}`
        if (!seen.has(sig)) {
          seen.add(sig)
          out.push(parsed)
        }
        continue
      }
    }

    if (cleanToken.length >= 2 && cleanToken.length <= 60) {
      const meta = inferItemMeta(cleanToken)
      const displayName =
        meta.catalog && isExactCatalogMatch(cleanToken, meta.catalog)
          ? meta.catalog.name
          : cleanToken.charAt(0).toUpperCase() + cleanToken.slice(1)
      const sig = `${displayName.toLowerCase()}|${meta.defaultAmount}|${meta.defaultUnit}`
      if (!seen.has(sig)) {
        seen.add(sig)
        out.push({
          name: displayName,
          amount: meta.defaultAmount,
          unit: meta.defaultUnit,
          category: meta.category,
        })
      }
    }
  }

  return out
}

export async function importRecipeFromUrl(
  url: string,
  options: { apiKey?: string; householdCode?: string } = {}
): Promise<ImportedRecipeDraft> {
  const cleanUrl = normalizeRecipeUrl(url)
  if (!/^https?:\/\//i.test(cleanUrl)) {
    throw new Error('Bitte gib eine gültige URL ein (beginnend mit https://).')
  }

  const socialSource = detectSocialRecipeSource(cleanUrl)
  if (socialSource === 'instagram' || socialSource === 'tiktok') {
    const label = socialSource === 'instagram' ? 'Instagram' : 'TikTok'
    throw new Error(
      `${label} blockiert das automatische Auslesen von Links. Nutze einfach den Tab „Instagram“ — dort speicherst du den klickbaren Link direkt oder wandelst ein Reel-Video / Screenshots mit KI um!`
    )
  }

  const apiKey = options.apiKey?.trim() || ''
  const householdCode = options.householdCode?.trim().toUpperCase() || ''
  let fallbackHtml = ''

  // 0. Optional Supabase Edge Function (server-side CORS-free reader if deployed on project)
  const sbCfg = getSupabaseConfig()
  if (sbCfg) {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 5000)
    try {
      const baseUrl = sbCfg.url.replace(/\/+$/, '')
      const payload: { url: string; code?: string } = { url: cleanUrl }
      if (householdCode.length >= 8) {
        payload.code = householdCode
      }
      const edgeRes = await fetch(`${baseUrl}/functions/v1/recipe-proxy`, {
        method: 'POST',
        signal: controller.signal,
        headers: {
          apikey: sbCfg.anonKey,
          Authorization: `Bearer ${sbCfg.anonKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      })
      if (edgeRes.ok) {
        const edgeJson = (await edgeRes.json()) as { html?: string }
        if (edgeJson.html && edgeJson.html.length > 200) {
          const extracted = extractRecipeFromJsonLd(edgeJson.html, cleanUrl)
          if (extracted && extracted.ingredients.length > 0) return extracted
          fallbackHtml = edgeJson.html
        }
      }
    } catch {
      // Seamless fallback to direct/public readers if Edge Function isn't deployed
    } finally {
      clearTimeout(timer)
    }
  }

  // 1. Direct browser fetch (works for CORS-enabled sites)
  try {
    const res = await fetchWithTimeout(cleanUrl, 4500)
    if (res.ok) {
      const html = await res.text()
      const extracted = extractRecipeFromJsonLd(html, cleanUrl)
      if (extracted && extracted.ingredients.length > 0) return extracted
      fallbackHtml = html
    }
  } catch {
    // Expected for CORS-restricted recipe sites — proceed to CORS-friendly readers
  }

  // 2. Public CORS-safe HTML proxies for Schema.org JSON-LD (Chefkoch, EatSmarter, food blogs, etc.)
  const htmlProxies = [
    `https://api.allorigins.win/raw?url=${encodeURIComponent(cleanUrl)}`,
    `https://api.codetabs.com/v1/proxy?quest=${encodeURIComponent(cleanUrl)}`,
  ]
  for (const proxyUrl of htmlProxies) {
    try {
      const res = await fetchWithTimeout(proxyUrl, 7000)
      if (res.ok) {
        const html = await res.text()
        const extracted = extractRecipeFromJsonLd(html, cleanUrl)
        if (extracted && extracted.ingredients.length > 0) return extracted
        if (!fallbackHtml && html.length > 500) fallbackHtml = html
      }
    } catch {
      // Try next proxy
    }
  }

  // 3. Clean Markdown reader (works even on JS-rendered pages, blogs, etc.)
  let pageText = ''
  try {
    const readerRes = await fetchWithTimeout(`https://r.jina.ai/${cleanUrl}`, 8500)
    if (readerRes.ok) {
      pageText = await readerRes.text()
    }
  } catch {
    // Fall back to stripped HTML if captured above
  }

  if (!pageText && fallbackHtml) {
    pageText = htmlToReadableText(fallbackHtml)
  }

  // 4. If user has Gemini API key configured, let Gemini extract the exact clean German recipe!
  if (apiKey && pageText.length >= 80) {
    try {
      const aiDraft = await extractRecipeWithGemini(apiKey, {
        text: pageText,
        sourceUrl: cleanUrl,
      })
      if (aiDraft.ingredients.length > 0) {
        return { ...aiDraft, usedAi: true }
      }
    } catch {
      // Fall through to strict local parser
    }
  }

  // 5. Strict local parser fallback
  if (pageText.length >= 40) {
    const draft = parseRecipeFromText(pageText)
    if (draft.ingredients.length >= 2 && draft.ingredients.length <= 40) {
      return { ...draft, sourceUrl: cleanUrl }
    }
  }

  throw new Error(
    apiKey
      ? 'Diese Website blockiert den Abruf komplett. Tipp: Mach einfach einen Screenshot vom Rezept und nutze „Foto / Screenshot“ oder kopiere den Text in „Text-Import“!'
      : 'Diese Seite blockiert den automatischen Abruf. Markiere einfach Zutaten + Zubereitung im Tab „Text-Import“ (oder aktiviere den kostenlosen Gemini-Key unter Haushalt → Admin).'
  )
}

export async function importRecipeFromTextSmart(
  rawText: string,
  apiKey?: string,
  sourceUrl?: string
): Promise<ImportedRecipeDraft> {
  const cleanKey = apiKey?.trim() || ''
  const cleanUrl = sourceUrl ? normalizeRecipeUrl(sourceUrl) : undefined
  if (cleanKey && rawText.trim().length >= 20) {
    try {
      const aiDraft = await extractRecipeWithGemini(cleanKey, {
        text: rawText,
        sourceUrl: cleanUrl,
      })
      if (aiDraft.ingredients.length > 0) {
        return { ...aiDraft, usedAi: true }
      }
    } catch {
      // Seamless fallback to instant local parser
    }
  }
  const parsed = parseRecipeFromText(rawText)
  return cleanUrl ? { ...parsed, sourceUrl: cleanUrl } : parsed
}

export async function importRecipeFromImage(
  imageDataUrl: string,
  apiKey: string,
  opts?: { sourceUrl?: string; captionText?: string }
): Promise<ImportedRecipeDraft> {
  const cleanKey = apiKey.trim()
  if (!cleanKey) {
    throw new Error(
      'Für den Foto-/Screenshot-Import bitte einmal den kostenlosen Google AI Studio API-Key unter Haushalt → Einrichtung & Admin eintragen.'
    )
  }
  const aiDraft = await extractRecipeWithGemini(cleanKey, {
    imageDataUrl,
    text: opts?.captionText,
    sourceUrl: opts?.sourceUrl ? normalizeRecipeUrl(opts.sourceUrl) : undefined,
  })
  return { ...aiDraft, usedAi: true }
}

export async function importRecipeFromImages(
  imageDataUrls: string[],
  apiKey: string,
  opts?: { sourceUrl?: string; captionText?: string }
): Promise<ImportedRecipeDraft> {
  const cleanKey = apiKey.trim()
  if (!cleanKey) {
    throw new Error(
      'Für die KI-Auswertung von Screenshots bitte einmal den kostenlosen Google AI Studio API-Key unter Haushalt → Einrichtung & Admin eintragen.'
    )
  }
  const aiDraft = await extractRecipeWithGemini(cleanKey, {
    imageDataUrls,
    text: opts?.captionText,
    sourceUrl: opts?.sourceUrl ? normalizeRecipeUrl(opts.sourceUrl) : undefined,
  })
  return { ...aiDraft, usedAi: true }
}

/**
 * Converts an uploaded Instagram Reel, TikTok clip, or phone screen recording into a structured
 * German recipe using Gemini Flash:
 * - Videos <= 12 MB are sent directly (Gemini hears spoken voiceover + sees all text overlays!)
 * - Larger videos (or if direct inline video fails) automatically extract 8 crisp keyframes on-device.
 */
export async function importRecipeFromVideo(
  file: File,
  apiKey: string,
  opts?: { sourceUrl?: string; captionText?: string }
): Promise<ImportedRecipeDraft> {
  const cleanKey = apiKey.trim()
  if (!cleanKey) {
    throw new Error(
      'Um ein Instagram-Video mit KI in ein Rezept umzuwandeln, hinterlege bitte einmal deinen kostenlosen Google AI Studio API-Key unter Haushalt → Einrichtung & Admin.'
    )
  }

  const cleanUrl = opts?.sourceUrl ? normalizeRecipeUrl(opts.sourceUrl) : undefined

  if (file.size <= MAX_INLINE_VIDEO_BYTES) {
    try {
      const videoDataUrl = await readFileAsDataUrl(file)
      const aiDraft = await extractRecipeWithGemini(cleanKey, {
        videoDataUrl,
        text: opts?.captionText,
        sourceUrl: cleanUrl,
      })
      return { ...aiDraft, usedAi: true }
    } catch (err) {
      // If auth failed, rethrow immediately; otherwise fall back cleanly to extracted keyframes
      if (err instanceof Error && /API-Key/i.test(err.message)) {
        throw err
      }
    }
  }

  const frames = await extractVideoKeyframes(file, 8, 768)
  if (frames.length === 0) {
    throw new Error('Aus dem Video konnten keine Einzelbilder gelesen werden.')
  }
  const aiDraft = await extractRecipeWithGemini(cleanKey, {
    imageDataUrls: frames,
    text: opts?.captionText,
    sourceUrl: cleanUrl,
  })
  return { ...aiDraft, usedAi: true }
}
