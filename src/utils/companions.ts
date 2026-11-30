import type { CategoryId, Recipe, StoreType, Unit } from '../types'
import {
  buildCanonicalKeySet,
  inferItemMeta,
  normalizeKey,
  resolveCanonicalCatalogKey,
} from './ingredients'

export interface CompanionSuggestion {
  key: string
  name: string
  icon: string
  amount: number
  unit: Unit
  category: CategoryId
  store: StoreType
}

/**
 * Curated German household "Passt dazu" companion pairings (Bring!-style smart suggestions)
 * keyed by canonical catalog key.
 */
const COMPANION_MAP: Record<string, readonly string[]> = {
  spaghetti: ['Parmesan', 'Passierte Tomaten', 'Hackfleisch', 'Basilikum'],
  nudeln: ['Parmesan', 'Passierte Tomaten', 'Sahne', 'Pesto'],
  penne: ['Passierte Tomaten', 'Mozzarella', 'Parmesan', 'Basilikum'],
  reis: ['Sojasauce', 'Brokkoli', 'Hähnchenbrust', 'Kokosmilch'],
  hackfleisch: ['Spaghetti', 'Passierte Tomaten', 'Zwiebeln', 'Knoblauch'],
  'passierte-tomaten': ['Spaghetti', 'Zwiebeln', 'Knoblauch', 'Parmesan'],
  kaffee: ['Milch', 'Hafermilch', 'Zucker'],
  milch: ['Haferflocken', 'Bananen', 'Kaffee', 'Eier'],
  hafermilch: ['Kaffee', 'Haferflocken', 'Bananen', 'Beeren'],
  haferflocken: ['Milch', 'Bananen', 'Joghurt', 'Beeren'],
  brot: ['Butter', 'Frischkäse', 'Käse', 'Tomaten'],
  broetchen: ['Butter', 'Frischkäse', 'Eier', 'Käse'],
  toastbrot: ['Butter', 'Käse', 'Eier', 'Schinken'],
  butter: ['Brot', 'Eier', 'Mehl', 'Zucker'],
  eier: ['Milch', 'Butter', 'Mehl', 'Brötchen'],
  mehl: ['Eier', 'Milch', 'Butter', 'Backpulver'],
  frischkaese: ['Brot', 'Gurke', 'Tomaten', 'Lachsfilet'],
  wraps: ['Hähnchenbrust', 'Salat', 'Tomaten', 'Avocado'],
  'tortilla-wraps': ['Hähnchenbrust', 'Salat', 'Paprika', 'Avocado'],
  salat: ['Gurke', 'Tomaten', 'Feta', 'Olivenöl'],
  tomaten: ['Mozzarella', 'Gurke', 'Basilikum', 'Zwiebeln'],
  mozzarella: ['Tomaten', 'Basilikum', 'Olivenöl', 'Baguette'],
  gurke: ['Tomaten', 'Feta', 'Frischkäse', 'Salat'],
  avocado: ['Limetten', 'Tomaten', 'Brot', 'Eier'],
  lachsfilet: ['Reis', 'Brokkoli', 'Zitronen', 'Frischkäse'],
  haehnchenbrust: ['Reis', 'Paprika', 'Brokkoli', 'Kokosmilch'],
  kartoffeln: ['Quark', 'Zwiebeln', 'Butter', 'Möhren'],
  skyr: ['Beeren', 'Bananen', 'Haferflocken', 'Honig'],
  joghurt: ['Beeren', 'Bananen', 'Haferflocken', 'Honig'],
  quark: ['Kartoffeln', 'Beeren', 'Bananen', 'Honig'],
  feta: ['Tomaten', 'Gurke', 'Paprika', 'Olivenöl'],
  kokosmilch: ['Reis', 'Hähnchenbrust', 'Paprika', 'Kichererbsen'],
  zahnbuerste: ['Zahnpasta'],
  zahnpasta: ['Zahnbürste', 'Zahnseide'],
  shampoo: ['Duschgel', 'Spülung'],
  duschgel: ['Shampoo', 'Deo'],
  toilettenpapier: ['Küchenrolle', 'Taschentücher', 'Müllbeutel'],
  kuechenrolle: ['Toilettenpapier', 'Spülmittel', 'Müllbeutel'],
  spuelmittel: ['Küchenrolle', 'Spülmaschinentabs', 'Müllbeutel'],
  waschmittel: ['Weichspüler', 'Müllbeutel'],
}

/**
 * Returns Bring!-style contextual "Passt dazu" suggestions right after adding an item,
 * combining curated German household pairings with co-occurring ingredients from the user's recipes.
 */
export function getCompanionSuggestions(
  addedItemName: string,
  openKeys: Iterable<string>,
  recipes: Recipe[] = [],
  maxCount = 4
): CompanionSuggestion[] {
  const norm = normalizeKey(addedItemName)
  if (!norm) return []
  const canon = resolveCanonicalCatalogKey(norm)
  const openCanonical = buildCanonicalKeySet(openKeys)
  openCanonical.add(norm)
  openCanonical.add(canon)

  const scoreByKey = new Map<string, { name: string; score: number }>()

  // 1. Curated German pairings
  const directList = COMPANION_MAP[canon] ?? COMPANION_MAP[norm] ?? []
  directList.forEach((candidateName, idx) => {
    const cNorm = normalizeKey(candidateName)
    const cCanon = resolveCanonicalCatalogKey(cNorm)
    if (!cNorm || openCanonical.has(cNorm) || openCanonical.has(cCanon)) return
    scoreByKey.set(cCanon, { name: candidateName, score: 100 - idx * 8 })
  })

  // 2. Dynamic recipe co-occurrence boost (learns from your own favorite family dishes!)
  for (const recipe of recipes) {
    if (recipe.deletedAt) continue
    const ingKeys = recipe.ingredients.map((i) => resolveCanonicalCatalogKey(normalizeKey(i.name)))
    if (!ingKeys.includes(canon)) continue

    for (const ing of recipe.ingredients) {
      if (ing.category === 'spices') continue
      const iNorm = normalizeKey(ing.name)
      const iCanon = resolveCanonicalCatalogKey(iNorm)
      if (!iNorm || openCanonical.has(iNorm) || openCanonical.has(iCanon)) continue
      const existing = scoreByKey.get(iCanon)
      const boost = recipe.favorite ? 18 : 12
      if (existing) {
        existing.score += boost
      } else {
        scoreByKey.set(iCanon, { name: ing.name, score: 40 + boost })
      }
    }
  }

  return Array.from(scoreByKey.values())
    .sort((a, b) => b.score - a.score)
    .slice(0, maxCount)
    .map((entry) => {
      const meta = inferItemMeta(entry.name)
      const displayName = entry.name
      return {
        key: normalizeKey(displayName),
        name: displayName,
        icon: meta.icon,
        amount: meta.defaultAmount,
        unit: meta.defaultUnit,
        category: meta.category,
        store: meta.store,
      }
    })
}
