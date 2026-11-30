import { useMemo, useState } from 'react'
import {
  Bookmark,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Heart,
  ListChecks,
  MessageSquareText,
  Minus,
  Plus,
  Share2,
  ShoppingBasket,
  Trash2,
  Users,
  Wand2,
  X,
} from 'lucide-react'
import { useEscapeClose } from '../hooks/useEscapeClose'
import type {
  MealSlot,
  PlannedMeal,
  PlannerSettings,
  Recipe,
  WeekTemplate,
} from '../types'
import { formatWeekPlanText, getWeekCalendarDays } from '../utils/exportShare'
import { shareTextOrCopy } from '../utils/notifications'
import { DishCover } from './DishCover'

interface WeekPlannerProps {
  householdName: string
  settings: PlannerSettings
  recipes: Recipe[]
  plannedMeals: PlannedMeal[]
  weekTemplates: WeekTemplate[]
  openShoppingCount: number
  onUpdateSettings: (patch: Partial<PlannerSettings>) => void
  onApplyPeopleToAll: (count: number) => void
  onOpenDishDetail: (recipe: Recipe, meal?: PlannedMeal) => void
  onSelectRecipeForCheck: (recipe: Recipe, dayIndex: number, slot: MealSlot) => void
  onToggleMealCooked: (mealId: string) => void
  onToggleFavorite: (recipeId: string) => void
  onUpdateFamilyNote: (recipeId: string, familyNote: string) => void
  onChangeMealServings: (mealId: string, servings: number) => void
  onRemoveMeal: (mealId: string) => void
  onAutoFillWeek: () => void
  onClearWeek: () => void
  onSaveWeekTemplate: (name: string, emoji?: string) => void
  onLoadWeekTemplate: (templateId: string) => void
  onDeleteWeekTemplate: (templateId: string) => void
  onJumpToShopping: () => void
  onNotifyToast: (msg: string) => void
}

const SLOTS_THREE: Array<{ id: MealSlot; label: string }> = [
  { id: 'breakfast', label: 'Frühstück' },
  { id: 'lunch', label: 'Mittagessen' },
  { id: 'dinner', label: 'Abendessen' },
]

