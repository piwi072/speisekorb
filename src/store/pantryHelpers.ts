import type { PantryInventory } from '../types'

export interface PantryPatch {
  addDry?: Iterable<string>
  removeDry?: Iterable<string>
  addFridge?: Iterable<string>
  removeFridge?: Iterable<string>
}

/**
 * Applies additions/removals to dryStapleKeys and fridgeKeys while stamping
 * per-key timestamps (`dry:<key>` / `fridge:<key>`). This lets two phones toggle
 * different pantry items offline and merge both changes without overwriting each other.
 */
export function updatePantryWithTimestamps(
  prev: PantryInventory,
  patch: PantryPatch,
  now = new Date().toISOString()
): PantryInventory {
  const drySet = new Set(prev.dryStapleKeys)
  const fridgeSet = new Set(prev.fridgeKeys)
  const itemTimestamps: Record<string, string> = { ...(prev.itemTimestamps ?? {}) }

  for (const raw of patch.addDry ?? []) {
    const k = raw.trim()
    if (!k) continue
    drySet.add(k)
    itemTimestamps[`dry:${k}`] = now
  }
  for (const raw of patch.removeDry ?? []) {
    const k = raw.trim()
    if (!k) continue
    drySet.delete(k)
    itemTimestamps[`dry:${k}`] = now
  }
  for (const raw of patch.addFridge ?? []) {
    const k = raw.trim()
    if (!k) continue
    fridgeSet.add(k)
    itemTimestamps[`fridge:${k}`] = now
  }
  for (const raw of patch.removeFridge ?? []) {
    const k = raw.trim()
    if (!k) continue
    fridgeSet.delete(k)
    itemTimestamps[`fridge:${k}`] = now
  }

  return {
    dryStapleKeys: Array.from(drySet),
    fridgeKeys: Array.from(fridgeSet),
    itemTimestamps,
    updatedAt: now,
  }
}
