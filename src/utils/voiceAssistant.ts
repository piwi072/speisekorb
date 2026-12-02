import { CATEGORIES } from '../data/catalog'
import type { CategoryId, ShoppingItem, SupermarketId, Unit } from '../types'
import { resolveAisleOrder } from './exportShare'

function formatSpokenUnit(amount: number, unit: Unit): string {
  const plural = amount !== 1
  switch (unit) {
    case 'g':
      return 'Gramm'
    case 'kg':
      return 'Kilo'
    case 'ml':
      return 'Milliliter'
    case 'l':
      return 'Liter'
    case 'Pack.':
      return plural ? 'Packungen' : 'Packung'
    case 'Dose':
      return plural ? 'Dosen' : 'Dose'
    case 'Becher':
      return 'Becher'
    case 'Bund':
      return 'Bund'
    case 'EL':
      return 'Esslöffel'
    case 'TL':
      return 'Teelöffel'
    case 'Stk':
    default:
      return 'Stück'
  }
}

function formatSpokenNumber(n: number): string {
  const rounded = Math.round(n * 10) / 10
  if (Number.isInteger(rounded)) return String(rounded)
  return String(rounded).replace('.', ' Komma ')
}

function formatSpokenItem(item: ShoppingItem): string {
  const name = item.name.trim()
  const spec = item.specification?.trim()
  const baseName = spec ? `${name}, ${spec}` : name

  if (!item.amount || item.amount <= 0) {
    return baseName
  }

  // Natural German phrasing: "Milch" instead of "1 Stück Milch" when 1 Stk default
  if (item.amount === 1 && item.unit === 'Stk') {
    return baseName
  }

  const num = formatSpokenNumber(item.amount)
  const unit = formatSpokenUnit(item.amount, item.unit ?? 'Stk')
  return `${num} ${unit} ${baseName}`
}

/**
 * Builds natural German read-aloud text for open shopping items grouped by supermarket aisle.
 */
export function buildSpokenShoppingList(
  items: ShoppingItem[],
  supermarket: SupermarketId,
  customAisleOrder?: CategoryId[]
): string {
  const open = items.filter((i) => !i.checked)
  if (open.length === 0) {
    return 'Deine Einkaufsliste ist leer. Alles erledigt!'
  }

  const order = resolveAisleOrder(supermarket, customAisleOrder)
  const byCat = new Map<CategoryId, ShoppingItem[]>()
  for (const item of open) {
    const list = byCat.get(item.category) ?? []
    list.push(item)
    byCat.set(item.category, list)
  }

  const intro =
    open.length === 1
      ? 'Auf deiner Einkaufsliste steht 1 Artikel.'
      : `Auf deiner Einkaufsliste stehen ${open.length} Artikel.`

  const sections: string[] = []
  for (const catId of order) {
    const catItems = byCat.get(catId)
    if (!catItems || catItems.length === 0) continue
    const spokenNames = catItems.map(formatSpokenItem).join(', ')
    if (byCat.size > 1) {
      sections.push(`${CATEGORIES[catId].label}: ${spokenNames}.`)
    } else {
      sections.push(`${spokenNames}.`)
    }
  }

  return `${intro} ${sections.join(' ')}`.trim()
}

export function isSpeechSynthesisSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    typeof SpeechSynthesisUtterance !== 'undefined'
  )
}

export function stopSpeaking(): void {
  try {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel()
    }
  } catch {
    // ignore
  }
}

export function speakGermanText(
  text: string,
  callbacks?: {
    onStart?: () => void
    onEnd?: () => void
    onError?: () => void
  }
): boolean {
  if (!isSpeechSynthesisSupported() || !text.trim()) return false
  try {
    const synth = window.speechSynthesis
    synth.cancel()

    const utterance = new SpeechSynthesisUtterance(text)
    utterance.lang = 'de-DE'
    utterance.rate = 1.0
    utterance.pitch = 1.0

    const voices = synth.getVoices?.() ?? []
    const deVoice =
      voices.find((v) => v.lang.toLowerCase() === 'de-de') ??
      voices.find((v) => v.lang.toLowerCase().startsWith('de'))
    if (deVoice) utterance.voice = deVoice

    utterance.onstart = () => callbacks?.onStart?.()
    utterance.onend = () => callbacks?.onEnd?.()
    utterance.onerror = () => callbacks?.onError?.()

    synth.speak(utterance)
    return true
  } catch {
    callbacks?.onError?.()
    return false
  }
}

export interface VoiceAssistantUrls {
  appAddUrl: string
  appVoiceUrl: string
  appSpeakUrl: string
  webhookAddUrl: string | null
  webhookReadUrl: string | null
}

/**
 * Generates ready-to-copy deep-link and background Supabase Edge Function URLs for
 * Google Assistant Routines (Android) and Apple Siri Shortcuts (iOS).
 */
export function buildVoiceAssistantUrls(
  appBaseUrl: string,
  supabaseUrl: string | undefined,
  householdCode: string
): VoiceAssistantUrls {
  const cleanAppBase = appBaseUrl.split('?')[0].split('#')[0]
  const cleanCode = householdCode.trim().toUpperCase()
  const cleanSb = supabaseUrl?.trim().replace(/\/+$/, '')

  const hasValidWebhook = Boolean(cleanSb && /^https:\/\//i.test(cleanSb) && cleanCode.length >= 8)
  const encodedCode = encodeURIComponent(cleanCode)

  return {
    appAddUrl: `${cleanAppBase}?add=`,
    appVoiceUrl: `${cleanAppBase}?tab=shopping&voice=1`,
    appSpeakUrl: `${cleanAppBase}?tab=shopping&speak=1`,
    webhookAddUrl: hasValidWebhook
      ? `${cleanSb}/functions/v1/household-voice?code=${encodedCode}&action=add&format=text&text=`
      : null,
    webhookReadUrl: hasValidWebhook
      ? `${cleanSb}/functions/v1/household-voice?code=${encodedCode}&action=read&format=text`
      : null,
  }
}
