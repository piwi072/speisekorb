import { createId } from './id'
import { getSupabaseConfig } from './sync'

/**
 * Derives a non-reversible folder prefix from the household code so secret household codes
 * are never exposed inside public Storage object paths.
 */
export async function hashHouseholdStoragePrefix(householdCode: string): Promise<string> {
  const clean = (householdCode || 'shared').trim().toUpperCase()
  try {
    if (typeof crypto !== 'undefined' && crypto.subtle) {
      const data = new TextEncoder().encode(`speisekorb-photo-v1:${clean}`)
      const digest = await crypto.subtle.digest('SHA-256', data)
      const hex = Array.from(new Uint8Array(digest))
        .slice(0, 10)
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('')
      return `h-${hex}`
    }
  } catch {
    // Fallback below if Web Crypto subtle is unavailable in restricted contexts
  }
  // Deterministic non-reversible FNV-1a fallback (never leaks raw household code)
  let hash = 2166136261
  for (let i = 0; i < clean.length; i++) {
    hash ^= clean.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return `h-${(hash >>> 0).toString(16).padStart(8, '0')}`
}

/**
 * Attempts to upload a compressed image (recipe, product, or loyalty card photo) to the
 * Supabase Storage bucket ('recipe-photos') so large Base64 strings don't bloat localStorage
 * or the household JSON sync payload.
 * Transparently falls back to the compressed inline data URL if no bucket is configured or offline.
 */
export async function uploadHouseholdPhotoIfPossible(
  dataUrl: string,
  householdCode: string,
  prefix: 'img' | 'item' | 'card' = 'img'
): Promise<string> {
  if (!dataUrl.startsWith('data:image/')) return dataUrl
  const cfg = getSupabaseConfig()
  if (!cfg) return dataUrl

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 5000)

  try {
    const res = await fetch(dataUrl)
    const blob = await res.blob()
    if (blob.size > 512 * 1024) {
      return dataUrl
    }
    const ext = blob.type.includes('webp')
      ? 'webp'
      : blob.type.includes('png')
        ? 'png'
        : 'jpg'
    const folder = await hashHouseholdStoragePrefix(householdCode)
    const objectPath = `${folder}/${Date.now()}-${createId(prefix)}.${ext}`
    const baseUrl = cfg.url.replace(/\/+$/, '')

    const uploadRes = await fetch(
      `${baseUrl}/storage/v1/object/recipe-photos/${objectPath}`,
      {
        method: 'POST',
        signal: controller.signal,
        headers: {
          apikey: cfg.anonKey,
          Authorization: `Bearer ${cfg.anonKey}`,
          'Content-Type': blob.type || 'image/webp',
          'x-upsert': 'true',
        },
        body: blob,
      }
    )

    if (uploadRes.ok) {
      return `${baseUrl}/storage/v1/object/public/recipe-photos/${objectPath}`
    }
  } catch {
    // Seamless fallback to compressed inline data URL
  } finally {
    clearTimeout(timer)
  }

  return dataUrl
}

export async function uploadRecipePhotoIfPossible(
  dataUrl: string,
  householdCode: string
): Promise<string> {
  return uploadHouseholdPhotoIfPossible(dataUrl, householdCode, 'img')
}
