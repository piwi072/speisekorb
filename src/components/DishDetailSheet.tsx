import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ChefHat,
  ChevronDown,
  ChevronUp,
  Clock,
  CopyPlus,
  ExternalLink,
  Heart,
  ListChecks,
  MessageSquareText,
  Minus,
  Pause,
  Pencil,
  Play,
  Plus,
  Sparkles,
  Sun,
  Timer,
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
import {
  extractStepTimers,
  formatTimerCountdown,
  matchStepIngredients,
  playTimerChime,
} from '../utils/cookingTimers'
import { createId } from '../utils/id'
import {
  buildCanonicalKeySet,
  formatAmount,
  inferItemMeta,
  isLongLastingIngredient,
  normalizeKey,
  resolveCanonicalCatalogKey,
} from '../utils/ingredients'
import { sendLocalNotification } from '../utils/notifications'
import { detectSocialRecipeSource } from '../utils/recipeImport'
import { DishCover } from './DishCover'
import { ItemIcon } from './ItemIcon'
import { ModalSheet } from './ModalSheet'

interface ActiveCookTimer {
  id: string
  stepNumber: number
  label: string
  endTimeMs: number | null
  pausedRemainingSec: number
  finished: boolean
}

interface DishDetailSheetProps {
  recipe: Recipe
  existingPlan?: PlannedMeal
  initialViewMode?: 'plan' | 'cook'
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
  onToggleMealCooked?: (mealId: string) => void
  onToggleDryStaple: (ingredientName: string) => void
  onToggleFavorite: (recipeId: string) => void
  onUpdateFamilyNote?: (recipeId: string, familyNote: string) => void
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
  initialViewMode = 'plan',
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
  onToggleMealCooked,
  onToggleDryStaple,
  onToggleFavorite,
  onUpdateFamilyNote,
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
  const [editingFamilyNote, setEditingFamilyNote] = useState(false)
  const [familyNoteDraft, setFamilyNoteDraft] = useState(recipe.familyNote ?? '')
  const [showCookIngredients, setShowCookIngredients] = useState(false)

  const [timers, setTimers] = useState<ActiveCookTimer[]>([])
  const [nowMs, setNowMs] = useState(() => Date.now())
  const rangIdsRef = useRef<Set<string>>(new Set())

  const drySet = useMemo(() => buildCanonicalKeySet(pantry.dryStapleKeys), [pantry.dryStapleKeys])
  const fridgeSet = useMemo(() => buildCanonicalKeySet(pantry.fridgeKeys), [pantry.fridgeKeys])
  const onListSet = useMemo(
    () =>
      buildCanonicalKeySet(
        openShoppingItems.filter((i) => !i.checked).map((i) => i.normalizedKey)
      ),
    [openShoppingItems]
  )
  const [ownedKeys, setOwnedKeys] = useState<string[]>(() => {
    const initial = new Set(existingPlan?.ownedIngredientKeys ?? [])
    for (const ing of recipe.ingredients) {
      if (isLongLastingIngredient(ing.name, ing.category)) continue
      const k = normalizeKey(ing.name)
      const canon = resolveCanonicalCatalogKey(k)
      if ((fridgeSet.has(k) || fridgeSet.has(canon)) && !onListSet.has(k) && !onListSet.has(canon)) {
        initial.add(k)
      }
    }
    return Array.from(initial)
  })
  const [viewMode, setViewMode] = useState<'plan' | 'cook'>(initialViewMode)
  const [cookPhase, setCookPhase] = useState<'prep' | 'steps'>(() =>
    recipe.ingredients.length > 0 ? 'prep' : 'steps'
  )
  const [cookStepLayout, setCookStepLayout] = useState<'focus' | 'all'>('focus')
  const [activeStepIdx, setActiveStepIdx] = useState(0)
  const [readyIngIndices, setReadyIngIndices] = useState<number[]>([])
  const [doneSteps, setDoneSteps] = useState<number[]>([])
  const [wakeLockActive, setWakeLockActive] = useState(false)
  const factor = servings / Math.max(1, recipe.defaultServings)

  const stepMatchedIngredients = useMemo(
    () => recipe.steps.map((step) => matchStepIngredients(step, recipe.ingredients)),
    [recipe.steps, recipe.ingredients]
  )

  const hasRunningTimers = timers.some((t) => t.endTimeMs !== null && !t.finished)

