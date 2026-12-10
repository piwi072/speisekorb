import { useEffect, useMemo, useState } from 'react'
import {
  ArrowRightLeft,
  Bookmark,
  CalendarDays,
  Check,
  CheckCircle2,
  ChefHat,
  ChevronLeft,
  ChevronRight,
  Heart,
  ListChecks,
  MessageSquareText,
  Minus,
  MoreHorizontal,
  Plus,
  Share2,
  ShoppingBasket,
  ThumbsUp,
  Trash2,
  Users,
  Wand2,
  X,
} from 'lucide-react'
import { useEscapeClose, useOverlayBackGuard } from '../hooks/useEscapeClose'
import type {
  MealSlot,
  PlannedMeal,
  PlannerSettings,
  Recipe,
  WeekTemplate,
} from '../types'
import { formatWeekPlanText, getWeekCalendarDays } from '../utils/exportShare'
import { shareTextOrCopy } from '../utils/notifications'
import {
  getIsoWeekKey,
  getWeekKeyForOffset,
  parseIsoWeekNumber,
  resolveMealWeekKey,
} from '../utils/weekCalendar'
import { DishCover } from './DishCover'
import { ModalSheet } from './ModalSheet'

interface WeekPlannerProps {
  householdName: string
  settings: PlannerSettings
  recipes: Recipe[]
  plannedMeals: PlannedMeal[]
  votes: Record<string, string[]>
  weekTemplates: WeekTemplate[]
  onUpdateSettings: (patch: Partial<PlannerSettings>) => void
  onApplyPeopleToAll: (count: number) => void
  onOpenDishDetail: (recipe: Recipe, meal?: PlannedMeal) => void
  onOpenCookMode: (recipe: Recipe, meal: PlannedMeal) => void
  onSelectRecipeForCheck: (
    recipe: Recipe,
    dayIndex: number,
    slot: MealSlot,
    weekKey?: string
  ) => void
  onQuickPlanNewDish?: (
    title: string,
    target: { dayIndex: number; slot?: MealSlot; weekKey?: string }
  ) => void
  onMoveMeal: (mealId: string, target: { dayIndex: number; slot?: MealSlot; weekKey?: string }) => void
  onToggleMealCooked: (mealId: string) => void
  onToggleFavorite: (recipeId: string) => void
  onUpdateFamilyNote: (recipeId: string, familyNote: string) => void
  onChangeMealServings: (mealId: string, servings: number) => void
  onRemoveMeal: (mealId: string) => void
  onAutoFillWeek: (weekKey?: string) => void
  onClearWeek: (weekKey?: string) => void
  onSaveWeekTemplate: (name: string, emoji?: string, weekKey?: string) => void
  onLoadWeekTemplate: (templateId: string, weekKey?: string) => void
  onDeleteWeekTemplate: (templateId: string) => void
  onNotifyToast: (msg: string) => void
}

const SLOTS_THREE: Array<{ id: MealSlot; label: string }> = [
  { id: 'breakfast', label: 'Frühstück' },
  { id: 'lunch', label: 'Mittagessen' },
  { id: 'dinner', label: 'Abendessen' },
]

const SHORT_WEEKDAYS = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So']

type PickerFilter = 'all' | 'voted' | 'favorite' | 'quick' | 'veggie'

