import type { IngredientSpec } from '../types'

export interface StepTimerSpec {
  label: string
  seconds: number
}

const GERMAN_WORD_CHAR = '[a-zäöüß]'

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function hasGermanTerm(haystack: string, term: string, exactWordOnly = false): boolean {
  const clean = term.trim().toLowerCase()
  if (!clean) return false
  const escaped = escapeRegExp(clean)
  if (exactWordOnly || clean.length <= 3) {
    return new RegExp(`(?:^|[^a-zäöüß])${escaped}(?:$|[^a-zäöüß])`, 'i').test(haystack)
  }
  return new RegExp(`(?:^|[^a-zäöüß])${escaped}${GERMAN_WORD_CHAR}*`, 'i').test(haystack)
}

const INGREDIENT_SYNONYMS: Array<[RegExp, string[]]> = [
  [/hackfleisch|rinderhack/i, ['hackfleisch', 'rinderhack', 'hackmasse', 'hacksoße', 'hack']],
  [/hähnchen|pute|schweine/i, ['hähnchen', 'puten', 'fleisch', 'geschnetzelte', 'filet']],
  [/zwiebel/i, ['zwiebel']],
  [/knoblauch/i, ['knoblauch', 'knobi']],
  [/kartoffel/i, ['kartoffel']],
  [/aubergine/i, ['aubergine']],
  [/kirschtomate/i, ['kirschtomate', 'cocktailtomate', 'tomate']],
  [/gehackte\s+tomate|dosentomate/i, ['dosentomate', 'gehackte tomate', 'passierte tomate']],
  [/^tomaten?$/i, ['tomate']],
  [/^eier?$|^ei$/i, ['ei', 'eier', 'eiern', 'eigelb', 'eiweiß']],
  [/feta/i, ['feta', 'schafskäse', 'hirtenkäse']],
  [/parmesan/i, ['parmesan', 'hartkäse']],
  [/reibekäse|käse/i, ['käse', 'gouda', 'cheddar', 'mozzarella']],
  [/joghurt/i, ['joghurt', 'sahnejoghurt']],
  [/zitrone/i, ['zitrone']],
  [/limette/i, ['limette']],
  [/gurke/i, ['gurke', 'salatgurke']],
  [/olivenöl/i, ['olivenöl', 'öl']],
  [/rapsöl|bratöl|sonnenblumenöl/i, ['bratöl', 'rapsöl', 'sonnenblumenöl', 'öl']],
  [/kritharaki/i, ['kritharaki', 'orzo', 'nudel']],
  [/spaghetti|penne|rigatoni|tortellini|bandnudel|fusilli|makkaroni|nudel/i, ['nudel', 'pasta']],
  [/gemüsebrühe|brühe/i, ['brühe']],
  [/paprikapulver/i, ['paprikapulver']],
  [/^paprika$/i, ['paprika']],
  [/fladenbrot/i, ['fladenbrot', 'pita']],
  [/gyrosgewürz/i, ['gyrosgewürz', 'gewürzmischung']],
  [/currypaste|currypulver/i, ['curry']],
  [/paniermehl/i, ['paniermehl', 'semmelbrösel']],
  [/kichererbse/i, ['kichererbse']],
  [/^reis$/i, ['reis']],
  [/^öl$/i, ['öl']],
  [/^essig$/i, ['essig', 'balsamico']],
  [/^sahne$/i, ['sahne', 'kochsahne', 'schlagsahne']],
  [/frischkäse/i, ['frischkäse']],
  [/tomatenmark/i, ['tomatenmark']],
  [/petersilie/i, ['petersilie']],
  [/^dill$/i, ['dill']],
  [/basilikum/i, ['basilikum']],
  [/oregano/i, ['oregano']],
  [/thymian/i, ['thymian']],
  [/kreuzkümmel/i, ['kreuzkümmel', 'cumin']],
  [/^zimt$/i, ['zimt']],
  [/^senf$/i, ['senf']],
  [/^honig$/i, ['honig']],
  [/^mehl$/i, ['mehl']],
  [/butter/i, ['butter']],
  [/^milch$/i, ['milch', 'vollmilch']],
  [/oliven$/i, ['olive']],
  [/peperoni/i, ['peperoni']],
  [/^mais$/i, ['mais']],
]

const SHORT_EXACT_TERMS = new Set(['ei', 'eier', 'eiern', 'öl', 'hack', 'reis', 'dill', 'senf', 'mais', 'mehl', 'zimt'])

