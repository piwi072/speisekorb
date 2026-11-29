import { useMemo, useState } from 'react'
import {
  Check,
  ChefHat,
  Clock,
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
import type { MealMode, MealSlot, PlannedMeal, Recipe } from '../types'
import { estimateRecipeCost, formatAmount, formatEuro, normalizeKey } from '../utils/ingredients'

interface DishDetailSheetProps {
  recipe: Recipe
  existingPlan?: PlannedMeal
  defaultServings: number
  daysCount: number
  mealMode: MealMode
  pantryKeys: string[]
  onClose: () => void
  onSavePlan: (payload: {
    mealId?: string
    recipeId: string
    servings: number
    dayIndex: number
    slot: MealSlot
    note: string
  }) => void
  onRemovePlan: (mealId: string) => void
  onTogglePantry: (ingredientName: string) => void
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
  defaultServings,
  daysCount,
  mealMode,
  pantryKeys,
  onClose,
  onSavePlan,
  onRemovePlan,
  onTogglePantry,
  onToggleFavorite,
  onEditRecipe,
  onDeleteRecipe,
}: DishDetailSheetProps) {
  const [servings, setServings] = useState(existingPlan?.servings ?? defaultServings)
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
  const [viewMode, setViewMode] = useState<'plan' | 'cook'>('plan')
  const [doneSteps, setDoneSteps] = useState<number[]>([])

  const pantrySet = useMemo(() => new Set(pantryKeys), [pantryKeys])
  const factor = servings / Math.max(1, recipe.defaultServings)
  const estCost = estimateRecipeCost(recipe, servings)

  const toggleStep = (idx: number) => {
    setDoneSteps((prev) => (prev.includes(idx) ? prev.filter((i) => i !== idx) : [...prev, idx]))
  }

  return (
    <div className="modal-backdrop" onClick={onClose} role="dialog" aria-modal="true" aria-labelledby="dish-modal-title">
      <div className="modal-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div style={{ minWidth: 0 }}>
            <h2 id="dish-modal-title" className="modal-title">
              {recipe.title}
            </h2>
            <p className="muted-note" style={{ marginTop: 2 }}>
              <Clock size={12} style={{ verticalAlign: '-1px', marginRight: 4 }} />
              {recipe.prepMinutes} Min. · ca. {formatEuro(estCost)} für {servings} Pers.
            </p>
          </div>
          <div style={{ display: 'flex', gap: 6 }}>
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
          <div
            style={{
              borderRadius: 'var(--radius-md)',
              overflow: 'hidden',
              maxHeight: 200,
              position: 'relative',
            }}
          >
            <img
              src={recipe.image}
              alt={recipe.title}
              style={{ width: '100%', height: 190, objectFit: 'cover' }}
            />
          </div>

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
              Kochmodus ({recipe.steps.length} Schritte)
            </button>
          </div>

          {viewMode === 'plan' ? (
            <>
              <div
                style={{
                  background: 'var(--bg-subtle)',
                  borderRadius: 'var(--radius-md)',
                  padding: 14,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 12,
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 10,
                    flexWrap: 'wrap',
                  }}
                >
                  <span style={{ fontWeight: 700, fontSize: '0.88rem', display: 'flex', alignItems: 'center', gap: 6 }}>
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
                          {i < 7 ? `Tag ${i + 1} (${PLAN_DAY_NAMES[i]})` : `Tag ${i + 1}`}
                        </option>
                      ))}
                    </select>
                  </label>

                  {mealMode === 'three_meals' ? (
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
                  ) : (
                    <div className="form-field">
                      <span className="form-label">Modus</span>
                      <div
                        className="text-input"
                        style={{ background: 'var(--bg-surface)', color: 'var(--ink-secondary)' }}
                      >
                        Hauptmahlzeit
                      </div>
                    </div>
                  )}
                </div>

                <label className="form-field">
                  <span className="form-label">Weitere Angaben / Notiz (optional)</span>
                  <input
                    type="text"
                    className="text-input"
                    placeholder="z. B. ohne Pilze, doppelte Portion, laktosefrei…"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                  />
                </label>
              </div>

              <div>
                <div className="section-heading" style={{ marginTop: 4 }}>
                  <h2>Zutaten für {servings} {servings === 1 ? 'Person' : 'Personen'}</h2>
                  <span className="section-count">Antippen = bereits in der Küche</span>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {recipe.ingredients.map((ing, idx) => {
                    const inPantry = pantrySet.has(normalizeKey(ing.name))
                    return (
                      <button
                        key={`${ing.name}-${idx}`}
                        type="button"
                        onClick={() => onTogglePantry(ing.name)}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 10,
                          padding: '9px 12px',
                          borderRadius: 'var(--radius-sm)',
                          border: `1px solid ${inPantry ? 'var(--sage)' : 'var(--border-soft)'}`,
                          background: inPantry ? 'var(--sage-soft)' : 'var(--bg-surface)',
                          textAlign: 'left',
                        }}
                      >
                        <div>
                          <span
                            style={{
                              fontWeight: 600,
                              fontSize: '0.88rem',
                              textDecoration: inPantry ? 'line-through' : 'none',
                            }}
                          >
                            {ing.name}
                          </span>
                          {ing.note && (
                            <span className="muted-note" style={{ marginLeft: 6 }}>
                              ({ing.note})
                            </span>
                          )}
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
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
                            style={{
                              fontSize: '0.72rem',
                              fontWeight: 700,
                              padding: '3px 8px',
                              borderRadius: 999,
                              background: inPantry ? 'var(--sage)' : 'var(--bg-subtle)',
                              color: inPantry ? '#fff' : 'var(--ink-muted)',
                            }}
                          >
                            {inPantry ? '✓ Da' : 'Kaufen'}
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
                  <ExternalLink size={14} />
                  Original-Quelle öffnen
                </a>
              )}
            </>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <p className="muted-note">
                Tippe Schritte beim Kochen einfach ab — Mengen sind bereits auf{' '}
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
                <Trash2 size={14} />
                Aus Plan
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
              onSavePlan({
                mealId: existingPlan?.id,
                recipeId: recipe.id,
                servings,
                dayIndex,
                slot: mealMode === 'single' ? 'main' : slot,
                note: note.trim(),
              })
              onClose()
            }}
          >
            <Check size={16} />
            {existingPlan ? 'Änderungen speichern' : 'In Wochenplan aufnehmen'}
          </button>
        </div>
      </div>
    </div>
  )
}
