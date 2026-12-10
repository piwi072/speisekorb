// Supabase Edge Function: household-voice (Free Tier, 0 €)
// Ermöglicht Sprachsteuerung per Google Assistant / Android Routinen (HTTP Shortcuts, MacroDroid, Tasker)
// sowie Apple Siri Kurzbefehlen:
//   - Artikel per Sprache im Hintergrund auf die Einkaufsliste setzen (action=add)
//   - Offene Einkaufsliste als vorlesbaren deutschen Text auslesen (action=read)
//
// Einmalige Einrichtung:
//   supabase functions deploy household-voice --no-verify-jwt

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-household-code',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
}

interface StoredShoppingItem {
  id: string
  name: string
  normalizedKey: string
  amount: number
  unit: string
  displayAmount?: string
  specification?: string
  category: string
  store: string
  icon: string
  checked: boolean
  sourceType: string
  sourceRecipes: string[]
  isManual: boolean
  addedBy?: string
  listId?: string
  updatedAt?: string
  deletedAt?: string
}

interface HouseholdStatePayload {
  shoppingItems?: StoredShoppingItem[]
  dismissedAutoKeys?: string[]
  pantry?: {
    dryStapleKeys?: string[]
    fridgeKeys?: string[]
    itemTimestamps?: Record<string, string>
    updatedAt?: string
  }
  updatedAt?: string
  [key: string]: unknown
}

function respond(
  payload: Record<string, unknown>,
  speechText: string,
  format: string,
  status = 200
): Response {
  if (format === 'text') {
    return new Response(speechText, {
      status,
      headers: { ...corsHeaders, 'Content-Type': 'text/plain; charset=utf-8' },
    })
  }
  return new Response(JSON.stringify({ ...payload, speechText }), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json; charset=utf-8' },
  })
}