/**
 * Matches ingredients from a recipe that are referenced in a single German cooking step,
 * preserving the recipe's original ingredient order so each step can display linked scaled quantities.
 */
export function matchStepIngredients(
  stepText: string,
  ingredients: IngredientSpec[]
): IngredientSpec[] {
  const haystack = stepText.toLowerCase()
  if (!haystack.trim() || ingredients.length === 0) return []

  const matched: IngredientSpec[] = []

  for (const ing of ingredients) {
    const rawName = ing.name.trim()
    const lowerName = rawName.toLowerCase()
    if (!lowerName) continue

    // Guard: "Paprikapulver" should not match bare "Paprika" (fresh bell pepper)
    if (lowerName === 'paprikapulver') {
      if (hasGermanTerm(haystack, 'paprikapulver')) matched.push(ing)
      continue
    }
    // Guard: "Tomatenmark" should not match bare "Tomaten", only "Tomatenmark"
    if (lowerName === 'tomatenmark') {
      if (hasGermanTerm(haystack, 'tomatenmark')) matched.push(ing)
      continue
    }
    // Guard: "Gehackte Tomaten" should match dosentomaten / gehackte / passierte tomaten (not fresh Strauchtomaten if both exist)
    if (/gehackte\s+tomate/i.test(lowerName)) {
      if (
        hasGermanTerm(haystack, 'gehackte tomate') ||
        hasGermanTerm(haystack, 'dosentomate') ||
        hasGermanTerm(haystack, 'passierte tomate')
      ) {
        matched.push(ing)
      }
      continue
    }

    let hit = false

    // 1. Check curated German culinary synonyms
    for (const [pattern, terms] of INGREDIENT_SYNONYMS) {
      if (pattern.test(lowerName)) {
        if (terms.some((t) => hasGermanTerm(haystack, t, SHORT_EXACT_TERMS.has(t)))) {
          hit = true
          break
        }
      }
    }

    // 2. Fallback: split compound ingredient name into meaningful stems
    if (!hit) {
      const cleaned = lowerName.replace(/\([^)]*\)/g, ' ')
      const parts = cleaned
        .split(/[/,&]+/)
        .map((p) => p.trim())
        .filter((p) => p.length >= 3)

      for (const part of parts) {
        if (hasGermanTerm(haystack, part, part.length <= 4)) {
          hit = true
          break
        }
        // Try singular stem (strip trailing -n / -en / -e for German plurals >= 5 chars)
        const words = part.split(/\s+/).filter((w) => w.length >= 4 && !/^(frisch|klein|groß|mild|bunt|rote|grüne|gelbe|gerieben|gehackt|getrocknet|tk-)/.test(w))
        for (const w of words) {
          const stem = w.replace(/(?:en|er|es|n|e)$/i, '')
          const candidate = stem.length >= 4 ? stem : w
          if (hasGermanTerm(haystack, candidate, candidate.length <= 4)) {
            hit = true
            break
          }
        }
        if (hit) break
      }
    }

    if (hit) {
      matched.push(ing)
    }
  }

  return matched
}

/**
 * Extracts actionable cooking timer durations from a German recipe step string
 * (e.g. "12–14 Min. knusprig backen" -> 12 Min., "20 Minuten köcheln" -> 20 Min., "1,5 Std." -> 90 Min.).
 * Uses the lower bound of a range so food never overcooks before checking.
 */
