import type { BudgetTier, CategoryId, IngredientSpec, Unit } from '../types'
import { inferItemMeta, isExactCatalogMatch } from './ingredients'
import type { ImportedRecipeDraft } from './recipeImport'

export const GEMINI_MODELS = [
  'gemini-3.8-flash',
  'gemini-3.7-flash',
  'gemini-3.6-flash',
  'gemini-3.5-flash-lite',
  'gemini-3.1-flash-lite',
  'gemini-2.5-flash',
] as const

const STORAGE_GEMINI_MODEL_KEY = 'speisekorb_gemini_model_v1'

function loadCachedGeminiModel(): string | null {
  try {
    const saved = localStorage.getItem(STORAGE_GEMINI_MODEL_KEY)?.trim()
    return saved || null
  } catch {
    return null
  }
}

function saveCachedGeminiModel(model: string | null): void {
  try {
    if (model) localStorage.setItem(STORAGE_GEMINI_MODEL_KEY, model)
    else localStorage.removeItem(STORAGE_GEMINI_MODEL_KEY)
  } catch {
    // ignore
  }
}

let lastWorkingModel: string | null = loadCachedGeminiModel()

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

function parseGeminiJson<T>(raw: string): T {
  const cleaned = stripJsonFence(raw)
  try {
    return JSON.parse(cleaned) as T
  } catch {
    // Fallback: extract outermost JSON object or array if model wrapped JSON in prose
    const objStart = cleaned.indexOf('{')
    const arrStart = cleaned.indexOf('[')
    const isArrayFirst = arrStart !== -1 && (objStart === -1 || arrStart < objStart)
    const start = isArrayFirst ? arrStart : objStart
    const end = isArrayFirst ? cleaned.lastIndexOf(']') : cleaned.lastIndexOf('}')
    if (start !== -1 && end > start) {
      try {
        return JSON.parse(cleaned.slice(start, end + 1)) as T
      } catch {
        // Fall through to clean localized error
      }
    }
    throw new Error('Antwort der KI war kein gültiges JSON.')
  }
}

function isInvalidApiKeyError(status: number, errStatus: string, apiMsg: string): boolean {
  if (status === 401 || errStatus === 'UNAUTHENTICATED') return true
  return /api[_ ]?key.*(invalid|not valid|expired|missing|not found)|API_KEY_INVALID|invalid api key/i.test(
    apiMsg
  )
}

async function discoverFlashModels(cleanKey: string, alreadyTried: Set<string>): Promise<string[]> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 10_000)
  try {
    const res = await fetch('https://generativelanguage.googleapis.com/v1beta/models', {
      method: 'GET',
      signal: controller.signal,
      headers: { 'x-goog-api-key': cleanKey },
    })
    if (!res.ok) return []

    const json = (await res.json()) as {
      models?: Array<{ name?: string; supportedGenerationMethods?: string[] }>
    }
    const candidates = (json.models ?? [])
      .filter((m) => (m.supportedGenerationMethods ?? []).includes('generateContent'))
      .map((m) => (m.name ?? '').replace(/^models\//, ''))
      .filter(
        (id) =>
          /^gemini-/i.test(id) &&
          /flash/i.test(id) &&
          !/(tts|image|live|audio|embedding|robotics|computer-use)/i.test(id) &&
          !alreadyTried.has(id)
      )
      .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))

    return candidates.slice(0, 4)
  } catch {
    return []
  } finally {
    clearTimeout(timer)
  }
}

async function requestGeminiModel<T>(
  cleanKey: string,
  model: string,
  parts: GeminiPart[],
  timeoutMs = 30_000
): Promise<{ ok: true; data: T } | { ok: false; fatalAuth: boolean; error: string }> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)

  try {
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

    if (!res.ok) {
      let apiMsg = ''
      let errStatus = ''
      try {
        const errJson = (await res.json()) as {
          error?: { message?: string; status?: string }
        }
        apiMsg = errJson.error?.message ?? ''
        errStatus = errJson.error?.status ?? ''
      } catch {
        // ignore body parse error
      }

      if (isInvalidApiKeyError(res.status, errStatus, apiMsg)) {
        return {
          ok: false,
          fatalAuth: true,
          error:
            'Der Gemini API-Key wurde abgelehnt — prüfe den Key unter Haushalt → Admin (Google AI Studio).',
        }
      }

      const readable =
        res.status === 429 && !/limit:\s*0/i.test(apiMsg)
          ? 'Kostenloses Minuten-Limit kurz erreicht — warte 10 Sekunden und probiere es erneut.'
          : apiMsg || `HTTP ${res.status}`
      return { ok: false, fatalAuth: false, error: readable }
    }

    const json = (await res.json()) as {
      candidates?: Array<{
        content?: { parts?: Array<{ text?: string; thought?: boolean }> }
      }>
    }
    const responseParts = json.candidates?.[0]?.content?.parts ?? []
    const answerPart =
      responseParts.find((p) => typeof p.text === 'string' && !p.thought) ??
      responseParts.find((p) => typeof p.text === 'string')
    const rawText = answerPart?.text ?? ''
    if (!rawText) {
      return { ok: false, fatalAuth: false, error: 'Leere Antwort von Gemini.' }
    }

    const parsed = parseGeminiJson<T>(rawText)
    return { ok: true, data: parsed }
  } catch (err) {
    return {
      ok: false,
      fatalAuth: false,
      error: err instanceof Error ? err.message : 'Verbindungsfehler zu Gemini.',
    }
  } finally {
    clearTimeout(timer)
  }
}

