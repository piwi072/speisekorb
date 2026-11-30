import { GROCERY_CATALOG, type CatalogItem } from '../data/catalog'
import type {
  CategoryId,
  CookingGoal,
  IngredientSpec,
  PantryInventory,
  Recipe,
  Unit,
} from '../types'
import { callGeminiJson } from './gemini'
import { createId } from './id'
import { normalizeKey } from './ingredients'

export interface KitchenRecipeMatch {
  recipe: Recipe
  haveCount: number
  totalCount: number
  haveFreshCount: number
  missingIngredients: IngredientSpec[]
  score: number
  reasons: string[]
}

/**
 * Matches recipes against your fresh items at home + learned Gewürzregal
 * weighted by chosen cooking goals (e.g. "Nach dem Sport / Protein", "Reste verwerten", "Schnell").
 */
export function matchRecipesToKitchen(
  recipes: Recipe[],
  pantry: PantryInventory,
  goals: CookingGoal[]
): KitchenRecipeMatch[] {
  const drySet = new Set(pantry.dryStapleKeys)
  const fridgeSet = new Set(pantry.fridgeKeys)

  const matches: KitchenRecipeMatch[] = recipes
    .filter((recipe) => !recipe.deletedAt)
    .map((recipe) => {
    const missingIngredients: IngredientSpec[] = []
    let haveCount = 0
    let haveFreshCount = 0

    for (const ing of recipe.ingredients) {
      const key = normalizeKey(ing.name)
      if (fridgeSet.has(key)) {
        haveCount++
        haveFreshCount++
      } else if (drySet.has(key)) {
        haveCount++
      } else {
        missingIngredients.push(ing)
      }
    }

    const totalCount = Math.max(1, recipe.ingredients.length)
    const coverage = haveCount / totalCount
    let score = coverage * 55 + haveFreshCount * 14
    const reasons: string[] = []

    if (haveFreshCount > 0) {
      reasons.push(`Nutzt ${haveFreshCount}× Frisches`)
    }
    if (missingIngredients.length === 0) {
      score += 30
      reasons.unshift('Alles da!')
    } else if (missingIngredients.length === 1) {
      score += 15
    }

    if (goals.includes('leftovers')) {
      score += haveFreshCount * 18 + coverage * 25
    }
    if (goals.includes('protein')) {
      const effectiveProt = recipe.nutrition?.protein ?? recipe.proteinGrams
      const hasProtLabel =
        Boolean(recipe.nutritionLabels?.includes('Proteinreich')) ||
        recipe.tags.includes('Proteinreich')
      if (effectiveProt >= 30 || hasProtLabel) {
        score += 38
        reasons.push(
          recipe.nutrition?.protein
            ? `💪 ${recipe.nutrition.protein} g Protein`
            : !recipe.isCustom && effectiveProt >= 30
              ? `💪 ${effectiveProt} g Protein`
              : '💪 Proteinreich'
        )
      } else if (effectiveProt >= 22) {
        score += 16
      } else {
        score -= 15
      }
    }
    if (goals.includes('quick')) {
      if (recipe.prepMinutes <= 20) {
        score += 32
        reasons.push(`⚡ ${recipe.prepMinutes} Min.`)
      } else if (recipe.prepMinutes <= 25) {
        score += 12
      } else {
        score -= 18
      }
    }
    if (goals.includes('basic')) {
      if (recipe.tier === 'basic') {
        score += 24
        reasons.push('€ Günstig')
      }
    }
    if (goals.includes('veggie')) {
      if (recipe.tags.includes('Vegetarisch')) {
        score += 35
      } else {
        score -= 50
      }
    }

    return {
      recipe,
      haveCount,
      totalCount,
      haveFreshCount,
      missingIngredients,
      score,
      reasons: reasons.slice(0, 3),
    }
  })

  return matches.sort((a, b) => b.score - a.score)
}

/**
 * Dynamically composes a custom "Küche-Gericht" directly from fresh items at home
 * + learned spices, tailored to the user's cooking goals.
 */
