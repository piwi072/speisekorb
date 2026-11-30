import { useEffect, useMemo, useState } from 'react'
import {
  Check,
  ChefHat,
  Clock,
  CopyPlus,
  ExternalLink,
  Heart,
  Minus,
  Pencil,
  Plus,
  Trash2,
  Users,
  X,
} from 'lucide-react'
import { PLAN_DAY_NAMES } from '../data/catalog'
import { useEscapeClose } from '../hooks/useEscapeClose'
import type {
  MealMode,
  MealSlot,
  PantryInventory,
  PlanLayout,
  PlannedMeal,
  Recipe,
  ShoppingItem,
} from '../types'
import { formatAmount, inferItemMeta, isLongLastingIngredient, normalizeKey } from '../utils/ingredients'
import { DishCover } from './DishCover'
import { ItemIcon } from './ItemIcon'

interface DishDetailSheetProps {
  recipe: Recipe
  existingPlan?: PlannedMeal
  hasLinkedLeftover?: boolean
  defaultServings: number
  daysCount: number
  planLayout: PlanLayout
  mealMode: MealMode
  pantry: PantryInventory
  openShoppingItems: ShoppingItem[]
  onClose: () => void
  onSavePlan: (payload: {
    mealId?: string
    recipeId: string
    servings: number
    dayIndex: number
    slot: MealSlot
    note: string
    cookForTwoDays?: boolean
    ownedIngredientKeys?: string[]
    fridgeKeysToRemove?: string[]
  }) => void
  onRemovePlan: (mealId: string) => void
  onToggleDryStaple: (ingredientName: string) => void
  onToggleFavorite: (recipeId: string) => void
  onEditRecipe: (recipe: Recipe) => void
  onDeleteRecipe: (recipeId: string) => void
}

const SLOT_LABELS: Record<MealSlot, string> = {
  main: 'Hauptmahlzeit',
  breakfast: 'Frühstück',
  lunch: 'Mittagessen',
  dinner: 'Abendessen',
}

