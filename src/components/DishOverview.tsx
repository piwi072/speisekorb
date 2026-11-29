import { useMemo, useState } from 'react'
import {
  Check,
  Clock,
  Heart,
  Minus,
  Plus,
  Search,
  Shuffle,
  Sparkles,
  Users,
} from 'lucide-react'
import type { BudgetTier, PlannedMeal, Recipe } from '../types'
import { estimateRecipeCost, formatEuro, normalizeKey } from '../utils/ingredients'

interface DishOverviewProps {
  recipes: Recipe[]
  plannedMeals: PlannedMeal[]
  pantryKeys: string[]
  defaultServings: number
  budgetTier: BudgetTier
  onOpenDetail: (recipe: Recipe) => void
  onQuickPlan: (recipe: Recipe) => void
  onChangePlannedServings: (mealId: string, servings: number) => void
  onRemovePlanned: (mealId: string) => void
  onToggleFavorite: (recipeId: string) => void
  onOpenNewRecipe: () => void
  onJumpToShopping: () => void
}

type FilterId =
  | 'all'
  | 'planned'
  | 'favorites'
  | 'Klassiker'
  | 'Schnell'
  | 'Basic'
  | 'Vegetarisch'
  | 'Frühstück'
  | 'pantry'

const FILTERS: Array<{ id: FilterId; label: string }> = [
  { id: 'all', label: 'Alle' },
  { id: 'planned', label: 'Geplant' },
  { id: 'favorites', label: 'Favoriten' },
  { id: 'Klassiker', label: 'Klassiker' },
  { id: 'Schnell', label: 'Schnell' },
  { id: 'Basic', label: 'Basic (€)' },
  { id: 'Vegetarisch', label: 'Vegetarisch' },
  { id: 'Frühstück', label: 'Frühstück' },
  { id: 'pantry', label: 'Reste-Retter' },
]