export function extractStepTimers(stepText: string): StepTimerSpec[] {
  const results: StepTimerSpec[] = []
  const seenSeconds = new Set<number>()

  const regex =
    /\b(\d+(?:[.,]\d+)?)(?:\s*(?:[-–—]|\bbis\b)\s*(\d+(?:[.,]\d+)?))?\s*(stunden?|std\.?|minuten?|min\.?|sekunden?|sek\.?)(?![a-zäöüß])/gi

  let match: RegExpExecArray | null
  while ((match = regex.exec(stepText)) !== null) {
    const firstNum = Number(match[1].replace(',', '.'))
    if (!Number.isFinite(firstNum) || firstNum <= 0) continue

    const unitRaw = match[3].toLowerCase()
    let seconds = 0
    let label = ''

    if (unitRaw.startsWith('st')) {
      seconds = Math.round(firstNum * 3600)
      label =
        firstNum === 1
          ? '1 Std.'
          : Number.isInteger(firstNum)
            ? `${firstNum} Std.`
            : `${Math.round(firstNum * 60)} Min.`
    } else if (unitRaw.startsWith('min')) {
      seconds = Math.round(firstNum * 60)
      label = `${Math.round(firstNum)} Min.`
    } else {
      seconds = Math.round(firstNum)
      label = `${seconds} Sek.`
    }

    if (seconds >= 10 && seconds <= 8 * 3600 && !seenSeconds.has(seconds)) {
      seenSeconds.add(seconds)
      results.push({ label, seconds })
    }
  }

  const idiomaticPatterns: Array<{ pattern: RegExp; label: string; seconds: number }> = [
    { pattern: /(?:^|[^a-zäöüß])(?:eine\s+)?dreiviertel\s*stunde(?![a-zäöüß])/i, label: '45 Min.', seconds: 45 * 60 },
    { pattern: /(?:^|[^a-zäöüß])(?:eine\s+)?viertel\s*stunde(?![a-zäöüß])/i, label: '15 Min.', seconds: 15 * 60 },
    { pattern: /(?:^|[^a-zäöüß])(?:eine\s+|ca\.?\s+)?halbe\s+stunde(?![a-zäöüß])/i, label: '30 Min.', seconds: 30 * 60 },
    { pattern: /(?:^|[^a-zäöüß])eine\s+stunde(?![a-zäöüß])/i, label: '1 Std.', seconds: 60 * 60 },
  ]
  for (const { pattern, label, seconds } of idiomaticPatterns) {
    if (results.length >= 2) break
    if (pattern.test(stepText) && !seenSeconds.has(seconds)) {
      seenSeconds.add(seconds)
      results.push({ label, seconds })
    }
  }

  return results.slice(0, 2)
}

export function formatTimerCountdown(totalSeconds: number): string {
  const safe = Math.max(0, Math.ceil(totalSeconds))
  const hours = Math.floor(safe / 3600)
  const minutes = Math.floor((safe % 3600) / 60)
  const secs = safe % 60
  const mm = String(minutes).padStart(2, '0')
  const ss = String(secs).padStart(2, '0')
  return hours > 0 ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`
}

let sharedTimerAudioCtx: AudioContext | null = null

function getOrCreateTimerAudioCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (!AudioCtx) return null
  if (!sharedTimerAudioCtx || sharedTimerAudioCtx.state === 'closed') {
    sharedTimerAudioCtx = new AudioCtx()
  }
  return sharedTimerAudioCtx
}

/**
 * Unlocks Web Audio during a direct user gesture (e.g. tapping a timer button) so
 * iOS Safari / mobile browsers allow the kitchen chime to play later from setInterval.
 */
export function unlockTimerAudio(): void {
  try {
    const ctx = getOrCreateTimerAudioCtx()
    if (!ctx) return
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {})
    }
    const buffer = ctx.createBuffer(1, 1, 22050)
    const source = ctx.createBufferSource()
    source.buffer = buffer
    source.connect(ctx.destination)
    source.start(0)
  } catch {
    // ignore if audio unavailable
  }
}

/**
 * Plays a gentle 4-note kitchen chime via Web Audio API (0 KB, works offline) + subtle vibration.
 */
export function playTimerChime(): void {
  try {
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      navigator.vibrate?.([220, 100, 220, 100, 320])
    }
  } catch {
    // ignore
  }

  try {
    const ctx = getOrCreateTimerAudioCtx()
    if (!ctx) return

    const triggerNotes = () => {
      const notes = [523.25, 659.25, 783.99, 1046.5] // C5 - E5 - G5 - C6
      const start = ctx.currentTime + 0.02

      notes.forEach((freq, i) => {
        const osc = ctx.createOscillator()
        const gain = ctx.createGain()
        osc.type = 'sine'
        osc.frequency.setValueAtTime(freq, start + i * 0.16)

        gain.gain.setValueAtTime(0.001, start + i * 0.16)
        gain.gain.exponentialRampToValueAtTime(0.22, start + i * 0.16 + 0.03)
        gain.gain.exponentialRampToValueAtTime(0.0008, start + i * 0.16 + 0.42)

        osc.connect(gain)
        gain.connect(ctx.destination)
        osc.start(start + i * 0.16)
        osc.stop(start + i * 0.16 + 0.45)
      })
    }

    if (ctx.state === 'suspended') {
      void ctx.resume().then(triggerNotes).catch(() => {})
    } else {
      triggerNotes()
    }
  } catch {
    // ignore if audio blocked
  }
}