export async function callGeminiJson<T>(
  apiKey: string,
  parts: GeminiPart[],
  options?: { timeoutMs?: number }
): Promise<{ data: T; model: string }> {
  const cleanKey = apiKey.trim()
  if (!cleanKey) {
    throw new Error('Kein Gemini API-Key hinterlegt.')
  }
  const timeoutMs = options?.timeoutMs ?? 30_000

  const orderedModels: string[] = lastWorkingModel
    ? [lastWorkingModel, ...GEMINI_MODELS.filter((m) => m !== lastWorkingModel)]
    : [...GEMINI_MODELS]

  const tried = new Set<string>()
  let lastError = 'KI-Anfrage fehlgeschlagen.'

  for (const model of orderedModels) {
    tried.add(model)
    const attempt = await requestGeminiModel<T>(cleanKey, model, parts, timeoutMs)
    if (attempt.ok) {
      lastWorkingModel = model
      saveCachedGeminiModel(model)
      return { data: attempt.data, model }
    }
    if (attempt.fatalAuth) {
      throw new Error(attempt.error)
    }
    lastError = attempt.error
  }

  // Dynamic fallback: query available Flash models on the user's API key so future Gemini releases work automatically
  const discovered = await discoverFlashModels(cleanKey, tried)
  for (const model of discovered) {
    const attempt = await requestGeminiModel<T>(cleanKey, model, parts, timeoutMs)
    if (attempt.ok) {
      lastWorkingModel = model
      saveCachedGeminiModel(model)
      return { data: attempt.data, model }
    }
    if (attempt.fatalAuth) {
      throw new Error(attempt.error)
    }
    lastError = attempt.error
  }

  throw new Error(`KI-Anfrage fehlgeschlagen (${lastError}).`)
}

