import { useMemo, useState } from 'react'
import {
  Check,
  Minus,
  Plus,
  ShoppingBasket,
  Sparkles,
  Store,
  Trash2,
  Users,
  Wand2,
  X,
} from 'lucide-react'
import { DEFAULT_PANTRY_STAPLES, PLAN_DAY_NAMES, SUPERMARKETS } from '../data/catalog'
import type {
  BudgetTier,
  MealSlot,
  PlannedMeal,
  PlannerSettings,
  Recipe,
  ShoppingItem,
  SupermarketId,
} from '../types'
import {
  estimateRecipeCost,
  formatEuro,
  inferCategoryAndIcon,
  normalizeKey,
} from '../utils/ingredients'

interface WeekPlannerProps {
  settings: PlannerSettings
  recipes: Recipe[]
  plannedMeals: PlannedMeal[]
  shoppingItems: ShoppingItem[]
  pantryKeys: string[]
  onUpdateSettings: (patch: Partial<PlannerSettings>) => void
  onApplyPeopleToAll: (count: number) => void
  onOpenDishDetail: (recipe: Recipe, meal?: PlannedMeal) => void
  onAddMealToSlot: (recipeId: string, dayIndex: number, slot: MealSlot) => void
  onRemoveMeal: (mealId: string) => void
  onAutoFillWeek: () => void
  onClearWeek: () => void
  onTogglePantryKey: (name: string) => void
  onJumpToShopping: () => void
}

const SLOTS_THREE: Array<{ id: MealSlot; label: string }> = [
  { id: 'breakfast', label: 'Frühstück' },
  { id: 'lunch', label: 'Mittagessen' },
  { id: 'dinner', label: 'Abendessen' },
]

