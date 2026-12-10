import { useMemo, useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ChefHat,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  ListChecks,
  Minus,
  Pencil,
  Plus,
  Sparkles,
  Sun,
  Timer,
} from 'lucide-react'
import type { PlannedMeal, Recipe } from '../types'
import { extractStepTimers, matchStepIngredients } from '../utils/cookingTimers'
import { formatAmount, inferItemMeta } from '../utils/ingredients'
import { detectSocialRecipeSource } from '../utils/recipeImport'
import { ItemIcon } from './ItemIcon'

interface CookStudioViewProps {
  recipe: Recipe
  existingPlan?: PlannedMeal
  servings: number
  wakeLockActive: boolean
  onChangeServings: (next: number) => void
  onStartStepTimer: (stepNumber: number, label: string, seconds: number) => void
  onEditRecipe: (recipe: Recipe) => void
  onFinishCooking: () => void
}

export function CookStudioView({
  recipe,
  existingPlan,
  servings,
  wakeLockActive,
  onChangeServings,
  onStartStepTimer,
  onEditRecipe,
  onFinishCooking,
}: CookStudioViewProps) {
  const [cookPhase, setCookPhase] = useState<'prep' | 'steps'>(() =>
    recipe.ingredients.length > 0 ? 'prep' : 'steps'
  )
  const [cookStepLayout, setCookStepLayout] = useState<'focus' | 'all'>('focus')
  const [activeStepIdx, setActiveStepIdx] = useState(0)
  const [readyIngIndices, setReadyIngIndices] = useState<number[]>([])
  const [doneSteps, setDoneSteps] = useState<number[]>([])
  const [showCookIngredients, setShowCookIngredients] = useState(false)

  const factor = servings / Math.max(1, recipe.defaultServings)

  const stepMatchedIngredients = useMemo(
    () => recipe.steps.map((step) => matchStepIngredients(step, recipe.ingredients)),
    [recipe.steps, recipe.ingredients]
  )

  const toggleStep = (idx: number) => {
    setDoneSteps((prev) => (prev.includes(idx) ? prev.filter((i) => i !== idx) : [...prev, idx]))
  }

  const toggleReadyIng = (idx: number) => {
    setReadyIngIndices((prev) =>
      prev.includes(idx) ? prev.filter((i) => i !== idx) : [...prev, idx]
    )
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

  const handleComplete = () => {
    if (totalSteps > 0) {
      setDoneSteps(recipe.steps.map((_, i) => i))
    }
    onFinishCooking()
  }

  return (
    <div className="cook-studio">
      {/* Compact Top Cook Bar: Live Portion Scaling + WakeLock Status */}
      <div className="cook-topbar">
        <div className="cook-topbar-left">
          <div className="stepper" aria-label="Portionen anpassen">
            <button
              type="button"
              className="stepper-btn"
              onClick={() => onChangeServings(Math.max(1, servings - 1))}
              aria-label="Eine Portion weniger"
            >
              <Minus size={13} />
            </button>
            <span className="stepper-val">{servings} Pers.</span>
            <button
              type="button"
              className="stepper-btn"
              onClick={() => onChangeServings(Math.min(12, servings + 1))}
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
              <span className="hide-xs">Display an</span>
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

      {/* Clean 2-Phase Cook Switcher: Zutaten -> Anleitung */}
      <div className="cook-phase-tabs" role="tablist" aria-label="Koch-Ablauf">
        <button
          type="button"
          role="tab"
          aria-selected={cookPhase === 'prep'}
          className={`cook-phase-tab ${cookPhase === 'prep' ? 'active' : ''} ${allReady ? 'done' : ''}`}
          onClick={() => setCookPhase('prep')}
        >
          <span className="cook-phase-label">Zutaten</span>
          <span className="cook-phase-meta">
            {allReady ? (
              <Check size={13} color="var(--sage)" />
            ) : (
              `${readyCount}/${totalIngredients}`
            )}
          </span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={cookPhase === 'steps'}
          className={`cook-phase-tab ${cookPhase === 'steps' ? 'active' : ''} ${
            totalSteps > 0 && doneSteps.length >= totalSteps ? 'done' : ''
          }`}
          onClick={() => setCookPhase('steps')}
        >
          <span className="cook-phase-label">Anleitung</span>
          <span className="cook-phase-meta">
            {totalSteps > 0 && doneSteps.length >= totalSteps ? (
              <Check size={13} color="var(--sage)" />
            ) : (
              `${doneSteps.length}/${totalSteps}`
            )}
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
                  <div className="cook-progress-fill" style={{ width: `${prepProgressPct}%` }} />
                </div>
              </div>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                style={{ padding: '4px 9px', fontSize: '0.76rem' }}
                onClick={() =>
                  setReadyIngIndices(allReady ? [] : recipe.ingredients.map((_, idx) => idx))
                }
              >
                {allReady ? 'Zurücksetzen' : 'Alle bereit'}
              </button>
            </div>
          )}

          {totalIngredients === 0 ? (
            <div className="empty-state" style={{ padding: '18px 14px' }}>
              <p className="muted-note" style={{ margin: '0 0 10px' }}>
                Für dieses Rezept sind noch keine Zutaten hinterlegt — schau direkt im verlinkten
                Original-Rezept nach oder ergänze sie.
              </p>
              <div style={{ display: 'flex', gap: 8, justifyContent: 'center', flexWrap: 'wrap' }}>
                {recipe.sourceUrl && /^https?:\/\//i.test(recipe.sourceUrl) && (
                  <a
                    href={recipe.sourceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn btn-primary btn-sm"
                  >
                    <ExternalLink size={13} />{' '}
                    {detectSocialRecipeSource(recipe.sourceUrl) === 'instagram'
                      ? 'Auf Instagram ansehen'
                      : 'Original-Rezept öffnen'}
                  </a>
                )}
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => onEditRecipe(recipe)}
                >
                  <Pencil size={13} /> Zutaten ergänzen
                </button>
              </div>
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
              {/* Single Clean Toolbar: Step Dots (in Fokus) or Progress (in Alle) + Fokus/Alle Switch */}
              <div className="cook-steps-toolbar">
                {cookStepLayout === 'focus' ? (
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
                ) : (
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div className="cook-progress-label">
                      <strong>
                        {doneSteps.length} von {totalSteps} erledigt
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
                )}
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
                      <span>{doneSteps.includes(safeStepIdx) ? 'Erledigt' : 'Abhaken'}</span>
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
                            onStartStepTimer(safeStepIdx + 1, st.label, st.seconds)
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
                        onClick={handleComplete}
                      >
                        <CheckCircle2 size={15} />
                        <span>Fertig gekocht ✓</span>
                      </button>
                    )}
                  </div>
                </div>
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
                        role="button"
                        tabIndex={0}
                        className={`cook-step ${isDone ? 'done' : ''}`}
                        onClick={() => toggleStep(idx)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault()
                            toggleStep(idx)
                          }
                        }}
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
                                    onStartStepTimer(idx + 1, st.label, st.seconds)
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
              )}
            </>
          )}
        </div>
      )}
    </div>
  )
}
