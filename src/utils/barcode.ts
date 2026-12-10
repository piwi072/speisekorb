/**
 * Zero-dependency ISO/IEC barcode encoders (EAN-13, EAN-8, compact Code-128C & Code-128B)
 * for offline digital Loyalty Cards (PAYBACK, REWE Bonus, dm, DeutschlandCard, IKEA Family,
 * Rossmann, EDEKA, Kaufland, Lidl Plus, etc.).
 * Produces exact contiguous bar runs with proper quiet zones for reliable supermarket scanner reads.
 */

// Standard Code 128 symbol patterns (values 0..106: alternating bar, space widths summing to 11; stop = 13)
const CODE128_PATTERNS: readonly string[] = [
  '212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312', '132212', '221213',
  '221312', '231212', '112232', '122132', '122231', '113222', '123122', '123221', '223211', '221132',
  '221231', '213212', '223112', '312131', '311222', '321122', '321221', '312212', '322112', '322211',
  '212123', '212321', '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313',
  '231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121', '313121', '211331',
  '231131', '213113', '213311', '213131', '311123', '311321', '331121', '312113', '312311', '332111',
  '314111', '221411', '431111', '111224', '111422', '121124', '121421', '141122', '141221', '112214',
  '112412', '122114', '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111',
  '111242', '121142', '121241', '114212', '124112', '124211', '411212', '421112', '421211', '212141',
  '214121', '412121', '111143', '111341', '131141', '114113', '114311', '411113', '411311', '113141',
  '114131', '311141', '411131', '211412', '211214', '211232', '2331112',
]

const CODE_B_SWITCH = 100
const START_CODE_B = 104
const START_CODE_C = 105
const STOP_CODE = 106

// ISO/IEC 15420 EAN-13 / EAN-8 bit patterns (7 modules per digit)
const EAN_L_CODES: readonly string[] = [
  '0001101', '0011001', '0010011', '0111101', '0100011',
  '0110001', '0101111', '0111011', '0110111', '0001011',
]
const EAN_G_CODES: readonly string[] = [
  '0100111', '0110011', '0011011', '0100001', '0011101',
  '0111001', '0000101', '0010001', '0001001', '0010111',
]
const EAN_R_CODES: readonly string[] = [
  '1110010', '1100110', '1101100', '1000010', '1011100',
  '1001110', '1010000', '1000100', '1001000', '1110100',
]
const EAN13_PARITY: readonly string[] = [
  'LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG',
  'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL',
]

export type BarcodeFormat = 'EAN-13' | 'EAN-8' | 'Code 128'
export type BarcodeFormatPreference = 'auto' | 'ean' | 'code128'

export interface Code128Bar {
  x: number
  width: number
  tall?: boolean
}

export interface EncodedBarcode {
  bars: Code128Bar[]
  totalWidth: number
  cleanValue: string
  format: BarcodeFormat
}

function appendBitStringBars(
  bars: Code128Bar[],
  bits: string,
  startX: number,
  tall = false
): number {
  let i = 0
  while (i < bits.length) {
    if (bits[i] === '1') {
      let run = 1
      while (i + run < bits.length && bits[i + run] === '1') run++
      bars.push(tall ? { x: startX + i, width: run, tall: true } : { x: startX + i, width: run })
      i += run
    } else {
      i++
    }
  }
  return startX + bits.length
}

/**
 * Computes the standard GS1 modulo-10 check digit for EAN-13 (12 payload digits) or EAN-8 (7 payload digits).
 */
export function computeEanCheckDigit(payloadDigits: string): number {
  if (!/^\d+$/.test(payloadDigits) || payloadDigits.length === 0) return -1
  let sum = 0
  for (let i = 0; i < payloadDigits.length; i++) {
    const digit = payloadDigits.charCodeAt(payloadDigits.length - 1 - i) - 48
    sum += digit * (i % 2 === 0 ? 3 : 1)
  }
  return (10 - (sum % 10)) % 10
}

