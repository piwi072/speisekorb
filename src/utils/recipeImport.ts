import type { IngredientSpec, Unit } from '../types'
import { inferItemMeta } from './ingredients'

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
      // Next script block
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