export async function testGeminiApiKey(apiKey: string): Promise<{ ok: true; model: string }> {
  lastWorkingModel = null
  saveCachedGeminiModel(null)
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
  nutritionLabels?: unknown
  nutrition?: unknown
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
  const tier: BudgetTier = raw.tier === 'basic' ? 'basic' : 'normal'

  const allowedTags = new Set([
    'Vegetarisch',
    'Schnell',
    'Pasta',
    'Reis',
    'Ofengericht',
    'Pfanne',
    'Suppe',
    'Salat',
    'Fleisch',
    'Fisch',
    'Frühstück',
    'Süß',
    'Mealprep',
    'Griechisch',
  ])
  const rawTagList = Array.isArray(raw.tags) ? raw.tags.map(String) : []
  const tags = Array.from(new Set(rawTagList.filter((t) => allowedTags.has(t))))

  const allowedNutritionLabels = new Set([
    'Proteinreich',
    'Sättigend',
    'Leicht',
    'Ballaststoffreich',
  ])
  const rawLabels = Array.isArray(raw.nutritionLabels) ? raw.nutritionLabels.map(String) : []
  if (rawTagList.includes('Proteinreich') && !rawLabels.includes('Proteinreich')) {
    rawLabels.push('Proteinreich')
  }
  const nutritionLabels = Array.from(
    new Set(rawLabels.filter((l) => allowedNutritionLabels.has(l)))
  ) as ImportedRecipeDraft['nutritionLabels']

  const rawNut =
    raw.nutrition && typeof raw.nutrition === 'object'
      ? (raw.nutrition as Record<string, unknown>)
      : null
  const nutKcal = rawNut ? Math.round(Number(rawNut.kcal) || 0) : 0
  const nutProt = rawNut ? Math.round(Number(rawNut.protein) || 0) : 0
  const nutCarbs = rawNut ? Math.round(Number(rawNut.carbs) || 0) : 0
  const nutFat = rawNut ? Math.round(Number(rawNut.fat) || 0) : 0
  const hasExactNut = nutKcal > 0 || nutProt > 0 || nutCarbs > 0 || nutFat > 0
  const nutrition = hasExactNut
    ? {
        ...(nutKcal > 0 ? { kcal: Math.min(3000, nutKcal) } : {}),
        ...(nutProt > 0 ? { protein: Math.min(180, nutProt) } : {}),
        ...(nutCarbs > 0 ? { carbs: Math.min(400, nutCarbs) } : {}),
        ...(nutFat > 0 ? { fat: Math.min(200, nutFat) } : {}),
      }
    : undefined

  const rawProt = Math.max(0, Math.min(150, Math.round(Number(raw.proteinGrams) || 0)))
  const proteinGrams =
    nutrition?.protein ??
    (rawProt > 0 ? rawProt : nutritionLabels?.includes('Proteinreich') ? 30 : 0)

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
    nutritionLabels: nutritionLabels && nutritionLabels.length > 0 ? nutritionLabels : undefined,
    nutrition,
    tier,
    tags,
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
  "tier": "basic" oder "normal",
  "tags": ["nur passende Essens-Tags aus: Vegetarisch, Schnell, Pasta, Reis, Ofengericht, Pfanne, Suppe, Salat, Fleisch, Fisch, Frühstück, Süß, Mealprep"],
  "nutritionLabels": ["optional passende aus: Proteinreich, Sättigend, Leicht, Ballaststoffreich"],
  "nutrition": { "kcal": 520, "protein": 28, "carbs": 55, "fat": 16 },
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
- Verwende NIEMALS nichtssagende Tags wie "Klassiker" oder "Familie". Nutze nur Tags, die das Essen beschreiben.
- Gib "nutrition" NUR an, wenn im Rezept Nährwerte stehen (sonst weglassen, nichts erfinden).
- Zwischenüberschriften wie "Für den Teig:" oder "Für die Füllung:" sind KEINE Zutaten!
- Wenn ein Backrezept "40 Stück" angibt, setze defaultServings auf 4.
- Gib realistische deutsche Einkaufs-Zutaten zurück (z. B. Vanillezucker nicht zu Zucker umbenennen).`

function dataUrlToInlinePart(dataUrl: string, fallbackMime: string): GeminiPart {
  const base64 = dataUrl.split(',')[1]
  if (!base64) throw new Error('Ungültiges Medienformat.')
  const mimeMatch = dataUrl.match(/^data:([^;]+);base64,/)
  const mimeType = mimeMatch?.[1] ?? fallbackMime
  return { inline_data: { mime_type: mimeType, data: base64 } }
}

export async function extractRecipeWithGemini(
  apiKey: string,
  input: {
    text?: string
    sourceUrl?: string
    imageDataUrl?: string
    imageDataUrls?: string[]
    videoDataUrl?: string
  }
): Promise<ImportedRecipeDraft> {
  const isVideoOrMultiFrame = Boolean(
    input.videoDataUrl || (input.imageDataUrls && input.imageDataUrls.length > 1)
  )
  const parts: GeminiPart[] = [
    {
      text: isVideoOrMultiFrame
        ? `${RECIPE_EXTRACTION_PROMPT}\n\nZusatz für Koch-Videos / Instagram-Reels / mehrere Screenshots:\n- Nutze sowohl gesprochene Sprache (Audio), Text-Einblendungen im Video als auch sichtbare Zutaten im Bild.\n- Wenn Mengen nicht exakt genannt werden, schätze realistische Standard-Mengen für deutsche Supermarkt-Einkäufe (z. B. 400 g Nudeln, 200 ml Sahne, 1 Zwiebel) statt Zutaten wegzulassen.`
        : RECIPE_EXTRACTION_PROMPT,
    },
  ]

  if (input.text?.trim()) {
    // Trim very long scraped webpages to keep token usage small & fast
    const trimmed = input.text.trim().slice(0, 14_000)
    parts.push({ text: `Rezept-Quelle / Beschreibung:\n${trimmed}` })
  }

  if (input.videoDataUrl) {
    parts.push(dataUrlToInlinePart(input.videoDataUrl, 'video/mp4'))
  }

  if (input.imageDataUrl) {
    parts.push(dataUrlToInlinePart(input.imageDataUrl, 'image/jpeg'))
  }

  if (input.imageDataUrls && input.imageDataUrls.length > 0) {
    for (const imgUrl of input.imageDataUrls.slice(0, 10)) {
      parts.push(dataUrlToInlinePart(imgUrl, 'image/jpeg'))
    }
  }

  const { data } = await callGeminiJson<RawGeminiRecipe>(apiKey, parts, {
    timeoutMs: isVideoOrMultiFrame ? 65_000 : 35_000,
  })
  const draft = sanitizeGeminiRecipe(data, input.sourceUrl)
  if (draft.ingredients.length === 0) {
    throw new Error('Die KI konnte in dieser Quelle keine eindeutigen Zutaten erkennen.')
  }
  return draft
}
