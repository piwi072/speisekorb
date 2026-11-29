import { useMemo, useState } from 'react'
import {
  Bookmark,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Minus,
  Plus,
  Settings2,
  Share2,
  ShoppingBasket,
  SlidersHorizontal,
  Store,
  Trash2,
  Users,
  Wand2,
  X,
} from 'lucide-react'
import { SUPERMARKETS } from '../data/catalog'
import { useEscapeClose } from '../hooks/useEscapeClose'
import type {
  BudgetTier,
  MealSlot,
  PlannedMeal,
  PlannerSettings,
  Recipe,
  SpendRecord,
  SupermarketId,
  WeekTemplate,
} from '../types'
import { formatWeekPlanText, getWeekCalendarDays } from '../utils/exportShare'
import { formatEuro } from '../utils/ingredients'
import { shareTextOrCopy } from '../utils/notifications'
import { DishCover } from './DishCover'

interface WeekPlannerProps {
  householdName: string
  settings: PlannerSettings
  recipes: Recipe[]
  plannedMeals: PlannedMeal[]
  weekTemplates: WeekTemplate[]
  spendHistory: SpendRecord[]
  openShoppingCount: number
  fridgeCount: number
  dryCount: number
  onUpdateSettings: (patch: Partial<PlannerSettings>) => void
  onApplyPeopleToAll: (count: number) => void
  onOpenDishDetail: (recipe: Recipe, meal?: PlannedMeal) => void
  onSelectRecipeForCheck: (recipe: Recipe, dayIndex: number, slot: MealSlot) => void
  onToggleMealCooked: (mealId: string) => void
  onChangeMealServings: (mealId: string, servings: number) => void
  onRemoveMeal: (mealId: string) => void
  onAutoFillWeek: () => void
  onClearWeek: () => void
  onSaveWeekTemplate: (name: string, emoji?: string) => void
  onLoadWeekTemplate: (templateId: string) => void
  onDeleteWeekTemplate: (templateId: string) => void
  onJumpToShopping: () => void
  onJumpToKitchen: () => void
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
  spendHistory,
  openShoppingCount,
  fridgeCount,
  dryCount,
  onUpdateSettings,
  onApplyPeopleToAll,
  onOpenDishDetail,
  onSelectRecipeForCheck,
  onToggleMealCooked,
  onChangeMealServings,
  onRemoveMeal,
  onAutoFillWeek,
  onClearWeek,
  onSaveWeekTemplate,
  onLoadWeekTemplate,
  onDeleteWeekTemplate,
  onJumpToShopping,
  onJumpToKitchen,
  onNotifyToast,
}: WeekPlannerProps) {
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [pickerTarget, setPickerTarget] = useState<{ dayIndex: number; slot: MealSlot } | null>(null)
  const [pickerSearch, setPickerSearch] = useState('')
  const [templatesOpen, setTemplatesOpen] = useState(false)
  const [newTemplateName, setNewTemplateName] = useState('')
  const [weekOffset, setWeekOffset] = useState(0)
  const [selectedCalDay, setSelectedCalDay] = useState<number | null>(null)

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

  const weekSpend = useMemo(() => {
    const sevenDaysAgo = nowMs - 7 * 24 * 60 * 60 * 1000
    return spendHistory
      .filter((s) => new Date(s.date).getTime() >= sevenDaysAgo)
      .reduce((acc, s) => acc + s.amount, 0)
  }, [spendHistory, nowMs])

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
    onNotifyToast(
      res === 'shared' ? 'Wochenplan geteilt!' : 'Wochenplan als Text kopiert!'
    )
  }

  return (
    <section aria-labelledby="planner-heading">
      <div className="page-head">
        <div>
          <h1 id="planner-heading" className="page-title">
            Diese Woche
          </h1>
          <p className="page-subtitle">
            Gerichte abhaken, sobald gekocht — oder im Kalender direkt auf Wochentage legen.
          </p>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button
            type="button"
            id="btn-week-templates"
            className="btn btn-secondary btn-sm"
            onClick={() => setTemplatesOpen(true)}
          >
            <Bookmark size={14} />
            Vorlagen
          </button>
          <button
            type="button"
            id="btn-autofill-week"
            className="btn btn-secondary btn-sm"
            onClick={onAutoFillWeek}
          >
            <Wand2 size={15} />
            Vorschlagen
          </button>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={onJumpToShopping}
          >
            <ShoppingBasket size={15} />
            Liste ({openShoppingCount})
          </button>
        </div>
      </div>

      {/* Ultra-compact 1-row summary bar */}
      <div className="plan-summary-bar">
        <div className="plan-summary-pills">
          <span className="summary-pill">
            <Users size={13} />
            {settings.peopleCount} {settings.peopleCount === 1 ? 'Person' : 'Personen'}
          </span>
          <span className="summary-pill">📅 {settings.daysCount} Tage</span>
          <span className="summary-pill">
            <Store size={13} />
            {SUPERMARKETS[settings.supermarket]?.label}
          </span>
          <span className="summary-pill">
            {settings.budgetTier === 'basic' ? '€ Günstig' : 'Normal'}
          </span>
        </div>

        <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
          <div className="segment-group" style={{ width: 'auto' }}>
            <button
              type="button"
              className={`segment-btn ${settings.planLayout === 'flexible' ? 'active' : ''}`}
              onClick={() => onUpdateSettings({ planLayout: 'flexible' })}
            >
              Liste
            </button>
            <button
              type="button"
              id="btn-plan-calendar-view"
              className={`segment-btn ${settings.planLayout === 'days' ? 'active' : ''}`}
              onClick={() => onUpdateSettings({ planLayout: 'days' })}
            >
              <CalendarDays size={13} style={{ verticalAlign: '-2px', marginRight: 4 }} />
              Kalender
            </button>
          </div>
          <button
            type="button"
            id="btn-toggle-plan-settings"
            className={`btn btn-sm ${settingsOpen ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setSettingsOpen((v) => !v)}
          >
            <SlidersHorizontal size={14} />
            Anpassen
          </button>
        </div>
      </div>

      {/* Collapsible Planning Controls */}
      {settingsOpen && (
        <div style={{ marginBottom: 18 }}>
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
                    onClick={() => {
                      setSelectedCalDay(null)
                      onUpdateSettings({ daysCount: d })
                    }}
                  >
                    {d} Tage
                  </button>
                ))}
              </div>
            </div>

            <div className="control-box">
              <div className="control-label">
                <span>Stufe</span>
              </div>
              <div className="segment-group">
                {(['basic', 'normal'] as BudgetTier[]).map((t) => (
                  <button
                    key={t}
                    type="button"
                    className={`segment-btn ${settings.budgetTier === t ? 'active' : ''}`}
                    onClick={() => onUpdateSettings({ budgetTier: t })}
                  >
                    {t === 'basic' ? '€ Günstig' : 'Normal'}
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

            {settings.planLayout === 'days' && (
              <div className="control-box">
                <div className="control-label">
                  <span>Tages-Raster</span>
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
            )}
          </div>

          <div className="budget-card" style={{ marginBottom: 0 }}>
            <div className="budget-top" style={{ marginBottom: settings.budgetEnabled ? 8 : 0 }}>
              <label
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 8,
                  cursor: 'pointer',
                  fontWeight: 700,
                  fontSize: '0.88rem',
                }}
              >
                <input
                  type="checkbox"
                  checked={settings.budgetEnabled}
                  onChange={(e) => onUpdateSettings({ budgetEnabled: e.target.checked })}
                  style={{ width: 17, height: 17, accentColor: 'var(--terracotta)' }}
                />
                Wochenbudget anhand echter Kassenbons verfolgen
              </label>

              {settings.budgetEnabled && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span style={{ fontSize: '0.84rem', fontWeight: 700 }}>
                    {formatEuro(weekSpend)}
                  </span>
                  <span className="muted-note">/</span>
                  <input
                    type="number"
                    min={10}
                    max={500}
                    step={5}
                    className="text-input"
                    style={{ width: 78, padding: '5px 8px', fontSize: '0.84rem', textAlign: 'right' }}
                    value={settings.weeklyBudget}
                    onChange={(e) =>
                      onUpdateSettings({ weeklyBudget: Math.max(10, Number(e.target.value) || 80) })
                    }
                  />
                  <span style={{ fontSize: '0.84rem', fontWeight: 600 }}>€</span>
                </div>
              )}
            </div>

            {settings.budgetEnabled && (
              <div className="budget-track">
                <div
                  className={`budget-fill ${
                    weekSpend > settings.weeklyBudget
                      ? 'over'
                      : weekSpend > settings.weeklyBudget * 0.85
                        ? 'warn'
                        : ''
                  }`}
                  style={{
                    width: `${Math.min(100, Math.round((weekSpend / Math.max(1, settings.weeklyBudget)) * 100))}%`,
                  }}
                />
              </div>
            )}
          </div>
        </div>
      )}

      {settings.budgetEnabled && !settingsOpen && (
        <div className="budget-card" style={{ padding: '10px 14px' }}>
          <div className="budget-top" style={{ marginBottom: 6 }}>
            <span style={{ fontSize: '0.82rem', fontWeight: 700 }}>
              Ausgaben (7 Tage): {formatEuro(weekSpend)} / {formatEuro(settings.weeklyBudget)}
            </span>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              style={{ padding: '2px 8px', fontSize: '0.75rem' }}
              onClick={() => setSettingsOpen(true)}
            >
              <Settings2 size={12} /> Ändern
            </button>
          </div>
          <div className="budget-track">
            <div
              className={`budget-fill ${weekSpend > settings.weeklyBudget ? 'over' : ''}`}
              style={{
                width: `${Math.min(100, Math.round((weekSpend / Math.max(1, settings.weeklyBudget)) * 100))}%`,
              }}
            />
          </div>
        </div>
      )}

      {/* MODE A: FLEXIBLE "LISTE" */}
      {settings.planLayout === 'flexible' ? (
        <div>
          <div className="section-heading" style={{ marginTop: 6, flexWrap: 'wrap' }}>
            <h2>Geplante Gerichte ({openMeals.length} offen)</h2>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {openMeals.length > 0 && (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={handleShareWeekPlan}
                >
                  <Share2 size={14} /> Teilen
                </button>
              )}
              {plannedMeals.length > 0 && (
                <button type="button" className="btn btn-ghost btn-sm" onClick={onClearWeek}>
                  <Trash2 size={14} /> Leeren
                </button>
              )}
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => {
                  setPickerSearch('')
                  setPickerTarget({ dayIndex: openMeals.length % settings.daysCount, slot: 'main' })
                }}
              >
                <Plus size={14} /> Gericht
              </button>
            </div>
          </div>

          {openMeals.length === 0 ? (
            <div className="empty-state" style={{ marginBottom: 16 }}>
              <p style={{ margin: '0 0 10px', fontWeight: 700 }}>
                Noch keine offenen Gerichte für diese Woche.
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
                  <Plus size={14} /> Selbst wählen
                </button>
              </div>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 18 }}>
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
                      style={{ overflow: 'hidden', cursor: 'pointer' }}
                      onClick={() => onOpenDishDetail(recipe, meal)}
                    >
                      <DishCover recipe={recipe} compact className="flexible-meal-thumb" />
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
                          ? `0 Min. · ${meal.servings} Pers. · schon mitgekauft`
                          : `${recipe.prepMinutes} Min. · ${meal.servings} Pers.${meal.note ? ` · „${meal.note}“` : ''}`}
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
                        <span className="stepper-val" style={{ minWidth: 26 }}>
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
                      title="Als gekocht/gegessen abhaken"
                      onClick={() => onToggleMealCooked(meal.id)}
                    >
                      <Check size={14} />
                      {meal.isLeftover ? 'Gegessen' : 'Gekocht'}
                    </button>
                  </div>
                )
              })}
            </div>
          )}

          {cookedMeals.length > 0 && (
            <div style={{ marginBottom: 18 }}>
              <div className="section-heading">
                <h2>
                  <CheckCircle2 size={16} color="var(--sage)" />
                  Schon gekocht ({cookedMeals.length})
                </h2>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {cookedMeals.map((meal) => {
                  const recipe = recipeMap.get(meal.recipeId)
                  if (!recipe) return null
                  return (
                    <div key={meal.id} className="flexible-meal-card cooked">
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
                        <div className="planned-meal-sub">{meal.servings} Pers. · erledigt</div>
                      </div>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => onToggleMealCooked(meal.id)}
                      >
                        Wieder öffnen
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
                  )
                })}
              </div>
            </div>
          )}
        </div>
      ) : (
        /* MODE B: SIMPLER IN-APP WOCHENKALENDER */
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

            <div style={{ display: 'flex', gap: 6 }}>
              {openMeals.length > 0 && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={handleShareWeekPlan}
                >
                  <Share2 size={14} /> Plan teilen
                </button>
              )}
              {plannedMeals.length > 0 && (
                <button type="button" className="btn btn-ghost btn-sm" onClick={onClearWeek}>
                  <Trash2 size={14} /> Leeren
                </button>
              )}
            </div>
          </div>

          {/* Compact 7-day visual calendar strip */}
          <div className="calendar-week-strip" role="tablist" aria-label="Wochentage">
            {calendarDays.map((day) => {
              const count = plannedMeals.filter((m) => m.dayIndex === day.dayIndex && !m.cooked).length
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

          <div className="days-list" style={{ marginBottom: 18 }}>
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
                    <span className="section-count">
                      {dayMeals.length === 0 ? 'Frei' : `${dayMeals.length} geplant`}
                    </span>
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
                              <div className="planned-meal-thumb" style={{ overflow: 'hidden' }}>
                                <DishCover recipe={recipe} compact className="planned-meal-thumb" />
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
                                    : `${meal.servings} Pers.${meal.note ? ` · „${meal.note}“` : ''}`}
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

      {/* Clean link card to Kitchen Pantry */}
      <div className="surface-card planned-banner-card" style={{ marginBottom: 0 }}>
        <div>
          <div style={{ fontWeight: 700, fontSize: '0.9rem' }}>
            🥬 Frisches &amp; Vorrat ({fridgeCount}) &amp; 🧂 Gewürzregal ({dryCount})
          </div>
          <p className="muted-note" style={{ marginTop: 2 }}>
            Gelernte Gewürze &amp; vorhandene Vorräte werden automatisch abgezogen — Nudeln &amp; Reis kommen normal auf die Liste.
          </p>
        </div>
        <button type="button" className="btn btn-secondary btn-sm" onClick={onJumpToKitchen}>
          Küche prüfen →
        </button>
      </div>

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
                    Aktuellen Plan ({openMeals.length} Gerichte) als Vorlage merken
                  </span>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <input
                      type="text"
                      className="text-input"
                      placeholder="z. B. Normale Woche, Prüfungsphase…"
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
                        Vorlage für diese Woche übernehmen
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
            <div className="modal-header">
              <h2 className="modal-title">Gericht hinzufügen</h2>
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
                      const target = pickerTarget
                      setPickerTarget(null)
                      onSelectRecipeForCheck(r, target.dayIndex, target.slot)
                    }}
                  >
                    <div className="planned-meal-thumb" style={{ overflow: 'hidden' }}>
                      <DishCover recipe={r} compact className="planned-meal-thumb" />
                    </div>
                    <div className="planned-meal-info">
                      <div className="planned-meal-title">{r.title}</div>
                      <div className="planned-meal-sub">
                        {r.prepMinutes} Min. · {r.tier === 'basic' ? '€ Günstig' : 'Normal'}
                        {r.proteinGrams >= 25 ? ` · 💪 ${r.proteinGrams} g Protein` : ''}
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
