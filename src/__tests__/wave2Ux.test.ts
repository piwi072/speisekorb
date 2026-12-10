import { describe, expect, it } from 'vitest'
import type { PantryInventory } from '../types'
import {
  encodeCode128Bars,
  scoreLoyaltyCardForSupermarket,
  sortLoyaltyCardsForSupermarket,
} from '../utils/barcode'
import { extractStepTimers } from '../utils/cookingTimers'
import { buildDynamicFridgeRecipe, prettyLabelForKey } from '../utils/kitchenMatcher'

function makePantry(fridgeKeys: string[], dryStapleKeys: string[] = []): PantryInventory {
  return {
    fridgeKeys,
    dryStapleKeys,
    itemTimestamps: {},
    updatedAt: '2026-01-01T00:00:00.000Z',
  }
}

describe('Welle 2: Kundenkarten, Timer & Küche→Liste UX-Härtung', () => {
  it('encodes hyphenated numeric loyalty cards as compact Code-128C without hyphens, preserving alphanumeric hyphens', () => {
    const dashed = encodeCode128Bars('2408-1234-5678-9012')
    const plain = encodeCode128Bars('2408123456789012')
    expect(dashed).not.toBeNull()
    expect(plain).not.toBeNull()
    expect(dashed?.cleanValue).toBe('2408123456789012')
    expect(dashed?.totalWidth).toBe(plain?.totalWidth)

    const alpha = encodeCode128Bars('AB-1234')
    expect(alpha?.cleanValue).toBe('AB-1234')
  })

  it('ranks supermarket-matching loyalty cards first', () => {
    const cards = [
      { id: '1', name: 'IKEA Family' },
      { id: '2', name: 'Lidl Plus' },
      { id: '3', name: 'REWE Bonus' },
      { id: '4', name: 'PAYBACK' },
    ]
    const atRewe = sortLoyaltyCardsForSupermarket(cards, 'rewe')
    expect(atRewe[0].name).toBe('REWE Bonus')
    expect(scoreLoyaltyCardForSupermarket('REWE Bonus', 'rewe')).toBeGreaterThan(0)
    expect(scoreLoyaltyCardForSupermarket('Lidl Plus', 'rewe')).toBe(0)

    const atDm = sortLoyaltyCardsForSupermarket(cards, 'dm')
    expect(atDm[0].name).toBe('PAYBACK')

    const atLidl = sortLoyaltyCardsForSupermarket(cards, 'lidl')
    expect(atLidl[0].name).toBe('Lidl Plus')
  })

  it('extracts German idiomatic timer phrases and avoids stray b/i/s range regex matches', () => {
    expect(extractStepTimers('Teig eine halbe Stunde ruhen lassen')).toEqual([
      { label: '30 Min.', seconds: 1800 },
    ])
    expect(extractStepTimers('Eine Viertelstunde sanft köcheln')).toEqual([
      { label: '15 Min.', seconds: 900 },
    ])
    expect(extractStepTimers('Etwa eine Dreiviertelstunde im Ofen garen')).toEqual([
      { label: '45 Min.', seconds: 2700 },
    ])
    expect(extractStepTimers('12 bis 15 Minuten goldbraun backen')).toEqual([
      { label: '12 Min.', seconds: 720 },
    ])
    // Regression: stray letter 'b' between numbers must NOT be parsed as a range separator
    const stray = extractStepTimers('Stufe 2 b 15 Minuten backen')
    expect(stray).toEqual([{ label: '15 Min.', seconds: 900 }])
  })

  it('never generates 0-ingredient pans, never fries Quark, and tags Tofu/Lachsfilet accurately', () => {
    // Only two fruits without quark/veggies -> null instead of empty pan
    const onlyFruits = buildDynamicFridgeRecipe(makePantry(['apfel', 'banane']), ['leftovers'], 2)
    expect(onlyFruits).toBeNull()

    // Quark + Gurke -> must NOT fry Quark as chosenProtein
    const quarkAndCucumber = buildDynamicFridgeRecipe(
      makePantry(['quark', 'gurke']),
      ['protein'],
      2
    )
    expect(quarkAndCucumber).not.toBeNull()
    expect(quarkAndCucumber?.title).not.toContain('Quark')
    expect(quarkAndCucumber?.ingredients.some((i) => i.name.toLowerCase().includes('quark'))).toBe(
      false
    )

    // Tofu + Brokkoli -> tagged Vegetarisch, never Fleisch
    const tofuPan = buildDynamicFridgeRecipe(makePantry(['tofu', 'brokkoli']), ['leftovers'], 2)
    expect(tofuPan?.tags).toContain('Vegetarisch')
    expect(tofuPan?.tags).not.toContain('Fleisch')

    // Lachsfilet + Brokkoli -> tagged Fisch, never Fleisch
    const salmonPan = buildDynamicFridgeRecipe(
      makePantry(['lachsfilet', 'brokkoli']),
      ['leftovers'],
      2
    )
    expect(salmonPan?.tags).toContain('Fisch')
    expect(salmonPan?.tags).not.toContain('Fleisch')
  })

  it('formats pantry keys cleanly without mangling Sauerkraut or Baguette', () => {
    expect(prettyLabelForKey('sauerkraut').name).toBe('Sauerkraut')
    expect(prettyLabelForKey('baguette-frisch').name).toBe('Baguette Frisch')
    expect(prettyLabelForKey('sauerkraut-mild').name).toBe('Sauerkraut Mild')
  })
})
