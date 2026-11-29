import type { BudgetTier, CategoryId, IngredientSpec, Unit } from '../types'
import { inferItemMeta, isExactCatalogMatch } from './ingredients'
import type { ImportedRecipeDraft } from './recipeImport'

export const GEMINI_MODELS = [
  'gemini-2.5-flash',
  'gemini-2.0-flash',
  'gemini-2.5-flash-lite',
] as const

export type GeminiPart =
  | { text: string }
  | { inline_data: { mime_type: string; data: string } }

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

function stripJsonFence(raw: string): string {
  return raw
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim()
}

export async function callGeminiJson<T>(
  apiKey: string,
  parts: GeminiPart[]
): Promise<{ data: T; model: string }> {
  const cleanKey = apiKey.trim()
  if (!cleanKey) {
    throw new Error('Kein Gemini API-Key hinterlegt.')
  }

  let lastError = 'KI-Anfrage fehlgeschlagen.'

  for (const model of GEMINI_MODELS) {
    try {
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), 22_000)

      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
        {
          method: 'POST',
          signal: controller.signal,
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': cleanKey,
          },
          body: JSON.stringify({
            contents: [{ parts }],
            generationConfig: {
              temperature: 0.15,
              responseMimeType: 'application/json',
            },
          }),
        }
      )
      clearTimeout(timer)

      if (!res.ok) {
        let apiMsg = ''
        try {
          const errJson = (await res.json()) as { error?: { message?: string } }
          apiMsg = errJson.error?.message ?? ''
        } catch {
          // ignore body parse error
        }

        if (res.status === 400 || res.status === 401 || res.status === 403) {
          if (/api key|permission|unauth|invalid/i.test(apiMsg)) {
            throw new Error(
              'Der Gemini API-Key wurde abgelehnt — prüfe den Key unter Haushalt → Admin (Google AI Studio).'
            )
          }
        }
        // Try next model on 404 (model retired) or 429 (model rate limit) or 5xx
        lastError =
          res.status === 429
            ? 'Kostenloses Minuten-Limit kurz erreicht — warte 10 Sekunden und probiere es erneut.'
            : apiMsg || `HTTP ${res.status}`
        continue
      }

      const json = (await res.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>
      }
      const rawText = json.candidates?.[0]?.content?.parts?.[0]?.text ?? ''
      if (!rawText) {
        lastError = 'Leere Antwort von Gemini.'
        continue
      }

      const cleaned = stripJsonFence(rawText)
      const parsed = JSON.parse(cleaned) as T
      return { data: parsed, model }
    } catch (err) {
      if (err instanceof Error && err.message.includes('API-Key wurde abgelehnt')) {
        throw err
      }
      lastError = err instanceof Error ? err.message : 'Verbindungsfehler zu Gemini.'
    }
  }

  throw new Error(`KI-Anfrage fehlgeschlagen (${lastError}).`)
}

export async function testGeminiApiKey(apiKey: string): Promise<{ ok: true; model: string }> {
  const { model } = await callGeminiJson<{ ok: boolean }>(apiKey, [
    { text: 'Antworte exakt mit diesem JSON: {"ok": true}' },
  ])
  return { ok: true, model }
}

interface RawGeminiRecipe {
  title?: unknown
  subtitle?: unknown
  prepMinutes?: unknown
  defaultServings?: unknown
  proteinGrams?: unknown
  tier?: unknown
  tags?: unknown
  ingredients?: unknown
  steps?: unknown
}

function normalizeUnit(raw: unknown): Unit {
  const s = String(raw ?? '').trim()
  if (VALID_UNITS.has(s as Unit)) return s as Unit
  const lower = s.toLowerCase()
  if (lower.startsWith('pck') || lower.startsWith('pack') || lower.startsWith('päck')) return 'Pack.'
  if (lower.startsWith('dos')) return 'Dose'
  if (lower.startsWith('bech')) return 'Becher'
  if (lower.startsWith('bun')) return 'Bund'
  if (lower.startsWith('scheib')) return 'Scheiben'
  if (lower.startsWith('pris') || lower.startsWith('msp')) return 'Prise'
  if (lower === 'el' || lower.includes('essl')) return 'EL'
  if (lower === 'tl' || lower.includes('teel')) return 'TL'
  if (lower === 'kg' || lower.includes('kilo')) return 'kg'
  if (lower === 'g' || lower.includes('gramm')) return 'g'
  if (lower === 'ml') return 'ml'
  if (lower === 'l' || lower.includes('liter')) return 'l'
  return 'Stk'
}