export function WeekPlanner({
  householdName,
  settings,
  recipes,
  plannedMeals,
  weekTemplates,
  openShoppingCount,
  onUpdateSettings,
  onApplyPeopleToAll,
  onOpenDishDetail,
  onSelectRecipeForCheck,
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
  onJumpToShopping,
  onNotifyToast,
}: WeekPlannerProps) {
  const [peoplePanelOpen, setPeoplePanelOpen] = useState(false)
  const [pickerTarget, setPickerTarget] = useState<{ dayIndex: number; slot: MealSlot } | null>(null)
  const [pickerSearch, setPickerSearch] = useState('')
  const [templatesOpen, setTemplatesOpen] = useState(false)
  const [newTemplateName, setNewTemplateName] = useState('')
  const [weekOffset, setWeekOffset] = useState(0)
  const [selectedCalDay, setSelectedCalDay] = useState<number | null>(null)
  const [feedbackMealId, setFeedbackMealId] = useState<string | null>(null)
  const [feedbackDraft, setFeedbackDraft] = useState('')

  const closeTopModal = () => {
    if (pickerTarget) setPickerTarget(null)
    else if (templatesOpen) setTemplatesOpen(false)
  }
  useEscapeClose(closeTopModal, Boolean(pickerTarget || templatesOpen))

  const recipeMap = useMemo(() => new Map(recipes.map((r) => [r.id, r])), [recipes])
  const openMeals = useMemo(() => plannedMeals.filter((m) => !m.cooked), [plannedMeals])
  const cookedMeals = useMemo(() => plannedMeals.filter((m) => m.cooked), [plannedMeals])

  const [nowMs] = useState(() => Date.now())

  const calendarDays = useMemo(
    () => getWeekCalendarDays(settings.daysCount, weekOffset, new Date(nowMs)),
    [settings.daysCount, weekOffset, nowMs]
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

  const handleShareWeekPlan = async () => {
    const text = formatWeekPlanText(openMeals, recipes, {
      householdName,
      daysCount: settings.daysCount,
      weekOffset,
      baseDate: new Date(nowMs),
    })
    const res = await shareTextOrCopy(`Wochenplan ${householdName}`, text)
    onNotifyToast(res === 'shared' ? 'Wochenplan geteilt' : 'Wochenplan kopiert')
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

      {/* Minimal Action Row: Only People + Add / Suggest / Templates */}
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
            onClick={() => {
              setPickerSearch('')
              setPickerTarget({
                dayIndex: openMeals.length % Math.max(1, settings.daysCount),
                slot: 'main',
              })
            }}
          >
            <Plus size={15} />
            Gericht
          </button>
          <button
            type="button"
            id="btn-autofill-week"
            className="btn btn-secondary btn-sm"
            onClick={onAutoFillWeek}
          >
            <Wand2 size={14} />
            Vorschlagen
          </button>
          <button
            type="button"
            id="btn-week-templates"
            className="btn btn-secondary btn-sm"
            onClick={() => setTemplatesOpen(true)}
          >
            <Bookmark size={14} />
            Vorlagen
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
              <div style={{ display: 'flex', gap: 8, justifyContent: 'center', flexWrap: 'wrap' }}>
                <button type="button" className="btn btn-primary btn-sm" onClick={onAutoFillWeek}>
                  <Wand2 size={14} /> Woche vorschlagen
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setTemplatesOpen(true)}
                >
                  <Bookmark size={14} /> Vorlage laden
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => {
                    setPickerSearch('')
                    setPickerTarget({ dayIndex: 0, slot: 'main' })
                  }}
                >
                  <Plus size={14} /> Gericht wählen
                </button>
              </div>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 14 }}>
              {openMeals.map((meal) => {
                const recipe = recipeMap.get(meal.recipeId)
                if (!recipe) return null
                return (
                  <div
                    key={meal.id}
                    className={`flexible-meal-card ${meal.isLeftover ? 'leftover-card' : ''}`}
                  >
                    <div
                      className="flexible-meal-thumb"
                      onClick={() => onOpenDishDetail(recipe, meal)}
                    >
                      <DishCover recipe={recipe} compact />
                    </div>
                    <div
                      className="planned-meal-info"
                      onClick={() => onOpenDishDetail(recipe, meal)}
                    >
                      <div className="planned-meal-title">
                        {meal.isLeftover && <span className="leftover-badge">🍱 Reste</span>}
                        {recipe.title}
                      </div>
                      <div className="planned-meal-sub">
                        {meal.isLeftover
                          ? `${meal.servings} Pers. · Reste vom Vortag`
                          : `${recipe.prepMinutes} Min. · ${meal.servings} Pers.${meal.note ? ` · ${meal.note}` : ''}`}
                      </div>
                    </div>

                    {!meal.isLeftover && (
                      <div className="stepper" aria-label="Personen">
                        <button
                          type="button"
                          className="stepper-btn"
                          onClick={() =>
                            meal.servings > 1
                              ? onChangeMealServings(meal.id, meal.servings - 1)
                              : onRemoveMeal(meal.id)
                          }
                        >
                          <Minus size={12} />
                        </button>
                        <span className="stepper-val" style={{ minWidth: 24 }}>
                          {meal.servings}
                        </span>
                        <button
                          type="button"
                          className="stepper-btn"
                          onClick={() =>
                            onChangeMealServings(meal.id, Math.min(12, meal.servings + 1))
                          }
                        >
                          <Plus size={12} />
                        </button>
                      </div>
                    )}

                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      title="Als gekocht abhaken"
                      onClick={() => onToggleMealCooked(meal.id)}
                    >
                      <Check size={14} />
                      <span className="hide-xs">{meal.isLeftover ? 'Gegessen' : 'Gekocht'}</span>
                    </button>
                  </div>
                )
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
                  const isEditingFeedback = feedbackMealId === meal.id
                  return (
                    <div
                      key={meal.id}
                      className="flexible-meal-card cooked"
                      style={{ flexWrap: 'wrap' }}
                    >
                      <div
                        className="planned-meal-info"
                        onClick={() => onOpenDishDetail(recipe, meal)}
                      >
                        <div
                          className="planned-meal-title"
                          style={{ textDecoration: 'line-through' }}
                        >
                          {meal.isLeftover ? `🍱 Reste: ${recipe.title}` : recipe.title}
                        </div>
                        <div className="planned-meal-sub">
                          {meal.servings} Pers. · gekocht
                          {recipe.familyNote ? ` · 📌 ${recipe.familyNote}` : ''}
                        </div>
                      </div>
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
                        Notiz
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
                })}
              </div>
            </div>
          )}
        </div>
      ) : (
        /* MODE B: CLEAN IN-APP WEEK CALENDAR */
        <div>
          <div className="calendar-nav-bar">
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <button
                type="button"
                className="btn btn-secondary btn-icon"
                style={{ width: 32, height: 32 }}
                aria-label="Vorherige Woche"
                onClick={() => setWeekOffset((w) => w - 1)}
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
                      : `Woche ${weekOffset > 0 ? `+${weekOffset}` : weekOffset}`}{' '}
                · {calendarDays[0]?.dateLabel} – {calendarDays[calendarDays.length - 1]?.dateLabel}
              </span>
              <button
                type="button"
                className="btn btn-secondary btn-icon"
                style={{ width: 32, height: 32 }}
                aria-label="Nächste Woche"
                onClick={() => setWeekOffset((w) => w + 1)}
              >
                <ChevronRight size={16} />
              </button>
              {weekOffset !== 0 && (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => setWeekOffset(0)}
                >
                  Heute
                </button>
              )}
            </div>
          </div>

          <div className="calendar-week-strip" role="tablist" aria-label="Wochentage">
            {calendarDays.map((day) => {
              const count = plannedMeals.filter(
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
              const dayMeals = plannedMeals.filter((m) => m.dayIndex === day.dayIndex)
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
                          return (
                            <div
                              key={meal.id}
                              className="planned-meal-item"
                              style={{ opacity: meal.cooked ? 0.58 : 1 }}
                            >
                              <div className="planned-meal-thumb">
                                <DishCover recipe={recipe} compact />
                              </div>
                              <div
                                className="planned-meal-info"
                                onClick={() => onOpenDishDetail(recipe, meal)}
                              >
                                <div
                                  className="planned-meal-title"
                                  style={{ textDecoration: meal.cooked ? 'line-through' : 'none' }}
                                >
                                  {meal.isLeftover && (
                                    <span className="leftover-badge">🍱 Reste</span>
                                  )}
                                  {recipe.title}
                                </div>
                                <div className="planned-meal-sub">
                                  {meal.isLeftover
                                    ? `${meal.servings} Pers. · Reste vom Vortag`
                                    : `${meal.servings} Pers.${meal.note ? ` · ${meal.note}` : ''}`}
                                </div>
                              </div>
                              <button
                                type="button"
                                className="btn btn-ghost btn-icon"
                                title="Als gekocht markieren"
                                onClick={() => onToggleMealCooked(meal.id)}
                              >
                                <Check size={15} color={meal.cooked ? 'var(--sage)' : undefined} />
                              </button>
                              <button
                                type="button"
                                className="btn btn-ghost btn-icon"
                                aria-label="Entfernen"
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
                            setPickerTarget({ dayIndex: day.dayIndex, slot: slotObj.id })
                          }}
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

      {/* Quiet Bottom Actions Row */}
      {(plannedMeals.length > 0 || openShoppingCount > 0) && (
        <div className="plan-footer-actions">
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {openMeals.length > 0 && (
              <button type="button" className="btn btn-ghost btn-sm" onClick={handleShareWeekPlan}>
                <Share2 size={14} /> Plan teilen
              </button>
            )}
            {plannedMeals.length > 0 && (
              <button type="button" className="btn btn-ghost btn-sm" onClick={onClearWeek}>
                <Trash2 size={14} /> Woche leeren
              </button>
            )}
          </div>

          {openShoppingCount > 0 && (
            <button type="button" className="btn btn-sage btn-sm" onClick={onJumpToShopping}>
              <ShoppingBasket size={14} />
              Zur Einkaufsliste ({openShoppingCount})
            </button>
          )}
        </div>
      )}

      {/* Week Templates Modal */}
      {templatesOpen && (
        <div
          className="modal-backdrop"
          onClick={() => setTemplatesOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-labelledby="tpl-modal-title"
        >
          <div className="modal-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-grabber" aria-hidden="true" />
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
                    onSaveWeekTemplate(newTemplateName.trim(), '📋')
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
                    .filter((m) => !m.isLeftover)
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
                          onLoadWeekTemplate(tpl.id)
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
          </div>
        </div>
      )}

      {/* Dish Picker Modal */}
      {pickerTarget && (
        <div
          className="modal-backdrop"
          onClick={() => setPickerTarget(null)}
          role="dialog"
          aria-modal="true"
        >
          <div className="modal-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-grabber" aria-hidden="true" />
            <div className="modal-header">
              <h2 className="modal-title">Gericht wählen</h2>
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
                      const target = pickerTarget
                      setPickerTarget(null)
                      onSelectRecipeForCheck(r, target.dayIndex, target.slot)
                    }}
                  >
                    <div className="planned-meal-thumb">
                      <DishCover recipe={r} compact />
                    </div>
                    <div className="planned-meal-info">
                      <div className="planned-meal-title">{r.title}</div>
                      <div className="planned-meal-sub">
                        {r.prepMinutes} Min.
                        {r.proteinGrams >= 28 ? ` · 💪 ${r.proteinGrams} g Protein` : ''}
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
