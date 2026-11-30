/**
 * Zero-dependency ISO/IEC Code-128B barcode encoder for offline Loyalty Cards
 * (PAYBACK, REWE Bonus, dm, DeutschlandCard, IKEA Family, Rossmann, EDEKA, etc.).
 * Produces exact bar module runs ready for crisp crisp-edges SVG rendering on phone displays.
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

const START_CODE_B = 104
const STOP_CODE = 106

export interface Code128Bar {
  x: number
  width: number
}

export interface EncodedBarcode {
  bars: Code128Bar[]
  totalWidth: number
  cleanValue: string
}

/**
 * Encodes printable ASCII loyalty card numbers (digits/letters/hyphens) into Code-128B bars
 * including 10-module quiet zones on both sides for reliable supermarket scanner reads.
 */
export function encodeCode128Bars(rawInput: string): EncodedBarcode | null {
  const cleanValue = rawInput.replace(/\s+/g, '').trim()
  if (!cleanValue) return null

  const values: number[] = [START_CODE_B]
  let checksum = START_CODE_B

  for (let i = 0; i < cleanValue.length; i++) {
    const code = cleanValue.charCodeAt(i)
    if (code < 32 || code > 126) return null
    const symVal = code - 32
    values.push(symVal)
    checksum += symVal * (i + 1)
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
  }
}

export function formatCardNumberGroups(raw: string): string {
  const compact = raw.replace(/\s+/g, '').trim()
  if (!compact) return ''
  return compact.replace(/(.{4})(?=.)/g, '$1 ')
}