export function buildDynamicFridgeRecipe(
  pantry: PantryInventory,
  goals: CookingGoal[],
  servings: number
): Recipe | null {
  const fridgeItems = pantry.fridgeKeys
    .map((k) => GROCERY_CATALOG.find((c) => normalizeKey(c.name) === k))
    .filter((x): x is CatalogItem => Boolean(x))

  if (fridgeItems.length < 2) return null

  const drySet = new Set(pantry.dryStapleKeys)
  const veggies = fridgeItems.filter((i) => i.fridgeGroup === 'gemuese')
  const fruits = fridgeItems.filter((i) => i.fridgeGroup === 'obst')
  const proteins = fridgeItems.filter((i) => {
    if (goals.includes('veggie') && i.category === 'meat' && normalizeKey(i.name) !== 'tofu') {
      return false
    }
    return i.isProtein || i.fridgeGroup === 'protein'
  })
  const dairy = fridgeItems.filter((i) => i.fridgeGroup === 'kuehlung')

  const isProteinFocus = goals.includes('protein')
  const isQuick = goals.includes('quick')

  const hasQuarkOrJog = fridgeItems.some(
    (i) => normalizeKey(i.name) === 'quark-skyr' || normalizeKey(i.name) === 'joghurt'
  )
  if (fruits.length >= 1 && hasQuarkOrJog && veggies.length === 0) {
    const used = [
      ...fruits.slice(0, 2),
      ...fridgeItems
        .filter((i) => normalizeKey(i.name) === 'quark-skyr' || normalizeKey(i.name) === 'joghurt')
        .slice(0, 1),
    ]
    const ingredients: IngredientSpec[] = used.map((u) => ({
      name: u.name,
      amount: u.defaultAmount ?? 1,
      unit: u.defaultUnit ?? 'Stk',
      category: u.category,
    }))
    return {
      id: createId('fridge-idea'),
      title: isProteinFocus ? 'Schnelle Protein-Obst-Bowl' : 'Frische Vorrats-Bowl',
      subtitle: `Direkt aus deinen Zutaten (${used.map((u) => u.name).join(', ')})`,
      coverEmoji: 'art:breakfast',
      prepMinutes: 8,
      defaultServings: servings,
      proteinGrams: isProteinFocus ? 32 : 0,
      nutritionLabels: isProteinFocus ? ['Proteinreich', 'Leicht'] : ['Leicht'],
      tier: 'basic',
      mealTypes: ['breakfast', 'main'],
      tags: ['Schnell', 'Vegetarisch', 'Frühstück'],
      ingredients,
      steps: [
        'Quark/Joghurt mit einem kleinen Schluck Wasser oder Milch cremig rühren.',
        `${fruits.map((f) => f.name).join(' und ')} waschen und mundgerecht schneiden.`,
        'Optional mit Zimt, Honig oder Haferflocken toppen.',
      ],
      isCustom: true,
    }
  }

  const chosenVeggies = veggies.slice(0, 3)
  const chosenProtein =
    proteins[0] ?? dairy.find((d) => ['Feta', 'Mozzarella', 'Frischkäse'].includes(d.name))

  const ingredients: IngredientSpec[] = []
  if (chosenProtein) {
    ingredients.push({
      name: chosenProtein.name,
      amount:
        chosenProtein.defaultUnit === 'g'
          ? 125 * servings
          : Math.max(1, Math.ceil(servings / 2)),
      unit: chosenProtein.defaultUnit ?? ('Stk' as Unit),
      category: chosenProtein.category as CategoryId,
    })
  }
  for (const v of chosenVeggies) {
    ingredients.push({
      name: v.name,
      amount: v.defaultUnit === 'g' ? 100 * servings : Math.max(1, Math.ceil(servings / 2)),
      unit: v.defaultUnit ?? ('Stk' as Unit),
      category: v.category as CategoryId,
    })
  }
  if (drySet.has(normalizeKey('Olivenöl'))) {
    ingredients.push({ name: 'Olivenöl', amount: 2, unit: 'EL', category: 'spices' })
  }
  if (drySet.has(normalizeKey('Sojasauce'))) {
    ingredients.push({ name: 'Sojasauce', amount: 2, unit: 'EL', category: 'spices' })
  }

  const vegNames = chosenVeggies.map((v) => v.name).join(' & ')
  const title = chosenProtein
    ? `${isProteinFocus ? 'High-Protein ' : ''}${chosenProtein.name}-Pfanne${vegNames ? ` mit ${vegNames}` : ''}`
    : `Schnelle ${vegNames || 'Gemüse'}-Pfanne`

  const isProt = Boolean(isProteinFocus || chosenProtein?.isProtein)

  return {
    id: createId('fridge-idea'),
    title,
    subtitle: 'Dynamisch aus deinen frischen Zutaten zusammengestellt',
    coverEmoji: 'art:skillet',
    prepMinutes: isQuick ? 18 : 25,
    defaultServings: servings,
    proteinGrams: isProt ? 32 : 0,
    nutritionLabels: isProt ? ['Proteinreich'] : undefined,
    tier: 'basic',
    mealTypes: ['main', 'lunch', 'dinner'],
    tags: [
      'Pfanne',
      'Schnell',
      ...(goals.includes('veggie') || chosenProtein?.category !== 'meat'
        ? ['Vegetarisch']
        : ['Fleisch']),
    ],
    ingredients,
    steps: [
      'Alle frischen Zutaten waschen und mundgerecht schneiden (optional Reis oder Nudeln dazu kochen).',
      chosenProtein
        ? `${chosenProtein.name} in etwas Öl kräftig anbraten und würzen.`
        : 'Öl in einer großen Pfanne erhitzen.',
      `${chosenVeggies.map((v) => v.name).join(', ') || 'Gemüse'} dazugeben und 6–8 Minuten bissfest mitbraten.`,
      `Mit Gewürzen${drySet.has(normalizeKey('Sojasauce')) ? ' und einem Schuss Sojasauce' : ''} abschmecken und heiß servieren.`,
    ],
    isCustom: true,
  }
}

