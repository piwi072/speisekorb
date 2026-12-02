import { describe, expect, it } from 'vitest'
import { GROCERY_CATALOG, STORE_LABELS, SUPERMARKETS, WEEKLY_BASICS_BOARD } from '../data/catalog'
import { createInitialState } from '../data/defaultState'
import { STARTER_RECIPES } from '../data/recipes'
import { updatePantryWithTimestamps } from '../store/pantryHelpers'
import {
  applyAddShoppingItem,
  applyCancelShopping,
  applyCompleteShopping,
  applyDeleteRecipe,
  applyLoadWeekTemplate,
  applyReceiptScanToState,
  applyRemovePlannedMeal,
  applySavePlanFromDetail,
  applySaveWeekTemplate,
  applyToggleMealCooked,
  applyUpdateRecipeFamilyNote,
  applyUpdateShoppingItem,
} from '../store/stateActions'
import type { PlannedMeal, Recipe } from '../types'
import {
  computeEanCheckDigit,
  encodeCode128Bars,
  encodeEan13Bars,
  encodeEan8Bars,
  encodeLoyaltyBarcode,
  formatCardNumberGroups,
  isValidEan13,
  isValidEan8,
} from '../utils/barcode'
import { getCompanionSuggestions } from '../utils/companions'
import { extractStepTimers, formatTimerCountdown, matchStepIngredients } from '../utils/cookingTimers'
import { inferDishArtId } from '../utils/dishArt'
import { buildSpokenShoppingList, buildVoiceAssistantUrls } from '../utils/voiceAssistant'
import {
  formatShoppingListText,
  formatWeekPlanText,
  getWeekCalendarDays,
  resolveAisleOrder,
} from '../utils/exportShare'
import { GEMINI_MODELS, sanitizeGeminiRecipe } from '../utils/gemini'
import {
  computeAutoCropFraming,
  computeCropDrawRect,
  findHighContrastCodeBox,
} from '../utils/image'
import {
  buildSyncedShoppingList,
  formatShoppingItemMetaLines,
  getCatalogItemByNormKey,
  inferItemMeta,
  keepUnitsTogether,
  lookupCatalogItem,
  normalizeKey,
} from '../utils/ingredients'
import {
  buildDynamicFridgeRecipe,
  matchRecipesToKitchen,
  sanitizeKitchenPhotoExtraction,
} from '../utils/kitchenMatcher'
import { mergeAppStates, mergedDiffersFromRemote } from '../utils/merge'
import { migrateAppState, parseBackupJson, serializeBackup } from '../utils/migrate'
import { dismissPingId, loadDismissedPingIds } from '../utils/notifications'
import { sanitizeReceiptExtraction } from '../utils/receipt'
import {
  detectSocialRecipeSource,
  extractRecipeFromJsonLd,
  normalizeRecipeUrl,
  parseIngredientLine,
  parseQuickIngredientsInput,
  parseRecipeFromText,
} from '../utils/recipeImport'
import {
  base64UrlDecode,
  base64UrlEncode,
  buildVapidAuthHeader,
  encryptWebPushPayload,
} from '../../supabase/functions/household-push/webpush'
import { parseQuickAddEntries } from '../utils/smartItemMeta'
import {
  computeReconnectDelayMs,
  createTimedFetch,
  generateHouseholdCode,
  isStoreModeActive,
  loadActiveTab,
  loadKitchenSubTab,
  loadShoppingUiPrefs,
  nextStoreModeAfterToggle,
  resolveInitialTab,
  saveActiveTab,
  saveKitchenSubTab,
  saveShoppingUiPrefs,
} from '../utils/sync'
import {
  computeConsumptionInsights,
  createSamplePurchaseHistory,
  getRecentlyBoughtItems,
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

    // Cryptographic code generator format check (higher entropy 8-char random suffix)
    expect(generateHouseholdCode()).toMatch(/^[A-Z]+-[A-Z2-9]{8}$/)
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

  it('scans Kassenbon items and syncs both Kitchen inventory and open Shopping List cleanly', () => {
    let state = createInitialState('KORB-BONTEST1')
    state = {
      ...state,
      plannedMeals: [],
      shoppingItems: [],
      pantry: { dryStapleKeys: [], fridgeKeys: [], itemTimestamps: {}, updatedAt: state.updatedAt },
    }

    // Put Frischkäse & Tomaten on the open shopping list
    state = applyAddShoppingItem(state, { name: 'Frischkäse', sourceType: 'staple' }, 'Person 1').nextState
    state = applyAddShoppingItem(state, { name: 'Tomaten', sourceType: 'recipe' }, 'Person 1').nextState
    expect(state.shoppingItems.filter((i) => !i.deletedAt && !i.checked)).toHaveLength(2)

    // Simulate scanned receipt with Frischkäse, Tomaten, spontaneous Bananen, Oregano (spice), Toilettenpapier (household), plus noise lines
    const scanned = sanitizeReceiptExtraction(
      {
        store: 'REWE Markt GmbH',
        totalAmount: '34,85',
        items: [
          { rawLabel: 'JA! FRISCHK. D.RAHM', name: 'Frischkäse', quantity: 2, unit: 'Pack.', category: 'dairy', price: 2.38 },
          { rawLabel: 'RISPENTOMATEN', name: 'Tomaten', quantity: 1, unit: 'Pack.', category: 'produce', price: 1.99 },
          { rawLabel: 'BIO BANANEN', name: 'Bananen', quantity: 1, unit: 'Bund', category: 'produce', price: 1.79 },
          { rawLabel: 'OREGANO REWE', name: 'Oregano', quantity: 1, unit: 'Stk', category: 'spices', price: 0.99 },
          { rawLabel: 'TOILETTENPAPIER 3-LAG', name: 'Toilettenpapier', quantity: 1, unit: 'Pack.', category: 'household', price: 3.45 },
          { rawLabel: 'EINWEGPFAND', name: 'Einwegpfand', quantity: 1, unit: 'Stk', category: 'drinks', price: 0.25 },
          { rawLabel: 'EC-CASH KARTE', name: 'EC-Cash', quantity: 1, unit: 'Stk', category: 'household' },
        ],
      },
      state.shoppingItems
    )

    expect(scanned.store).toBe('rewe')
    expect(scanned.totalAmount).toBe(34.85)
    expect(scanned.items.map((i) => i.name)).toEqual([
      'Frischkäse',
      'Tomaten',
      'Bananen',
      'Oregano',
      'Toilettenpapier',
    ])
    // Frischkäse & Tomaten matched the open shopping list!
    expect(scanned.items[0].matchedShoppingItemIds.length).toBeGreaterThan(0)
    expect(scanned.items[1].matchedShoppingItemIds.length).toBeGreaterThan(0)
    expect(scanned.items[4].goesToKitchen).toBe(false)

    // Apply receipt scan -> updates Kitchen ("Da"), checks off Shopping List, logs spend & history!
    const afterScan = applyReceiptScanToState(
      state,
      {
        items: scanned.items,
        actualSpend: scanned.totalAmount,
        detectedStore: scanned.store,
        updateKitchen: true,
        updateShoppingList: true,
      },
      'Person 1'
    )

    expect(afterScan.shoppingItems.filter((i) => !i.deletedAt && !i.checked)).toHaveLength(0)
    expect(afterScan.pantry.fridgeKeys).toContain('frischkaese')
    expect(afterScan.pantry.fridgeKeys).toContain('tomaten')
    expect(afterScan.pantry.fridgeKeys).toContain('bananen')
    expect(afterScan.pantry.dryStapleKeys).toContain('oregano')
    expect(afterScan.pantry.fridgeKeys).not.toContain('toilettenpapier')
    expect(afterScan.spendHistory[0].amount).toBe(34.85)
    expect(afterScan.spendHistory[0].store).toBe('rewe')
  })

  it('extracts cooking step timers accurately and syncs persistent family notes across phones', () => {
    expect(extractStepTimers('Ofen auf 220 °C vorheizen und 12–14 Min. knusprig backen.')).toEqual([
      { label: '12 Min.', seconds: 720 },
    ])
    expect(extractStepTimers('Mit 250 g Nudeln 20 Minuten köcheln lassen.')).toEqual([
      { label: '20 Min.', seconds: 1200 },
    ])
    expect(extractStepTimers('1,5 Std. sanft schmoren.')).toEqual([
      { label: '90 Min.', seconds: 5400 },
    ])
    expect(formatTimerCountdown(720)).toBe('12:00')
    expect(formatTimerCountdown(65)).toBe('01:05')

    const phoneA = createInitialState('KORB-NOTETEST')
    const phoneB = { ...phoneA }
    const updatedA = applyUpdateRecipeFamilyNote(
      phoneA,
      'spaghetti-bolognese',
      'Für uns reichen 400 g Spaghetti',
      '2026-11-30T12:00:00.000Z'
    )
    const merged = mergeAppStates(phoneB, updatedA)
    const bolo = merged.recipes.find((r) => r.id === 'spaghetti-bolognese')!
    expect(bolo.familyNote).toBe('Für uns reichen 400 g Spaghetti')
    expect(mergedDiffersFromRemote(updatedA, phoneB)).toBe(true)
  })

  it('adds ANY item (Deo + einmal Sprühdeo + custom items) with smart icons, standard amounts, checked reactivation, and Meine Sachen sync', () => {
    // 1. Natural German quick-add phrase parsing
    expect(parseQuickAddEntries('einmal sprühdeo')).toEqual([
      { name: 'Sprühdeo', explicitAmount: 1, explicitUnit: undefined, specification: undefined },
    ])
    expect(parseQuickAddEntries('Deo und einmal Sprühdeo')).toEqual([
      { name: 'Deo', specification: undefined },
      { name: 'Sprühdeo', explicitAmount: 1, explicitUnit: undefined, specification: undefined },
    ])
    expect(parseQuickAddEntries('500g Erdbeeren, 2x Deo')).toEqual([
      { name: 'Erdbeeren', explicitAmount: 500, explicitUnit: 'g', specification: undefined },
      { name: 'Deo', explicitAmount: 2, explicitUnit: undefined, specification: undefined },
    ])
    expect(parseQuickAddEntries('Mehl 405')[0].name).toBe('Mehl 405')
    expect(parseQuickAddEntries('10er Eier')[0].name).toBe('10er Eier')

    let state = createInitialState('KORB-BRING31')
    state = { ...state, plannedMeals: [], shoppingItems: [] }

    // 2. Adding "Deo" AND "einmal sprühdeo" keeps BOTH distinct on the open shopping list!
    state = applyAddShoppingItem(state, { name: 'Deo', sourceType: 'staple' }, 'Person 1').nextState
    state = applyAddShoppingItem(state, { name: 'einmal sprühdeo', sourceType: 'staple' }, 'Person 1').nextState

    const open = state.shoppingItems.filter((i) => !i.deletedAt && !i.checked)
    const deo = open.find((i) => i.normalizedKey === 'deo')
    const spruehdeo = open.find((i) => i.normalizedKey === 'spruehdeo')
    expect(deo).toBeDefined()
    expect(spruehdeo).toBeDefined()
    expect(deo?.name).toBe('Deo')
    expect(deo?.displayAmount).toBe('1 Stk')
    expect(deo?.store).toBe('drogerie')
    expect(spruehdeo?.name).toBe('Sprühdeo')
    expect(spruehdeo?.displayAmount).toBe('1 Stk')
    expect(spruehdeo?.store).toBe('drogerie')
    expect(spruehdeo?.icon).toBe('✨')

    // 3. Re-adding an item that is currently checked ("Im Wagen") brings it right back to open!
    state = {
      ...state,
      shoppingItems: state.shoppingItems.map((i) =>
        i.normalizedKey === 'deo' ? { ...i, checked: true, checkedAt: '2026-11-30T10:00:00Z' } : i
      ),
    }
    expect(state.shoppingItems.filter((i) => !i.checked)).toHaveLength(1)
    state = applyAddShoppingItem(state, { name: 'Deo', sourceType: 'staple' }, 'Person 1').nextState
    const reactivatedDeo = state.shoppingItems.find((i) => i.normalizedKey === 'deo' && !i.checked)
    expect(reactivatedDeo).toBeDefined()
    expect(state.shoppingItems.filter((i) => i.normalizedKey === 'deo')).toHaveLength(1)

    // 4. Smart stem inference ("Wunderkerzen" -> '🕯️') AND completely unknown custom items ("Schnürsenkel" -> '📦', never lettuce '🥬')
    // are both learned into "Meine Sachen" (customItems), remember user icon edits, and sync across phones!
    state = applyAddShoppingItem(
      state,
      { name: 'Wunderkerzen', sourceType: 'staple' },
      'Person 1',
      '2026-11-30T11:00:00.000Z'
    ).nextState
    expect(state.shoppingItems.find((i) => i.normalizedKey === 'wunderkerzen')?.icon).toBe('🕯️')

    state = applyAddShoppingItem(
      state,
      { name: 'Schnürsenkel', sourceType: 'staple' },
      'Person 1',
      '2026-11-30T11:01:00.000Z'
    ).nextState
    const sn = state.shoppingItems.find((i) => i.normalizedKey === 'schnuersenkel')!
    expect(sn.icon).toBe('📦')
    expect(sn.displayAmount).toBe('1 Stk')
    expect(state.customItems?.some((c) => c.id === 'schnuersenkel')).toBe(true)

    // User customizes icon & amount in EditShoppingItemModal -> saved into customItems template
    const phoneA = applyUpdateShoppingItem(
      state,
      sn.id,
      { icon: '✨', amount: 2, unit: 'Pack.' },
      '2026-11-30T11:05:00.000Z'
    )
    const phoneB = createInitialState('KORB-BRING31')
    const merged = mergeAppStates(phoneB, phoneA)
    const syncedCustom = merged.customItems?.find((c) => c.id === 'schnuersenkel')
    expect(syncedCustom?.icon).toBe('✨')
    expect(syncedCustom?.defaultAmount).toBe(2)
    expect(syncedCustom?.defaultUnit).toBe('Pack.')
  })
})