export function WeekPlanner({
  settings,
  recipes,
  plannedMeals,
  shoppingItems,
  pantryKeys,
  onUpdateSettings,
  onApplyPeopleToAll,
  onOpenDishDetail,
  onAddMealToSlot,
  onRemoveMeal,
  onAutoFillWeek,
  onClearWeek,
  onTogglePantryKey,
  onJumpToShopping,
}: WeekPlannerProps) {
  const [pickerTarget, setPickerTarget] = useState<{ dayIndex: number; slot: MealSlot } | null>(null)
  const [pickerSearch, setPickerSearch] = useState('')

  const recipeMap = useMemo(() => new Map(recipes.map((r) => [r.id, r])), [recipes])
  const pantrySet = useMemo(() => new Set(pantryKeys), [pantryKeys])

  // Estimated total cost of open + checked items (or planned meals + manual items)
  const estimatedListCost = useMemo(() => {
    return shoppingItems.reduce((sum, item) => sum + (item.estimatedPrice ?? 1.8), 0)
  }, [shoppingItems])

  const budgetRatio = settings.weeklyBudget > 0 ? estimatedListCost / settings.weeklyBudget : 0

  // Ingredients needed by currently planned dishes (for ultra-fast "What's in my kitchen?" check)
  const plannedIngredientsList = useMemo(() => {
    const seen = new Map<string, { name: string; icon: string; fromPlan: boolean }>()
    for (const meal of plannedMeals) {
      const r = recipeMap.get(meal.recipeId)
      if (!r) continue
      for (const ing of r.ingredients) {
        const key = normalizeKey(ing.name)
        if (!seen.has(key)) {
          seen.set(key, {
            name: ing.name,
            icon: inferCategoryAndIcon(ing.name, ing.category).icon,
            fromPlan: true,
          })
        }
      }
    }
    for (const staple of DEFAULT_PANTRY_STAPLES) {
      const key = normalizeKey(staple.name)
      if (!seen.has(key)) {
        seen.set(key, { name: staple.name, icon: staple.icon, fromPlan: false })
      }
    }
    return Array.from(seen.entries())
  }, [plannedMeals, recipeMap])

  const filteredPickerRecipes = useMemo(() => {
    const q = pickerSearch.trim().toLowerCase()
    return recipes.filter((r) => {
      if (q && !r.title.toLowerCase().includes(q) && !r.subtitle.toLowerCase().includes(q)) {
        return false
      }
      if (pickerTarget?.slot === 'breakfast') {
        return r.mealTypes.includes('breakfast') || q.length > 0
      }
      return true
    })
  }, [recipes, pickerSearch, pickerTarget])

  return (
    <section aria-labelledby="planner-heading">
      <div className="page-head">
        <div>
          <h1 id="planner-heading" className="page-title">
            Wochenplan &amp; Rahmen
          </h1>
          <p className="page-subtitle">
            Personen, Tage, Supermarkt &amp; Budget flexibel einstellen — für 1 bis 12 Personen.
          </p>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button
            type="button"
            id="btn-autofill-week"
            className="btn btn-secondary btn-sm"
            onClick={onAutoFillWeek}
          >
            <Wand2 size={15} />
            Vorschlagen
          </button>
          {plannedMeals.length > 0 && (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={onClearWeek}
            >
              <Trash2 size={14} />
              Leeren
            </button>
          )}
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={onJumpToShopping}
          >
            <ShoppingBasket size={15} />
            Einkaufsliste ({shoppingItems.filter((i) => !i.checked).length})
          </button>
        </div>
      </div>

      {/* Planning Controls Strip */}
      <div className="planner-bar">
        <div className="control-box">
          <div className="control-label">
            <span>Personen</span>
            <Users size={14} />
          </div>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <div className="stepper">
              <button
                type="button"
                className="stepper-btn"
                aria-label="Weniger Personen"
                onClick={() =>
                  onUpdateSettings({ peopleCount: Math.max(1, settings.peopleCount - 1) })
                }
              >
                <Minus size={14} />
              </button>
              <span className="stepper-val">{settings.peopleCount}</span>
              <button
                type="button"
                className="stepper-btn"
                aria-label="Mehr Personen"
                onClick={() =>
                  onUpdateSettings({ peopleCount: Math.min(12, settings.peopleCount + 1) })
                }
              >
                <Plus size={14} />
              </button>
            </div>
            {plannedMeals.length > 0 && (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                style={{ padding: '4px 8px', fontSize: '0.73rem' }}
                onClick={() => onApplyPeopleToAll(settings.peopleCount)}
              >
                Auf alle
              </button>
            )}
          </div>
        </div>

        <div className="control-box">
          <div className="control-label">
            <span>Zeitraum</span>
            <span>{settings.daysCount} Tage</span>
          </div>
          <div className="segment-group">
            {[3, 5, 7].map((d) => (
              <button
                key={d}
                type="button"
                className={`segment-btn ${settings.daysCount === d ? 'active' : ''}`}
                onClick={() => onUpdateSettings({ daysCount: d })}
              >
                {d} Tage
              </button>
            ))}
          </div>
        </div>

        <div className="control-box">
          <div className="control-label">
            <span>Mahlzeiten</span>
          </div>
          <div className="segment-group">
            <button
              type="button"
              className={`segment-btn ${settings.mealMode === 'single' ? 'active' : ''}`}
              onClick={() => onUpdateSettings({ mealMode: 'single' })}
            >
              1× / Tag
            </button>
            <button
              type="button"
              className={`segment-btn ${settings.mealMode === 'three_meals' ? 'active' : ''}`}
              onClick={() => onUpdateSettings({ mealMode: 'three_meals' })}
            >
              Früh · Mit · Ab
            </button>
          </div>
        </div>

        <div className="control-box">
          <div className="control-label">
            <span>Stufe</span>
          </div>
          <div className="segment-group">
            {(['basic', 'normal', 'genuss'] as BudgetTier[]).map((t) => (
              <button
                key={t}
                type="button"
                className={`segment-btn ${settings.budgetTier === t ? 'active' : ''}`}
                onClick={() => onUpdateSettings({ budgetTier: t })}
              >
                {t === 'basic' ? 'Basic' : t === 'normal' ? 'Normal' : 'Genuss'}
              </button>
            ))}
          </div>
        </div>

        <div className="control-box">
          <div className="control-label">
            <span>Supermarkt</span>
            <Store size={14} />
          </div>
          <select
            id="planner-supermarket-select"
            className="select-input"
            style={{ padding: '7px 10px', fontSize: '0.84rem' }}
            value={settings.supermarket}
            onChange={(e) => onUpdateSettings({ supermarket: e.target.value as SupermarketId })}
          >
            {Object.values(SUPERMARKETS).map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Optional Budget Sector */}
      <div className="budget-card">
        <div className="budget-top">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontWeight: 700, fontSize: '0.9rem' }}>
              <input
                type="checkbox"
                checked={settings.budgetEnabled}
                onChange={(e) => onUpdateSettings({ budgetEnabled: e.target.checked })}
                style={{ width: 17, height: 17, accentColor: 'var(--terracotta)' }}
              />
              Budget im Blick behalten
            </label>
          </div>

          {settings.budgetEnabled ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ fontSize: '0.85rem', fontWeight: 700 }}>
                ca. {formatEuro(estimatedListCost)}
              </span>
              <span className="muted-note">/</span>
              <input
                type="number"
                min={10}
                max={500}
                step={5}
                aria-label="Wochenbudget in Euro"
                className="text-input"
                style={{ width: 82, padding: '5px 8px', fontSize: '0.85rem', textAlign: 'right' }}
                value={settings.weeklyBudget}
                onChange={(e) =>
                  onUpdateSettings({ weeklyBudget: Math.max(10, Number(e.target.value) || 50) })
                }
              />
              <span style={{ fontSize: '0.84rem', fontWeight: 600 }}>€</span>
            </div>
          ) : (
            <span className="muted-note">
              Aktuell geschätzt: ca. {formatEuro(estimatedListCost)} (ohne Limit)
            </span>
          )}
        </div>

        {settings.budgetEnabled && (
          <>
            <div className="budget-track">
              <div
                className={`budget-fill ${budgetRatio > 1 ? 'over' : budgetRatio > 0.85 ? 'warn' : ''}`}
                style={{ width: `${Math.min(100, Math.round(budgetRatio * 100))}%` }}
              />
            </div>
            <p className="muted-note" style={{ marginTop: 6 }}>
              {budgetRatio > 1
                ? `Geschätzt ${formatEuro(estimatedListCost - settings.weeklyBudget)} über dem Budget — Tipp: Stufe „Basic“ oder vorhandene Vorräte abhaken.`
                : `Noch ca. ${formatEuro(Math.max(0, settings.weeklyBudget - estimatedListCost))} Spielraum für Basics & Extras.`}
            </p>
          </>
        )}
      </div>

      {/* Days Grid */}
      <div className="section-heading">
        <h2>Deine {settings.daysCount}-Tage-Übersicht</h2>
        <span className="section-count">
          {plannedMeals.length} {plannedMeals.length === 1 ? 'Gericht' : 'Gerichte'}
        </span>
      </div>

      <div className="days-list">
        {Array.from({ length: settings.daysCount }, (_, dayIndex) => {
          const dayMeals = plannedMeals.filter((m) => m.dayIndex === dayIndex)
          const slotsToShow =
            settings.mealMode === 'single'
              ? [{ id: 'main' as MealSlot, label: 'Gericht des Tages' }]
              : SLOTS_THREE

          return (
            <div key={dayIndex} className="day-card">
              <div className="day-head">
                <span className="day-title">
                  {dayIndex < 7 ? PLAN_DAY_NAMES[dayIndex] : `Tag ${dayIndex + 1}`}
                </span>
                <span className="section-count">Tag {dayIndex + 1}</span>
              </div>

              {slotsToShow.map((slotObj) => {
                const slotMeals =
                  settings.mealMode === 'single'
                    ? dayMeals
                    : dayMeals.filter((m) =>
                        slotObj.id === 'dinner'
                          ? m.slot === 'dinner' || m.slot === 'main'
                          : m.slot === slotObj.id
                      )

                return (
                  <div key={slotObj.id} className="slot-row">
                    {settings.mealMode === 'three_meals' && (
                      <span className="slot-label">{slotObj.label}</span>
                    )}

                    {slotMeals.map((meal) => {
                      const recipe = recipeMap.get(meal.recipeId)
                      if (!recipe) return null
                      return (
                        <div key={meal.id} className="planned-meal-item">
                          <img
                            src={recipe.image}
                            alt={recipe.title}
                            className="planned-meal-thumb"
                          />
                          <div
                            className="planned-meal-info"
                            onClick={() => onOpenDishDetail(recipe, meal)}
                          >
                            <div className="planned-meal-title">{recipe.title}</div>
                            <div className="planned-meal-sub">
                              {meal.servings} Pers. · ca.{' '}
                              {formatEuro(estimateRecipeCost(recipe, meal.servings))}
                              {meal.note ? ` · „${meal.note}“` : ''}
                            </div>
                          </div>
                          <button
                            type="button"
                            className="btn btn-ghost btn-icon"
                            aria-label="Gericht entfernen"
                            onClick={() => onRemoveMeal(meal.id)}
                          >
                            <X size={15} />
                          </button>
                        </div>
                      )
                    })}

                    <button
                      type="button"
                      className="empty-slot-btn"
                      onClick={() => {
                        setPickerSearch('')
                        setPickerTarget({ dayIndex, slot: slotObj.id })
                      }}
                    >
                      <Plus size={14} />
                      {slotMeals.length > 0 ? 'Weiteres Gericht' : 'Gericht auswählen'}
                    </button>
                  </div>
                )
              })}
            </div>
          )
        })}
      </div>

      {/* What's already in the kitchen? */}
      <div className="section-heading" style={{ marginTop: 28 }}>
        <h2>
          <Sparkles size={17} color="var(--sage)" />
          Was ist schon in der Küche?
        </h2>
        <span className="section-count">{pantryKeys.length} im Vorrat</span>
      </div>

      <div className="surface-card">
        <p className="muted-note" style={{ marginBottom: 12 }}>
          Tippe alles an, was ihr bereits zu Hause habt — diese Zutaten werden automatisch von der Einkaufsliste abgezogen.
        </p>
        <div className="pantry-grid">
          {plannedIngredientsList.map(([key, item]) => {
            const inStock = pantrySet.has(key)
            return (
              <button
                key={key}
                type="button"
                className={`pantry-chip ${inStock ? 'in-stock' : ''}`}
                onClick={() => onTogglePantryKey(item.name)}
              >
                <span>{item.icon}</span>
                <span>{item.name}</span>
                {inStock && <Check size={14} />}
              </button>
            )
          })}
        </div>
      </div>

      {/* Dish Picker Modal for a Specific Day/Slot */}
      {pickerTarget && (
        <div
          className="modal-backdrop"
          onClick={() => setPickerTarget(null)}
          role="dialog"
          aria-modal="true"
        >
          <div className="modal-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2 className="modal-title">
                Gericht für{' '}
                {pickerTarget.dayIndex < 7
                  ? PLAN_DAY_NAMES[pickerTarget.dayIndex]
                  : `Tag ${pickerTarget.dayIndex + 1}`}
              </h2>
              <button
                type="button"
                className="btn btn-secondary btn-icon"
                onClick={() => setPickerTarget(null)}
              >
                <X size={18} />
              </button>
            </div>
            <div className="modal-body">
              <input
                type="search"
                className="text-input"
                placeholder="Gericht suchen…"
                value={pickerSearch}
                onChange={(e) => setPickerSearch(e.target.value)}
                autoFocus
              />
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {filteredPickerRecipes.map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    className="planned-meal-item"
                    style={{
                      border: '1px solid var(--border-soft)',
                      background: 'var(--bg-surface)',
                      textAlign: 'left',
                    }}
                    onClick={() => {
                      onAddMealToSlot(r.id, pickerTarget.dayIndex, pickerTarget.slot)
                      setPickerTarget(null)
                    }}
                  >
                    <img src={r.image} alt={r.title} className="planned-meal-thumb" />
                    <div className="planned-meal-info">
                      <div className="planned-meal-title">{r.title}</div>
                      <div className="planned-meal-sub">
                        {r.prepMinutes} Min. ·{' '}
                        {r.tier === 'basic' ? '€ Basic' : r.tier === 'genuss' ? '€€€ Genuss' : '€€ Normal'}{' '}
                        · ca. {formatEuro(estimateRecipeCost(r, settings.peopleCount))}
                      </div>
                    </div>
                    <Plus size={18} color="var(--terracotta)" />
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  )
}