export function DishOverview({
  recipes,
  plannedMeals,
  pantryKeys,
  defaultServings,
  budgetTier,
  onOpenDetail,
  onQuickPlan,
  onChangePlannedServings,
  onRemovePlanned,
  onToggleFavorite,
  onOpenNewRecipe,
  onJumpToShopping,
}: DishOverviewProps) {
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<FilterId>('all')

  const pantrySet = useMemo(() => new Set(pantryKeys), [pantryKeys])

  const plannedByRecipe = useMemo(() => {
    const map = new Map<string, PlannedMeal[]>()
    for (const m of plannedMeals) {
      const list = map.get(m.recipeId) ?? []
      list.push(m)
      map.set(m.recipeId, list)
    }
    return map
  }, [plannedMeals])

  const pantryMatchMap = useMemo(() => {
    const map = new Map<string, { have: number; total: number; ratio: number }>()
    for (const r of recipes) {
      const total = Math.max(1, r.ingredients.length)
      const have = r.ingredients.filter((ing) => pantrySet.has(normalizeKey(ing.name))).length
      map.set(r.id, { have, total, ratio: have / total })
    }
    return map
  }, [recipes, pantrySet])

  const filteredRecipes = useMemo(() => {
    const q = query.trim().toLowerCase()
    const list = recipes.filter((r) => {
      if (q) {
        const inTitle = r.title.toLowerCase().includes(q)
        const inSub = r.subtitle.toLowerCase().includes(q)
        const inTags = r.tags.some((t) => t.toLowerCase().includes(q))
        const inIngs = r.ingredients.some((i) => i.name.toLowerCase().includes(q))
        if (!inTitle && !inSub && !inTags && !inIngs) return false
      }

      if (filter === 'planned') return plannedByRecipe.has(r.id)
      if (filter === 'favorites') return Boolean(r.favorite)
      if (filter === 'Basic') return r.tier === 'basic'
      if (filter === 'Schnell') return r.prepMinutes <= 25
      if (filter === 'pantry') return (pantryMatchMap.get(r.id)?.have ?? 0) >= 2
      if (filter !== 'all') return r.tags.includes(filter)
      return true
    })

    if (filter === 'pantry') {
      return [...list].sort(
        (a, b) => (pantryMatchMap.get(b.id)?.ratio ?? 0) - (pantryMatchMap.get(a.id)?.ratio ?? 0)
      )
    }

    // Gentle nudge: show favorites & tier-matching dishes cleanly while preserving predictable order
    return [...list].sort((a, b) => {
      const aTierMatch = budgetTier === 'basic' && a.tier === 'basic' ? 1 : 0
      const bTierMatch = budgetTier === 'basic' && b.tier === 'basic' ? 1 : 0
      if (aTierMatch !== bTierMatch) return bTierMatch - aTierMatch
      return Number(Boolean(b.favorite)) - Number(Boolean(a.favorite))
    })
  }, [recipes, query, filter, plannedByRecipe, pantryMatchMap, budgetTier])

  const handleSurprise = () => {
    const unplanned = filteredRecipes.filter((r) => !plannedByRecipe.has(r.id))
    const pool = unplanned.length > 0 ? unplanned : recipes
    if (pool.length === 0) return
    const pick = pool[Math.floor(Math.random() * pool.length)]
    onOpenDetail(pick)
  }

  return (
    <section aria-labelledby="dishes-heading">
      <div className="page-head">
        <div>
          <h1 id="dishes-heading" className="page-title">
            Was kommt auf den Tisch?
          </h1>
          <p className="page-subtitle">
            Gerichte antippen, Personen anpassen — die Einkaufsliste entsteht automatisch.
          </p>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button
            type="button"
            id="btn-surprise-dish"
            className="btn btn-secondary btn-sm"
            onClick={handleSurprise}
          >
            <Shuffle size={15} />
            Zufallsidee
          </button>
          <button
            type="button"
            id="btn-new-recipe"
            className="btn btn-primary btn-sm"
            onClick={onOpenNewRecipe}
          >
            <Plus size={16} />
            Gericht / Import
          </button>
        </div>
      </div>

      {plannedMeals.length > 0 && (
        <div
          className="surface-card"
          style={{
            marginBottom: 16,
            padding: '12px 16px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 10,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: '0.88rem' }}>
            <Sparkles size={18} color="var(--sage)" />
            <span>
              <strong>{plannedMeals.length} {plannedMeals.length === 1 ? 'Gericht' : 'Gerichte'}</strong>{' '}
              eingeplant · Standard: <strong>{defaultServings} Pers.</strong>
            </span>
          </div>
          <button
            type="button"
            id="btn-jump-shopping"
            className="btn btn-sage btn-sm"
            onClick={onJumpToShopping}
          >
            Zur Einkaufsliste →
          </button>
        </div>
      )}

      <div className="search-bar">
        <div className="search-input-wrap">
          <Search size={17} className="search-icon" />
          <input
            id="dish-search-input"
            type="search"
            className="text-input"
            placeholder="Gericht oder Zutat suchen (z. B. Pasta, Lachs, Feta)…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
      </div>

      <div className="chip-row" role="tablist" aria-label="Gerichte filtern">
        {FILTERS.map((f) => (
          <button
            key={f.id}
            type="button"
            role="tab"
            aria-selected={filter === f.id}
            className={`chip ${filter === f.id ? (f.id === 'pantry' ? 'sage-active' : 'active') : ''}`}
            onClick={() => setFilter(f.id)}
          >
            {f.label}
            {f.id === 'planned' && plannedMeals.length > 0 ? ` (${plannedMeals.length})` : ''}
          </button>
        ))}
      </div>

      {filteredRecipes.length === 0 ? (
        <div className="empty-state">
          <p style={{ margin: '0 0 12px', fontWeight: 600 }}>Keine passenden Gerichte gefunden.</p>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => {
              setQuery('')
              setFilter('all')
            }}
          >
            Filter zurücksetzen
          </button>
        </div>
      ) : (
        <div className="dish-grid">
          {filteredRecipes.map((recipe) => {
            const entries = plannedByRecipe.get(recipe.id) ?? []
            const primaryPlan = entries[0]
            const isPlanned = entries.length > 0
            const activeServings = primaryPlan ? primaryPlan.servings : defaultServings
            const estCost = estimateRecipeCost(recipe, activeServings)
            const pantryMatch = pantryMatchMap.get(recipe.id)

            return (
              <article
                key={recipe.id}
                className={`dish-card ${isPlanned ? 'planned' : ''}`}
              >
                <div className="dish-media" onClick={() => onOpenDetail(recipe)}>
                  <img src={recipe.image} alt={recipe.title} loading="lazy" />
                  <div className="dish-media-badges">
                    <span className="dish-pill">
                      <Clock size={12} />
                      {recipe.prepMinutes} Min.
                    </span>
                    {isPlanned ? (
                      <span className="dish-pill planned-pill">
                        <Check size={12} />
                        {entries.length > 1 ? `${entries.length}× geplant` : 'Geplant'}
                      </span>
                    ) : pantryMatch && pantryMatch.have >= 3 ? (
                      <span className="dish-pill pantry-pill">
                        {pantryMatch.have}/{pantryMatch.total} im Vorrat
                      </span>
                    ) : null}
                  </div>
                </div>

                <div className="dish-body">
                  <div className="dish-title-row">
                    <h2 className="dish-title" onClick={() => onOpenDetail(recipe)}>
                      {recipe.title}
                    </h2>
                    <button
                      type="button"
                      aria-label={recipe.favorite ? 'Aus Favoriten entfernen' : 'Als Favorit markieren'}
                      className="btn-ghost"
                      style={{
                        border: 'none',
                        padding: 4,
                        borderRadius: 8,
                        color: recipe.favorite ? 'var(--terracotta)' : 'var(--ink-muted)',
                      }}
                      onClick={() => onToggleFavorite(recipe.id)}
                    >
                      <Heart size={18} fill={recipe.favorite ? 'currentColor' : 'none'} />
                    </button>
                  </div>

                  <p className="dish-subtitle" onClick={() => onOpenDetail(recipe)}>
                    {recipe.subtitle}
                  </p>

                  <div className="dish-meta">
                    <span className={`tier-tag ${recipe.tier}`}>
                      {recipe.tier === 'basic'
                        ? '€ Basic'
                        : recipe.tier === 'genuss'
                          ? '€€€ Genuss'
                          : '€€ Normal'}
                    </span>
                    <span>ca. {formatEuro(estCost)}</span>
                    {recipe.isCustom && <span className="tier-tag">Eigenes</span>}
                  </div>

                  <div className="dish-footer">
                    {primaryPlan ? (
                      <>
                        <div className="stepper" aria-label="Personen für dieses Gericht">
                          <button
                            type="button"
                            className="stepper-btn"
                            aria-label="Eine Person weniger"
                            onClick={() =>
                              primaryPlan.servings > 1
                                ? onChangePlannedServings(primaryPlan.id, primaryPlan.servings - 1)
                                : onRemovePlanned(primaryPlan.id)
                            }
                          >
                            <Minus size={13} />
                          </button>
                          <span className="stepper-val">
                            <Users size={11} style={{ verticalAlign: '-1px', marginRight: 3 }} />
                            {primaryPlan.servings}
                          </span>
                          <button
                            type="button"
                            className="stepper-btn"
                            aria-label="Eine Person mehr"
                            onClick={() =>
                              onChangePlannedServings(
                                primaryPlan.id,
                                Math.min(12, primaryPlan.servings + 1)
                              )
                            }
                          >
                            <Plus size={13} />
                          </button>
                        </div>

                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => onOpenDetail(recipe)}
                        >
                          Details
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => onOpenDetail(recipe)}
                        >
                          Zutaten
                        </button>
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={() => onQuickPlan(recipe)}
                        >
                          <Plus size={15} />
                          Einplanen
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </article>
            )
          })}
        </div>
      )}
    </section>
  )
}