function normalizeKey(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

function inferCategoryAndIcon(name: string): { category: string; store: string; icon: string } {
  const n = name.toLowerCase()
  if (/küchenrolle|küchentüch|serviett|backpapier|alufolie|frischhaltefolie/.test(n)) {
    return { category: 'household', store: 'supermarket', icon: '🧻' }
  }
  if (/klopapier|toilettenpapier|spülmittel|waschmittel|zahnpasta|shampoo|duschgel|seife|müllbeutel|windel|taschentücher|\bdeo\b|sprühdeo/.test(n)) {
    return { category: 'household', store: 'drogerie', icon: '🧴' }
  }
  if (/milch|butter|käse|joghurt|quark|skyr|sahne|eier?|feta|frischkäse|mozzarella/.test(n)) {
    return { category: 'dairy', store: 'supermarket', icon: '🧀' }
  }
  if (/brot|brötchen|baguette|toast|fladenbrot|croissant/.test(n)) {
    return { category: 'bakery', store: 'bakery', icon: '🥖' }
  }
  if (/apfel|äpfel|banane|tomate|gurke|paprika|zwiebel|kartoffel|salat|zitrone|knoblauch|möhre|karotte|erdbeer|traube|avocado|brokkoli|zucchini|pilz|champignon|aubergine|dill|petersilie/.test(n)) {
    return { category: 'produce', store: 'supermarket', icon: '🥬' }
  }
  if (/hack|hähnchen|fleisch|wurst|schinken|lachs|fisch|schnitzel|tofu|gyros/.test(n)) {
    return { category: 'meat', store: 'supermarket', icon: '🥩' }
  }
  if (/wasser|saft|cola|bier|wein|sprudel|limo|tee/.test(n)) {
    return { category: 'drinks', store: 'supermarket', icon: '🧃' }
  }
  if (/tiefkühl|tk-|pommes|eis\b/.test(n)) {
    return { category: 'frozen', store: 'supermarket', icon: '❄️' }
  }
  if (/salz|pfeffer|öl|essig|oregano|paprikapulver|gewürz|senf|ketchup|brühe/.test(n)) {
    return { category: 'spices', store: 'supermarket', icon: '🫒' }
  }
  if (/dose|tomatenmark|mais|oliven|kichererbsen|bohnen|pesto|peperoni/.test(n)) {
    return { category: 'canned', store: 'supermarket', icon: '🥫' }
  }
  return { category: 'pantry', store: 'supermarket', icon: '🛒' }
}

function parseSpokenItems(rawText: string): Array<{ name: string; amount: number; unit: string }> {
  const cleaned = rawText
    .trim()
    .replace(/^(?:hey\s+google[,\s]*|ok\s+google[,\s]*|setze?\s+|füge?\s+|packe?\s+|schreib(?:e)?\s+)/i, '')
    .replace(/\s+(?:auf\s+(?:die|meine)\s+(?:einkaufsliste|liste)|hinzu|bitte)\s*$/gi, '')
    .trim()

  if (!cleaned) return []

  const chunks = cleaned
    .split(/(?:[,;\n]+|\s+(?:und|sowie)\s+)/i)
    .map((c) => c.trim())
    .filter(Boolean)

  const unitMap: Record<string, string> = {
    g: 'g',
    gramm: 'g',
    kg: 'kg',
    kilo: 'kg',
    kilogramm: 'kg',
    ml: 'ml',
    milliliter: 'ml',
    l: 'l',
    liter: 'l',
    stk: 'Stk',
    stück: 'Stk',
    stueck: 'Stk',
    pack: 'Pack.',
    packung: 'Pack.',
    packungen: 'Pack.',
    pck: 'Pack.',
    dose: 'Dose',
    dosen: 'Dose',
    becher: 'Becher',
    bund: 'Bund',
    flasche: 'Stk',
    flaschen: 'Stk',
  }

  const numberWords: Record<string, number> = {
    ein: 1,
    eine: 1,
    einen: 1,
    zwei: 2,
    drei: 3,
    vier: 4,
    fünf: 5,
    sechs: 6,
    sieben: 7,
    acht: 8,
    neun: 9,
    zehn: 10,
  }

  const parsed: Array<{ name: string; amount: number; unit: string }> = []

  for (let chunk of chunks) {
    chunk = chunk.replace(/^(?:noch|bitte)\s+/i, '').trim()
    if (!chunk) continue

    // Match numeric or German number-word prefix + optional unit
    const m = chunk.match(
      /^(\d+(?:[.,]\d+)?|ein(?:e|en)?|zwei|drei|vier|fünf|sechs|sieben|acht|neun|zehn)\s*(?:x\s*)?(gramm|g|kilogramm|kilo|kg|milliliter|ml|liter|l|stück|stueck|stk\.?|packungen?|pack\.?|pck\.?|dosen?|becher|bund|flaschen?)?\s+(.+)$/i
    )

    let amount = 1
    let unit = 'Stk'
    let name = chunk

    if (m) {
      const rawNum = m[1].toLowerCase()
      const numVal = numberWords[rawNum] ?? Number(rawNum.replace(',', '.'))
      if (Number.isFinite(numVal) && numVal > 0) {
        amount = numVal
      }
      if (m[2]) {
        const cleanUnit = m[2].toLowerCase().replace(/\.$/, '')
        unit = unitMap[cleanUnit] ?? 'Stk'
      }
      name = m[3].trim()
    }

    if (!name) continue
    name = name.charAt(0).toUpperCase() + name.slice(1)
    parsed.push({ name, amount, unit })
  }

  return parsed
}

function formatSpokenItem(item: StoredShoppingItem): string {
  const name = (item.name || '').trim()
  const spec = item.specification?.trim()
  const baseName = spec ? `${name}, ${spec}` : name
  const amt = Number(item.amount) || 0
  if (!amt || (amt === 1 && item.unit === 'Stk')) return baseName

  const unitLabel =
    item.unit === 'g'
      ? 'Gramm'
      : item.unit === 'kg'
        ? 'Kilo'
        : item.unit === 'ml'
          ? 'Milliliter'
          : item.unit === 'l'
            ? 'Liter'
            : item.unit === 'Pack.'
              ? amt === 1
                ? 'Packung'
                : 'Packungen'
              : item.unit === 'Dose'
                ? amt === 1
                  ? 'Dose'
                  : 'Dosen'
                : item.unit === 'Stk'
                  ? 'Stück'
                  : item.unit || 'Stück'

  return `${amt} ${unitLabel} ${baseName}`
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  let format = 'json'
  try {
    const url = new URL(req.url)
    format = (url.searchParams.get('format') || 'json').toLowerCase()

    const supabaseUrl = Deno.env.get('SUPABASE_URL')
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
    if (!supabaseUrl || !serviceRoleKey) {
      return respond(
        { ok: false, reason: 'Supabase Konfiguration fehlt.' },
        'Speisekorb Server-Konfiguration fehlt.',
        format,
        500
      )
    }

    let code = req.headers.get('x-household-code') || url.searchParams.get('code') || ''
    let action = (url.searchParams.get('action') || '').toLowerCase()
    let text = url.searchParams.get('text') || url.searchParams.get('item') || ''
    let actor = url.searchParams.get('actor') || 'Sprachassistent'

    if (req.method === 'POST') {
      try {
        const body = (await req.json()) as Record<string, unknown>
        if (typeof body.code === 'string') code = body.code
        if (typeof body.action === 'string') action = body.action.toLowerCase()
        if (typeof body.text === 'string') text = body.text
        if (typeof body.item === 'string' && !text) text = body.item
        if (typeof body.format === 'string') format = body.format.toLowerCase()
        if (typeof body.actor === 'string') actor = body.actor
      } catch {
        // Ignore empty/non-JSON POST body; fall back to query params
      }
    }

    const cleanCode = code.trim().toUpperCase()
    if (cleanCode.length < 8 || cleanCode.length > 32) {
      return respond(
        { ok: false, reason: 'Ungültiger Haushalts-Code.' },
        'Ungültiger Haushalts-Code für Speisekorb.',
        format,
        400
      )
    }

    const resolvedAction = action || (text.trim() ? 'add' : 'read')

    const admin = createClient(supabaseUrl, serviceRoleKey)
    const { data: row, error: fetchErr } = await admin
      .from('households')
      .select('code, data, updated_at')
      .eq('code', cleanCode)
      .maybeSingle()

    if (fetchErr || !row || !row.data || typeof row.data !== 'object') {
      return respond(
        { ok: false, reason: 'Haushalt nicht gefunden.' },
        'Dieser Speisekorb-Haushalt wurde nicht gefunden.',
        format,
        404
      )
    }

    const state = row.data as HouseholdStatePayload
    const items: StoredShoppingItem[] = Array.isArray(state.shoppingItems)
      ? [...state.shoppingItems]
      : []

    if (resolvedAction === 'read') {
      const openItems = items.filter((i) => !i.checked && !i.deletedAt && !i.listId)
      if (openItems.length === 0) {
        return respond(
          { ok: true, count: 0, items: [] },
          'Deine Speisekorb Einkaufsliste ist leer. Alles erledigt!',
          format
        )
      }

      const spokenList = openItems.map(formatSpokenItem).join(', ')
      const speechText =
        openItems.length === 1
          ? `Auf deiner Einkaufsliste steht 1 Artikel: ${spokenList}.`
          : `Auf deiner Einkaufsliste stehen ${openItems.length} Artikel: ${spokenList}.`

      return respond(
        {
          ok: true,
          count: openItems.length,
          items: openItems.map((i) => ({
            name: i.name,
            amount: i.amount,
            unit: i.unit,
            category: i.category,
          })),
        },
        speechText,
        format
      )
    }

    if (resolvedAction === 'add') {
      const entries = parseSpokenItems(text)
      if (entries.length === 0) {
        return respond(
          { ok: false, reason: 'Kein Artikel erkannt.' },
          'Ich habe leider keinen Artikel verstanden.',
          format,
          400
        )
      }

      const now = new Date().toISOString()
      const addedNames: string[] = []
      const addedKeys = new Set<string>()

      for (const entry of entries) {
        const key = normalizeKey(entry.name)
        if (!key) continue
        addedKeys.add(key)
        const existingIdx = items.findIndex(
          (i) => i.normalizedKey === key && !i.listId && !i.deletedAt
        )

        if (existingIdx >= 0) {
          const ex = items[existingIdx]
          const nextAmount = ex.checked
            ? entry.amount
            : ex.unit === entry.unit
              ? (Number(ex.amount) || 0) + entry.amount
              : ex.amount
          const nextUnit = ex.checked ? entry.unit : ex.unit
          items[existingIdx] = {
            ...ex,
            checked: false,
            isManual: true,
            sourceRecipes: Array.isArray(ex.sourceRecipes) ? ex.sourceRecipes : [],
            amount: nextAmount,
            unit: nextUnit,
            displayAmount: `${nextAmount} ${nextUnit}`,
            updatedAt: now,
          }
        } else {
          const meta = inferCategoryAndIcon(entry.name)
          items.push({
            id: `voice-${crypto.randomUUID()}`,
            name: entry.name,
            normalizedKey: key,
            amount: entry.amount,
            unit: entry.unit,
            displayAmount: `${entry.amount} ${entry.unit}`,
            category: meta.category,
            store: meta.store,
            icon: meta.icon,
            checked: false,
            sourceType: 'manual',
            sourceRecipes: [],
            isManual: true,
            addedBy: actor,
            updatedAt: now,
          })
        }
        addedNames.push(entry.name)
      }

      const nextDismissed = Array.isArray(state.dismissedAutoKeys)
        ? state.dismissedAutoKeys.filter((k) => !addedKeys.has(k))
        : []

      const prevPantry = state.pantry
      const nextPantry = prevPantry
        ? {
            ...prevPantry,
            fridgeKeys: Array.isArray(prevPantry.fridgeKeys)
              ? prevPantry.fridgeKeys.filter((k) => !addedKeys.has(k))
              : [],
            itemTimestamps: {
              ...(prevPantry.itemTimestamps ?? {}),
              ...Object.fromEntries(Array.from(addedKeys).map((k) => [`fridge:${k}`, now])),
            },
            updatedAt: now,
          }
        : undefined

      const nextState: HouseholdStatePayload = {
        ...state,
        shoppingItems: items,
        dismissedAutoKeys: nextDismissed,
        ...(nextPantry ? { pantry: nextPantry } : {}),
        updatedAt: now,
      }

      const { error: saveErr } = await admin
        .from('households')
        .update({
          data: nextState,
          updated_at: now,
          updated_by: actor.slice(0, 64),
        })
        .eq('code', cleanCode)

      if (saveErr) {
        return respond(
          { ok: false, reason: saveErr.message },
          'Artikel konnten leider nicht gespeichert werden.',
          format,
          500
        )
      }

      // Notify connected family phones immediately via Supabase Realtime Broadcast REST API
      try {
        await fetch(`${supabaseUrl.replace(/\/+$/, '')}/realtime/v1/api/broadcast`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            apikey: serviceRoleKey,
            Authorization: `Bearer ${serviceRoleKey}`,
          },
          body: JSON.stringify({
            messages: [
              {
                topic: `speisekorb-sync-${cleanCode}`,
                event: 'household_sync',
                payload: { updatedAt: now, actor },
              },
            ],
          }),
        })
      } catch {
        // Non-fatal: phones will still merge on next focus/sync
      }

      const joined =
        addedNames.length === 1
          ? addedNames[0]
          : `${addedNames.slice(0, -1).join(', ')} und ${addedNames[addedNames.length - 1]}`
      const speechText =
        addedNames.length === 1
          ? `${joined} wurde auf die Speisekorb Einkaufsliste gesetzt.`
          : `${joined} wurden auf die Speisekorb Einkaufsliste gesetzt.`

      return respond({ ok: true, added: addedNames }, speechText, format)
    }

    return respond(
      { ok: false, reason: `Unbekannte Aktion: ${resolvedAction}` },
      'Unbekannte Sprach-Aktion.',
      format,
      400
    )
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unbekannter Fehler'
    return respond({ ok: false, reason: message }, 'Es ist ein Fehler aufgetreten.', format, 500)
  }
})
