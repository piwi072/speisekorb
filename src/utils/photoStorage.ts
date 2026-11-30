import { createId } from './id'
import { getSupabaseConfig } from './sync'

/**
 * Attempts to upload a compressed dish photo to a public Supabase Storage bucket ('recipe-photos')
 * so large Base64 strings don't bloat the household JSON sync state.
 * Transparently falls back to the compressed inline data URL if no bucket is configured.
 */
export async function uploadRecipePhotoIfPossible(
  dataUrl: string,
  householdCode: string
): Promise<string> {
  if (!dataUrl.startsWith('data:image/')) return dataUrl
  const cfg = getSupabaseConfig()
  if (!cfg) return dataUrl

  try {
    const res = await fetch(dataUrl)
    const blob = await res.blob()
    const ext = blob.type.includes('webp') ? 'webp' : 'jpg'
    const cleanCode = (householdCode || 'shared').replace(/[^A-Z0-9_-]/gi, '').toLowerCase()
    const objectPath = `${cleanCode}/${Date.now()}-${createId('img')}.${ext}`
    const baseUrl = cfg.url.replace(/\/+$/, '')

    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 5000)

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
    clearTimeout(timer)

    if (uploadRes.ok) {
      return `${baseUrl}/storage/v1/object/public/recipe-photos/${objectPath}`
    }
  } catch {
    // Seamless fallback to compressed inline data URL
  }

  return dataUrl
}