  useEffect(() => {
    if (!hasRunningTimers) return

    const id = window.setInterval(() => {
      const curr = Date.now()
      setNowMs(curr)
      setTimers((prev) => {
        let changed = false
        const next = prev.map((t) => {
          if (t.endTimeMs !== null && !t.finished && curr >= t.endTimeMs) {
            changed = true
            if (!rangIdsRef.current.has(t.id)) {
              rangIdsRef.current.add(t.id)
              playTimerChime()
              sendLocalNotification(
                `⏱ Timer fertig (${t.label})`,
                `${recipe.title} — Schritt ${t.stepNumber}`,
                { tag: `timer-${t.id}` }
              )
            }
            return { ...t, endTimeMs: null, pausedRemainingSec: 0, finished: true }
          }
          return t
        })
        return changed ? next : prev
      })
    }, 500)

    return () => window.clearInterval(id)
  }, [hasRunningTimers, recipe.title])

  const startStepTimer = (stepNumber: number, label: string, seconds: number) => {
    const curr = Date.now()
    setNowMs(curr)
    setTimers((prev) => [
      ...prev,
      {
        id: createId('timer'),
        stepNumber,
        label,
        endTimeMs: curr + seconds * 1000,
        pausedRemainingSec: seconds,
        finished: false,
      },
    ])
  }

  const togglePauseTimer = (timerId: string) => {
    const curr = Date.now()
    setNowMs(curr)
    setTimers((prev) =>
      prev.map((t) => {
        if (t.id !== timerId || t.finished) return t
        if (t.endTimeMs !== null) {
          const rem = Math.max(1, Math.ceil((t.endTimeMs - curr) / 1000))
          return { ...t, endTimeMs: null, pausedRemainingSec: rem }
        }
        return { ...t, endTimeMs: curr + t.pausedRemainingSec * 1000 }
      })
    )
  }

  const addMinuteToTimer = (timerId: string) => {
    const curr = Date.now()
    setNowMs(curr)
    setTimers((prev) =>
      prev.map((t) => {
        if (t.id !== timerId) return t
        rangIdsRef.current.delete(t.id)
        if (t.endTimeMs !== null && !t.finished) {
          return { ...t, endTimeMs: t.endTimeMs + 60_000 }
        }
        const baseSec = t.finished ? 0 : t.pausedRemainingSec
        return {
          ...t,
          endTimeMs: curr + (baseSec + 60) * 1000,
          pausedRemainingSec: baseSec + 60,
          finished: false,
        }
      })
    )
  }

  const removeTimer = (timerId: string) => {
    rangIdsRef.current.delete(timerId)
    setTimers((prev) => prev.filter((t) => t.id !== timerId))
  }

  useEffect(() => {
    if (viewMode !== 'cook' || !('wakeLock' in navigator)) return
    let sentinel: WakeLockSentinel | null = null
    let cancelled = false

    const acquire = () => {
      if (cancelled || document.visibilityState === 'hidden') return
      navigator.wakeLock
        .request('screen')
        .then((lock) => {
          if (cancelled) {
            void lock.release()
          } else {
            sentinel = lock
            setWakeLockActive(true)
            lock.addEventListener('release', () => {
              if (!cancelled) setWakeLockActive(false)
            })
          }
        })
        .catch(() => {
          // Ignore if battery saver blocks wake lock
        })
    }

    acquire()
    const onVisibility = () => {
      if (document.visibilityState === 'visible') acquire()
    }
    document.addEventListener('visibilitychange', onVisibility)

    return () => {
      cancelled = true
      setWakeLockActive(false)
      document.removeEventListener('visibilitychange', onVisibility)
      if (sentinel) void sentinel.release()
    }
  }, [viewMode])

  const toggleStep = (idx: number) => {
    setDoneSteps((prev) => (prev.includes(idx) ? prev.filter((i) => i !== idx) : [...prev, idx]))
  }