export function WeekPlanner({
  householdName,
  settings,
  recipes,
  plannedMeals,
  votes,
  weekTemplates,
  onUpdateSettings,
  onApplyPeopleToAll,
  onOpenDishDetail,
  onOpenCookMode,
  onSelectRecipeForCheck,
  onQuickPlanNewDish,
  onMoveMeal,
  onToggleMealCooked,
  onToggleFavorite,
  onUpdateFamilyNote,
  onChangeMealServings,
  onRemoveMeal,
  onAutoFillWeek,
  onClearWeek,
  onSaveWeekTemplate,
  onLoadWeekTemplate,
  onDeleteWeekTemplate,
  onNotifyToast,
}: WeekPlannerProps) {
  const [peoplePanelOpen, setPeoplePanelOpen] = useState(false)
  const [pickerTarget, setPickerTarget] = useState<{
    dayIndex: number
    slot: MealSlot
    weekKey?: string
  } | null>(null)
  const [pickerSearch, setPickerSearch] = useState('')
  const [pickerFilter, setPickerFilter] = useState<PickerFilter>('all')
  const [templatesOpen, setTemplatesOpen] = useState(false)
  const [planMoreOpen, setPlanMoreOpen] = useState(false)
  const [newTemplateName, setNewTemplateName] = useState('')
  const [weekOffset, setWeekOffset] = useState(0)
  const [selectedCalDay, setSelectedCalDay] = useState<number | null>(null)
  const [movingMealId, setMovingMealId] = useState<string | null>(null)
  const [feedbackMealId, setFeedbackMealId] = useState<string | null>(null)
  const [feedbackDraft, setFeedbackDraft] = useState('')

  const hasPlannerModal = Boolean(pickerTarget || templatesOpen || planMoreOpen)
  const closeTopModal = () => {
    if (pickerTarget) setPickerTarget(null)
    else if (templatesOpen) setTemplatesOpen(false)
    else if (planMoreOpen) setPlanMoreOpen(false)
  }
  useEscapeClose(closeTopModal, hasPlannerModal)
  useOverlayBackGuard(hasPlannerModal, closeTopModal)

  const [nowMs, setNowMs] = useState(() => Date.now())
  useEffect(() => {
    const refresh = () => setNowMs(Date.now())
    const timer = window.setInterval(refresh, 60_000)
    const onVis = () => {
      if (document.visibilityState === 'visible') refresh()
    }
    document.addEventListener('visibilitychange', onVis)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', onVis)
    }
  }, [])

  const recipeMap = useMemo(() => new Map(recipes.map((r) => [r.id, r])), [recipes])
  const baseDate = useMemo(() => new Date(nowMs), [nowMs])
  const currentWeekKey = useMemo(() => getIsoWeekKey(baseDate), [baseDate])
  const activeWeekKey = useMemo(
    () => getWeekKeyForOffset(weekOffset, baseDate),
    [weekOffset, baseDate]
  )
  const nextWeekKey = useMemo(() => getWeekKeyForOffset(1, baseDate), [baseDate])
  const activeWeekNumber = useMemo(() => parseIsoWeekNumber(activeWeekKey), [activeWeekKey])

  const activeScopeMeals = useMemo(() => {
    if (settings.planLayout !== 'days') return plannedMeals
    return plannedMeals.filter((m) => resolveMealWeekKey(m, currentWeekKey) === activeWeekKey)
  }, [plannedMeals, settings.planLayout, currentWeekKey, activeWeekKey])

  const openMeals = useMemo(
    () => activeScopeMeals.filter((m) => !m.cooked),
    [activeScopeMeals]
  )
  const cookedMeals = useMemo(
    () => activeScopeMeals.filter((m) => m.cooked),
    [activeScopeMeals]
  )
  const nextWeekOpenCount = useMemo(
    () =>
      plannedMeals.filter(
        (m) => !m.cooked && resolveMealWeekKey(m, currentWeekKey) === nextWeekKey
      ).length,
    [plannedMeals, currentWeekKey, nextWeekKey]
  )

  const plannedRecipeIdsInScope = useMemo(
    () => new Set(openMeals.map((m) => m.recipeId)),
    [openMeals]
  )

  const calendarDays = useMemo(
    () => getWeekCalendarDays(settings.daysCount, weekOffset, baseDate),
    [settings.daysCount, weekOffset, baseDate]
  )

  const visibleCalendarDays = useMemo(
    () =>
      selectedCalDay === null
        ? calendarDays
        : calendarDays.filter((d) => d.dayIndex === selectedCalDay),
    [calendarDays, selectedCalDay]
  )

  const filteredPickerRecipes = useMemo(() => {
    const q = pickerSearch.trim().toLowerCase()
    const list = recipes.filter((r) => {
      if (q && !r.title.toLowerCase().includes(q) && !r.subtitle.toLowerCase().includes(q)) {
        return false
      }
      if (pickerFilter === 'voted' && (votes[r.id]?.length ?? 0) === 0) return false
      if (pickerFilter === 'favorite' && !r.favorite) return false
      if (
        pickerFilter === 'quick' &&
        !((r.prepMinutes > 0 && r.prepMinutes <= 25) || r.tags.includes('Schnell'))
      ) {
        return false
      }
      if (pickerFilter === 'veggie' && !r.tags.includes('Vegetarisch')) return false
      if (pickerTarget?.slot === 'breakfast' && pickerFilter === 'all' && q.length === 0) {
        return r.mealTypes.includes('breakfast')
      }
      return true
    })

    // Pin family-voted & favorite dishes at the top, gently pushing already-planned dishes lower
    return [...list].sort((a, b) => {
      const aPlanned = plannedRecipeIdsInScope.has(a.id) ? 1 : 0
      const bPlanned = plannedRecipeIdsInScope.has(b.id) ? 1 : 0
      if (aPlanned !== bPlanned) return aPlanned - bPlanned
      const voteDiff = (votes[b.id]?.length ?? 0) - (votes[a.id]?.length ?? 0)
      if (voteDiff !== 0) return voteDiff
      const favDiff = Number(Boolean(b.favorite)) - Number(Boolean(a.favorite))
      if (favDiff !== 0) return favDiff
      return a.title.localeCompare(b.title, 'de')
    })
  }, [recipes, pickerSearch, pickerFilter, pickerTarget, votes, plannedRecipeIdsInScope])

  const openPickerFor = (dayIndex: number, slot: MealSlot) => {
    setPickerSearch('')
    setPickerFilter('all')
    setPickerTarget({
      dayIndex,
      slot,
      weekKey: settings.planLayout === 'days' ? activeWeekKey : currentWeekKey,
    })
  }

  const handleShareWeekPlan = async () => {
    const text = formatWeekPlanText(plannedMeals, recipes, {
      householdName,
      daysCount: settings.daysCount,
      weekOffset: settings.planLayout === 'days' ? weekOffset : 0,
      baseDate,
    })
    const res = await shareTextOrCopy(`Wochenplan ${householdName}`, text)
    onNotifyToast(res === 'shared' ? 'Wochenplan geteilt' : 'Wochenplan kopiert')
  }

  const renderPlannedMealCard = (meal: PlannedMeal, recipe: Recipe) => {
    const isEditingFeedback = feedbackMealId === meal.id
    const isMoving = movingMealId === meal.id
    const mealWeek = resolveMealWeekKey(meal, currentWeekKey)
    const moveDayCount = Math.max(1, Math.min(7, settings.daysCount))
    const isQuickDish =
      recipe.ingredients.length === 0 && recipe.steps.length === 0 && !recipe.sourceUrl

    if (meal.cooked) {
      return (
        <div key={meal.id} className="plan-meal-card cooked">
          <div className="plan-meal-top">
            <div className="plan-meal-thumb" onClick={() => onOpenDishDetail(recipe, meal)}>
              <DishCover recipe={recipe} compact />
            </div>
            <div className="planned-meal-info" onClick={() => onOpenDishDetail(recipe, meal)}>
              <div className="planned-meal-title" style={{ textDecoration: 'line-through' }}>
                {recipe.title}
              </div>
              <div className="planned-meal-sub">
                {recipe.ingredients.length > 0 ? `${meal.servings} Pers. · ` : ''}gekocht
                {recipe.familyNote ? ` · 📌 ${recipe.familyNote}` : ''}
              </div>
            </div>
          </div>

          <div className="plan-meal-actions">
            <button
              type="button"
              className="btn btn-ghost btn-icon"
              style={{ color: recipe.favorite ? 'var(--terracotta)' : undefined }}
              title="Favorit"
              aria-label="Favorit umschalten"
              onClick={() => onToggleFavorite(recipe.id)}
            >
              <Heart size={15} fill={recipe.favorite ? 'currentColor' : 'none'} />
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              title="Familien-Notiz hinterlegen (Wie war's?)"
              onClick={() => {
                if (isEditingFeedback) {
                  setFeedbackMealId(null)
                } else {
                  setFeedbackDraft(recipe.familyNote ?? '')
                  setFeedbackMealId(meal.id)
                }
              }}
            >
              <MessageSquareText size={13} />
              <span>Notiz</span>
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => onToggleMealCooked(meal.id)}
            >
              Öffnen
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-icon"
              onClick={() => onRemoveMeal(meal.id)}
              aria-label="Entfernen"
            >
              <X size={15} />
            </button>
          </div>

          {isEditingFeedback && (
            <form
              className="cooked-feedback-bar"
              onSubmit={(e) => {
                e.preventDefault()
                onUpdateFamilyNote(recipe.id, feedbackDraft)
                setFeedbackMealId(null)
              }}
            >
              <input
                type="text"
                className="text-input"
                style={{ padding: '6px 10px', fontSize: '0.82rem' }}
                placeholder="Wie war's? (z. B. 400 g Nudeln reichen für uns)"
                value={feedbackDraft}
                onChange={(e) => setFeedbackDraft(e.target.value)}
                autoFocus
              />
              <button type="submit" className="btn btn-primary btn-sm">
                Merken
              </button>
            </form>
          )}
        </div>
      )
    }

    const openSubText = [
      recipe.prepMinutes > 0 ? `${recipe.prepMinutes} Min.` : isQuickDish ? 'Quick-Gericht' : '',
      meal.note ?? '',
    ]
      .filter(Boolean)
      .join(' · ')

    return (
      <div key={meal.id} className="plan-meal-card">
        <div className="plan-meal-top">
          <div className="plan-meal-thumb" onClick={() => onOpenDishDetail(recipe, meal)}>
            <DishCover recipe={recipe} compact />
          </div>
          <div className="planned-meal-info" onClick={() => onOpenDishDetail(recipe, meal)}>
            <div className="planned-meal-title">{recipe.title}</div>
            {openSubText && <div className="planned-meal-sub">{openSubText}</div>}
          </div>
        </div>

        <div className="plan-meal-actions">
          {isQuickDish ? (
            <button
              type="button"
              className="btn btn-sage btn-sm plan-cook-btn"
              onClick={() => onToggleMealCooked(meal.id)}
            >
              <Check size={14} />
              <span>Abhaken</span>
            </button>
          ) : (
            <>
              <button
                type="button"
                className="btn btn-primary btn-sm plan-cook-btn"
                onClick={() => onOpenCookMode(recipe, meal)}
              >
                <ChefHat size={14} />
                <span>Kochen</span>
              </button>

              <div className="stepper stepper-compact" aria-label="Personen">
                <button
                  type="button"
                  className="stepper-btn"
                  aria-label="Eine Portion weniger"
                  onClick={() =>
                    meal.servings > 1
                      ? onChangeMealServings(meal.id, meal.servings - 1)
                      : onRemoveMeal(meal.id)
                  }
                >
                  <Minus size={12} />
                </button>
                <span className="stepper-val" style={{ minWidth: 22 }}>
                  {meal.servings}
                </span>
                <button
                  type="button"
                  className="stepper-btn"
                  aria-label="Eine Portion mehr"
                  onClick={() =>
                    onChangeMealServings(meal.id, Math.min(12, meal.servings + 1))
                  }
                >
                  <Plus size={12} />
                </button>
              </div>
            </>
          )}

          <div className="plan-meal-trailing">
            {settings.planLayout === 'days' && (
              <button
                type="button"
                className={`btn btn-ghost btn-icon ${isMoving ? 'active' : ''}`}
                style={{
                  width: 32,
                  height: 32,
                  color: isMoving ? 'var(--terracotta)' : undefined,
                }}
                aria-label="Auf anderen Tag verschieben"
                aria-expanded={isMoving}
                title="Auf anderen Tag verschieben"
                onClick={() => setMovingMealId((cur) => (cur === meal.id ? null : meal.id))}
              >
                <ArrowRightLeft size={14} />
              </button>
            )}
            {!isQuickDish && (
              <button
                type="button"
                className="btn btn-secondary btn-sm plan-done-btn"
                title="Als gekocht abhaken"
                onClick={() => onToggleMealCooked(meal.id)}
              >
                <Check size={14} />
                <span className="hide-xs">Gekocht</span>
              </button>
            )}
            <button
              type="button"
              className="btn btn-ghost btn-icon"
              style={{ width: 32, height: 32 }}
              aria-label="Aus Plan entfernen"
              title="Aus Plan entfernen"
              onClick={() => onRemoveMeal(meal.id)}
            >
              <X size={15} />
            </button>
          </div>
        </div>

        {isMoving && settings.planLayout === 'days' && (
          <div className="plan-move-bar" role="group" aria-label="Tag zum Verschieben wählen">
            <span className="muted-note" style={{ fontSize: '0.74rem', fontWeight: 700 }}>
              Verschieben nach:
            </span>
            <div className="plan-move-pills">
              {Array.from({ length: moveDayCount }, (_, idx) => {
                const isCurrentDay = idx === meal.dayIndex && mealWeek === activeWeekKey
                return (
                  <button
                    key={idx}
                    type="button"
                    className={`chip ${isCurrentDay ? 'active' : ''}`}
                    style={{ padding: '4px 9px', fontSize: '0.76rem' }}
                    disabled={isCurrentDay}
                    onClick={() => {
                      onMoveMeal(meal.id, { dayIndex: idx, weekKey: activeWeekKey })
                      setMovingMealId(null)
                    }}
                  >
                    {SHORT_WEEKDAYS[idx % 7]}
                  </button>
                )
              })}
              <button
                type="button"
                className="chip"
                style={{ padding: '4px 9px', fontSize: '0.76rem' }}
                onClick={() => {
                  const targetWk =
                    activeWeekKey === currentWeekKey
                      ? nextWeekKey
                      : getWeekKeyForOffset(weekOffset + 1, baseDate)
                  onMoveMeal(meal.id, { dayIndex: meal.dayIndex, weekKey: targetWk })
                  setMovingMealId(null)
                }}
              >
                +1 Woche →
              </button>
            </div>
          </div>
        )}
      </div>
    )
  }

  return (
    <section aria-labelledby="planner-heading">
      {/* Calm 1-Line Header with Liste | Kalender Switch */}
      <div className="page-head">
        <h1 id="planner-heading" className="page-title">
          Wochenplan
        </h1>

        <div className="segment-group" style={{ width: 'auto' }} role="tablist" aria-label="Ansicht">
          <button
            type="button"
            role="tab"
            aria-selected={settings.planLayout === 'flexible'}
            className={`segment-btn ${settings.planLayout === 'flexible' ? 'active' : ''}`}
            onClick={() => onUpdateSettings({ planLayout: 'flexible' })}
          >
            <ListChecks size={14} style={{ verticalAlign: '-2px', marginRight: 4 }} />
            Liste
          </button>
          <button
            type="button"
            id="btn-plan-calendar-view"
            role="tab"
            aria-selected={settings.planLayout === 'days'}
            className={`segment-btn ${settings.planLayout === 'days' ? 'active' : ''}`}
            onClick={() => onUpdateSettings({ planLayout: 'days' })}
          >
            <CalendarDays size={14} style={{ verticalAlign: '-2px', marginRight: 4 }} />
            Kalender
          </button>
        </div>
      </div>

      {/* Minimal Action Row: People + Add Dish + Compact More Menu */}
      <div className="plan-toolbar">
        <button
          type="button"
          id="btn-toggle-plan-settings"
          className={`chip ${peoplePanelOpen ? 'active' : ''}`}
          onClick={() => setPeoplePanelOpen((v) => !v)}
          title="Personenzahl & Tage anpassen"
        >
          <Users size={14} />
          <span>{settings.peopleCount} Pers.</span>
        </button>

        <div className="plan-toolbar-actions">
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() =>
              openPickerFor(
                selectedCalDay ?? openMeals.length % Math.max(1, settings.daysCount),
                settings.mealMode === 'single' ? 'main' : 'dinner'
              )
            }
          >
            <Plus size={15} />
            Gericht
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-icon"
            style={{ width: 34, height: 34 }}
            aria-label="Weitere Plan-Optionen"
            title="Vorschlagen, Vorlagen, Teilen & mehr"
            onClick={() => setPlanMoreOpen(true)}
          >
            <MoreHorizontal size={17} />
          </button>
        </div>
      </div>

      {/* Optional Slim Inline Adjuster (Only People & Calendar Days — zero store/tier clutter) */}
      {peoplePanelOpen && (
        <div className="surface-card plan-inline-panel">
          <div className="plan-inline-row">
            <span className="form-label" style={{ margin: 0 }}>
              Standard-Portionen
            </span>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <div className="stepper">
                <button
                  type="button"
                  className="stepper-btn"
                  aria-label="Eine Portion weniger"
                  onClick={() =>
                    onUpdateSettings({ peopleCount: Math.max(1, settings.peopleCount - 1) })
                  }
                >
                  <Minus size={14} />
                </button>
                <span className="stepper-val">{settings.peopleCount} Pers.</span>
                <button
                  type="button"
                  className="stepper-btn"
                  aria-label="Eine Portion mehr"
                  onClick={() =>
                    onUpdateSettings({ peopleCount: Math.min(12, settings.peopleCount + 1) })
                  }
                >
                  <Plus size={14} />
                </button>
              </div>
              {openMeals.length > 0 && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => onApplyPeopleToAll(settings.peopleCount)}
                >
                  Auf alle anwenden
                </button>
              )}
            </div>
          </div>

          {settings.planLayout === 'days' && (
            <div className="plan-inline-row">
              <span className="form-label" style={{ margin: 0 }}>
                Kalender-Ansicht
              </span>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <div className="segment-group" style={{ width: 'auto' }}>
                  {[5, 7].map((d) => (
                    <button
                      key={d}
                      type="button"
                      className={`segment-btn ${settings.daysCount === d ? 'active' : ''}`}
                      onClick={() => {
                        setSelectedCalDay(null)
                        onUpdateSettings({ daysCount: d })
                      }}
                    >
                      {d} Tage
                    </button>
                  ))}
                </div>
                <div className="segment-group" style={{ width: 'auto' }}>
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
                    3 Mahlzeiten
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* MODE A: FLEXIBLE CHECKLIST */}
      {settings.planLayout === 'flexible' ? (
        <div>
          {openMeals.length === 0 ? (
            <div className="empty-state" style={{ marginBottom: 16 }}>
              <p style={{ margin: '0 0 12px', fontWeight: 600 }}>
                Noch keine Gerichte für diese Woche geplant.
              </p>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => onAutoFillWeek(currentWeekKey)}
              >
                <Wand2 size={14} /> Woche automatisch vorschlagen
              </button>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 14 }}>
              {openMeals.map((meal) => {
                const recipe = recipeMap.get(meal.recipeId)
                if (!recipe) return null
                return renderPlannedMealCard(meal, recipe)
              })}
            </div>
          )}

          {cookedMeals.length > 0 && (
            <div style={{ marginTop: 18, marginBottom: 14 }}>
              <div className="section-heading" style={{ marginTop: 0, marginBottom: 8 }}>
                <h2>
                  <CheckCircle2 size={16} color="var(--sage)" />
                  Erledigt ({cookedMeals.length})
                </h2>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {cookedMeals.map((meal) => {
                  const recipe = recipeMap.get(meal.recipeId)
                  if (!recipe) return null
                  return renderPlannedMealCard(meal, recipe)
                })}
              </div>
            </div>
          )}
        </div>
      ) : (
        /* MODE B: REAL MULTI-WEEK ISO CALENDAR */
        <div>
          <div className="calendar-nav-bar">
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-secondary btn-icon"
                style={{ width: 32, height: 32 }}
                aria-label="Vorherige Woche"
                onClick={() => {
                  setSelectedCalDay(null)
                  setWeekOffset((w) => w - 1)
                }}
              >
                <ChevronLeft size={16} />
              </button>
              <span className="calendar-range-label">
                {weekOffset === 0
                  ? 'Diese Woche'
                  : weekOffset === 1
                    ? 'Nächste Woche'
                    : weekOffset === -1
                      ? 'Letzte Woche'
                      : activeWeekNumber
                        ? `KW ${activeWeekNumber}`
                        : `Woche ${weekOffset > 0 ? `+${weekOffset}` : weekOffset}`}{' '}
                · {activeWeekNumber ? `KW ${activeWeekNumber} · ` : ''}
                {calendarDays[0]?.dateLabel} – {calendarDays[calendarDays.length - 1]?.dateLabel}
              </span>
              <button
                type="button"
                className="btn btn-secondary btn-icon"
                style={{ width: 32, height: 32 }}
                aria-label="Nächste Woche"
                onClick={() => {
                  setSelectedCalDay(null)
                  setWeekOffset((w) => w + 1)
                }}
              >
                <ChevronRight size={16} />
              </button>
              {weekOffset !== 0 && (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => {
                    setSelectedCalDay(null)
                    setWeekOffset(0)
                  }}
                >
                  Heute
                </button>
              )}
            </div>
          </div>

          {nextWeekOpenCount > 0 && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
              <button
                type="button"
                className={`chip ${settings.includeNextWeekInShopping ? 'sage-active' : ''}`}
                aria-pressed={Boolean(settings.includeNextWeekInShopping)}
                onClick={() =>
                  onUpdateSettings({
                    includeNextWeekInShopping: !settings.includeNextWeekInShopping,
                  })
                }
              >
                <ShoppingBasket size={13} />
                <span>
                  Nächste Woche ({nextWeekOpenCount}){' '}
                  {settings.includeNextWeekInShopping ? 'im Einkauf ✓' : 'mit einkaufen'}
                </span>
              </button>
            </div>
          )}

          <div className="calendar-week-strip" role="tablist" aria-label="Wochentage">
            {calendarDays.map((day) => {
              const count = activeScopeMeals.filter(
                (m) => m.dayIndex === day.dayIndex && !m.cooked
              ).length
              const selected = selectedCalDay === day.dayIndex
              return (
                <button
                  key={day.dayIndex}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  className={`calendar-day-pill ${day.isToday ? 'today' : ''} ${selected ? 'selected' : ''}`}
                  onClick={() =>
                    setSelectedCalDay((prev) => (prev === day.dayIndex ? null : day.dayIndex))
                  }
                >
                  <span className="cal-pill-wd">{day.weekdayShort}</span>
                  <span className="cal-pill-num">{day.dayNumber}</span>
                  <span className={`cal-pill-dot ${count > 0 ? 'has-meals' : ''}`}>
                    {count > 0 ? `${count}×` : '·'}
                  </span>
                </button>
              )
            })}
          </div>

          {selectedCalDay !== null && (
            <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 10 }}>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setSelectedCalDay(null)}
              >
                Alle {settings.daysCount} Tage anzeigen
              </button>
            </div>
          )}

          <div className="days-list" style={{ marginBottom: 16 }}>
            {visibleCalendarDays.map((day) => {
              const dayMeals = activeScopeMeals.filter((m) => m.dayIndex === day.dayIndex)
              const slotsToShow =
                settings.mealMode === 'single'
                  ? [{ id: 'main' as MealSlot, label: 'Hauptgericht' }]
                  : SLOTS_THREE

              return (
                <div key={day.dayIndex} className={`day-card ${day.isToday ? 'today-card' : ''}`}>
                  <div className="day-head">
                    <span className="day-title">
                      {day.weekdayLong}, {day.dateLabel}
                      {day.isToday && <span className="today-badge">Heute</span>}
                    </span>
                    {dayMeals.length > 0 && (
                      <span className="section-count">{dayMeals.length} geplant</span>
                    )}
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
                          return renderPlannedMealCard(meal, recipe)
                        })}

                        <button
                          type="button"
                          className="empty-slot-btn"
                          onClick={() => openPickerFor(day.dayIndex, slotObj.id)}
                        >
                          <Plus size={14} />
                          {slotMeals.length > 0 ? 'Weiteres Gericht' : 'Gericht wählen'}
                        </button>
                      </div>
                    )
                  })}
                </div>
              )
            })}
          </div>
        </div>
      )}

      {/* Plan-Optionen Sheet (⋯ Mehr) */}
      {planMoreOpen && (
        <ModalSheet onClose={() => setPlanMoreOpen(false)} ariaLabelledBy="plan-more-title">
          <div className="modal-header">
            <h2 id="plan-more-title" className="modal-title">
              Plan-Optionen
            </h2>
            <button
              type="button"
              className="btn btn-secondary btn-icon"
              onClick={() => setPlanMoreOpen(false)}
              aria-label="Schließen"
            >
              <X size={18} />
            </button>
          </div>
          <div className="modal-body" style={{ gap: 8 }}>
            <button
              type="button"
              id="btn-autofill-week"
              className="more-menu-row"
              onClick={() => {
                setPlanMoreOpen(false)
                onAutoFillWeek(settings.planLayout === 'days' ? activeWeekKey : currentWeekKey)
              }}
            >
              <span className="more-menu-icon">
                <Wand2 size={18} />
              </span>
              <span className="more-menu-text">
                <strong>Woche vorschlagen</strong>
                <span>Passende Gerichte für diese Woche automatisch zusammenstellen</span>
              </span>
            </button>

            <button
              type="button"
              id="btn-week-templates"
              className="more-menu-row"
              onClick={() => {
                setPlanMoreOpen(false)
                setTemplatesOpen(true)
              }}
            >
              <span className="more-menu-icon">
                <Bookmark size={18} />
              </span>
              <span className="more-menu-text">
                <strong>Wochen-Vorlagen</strong>
                <span>
                  {weekTemplates.length > 0
                    ? `${weekTemplates.length} Vorlagen · aktuellen Plan speichern oder laden`
                    : 'Aktuellen Plan als Vorlage speichern'}
                </span>
              </span>
            </button>

            {openMeals.length > 0 && (
              <button
                type="button"
                className="more-menu-row"
                onClick={() => {
                  setPlanMoreOpen(false)
                  void handleShareWeekPlan()
                }}
              >
                <span className="more-menu-icon">
                  <Share2 size={18} />
                </span>
                <span className="more-menu-text">
                  <strong>Plan teilen</strong>
                  <span>{openMeals.length} geplante Gerichte als Text versenden</span>
                </span>
              </button>
            )}

            {activeScopeMeals.length > 0 && (
              <button
                type="button"
                className="more-menu-row"
                onClick={() => {
                  setPlanMoreOpen(false)
                  onClearWeek(settings.planLayout === 'days' ? activeWeekKey : undefined)
                }}
              >
                <span className="more-menu-icon" style={{ color: 'var(--terracotta)' }}>
                  <Trash2 size={18} />
                </span>
                <span className="more-menu-text">
                  <strong>Woche leeren</strong>
                  <span>
                    Alle {activeScopeMeals.length} Einträge aus dieser Woche entfernen
                  </span>
                </span>
              </button>
            )}
          </div>
        </ModalSheet>
      )}

      {/* Week Templates Modal */}
      {templatesOpen && (
        <ModalSheet onClose={() => setTemplatesOpen(false)} ariaLabelledBy="tpl-modal-title">
            <div className="modal-header">
              <h2 id="tpl-modal-title" className="modal-title">
                Wochenvorlagen
              </h2>
              <button
                type="button"
                className="btn btn-secondary btn-icon"
                onClick={() => setTemplatesOpen(false)}
                aria-label="Schließen"
              >
                <X size={18} />
              </button>
            </div>
            <div className="modal-body">
              {openMeals.length > 0 && (
                <form
                  className="quick-plan-box"
                  onSubmit={(e) => {
                    e.preventDefault()
                    if (!newTemplateName.trim()) return
                    onSaveWeekTemplate(
                      newTemplateName.trim(),
                      '📋',
                      settings.planLayout === 'days' ? activeWeekKey : undefined
                    )
                    setNewTemplateName('')
                  }}
                >
                  <span className="form-label">
                    Aktuellen Plan ({openMeals.length} Gerichte) als Vorlage speichern
                  </span>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <input
                      type="text"
                      className="text-input"
                      placeholder="z. B. Lieblingswoche…"
                      value={newTemplateName}
                      onChange={(e) => setNewTemplateName(e.target.value)}
                    />
                    <button
                      type="submit"
                      className="btn btn-primary btn-sm"
                      disabled={!newTemplateName.trim()}
                    >
                      Speichern
                    </button>
                  </div>
                </form>
              )}

              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {weekTemplates.map((tpl) => {
                  const previewTitles = tpl.meals
                    .map((m) => recipeMap.get(m.recipeId)?.title)
                    .filter(Boolean)
                    .join(' · ')

                  return (
                    <div key={tpl.id} className="pack-card">
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'flex-start',
                          justifyContent: 'space-between',
                          gap: 8,
                        }}
                      >
                        <div>
                          <div style={{ fontWeight: 700, fontSize: '0.95rem' }}>
                            {tpl.emoji} {tpl.name}
                          </div>
                          <div className="muted-note" style={{ marginTop: 2 }}>
                            {previewTitles || `${tpl.meals.length} Gerichte`}
                          </div>
                        </div>
                        <button
                          type="button"
                          className="btn btn-ghost btn-icon"
                          aria-label="Vorlage löschen"
                          onClick={() => onDeleteWeekTemplate(tpl.id)}
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => {
                          onLoadWeekTemplate(
                            tpl.id,
                            settings.planLayout === 'days' ? activeWeekKey : currentWeekKey
                          )
                          setTemplatesOpen(false)
                        }}
                      >
                        Vorlage übernehmen
                      </button>
                    </div>
                  )
                })}
              </div>
            </div>
        </ModalSheet>
      )}

      {/* Smart Dish Picker Modal (Votes & Favorites pinned + Already-Planned indicators + 1-Tap Quick-Gericht) */}
      {pickerTarget && (() => {
        const trimmedPickerSearch = pickerSearch.trim()
        const hasExactPickerMatch =
          trimmedPickerSearch.length > 0 &&
          recipes.some((r) => r.title.trim().toLowerCase() === trimmedPickerSearch.toLowerCase())
        const showQuickPlanOption = Boolean(
          onQuickPlanNewDish && trimmedPickerSearch.length >= 2 && !hasExactPickerMatch
        )

        return (
          <ModalSheet onClose={() => setPickerTarget(null)}>
            <div className="modal-header">
              <h2 className="modal-title">Gericht wählen</h2>
              <button
                type="button"
                className="btn btn-secondary btn-icon"
                onClick={() => setPickerTarget(null)}
                aria-label="Schließen"
              >
                <X size={18} />
              </button>
            </div>
            <div className="modal-body">
              <input
                type="search"
                className="text-input"
                placeholder="Gericht suchen oder neu eintippen (z. B. Eier mit Speck)…"
                value={pickerSearch}
                onChange={(e) => setPickerSearch(e.target.value)}
              />
              <div className="chip-row" style={{ marginBottom: 0 }}>
                {(
                  [
                    { id: 'all', label: 'Alle' },
                    { id: 'voted', label: '👍 Gewünscht' },
                    { id: 'favorite', label: '❤️ Favoriten' },
                    { id: 'quick', label: '⚡ Schnell' },
                    { id: 'veggie', label: '🥦 Veggie' },
                  ] as Array<{ id: PickerFilter; label: string }>
                ).map((chip) => (
                  <button
                    key={chip.id}
                    type="button"
                    className={`chip ${pickerFilter === chip.id ? 'active' : ''}`}
                    onClick={() => setPickerFilter(chip.id)}
                  >
                    {chip.label}
                  </button>
                ))}
              </div>

              {showQuickPlanOption && (
                <button
                  type="button"
                  className="planned-meal-item"
                  style={{
                    border: '1.5px dashed var(--sage)',
                    background: 'var(--sage-soft)',
                    textAlign: 'left',
                  }}
                  onClick={() => {
                    const target = pickerTarget
                    setPickerTarget(null)
                    onQuickPlanNewDish!(trimmedPickerSearch, {
                      dayIndex: target.dayIndex,
                      slot: target.slot,
                      weekKey: target.weekKey,
                    })
                  }}
                >
                  <div className="planned-meal-thumb">
                    <DishCover recipe={{ title: trimmedPickerSearch, tags: [], ingredients: [] }} compact />
                  </div>
                  <div className="planned-meal-info">
                    <div className="planned-meal-title" style={{ color: 'var(--sage)' }}>
                      „{trimmedPickerSearch}“ als Quick-Gericht einplanen
                    </div>
                    <div className="planned-meal-sub">
                      Ohne Zutaten — direkt abhakbar im Plan
                    </div>
                  </div>
                  <Plus size={18} color="var(--sage)" />
                </button>
              )}

              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {filteredPickerRecipes.map((r) => {
                  const voteCount = votes[r.id]?.length ?? 0
                  const alreadyPlanned = plannedRecipeIdsInScope.has(r.id)
                  return (
                    <button
                      key={r.id}
                      type="button"
                      className="planned-meal-item"
                      style={{
                        border: '1px solid var(--border-soft)',
                        background: 'var(--bg-surface)',
                        textAlign: 'left',
                        opacity: alreadyPlanned ? 0.72 : 1,
                      }}
                      onClick={() => {
                        const target = pickerTarget
                        setPickerTarget(null)
                        onSelectRecipeForCheck(r, target.dayIndex, target.slot, target.weekKey)
                      }}
                    >
                      <div className="planned-meal-thumb">
                        <DishCover recipe={r} compact />
                      </div>
                      <div className="planned-meal-info">
                        <div className="planned-meal-title" style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                          <span>{r.title}</span>
                          {alreadyPlanned && (
                            <span className="tier-tag basic" style={{ fontSize: '0.68rem' }}>
                              ✓ Geplant
                            </span>
                          )}
                        </div>
                        <div className="planned-meal-sub" style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                          {r.prepMinutes > 0 ? (
                            <span>{r.prepMinutes} Min.</span>
                          ) : r.ingredients.length === 0 && !r.sourceUrl ? (
                            <span>Quick-Gericht</span>
                          ) : null}
                          {voteCount > 0 && (
                            <span style={{ color: 'var(--terracotta)', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 2 }}>
                              <ThumbsUp size={11} /> {voteCount}
                            </span>
                          )}
                          {r.favorite && (
                            <span style={{ color: 'var(--terracotta)', display: 'inline-flex', alignItems: 'center' }}>
                              <Heart size={11} fill="currentColor" />
                            </span>
                          )}
                          {r.proteinGrams >= 28 && <span>· 💪 {r.proteinGrams} g</span>}
                        </div>
                      </div>
                      <Plus size={18} color="var(--terracotta)" />
                    </button>
                  )
                })}
                {filteredPickerRecipes.length === 0 && !showQuickPlanOption && (
                  <div className="empty-state" style={{ padding: '16px 12px' }}>
                    <p className="muted-note" style={{ margin: 0 }}>
                      Keine passenden Gerichte gefunden.
                    </p>
                  </div>
                )}
              </div>
            </div>
          </ModalSheet>
        )
      })()}
    </section>
  )
}