describe('Speisekorb v3.2 — speisekorb_state_v2 Migrations & Backup Integrity', () => {
  it('migrates legacy v1 payloads cleanly to v2, rebuilds shopping items, clamps settings, and populates missing defaults', () => {
    const legacyV1 = {
      version: 1,
      household: {
        name: 'Alte WG',
        code: 'wg-legacy99',
        members: [],
      },
      settings: {
        peopleCount: 42,
        daysCount: -2,
        planLayout: 'invalid',
        mealMode: 'three_meals',
        budgetEnabled: true,
        weeklyBudget: 2,
        budgetTier: 'basic',
        supermarket: 'unknown-chain',
      },
      plannedMeals: [
        {
          id: 'p-legacy-1',
          recipeId: 'spaghetti-bolognese',
          dayIndex: 0,
          slot: 'main',
          servings: 4,
          updatedAt: '2026-01-10T10:00:00.000Z',
        },
      ],
      shoppingItems: [
        {
          id: 'manual-init-2',
          name: 'Küchenrolle',
          normalizedKey: 'kuechenrolle',
          amount: 1,
          unit: 'Pack.',
          category: 'household',
          store: 'drogerie',
          checked: false,
          sourceRecipes: [],
          sourceType: 'staple',
          isManual: true,
          icon: '🧻',
          updatedAt: '2026-01-10T10:00:00.000Z',
        },
      ],
      pantry: {
        dryStapleKeys: ['salz'],
        fridgeKeys: ['butter'],
      },
      purchaseHistory: Array.from({ length: 650 }, (_, i) => ({
        id: `h-${i}`,
        itemName: 'Milch',
        normalizedKey: 'milch',
        category: 'dairy',
        icon: '🥛',
        quantity: 1,
        sourceType: 'staple',
        purchasedAt: new Date(Date.UTC(2026, 0, 1) + i * 3600_000).toISOString(),
      })),
      spendHistory: Array.from({ length: 80 }, (_, i) => ({
        id: `s-${i}`,
        date: new Date(Date.UTC(2026, 0, 1) + i * 86400_000).toISOString(),
        amount: 25,
        store: 'rewe',
        itemCount: 8,
      })),
    }

    const migrated = migrateAppState(legacyV1)!
    expect(migrated).not.toBeNull()
    expect(migrated.version).toBe(2)
    expect(migrated.household.code).toBe('WG-LEGACY99')
    expect(migrated.household.members).toHaveLength(1)
    expect(migrated.settings.peopleCount).toBe(12)
    expect(migrated.settings.daysCount).toBe(1)
    expect(migrated.settings.planLayout).toBe('flexible')
    expect(migrated.settings.mealMode).toBe('three_meals')
    expect(migrated.settings.weeklyBudget).toBe(10)
    expect(migrated.settings.supermarket).toBe('rewe')
    expect(migrated.pantry.itemTimestamps).toEqual({})
    expect(migrated.customItems).toEqual([])
    expect(migrated.weekTemplates.length).toBeGreaterThan(0)
    expect(migrated.purchaseHistory).toHaveLength(600)
    expect(migrated.spendHistory).toHaveLength(60)
    // v1 migration rebuilt recipe auto items AND migrated Küchenrolle to supermarket
    expect(migrated.shoppingItems.some((i) => i.normalizedKey === 'spaghetti')).toBe(true)
    expect(migrated.shoppingItems.find((i) => i.id === 'manual-init-2')?.store).toBe('supermarket')
  })

  it('preserves user-edited starter recipes while rejecting corrupt or incomplete backup payloads', () => {
    const base = createInitialState('KORB-MIGR22')
    const editedBolo = {
      ...base.recipes.find((r) => r.id === 'spaghetti-bolognese')!,
      tags: ['Pasta', 'Süß'],
      familyNote: 'Immer mit extra Knoblauch',
      updatedAt: '2026-10-01T12:00:00.000Z',
    }
    const stateWithEditedStarter = {
      ...base,
      recipes: base.recipes.map((r) => (r.id === 'spaghetti-bolognese' ? editedBolo : r)),
    }

    const envelope = serializeBackup(stateWithEditedStarter)
    const restored = parseBackupJson(envelope)
    const bolo = restored.recipes.find((r) => r.id === 'spaghetti-bolognese')!
    expect(bolo.familyNote).toBe('Immer mit extra Knoblauch')
    expect(bolo.tags).toEqual(['Pasta', 'Süß'])

    expect(migrateAppState({})).toBeNull()
    expect(migrateAppState({ household: { name: 'X' } })).toBeNull()
    expect(() => parseBackupJson('{not valid json')).toThrow('Ungültige JSON-Datei.')
    expect(() => parseBackupJson('{"foo":"bar"}')).toThrow('kein gültiges Speisekorb-Backup')
  })
})