export function DishDetailSheet({
  recipe,
  existingPlan,
  hasLinkedLeftover = false,
  defaultServings,
  daysCount,
  planLayout,
  mealMode,
  pantry,
  openShoppingItems,
  onClose,
  onSavePlan,
  onRemovePlan,
  onToggleDryStaple,
  onToggleFavorite,
  onEditRecipe,
  onDeleteRecipe,
}: DishDetailSheetProps) {
  useEscapeClose(onClose)
  const [servings, setServings] = useState(existingPlan?.servings ?? defaultServings)
  const [cookForTwoDays, setCookForTwoDays] = useState(hasLinkedLeftover)
  const [dayIndex, setDayIndex] = useState(existingPlan?.dayIndex ?? 0)
  const [slot, setSlot] = useState<MealSlot>(
    existingPlan?.slot ??
      (mealMode === 'single'
        ? 'main'
        : recipe.mealTypes.includes('breakfast') && !recipe.mealTypes.includes('dinner')
          ? 'breakfast'
          : 'dinner')
  )
  const [note, setNote] = useState(existingPlan?.note ?? '')
  const drySet = useMemo(() => new Set(pantry.dryStapleKeys), [pantry.dryStapleKeys])
  const fridgeSet = useMemo(() => new Set(pantry.fridgeKeys), [pantry.fridgeKeys])
  const onListSet = useMemo(
    () => new Set(openShoppingItems.filter((i) => !i.checked).map((i) => i.normalizedKey)),
    [openShoppingItems]
  )
  const [ownedKeys, setOwnedKeys] = useState<string[]>(() => {
    const initial = new Set(existingPlan?.ownedIngredientKeys ?? [])
    for (const ing of recipe.ingredients) {
      if (isLongLastingIngredient(ing.name, ing.category)) continue
      const k = normalizeKey(ing.name)
      if (fridgeSet.has(k) && !onListSet.has(k)) initial.add(k)
    }
    return Array.from(initial)
  })
  const [viewMode, setViewMode] = useState<'plan' | 'cook'>('plan')
  const [doneSteps, setDoneSteps] = useState<number[]>([])
  const factor = servings / Math.max(1, recipe.defaultServings)

  useEffect(() => {
    if (viewMode !== 'cook' || !('wakeLock' in navigator)) return
    let sentinel: WakeLockSentinel | null = null
    let cancelled = false
    navigator.wakeLock
      .request('screen')
      .then((lock) => {
        if (cancelled) void lock.release()
        else sentinel = lock
      })
      .catch(() => {
        // Ignore if battery saver blocks wake lock
      })
    return () => {
      cancelled = true
      if (sentinel) void sentinel.release()
    }
  }, [viewMode])

  const toggleStep = (idx: number) => {
    setDoneSteps((prev) => (prev.includes(idx) ? prev.filter((i) => i !== idx) : [...prev, idx]))
  }

  const toggleOwnedForMeal = (key: string) => {
    setOwnedKeys((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]))
  }

  const handleToggleTwoDays = () => {
    setCookForTwoDays((prev) => {
      const next = !prev
      setServings((curr) =>
        next ? Math.min(12, curr * 2) : Math.max(1, Math.round(curr / 2))
      )
      return next
    })
  }

  return (
    <div
      className="modal-backdrop"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="dish-modal-title"
    >
      <div className="modal-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-grabber" aria-hidden="true" />
        <div className="modal-header">
          <div style={{ minWidth: 0 }}>
            <h2 id="dish-modal-title" className="modal-title">
              {recipe.title}
            </h2>
            <p className="muted-note" style={{ marginTop: 2 }}>
              <Clock size={12} style={{ verticalAlign: '-1px', marginRight: 4 }} />
              {recipe.prepMinutes} Min.
              {recipe.nutritionLabels && recipe.nutritionLabels.length > 0
                ? ` · ${recipe.nutritionLabels.join(' · ')}`
                : recipe.tags.length > 0
                  ? ` · ${recipe.tags.slice(0, 2).join(' · ')}`
                  : ''}
            </p>
          </div>
          <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
            <button
              type="button"
              className="btn btn-secondary btn-icon"
              aria-label="Favorit umschalten"
              onClick={() => onToggleFavorite(recipe.id)}
              style={{ color: recipe.favorite ? 'var(--terracotta)' : undefined }}
            >
              <Heart size={17} fill={recipe.favorite ? 'currentColor' : 'none'} />
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-icon"
              aria-label="Gericht bearbeiten"
              onClick={() => onEditRecipe(recipe)}
            >
              <Pencil size={16} />
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-icon"
              aria-label="Schließen"
              onClick={onClose}
            >
              <X size={18} />
            </button>
          </div>
        </div>

        <div className="modal-body">
          <div className="detail-hero-cover">
            <DishCover recipe={recipe} />
          </div>

          {recipe.nutrition &&
            (recipe.nutrition.kcal ||
              recipe.nutrition.protein ||
              recipe.nutrition.carbs ||
              recipe.nutrition.fat) && (
              <div className="nutrition-strip" aria-label="Nährwerte pro Portion">
                <span>Pro Portion:</span>
                {recipe.nutrition.kcal ? (
                  <span>
                    <strong>{recipe.nutrition.kcal}</strong> kcal
                  </span>
                ) : null}
                {recipe.nutrition.protein ? (
                  <span>
                    · <strong>{recipe.nutrition.protein} g</strong> Protein
                  </span>
                ) : null}
                {recipe.nutrition.carbs ? (
                  <span>
                    · <strong>{recipe.nutrition.carbs} g</strong> KH
                  </span>
                ) : null}
                {recipe.nutrition.fat ? (
                  <span>
                    · <strong>{recipe.nutrition.fat} g</strong> Fett
                  </span>
                ) : null}
              </div>
            )}

          {((recipe.tags && recipe.tags.length > 0) ||
            (recipe.nutritionLabels && recipe.nutritionLabels.length > 0)) && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {(recipe.nutritionLabels ?? []).map((lbl) => (
                <span key={lbl} className="tier-tag basic">
                  {lbl === 'Proteinreich'
                    ? '💪 '
                    : lbl === 'Sättigend'
                      ? '🥣 '
                      : lbl === 'Leicht'
                        ? '🪶 '
                        : '🌾 '}
                  {lbl}
                </span>
              ))}
              {recipe.tags
                .filter((t) => !['Klassiker', 'Familie', 'Basic', 'Proteinreich'].includes(t))
                .map((t) => (
                  <span key={t} className="tier-tag">
                    {t}
                  </span>
                ))}
            </div>
          )}

          <div className="segment-group" role="tablist">
            <button
              type="button"
              className={`segment-btn ${viewMode === 'plan' ? 'active' : ''}`}
              onClick={() => setViewMode('plan')}
            >
              Einplanen &amp; Zutaten
            </button>
            <button
              type="button"
              className={`segment-btn ${viewMode === 'cook' ? 'active' : ''}`}
              onClick={() => setViewMode('cook')}
            >
              <ChefHat size={14} style={{ verticalAlign: '-2px', marginRight: 5 }} />
              Kochmodus ({recipe.steps.length})
            </button>
          </div>

          {viewMode === 'plan' ? (
            <>
              <div className="quick-plan-box">
                <div className="quick-plan-row">
                  <span className="quick-plan-label">
                    <Users size={16} />
                    Für wie viele Personen?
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

                {!existingPlan?.isLeftover && (
                  <button
                    type="button"
                    className={`leftover-toggle-btn ${cookForTwoDays ? 'active' : ''}`}
                    onClick={handleToggleTwoDays}
                  >
                    <CopyPlus size={15} />
                    <span>
                      {cookForTwoDays
                        ? '✓ Für 2 Tage kochen (Reste am Folgetag eingeplant)'
                        : 'Für 2 Tage vorkochen? (Reste am nächsten Tag)'}
                    </span>
                  </button>
                )}

                {planLayout === 'days' && (
                  <div className="form-grid-2">
                    <label className="form-field">
                      <span className="form-label">Tag</span>
                      <select
                        className="select-input"
                        value={dayIndex}
                        onChange={(e) => setDayIndex(Number(e.target.value))}
                      >
                        {Array.from({ length: daysCount }, (_, i) => (
                          <option key={i} value={i}>
                            {i < 7 ? PLAN_DAY_NAMES[i] : `Tag ${i + 1}`}
                          </option>
                        ))}
                      </select>
                    </label>

                    {mealMode === 'three_meals' && (
                      <label className="form-field">
                        <span className="form-label">Mahlzeit</span>
                        <select
                          className="select-input"
                          value={slot}
                          onChange={(e) => setSlot(e.target.value as MealSlot)}
                        >
                          <option value="breakfast">{SLOT_LABELS.breakfast}</option>
                          <option value="lunch">{SLOT_LABELS.lunch}</option>
                          <option value="dinner">{SLOT_LABELS.dinner}</option>
                        </select>
                      </label>
                    )}
                  </div>
                )}

                <label className="form-field">
                  <span className="form-label">Weitere Angaben / Notiz (optional)</span>
                  <input
                    type="text"
                    className="text-input"
                    placeholder="z. B. ohne Pilze, extra Sauce…"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                  />
                </label>
              </div>

              <div>
                <div className="section-heading" style={{ marginTop: 4 }}>
                  <h2>Zutaten ({servings} Pers.)</h2>
                  <span className="section-count">Antippen = habe ich schon da</span>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {recipe.ingredients.map((ing, idx) => {
                    const key = normalizeKey(ing.name)
                    const isSpice = isLongLastingIngredient(ing.name, ing.category)
                    const inDry = drySet.has(key)
                    const ownedThisMeal = ownedKeys.includes(key)
                    const onList = onListSet.has(key)
                    const have = isSpice ? inDry : ownedThisMeal
                    const iconFallback = inferItemMeta(ing.name, ing.category).icon

                    return (
                      <button
                        key={`${ing.name}-${idx}`}
                        type="button"
                        onClick={() => {
                          if (isSpice) onToggleDryStaple(ing.name)
                          else toggleOwnedForMeal(key)
                        }}
                        className={`ing-check-row ${have ? 'owned' : ''}`}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                          <ItemIcon name={ing.name} fallback={iconFallback} size={20} />
                          <span
                            style={{
                              fontWeight: 600,
                              fontSize: '0.88rem',
                              textDecoration: have ? 'line-through' : 'none',
                            }}
                          >
                            {ing.name}
                          </span>
                          {ing.note && <span className="muted-note">({ing.note})</span>}
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
                          <span
                            style={{
                              fontSize: '0.84rem',
                              fontWeight: 700,
                              fontVariantNumeric: 'tabular-nums',
                              color: 'var(--ink-secondary)',
                            }}
                          >
                            {formatAmount(ing.amount * factor, ing.unit)}
                          </span>
                          <span
                            className={`ing-status-pill ${
                              have ? 'owned' : onList ? 'on-list' : 'neutral'
                            }`}
                          >
                            {isSpice
                              ? inDry
                                ? '✓ Da'
                                : onList
                                  ? 'Auf Liste'
                                  : 'Kaufen'
                              : ownedThisMeal
                                ? '✓ Hab ich da'
                                : onList
                                  ? 'Auf Liste'
                                  : 'Kaufen'}
                          </span>
                        </div>
                      </button>
                    )
                  })}
                </div>
              </div>

              {recipe.sourceUrl && (
                <a
                  href={recipe.sourceUrl}
                  target="_blank"
                  rel="noreferrer"
                  style={{
                    fontSize: '0.82rem',
                    color: 'var(--terracotta)',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 5,
                  }}
                >
                  <ExternalLink size={14} /> Original-Quelle öffnen
                </a>
              )}
            </>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <p className="muted-note">
                Tippe Schritte beim Kochen ab — alle Mengen oben sind bereits auf{' '}
                <strong>{servings} Personen</strong> umgerechnet.
              </p>
              {recipe.steps.map((step, idx) => {
                const isDone = doneSteps.includes(idx)
                return (
                  <div
                    key={idx}
                    className={`cook-step ${isDone ? 'done' : ''}`}
                    onClick={() => toggleStep(idx)}
                  >
                    <span className="cook-step-num">
                      {isDone ? <Check size={14} /> : idx + 1}
                    </span>
                    <span style={{ fontSize: '0.9rem' }}>{step}</span>
                  </div>
                )
              })}
            </div>
          )}
        </div>

        <div className="modal-footer" style={{ justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', gap: 8 }}>
            {existingPlan && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => {
                  onRemovePlan(existingPlan.id)
                  onClose()
                }}
              >
                <Trash2 size={14} /> Aus Plan
              </button>
            )}
            {recipe.isCustom && (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                style={{ color: 'var(--terracotta)' }}
                onClick={() => {
                  onDeleteRecipe(recipe.id)
                  onClose()
                }}
              >
                Löschen
              </button>
            )}
          </div>

          <button
            type="button"
            id="btn-save-dish-plan"
            className="btn btn-primary"
            onClick={() => {
              const fridgeKeysToRemove = recipe.ingredients
                .filter((i) => !isLongLastingIngredient(i.name, i.category))
                .map((i) => normalizeKey(i.name))
                .filter((k) => fridgeSet.has(k) && !ownedKeys.includes(k))

              onSavePlan({
                mealId: existingPlan?.id,
                recipeId: recipe.id,
                servings,
                dayIndex,
                slot: mealMode === 'single' ? 'main' : slot,
                note: note.trim(),
                cookForTwoDays: existingPlan?.isLeftover ? undefined : cookForTwoDays,
                ownedIngredientKeys: ownedKeys,
                fridgeKeysToRemove,
              })
              onClose()
            }}
          >
            <Check size={16} />
            {existingPlan ? 'Speichern' : 'Für diese Woche einplanen'}
          </button>
        </div>
      </div>
    </div>
  )
}
