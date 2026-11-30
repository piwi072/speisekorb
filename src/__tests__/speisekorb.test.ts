import { describe, expect, it } from 'vitest'
import { createInitialState } from '../data/defaultState'
import { updatePantryWithTimestamps } from '../store/pantryHelpers'
import {
  applyAddShoppingItem,
  applyCompleteShopping,
  applyDeleteRecipe,
  applyLoadWeekTemplate,
  applyRemovePlannedMeal,
  applySavePlanFromDetail,
  applySaveWeekTemplate,
  applyToggleMealCooked,
} from '../store/stateActions'
import type { PlannedMeal, Recipe } from '../types'
import {
  formatShoppingListText,
  formatWeekPlanText,
  getWeekCalendarDays,
  resolveAisleOrder,
} from '../utils/exportShare'
import { GEMINI_MODELS, sanitizeGeminiRecipe } from '../utils/gemini'
import { buildSyncedShoppingList, inferItemMeta, normalizeKey } from '../utils/ingredients'
import { mergeAppStates, mergedDiffersFromRemote } from '../utils/merge'
import { migrateAppState, parseBackupJson, serializeBackup } from '../utils/migrate'
import { inferDishArtId } from '../utils/dishArt'
import { extractRecipeFromJsonLd, parseIngredientLine, parseRecipeFromText } from '../utils/recipeImport'
import { generateHouseholdCode, loadActiveTab, saveActiveTab } from '../utils/sync'
import {
  computeConsumptionInsights,
  createSamplePurchaseHistory,
  getRecentUniquePurchases,
  getWeeklyBasicsRecommendations,
} from '../utils/tracker'