describe('Speisekorb v3.2 — Advanced CRDT Merge & Offline Convergence', () => {
  it('converges deterministically in both directions across concurrent shopping, basics, collections & templates edits', () => {
    const t0 = '2026-11-28T09:00:00.000Z'
    const t1 = '2026-12-01T10:00:00.000Z'
    const t2 = '2026-12-01T10:05:00.000Z'

    const rawBase = createInitialState('KORB-CRDT32')
    const base = {
      ...rawBase,
      updatedAt: t0,
      shoppingItems: rawBase.shoppingItems.map((i) => ({ ...i, updatedAt: t0 })),
      plannedMeals: rawBase.plannedMeals.map((m) => ({ ...m, updatedAt: t0 })),
    }
    const phoneA = structuredClone(base)
    const phoneB = structuredClone(base)

    // Phone A checks off Frischkäse and adds a vote
    const fk = phoneA.shoppingItems.find((i) => i.normalizedKey === 'frischkaese')!
    phoneA.shoppingItems = phoneA.shoppingItems.map((i) =>
      i.id === fk.id ? { ...i, checked: true, checkedAt: t1, updatedAt: t1 } : i
    )
    phoneA.votes = { ...phoneA.votes, 'ofengemuese-feta': ['m1'] }
    phoneA.updatedAt = t1

    // Phone B adds a custom collection and edits Küchenrolle amount
    const kr = phoneB.shoppingItems.find((i) => i.normalizedKey === 'kuechenrolle')!
    phoneB.shoppingItems = phoneB.shoppingItems.map((i) =>
      i.id === kr.id ? { ...i, amount: 2, displayAmount: '2 Pack.', updatedAt: t2 } : i
    )
    phoneB.basicCollections = [
      {
        id: 'col-grill',
        name: 'Grillabend',
        description: '2 Basics',
        emoji: '🔥',
        items: [{ name: 'Baguette', category: 'bakery', icon: '🥖', amount: 2, unit: 'Stk' }],
        updatedAt: t2,
      },
      ...phoneB.basicCollections,
    ]
    phoneB.updatedAt = t2

    const mergedAB = mergeAppStates(phoneA, phoneB)
    const mergedBA = mergeAppStates(phoneB, phoneA)

    expect(mergedAB.shoppingItems.find((i) => i.id === fk.id)?.checked).toBe(true)
    expect(mergedBA.shoppingItems.find((i) => i.id === fk.id)?.checked).toBe(true)
    expect(mergedAB.shoppingItems.find((i) => i.id === kr.id)?.amount).toBe(2)
    expect(mergedBA.shoppingItems.find((i) => i.id === kr.id)?.amount).toBe(2)
    expect(mergedAB.basicCollections.some((c) => c.id === 'col-grill')).toBe(true)
    expect(mergedBA.basicCollections.some((c) => c.id === 'col-grill')).toBe(true)
    expect(mergedAB.votes['ofengemuese-feta']).toEqual(['m1'])
    expect(mergedBA.votes['ofengemuese-feta']).toEqual(['m1'])

    // Order-independent convergence check: AB and BA must have identical fingerprints!
    expect(mergedDiffersFromRemote(mergedAB, mergedBA)).toBe(false)
    expect(mergedDiffersFromRemote(mergedAB, phoneB)).toBe(true)
  })

  it('prevents stale offline dismissedAutoKeys from swallowing newly replanned meals and resolves tombstone ties safely', () => {
    const t0 = '2026-11-28T08:00:00.000Z'
    const t1 = '2026-11-28T09:00:00.000Z'
    const t2 = '2026-11-29T10:00:00.000Z'
    const oldTombstone = '2026-10-01T10:00:00.000Z'

    const base = { ...createInitialState('KORB-DISM32'), updatedAt: t0, plannedMeals: [], shoppingItems: [] }

    // Phone A (older offline state at t1) still had 'spaghetti' dismissed from last week + a >14d old tombstone
    const phoneA = {
      ...structuredClone(base),
      updatedAt: t1,
      dismissedAutoKeys: ['spaghetti'],
      shoppingItems: [
        {
          id: 'manual-old-tomb',
          name: 'Alt',
          normalizedKey: 'alt',
          category: 'pantry' as const,
          store: 'supermarket' as const,
          checked: false,
          sourceRecipes: [],
          sourceType: 'manual' as const,
          isManual: true,
          icon: '📦',
          updatedAt: oldTombstone,
          deletedAt: oldTombstone,
        },
      ],
    }

    // Phone B at t2 plans Spaghetti Bolognese fresh (dismissedAutoKeys cleared for its ingredients)
    const phoneB = {
      ...applySavePlanFromDetail(
        structuredClone(base),
        { recipeId: 'spaghetti-bolognese', servings: 4, dayIndex: 0, slot: 'main', note: '' },
        'Person 1',
        t2
      ),
      updatedAt: t2,
    }

    const merged = mergeAppStates(phoneA, phoneB)
    expect(merged.dismissedAutoKeys).not.toContain('spaghetti')
    expect(merged.shoppingItems.some((i) => !i.deletedAt && i.normalizedKey === 'spaghetti')).toBe(
      true
    )
    // >14 day tombstone pruned cleanly
    expect(merged.shoppingItems.some((i) => i.id === 'manual-old-tomb')).toBe(false)

    // Exact timestamp tie: tombstone wins over non-tombstone in both merge orders
    const itemLive = {
      id: 'tie-item',
      name: 'Kaffee',
      normalizedKey: 'kaffee',
      category: 'pantry' as const,
      store: 'supermarket' as const,
      checked: false,
      sourceRecipes: [],
      sourceType: 'manual' as const,
      isManual: true,
      icon: '☕',
      updatedAt: t2,
    }
    const itemDeleted = { ...itemLive, deletedAt: t2 }
    const tieA = { ...structuredClone(base), updatedAt: t2, shoppingItems: [itemLive] }
    const tieB = { ...structuredClone(base), updatedAt: t2, shoppingItems: [itemDeleted] }
    expect(mergeAppStates(tieA, tieB).shoppingItems.find((i) => i.id === 'tie-item')?.deletedAt).toBe(t2)
    expect(mergeAppStates(tieB, tieA).shoppingItems.find((i) => i.id === 'tie-item')?.deletedAt).toBe(t2)
  })
})