export function isValidEan13(rawInput: string): boolean {
  const digits = rawInput.replace(/[\s-]+/g, '').trim()
  if (!/^\d{13}$/.test(digits)) return false
  return computeEanCheckDigit(digits.slice(0, 12)) === Number(digits[12])
}

export function isValidEan8(rawInput: string): boolean {
  const digits = rawInput.replace(/[\s-]+/g, '').trim()
  if (!/^\d{8}$/.test(digits)) return false
  return computeEanCheckDigit(digits.slice(0, 7)) === Number(digits[7])
}

/**
 * Encodes a valid 13-digit EAN-13 loyalty card / product barcode (ISO/IEC 15420)
 * with 11-module left + 7-module right quiet zones and extended guard bars.
 */
export function encodeEan13Bars(rawInput: string): EncodedBarcode | null {
  const digits = rawInput.replace(/[\s-]+/g, '').trim()
  if (!isValidEan13(digits)) return null

  const first = Number(digits[0])
  const parity = EAN13_PARITY[first]
  const bars: Code128Bar[] = []
  const leftQuiet = 11
  const rightQuiet = 7

  let x = leftQuiet
  x = appendBitStringBars(bars, '101', x, true)

  let leftBits = ''
  for (let i = 0; i < 6; i++) {
    const d = Number(digits[i + 1])
    leftBits += parity[i] === 'G' ? EAN_G_CODES[d] : EAN_L_CODES[d]
  }
  x = appendBitStringBars(bars, leftBits, x, false)
  x = appendBitStringBars(bars, '01010', x, true)

  let rightBits = ''
  for (let i = 7; i < 13; i++) {
    rightBits += EAN_R_CODES[Number(digits[i])]
  }
  x = appendBitStringBars(bars, rightBits, x, false)
  x = appendBitStringBars(bars, '101', x, true)

  return {
    bars,
    totalWidth: x + rightQuiet,
    cleanValue: digits,
    format: 'EAN-13',
  }
}

/**
 * Encodes a valid 8-digit EAN-8 barcode (ISO/IEC 15420) with 7-module quiet zones.
 */
export function encodeEan8Bars(rawInput: string): EncodedBarcode | null {
  const digits = rawInput.replace(/[\s-]+/g, '').trim()
  if (!isValidEan8(digits)) return null

  const bars: Code128Bar[] = []
  const quiet = 7
  let x = quiet
  x = appendBitStringBars(bars, '101', x, true)

  let leftBits = ''
  for (let i = 0; i < 4; i++) {
    leftBits += EAN_L_CODES[Number(digits[i])]
  }
  x = appendBitStringBars(bars, leftBits, x, false)
  x = appendBitStringBars(bars, '01010', x, true)

  let rightBits = ''
  for (let i = 4; i < 8; i++) {
    rightBits += EAN_R_CODES[Number(digits[i])]
  }
  x = appendBitStringBars(bars, rightBits, x, false)
  x = appendBitStringBars(bars, '101', x, true)

  return {
    bars,
    totalWidth: x + quiet,
    cleanValue: digits,
    format: 'EAN-8',
  }
}

/**
 * Encodes printable ASCII loyalty card numbers (digits/letters/hyphens) into Code-128 bars.
 * Automatically uses high-density Code-128C (paired digits) for numeric cards of 4+ digits so
 * long PAYBACK / Lidl / IKEA numbers stay crisp and wide on phone screens.
 */
