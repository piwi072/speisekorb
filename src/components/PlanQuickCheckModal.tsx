import { useMemo, useState } from 'react'
import { CalendarDays, Check, Minus, Plus, ShoppingBasket, Sparkles, Users, X } from 'lucide-react'
import { PLAN_DAY_NAMES } from '../data/catalog'
import { useEscapeClose } from '../hooks/useEscapeClose'
import type {
  MealMode,
  MealSlot,
  PantryInventory,
  PlanLayout,
  Recipe,
  ShoppingItem,
} from '../types'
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

const SHORT_WEEKDAYS = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So']
const SLOT_OPTIONS: Array<{ id: MealSlot; label: string }> = [
  { id: 'breakfast', label: 'Frühstück' },
  { id: 'lunch', label: 'Mittag' },
  { id: 'dinner', label: 'Abend' },
]

interface PlanQuickCheckModalProps {
  recipe: Recipe
  defaultServings: number
  defaultDayIndex: number
  defaultWeekKey?: string
  defaultSlot?: MealSlot
  planLayout?: PlanLayout
  daysCount?: number
  mealMode: MealMode
  pantry: PantryInventory
  openShoppingItems: ShoppingItem[]
  onClose: () => void
  onConfirm: (payload: {
    recipeId: string
    servings: number
    dayIndex: number
    weekKey?: string
    slot: MealSlot
    note: string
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
  defaultWeekKey,
  defaultSlot,
  planLayout = 'flexible',
  daysCount = 7,
  mealMode,
  pantry,
  openShoppingItems,
  onClose,
  onConfirm,
}: PlanQuickCheckModalProps) {
  useEscapeClose(onClose)
  const [servings, setServings] = useState(defaultServings)
  const [dayIndex, setDayIndex] = useState(() =>
    Math.max(0, Math.min(Math.max(1, daysCount) - 1, defaultDayIndex))
  )
  const [slot, setSlot] = useState<MealSlot>(
    () =>
      defaultSlot ??
      (mealMode === 'single'
        ? 'main'
        : recipe.mealTypes.includes('breakfast') && !recipe.mealTypes.includes('dinner')
          ? 'breakfast'
          : 'dinner')
  )
  const [note, setNote] = useState('')

  const drySet = useMemo(() => buildCanonicalKeySet(pantry.dryStapleKeys), [pantry.dryStapleKeys])
  const fridgeSet = useMemo(() => buildCanonicalKeySet(pantry.fridgeKeys), [pantry.fridgeKeys])
  const onListSet = useMemo(
    () =>
      buildCanonicalKeySet(
        openShoppingItems.filter((i) => !i.checked && !i.listId).map((i) => i.normalizedKey)
      ),
    [openShoppingItems]
  )

  const hasInSet = (set: Set<string>, key: string) =>
    set.has(key) || set.has(resolveCanonicalCatalogKey(key))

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
      .filter((k) => hasInSet(fridgeSet, k) && !hasInSet(onListSet, k))
  )

  const [buySpiceKeys, setBuySpiceKeys] = useState<string[]>(() =>
    longLastingItems
      .map((i) => normalizeKey(i.name))
      .filter((k) => !hasInSet(drySet, k) && !hasInSet(onListSet, k))
  )

  const ownedCanonicalSet = useMemo(() => buildCanonicalKeySet(ownedKeys), [ownedKeys])
  const buySpiceCanonicalSet = useMemo(() => buildCanonicalKeySet(buySpiceKeys), [buySpiceKeys])

  const factor = servings / Math.max(1, recipe.defaultServings)

  const toggleOwnedConsumable = (key: string) => {
    const canon = resolveCanonicalCatalogKey(key)
    setOwnedKeys((prev) =>
      prev.some((k) => k === key || resolveCanonicalCatalogKey(k) === canon)
        ? prev.filter((k) => k !== key && resolveCanonicalCatalogKey(k) !== canon)
        : [...prev, key]
    )
  }

  const toggleSpiceBuy = (key: string) => {
    const canon = resolveCanonicalCatalogKey(key)
    setBuySpiceKeys((prev) =>
      prev.some((k) => k === key || resolveCanonicalCatalogKey(k) === canon)
        ? prev.filter((k) => k !== key && resolveCanonicalCatalogKey(k) !== canon)
        : [...prev, key]
    )
  }