describe('Speisekorb v3.2 — Purchase History, Receipt & Kitchen Matcher Integration', () => {
  it('feeds freshly checked-off cart items and recent purchases directly into recipe matches & dynamic fridge ideas', () => {
    const now = new Date('2026-11-30T14:00:00.000Z')
    const oneHourAgo = '2026-11-30T13:00:00.000Z'
    const twoDaysAgo = '2026-11-28T13:00:00.000Z'
    const yesterday = '2026-11-29T18:00:00.000Z'

    let state = createInitialState('KORB-FRESH32')
    state = {
      ...state,
      plannedMeals: [],
      shoppingItems: [],
      purchaseHistory: [],
      pantry: {
        dryStapleKeys: ['salz', 'pfeffer', 'olivenoel'],
        fridgeKeys: [],
        itemTimestamps: {},
        updatedAt: twoDaysAgo,
      },
    }

    // 1. User checks off Lachs, Brokkoli & Toilettenpapier in the store ("Im Wagen") without completing yet
    state = applyAddShoppingItem(state, { name: 'Lachs', sourceType: 'staple' }, 'Person 1', oneHourAgo).nextState
    state = applyAddShoppingItem(state, { name: 'Brokkoli', sourceType: 'staple' }, 'Person 1', oneHourAgo).nextState
    state = applyAddShoppingItem(state, { name: 'Toilettenpapier', sourceType: 'staple' }, 'Person 1', oneHourAgo).nextState
    state = {
      ...state,
      shoppingItems: state.shoppingItems.map((i) => ({
        ...i,
        checked: true,
        checkedAt: oneHourAgo,
        updatedAt: oneHourAgo,
      })),
    }

    // 2. Also add a 2-day-old purchase of Paprika that was ALREADY cooked/removed yesterday
    state = {
      ...state,
      purchaseHistory: [
        {
          id: 'hist-paprika-old',
          itemName: 'Paprika',
          normalizedKey: 'paprika',
          category: 'produce',
          icon: '🫑',
          quantity: 2,
          unit: 'Stk',
          sourceType: 'staple',
          purchasedAt: twoDaysAgo,
        },
      ],
      pantry: updatePantryWithTimestamps(state.pantry, { removeFridge: ['paprika'] }, yesterday),
    }

    const recent = getRecentlyBoughtItems(state.purchaseHistory, state.shoppingItems, state.pantry, {
      now,
    })
    expect(recent.map((r) => r.normalizedKey)).toContain('lachs')
    expect(recent.map((r) => r.normalizedKey)).toContain('brokkoli')
    // Non-edible household items and already-consumed pantry items are cleanly excluded!
    expect(recent.map((r) => r.normalizedKey)).not.toContain('toilettenpapier')
    expect(recent.map((r) => r.normalizedKey)).not.toContain('paprika')

    // 3. Kitchen matcher immediately boosts "Lachs mit Reis & Brokkoli" and highlights fresh buys!
    const matches = matchRecipesToKitchen(state.recipes, state.pantry, ['leftovers'], {
      purchaseHistory: state.purchaseHistory,
      shoppingItems: state.shoppingItems,
      now,
    })
    const salmonMatch = matches.find((m) => m.recipe.id === 'lachs-reis-brokkoli')!
    expect(salmonMatch.haveRecentCount).toBeGreaterThanOrEqual(2)
    expect(salmonMatch.reasons.some((r) => r.includes('Frisch:'))).toBe(true)
    expect(matches[0].recipe.id).toBe('lachs-reis-brokkoli')

    // 4. Dynamic fridge recipe also builds immediately from freshly checked items!
    const dynamic = buildDynamicFridgeRecipe(state.pantry, ['leftovers'], 2, {
      purchaseHistory: state.purchaseHistory,
      shoppingItems: state.shoppingItems,
      now,
    })
    expect(dynamic).not.toBeNull()
    expect(dynamic?.title).toContain('Lachs')
    expect(dynamic?.title).toContain('Brokkoli')
  })

  it('recognizes household customItems on scanned receipts, uses O(1) catalog index, and persists shopping UI prefs', () => {
    const customItems = [
      {
        id: 'barista-haferdrink',
        name: 'Barista Haferdrink',
        icon: '🥛',
        defaultAmount: 2,
        defaultUnit: 'l' as const,
        category: 'dairy' as const,
        store: 'supermarket' as const,
        updatedAt: '2026-11-30T10:00:00.000Z',
      },
    ]

    const extracted = sanitizeReceiptExtraction(
      {
        store: 'REWE',
        totalAmount: 12.5,
        items: [{ rawLabel: 'OATLY BARISTA', name: 'Barista Haferdrink', quantity: 2 }],
      },
      [],
      customItems
    )
    expect(extracted.items[0].name).toBe('Barista Haferdrink')
    expect(extracted.items[0].category).toBe('dairy')
    expect(extracted.items[0].unit).toBe('l')

    // Pre-indexed catalog lookups match exact names & German synonyms accurately
    expect(getCatalogItemByNormKey('frischkaese')?.name).toBe('Frischkäse')
    expect(lookupCatalogItem('Karotten')?.name).toBe('Möhren')
    expect(lookupCatalogItem('ei')).toBeUndefined()

    // Shopping UI preferences (Laden-Modus + Listen-/Kachel-Ansicht) round-trip cleanly
    saveShoppingUiPrefs({ viewMode: 'list', storeMode: true })
    expect(loadShoppingUiPrefs()).toEqual({ viewMode: 'list', storeMode: true })
    saveShoppingUiPrefs({ viewMode: 'tiles', storeMode: false })
    expect(loadShoppingUiPrefs()).toEqual({ viewMode: 'tiles', storeMode: false })
  })

  it('keeps German catalog synonyms consistent across auto shopping list, quick-add pantry sync, and cooking', () => {
    const t0 = '2026-11-30T10:00:00.000Z'
    const t1 = '2026-11-30T10:05:00.000Z'
    const t2 = '2026-11-30T10:10:00.000Z'

    let state = createInitialState('KORB-SYNONYM')
    state = {
      ...state,
      plannedMeals: [],
      shoppingItems: [],
      pantry: {
        dryStapleKeys: ['salz', 'pfeffer', 'olivenoel'],
        fridgeKeys: ['lachs', 'karotten'],
        itemTimestamps: { lachs: t0, karotten: t0 },
        updatedAt: t0,
      },
    }

    // 1. Planning "Lachs mit Reis & Brokkoli" while "lachs" is in fridge suppresses duplicate "Lachsfilet"
    const plannedMeal: PlannedMeal = {
      id: 'plan-syn-1',
      recipeId: 'lachs-reis-brokkoli',
      dayIndex: 0,
      slot: 'main',
      servings: 2,
      addedBy: 'Person 1',
      cooked: false,
      updatedAt: t0,
    }
    const synced = buildSyncedShoppingList(
      [plannedMeal],
      state.recipes,
      state.pantry,
      [],
      []
    )
    expect(synced.some((i) => i.normalizedKey === 'lachsfilet')).toBe(false)
    expect(synced.some((i) => i.normalizedKey === 'brokkoli')).toBe(true)

    // 2. Cooking the planned meal with "Lachsfilet" consumes synonym "lachs" from fridgeKeys
    const cookedState = applyToggleMealCooked(
      { ...state, plannedMeals: [plannedMeal], shoppingItems: synced },
      plannedMeal.id,
      t1
    )
    expect(cookedState.pantry.fridgeKeys).not.toContain('lachs')
    expect(cookedState.pantry.fridgeKeys).toContain('karotten')

    // 3. Adding "Möhren" to shopping list removes synonym "karotten" from fridgeKeys
    const afterAddMoehren = applyAddShoppingItem(
      cookedState,
      { name: 'Möhren', sourceType: 'staple' },
      'Person 1',
      t2
    ).nextState
    expect(afterAddMoehren.pantry.fridgeKeys).not.toContain('karotten')

    // 4. Unchecking "Hab ich da" for "Lachsfilet" in plan detail removes synonym "lachs" from fridgeKeys
    const afterPlanRemove = applySavePlanFromDetail(
      state,
      {
        recipeId: 'lachs-reis-brokkoli',
        servings: 2,
        dayIndex: 1,
        slot: 'main',
        note: '',
        fridgeKeysToRemove: ['lachsfilet'],
      },
      'Person 1',
      t2
    )
    expect(afterPlanRemove.pantry.fridgeKeys).not.toContain('lachs')
    expect(
      afterPlanRemove.shoppingItems.some((i) => !i.deletedAt && i.normalizedKey === 'lachsfilet')
    ).toBe(true)
  })

  it('sanitizes Gemini kitchen photo responses across object & array shapes, splits fridge/dry, and normalizes synonyms', () => {
    const pantry = {
      dryStapleKeys: ['olivenoel'],
      fridgeKeys: ['milch', 'lachs'],
      updatedAt: '2026-11-30T10:00:00.000Z',
    }

    // 1. Structured JSON object with summary, synonyms, spices/oils, and non-food noise
    const structured = sanitizeKitchenPhotoExtraction(
      {
        summary: 'Kühlschrank-Fach mit Gemüse, Milchprodukten und Öl',
        items: [
          { name: 'Karotten', storage: 'fridge', note: 'Bund' },
          { name: 'Möhren', storage: 'fridge' }, // duplicate synonym -> deduplicated!
          { name: 'Lachsfilet', storage: 'fridge' }, // already in pantry via synonym 'lachs'!
          { name: 'Olivenöl', storage: 'fridge' }, // long-lasting oil -> forced to 'dry' + alreadyInPantry!
          { name: 'Oregano', storage: 'dry' },
          { name: 'Tupperdose', storage: 'fridge' }, // container noise -> filtered out!
          { name: 'Kühlschrank', storage: 'fridge' }, // noise -> filtered out!
          { name: 'Hummus', storage: 'fridge', note: 'angebrochen' },
        ],
      },
      pantry
    )

    expect(structured.summary).toContain('Kühlschrank')
    expect(structured.items.map((i) => i.name)).not.toContain('Tupperdose')
    expect(structured.items.map((i) => i.name)).not.toContain('Kühlschrank')
    // Karotten normalized to Möhren and deduplicated
    expect(structured.items.filter((i) => i.name === 'Möhren')).toHaveLength(1)
    expect(structured.items.find((i) => i.name === 'Möhren')?.note).toBe('Bund')
    expect(structured.items.find((i) => i.name === 'Möhren')?.alreadyInPantry).toBe(false)
    // Lachsfilet recognized as already in pantry via 'lachs' synonym
    expect(structured.items.find((i) => i.name === 'Lachsfilet')?.alreadyInPantry).toBe(true)
    // Olivenöl & Oregano cleanly classified as 'dry'
    expect(structured.items.find((i) => i.name === 'Olivenöl')?.storage).toBe('dry')
    expect(structured.items.find((i) => i.name === 'Olivenöl')?.alreadyInPantry).toBe(true)
    expect(structured.items.find((i) => i.name === 'Oregano')?.storage).toBe('dry')
    // Custom food not in catalog still preserved cleanly
    expect(structured.items.find((i) => i.name === 'Hummus')?.note).toBe('angebrochen')

    // 2. Fallback wrapped object shape (previously silently returned []!)
    const wrapped = sanitizeKitchenPhotoExtraction(
      { lebensmittel: ['Paprika', 'Eier', 'Frischkäse'] },
      pantry
    )
    expect(wrapped.items.map((i) => i.name)).toEqual(['Paprika', 'Eier', 'Frischkäse'])

    // 3. Fallback flat string array shape
    const flat = sanitizeKitchenPhotoExtraction(['Tomaten', 'Sojasauce'], pantry)
    expect(flat.items.find((i) => i.name === 'Tomaten')?.storage).toBe('fridge')
    expect(flat.items.find((i) => i.name === 'Sojasauce')?.storage).toBe('dry')
  })
})