describe('Speisekorb v2.3 — Smart Shopping & Package Engine', () => {
  it('combines Butter across recipes into realistic 250 g packs and reports surplus', () => {
    const testRecipes: Recipe[] = [
      {
        id: 'r-butter-1',
        title: 'Kuchen',
        subtitle: '',
        prepMinutes: 30,
        defaultServings: 4,
        proteinGrams: 8,
        tier: 'normal',
        mealTypes: ['main'],
        tags: [],
        ingredients: [{ name: 'Butter', amount: 250, unit: 'g', category: 'dairy' }],
        steps: ['Backen'],
      },
      {
        id: 'r-butter-2',
        title: 'Rührei Deluxe',
        subtitle: '',
        prepMinutes: 10,
        defaultServings: 4,
        proteinGrams: 18,
        tier: 'basic',
        mealTypes: ['breakfast'],
        tags: [],
        ingredients: [{ name: 'Butter', amount: 125, unit: 'g', category: 'dairy' }],
        steps: ['Braten'],
      },
    ]

    const meals: PlannedMeal[] = [
      { id: 'm1', recipeId: 'r-butter-1', dayIndex: 0, slot: 'main', servings: 4, updatedAt: '2026-06-01T10:00:00Z' },
      { id: 'm2', recipeId: 'r-butter-2', dayIndex: 1, slot: 'main', servings: 4, updatedAt: '2026-06-01T10:00:00Z' },
    ]

    const emptyPantry = { dryStapleKeys: [], fridgeKeys: [], itemTimestamps: {}, updatedAt: '2026-06-01T10:00:00Z' }
    const list = buildSyncedShoppingList(meals, testRecipes, emptyPantry, [], [])
    const butter = list.find((i) => i.normalizedKey === 'butter')

    expect(butter).toBeDefined()
    expect(butter?.amount).toBe(2)
    expect(butter?.displayAmount).toBe('2 Pack.')
    expect(butter?.packHint).toContain('375 g')
    expect(butter?.packHint).toContain('125 g Rest')
  })

  it('skips buying Butter when Butter is in fridge and recipe only needs a small amount (<= 125 g)', () => {
    const recipe: Recipe = {
      id: 'r-pfannkuchen',
      title: 'Pfannkuchen',
      subtitle: '',
      prepMinutes: 15,
      defaultServings: 4,
      proteinGrams: 14,
      tier: 'basic',
      mealTypes: ['main'],
      tags: [],
      ingredients: [{ name: 'Butter', amount: 60, unit: 'g', category: 'dairy' }],
      steps: ['Ausbacken'],
    }
    const meals: PlannedMeal[] = [
      { id: 'm1', recipeId: 'r-pfannkuchen', dayIndex: 0, slot: 'main', servings: 4, updatedAt: '2026-06-01T10:00:00Z' },
    ]
    const pantryWithButter = {
      dryStapleKeys: [],
      fridgeKeys: ['butter'],
      itemTimestamps: {},
      updatedAt: '2026-06-01T10:00:00Z',
    }

    const list = buildSyncedShoppingList(meals, [recipe], pantryWithButter, [], [])
    expect(list.find((i) => i.normalizedKey === 'butter')).toBeUndefined()

    const base = createInitialState('KORB-TEST1234')
    expect(base.household.code.length).toBeGreaterThanOrEqual(8)
  })

  it('never duplicates long-lasting spices across multiple recipes or manual list entries', () => {
    let state = createInitialState('KORB-SPICE123')
    // User notices dried basil is empty and puts it on the shopping list manually
    state = applyAddShoppingItem(state, { name: 'Basilikum (getrocknet)' }, 'Person 1').nextState

    const spiceRecipes: Recipe[] = [1, 2].map((n) => ({
      id: `r-basil-${n}`,
      title: `Pasta ${n}`,
      subtitle: '',
      prepMinutes: 20,
      defaultServings: 4,
      proteinGrams: 15,
      tier: 'basic',
      mealTypes: ['main'],
      tags: [],
      ingredients: [{ name: 'Basilikum (getrocknet)', amount: 1, unit: 'TL', category: 'spices' }],
      steps: ['Kochen'],
    }))
    state = { ...state, recipes: [...spiceRecipes, ...state.recipes] }

    state = applySavePlanFromDetail(
      state,
      { recipeId: 'r-basil-1', servings: 4, dayIndex: 0, slot: 'main', note: '' },
      'Person 1'
    )
    state = applySavePlanFromDetail(
      state,
      { recipeId: 'r-basil-2', servings: 4, dayIndex: 1, slot: 'main', note: '' },
      'Person 2'
    )

    const basilItems = state.shoppingItems.filter(
      (i) => !i.deletedAt && i.normalizedKey === normalizeKey('Basilikum (getrocknet)')
    )
    expect(basilItems).toHaveLength(1)
    expect(basilItems[0].amount).toBe(1)
  })

  it('supports 2-day cooking (leftover meal next day without double-buying ingredients)', () => {
    let state = createInitialState('KORB-LEFTOVER')
    state = { ...state, plannedMeals: [], shoppingItems: [] }

    // Plan Spaghetti Bolognese for 2 days (8 total portions -> 4 today + 4 leftover tomorrow)
    state = applySavePlanFromDetail(
      state,
      {
        recipeId: 'spaghetti-bolognese',
        servings: 8,
        dayIndex: 1,
        slot: 'main',
        note: '',
        cookForTwoDays: true,
      },
      'Person 1'
    )

    const activeMeals = state.plannedMeals.filter((m) => !m.deletedAt)
    expect(activeMeals).toHaveLength(2)
    const mainMeal = activeMeals.find((m) => !m.isLeftover)!
    const leftoverMeal = activeMeals.find((m) => m.isLeftover)!
    expect(leftoverMeal.parentMealId).toBe(mainMeal.id)
    expect(leftoverMeal.dayIndex).toBe(2)

    // Spaghetti Bolognese needs 500 g Spaghetti for 4 servings -> 8 servings = 1000 g = 2 Pack. (NOT 3 Pack.!)
    const spaghetti = state.shoppingItems.find((i) => !i.deletedAt && i.normalizedKey === 'spaghetti')
    expect(spaghetti?.amount).toBe(2)

    // Removing the main meal also removes its linked leftover meal
    state = applyRemovePlannedMeal(state, mainMeal.id)
    expect(state.plannedMeals.filter((m) => !m.deletedAt)).toHaveLength(0)
  })
})