export function encodeCode128Bars(rawInput: string): EncodedBarcode | null {
  const withoutSpaces = rawInput.replace(/\s+/g, '').trim()
  if (!withoutSpaces) return null

  const digitsOnly = withoutSpaces.replace(/-/g, '')
  const isLongNumeric = /^\d{4,}$/.test(digitsOnly)
  const cleanValue = isLongNumeric ? digitsOnly : withoutSpaces

  const values: number[] = []

  if (isLongNumeric) {
    values.push(START_CODE_C)
    const evenLen = cleanValue.length - (cleanValue.length % 2)
    for (let i = 0; i < evenLen; i += 2) {
      values.push(Number(cleanValue.slice(i, i + 2)))
    }
    if (cleanValue.length % 2 === 1) {
      values.push(CODE_B_SWITCH)
      values.push(cleanValue.charCodeAt(cleanValue.length - 1) - 32)
    }
  } else {
    values.push(START_CODE_B)
    for (let i = 0; i < cleanValue.length; i++) {
      const code = cleanValue.charCodeAt(i)
      if (code < 32 || code > 126) return null
      values.push(code - 32)
    }
  }

  let checksum = values[0]
  for (let i = 1; i < values.length; i++) {
    checksum += values[i] * i
  }

  values.push(checksum % 103)
  values.push(STOP_CODE)

  const quietZone = 10
  let x = quietZone
  const bars: Code128Bar[] = []

  for (const val of values) {
    const pattern = CODE128_PATTERNS[val]
    if (!pattern) return null
    for (let i = 0; i < pattern.length; i++) {
      const w = Number(pattern[i])
      if (i % 2 === 0) {
        bars.push({ x, width: w })
      }
      x += w
    }
  }

  return {
    bars,
    totalWidth: x + quietZone,
    cleanValue,
    format: 'Code 128',
  }
}

/**
 * Picks the optimal supermarket-scanner symbology automatically:
 * - Valid 13-digit GS1 number -> EAN-13 (REWE Bonus, dm, Rossmann, DeutschlandCard)
 * - Valid 8-digit GS1 number -> EAN-8
 * - Everything else (e.g. 10/16-digit PAYBACK, Lidl Plus, alphanumeric) -> compact Code 128
 */
export function encodeLoyaltyBarcode(
  rawInput: string,
  preference: BarcodeFormatPreference = 'auto'
): EncodedBarcode | null {
  const clean = rawInput.replace(/\s+/g, '').trim()
  if (!clean) return null

  if (preference !== 'code128') {
    const ean13 = encodeEan13Bars(clean)
    if (ean13) return ean13
    const ean8 = encodeEan8Bars(clean)
    if (ean8) return ean8
  }

  return encodeCode128Bars(clean)
}

export function formatCardNumberGroups(raw: string): string {
  const compact = raw.replace(/\s+/g, '').trim()
  if (!compact) return ''
  return compact.replace(/(.{4})(?=.)/g, '$1 ')
}

const SUPERMARKET_CARD_KEYWORDS: Record<string, Array<{ pattern: RegExp; weight: number }>> = {
  rewe: [{ pattern: /\brewe\b/i, weight: 3 }],
  edeka: [
    { pattern: /\bedeka\b/i, weight: 3 },
    { pattern: /\bpayback\b/i, weight: 2 },
    { pattern: /\bdeutschland\s*card\b/i, weight: 1 },
  ],
  lidl: [{ pattern: /\blidl\b/i, weight: 3 }],
  aldi: [{ pattern: /\baldi\b/i, weight: 3 }],
  dm: [
    { pattern: /\bdm\b/i, weight: 3 },
    { pattern: /\bpayback\b/i, weight: 2 },
  ],
}

/**
 * Returns >0 when a loyalty card matches the currently selected supermarket
 * (e.g., REWE Bonus at REWE, Lidl Plus at Lidl, dm/PAYBACK at dm, EDEKA/PAYBACK at EDEKA).
 */
export function scoreLoyaltyCardForSupermarket(
  cardName: string,
  supermarket?: string
): number {
  if (!supermarket || supermarket === 'standard' || supermarket === 'custom') return 0
  const rules = SUPERMARKET_CARD_KEYWORDS[supermarket.toLowerCase()]
  if (!rules) return 0
  let best = 0
  for (const rule of rules) {
    if (rule.pattern.test(cardName) && rule.weight > best) {
      best = rule.weight
    }
  }
  return best
}

export function sortLoyaltyCardsForSupermarket<T extends { name: string }>(
  cards: T[],
  supermarket?: string
): T[] {
  if (!supermarket || supermarket === 'standard' || supermarket === 'custom') return cards
  return [...cards].sort(
    (a, b) =>
      scoreLoyaltyCardForSupermarket(b.name, supermarket) -
      scoreLoyaltyCardForSupermarket(a.name, supermarket)
  )
}