describe('Speisekorb v3.3 — Bring!-Parity (Barcode Wallet, Companions, Custom Lists, Urgency & Photos)', () => {
  it('encodes offline compact Code-128C/B loyalty card barcodes and formats card number groups cleanly', () => {
    const encoded = encodeCode128Bars('2401 2345 6789 0123')
    expect(encoded).not.toBeNull()
    expect(encoded!.cleanValue).toBe('2401234567890123')
    expect(encoded!.bars.length).toBeGreaterThan(25)
    // Compact Code-128C: Quiet zones (20) + StartC(11) + 8 pairs*11 + Check(11) + Stop(13) = 143 modules
    expect(encoded!.totalWidth).toBe(143)
    expect(formatCardNumberGroups('2401234567890123')).toBe('2401 2345 6789 0123')

    // Alphanumeric falls back to Code-128B: Quiet(20) + StartB(11) + 9*11 + Check(11) + Stop(13) = 154
    const alpha = encodeCode128Bars('IKEA-9910')
    expect(alpha).not.toBeNull()
    expect(alpha!.totalWidth).toBe(154)

    // Rejects empty or non-ASCII symbols cleanly
    expect(encodeCode128Bars('   ')).toBeNull()
    expect(encodeCode128Bars('ÄÖÜ')).toBeNull()
  })

  it('generates contextual "Passt dazu" companion suggestions excluding items already on the list', () => {
    const base = createInitialState('KORB-COMP33')
    const suggestions = getCompanionSuggestions('Spaghetti', ['parmesan'], base.recipes, 4)
    const names = suggestions.map((s) => s.name)
    expect(names).not.toContain('Parmesan')
    expect(names).not.toContain('Spaghetti')
    expect(names).toContain('Passierte Tomaten')
    expect(names).toContain('Hackfleisch')
  })

  it('isolates custom lists from recipe sync, preserves urgency & product photos, and merges loyalty cards & pings conflict-free', () => {
    const t0 = '2026-11-30T10:00:00.000Z'
    const t1 = '2026-12-01T10:05:00.000Z'
    const t2 = '2026-12-01T10:10:00.000Z'

    let state = createInitialState('KORB-BRING33')
    state = {
      ...state,
      updatedAt: t0,
      plannedMeals: [],
      shoppingItems: [],
      customLists: [
        { id: 'list-baumarkt', name: 'Baumarkt', emoji: '🔧', updatedAt: t0 },
      ],
      loyaltyCards: [],
    }

    // 1. Add item with urgency & product photo on main list, plus separate item on Baumarkt list
    const addMain = applyAddShoppingItem(
      state,
      {
        name: 'Shampoo',
        urgency: 'urgent',
        photo: 'data:image/jpeg;base64,TESTPHOTO123',
        sourceType: 'staple',
      },
      'Anna',
      t1
    )
    state = addMain.nextState

    const addCustom = applyAddShoppingItem(
      state,
      {
        name: 'Dübel 8mm',
        listId: 'list-baumarkt',
        urgency: 'offer',
        sourceType: 'manual',
      },
      'Anna',
      t1
    )
    state = addCustom.nextState

    // Re-running buildSyncedShoppingList keeps custom list item isolated and preserves urgency + photo
    const synced = buildSyncedShoppingList(
      state.plannedMeals,
      state.recipes,
      state.pantry,
      state.shoppingItems,
      state.dismissedAutoKeys
    )
    const shampoo = synced.find((i) => !i.listId && i.normalizedKey === 'shampoo')!
    const duebel = synced.find((i) => i.listId === 'list-baumarkt')!
    expect(shampoo.urgency).toBe('urgent')
    expect(shampoo.photo).toBe('data:image/jpeg;base64,TESTPHOTO123')
    expect(duebel.name).toBe('Dübel 8mm')
    expect(duebel.urgency).toBe('offer')

    // 2. Completing checked items on Baumarkt list leaves checked main-list items untouched!
    const bothChecked = {
      ...state,
      shoppingItems: synced.map((i) => ({ ...i, checked: true, checkedAt: t2, updatedAt: t2 })),
    }
    const afterCustomComplete = applyCompleteShopping(
      bothChecked,
      'Anna',
      undefined,
      t2,
      'list-baumarkt'
    )
    expect(
      afterCustomComplete.shoppingItems.find((i) => i.id === duebel.id)?.deletedAt
    ).toBeDefined()
    expect(
      afterCustomComplete.shoppingItems.find((i) => i.id === shampoo.id)?.deletedAt
    ).toBeUndefined()

    // 3. Moving an item between lists via applyUpdateShoppingItem marks it manual & updates listId
    const moved = applyUpdateShoppingItem(
      state,
      shampoo.id,
      { listId: 'list-baumarkt', urgency: 'whenever' },
      t2
    )
    const movedShampoo = moved.shoppingItems.find((i) => i.id === shampoo.id)!
    expect(movedShampoo.listId).toBe('list-baumarkt')
    expect(movedShampoo.urgency).toBe('whenever')

    // 4. CRDT merge converges customLists, loyaltyCards, and latestPing cleanly in both directions
    const phoneA = {
      ...structuredClone(state),
      updatedAt: t1,
      loyaltyCards: [
        {
          id: 'card-rewe',
          name: 'REWE Bonus',
          cardNumber: '240123456789',
          color: '#CC071E',
          emoji: '🔴',
          updatedAt: t1,
        },
      ],
    }
    const phoneB = {
      ...structuredClone(state),
      updatedAt: t2,
      customLists: [
        ...(state.customLists ?? []),
        { id: 'list-urlaub', name: 'Urlaub', emoji: '🏖️', updatedAt: t2 },
      ],
      household: {
        ...state.household,
        latestPing: {
          id: 'ping-1',
          memberName: 'Lukas',
          message: '🛒 Bin im Laden — noch was?',
          sentAt: t2,
        },
      },
    }

    const mergedAB = mergeAppStates(phoneA, phoneB)
    const mergedBA = mergeAppStates(phoneB, phoneA)
    expect(mergedAB.loyaltyCards?.map((c) => c.id)).toContain('card-rewe')
    expect(mergedBA.loyaltyCards?.map((c) => c.id)).toContain('card-rewe')
    expect(mergedAB.customLists?.map((l) => l.id)).toEqual(
      expect.arrayContaining(['list-baumarkt', 'list-urlaub'])
    )
    expect(mergedAB.household.latestPing?.id).toBe('ping-1')
    expect(mergedBA.household.latestPing?.id).toBe('ping-1')
    expect(mergedDiffersFromRemote(mergedAB, phoneB)).toBe(true)

    // Migration round-trip preserves all v3.3 fields cleanly
    const migrated = migrateAppState(mergedAB)!
    expect(migrated.loyaltyCards).toHaveLength(1)
    expect(migrated.customLists).toHaveLength(2)
    expect(migrated.household.latestPing?.message).toContain('Bin im Laden')
  })

  it('computes exact 1:1 loyalty QR/barcode crop rectangles from full phone screenshots', () => {
    // Uncropped tall Kaufland phone screenshot (1080×2400) centered at 1x zoom in 250×250 QR frame
    const base = computeCropDrawRect({
      naturalWidth: 1080,
      naturalHeight: 2400,
      viewWidth: 250,
      viewHeight: 250,
      zoom: 1,
      panX: 0,
      panY: 0,
      outWidth: 720,
      outHeight: 720,
    })
    expect(base).toEqual({ dx: 198, dy: 0, dw: 324, dh: 720 })

    // Zoomed 3x and panned onto the QR code -> proportional 720×720 output coordinates
    const zoomed = computeCropDrawRect({
      naturalWidth: 1080,
      naturalHeight: 2400,
      viewWidth: 250,
      viewHeight: 250,
      zoom: 3,
      panX: 10,
      panY: -20,
      outWidth: 720,
      outHeight: 720,
    })
    expect(zoomed).toEqual({ dx: -97, dy: -778, dw: 972, dh: 2160 })

    // Clamps degenerate zoom < 1 safely to 1x
    const clamped = computeCropDrawRect({
      naturalWidth: 1000,
      naturalHeight: 1000,
      viewWidth: 250,
      viewHeight: 250,
      zoom: 0.2,
      panX: 0,
      panY: 0,
      outWidth: 720,
      outHeight: 720,
    })
    expect(clamped).toEqual({ dx: 0, dy: 0, dw: 720, dh: 720 })
  })

  it('keeps shopping quantities unbroken, splits Rest/Vorrat onto dedicated lines, labels dm cleanly, detects Instagram URLs, and persists dismissed pings', () => {
    // 1. Clean "dm" market label without "Drogerie"
    expect(STORE_LABELS.drogerie.label).toBe('dm')
    expect(SUPERMARKETS.dm.label).toBe('dm')

    // 2. Non-breaking spaces keep quantity + unit pairs together
    expect(keepUnitsTogether('375 g Rezepte')).toBe('375\u00A0g Rezepte')
    expect(keepUnitsTogether('~125 g Rest für Alltag')).toBe('~125\u00A0g Rest für Alltag')
    expect(keepUnitsTogether('1 Pack. · +2 Stk')).toBe('1\u00A0Pack. · +2\u00A0Stk')

    // 3. Recipe amount, Rest/Vorrat info, specification, and recipe names each get their own line
    const lines = formatShoppingItemMetaLines({
      packHint: '375 g Rezepte · ~125 g Rest für Alltag',
      specification: 'Süßrahm',
      sourceRecipes: ['Spaghetti Bolognese', 'Kartoffelpüree'],
    })
    expect(lines).toEqual([
      { kind: 'recipe', text: '375\u00A0g Rezepte' },
      { kind: 'surplus', text: '~125\u00A0g Rest für Alltag' },
      { kind: 'note', text: 'Süßrahm' },
      { kind: 'source', text: 'Spaghetti Bolognese, Kartoffelpüree' },
    ])

    const pantryLines = formatShoppingItemMetaLines({
      packHint: '1 Glas/Pack. reicht auf Vorrat',
      specification: undefined,
      sourceRecipes: ['Chili con Carne'],
    })
    expect(pantryLines[0]).toEqual({
      kind: 'surplus',
      text: '1\u00A0Glas/Pack. reicht auf Vorrat',
    })

    // 4. Instagram / TikTok URL extraction, detection, and quick ingredient list parsing
    expect(
      normalizeRecipeUrl('Schau dir dieses Reel an https://www.instagram.com/reel/C8xyz123/?igsh=abc!')
    ).toBe('https://www.instagram.com/reel/C8xyz123/?igsh=abc')
    expect(normalizeRecipeUrl('instagram.com/p/ABC123/')).toBe('https://instagram.com/p/ABC123/')
    expect(detectSocialRecipeSource('https://www.instagram.com/reel/C8xyz123/')).toBe('instagram')
    expect(detectSocialRecipeSource('https://vm.tiktok.com/ZGe123/')).toBe('tiktok')
    expect(detectSocialRecipeSource('https://www.chefkoch.de/rezepte/123')).toBeNull()

    const quickIngs = parseQuickIngredientsInput('500 g Gnocchi, 200 g Feta\nBabyspinat, 1 Zwiebel')
    expect(quickIngs.map((i) => `${i.amount} ${i.unit} ${i.name}`)).toEqual([
      '500 g Gnocchi',
      '200 g Feta',
      '200 g Babyspinat',
      '1 Stk Zwiebel',
    ])

    // 5. Dismissing a household ping persists across remounts in localStorage
    const storeMap = new Map<string, string>()
    const origStorage = globalThis.localStorage
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: (k: string) => storeMap.get(k) ?? null,
        setItem: (k: string, v: string) => storeMap.set(k, v),
        removeItem: (k: string) => storeMap.delete(k),
      },
    })
    try {
      expect(loadDismissedPingIds()).toEqual([])
      dismissPingId('ping-42')
      expect(loadDismissedPingIds()).toContain('ping-42')
    } finally {
      Object.defineProperty(globalThis, 'localStorage', {
        configurable: true,
        value: origStorage,
      })
    }
  })

  it('signs valid RFC 8292 VAPID ES256 JWTs and encrypts RFC 8291 aes128gcm Web Push payloads (full decrypt round-trip)', async () => {
    // 1. Generate a real P-256 VAPID keypair and verify ES256 JWT signature & claims
    const vapidPair = await crypto.subtle.generateKey(
      { name: 'ECDSA', namedCurve: 'P-256' },
      true,
      ['sign', 'verify']
    )
    const vapidPubRaw = new Uint8Array(await crypto.subtle.exportKey('raw', vapidPair.publicKey))
    const vapidJwk = await crypto.subtle.exportKey('jwk', vapidPair.privateKey)
    const vapidPublicKey = base64UrlEncode(vapidPubRaw)
    const vapidPrivateKey = vapidJwk.d!

    const { authorization, jwt } = await buildVapidAuthHeader({
      endpoint: 'https://web.push.apple.com/QE123456789',
      vapidPublicKey,
      vapidPrivateKey,
      subject: 'https://piwi072.github.io/speisekorb/',
      nowSeconds: 1_750_000_000,
    })

    expect(authorization).toBe(`vapid t=${jwt}, k=${vapidPublicKey}`)
    const [hdrB64, payB64, sigB64] = jwt.split('.')
    const payload = JSON.parse(new TextDecoder().decode(base64UrlDecode(payB64))) as {
      aud: string
      exp: number
      sub: string
    }
    expect(payload.aud).toBe('https://web.push.apple.com')
    expect(payload.sub).toBe('https://piwi072.github.io/speisekorb/')
    expect(payload.exp).toBe(1_750_000_000 + 12 * 3600)

    const sigBytes = base64UrlDecode(sigB64)
    expect(sigBytes.length).toBe(64)
    const verified = await crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      vapidPair.publicKey,
      new Uint8Array(sigBytes).buffer,
      new TextEncoder().encode(`${hdrB64}.${payB64}`)
    )
    expect(verified).toBe(true)

    // 2. Generate a real recipient browser subscription (ECDH P-256 + 16-byte auth secret)
    const uaPair = await crypto.subtle.generateKey(
      { name: 'ECDH', namedCurve: 'P-256' },
      true,
      ['deriveBits']
    )
    const uaPubRaw = new Uint8Array(await crypto.subtle.exportKey('raw', uaPair.publicKey))
    const authSecret = crypto.getRandomValues(new Uint8Array(16))

    const originalJson = JSON.stringify({
      title: '💬 Lukas',
      body: '🏬 Bin gerade im Laden — brauchst du noch spontan etwas?',
    })
    const encrypted = await encryptWebPushPayload(
      new TextEncoder().encode(originalJson),
      base64UrlEncode(uaPubRaw),
      base64UrlEncode(authSecret)
    )

    // Parse RFC 8188 header: salt(16) || rs(4) || idlen(1) || as_public(65) || ciphertext
    const salt = encrypted.slice(0, 16)
    const rs = new DataView(encrypted.buffer, encrypted.byteOffset + 16, 4).getUint32(0, false)
    const idLen = encrypted[20]
    expect(rs).toBe(4096)
    expect(idLen).toBe(65)
    const asPubRaw = encrypted.slice(21, 21 + idLen)
    const ciphertext = encrypted.slice(21 + idLen)

    // Independent receiver-side RFC 8291 decryption using recipient private key
    const asPubKey = await crypto.subtle.importKey(
      'raw',
      new Uint8Array(asPubRaw).buffer,
      { name: 'ECDH', namedCurve: 'P-256' },
      false,
      []
    )
    const sharedSecret = new Uint8Array(
      await crypto.subtle.deriveBits({ name: 'ECDH', public: asPubKey }, uaPair.privateKey, 256)
    )
    const enc = new TextEncoder()
    const keyInfoPrefix = enc.encode('WebPush: info\0')
    const keyInfo = new Uint8Array(keyInfoPrefix.length + uaPubRaw.length + asPubRaw.length)
    keyInfo.set(keyInfoPrefix, 0)
    keyInfo.set(uaPubRaw, keyInfoPrefix.length)
    keyInfo.set(asPubRaw, keyInfoPrefix.length + uaPubRaw.length)

    const hkdfSecretKey = await crypto.subtle.importKey(
      'raw',
      new Uint8Array(sharedSecret).buffer,
      'HKDF',
      false,
      ['deriveBits']
    )
    const ikm = new Uint8Array(
      await crypto.subtle.deriveBits(
        { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(authSecret).buffer, info: keyInfo.buffer },
        hkdfSecretKey,
        256
      )
    )
    const hkdfIkmKey = await crypto.subtle.importKey('raw', ikm.buffer, 'HKDF', false, ['deriveBits'])
    const cek = new Uint8Array(
      await crypto.subtle.deriveBits(
        { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(salt).buffer, info: enc.encode('Content-Encoding: aes128gcm\0') },
        hkdfIkmKey,
        128
      )
    )
    const nonce = new Uint8Array(
      await crypto.subtle.deriveBits(
        { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(salt).buffer, info: enc.encode('Content-Encoding: nonce\0') },
        hkdfIkmKey,
        96
      )
    )
    const aesKey = await crypto.subtle.importKey('raw', cek.buffer, { name: 'AES-GCM' }, false, [
      'decrypt',
    ])
    const decryptedPadded = new Uint8Array(
      await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: nonce.buffer, tagLength: 128 },
        aesKey,
        new Uint8Array(ciphertext).buffer
      )
    )
    expect(decryptedPadded[decryptedPadded.length - 1]).toBe(0x02)
    const decodedText = new TextDecoder().decode(decryptedPadded.slice(0, -1))
    expect(decodedText).toBe(originalJson)
  })
})

