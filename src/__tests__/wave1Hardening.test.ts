import { describe, expect, it } from 'vitest'
import { createInitialState, createJoiningState } from '../data/defaultState'
import { applyAddShoppingItem, applyCompleteShopping } from '../store/stateActions'
import type { PurchaseRecord, Recipe } from '../types'
import { buildSyncedShoppingList, formatAmount, inferItemMeta } from '../utils/ingredients'
import { mergeAppStates, restampBackupForCloud, restampRestoredSnapshot } from '../utils/merge'
import { parseBackupJson, serializeBackup } from '../utils/migrate'
import { hashHouseholdStoragePrefix } from '../utils/photoStorage'
import { matchReceiptItemToShoppingList, sanitizeReceiptExtraction } from '../utils/receipt'
import { parseRecipeFromText } from '../utils/recipeImport'
import { computeConsumptionInsights } from '../utils/tracker'
import { isAllowedPushEndpoint } from '../../supabase/functions/household-push/webpush'

describe('Welle 1 — Sicherheit, Sync, Regex, Zutaten-Mathe & Tracker-Härtung', () => {
  it('hashing household storage prefix never leaks raw household code and stays deterministic', async () => {
    const code = 'KORB-SECRET99'
    const prefix1 = await hashHouseholdStoragePrefix(code)
    const prefix2 = await hashHouseholdStoragePrefix('  korb-secret99  ')
    expect(prefix1).toBe(prefix2)
    expect(prefix1.startsWith('h-')).toBe(true)
    expect(prefix1.toUpperCase()).not.toContain('SECRET')
    expect(prefix1.toUpperCase()).not.toContain('KORB')
  })

  it('validates push endpoints strictly against official HTTPS Web Push domains (SSRF guard)', () => {
    expect(isAllowedPushEndpoint('https://web.push.apple.com/QABCDEF123456')).toBe(true)
    expect(isAllowedPushEndpoint('https://fcm.googleapis.com/fcm/send/token123')).toBe(true)
    expect(isAllowedPushEndpoint('https://updates.push.services.mozilla.com/wpush/v2/abc')).toBe(true)
    expect(isAllowedPushEndpoint('http://169.254.169.254/latest/meta-data')).toBe(false)
    expect(isAllowedPushEndpoint('https://evil.example.com/hook')).toBe(false)
    expect(isAllowedPushEndpoint('http://web.push.apple.com/insecure')).toBe(false)
  })

  it('strips plaintext geminiApiKey from exported JSON backups while preserving other data', () => {
    const state = createInitialState('KORB-BACKUP11')
    const withKey = {
      ...state,
      household: {
        ...state.household,
        geminiApiKey: 'AQ.TEST_EXAMPLE_KEY_NOT_REAL',
        geminiApiKeyUpdatedAt: '2026-12-01T10:00:00.000Z',
      },
    }
    const serialized = serializeBackup(withKey)
    expect(serialized).not.toContain('AQ.TEST_EXAMPLE_KEY_NOT_REAL')
    const restored = parseBackupJson(serialized)
    expect(restored.household.geminiApiKey).toBeUndefined()
    expect(restored.household.code).toBe('KORB-BACKUP11')
  })

  it('creates neutral joining placeholder that never clobbers an existing family household on merge', () => {
    const existingFamily = createInitialState('KORB-FAMILIE4')
    existingFamily.updatedAt = '2026-12-01T09:00:00.000Z'
    existingFamily.household.name = 'Familie Müller'
    existingFamily.household.members = [
      { id: 'm1', name: 'Anna', avatar: '🧑‍🍳', color: '#D8523A' },
      { id: 'm2', name: 'Max', avatar: '🥗', color: '#2B7A54' },
    ]
    const placeholder = createJoiningState('KORB-FAMILIE4')
    expect(placeholder.updatedAt).toBe('')
    expect(placeholder.shoppingItems).toHaveLength(0)
    expect(placeholder.plannedMeals).toHaveLength(0)

    const merged = mergeAppStates(placeholder, existingFamily)
    expect(merged.household.name).toBe('Familie Müller')
    expect(merged.household.members.map((m) => m.name)).toEqual(['Anna', 'Max'])
  })

  it('keeps Undo rollbacks and un-voting intact across synced peer phones', () => {
    const t0 = '2026-12-01T10:00:00.000Z'
    const t1 = '2026-12-01T10:01:00.000Z'
    const t2 = '2026-12-01T10:02:00.000Z'

    const base = { ...createInitialState('KORB-UNDOSYNC'), updatedAt: t0 }
    const target = base.shoppingItems.find((i) => !i.deletedAt && i.isManual)!
    // Phone A deletes target at t1 and pushes tombstone to remote
    const afterDelete = {
      ...base,
      updatedAt: t1,
      shoppingItems: base.shoppingItems.map((i) =>
        i.id === target.id ? { ...i, deletedAt: t1, updatedAt: t1 } : i
      ),
    }
    // Phone A hits Undo at t2 -> restampRestoredSnapshot bumps target.updatedAt to t2
    const afterUndo = restampRestoredSnapshot(afterDelete, base, t2)
    const mergedWithPeer = mergeAppStates(afterUndo, afterDelete)
    const liveItem = mergedWithPeer.shoppingItems.find((i) => i.id === target.id)
    expect(liveItem?.deletedAt).toBeUndefined()

    // Un-voting does not resurrect when merged against an older peer that still holds the vote
    const voted = {
      ...base,
      updatedAt: t0,
      votes: { 'spaghetti-bolognese': ['m1'] },
      votesUpdatedAt: { 'spaghetti-bolognese': t0 },
    }
    const unvoted = {
      ...voted,
      updatedAt: t1,
      votes: {},
      votesUpdatedAt: { 'spaghetti-bolognese': t1 },
    }
    const mergedVotes = mergeAppStates(voted, unvoted)
    expect(mergedVotes.votes['spaghetti-bolognese']).toBeUndefined()

    // Restoring backup restamps items so cloud tombstones do not revert it
    const cloudStamped = restampBackupForCloud(base, t2)
    const mergedBackup = mergeAppStates(cloudStamped, afterDelete)
    expect(mergedBackup.shoppingItems.find((i) => i.id === target.id)?.deletedAt).toBeUndefined()
  })

  it('classifies tricky German food compounds accurately without regex shadowing', () => {
    expect(inferItemMeta('Strauchtomaten').category).toBe('produce')
    expect(inferItemMeta('Getrocknete Tomaten').category).toBe('canned')
    expect(inferItemMeta('Tomatensauce').category).toBe('spices')
    expect(inferItemMeta('Balsamico-Essig').category).toBe('spices')
    expect(inferItemMeta('Balsamico-Essig').store).toBe('supermarket')
    expect(inferItemMeta('Frischer Pizzateig').category).toBe('dairy')
    expect(inferItemMeta('Bio Kokosmilch').category).toBe('canned')
    expect(inferItemMeta('Weintrauben kernlos').category).toBe('produce')
    expect(inferItemMeta('Rinderbrühe').category).toBe('spices')
    expect(inferItemMeta('Fleischkäse').category).toBe('meat')
    expect(inferItemMeta('Vollkornreis').category).toBe('pantry')
    expect(inferItemMeta('Öl').category).toBe('spices')
    expect(inferItemMeta('Club Mate').category).toBe('drinks')
    expect(inferItemMeta('Lippenbalsam').store).toBe('drogerie')
  })

  it('aggregates canonical synonyms, converts EL/TL mixed units, and never shrinks manual non-pack quantities', () => {
    const r1: Recipe = {
      id: 'test-r1',
      title: 'Pfanne 1',
      subtitle: '',
      prepMinutes: 20,
      defaultServings: 4,
      proteinGrams: 20,
      tier: 'basic',
      mealTypes: ['main'],
      tags: [],
      ingredients: [
        { name: 'Karotten', amount: 200, unit: 'g', category: 'produce' },
        { name: 'Butter', amount: 200, unit: 'g', category: 'dairy' },
        { name: 'Paprika', amount: 2, unit: 'Stk', category: 'produce' },
      ],
      steps: ['Kochen'],
    }
    const r2: Recipe = {
      id: 'test-r2',
      title: 'Pfanne 2',
      subtitle: '',
      prepMinutes: 20,
      defaultServings: 4,
      proteinGrams: 20,
      tier: 'basic',
      mealTypes: ['main'],
      tags: [],
      ingredients: [
        { name: 'Möhren', amount: 300, unit: 'g', category: 'produce' },
        { name: 'Butter', amount: 4, unit: 'EL', category: 'dairy' },
      ],
      steps: ['Kochen'],
    }

    const base = createInitialState('KORB-AGGREG11')
    const manualPaprika = applyAddShoppingItem(
      { ...base, plannedMeals: [], shoppingItems: [], pantry: { dryStapleKeys: [], fridgeKeys: [], itemTimestamps: {}, updatedAt: '' } },
      { name: 'Paprika', amount: 4, unit: 'Stk', sourceType: 'staple' },
      'Person 1'
    ).nextState.shoppingItems

    const synced = buildSyncedShoppingList(
      [
        { id: 'pm1', recipeId: 'test-r1', dayIndex: 0, slot: 'main', servings: 4, updatedAt: '2026-12-01T10:00:00.000Z' },
        { id: 'pm2', recipeId: 'test-r2', dayIndex: 1, slot: 'main', servings: 4, updatedAt: '2026-12-01T10:00:00.000Z' },
      ],
      [r1, r2],
      { dryStapleKeys: [], fridgeKeys: [], itemTimestamps: {}, updatedAt: '' },
      manualPaprika,
      []
    )

    // Karotten + Möhren merge into ONE canonical tile (500 g)
    const carrots = synced.filter((i) => !i.deletedAt && (i.normalizedKey === 'moehren' || i.normalizedKey === 'karotten'))
    expect(carrots).toHaveLength(1)
    expect(carrots[0].amount).toBe(500)

    // 200 g + 4 EL (60 g) = 260 g Butter -> 2 Pack. (250 g packs)
    const butter = synced.find((i) => !i.deletedAt && i.normalizedKey === 'butter')
    expect(butter?.amount).toBe(2)

    // Manual 4 Stk Paprika + Recipe 2 Stk Paprika -> 6 Stk (never shrunk to 2!)
    const paprika = synced.find((i) => !i.deletedAt && i.normalizedKey === 'paprika')
    expect(paprika?.amount).toBe(6)

    // formatAmount preserves 1,25 kg precision
    expect(formatAmount(1250, 'g')).toBe('1,25 kg')
  })

  it('normalizes gram/ml staple purchases so 500 g Tomaten never becomes 500x/week in tracker', () => {
    const now = new Date('2026-12-02T12:00:00.000Z')
    const history: PurchaseRecord[] = [
      {
        id: 'p1',
        itemName: 'Tomaten',
        normalizedKey: 'tomaten',
        category: 'produce',
        icon: '🍅',
        quantity: 500,
        unit: 'g',
        sourceType: 'staple',
        purchasedAt: '2026-11-18T12:00:00.000Z',
      },
      {
        id: 'p2',
        itemName: 'Tomaten',
        normalizedKey: 'tomaten',
        category: 'produce',
        icon: '🍅',
        quantity: 500,
        unit: 'g',
        sourceType: 'staple',
        purchasedAt: '2026-11-25T12:00:00.000Z',
      },
    ]
    const insights = computeConsumptionInsights(history, { onlyStaples: true, now })
    expect(insights).toHaveLength(1)
    expect(insights[0].perWeek).toBeLessThanOrEqual(2)
    expect(insights[0].perWeek).toBeGreaterThanOrEqual(0.8)
  })

  it('prevents false substring auto-checks on Kassenbon scans and isolates custom lists on completion', () => {
    const base = createInitialState('KORB-BONSAFE1')
    const s1 = applyAddShoppingItem(
      { ...base, plannedMeals: [], shoppingItems: [] },
      { name: 'Tomatenmark', sourceType: 'staple' },
      'Person 1'
    ).nextState
    const s2 = applyAddShoppingItem(s1, { name: 'Erdnussbutter', sourceType: 'staple' }, 'Person 1').nextState
    const s3 = applyAddShoppingItem(s2, { name: 'Tomaten', sourceType: 'staple' }, 'Person 1').nextState

    const matchedTomaten = matchReceiptItemToShoppingList('Tomaten', s3.shoppingItems)
    expect(matchedTomaten).toHaveLength(1)
    expect(s3.shoppingItems.find((i) => i.id === matchedTomaten[0])?.name).toBe('Tomaten')

    const matchedButter = matchReceiptItemToShoppingList('Butter', s3.shoppingItems)
    expect(matchedButter).toHaveLength(0)

    const bon = sanitizeReceiptExtraction(
      {
        store: 'rewe',
        items: [{ name: 'Chips', quantity: 1, unit: 'Pack.', category: 'pantry' }],
      },
      s3.shoppingItems
    )
    expect(bon.items[0].goesToKitchen).toBe(false)

    // Custom list completion must not clear activeShopper or add hardware items to pantry
    const withCustom = {
      ...s3,
      household: {
        ...s3.household,
        activeShopper: { memberName: 'Person 1', startedAt: '2026-12-01T10:00:00.000Z', store: 'rewe' as const },
      },
      shoppingItems: [
        ...s3.shoppingItems,
        {
          id: 'custom-1',
          name: 'Blumenerde',
          normalizedKey: 'blumenerde',
          amount: 1,
          unit: 'Pack.' as const,
          category: 'produce' as const,
          store: 'supermarket' as const,
          checked: true,
          listId: 'list-baumarkt',
          sourceRecipes: [],
          sourceType: 'manual' as const,
          isManual: true,
          icon: '🌱',
          updatedAt: '2026-12-01T10:00:00.000Z',
        },
      ],
    }
    const afterCustomDone = applyCompleteShopping(withCustom, 'Person 1', undefined, 'list-baumarkt')
    expect(afterCustomDone.household.activeShopper).not.toBeNull()
    expect(afterCustomDone.pantry.fridgeKeys).not.toContain('blumenerde')
  })

  it('parses text recipes with "Einkaufsliste:" and "Zutaten für 4 Personen:" headers cleanly', () => {
    const r1 = parseRecipeFromText(`Schnelle Pasta\nEinkaufsliste:\n500 g Spaghetti\n1 Dose Gehackte Tomaten\nZubereitung:\n1. Nudeln kochen.`)
    expect(r1.ingredients.length).toBe(2)

    const r2 = parseRecipeFromText(`Cremige Suppe\nZutaten für 4 Personen:\n600 g Kartoffeln\n200 ml Sahne\nZubereitung:\nAlles kochen.`)
    expect(r2.ingredients.length).toBe(2)
    expect(r2.defaultServings).toBe(4)
  })
})