describe('Speisekorb v2.3 — Conflict-Free Multi-Phone Sync & Tombstones', () => {
  it('does NOT resurrect deleted custom recipes when syncing with another phone', () => {
    const t0 = '2026-07-01T10:00:00.000Z'
    const t1 = '2026-07-01T10:05:00.000Z'

    const customRecipe: Recipe = {
      id: 'custom-pfanne-1',
      title: 'Omas Pfanne',
      subtitle: 'Test',
      prepMinutes: 20,
      defaultServings: 4,
      proteinGrams: 20,
      tier: 'normal',
      mealTypes: ['main'],
      tags: ['Familie'],
      ingredients: [{ name: 'Kartoffeln', amount: 600, unit: 'g', category: 'produce' }],
      steps: ['Braten'],
      isCustom: true,
      updatedAt: t0,
    }

    const phoneA = {
      ...createInitialState('KORB-SYNC1234'),
      updatedAt: t0,
      recipes: [customRecipe, ...createInitialState('KORB-SYNC1234').recipes],
    }
    const phoneB = structuredClone(phoneA)

    // Phone A deletes the custom recipe at t1
    const phoneAAfterDelete = {
      ...applyDeleteRecipe(phoneA, 'custom-pfanne-1', t1),
      updatedAt: t1,
    }

    // Merge Phone A and Phone B in BOTH directions
    const mergedOnB = mergeAppStates(phoneB, phoneAAfterDelete)
    const mergedOnA = mergeAppStates(phoneAAfterDelete, phoneB)

    expect(mergedOnB.recipes.filter((r) => !r.deletedAt).some((r) => r.id === 'custom-pfanne-1')).toBe(false)
    expect(mergedOnA.recipes.filter((r) => !r.deletedAt).some((r) => r.id === 'custom-pfanne-1')).toBe(false)
  })

  it('merges concurrent pantry edits on two phones per ingredient without losing either toggle', () => {
    const t0 = '2026-07-01T08:00:00.000Z'
    const t1 = '2026-07-01T09:00:00.000Z'
    const t2 = '2026-07-01T09:02:00.000Z'

    const base = { ...createInitialState('KORB-PANTRY99'), updatedAt: t0 }

    // Phone A adds Paprika to fridge at t1
    const phoneA = {
      ...base,
      updatedAt: t1,
      pantry: updatePantryWithTimestamps(base.pantry, { addFridge: ['paprika'] }, t1),
    }

    // Phone B removes Butter from fridge AND learns Kreuzkümmel in dry drawer at t2
    const phoneB = {
      ...base,
      updatedAt: t2,
      pantry: updatePantryWithTimestamps(
        base.pantry,
        { removeFridge: ['butter'], addDry: ['kreuzkuemmel'] },
        t2
      ),
    }

    const merged = mergeAppStates(phoneA, phoneB)
    expect(merged.pantry.fridgeKeys).toContain('paprika')
    expect(merged.pantry.fridgeKeys).not.toContain('butter')
    expect(merged.pantry.dryStapleKeys).toContain('kreuzkuemmel')

    // Write-back convergence check detects Phone A had paprika missing on Phone B
    expect(mergedDiffersFromRemote(merged, phoneB)).toBe(true)
    expect(mergedDiffersFromRemote(merged, merged)).toBe(false)
  })

  it('learns spices and increments cookedCount when a meal is marked cooked', () => {
    let state = createInitialState('KORB-COOKED99')
    const meal = state.plannedMeals[0]
    state = applyToggleMealCooked(state, meal.id, '2026-07-02T18:00:00.000Z')

    const cookedRecipe = state.recipes.find((r) => r.id === meal.recipeId)
    expect(cookedRecipe?.cookedCount).toBe(1)
    expect(cookedRecipe?.lastCookedAt).toBe('2026-07-02T18:00:00.000Z')
  })
})