describe('Speisekorb v3.4 — Resilient Offline Sync, Auto-Reconnect & Zero Duplicate Suggestions', () => {
  it('computes capped exponential reconnect backoff delays (4s -> 8s -> 15s -> 30s)', () => {
    expect(computeReconnectDelayMs(-1)).toBe(4000)
    expect(computeReconnectDelayMs(0)).toBe(4000)
    expect(computeReconnectDelayMs(1)).toBe(8000)
    expect(computeReconnectDelayMs(2)).toBe(15000)
    expect(computeReconnectDelayMs(3)).toBe(30000)
    expect(computeReconnectDelayMs(10)).toBe(30000)
  })

  it('aborts hanging network requests cleanly via createTimedFetch and passes fast responses through', async () => {
    const fastFetch = createTimedFetch(200, async () => new Response('ok', { status: 200 }))
    const okRes = await fastFetch('https://example.test/fast')
    expect(okRes.status).toBe(200)

    const hangingFetch = createTimedFetch(
      35,
      (_input, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(new Error('Request aborted on timeout'))
          })
        })
    )
    await expect(hangingFetch('https://example.test/hang')).rejects.toThrow(/aborted/i)
  })

  it('deduplicates Zuletzt items against Wochen-Basics, Meine Sachen & Fällig keys', () => {
    const history = [
      {
        id: 'p1',
        itemName: 'Milch',
        normalizedKey: 'milch',
        category: 'dairy' as const,
        icon: '🥛',
        quantity: 1,
        unit: 'l' as const,
        sourceType: 'staple' as const,
        purchasedAt: '2026-11-30T12:00:00.000Z',
      },
      {
        id: 'p2',
        itemName: 'Eier',
        normalizedKey: 'eier',
        category: 'dairy' as const,
        icon: '🥚',
        quantity: 6,
        unit: 'Stk' as const,
        sourceType: 'staple' as const,
        purchasedAt: '2026-11-30T11:00:00.000Z',
      },
      {
        id: 'p3',
        itemName: 'Pesto',
        normalizedKey: 'pesto',
        category: 'pantry' as const,
        icon: '🫙',
        quantity: 1,
        unit: 'Stk' as const,
        sourceType: 'staple' as const,
        purchasedAt: '2026-11-30T10:00:00.000Z',
      },
    ]

    const filtered = getRecentUniquePurchases(history, [], 10, ['milch', 'eier'])
    expect(filtered.map((r) => r.normalizedKey)).toEqual(['pesto'])
  })

  it('activates Laden-Modus reliably on checking an item and auto-closes when the cart becomes empty', () => {
    // 1. Fresh app with 0 items in cart: auto mode stays inactive
    expect(isStoreModeActive('off', 0)).toBe(false)
    expect(isStoreModeActive('auto', 0)).toBe(false)

    // 2. Checking off an open item always enters 'auto' Laden-Modus
    const afterFirstCheck = nextStoreModeAfterToggle('off', false, 0)
    expect(afterFirstCheck).toBe('auto')
    expect(isStoreModeActive(afterFirstCheck, 1)).toBe(true)

    // 3. Unchecking one item when another is still in cart keeps Laden-Modus open
    const afterPartialUncheck = nextStoreModeAfterToggle('auto', true, 2)
    expect(afterPartialUncheck).toBe('auto')
    expect(isStoreModeActive(afterPartialUncheck, 1)).toBe(true)

    // 4. Unchecking the LAST item (accidental tap) automatically closes Laden-Modus
    const afterLastUncheck = nextStoreModeAfterToggle('auto', true, 1)
    expect(afterLastUncheck).toBe('off')
    expect(isStoreModeActive(afterLastUncheck, 0)).toBe(false)

    // 5. Manually starting Laden-Modus with 0 items stays active until first check & later empty
    expect(isStoreModeActive('manual', 0)).toBe(true)
    const promoted = nextStoreModeAfterToggle('manual', false, 0)
    expect(promoted).toBe('auto')
    expect(nextStoreModeAfterToggle(promoted, true, 1)).toBe('off')
    // Even unchecking last item directly from 'manual' closes cleanly
    expect(nextStoreModeAfterToggle('manual', true, 1)).toBe('off')
  })

  it('auto-detects a QR code inside a tall phone screenshot (ignoring colored app banners) and centers the crop frame', () => {
    const w = 240
    const h = 500
    const rgba = new Uint8ClampedArray(w * h * 4)

    // Fill clean white background
    for (let i = 0; i < rgba.length; i += 4) {
      rgba[i] = 250
      rgba[i + 1] = 250
      rgba[i + 2] = 250
      rgba[i + 3] = 255
    }

    // Draw red Kaufland-style top header bar (y = 0..70) — must be ignored!
    for (let y = 0; y < 70; y++) {
      for (let x = 0; x < w; x++) {
        const idx = (y * w + x) * 4
        rgba[idx] = 225
        rgba[idx + 1] = 15
        rgba[idx + 2] = 25
      }
    }

    // Draw crisp 100x100 black-and-white QR checkerboard at x=70..170, y=180..280 (module=4px)
    for (let y = 180; y < 280; y++) {
      for (let x = 70; x < 170; x++) {
        const isBlack = (Math.floor((x - 70) / 4) + Math.floor((y - 180) / 4)) % 2 === 0
        if (isBlack) {
          const idx = (y * w + x) * 4
          rgba[idx] = 15
          rgba[idx + 1] = 15
          rgba[idx + 2] = 15
        }
      }
    }

    const box = findHighContrastCodeBox(rgba, w, h)
    expect(box).not.toBeNull()
    expect(box!.kind).toBe('qr')
    expect(box!.x).toBeGreaterThanOrEqual(55)
    expect(box!.x).toBeLessThanOrEqual(82)
    expect(box!.y).toBeGreaterThanOrEqual(165)
    expect(box!.y).toBeLessThanOrEqual(192)
    expect(box!.width).toBeGreaterThanOrEqual(85)
    expect(box!.height).toBeGreaterThanOrEqual(85)

    // Verify computeAutoCropFraming centers the detected QR box in a 250x250 viewport
    const framing = computeAutoCropFraming({
      naturalWidth: 1200,
      naturalHeight: 2500,
      box: { x: 350, y: 900, width: 500, height: 500, kind: 'qr' },
      viewWidth: 250,
      viewHeight: 250,
    })
    expect(framing.aspect).toBe('qr')
    expect(framing.zoom).toBeGreaterThan(3.5)

    const rect = computeCropDrawRect({
      naturalWidth: 1200,
      naturalHeight: 2500,
      viewWidth: 250,
      viewHeight: 250,
      zoom: framing.zoom,
      panX: framing.panX,
      panY: framing.panY,
      outWidth: 250,
      outHeight: 250,
    })
    // QR center (600, 1150) should map right to viewport center (125, 125) within ~2px rounding!
    const mappedCenterX = rect.dx + (600 / 1200) * rect.dw
    const mappedCenterY = rect.dy + (1150 / 2500) * rect.dh
    expect(Math.abs(mappedCenterX - 125)).toBeLessThanOrEqual(2)
    expect(Math.abs(mappedCenterY - 125)).toBeLessThanOrEqual(2)
  })

  it('encodes exact EAN-13, EAN-8, and compact Code-128C loyalty barcodes + detects 1D barcode screenshots', () => {
    // GS1 check digits & validators
    expect(computeEanCheckDigit('400638133393')).toBe(1)
    expect(isValidEan13('4006 3813 3393 1')).toBe(true)
    expect(isValidEan13('4006381333939')).toBe(false)
    expect(computeEanCheckDigit('9638507')).toBe(4)
    expect(isValidEan8('96385074')).toBe(true)

    // Exact EAN-13: 11 left quiet + 95 data/guard + 7 right quiet = 113 modules, with tall guard bars
    const ean13 = encodeEan13Bars('4006381333931')
    expect(ean13).not.toBeNull()
    expect(ean13!.format).toBe('EAN-13')
    expect(ean13!.totalWidth).toBe(113)
    expect(ean13!.bars.filter((b) => b.tall).length).toBe(6) // 2 left + 2 center + 2 right guard bars

    // Exact EAN-8: 7 + 67 + 7 = 81 modules
    const ean8 = encodeEan8Bars('96385074')
    expect(ean8).not.toBeNull()
    expect(ean8!.format).toBe('EAN-8')
    expect(ean8!.totalWidth).toBe(81)

    // Auto-selector picks EAN-13 for valid 13-digit cards & allows explicit Code 128 switch
    expect(encodeLoyaltyBarcode('4006381333931')?.format).toBe('EAN-13')
    expect(encodeLoyaltyBarcode('4006381333931', 'code128')?.format).toBe('Code 128')

    // Compact Code-128C for 16-digit PAYBACK card (143 modules vs 231 for Code-128B!)
    const payback = encodeLoyaltyBarcode('2401 2345 6789 0123')
    expect(payback).not.toBeNull()
    expect(payback!.format).toBe('Code 128')
    expect(payback!.totalWidth).toBe(143)

    // Odd-length numeric & alphanumeric cards stay valid in Code-128
    const oddNumeric = encodeCode128Bars('1234567')
    expect(oddNumeric).not.toBeNull()
    expect(oddNumeric!.format).toBe('Code 128')
    const alpha = encodeLoyaltyBarcode('IKEA-9910')
    expect(alpha).not.toBeNull()
    expect(alpha!.format).toBe('Code 128')

    // Synthesize a 300x520 phone screenshot with a wide 1D vertical-stripe barcode (PAYBACK / REWE)
    const w = 300
    const h = 520
    const rgba = new Uint8ClampedArray(w * h * 4)
    rgba.fill(255)
    // Blue PAYBACK banner at top
    for (let y = 0; y < 80; y++) {
      for (let x = 0; x < w; x++) {
        const idx = (y * w + x) * 4
        rgba[idx] = 0
        rgba[idx + 1] = 70
        rgba[idx + 2] = 170
      }
    }
    // Draw realistic 1D barcode bars from x=40..260, y=220..290 using our actual EAN-13 bars!
    for (const bar of ean13!.bars) {
      const bx0 = 40 + bar.x * 2
      const bx1 = Math.min(w, bx0 + bar.width * 2)
      for (let y = 220; y < 290; y++) {
        for (let x = bx0; x < bx1; x++) {
          const idx = (y * w + x) * 4
          rgba[idx] = 12
          rgba[idx + 1] = 12
          rgba[idx + 2] = 12
        }
      }
    }

    const detected = findHighContrastCodeBox(rgba, w, h)
    expect(detected).not.toBeNull()
    expect(detected!.kind).toBe('barcode')
    expect(detected!.width).toBeGreaterThanOrEqual(150)
    expect(detected!.height).toBeGreaterThanOrEqual(50)
    expect(detected!.y).toBeGreaterThanOrEqual(200)
    expect(detected!.y).toBeLessThanOrEqual(235)
  })

  it('cancels an active shopping trip in one action, returning all checked items back to open list cleanly', () => {
    const t0 = '2026-12-01T10:00:00.000Z'
    const t1 = '2026-12-01T10:15:00.000Z'
    const base = createInitialState('KORB-CNCL01')
    base.household.activeShopper = {
      memberName: 'Person 1',
      startedAt: t0,
      store: 'rewe',
    }
    // Check 2 items on main list and 1 item on a separate custom list
    const mainIds = base.shoppingItems.slice(0, 2).map((i) => i.id)
    base.shoppingItems = [
      ...base.shoppingItems.map((i) =>
        mainIds.includes(i.id) ? { ...i, checked: true, checkedAt: t0, updatedAt: t0 } : i
      ),
      {
        id: 'ikea-checked-1',
        name: 'Teelichter',
        normalizedKey: 'teelichter',
        amount: 1,
        unit: 'Pack.',
        category: 'household',
        store: 'supermarket',
        listId: 'list-ikea',
        checked: true,
        checkedAt: t0,
        sourceRecipes: [],
        sourceType: 'manual',
        isManual: true,
        icon: '🕯️',
        updatedAt: t0,
      },
    ]

    const { nextState, restoredCount } = applyCancelShopping(base, 'Person 1', undefined, t1)
    expect(restoredCount).toBe(2)
    // Main list items are all back open and stamped with new updatedAt for multi-phone sync
    for (const id of mainIds) {
      const item = nextState.shoppingItems.find((i) => i.id === id)!
      expect(item.checked).toBe(false)
      expect(item.checkedAt).toBeUndefined()
      expect(item.updatedAt).toBe(t1)
    }
    // Active shopper banner cleared for current member
    expect(nextState.household.activeShopper).toBeNull()
    // Separate custom list item untouched!
    expect(nextState.shoppingItems.find((i) => i.id === 'ikea-checked-1')?.checked).toBe(true)
  })

  it('removes preview demo likes cleanly without losing custom votes or future votes, and ships authentic German recipes', () => {
    // 1. Fresh state starts with zero demo likes
    const fresh = createInitialState('KORB-CLEAN1')
    expect(fresh.votes).toEqual({})
    expect(fresh.votesDemoCleared).toBe(true)

    // 2. Legacy v3.4 state with preview demo likes gets cleaned ONCE on migration while keeping custom-recipe likes
    const legacyState = {
      ...fresh,
      votesDemoCleared: undefined,
      votes: {
        'haehnchen-gemuese-curry': ['m1', 'm3'],
        'wraps-selbstbelegen': ['m2'],
        'custom-oma-kuchen': ['m1'],
      },
    }
    const migrated = migrateAppState(legacyState)!
    expect(migrated.votesDemoCleared).toBe(true)
    expect(migrated.votes['haehnchen-gemuese-curry']).toBeUndefined()
    expect(migrated.votes['wraps-selbstbelegen']).toBeUndefined()
    expect(migrated.votes['custom-oma-kuchen']).toEqual(['m1'])

    // 3. Real likes added AFTER migration survive subsequent migrations & sync merges!
    const withNewRealVote = {
      ...migrated,
      votes: { ...migrated.votes, 'spaghetti-carbonara-original': ['m2'] },
    }
    const migratedAgain = migrateAppState(withNewRealVote)!
    expect(migratedAgain.votes['spaghetti-carbonara-original']).toEqual(['m2'])

    // 4. Syncing migrated phone with an older un-migrated phone never resurrects cleared demo likes!
    const merged = mergeAppStates(migratedAgain, {
      ...legacyState,
      updatedAt: '2026-12-02T12:00:00.000Z',
    })
    expect(merged.votesDemoCleared).toBe(true)
    expect(merged.votes['haehnchen-gemuese-curry']).toBeUndefined()
    expect(merged.votes['wraps-selbstbelegen']).toBeUndefined()
    expect(merged.votes['spaghetti-carbonara-original']).toEqual(['m2'])
    expect(merged.votes['custom-oma-kuchen']).toEqual(['m1'])

    // 5. All starter recipes have unique IDs and include the new authentic Chefkoch / Emmi / Gaumenfreundin classics
    const ids = STARTER_RECIPES.map((r) => r.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(STARTER_RECIPES.length).toBeGreaterThanOrEqual(45)
    const sourced = STARTER_RECIPES.filter((r) => Boolean(r.sourceUrl))
    expect(sourced.length).toBeGreaterThanOrEqual(20)
    for (const r of sourced) {
      expect(r.sourceUrl).toMatch(/^https:\/\/(www\.)?(chefkoch\.de|emmikochteinfach\.de|gaumenfreundin\.de)\//)
      expect(r.ingredients.length).toBeGreaterThanOrEqual(5)
      expect(r.steps.length).toBeGreaterThanOrEqual(3)
    }
  })
})