export function sanitizeGeminiRecipe(
  raw: RawGeminiRecipe,
  sourceUrl?: string
): ImportedRecipeDraft {
  const title = String(raw.title ?? '').trim() || 'Importiertes Gericht'
  const subtitle =
    String(raw.subtitle ?? '').trim().slice(0, 95) || 'Mit KI ausgelesen — frei anpassbar'
  const prepMinutes = Math.max(5, Math.min(240, Math.round(Number(raw.prepMinutes) || 25)))
  const defaultServings = Math.max(1, Math.min(12, Math.round(Number(raw.defaultServings) || 4)))
  const proteinGrams = Math.max(0, Math.min(120, Math.round(Number(raw.proteinGrams) || 20)))
  const tier: BudgetTier = raw.tier === 'basic' ? 'basic' : 'normal'

  const allowedTags = new Set([
    'Klassiker',
    'Schnell',
    'Proteinreich',
    'Basic',
    'Vegetarisch',
    'Familie',
    'Frühstück',
    'Mealprep',
  ])
  const tags = Array.isArray(raw.tags)
    ? raw.tags.map(String).filter((t) => allowedTags.has(t))
    : []

  const ingredients: IngredientSpec[] = []
  if (Array.isArray(raw.ingredients)) {
    for (const entry of raw.ingredients) {
      if (!entry || typeof entry !== 'object') continue
      const o = entry as Record<string, unknown>
      const rawName = String(o.name ?? '').trim()
      if (!rawName || rawName.length < 2) continue
      const meta = inferItemMeta(rawName)
      const displayName =
        meta.catalog && isExactCatalogMatch(rawName, meta.catalog)
          ? meta.catalog.name
          : rawName.charAt(0).toUpperCase() + rawName.slice(1)

      const rawCat = String(o.category ?? '').trim() as CategoryId
      const category: CategoryId = VALID_CATEGORIES.has(rawCat) ? rawCat : meta.category
      const amountNum = Number(String(o.amount ?? '1').replace(',', '.'))
      const amount = Number.isFinite(amountNum) && amountNum > 0 ? Math.round(amountNum * 100) / 100 : 1
      const unit = normalizeUnit(o.unit)
      const note = typeof o.note === 'string' && o.note.trim() ? o.note.trim() : undefined

      ingredients.push({ name: displayName, amount, unit, category, note })
    }
  }

  const steps = Array.isArray(raw.steps)
    ? raw.steps.map((s) => String(s).trim()).filter((s) => s.length >= 4)
    : []

  return {
    title,
    subtitle,
    prepMinutes,
    defaultServings,
    proteinGrams,
    tier,
    tags: tags.length > 0 ? tags : ['Familie'],
    ingredients,
    steps: steps.length > 0 ? steps : ['Zutaten vorbereiten und nach Geschmack zubereiten.'],
    sourceUrl,
  }
}

const RECIPE_EXTRACTION_PROMPT = `Du bist ein präziser deutscher Rezept-Parser für eine Familien-Einkaufs-App.
Extrahiere GENAU EIN Rezept aus dem gegebenen Text oder Bild und ignoriere komplett Werbung, Navigation, Kommentare, Bewertungen und andere Rezepte.
Antworte AUSSCHLIESSLICH als JSON-Objekt mit diesem Schema (auf Deutsch, ggf. aus Englisch übersetzen):
{
  "title": "Kurzer Gerichtname (ohne '| Chefkoch' oder Autor)",
  "subtitle": "Kurze leckere Beschreibung max. 80 Zeichen",
  "prepMinutes": 25,
  "defaultServings": 4,
  "proteinGrams": 24,
  "tier": "basic" oder "normal",
  "tags": ["aus: Klassiker, Schnell, Proteinreich, Basic, Vegetarisch, Familie, Frühstück, Mealprep"],
  "ingredients": [
    {
      "name": "Sauberer Zutatname auf Deutsch (z. B. Mehl, Butter, Vanillezucker)",
      "amount": 250,
      "unit": "genau eine aus: g, kg, ml, l, Stk, EL, TL, Pack., Dose, Bund, Becher, Scheiben, Prise",
      "category": "genau eine aus: produce, bakery, dairy, meat, pantry, canned, spices, frozen, drinks, household",
      "note": "optionaler kurzer Hinweis z. B. weich, gewürfelt"
    }
  ],
  "steps": ["Kurzer klarer Schritt 1", "Schritt 2"]
}
Regeln:
- Zwischenüberschriften wie "Für den Teig:" oder "Für die Füllung:" sind KEINE Zutaten!
- Wenn ein Backrezept "40 Stück" angibt, setze defaultServings auf 4.
- Gib realistische deutsche Einkaufs-Zutaten zurück (z. B. Vanillezucker nicht zu Zucker umbenennen).`

export async function extractRecipeWithGemini(
  apiKey: string,
  input: { text?: string; sourceUrl?: string; imageDataUrl?: string }
): Promise<ImportedRecipeDraft> {
  const parts: GeminiPart[] = [{ text: RECIPE_EXTRACTION_PROMPT }]

  if (input.text) {
    // Trim very long scraped webpages to keep token usage small & fast
    const trimmed = input.text.slice(0, 14_000)
    parts.push({ text: `Rezept-Quelle:\n${trimmed}` })
  }

  if (input.imageDataUrl) {
    const base64 = input.imageDataUrl.split(',')[1]
    if (!base64) throw new Error('Ungültiges Bildformat.')
    const mimeMatch = input.imageDataUrl.match(/^data:([^;]+);base64,/)
    const mimeType = mimeMatch?.[1] ?? 'image/jpeg'
    parts.push({ inline_data: { mime_type: mimeType, data: base64 } })
  }

  const { data } = await callGeminiJson<RawGeminiRecipe>(apiKey, parts)
  const draft = sanitizeGeminiRecipe(data, input.sourceUrl)
  if (draft.ingredients.length === 0) {
    throw new Error('Die KI konnte auf dieser Seite/diesem Bild keine eindeutigen Zutaten erkennen.')
  }
  return draft
}
