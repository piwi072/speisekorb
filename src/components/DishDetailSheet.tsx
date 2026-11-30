import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Check,
  ChefHat,
  ChevronDown,
  ChevronUp,
  Clock,
  CopyPlus,
  ExternalLink,
  Heart,
  MessageSquareText,
  Minus,
  Pause,
  Pencil,
  Play,
  Plus,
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
import { extractStepTimers, formatTimerCountdown, playTimerChime } from '../utils/cookingTimers'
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
  const [viewMode, setViewMode] = useState<'plan' | 'cook'>('plan')
  const [doneSteps, setDoneSteps] = useState<number[]>([])
  const factor = servings / Math.max(1, recipe.defaultServings)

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
          if (cancelled) void lock.release()
          else sentinel = lock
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
      document.removeEventListener('visibilitychange', onVisibility)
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
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div className="cook-ingredients-panel">
                <button
                  type="button"
                  className="cook-ingredients-toggle"
                  aria-expanded={showCookIngredients}
                  onClick={() => setShowCookIngredients((v) => !v)}
                >
                  <span>
                    Zutaten für <strong>{servings} Pers.</strong> ({recipe.ingredients.length})
                  </span>
                  {showCookIngredients ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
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

              <p className="muted-note">
                Tippe Schritte beim Kochen ab — alle Mengen oben sind bereits auf{' '}
                <strong>{servings} Personen</strong> umgerechnet.
              </p>
              {recipe.steps.map((step, idx) => {
                const isDone = doneSteps.includes(idx)
                const stepTimers = extractStepTimers(step)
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
                      <div style={{ fontSize: '0.9rem' }}>{step}</div>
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
        </div>
    </ModalSheet>
  )
}
