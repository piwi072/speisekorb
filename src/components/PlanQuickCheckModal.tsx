import { useMemo, useState } from 'react'
import { Check, Minus, Plus, ShoppingBasket, Sparkles, Users, X } from 'lucide-react'
import type { MealMode, MealSlot, PantryInventory, Recipe, ShoppingItem } from '../types'
import { formatAmount, isLongLastingIngredient, normalizeKey } from '../utils/ingredients'

interface PlanQuickCheckModalProps {
  recipe: Recipe
  defaultServings: number
  defaultDayIndex: number
  mealMode: MealMode
  pantry: PantryInventory
  openShoppingItems: ShoppingItem[]
  onClose: () => void
  onConfirm: (payload: {
    recipeId: string
    servings: number
    dayIndex: number
    slot: MealSlot
    note: string
    ownedIngredientKeys: string[]
    learnedSpicesToAdd: string[]
    spicesToBuy: string[]
  }) => void
}

export function PlanQuickCheckModal({
  recipe,
  defaultServings,
  defaultDayIndex,
  mealMode,
  pantry,
  openShoppingItems,
  onClose,
  onConfirm,
}: PlanQuickCheckModalProps) {
  const [servings, setServings] = useState(defaultServings)
  const [note, setNote] = useState('')

  const drySet = useMemo(() => new Set(pantry.dryStapleKeys), [pantry.dryStapleKeys])
  const fridgeSet = useMemo(() => new Set(pantry.fridgeKeys), [pantry.fridgeKeys])
  const onListSet = useMemo(
    () => new Set(openShoppingItems.filter((i) => !i.checked).map((i) => i.normalizedKey)),
    [openShoppingItems]
  )

  // Split recipe ingredients into:
  // 1) Normal consumables (Nudeln, Reis, Fleisch, Gemüse, Käse -> buy by default unless already in fridge)
  // 2) Long-lasting spices / oils / baking basics (assumed stocked if learned, or flagged if already on list!)
  const { consumables, longLastingItems } = useMemo(() => {
    const cons: typeof recipe.ingredients = []
    const durable: typeof recipe.ingredients = []
    for (const ing of recipe.ingredients) {
      if (isLongLastingIngredient(ing.name, ing.category)) {
        durable.push(ing)
      } else {
        cons.push(ing)
      }
    }
    return { consumables: cons, longLastingItems: durable }
  }, [recipe])

  // Consumables the user already has at home for THIS meal (pre-ticked if currently in Kühlschrank)
  const [ownedKeys, setOwnedKeys] = useState<string[]>(() =>
    consumables
      .map((i) => normalizeKey(i.name))
      .filter((k) => fridgeSet.has(k) && !onListSet.has(k))
  )

  // Long-lasting spices the user wants to BUY (default: buy ONLY if not learned AND not already on list;
  // if already on list, we show "Steht schon auf der Liste" and don't duplicate!)
  const [buySpiceKeys, setBuySpiceKeys] = useState<string[]>(() =>
    longLastingItems
      .map((i) => normalizeKey(i.name))
      .filter((k) => !drySet.has(k) && !onListSet.has(k))
  )

  const factor = servings / Math.max(1, recipe.defaultServings)

  const toggleOwnedConsumable = (key: string) => {
    setOwnedKeys((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]))
  }

  const toggleSpiceBuy = (key: string) => {
    setBuySpiceKeys((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    )
  }

  const newBuyCount =
    consumables.filter((i) => {
      const k = normalizeKey(i.name)
      return !ownedKeys.includes(k) && !onListSet.has(k)
    }).length +
    longLastingItems.filter((i) => {
      const k = normalizeKey(i.name)
      return buySpiceKeys.includes(k) && !onListSet.has(k)
    }).length

  const handleConfirm = () => {
    const slot: MealSlot =
      mealMode === 'single'
        ? 'main'
        : recipe.mealTypes.includes('breakfast') && !recipe.mealTypes.includes('dinner')
          ? 'breakfast'
          : 'dinner'

    // Any long-lasting spice NOT marked to buy and NOT already on the shopping list is learned as "in stock"!
    const learnedSpicesToAdd = longLastingItems
      .map((i) => normalizeKey(i.name))
      .filter((k) => !buySpiceKeys.includes(k) && !onListSet.has(k))

    onConfirm({
      recipeId: recipe.id,
      servings,
      dayIndex: defaultDayIndex,
      slot,
      note: note.trim(),
      ownedIngredientKeys: ownedKeys,
      learnedSpicesToAdd,
      spicesToBuy: buySpiceKeys,
    })
    onClose()
  }

  return (
    <div
      className="modal-backdrop"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="quick-check-title"
    >
      <div className="modal-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div style={{ minWidth: 0 }}>
            <h2 id="quick-check-title" className="modal-title">
              {recipe.title}
            </h2>
            <p className="muted-note" style={{ marginTop: 2 }}>
              Kurz-Check: Tippe ab, was du schon zu Hause hast!
            </p>
          </div>
          <button
            type="button"
            className="btn btn-secondary btn-icon"
            onClick={onClose}
            aria-label="Schließen"
          >
            <X size={18} />
          </button>
        </div>

        <div className="modal-body">
          {/* Compact Servings & Note Bar */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              flexWrap: 'wrap',
              padding: '10px 12px',
              borderRadius: 'var(--radius-sm)',
              background: 'var(--bg-subtle)',
            }}
          >
            <span style={{ fontWeight: 700, fontSize: '0.86rem', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <Users size={15} />
              Personen
            </span>
            <div className="stepper">
              <button
                type="button"
                className="stepper-btn"
                onClick={() => setServings((s) => Math.max(1, s - 1))}
              >
                <Minus size={14} />
              </button>
              <span className="stepper-val">{servings} Pers.</span>
              <button
                type="button"
                className="stepper-btn"
                onClick={() => setServings((s) => Math.min(12, s + 1))}
              >
                <Plus size={14} />
              </button>
            </div>
            <input
              type="text"
              className="text-input"
              style={{ padding: '7px 10px', fontSize: '0.83rem' }}
              placeholder="Notiz (optional, z. B. ohne Pilze, für morgen…)"
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </div>

          {/* Section 1: Normal Consumables (Nudeln, Reis, Fleisch, Gemüse...) */}
          <div>
            <div className="section-heading" style={{ marginTop: 2, marginBottom: 8 }}>
              <h2>
                <ShoppingBasket size={16} color="var(--terracotta)" />
                Zutaten (Nudeln, Reis, Frisches)
              </h2>
              <span className="section-count">Antippen = hab ich noch</span>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {consumables.map((ing) => {
                const key = normalizeKey(ing.name)
                const alreadyOwned = ownedKeys.includes(key)
                const alreadyOnList = onListSet.has(key)
                const inFridge = fridgeSet.has(key)

                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => toggleOwnedConsumable(key)}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8,
                      padding: '9px 12px',
                      borderRadius: 'var(--radius-sm)',
                      border: `1px solid ${alreadyOwned ? 'var(--sage)' : 'var(--border-soft)'}`,
                      background: alreadyOwned ? 'var(--sage-soft)' : 'var(--bg-surface)',
                      textAlign: 'left',
                    }}
                  >
                    <div style={{ minWidth: 0 }}>
                      <span
                        style={{
                          fontWeight: 600,
                          fontSize: '0.88rem',
                          textDecoration: alreadyOwned ? 'line-through' : 'none',
                        }}
                      >
                        {ing.name}
                      </span>
                      <span className="muted-note" style={{ marginLeft: 8 }}>
                        {formatAmount(ing.amount * factor, ing.unit)}
                      </span>
                    </div>

                    <span
                      style={{
                        fontSize: '0.72rem',
                        fontWeight: 700,
                        padding: '3px 9px',
                        borderRadius: 999,
                        flexShrink: 0,
                        background: alreadyOwned
                          ? 'var(--sage)'
                          : alreadyOnList
                            ? 'var(--ochre-soft)'
                            : 'var(--terracotta-soft)',
                        color: alreadyOwned
                          ? '#fff'
                          : alreadyOnList
                            ? 'var(--ochre)'
                            : 'var(--terracotta-deep)',
                      }}
                    >
                      {alreadyOwned
                        ? inFridge
                          ? '🧊 Hab ich da'
                          : '✓ Hab ich noch'
                        : alreadyOnList
                          ? '🛒 Schon auf Liste'
                          : '+ Kaufen'}
                    </span>
                  </button>
                )
              })}
            </div>
          </div>

          {/* Section 2: Learned Spices & Long-Lasting Basics */}
          {longLastingItems.length > 0 && (
            <div>
              <div className="section-heading" style={{ marginTop: 4, marginBottom: 8 }}>
                <h2>
                  <Sparkles size={15} color="var(--sage)" />
                  Gewürze &amp; Dauer-Basics
                </h2>
                <span className="section-count">Merkt sich Speisekorb</span>
              </div>
              <p className="muted-note" style={{ marginBottom: 8 }}>
                Grüne Gewürze gelten als vorhanden — tippe eins an, falls es leer ist und auf die Einkaufsliste soll.
              </p>

              <div className="pantry-grid">
                {longLastingItems.map((ing) => {
                  const key = normalizeKey(ing.name)
                  const alreadyOnList = onListSet.has(key)
                  const willBuy = buySpiceKeys.includes(key)

                  if (alreadyOnList) {
                    return (
                      <span
                        key={key}
                        className="pantry-chip"
                        style={{
                          background: 'var(--ochre-soft)',
                          borderColor: 'var(--ochre)',
                          color: 'var(--ochre)',
                        }}
                      >
                        🛒 {ing.name} (schon auf Liste)
                      </span>
                    )
                  }

                  return (
                    <button
                      key={key}
                      type="button"
                      className={`pantry-chip ${willBuy ? '' : 'in-stock'}`}
                      style={
                        willBuy
                          ? {
                              background: 'var(--terracotta-soft)',
                              borderColor: 'var(--terracotta)',
                              color: 'var(--terracotta-deep)',
                            }
                          : undefined
                      }
                      onClick={() => toggleSpiceBuy(key)}
                    >
                      <span>{ing.name}</span>
                      <span>{willBuy ? '· + Kaufen (1×)' : '· ✓ Da'}</span>
                    </button>
                  )
                })}
              </div>
            </div>
          )}
        </div>

        <div className="modal-footer" style={{ justifyContent: 'space-between' }}>
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Abbrechen
          </button>
          <button
            type="button"
            id="btn-confirm-quick-check"
            className="btn btn-primary"
            onClick={handleConfirm}
          >
            <Check size={16} />
            Einplanen ({newBuyCount === 0 ? 'alles da!' : `${newBuyCount} auf Liste`})
          </button>
        </div>
      </div>
    </div>
  )
}