export function compressImageFile(file: File, maxWidth = 480, quality = 0.68): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(new Error('Bild konnte nicht gelesen werden.'))
    reader.onload = () => {
      const img = new Image()
      img.onerror = () => reject(new Error('Ungültiges Bildformat.'))
      img.onload = () => {
        const scale = Math.min(1, maxWidth / Math.max(1, img.width))
        const w = Math.round(img.width * scale)
        const h = Math.round(img.height * scale)
        const canvas = document.createElement('canvas')
        canvas.width = w
        canvas.height = h
        const ctx = canvas.getContext('2d')
        if (!ctx) {
          resolve(String(reader.result))
          return
        }
        ctx.drawImage(img, 0, 0, w, h)
        const webp = canvas.toDataURL('image/webp', quality)
        if (webp.startsWith('data:image/webp')) {
          resolve(webp)
        } else {
          resolve(canvas.toDataURL('image/jpeg', quality))
        }
      }
      img.src = String(reader.result)
    }
    reader.readAsDataURL(file)
  })
}

export async function detectFridgeItemsWithGemini(
  imageDataUrl: string,
  apiKey: string
): Promise<string[]> {
  const base64 = imageDataUrl.split(',')[1]
  if (!base64) return []
  const mimeMatch = imageDataUrl.match(/^data:([^;]+);base64,/)
  const mimeType = mimeMatch?.[1] ?? 'image/jpeg'

  const knownNames = GROCERY_CATALOG.filter((c) => c.isFresh).map((c) => c.name)
  const prompt = `Erkenne sichtbare Lebensmittel (Obst, Gemüse, Milchprodukte, Fleisch, Eier, Vorräte) auf diesem Foto. Antworte NUR als JSON-Array mit kurzen deutschen Namen (bevorzugt aus dieser Liste): ${knownNames.join(', ')}`

  const { data } = await callGeminiJson<unknown>(apiKey, [
    { text: prompt },
    { inline_data: { mime_type: mimeType, data: base64 } },
  ])
  if (!Array.isArray(data)) return []
  return data.map((x) => String(x).trim()).filter(Boolean)
}
