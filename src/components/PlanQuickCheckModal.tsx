import { useMemo, useState } from 'react'
import { Check, CopyPlus, Minus, Plus, ShoppingBasket, Sparkles, Users, X } from 'lucide-react'
import { useEscapeClose } from '../hooks/useEscapeClose'
import type { MealMode, MealSlot, PantryInventory, Recipe, ShoppingItem } from '../types'
import {
  buildCanonicalKeySet,
  formatAmount,
  inferItemMeta,
  isLongLastingIngredient,
  normalizeKey,
  resolveCanonicalCatalogKey,
} from '../utils/ingredients'
import { ItemIcon } from './ItemIcon'
import { ModalSheet } from './ModalSheet'

interface PlanQuickCheckModalProps {
  recipe: Recipe
  defaultServings: number
  defaultDayIndex: number
  defaultSlot?: MealSlot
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
    cookForTwoDays?: boolean
    ownedIngredientKeys: string[]
    learnedSpicesToAdd: string[]
    spicesToBuy: string[]
    fridgeKeysToRemove: string[]
  }) => void
}

export function PlanQuickCheckModal({
  recipe,
  defaultServings,
  defaultDayIndex,
  defaultSlot,
  mealMode,
  pantry,
  openShoppingItems,
  onClose,
  onConfirm,
}: PlanQuickCheckModalProps) {
  useEscapeClose(onClose)
  const [servings, setServings] = useState(defaultServings)
  const [cookForTwoDays, setCookForTwoDays] = useState(false)
  const [note, setNote] = useState('')

  const drySet = useMemo(() => buildCanonicalKeySet(pantry.dryStapleKeys), [pantry.dryStapleKeys])
  const fridgeSet = useMemo(() => buildCanonicalKeySet(pantry.fridgeKeys), [pantry.fridgeKeys])
  const onListSet = useMemo(
    () =>
      buildCanonicalKeySet(
        openShoppingItems.filter((i) => !i.checked).map((i) => i.normalizedKey)
      ),
    [openShoppingItems]
  )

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

  const [ownedKeys, setOwnedKeys] = useState<string[]>(() =>
    consumables
      .map((i) => normalizeKey(i.name))
      .filter((k) => {
        const canon = resolveCanonicalCatalogKey(k)
        return (fridgeSet.has(k) || fridgeSet.has(canon)) && !onListSet.has(k) && !onListSet.has(canon)
      })
  )

  const [buySpiceKeys, setBuySpiceKeys] = useState<string[]>(() =>
    longLastingItems
      .map((i) => normalizeKey(i.name))
      .filter((k) => {
        const canon = resolveCanonicalCatalogKey(k)
        return !drySet.has(k) && !drySet.has(canon) && !onListSet.has(k) && !onListSet.has(canon)
      })
  )

  const factor = servings / Math.max(1, recipe.defaultServings)

  const handleToggleTwoDays = () => {
    setCookForTwoDays((prev) => {
      const next = !prev
      setServings((curr) =>
        next ? Math.min(12, curr * 2) : Math.max(1, Math.round(curr / 2))
      )
      return next
    })
  }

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
      defaultSlot ??
      (mealMode === 'single'
        ? 'main'
        : recipe.mealTypes.includes('breakfast') && !recipe.mealTypes.includes('dinner')
          ? 'breakfast'
          : 'dinner')

    const learnedSpicesToAdd = longLastingItems
      .map((i) => normalizeKey(i.name))
      .filter((k) => !buySpiceKeys.includes(k) && !onListSet.has(k))

    const fridgeKeysToRemove = consumables
      .map((i) => normalizeKey(i.name))
      .filter((k) => fridgeSet.has(k) && !ownedKeys.includes(k))

    onConfirm({
      recipeId: recipe.id,
      servings,
      dayIndex: defaultDayIndex,
      slot,
      note: note.trim(),
      cookForTwoDays,
      ownedIngredientKeys: ownedKeys,
      learnedSpicesToAdd,
      spicesToBuy: buySpiceKeys,
      fridgeKeysToRemove,
    })
    onClose()
  }

  return (
    <ModalSheet onClose={onClose} ariaLabelledBy="quick-check-title">
        <div className="modal-header">
          <div style={{ minWidth: 0 }}>
            <h2 id="quick-check-title" className="modal-title">
              {recipe.title}
            </h2>
            <p className="muted-note" style={{ marginTop: 2 }}>
              Tippe ab, was schon zu Hause ist.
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
          <div className="quick-plan-box">
            <div className="quick-plan-row">
              <span className="quick-plan-label">
                <Users size={15} />
                Portionen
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
            </div>

            <button
              type="button"
              className={`leftover-toggle-btn ${cookForTwoDays ? 'active' : ''}`}
              onClick={handleToggleTwoDays}
            >
              <CopyPlus size={15} />
              <span>
                {cookForTwoDays
                  ? '✓ Für 2 Tage kochen (Reste morgen)'
                  : 'Für 2 Tage vorkochen?'}
              </span>
            </button>

            <input
              type="text"
              className="text-input"
              placeholder="Notiz (optional, z. B. ohne Pilze)…"
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </div>

          {recipe.ingredients.length === 0 ? (
            <div className="empty-state" style={{ padding: '14px 12px' }}>
              <p className="muted-note" style={{ margin: 0 }}>
                Noch keine Zutaten eingetragen — du kannst das Gericht trotzdem für die Woche einplanen!
              </p>
            </div>
          ) : (
            <div>
              <div className="section-heading" style={{ marginTop: 2, marginBottom: 8 }}>
                <h2>
                  <ShoppingBasket size={16} color="var(--terracotta)" />
                  Zutaten
                </h2>
                <span className="section-count">Antippen = habe ich da</span>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {consumables.map((ing) => {
                  const key = normalizeKey(ing.name)
                  const alreadyOwned = ownedKeys.includes(key)
                  const alreadyOnList = onListSet.has(key)
                  const iconFallback = inferItemMeta(ing.name, ing.category).icon

                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => toggleOwnedConsumable(key)}
                      className={`ing-check-row ${alreadyOwned ? 'owned' : ''}`}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                        <ItemIcon name={ing.name} fallback={iconFallback} size={20} />
                        <span
                          style={{
                            fontWeight: 600,
                            fontSize: '0.88rem',
                            textDecoration: alreadyOwned ? 'line-through' : 'none',
                          }}
                        >
                          {ing.name}
                        </span>
                        <span className="muted-note">
                          {formatAmount(ing.amount * factor, ing.unit)}
                        </span>
                      </div>

                      <span
                        className={`ing-status-pill ${
                          alreadyOwned ? 'owned' : alreadyOnList ? 'on-list' : 'buy'
                        }`}
                      >
                        {alreadyOwned
                          ? '✓ Hab ich da'
                          : alreadyOnList
                            ? 'Schon auf Liste'
                            : '+ Kaufen'}
                      </span>
                    </button>
                  )
                })}
              </div>
            </div>
          )}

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
                      <span key={key} className="pantry-chip on-list-chip">
                        🛒 {ing.name} (schon auf Liste)
                      </span>
                    )
                  }

                  return (
                    <button
                      key={key}
                      type="button"
                      className={`pantry-chip ${willBuy ? 'will-buy-chip' : 'in-stock'}`}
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
            {recipe.ingredients.length === 0
              ? 'Einplanen'
              : `Einplanen (${newBuyCount === 0 ? 'alles da!' : `${newBuyCount} auf Liste`})`}
          </button>
        </div>
    </ModalSheet>
  )
}