describe('Speisekorb v2.3 — Import, Templates, Tracker & Backup', () => {
  it('parses German fractions, units, text recipes, and nested HowToSection JSON-LD', () => {
    const ing = parseIngredientLine('½ Pack. Frischkäse (Kräuter)')
    expect(ing?.amount).toBe(0.5)
    expect(ing?.unit).toBe('Pack.')
    expect(ing?.name).toBe('Frischkäse')
    expect(ing?.note).toBe('Kräuter')

    const textDraft = parseRecipeFromText(
      'Schnelle Pilz-Pfanne\n3 Personen · 15 Min\nZutaten:\n250 g Champignons\n2 EL Olivenöl\nZubereitung:\n1. Pilze schneiden und scharf anbraten.'
    )
    expect(textDraft.title).toBe('Schnelle Pilz-Pfanne')
    expect(textDraft.defaultServings).toBe(3)
    expect(textDraft.prepMinutes).toBe(15)
    expect(textDraft.ingredients).toHaveLength(2)

    const chefkochStyleHtml = `
      <html><head>
      <script type="application/ld+json">
      {
        "@context": "https://schema.org",
        "@graph": [{
          "@type": "Recipe",
          "name": "Cremiges Linsen-Dal &amp; Reis",
          "recipeYield": "4 Portionen",
          "totalTime": "PT25M",
          "recipeIngredient": ["250 g Rote Linsen", "1 Dose Kokosmilch"],
          "recipeInstructions": [{
            "@type": "HowToSection",
            "name": "Hauptschritt",
            "itemListElement": [
              { "@type": "HowToStep", "text": "Linsen waschen &amp; kochen." },
              { "@type": "HowToStep", "text": "Mit Kokosmilch verfeinern." }
            ]
          }]
        }]
      }
      </script>
      </head></html>
    `
    const ldDraft = extractRecipeFromJsonLd(chefkochStyleHtml, 'https://example.com/dal')
    expect(ldDraft?.title).toBe('Cremiges Linsen-Dal & Reis')
    expect(ldDraft?.prepMinutes).toBe(25)
    expect(ldDraft?.ingredients).toHaveLength(2)
    expect(ldDraft?.steps).toEqual(['Linsen waschen & kochen.', 'Mit Kokosmilch verfeinern.'])
  })

  it('saves & loads week templates and exports shopping list + week .ics + JSON backup', () => {
    let state = createInitialState('KORB-TPL12345')
    state = applySaveWeekTemplate(state, 'Lieblingswoche', '⭐')
    const savedTpl = state.weekTemplates.find((t) => t.name === 'Lieblingswoche')
    expect(savedTpl).toBeDefined()

    // Change household size to 2 and load starter template -> scales meals to 2 people!
    state = { ...state, settings: { ...state.settings, peopleCount: 2 } }
    state = applyLoadWeekTemplate(state, 'tpl-sport-protein', 'Person 1')
    const activeMeals = state.plannedMeals.filter((m) => !m.deletedAt && !m.cooked)
    expect(activeMeals.length).toBe(4)
    expect(activeMeals[0].servings).toBe(2)

    // Shopping list formatting (grouped & plain) and custom aisle order
    const customOrder = resolveAisleOrder('custom', ['household', 'dairy'])
    expect(customOrder[0]).toBe('household')
    expect(customOrder[1]).toBe('dairy')
    expect(customOrder).toHaveLength(10)

    const plainText = formatShoppingListText(state.shoppingItems, { mode: 'plain' })
    expect(plainText.split('\n').length).toBeGreaterThan(3)

    const days = getWeekCalendarDays(7, 0)
    expect(days).toHaveLength(7)
    expect(days.some((d) => d.isToday)).toBe(true)

    const planText = formatWeekPlanText(activeMeals, state.recipes, {
      householdName: 'Unser Haushalt',
      daysCount: 7,
    })
    expect(planText).toContain('Wochenplan Unser Haushalt')

    // Backup round-trip + legacy migration
    const backupStr = serializeBackup(state)
    const restored = parseBackupJson(backupStr)
    expect(restored.weekTemplates.some((t) => t.name === 'Lieblingswoche')).toBe(true)
    expect(migrateAppState(null)).toBeNull()
  })

  it('parses messy full-page Chefkoch Engelsaugen copy-paste without turning page words into ingredients', () => {
    const messyChefkochPage = `
      [Rezepte](https://www.chefkoch.de/rezepte) | [Magazin](https://www.chefkoch.de/magazin) | [Anmelden](https://www.chefkoch.de/login)
      ![Hero](https://img.chefkoch-cdn.de/engelsaugen.jpg)
      # Engelsaugen von OmaGerti | Chefkoch
      4,8 / 5 (412 Bewertungen)
      Arbeitszeit ca. 30 Minuten
      Koch-/Backzeit ca. 12 Minuten
      Schwierigkeitsgrad simpel
      Drucken
      Teilen
      Merken
      Zutaten
      für 40 Stück
      Portionen
      Für den Teig:
      250 g
      Mehl
      125 g
      Butter, weich
      75 g
      Zucker
      1 Pck.
      Vanillezucker
      1 Prise(n)
      Salz
      2
      Eigelb
      Für die Füllung:
      100 g
      Johannisbeergelee
      Außerdem:
      etwas Puderzucker zum Bestäuben
      Zubereitung
      Mehl, Butter, Zucker, Vanillezucker, Salz und Eigelb rasch zu einem glatten Mürbeteig verkneten und 1 Stunde kaltstellen.
      Kleine Kugeln formen, eine Mulde eindrücken, mit Johannisbeergelee füllen und 12 Minuten bei 180 Grad backen.
      Rezept drucken
      Nährwerte pro Portion
      kcal 85
      Kommentare (124)
      Super lecker, die besten Plätzchen!
      Ähnliche Rezepte
      Butterplätzchen
      Vanillekipferl
    `

    const draft = parseRecipeFromText(messyChefkochPage)
    expect(draft.title).toBe('Engelsaugen')
    expect(draft.ingredients.map((i) => i.name)).toEqual([
      'Mehl',
      'Butter',
      'Zucker',
      'Vanillezucker',
      'Salz',
      'Eigelb',
      'Johannisbeergelee',
      'Puderzucker',
    ])
    expect(draft.ingredients[1].note).toBe('weich')
    expect(draft.steps).toHaveLength(2)
    expect(draft.steps.join(' ')).not.toContain('Butterplätzchen')
  })

  it('places Küchenrolle in Supermarkt (not Drogerie) across defaults and catalog', () => {
    expect(inferItemMeta('Küchenrolle').store).toBe('supermarket')
    const state = createInitialState('KORB-KR12345')
    const basicKr = state.weeklyBasics.find((b) => b.id === 'basic-kuechenrolle')
    const initKr = state.shoppingItems.find((i) => i.normalizedKey === 'kuechenrolle')
    expect(basicKr?.store).toBe('supermarket')
    expect(initKr?.store).toBe('supermarket')
  })

  it('isolates everyday staples and curates Wochen-Basics (suggests adding frequent & removing rare items)', () => {
    let state = createInitialState('KORB-TRACK123')
    // Check off Frischkäse (manual staple) and complete shopping
    const fk = state.shoppingItems.find((i) => i.normalizedKey === 'frischkaese')!
    state = {
      ...state,
      shoppingItems: state.shoppingItems.map((i) =>
        i.id === fk.id ? { ...i, checked: true } : i
      ),
    }
    state = applyCompleteShopping(state, 'Person 1', 42.5)

    // Immediately appears in "Zuletzt gekauft" quick strip!
    const recents = getRecentUniquePurchases(state.purchaseHistory, state.shoppingItems)
    expect(recents.some((r) => r.normalizedKey === 'frischkaese')).toBe(true)

    // Sample 30-day staple history produces accurate weekly averages & Wochen-Basics add/remove suggestions
    const demoHistory = createSamplePurchaseHistory()
    const insights = computeConsumptionInsights(demoHistory, { onlyStaples: true })
    const fkInsight = insights.find((i) => i.normalizedKey === 'frischkaese')
    expect(fkInsight).toBeDefined()
    expect(fkInsight!.perWeek).toBeGreaterThanOrEqual(1.3)

    const curation = getWeeklyBasicsRecommendations(demoHistory, state.weeklyBasics)
    expect(curation.hasEnoughHistory).toBe(true)
    // Hafermilch & Toastbrot are bought every 1-2 weeks and not on the default board -> suggest adding!
    expect(curation.toAdd.some((s) => s.normalizedKey === 'hafermilch')).toBe(true)
    expect(curation.toAdd.some((s) => s.normalizedKey === 'toastbrot')).toBe(true)
    // Rarely / never bought board items (e.g. Backpapier, Spülmittel) -> suggest removing!
    expect(curation.toRemove.length).toBeGreaterThan(0)
    expect(curation.toRemove.some((s) => s.normalizedKey === 'frischkaese')).toBe(false)

    // Cryptographic code generator format check
    expect(generateHouseholdCode()).toMatch(/^[A-Z]+-[A-Z2-9]{6}$/)
  })

  it('automatically syncs Kitchen pantry with Shopping List additions, completed buys, and cooked meals', () => {
    let state = createInitialState('KORB-KITCH99')
    // Butter starts in fridgeKeys
    expect(state.pantry.fridgeKeys).toContain('butter')

    // 1. Putting Butter on the shopping list removes it from Kitchen (it's empty / needed!)
    state = applyAddShoppingItem(state, { name: 'Butter', sourceType: 'staple' }, 'Person 1').nextState
    expect(state.pantry.fridgeKeys).not.toContain('butter')

    // 2. Buying Spaghetti, Hackfleisch, Butter & Küchenrolle -> foods enter Kitchen, Küchenrolle does not
    const toBuyKeys = new Set(['spaghetti', 'hackfleisch', 'butter', 'kuechenrolle'])
    state = {
      ...state,
      shoppingItems: state.shoppingItems.map((i) =>
        toBuyKeys.has(i.normalizedKey) ? { ...i, checked: true } : i
      ),
    }
    state = applyCompleteShopping(state, 'Person 1')
    expect(state.pantry.fridgeKeys).toContain('spaghetti')
    expect(state.pantry.fridgeKeys).toContain('hackfleisch')
    expect(state.pantry.fridgeKeys).toContain('butter')
    expect(state.pantry.fridgeKeys).not.toContain('kuechenrolle')

    // 3. Marking Spaghetti Bolognese as cooked removes consumed Spaghetti & Hackfleisch from Kitchen!
    const boloMeal = state.plannedMeals.find((m) => m.recipeId === 'spaghetti-bolognese')!
    state = applyToggleMealCooked(state, boloMeal.id)
    expect(state.pantry.fridgeKeys).not.toContain('spaghetti')
    expect(state.pantry.fridgeKeys).not.toContain('hackfleisch')

    // 4. Cooking Pfannkuchen (only 60 g Butter <= 125 g multi-use threshold) keeps Butter in Kitchen!
    state = applySavePlanFromDetail(
      state,
      { recipeId: 'klassische-pfannkuchen', servings: 4, dayIndex: 0, slot: 'main', note: '' },
      'Person 1'
    )
    const pancakeMeal = state.plannedMeals.find((m) => m.recipeId === 'klassische-pfannkuchen')!
    state = applyToggleMealCooked(state, pancakeMeal.id)
    expect(state.pantry.fridgeKeys).toContain('butter')
  })

  it('sanitizes structured Gemini AI recipe responses safely without meaningless Klassiker/Familie tags', () => {
    const draft = sanitizeGeminiRecipe(
      {
        title: 'Engelsaugen',
        subtitle: 'Mürbeteig-Plätzchen mit Gelee',
        prepMinutes: 30,
        defaultServings: 4,
        tier: 'basic',
        tags: ['Süß', 'Klassiker', 'Familie', 'UngültigerTag'],
        ingredients: [
          { name: 'Mehl', amount: 250, unit: 'gramm', category: 'pantry' },
          { name: 'Vanillezucker', amount: 1, unit: 'Pck.', category: 'pantry' },
          { name: 'Butter', amount: 125, unit: 'g', category: 'dairy', note: 'weich' },
        ],
        steps: ['Teig kneten und kühlen.', 'Kugeln formen, füllen und backen.'],
      },
      'https://www.chefkoch.de/rezepte/engelsaugen'
    )
    expect(draft.title).toBe('Engelsaugen')
    expect(draft.tags).toEqual(['Süß'])
    expect(draft.proteinGrams).toBe(0)
    expect(draft.nutrition).toBeUndefined()
    expect(draft.ingredients[0].unit).toBe('g')
    expect(draft.ingredients[1].name).toBe('Vanillezucker')
    expect(draft.ingredients[1].unit).toBe('Pack.')
    expect(draft.ingredients[2].note).toBe('weich')
  })

  it('matches painted dish illustrations automatically by dish keywords and strips legacy non-food tags on migration', () => {
    expect(inferDishArtId({ title: 'Hausgemachte Salami Pizza' })).toBe('pizza')
    expect(inferDishArtId({ title: 'Omas Engelsaugen' })).toBe('baking')
    expect(inferDishArtId({ title: 'Spaghetti Carbonara' })).toBe('pasta')
    expect(inferDishArtId({ title: 'Kürbissuppe mit Ingwer' })).toBe('soup')
    expect(inferDishArtId({ title: 'Lachs vom Blech' })).toBe('fish')
    expect(inferDishArtId({ title: 'Spezialrezept', coverEmoji: 'art:oven' })).toBe('oven')

    const base = createInitialState('KORB-V29TEST')
    const withLegacyCustom = {
      ...base,
      recipes: [
        ...base.recipes,
        {
          id: 'custom-pizza-1',
          title: 'Pizza Margherita',
          subtitle: 'Knusprig',
          prepMinutes: 25,
          defaultServings: 4,
          proteinGrams: 0,
          tier: 'normal' as const,
          mealTypes: ['main' as const],
          tags: ['Familie', 'Klassiker', 'Vegetarisch', 'Ofengericht', 'Proteinreich'],
          ingredients: [{ name: 'Mozzarella', amount: 2, unit: 'Stk' as const, category: 'dairy' as const }],
          steps: ['Backen.'],
          isCustom: true,
        },
      ],
    }
    const migrated = migrateAppState(withLegacyCustom)!
    const customPizza = migrated.recipes.find((r) => r.id === 'custom-pizza-1')!
    expect(customPizza.tags).toEqual(['Vegetarisch', 'Ofengericht'])
    expect(customPizza.nutritionLabels).toEqual(['Proteinreich'])

    saveActiveTab('shopping')
    expect(loadActiveTab()).toBe('shopping')
    saveActiveTab('kitchen')
    expect(loadActiveTab()).toBe('kitchen')
  })

  it('uses current free-tier Gemini 3.x Flash models first and syncs household API key conflict-free across phones', () => {
    expect(GEMINI_MODELS[0]).toBe('gemini-3.8-flash')
    expect(GEMINI_MODELS).toContain('gemini-3.5-flash-lite')

    const t0 = '2026-11-29T10:00:00.000Z'
    const t1 = '2026-11-29T10:05:00.000Z'
    const t2 = '2026-11-29T10:06:00.000Z'
    const t3 = '2026-11-29T10:10:00.000Z'

    const base = { ...createInitialState('KORB-FAMILY99'), updatedAt: t0 }

    // Phone A sets the Gemini API key for the whole household at t1
    const phoneA = {
      ...base,
      updatedAt: t1,
      household: {
        ...base.household,
        geminiApiKey: 'AQ.TEST_EXAMPLE_KEY_NOT_REAL',
        geminiApiKeyUpdatedAt: t1,
      },
    }

    // Phone B checks off something at t2 (newer global updatedAt) without having a key yet
    const phoneB = {
      ...base,
      updatedAt: t2,
    }

    // Merge in both directions -> Phone A's household key survives and propagates to Phone B!
    const mergedBA = mergeAppStates(phoneB, phoneA)
    const mergedAB = mergeAppStates(phoneA, phoneB)
    expect(mergedBA.household.geminiApiKey).toBe('AQ.TEST_EXAMPLE_KEY_NOT_REAL')
    expect(mergedAB.household.geminiApiKey).toBe('AQ.TEST_EXAMPLE_KEY_NOT_REAL')
    expect(mergedDiffersFromRemote(mergedAB, phoneB)).toBe(true)

    // Survives migrateAppState & backup round-trip
    const migrated = migrateAppState(mergedBA)
    expect(migrated?.household.geminiApiKey).toBe('AQ.TEST_EXAMPLE_KEY_NOT_REAL')

    // Clearing the key later at t3 removes it on all phones cleanly
    const phoneACleared = {
      ...mergedAB,
      updatedAt: t3,
      household: {
        ...mergedAB.household,
        geminiApiKey: undefined,
        geminiApiKeyUpdatedAt: t3,
      },
    }
    const mergedAfterClear = mergeAppStates(mergedBA, phoneACleared)
    expect(mergedAfterClear.household.geminiApiKey).toBeUndefined()
  })
})
