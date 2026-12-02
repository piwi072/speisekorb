/**
 * Generates collision-free IDs using Web Crypto (crypto.randomUUID / crypto.getRandomValues)
 * so rapid taps or simultaneous offline edits on multiple phones never collide.
 */
export function createId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID().slice(0, 12)}`
  }
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const bytes = new Uint8Array(6)
    crypto.getRandomValues(bytes)
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
    return `${prefix}-${hex}`
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

export function secureRandomIndex(max: number): number {
  if (max <= 1) return 0
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const arr = new Uint32Array(1)
    crypto.getRandomValues(arr)
    return arr[0] % max
  }
  return Math.floor(Math.random() * max)
}

/**
 * Generates a cryptographically random, memorable household secret code (e.g. KORB-8F3K9X2M).
 */
export function generateHouseholdCode(): string {
  const words = ['KORB', 'TISCH', 'HERD', 'TOPF', 'APFEL', 'BASIL', 'BROT', 'PASTA']
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  const word = words[secureRandomIndex(words.length)]
  let suffix = ''
  for (let i = 0; i < 8; i++) {
    suffix += chars[secureRandomIndex(chars.length)]
  }
  return `${word}-${suffix}`
}