  const newBuyCount =
    consumables.filter((i) => {
      const k = normalizeKey(i.name)
      return !hasInSet(ownedCanonicalSet, k) && !hasInSet(onListSet, k)
    }).length +
    longLastingItems.filter((i) => {
      const k = normalizeKey(i.name)
      return hasInSet(buySpiceCanonicalSet, k) && !hasInSet(onListSet, k)
    }).length

  const handleConfirm = () => {
    const resolvedSlot: MealSlot = mealMode === 'single' ? 'main' : slot

    const learnedSpicesToAdd = longLastingItems
      .map((i) => normalizeKey(i.name))
      .filter((k) => !hasInSet(buySpiceCanonicalSet, k) && !hasInSet(onListSet, k))

    const fridgeKeysToRemove = consumables
      .map((i) => normalizeKey(i.name))
      .filter((k) => hasInSet(fridgeSet, k) && !hasInSet(ownedCanonicalSet, k))

    onConfirm({
      recipeId: recipe.id,
      servings,
      dayIndex,
      weekKey: defaultWeekKey,
      slot: resolvedSlot,
      note: note.trim(),
      ownedIngredientKeys: ownedKeys,
      learnedSpicesToAdd,
      spicesToBuy: buySpiceKeys,
      fridgeKeysToRemove,
    })
    onClose()
  }

  const visibleDaysCount = Math.max(1, Math.min(7, daysCount))

  return (
    <ModalSheet onClose={onClose} ariaLabelledBy="quick-check-title">
        <div className="modal-header">
          <div style={{ minWidth: 0 }}>
            <h2 id="quick-check-title" className="modal-title">
              {recipe.title}
            </h2>
            <p className="muted-note" style={{ marginTop: 2 }}>
              {recipe.ingredients.length === 0
                ? 'Quick-Gericht direkt in den Plan übernehmen.'
                : 'Tippe ab, was schon zu Hause ist.'}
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
            {recipe.ingredients.length > 0 && (
              <div className="quick-plan-row">
                <span className="quick-plan-label">
                  <Users size={15} />
                  Portionen
                </span>
                <div className="stepper">
                  <button
                    type="button"
                    className="stepper-btn"
                    aria-label="Eine Portion weniger"
                    onClick={() => setServings((s) => Math.max(1, s - 1))}
                  >
                    <Minus size={14} />
                  </button>
                  <span className="stepper-val">{servings} Pers.</span>
                  <button
                    type="button"
                    className="stepper-btn"
                    aria-label="Eine Portion mehr"
                    onClick={() => setServings((s) => Math.min(12, s + 1))}
                  >
                    <Plus size={14} />
                  </button>
                </div>
              </div>
            )}

            {planLayout === 'days' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <span className="quick-plan-label" style={{ fontSize: '0.8rem' }}>
                  <CalendarDays size={14} />
                  Tag: <strong>{PLAN_DAY_NAMES[dayIndex % 7]}</strong>
                </span>
                <div className="chip-row" style={{ marginBottom: 0 }}>
                  {Array.from({ length: visibleDaysCount }, (_, idx) => (
                    <button
                      key={idx}
                      type="button"
                      className={`chip ${dayIndex === idx ? 'active' : ''}`}
                      onClick={() => setDayIndex(idx)}
                    >
                      {SHORT_WEEKDAYS[idx % 7]}
                    </button>
                  ))}
                </div>
                {mealMode === 'three_meals' && (
                  <div className="chip-row" style={{ marginBottom: 0 }}>
                    {SLOT_OPTIONS.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        className={`chip ${slot === opt.id ? 'sage-active' : ''}`}
                        onClick={() => setSlot(opt.id)}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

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
                  const alreadyOwned = hasInSet(ownedCanonicalSet, key)
                  const alreadyOnList = hasInSet(onListSet, key)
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
                  const alreadyOnList = hasInSet(onListSet, key)
                  const willBuy = hasInSet(buySpiceCanonicalSet, key)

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