describe('Speisekorb v3.6 — Modern Cooking Studio, Greek Classics & Voice Assistant', () => {
  it('links scaled recipe ingredients accurately to individual German cooking steps without false positives', () => {
    const bifteki = STARTER_RECIPES.find((r) => r.id === 'bifteki-feta')!
    expect(bifteki).toBeDefined()

    // Step 1: Zwiebel, Petersilie, Feta — must NOT false-match Eier on "fein"/"schneiden" or Olivenöl!
    const step1 = matchStepIngredients(bifteki.steps[0], bifteki.ingredients).map((i) => i.name)
    expect(step1).toContain('Zwiebeln')
    expect(step1).toContain('Petersilie')
    expect(step1).toContain('Feta')
    expect(step1).not.toContain('Eier')
    expect(step1).not.toContain('Olivenöl')

    // Step 2: Hackfleisch, Eier, Zwiebeln, Petersilie, Paniermehl, Zitrone, Oregano, Kreuzkümmel
    const step2 = matchStepIngredients(bifteki.steps[1], bifteki.ingredients).map((i) => i.name)
    expect(step2).toEqual(
      expect.arrayContaining([
        'Hackfleisch',
        'Eier',
        'Zwiebeln',
        'Petersilie',
        'Paniermehl',
        'Zitrone',
        'Oregano',
        'Kreuzkümmel',
      ])
    )
    expect(step2).not.toContain('Feta')

    // Guard check: "Paprika würfeln" must NOT match "Paprikapulver", and "Tomaten würfeln" must NOT match "Tomatenmark"
    const gyrosSoup = STARTER_RECIPES.find((r) => r.id === 'gyrossuppe-ohne-fix')!
    const soupStep1 = matchStepIngredients(gyrosSoup.steps[0], gyrosSoup.ingredients).map((i) => i.name)
    expect(soupStep1).toContain('Paprika')
    expect(soupStep1).toContain('Gyrosgewürz')
    expect(soupStep1).not.toContain('Tomatenmark')

    const tomatoRice = STARTER_RECIPES.find((r) => r.id === 'griechischer-tomatenreis')!
    const riceStep2 = matchStepIngredients(tomatoRice.steps[1], tomatoRice.ingredients).map((i) => i.name)
    expect(riceStep2).toContain('Tomaten')
    expect(riceStep2).toContain('Paprikapulver')
    expect(riceStep2).not.toContain('Tomatenmark')
  })

  it('builds natural German spoken shopping list text and Google Assistant / Siri URLs', () => {
    const emptySpeech = buildSpokenShoppingList([], 'rewe')
    expect(emptySpeech).toContain('leer')

    const sample = createInitialState('KORB-VOICE1')
    const speech = buildSpokenShoppingList(
      [
        {
          id: 'v1',
          name: 'Milch',
          normalizedKey: 'milch',
          amount: 2,
          unit: 'l',
          category: 'dairy',
          store: 'supermarket',
          checked: false,
          sourceRecipes: [],
          sourceType: 'manual',
          isManual: true,
          icon: '🥛',
          updatedAt: '2026-12-02T10:00:00.000Z',
        },
        {
          id: 'v2',
          name: 'Hackfleisch',
          normalizedKey: 'hackfleisch',
          amount: 500,
          unit: 'g',
          category: 'meat',
          store: 'supermarket',
          checked: false,
          sourceRecipes: [],
          sourceType: 'manual',
          isManual: true,
          icon: '🥩',
          updatedAt: '2026-12-02T10:00:00.000Z',
        },
        {
          id: 'v3',
          name: 'Brot',
          normalizedKey: 'brot',
          amount: 1,
          unit: 'Stk',
          category: 'bakery',
          store: 'bakery',
          checked: true,
          sourceRecipes: [],
          sourceType: 'manual',
          isManual: true,
          icon: '🍞',
          updatedAt: '2026-12-02T10:00:00.000Z',
        },
      ],
      'rewe'
    )
    expect(speech).toContain('2 Artikel')
    expect(speech).toContain('2 Liter Milch')
    expect(speech).toContain('500 Gramm Hackfleisch')
    expect(speech).not.toContain('Brot') // checked items are excluded

    const urls = buildVoiceAssistantUrls(
      'https://piwi072.github.io/speisekorb/?old=1',
      'https://demo.supabase.co/',
      sample.household.code
    )
    expect(urls.appAddUrl).toBe('https://piwi072.github.io/speisekorb/?add=')
    expect(urls.appVoiceUrl).toBe('https://piwi072.github.io/speisekorb/?tab=shopping&voice=1')
    expect(urls.appSpeakUrl).toBe('https://piwi072.github.io/speisekorb/?tab=shopping&speak=1')
    expect(urls.webhookAddUrl).toBe(
      'https://demo.supabase.co/functions/v1/household-voice?code=KORB-VOICE1&action=add&format=text&text='
    )
    expect(urls.webhookReadUrl).toBe(
      'https://demo.supabase.co/functions/v1/household-voice?code=KORB-VOICE1&action=read&format=text'
    )

    // Without Supabase URL, webhooks cleanly return null while app deep-links remain valid
    const localOnly = buildVoiceAssistantUrls('https://piwi072.github.io/speisekorb/', undefined, 'KORB-VOICE1')
    expect(localOnly.webhookAddUrl).toBeNull()
    expect(localOnly.webhookReadUrl).toBeNull()
    expect(localOnly.appSpeakUrl).toContain('speak=1')
  })

  it('ships 9 authentic Greek recipes tagged with Griechisch and valid source URLs', () => {
    const greek = STARTER_RECIPES.filter((r) => r.tags.includes('Griechisch'))
    expect(greek.length).toBeGreaterThanOrEqual(9)
    const expectedIds = [
      'bifteki-feta',
      'moussaka-original',
      'souvlaki-spiesse',
      'gyros-pfanne-grieche',
      'kritharaki-auflauf-feta',
      'gyrossuppe-ohne-fix',
      'griechischer-tomatenreis',
      'griechisches-tsatsiki',
      'griechischer-salat-baguette',
    ]
    for (const id of expectedIds) {
      const recipe = greek.find((r) => r.id === id)
      expect(recipe).toBeDefined()
      expect(recipe!.ingredients.length).toBeGreaterThanOrEqual(6)
      expect(recipe!.steps.length).toBeGreaterThanOrEqual(3)
    }

    // Dish art inference maps Greek keywords properly
    expect(inferDishArtId({ title: 'Original Moussaka' })).toBe('oven')
    expect(inferDishArtId({ title: 'Bifteki vom Grill' })).toBe('skillet')
    expect(inferDishArtId({ title: 'Kritharaki Pfanne' })).toBe('pasta')
    expect(inferDishArtId({ title: 'Tsatsiki Dip' })).toBe('salad')
  })

  it('keeps Skyr, Quark, and Joghurt cleanly separated and consolidates Griechischer Joghurt into Joghurt', () => {
    const catalogNames = GROCERY_CATALOG.map((c) => c.name)
    expect(catalogNames).toContain('Joghurt')
    expect(catalogNames).toContain('Quark')
    expect(catalogNames).toContain('Skyr')
    expect(catalogNames).not.toContain('Quark / Skyr')
    expect(catalogNames).not.toContain('Griechischer Joghurt')

    // Searching / resolving "Griechischer Joghurt" cleanly resolves to Joghurt
    const joghurtEntry = GROCERY_CATALOG.find((c) => c.name === 'Joghurt')!
    expect(joghurtEntry.keywords).toContain('griechischer joghurt')

    const basicNames = WEEKLY_BASICS_BOARD.map((b) => b.name)
    expect(basicNames).toContain('Joghurt')
    expect(basicNames).toContain('Quark')
    expect(basicNames).toContain('Skyr')
    expect(basicNames).not.toContain('Quark / Skyr')

    const legacy = createInitialState('KORB-SKYR01')
    const legacyWithCombined = {
      ...legacy,
      pantry: { ...legacy.pantry, fridgeKeys: ['milch', 'quark-skyr', 'griechischer-joghurt'] },
      weeklyBasics: [
        { id: 'basic-joghurt', name: 'Joghurt', amount: 1, unit: 'Becher' as const, category: 'dairy' as const, store: 'supermarket' as const, icon: '🥣' },
        { id: 'basic-quark', name: 'Quark / Skyr', amount: 1, unit: 'Becher' as const, category: 'dairy' as const, store: 'supermarket' as const, icon: '🥣' },
      ],
    }
    const migrated = migrateAppState(legacyWithCombined)!
    expect(migrated.pantry.fridgeKeys).toEqual(['milch', 'quark', 'skyr', 'joghurt'])
    expect(migrated.weeklyBasics.map((b) => b.name)).toEqual(['Joghurt', 'Quark', 'Skyr'])
  })

  it('starts fresh sessions on Einkaufen while preserving the active tab and kitchen sub-tab across reloads', () => {
    const storeMap = new Map<string, string>()
    const fakeSessionStorage = {
      getItem: (k: string) => storeMap.get(k) ?? null,
      setItem: (k: string, v: string) => {
        storeMap.set(k, v)
      },
      removeItem: (k: string) => {
        storeMap.delete(k)
      },
      clear: () => {
        storeMap.clear()
      },
    }
    const prevSession = (globalThis as { sessionStorage?: unknown }).sessionStorage
    Object.defineProperty(globalThis, 'sessionStorage', {
      value: fakeSessionStorage,
      configurable: true,
      writable: true,
    })

    try {
      // Fresh app launch (empty sessionStorage) starts on Einkaufen ('shopping')
      expect(resolveInitialTab()).toBe('shopping')
      expect(loadKitchenSubTab()).toBe('cook')

      // Switching to Küche -> Vorrat and reloading (pull-to-refresh) keeps the exact same tab & sub-tab!
      saveActiveTab('kitchen')
      saveKitchenSubTab('fridge')
      expect(resolveInitialTab()).toBe('kitchen')
      expect(loadKitchenSubTab()).toBe('fridge')

      // Switching to Plan and reloading stays on Plan
      saveActiveTab('plan')
      expect(resolveInitialTab()).toBe('plan')

      // Closing app / starting a new session clears sessionStorage -> fresh boot opens Einkaufen again
      fakeSessionStorage.clear()
      expect(resolveInitialTab()).toBe('shopping')
      expect(loadKitchenSubTab()).toBe('cook')
    } finally {
      Object.defineProperty(globalThis, 'sessionStorage', {
        value: prevSession,
        configurable: true,
        writable: true,
      })
    }
  })
})