  const toggleReadyIng = (idx: number) => {
    setReadyIngIndices((prev) =>
      prev.includes(idx) ? prev.filter((i) => i !== idx) : [...prev, idx]
    )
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

  const totalIngredients = recipe.ingredients.length
  const readyCount = readyIngIndices.length
  const allReady = totalIngredients > 0 && readyCount >= totalIngredients
  const totalSteps = recipe.steps.length
  const safeStepIdx = Math.max(0, Math.min(activeStepIdx, Math.max(0, totalSteps - 1)))
  const activeStepText = recipe.steps[safeStepIdx] ?? ''
  const activeStepTimers = activeStepText ? extractStepTimers(activeStepText) : []
  const activeStepIngs = stepMatchedIngredients[safeStepIdx] ?? []
  const isLastStep = totalSteps > 0 && safeStepIdx === totalSteps - 1
  const stepProgressPct =
    totalSteps > 0
      ? Math.round(
          (Math.max(doneSteps.length, cookStepLayout === 'focus' ? safeStepIdx + 1 : 0) /
            totalSteps) *
            100
        )
      : 0
  const prepProgressPct =
    totalIngredients > 0 ? Math.round((readyCount / totalIngredients) * 100) : 100

  const handleFinishCooking = () => {
    if (totalSteps > 0) {
      setDoneSteps(recipe.steps.map((_, i) => i))
    }
    if (existingPlan && !existingPlan.cooked && onToggleMealCooked) {
      onToggleMealCooked(existingPlan.id)
      onClose()
    }
  }

  return (
    <ModalSheet onClose={onClose} ariaLabelledBy="dish-modal-title">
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
          {timers.length > 0 && (
            <div className="active-timers-stack" role="region" aria-label="Aktive Koch-Timer">
              {timers.map((t) => {
                const remSec = t.finished
                  ? 0
                  : t.endTimeMs !== null
                    ? Math.max(0, Math.ceil((t.endTimeMs - nowMs) / 1000))
                    : t.pausedRemainingSec

                return (
                  <div key={t.id} className={`active-timer-bar ${t.finished ? 'done' : ''}`}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 9, minWidth: 0 }}>
                      <Timer size={16} color={t.finished ? 'var(--terracotta)' : 'var(--sage)'} />
                      <span className="active-timer-clock">
                        {t.finished ? 'Fertig!' : formatTimerCountdown(remSec)}
                      </span>
                      <span className="muted-note" style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        Schritt {t.stepNumber} ({t.label})
                      </span>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexShrink: 0 }}>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        style={{ padding: '4px 8px', fontSize: '0.74rem' }}
                        onClick={() => addMinuteToTimer(t.id)}
                      >
                        +1m
                      </button>
                      {!t.finished && (
                        <button
                          type="button"
                          className="btn btn-secondary btn-icon"
                          style={{ width: 28, height: 28 }}
                          aria-label={t.endTimeMs !== null ? 'Pausieren' : 'Weiterlaufen'}
                          onClick={() => togglePauseTimer(t.id)}
                        >
                          {t.endTimeMs !== null ? <Pause size={13} /> : <Play size={13} />}
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn btn-ghost btn-icon"
                        style={{ width: 28, height: 28 }}
                        aria-label="Timer beenden"
                        onClick={() => removeTimer(t.id)}
                      >
                        <X size={14} />
                      </button>
                    </div>
                  </div>
                )
              })}
            </div>
          )}

          <div className="segment-group" role="tablist" aria-label="Ansicht wählen">
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'plan'}
              className={`segment-btn ${viewMode === 'plan' ? 'active' : ''}`}
              onClick={() => setViewMode('plan')}
            >
              Einplanen &amp; Übersicht
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'cook'}
              className={`segment-btn ${viewMode === 'cook' ? 'active' : ''}`}
              onClick={() => setViewMode('cook')}
            >
              <ChefHat size={14} style={{ verticalAlign: '-2px', marginRight: 5 }} />
              Kochen{recipe.steps.length > 0 ? ` (${recipe.steps.length})` : ''}
            </button>
          </div>

          {viewMode === 'plan' && (
            <>
              <div className="detail-hero-cover">
                <DishCover recipe={recipe} />
              </div>

              {recipe.sourceUrl && /^https?:\/\//i.test(recipe.sourceUrl) && (() => {
                const social = detectSocialRecipeSource(recipe.sourceUrl)
                const isInstagram = social === 'instagram'
                const label =
                  social === 'instagram'
                    ? 'Auf Instagram ansehen'
                    : social === 'tiktok'
                      ? 'Auf TikTok ansehen'
                      : social === 'youtube'
                        ? 'Video auf YouTube ansehen'
                        : 'Original-Rezept öffnen'
                return (
                  <a
                    href={recipe.sourceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={`source-link-cta ${isInstagram ? 'instagram' : ''}`}
                  >
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                      <ExternalLink size={16} style={{ flexShrink: 0 }} />
                      <span style={{ fontWeight: 700 }}>{label}</span>
                    </span>
                    <span className="source-link-host">
                      {(() => {
                        try {
                          return new URL(recipe.sourceUrl).hostname.replace(/^www\./, '')
                        } catch {
                          return 'Link'
                        }
                      })()}
                    </span>
                  </a>
                )
              })()}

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

              {/* Persistent Household Note ("Wie war's? / Familien-Notiz") */}
              {onUpdateFamilyNote &&
                (editingFamilyNote ? (
                  <div className="family-note-box">
                    <span className="form-label" style={{ margin: 0 }}>
                      Familien-Notiz für dieses Gericht
                    </span>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <input
                        type="text"
                        className="text-input"
                        style={{ padding: '7px 10px', fontSize: '0.84rem' }}
                        placeholder="z. B. Für uns reichen 400 g Nudeln, weniger Chili…"
                        value={familyNoteDraft}
                        onChange={(e) => setFamilyNoteDraft(e.target.value)}
                        autoFocus
                      />
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={() => {
                          onUpdateFamilyNote(recipe.id, familyNoteDraft)
                          setEditingFamilyNote(false)
                        }}
                      >
                        OK
                      </button>
                    </div>
                  </div>
                ) : recipe.familyNote ? (
                  <div className="family-note-box">
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                      <span style={{ fontSize: '0.82rem', fontWeight: 600 }}>
                        📌 <strong>Familien-Notiz:</strong> {recipe.familyNote}
                      </span>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        style={{ padding: '2px 7px', fontSize: '0.74rem' }}
                        onClick={() => {
                          setFamilyNoteDraft(recipe.familyNote ?? '')
                          setEditingFamilyNote(true)
                        }}
                      >
                        Ändern
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="family-note-trigger"
                    onClick={() => {
                      setFamilyNoteDraft('')
                      setEditingFamilyNote(true)
                    }}
                  >
                    <MessageSquareText size={13} />
                    Familien-Notiz merken (z. B. Menge / Geschmack)
                  </button>
                ))}
            </>
          )}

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
                  {recipe.ingredients.length > 0 && (
                    <span className="section-count">Antippen = habe ich schon da</span>
                  )}
                </div>
                {recipe.ingredients.length === 0 ? (
                  <div className="empty-state" style={{ padding: '14px 12px' }}>
                    <p className="muted-note" style={{ margin: '0 0 8px' }}>
                      Noch keine Zutaten hinterlegt — schau oben direkt im Link nach oder ergänze sie jederzeit.
                    </p>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => onEditRecipe(recipe)}
                    >
                      <Pencil size={13} /> Zutaten ergänzen
                    </button>
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {recipe.ingredients.map((ing, idx) => {
                      const key = normalizeKey(ing.name)
                      const canon = resolveCanonicalCatalogKey(key)
                      const isSpice = isLongLastingIngredient(ing.name, ing.category)
                      const inDry = drySet.has(key) || drySet.has(canon)
                      const ownedThisMeal = ownedKeys.includes(key)
                      const onList = onListSet.has(key) || onListSet.has(canon)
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
                )}
              </div>
            </>
          ) : (
            <div className="cook-studio">
                {/* Compact Top Cook Bar: Live Portion Scaling + WakeLock Status */}
                <div className="cook-topbar">
                  <div className="cook-topbar-left">
                    <div className="stepper" aria-label="Portionen anpassen">
                      <button
                        type="button"
                        className="stepper-btn"
                        onClick={() => setServings((s) => Math.max(1, s - 1))}
                        aria-label="Eine Portion weniger"
                      >
                        <Minus size={13} />
                      </button>
                      <span className="stepper-val">{servings} Pers.</span>
                      <button
                        type="button"
                        className="stepper-btn"
                        onClick={() => setServings((s) => Math.min(12, s + 1))}
                        aria-label="Eine Portion mehr"
                      >
                        <Plus size={13} />
                      </button>
                    </div>
                  </div>
                  <div className="cook-topbar-right">
                    {wakeLockActive && (
                      <span className="store-wake-pill" title="Display bleibt beim Kochen an">
                        <Sun size={12} />
                        <span>Display an</span>
                      </span>
                    )}
                    {recipe.sourceUrl && /^https?:\/\//i.test(recipe.sourceUrl) && (
                      <a
                        href={recipe.sourceUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="cook-source-pill"
                        title="Original-Rezept öffnen"
                      >
                        <ExternalLink size={12} />
                        <span>
                          {detectSocialRecipeSource(recipe.sourceUrl) === 'instagram'
                            ? 'Instagram'
                            : 'Original'}
                        </span>
                      </a>
                    )}
                  </div>
                </div>

                {/* Contextual Family / Meal Note Reminder while cooking */}
                {(recipe.familyNote || existingPlan?.note) && (
                  <div className="cook-note-banner">
                    <span>📌</span>
                    <span>
                      {recipe.familyNote}
                      {recipe.familyNote && existingPlan?.note ? ' · ' : ''}
                      {existingPlan?.note}
                    </span>
                  </div>
                )}

                {/* 2-Phase Cook Switcher: 1. Zutaten (Überblick) -> 2. Anleitung */}
                <div className="cook-phase-tabs" role="tablist" aria-label="Koch-Ablauf">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={cookPhase === 'prep'}
                    className={`cook-phase-tab ${cookPhase === 'prep' ? 'active' : ''}`}
                    onClick={() => setCookPhase('prep')}
                  >
                    <span className={`cook-phase-badge ${allReady ? 'done' : ''}`}>
                      {allReady ? <Check size={12} /> : '1'}
                    </span>
                    <span className="cook-phase-label">Zutaten</span>
                    <span className="cook-phase-meta">
                      {readyCount}/{totalIngredients}
                    </span>
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={cookPhase === 'steps'}
                    className={`cook-phase-tab ${cookPhase === 'steps' ? 'active' : ''}`}
                    onClick={() => setCookPhase('steps')}
                  >
                    <span
                      className={`cook-phase-badge ${
                        totalSteps > 0 && doneSteps.length >= totalSteps ? 'done' : ''
                      }`}
                    >
                      {totalSteps > 0 && doneSteps.length >= totalSteps ? <Check size={12} /> : '2'}
                    </span>
                    <span className="cook-phase-label">Anleitung</span>
                    <span className="cook-phase-meta">
                      {doneSteps.length}/{totalSteps}
                    </span>
                  </button>
                </div>

                {cookPhase === 'prep' ? (
                  /* PHASE 1: Zutaten-Überblick & Mise-en-Place Check */
                  <div className="cook-prep-view">
                    {totalIngredients > 0 && (
                      <div className="cook-progress-head">
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div className="cook-progress-label">
                            <strong>Alles bereit legen</strong>
                            <span>
                              {readyCount} von {totalIngredients} bereit
                            </span>
                          </div>
                          <div className="cook-progress-track" aria-hidden="true">
                            <div
                              className="cook-progress-fill"
                              style={{ width: `${prepProgressPct}%` }}
                            />
                          </div>
                        </div>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          style={{ padding: '4px 9px', fontSize: '0.76rem' }}
                          onClick={() =>
                            setReadyIngIndices(
                              allReady ? [] : recipe.ingredients.map((_, idx) => idx)
                            )
                          }
                        >
                          {allReady ? 'Zurücksetzen' : 'Alle bereit'}
                        </button>
                      </div>
                    )}

                    {totalIngredients === 0 ? (
                      <div className="empty-state" style={{ padding: '18px 14px' }}>
                        <p className="muted-note" style={{ margin: '0 0 10px' }}>
                          Für dieses Rezept sind noch keine Zutaten hinterlegt — schau direkt im
                          verlinkten Original-Rezept nach oder ergänze sie.
                        </p>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => onEditRecipe(recipe)}
                        >
                          <Pencil size={13} /> Zutaten ergänzen
                        </button>
                      </div>
                    ) : (
                      <div className="cook-prep-list">
                        {recipe.ingredients.map((ing, idx) => {
                          const isReady = readyIngIndices.includes(idx)
                          const iconFallback = inferItemMeta(ing.name, ing.category).icon
                          return (
                            <button
                              key={`prep-${ing.name}-${idx}`}
                              type="button"
                              className={`ing-check-row ${isReady ? 'owned' : ''}`}
                              onClick={() => toggleReadyIng(idx)}
                            >
                              <div style={{ display: 'flex', alignItems: 'center', gap: 9, minWidth: 0 }}>
                                <ItemIcon name={ing.name} fallback={iconFallback} size={20} />
                                <div style={{ minWidth: 0, textAlign: 'left' }}>
                                  <span
                                    style={{
                                      fontWeight: 600,
                                      fontSize: '0.9rem',
                                      textDecoration: isReady ? 'line-through' : 'none',
                                    }}
                                  >
                                    {ing.name}
                                  </span>
                                  {ing.note && (
                                    <span className="muted-note" style={{ marginLeft: 5 }}>
                                      ({ing.note})
                                    </span>
                                  )}
                                </div>
                              </div>
                              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
                                <span className="cook-prep-amount">
                                  {formatAmount(ing.amount * factor, ing.unit)}
                                </span>
                                <span className={`ing-status-pill ${isReady ? 'owned' : 'neutral'}`}>
                                  {isReady ? '✓ Bereit' : 'Bereitlegen'}
                                </span>
                              </div>
                            </button>
                          )
                        })}
                      </div>
                    )}

                    {recipe.sourceUrl && /^https?:\/\//i.test(recipe.sourceUrl) && (
                      <a
                        href={recipe.sourceUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={`source-link-cta ${
                          detectSocialRecipeSource(recipe.sourceUrl) === 'instagram' ? 'instagram' : ''
                        }`}
                      >
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                          <ExternalLink size={16} style={{ flexShrink: 0 }} />
                          <span style={{ fontWeight: 700 }}>
                            {detectSocialRecipeSource(recipe.sourceUrl) === 'instagram'
                              ? 'Rezept auf Instagram ansehen'
                              : 'Original-Rezept öffnen'}
                          </span>
                        </span>
                        <span className="source-link-host">
                          {(() => {
                            try {
                              return new URL(recipe.sourceUrl).hostname.replace(/^www\./, '')
                            } catch {
                              return 'Link'
                            }
                          })()}
                        </span>
                      </a>
                    )}

                    {totalSteps > 0 && (
                      <button
                        type="button"
                        id="btn-start-cooking-steps"
                        className="btn btn-primary cook-start-cta"
                        onClick={() => setCookPhase('steps')}
                      >
                        <ChefHat size={17} />
                        <span>Loskochen — zur Anleitung ({totalSteps} Schritte)</span>
                        <ArrowRight size={16} />
                      </button>
                    )}
                  </div>
                ) : (
                  /* PHASE 2: Moderne Koch-Anleitung (Fokus-Ansicht oder Alle Schritte) */
                  <div className="cook-steps-view">
                    {totalSteps === 0 ? (
                      <div className="empty-state" style={{ padding: '20px 14px' }}>
                        <p className="muted-note" style={{ margin: '0 0 12px' }}>
                          Für dieses Rezept sind noch keine einzelnen Schritte hinterlegt.
                        </p>
                        <div style={{ display: 'flex', gap: 8, justifyContent: 'center', flexWrap: 'wrap' }}>
                          {recipe.sourceUrl && /^https?:\/\//i.test(recipe.sourceUrl) && (
                            <a
                              href={recipe.sourceUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="btn btn-primary btn-sm"
                            >
                              <ExternalLink size={14} /> Original-Rezept öffnen
                            </a>
                          )}
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => onEditRecipe(recipe)}
                          >
                            <Pencil size={13} /> Schritte ergänzen
                          </button>
                        </div>
                      </div>
                    ) : (
                      <>
                        {/* Progress + Fokus / Alle Schritte Switch */}
                        <div className="cook-steps-toolbar">
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div className="cook-progress-label">
                              <strong>
                                {cookStepLayout === 'focus'
                                  ? `Schritt ${safeStepIdx + 1} von ${totalSteps}`
                                  : `${doneSteps.length} von ${totalSteps} erledigt`}
                              </strong>
                              <span>{stepProgressPct} %</span>
                            </div>
                            <div className="cook-progress-track" aria-hidden="true">
                              <div
                                className="cook-progress-fill"
                                style={{ width: `${stepProgressPct}%` }}
                              />
                            </div>
                          </div>
                          <div className="cook-layout-switch" role="group" aria-label="Darstellung">
                            <button
                              type="button"
                              className={`cook-layout-btn ${cookStepLayout === 'focus' ? 'active' : ''}`}
                              onClick={() => setCookStepLayout('focus')}
                            >
                              <Sparkles size={13} />
                              <span>Fokus</span>
                            </button>
                            <button
                              type="button"
                              className={`cook-layout-btn ${cookStepLayout === 'all' ? 'active' : ''}`}
                              onClick={() => setCookStepLayout('all')}
                            >
                              <ListChecks size={13} />
                              <span>Alle</span>
                            </button>
                          </div>
                        </div>

                        {cookStepLayout === 'focus' ? (
                          /* Modern Single-Step Focus Card */
                          <>
                            <div className="cook-step-dots" aria-label="Schritte">
                              {recipe.steps.map((_, idx) => {
                                const isDone = doneSteps.includes(idx)
                                const isCurrent = idx === safeStepIdx
                                return (
                                  <button
                                    key={`dot-${idx}`}
                                    type="button"
                                    className={`cook-step-dot ${isCurrent ? 'current' : ''} ${
                                      isDone ? 'done' : ''
                                    }`}
                                    onClick={() => setActiveStepIdx(idx)}
                                    aria-label={`Zu Schritt ${idx + 1}`}
                                  >
                                    {isDone ? <Check size={12} /> : idx + 1}
                                  </button>
                                )
                              })}
                            </div>

                            <div className="cook-focus-card">
                              <div className="cook-focus-head">
                                <span className="cook-focus-badge">
                                  Schritt {safeStepIdx + 1} / {totalSteps}
                                </span>
                                <button
                                  type="button"
                                  className={`cook-focus-check-btn ${
                                    doneSteps.includes(safeStepIdx) ? 'done' : ''
                                  }`}
                                  onClick={() => toggleStep(safeStepIdx)}
                                >
                                  <Check size={13} />
                                  <span>
                                    {doneSteps.includes(safeStepIdx) ? 'Erledigt' : 'Abhaken'}
                                  </span>
                                </button>
                              </div>

                              <p className="cook-focus-text">{activeStepText}</p>

                              {activeStepIngs.length > 0 && (
                                <div className="cook-linked-ings" aria-label="Zutaten für diesen Schritt">
                                  <span className="cook-linked-ings-label">Für diesen Schritt:</span>
                                  <div className="cook-linked-ings-list">
                                    {activeStepIngs.map((ing, i) => (
                                      <span
                                        key={`step-ing-${ing.name}-${i}`}
                                        className="cook-linked-pill"
                                      >
                                        <strong>{formatAmount(ing.amount * factor, ing.unit)}</strong>
                                        <span>{ing.name}</span>
                                      </span>
                                    ))}
                                  </div>
                                </div>
                              )}

                              {activeStepTimers.length > 0 && (
                                <div className="step-timer-row" style={{ marginTop: 12 }}>
                                  {activeStepTimers.map((st) => (
                                    <button
                                      key={st.seconds}
                                      type="button"
                                      className="step-timer-chip"
                                      onClick={() =>
                                        startStepTimer(safeStepIdx + 1, st.label, st.seconds)
                                      }
                                    >
                                      <Timer size={13} />
                                      <span>Timer {st.label} starten</span>
                                    </button>
                                  ))}
                                </div>
                              )}

                              <div className="cook-focus-nav">
                                <button
                                  type="button"
                                  className="btn btn-secondary btn-sm"
                                  onClick={() => {
                                    if (safeStepIdx > 0) {
                                      setActiveStepIdx(safeStepIdx - 1)
                                    } else {
                                      setCookPhase('prep')
                                    }
                                  }}
                                >
                                  <ArrowLeft size={14} />
                                  <span>{safeStepIdx === 0 ? 'Zutaten' : 'Zurück'}</span>
                                </button>

                                {!isLastStep ? (
                                  <button
                                    type="button"
                                    className="btn btn-primary btn-sm"
                                    onClick={() => {
                                      setDoneSteps((prev) =>
                                        prev.includes(safeStepIdx) ? prev : [...prev, safeStepIdx]
                                      )
                                      setActiveStepIdx(safeStepIdx + 1)
                                    }}
                                  >
                                    <span>Weiter</span>
                                    <ArrowRight size={14} />
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    className="btn btn-sage btn-sm"
                                    onClick={handleFinishCooking}
                                  >
                                    <CheckCircle2 size={15} />
                                    <span>Fertig gekocht ✓</span>
                                  </button>
                                )}
                              </div>
                            </div>
                          </>
                        ) : (
                          /* Full Steps Overview with Linked Ingredients & Timers */
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                            {recipe.steps.map((step, idx) => {
                              const isDone = doneSteps.includes(idx)
                              const stepTimers = extractStepTimers(step)
                              const linkedIngs = stepMatchedIngredients[idx] ?? []
                              return (
                                <div
                                  key={idx}
                                  className={`cook-step ${isDone ? 'done' : ''}`}
                                  onClick={() => toggleStep(idx)}
                                >
                                  <span className="cook-step-num">
                                    {isDone ? <Check size={14} /> : idx + 1}
                                  </span>
                                  <div style={{ flex: 1, minWidth: 0 }}>
                                    <div style={{ fontSize: '0.93rem', lineHeight: 1.5 }}>{step}</div>
                                    {linkedIngs.length > 0 && (
                                      <div className="cook-linked-ings-list" style={{ marginTop: 8 }}>
                                        {linkedIngs.map((ing, i) => (
                                          <span
                                            key={`all-ing-${idx}-${ing.name}-${i}`}
                                            className="cook-linked-pill"
                                          >
                                            <strong>
                                              {formatAmount(ing.amount * factor, ing.unit)}
                                            </strong>
                                            <span>{ing.name}</span>
                                          </span>
                                        ))}
                                      </div>
                                    )}
                                    {stepTimers.length > 0 && (
                                      <div className="step-timer-row">
                                        {stepTimers.map((st) => (
                                          <button
                                            key={st.seconds}
                                            type="button"
                                            className="step-timer-chip"
                                            onClick={(e) => {
                                              e.stopPropagation()
                                              startStepTimer(idx + 1, st.label, st.seconds)
                                            }}
                                          >
                                            <Timer size={12} />
                                            <span>{st.label} starten</span>
                                          </button>
                                        ))}
                                      </div>
                                    )}
                                  </div>
                                </div>
                              )
                            })}
                          </div>
                        )}

                        {/* Quick-Peek All Scaled Ingredients Drawer */}
                        {totalIngredients > 0 && (
                          <div className="cook-ingredients-panel">
                            <button
                              type="button"
                              className="cook-ingredients-toggle"
                              aria-expanded={showCookIngredients}
                              onClick={() => setShowCookIngredients((v) => !v)}
                            >
                              <span>
                                Alle Zutaten für <strong>{servings} Pers.</strong> ({totalIngredients})
                              </span>
                              {showCookIngredients ? (
                                <ChevronUp size={16} />
                              ) : (
                                <ChevronDown size={16} />
                              )}
                            </button>
                            {showCookIngredients && (
                              <div className="cook-ingredients-grid">
                                {recipe.ingredients.map((ing, idx) => (
                                  <div key={`cook-ing-${ing.name}-${idx}`} className="cook-ing-chip">
                                    <span className="cook-ing-amount">
                                      {formatAmount(ing.amount * factor, ing.unit)}
                                    </span>
                                    <span className="cook-ing-name">{ing.name}</span>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        )}
                      </>
                    )}
                  </div>
                )}
              </div>
          )}
        </div>

        <div className="modal-footer" style={{ justifyContent: 'space-between' }}>
          {viewMode === 'cook' ? (
            <>
              <button type="button" className="btn btn-secondary btn-sm" onClick={onClose}>
                Schließen
              </button>
              {existingPlan && onToggleMealCooked ? (
                <button
                  type="button"
                  id="btn-cook-mark-done"
                  className={`btn ${existingPlan.cooked ? 'btn-secondary' : 'btn-sage'}`}
                  onClick={() => {
                    onToggleMealCooked(existingPlan.id)
                    onClose()
                  }}
                >
                  <CheckCircle2 size={16} />
                  <span>
                    {existingPlan.cooked ? 'Wieder als offen markieren' : 'Als gekocht abhaken'}
                  </span>
                </button>
              ) : (
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => setViewMode('plan')}
                >
                  Für Woche einplanen
                </button>
              )}
            </>
          ) : (
            <>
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
                    .filter((k) => {
                      const canon = resolveCanonicalCatalogKey(k)
                      return (fridgeSet.has(k) || fridgeSet.has(canon)) && !ownedKeys.includes(k)
                    })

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
            </>
          )}
        </div>
    </ModalSheet>
  )
}
