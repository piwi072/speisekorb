import { useMemo, useState } from 'react'
import {
  Check,
  Clock,
  Dumbbell,
  Heart,
  Minus,
  Plus,
  Search,
  Shuffle,
  Sparkles,
  ThumbsUp,
  Users,
} from 'lucide-react'
import type { BudgetTier, HouseholdMember, PantryInventory, PlannedMeal, Recipe } from '../types'
import { secureRandomIndex } from '../utils/id'
import { normalizeKey } from '../utils/ingredients'
import { DishCover } from './DishCover'

interface DishOverviewProps {
  recipes: Recipe[]
  plannedMeals: PlannedMeal[]
  pantry: PantryInventory
  votes: Record<string, string[]>
  members: HouseholdMember[]
  currentMemberId: string
  defaultServings: number
  budgetTier: BudgetTier
  onOpenDetail: (recipe: Recipe) => void
  onQuickPlan: (recipe: Recipe) => void
  onChangePlannedServings: (mealId: string, servings: number) => void
  onRemovePlanned: (mealId: string) => void
  onToggleVote: (recipeId: string) => void
  onToggleFavorite: (recipeId: string) => void
  onOpenNewRecipe: () => void
  onJumpToShopping: () => void
}

type FilterId =
  | 'all'
  | 'favorite'
  | 'voted'
  | 'planned'
  | 'Klassiker'
  | 'Schnell'
  | 'Proteinreich'
  | 'Basic'
  | 'Vegetarisch'
  | 'Frühstück'
  | 'pantry'

const FILTERS: Array<{ id: FilterId; label: string }> = [
  { id: 'all', label: 'Alle' },
  { id: 'favorite', label: '❤️ Favoriten' },
  { id: 'voted', label: '👍 Gewünscht' },
  { id: 'planned', label: '✓ Geplant' },
  { id: 'Klassiker', label: 'Klassiker' },
  { id: 'Schnell', label: '⚡ Schnell' },
  { id: 'Proteinreich', label: '💪 Protein' },
  { id: 'Basic', label: '€ Günstig' },
  { id: 'Vegetarisch', label: 'Vegetarisch' },
  { id: 'Frühstück', label: 'Frühstück' },
  { id: 'pantry', label: '♻️ Vorrat' },
]

export function DishOverview({
  recipes,
  plannedMeals,
  pantry,
  votes,
  members,
  currentMemberId,
  defaultServings,
  budgetTier,
  onOpenDetail,
  onQuickPlan,
  onChangePlannedServings,
  onRemovePlanned,
  onToggleVote,
  onToggleFavorite,
  onOpenNewRecipe,
  onJumpToShopping,
}: DishOverviewProps) {
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<FilterId>('all')

  const memberMap = useMemo(() => new Map(members.map((m) => [m.id, m])), [members])
  const allPantrySet = useMemo(
    () => new Set([...pantry.dryStapleKeys, ...pantry.fridgeKeys]),
    [pantry]
  )

  const plannedByRecipe = useMemo(() => {
    const map = new Map<string, PlannedMeal[]>()
    for (const m of plannedMeals) {
      if (m.cooked) continue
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
      const have = r.ingredients.filter((ing) => allPantrySet.has(normalizeKey(ing.name))).length
      map.set(r.id, { have, total, ratio: have / total })
    }
    return map
  }, [recipes, allPantrySet])

  const totalVotesCount = useMemo(
    () => Object.values(votes).filter((arr) => arr.length > 0).length,
    [votes]
  )
  const favoritesCount = useMemo(
    () => recipes.filter((r) => Boolean(r.favorite)).length,
    [recipes]
  )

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

      if (filter === 'favorite') return Boolean(r.favorite)
      if (filter === 'planned') return plannedByRecipe.has(r.id)
      if (filter === 'voted') return (votes[r.id]?.length ?? 0) > 0
      if (filter === 'Basic') return r.tier === 'basic'
      if (filter === 'Schnell') return r.prepMinutes <= 25
      if (filter === 'Proteinreich') return r.proteinGrams >= 28 || r.tags.includes('Proteinreich')
      if (filter === 'pantry') return (pantryMatchMap.get(r.id)?.ratio ?? 0) >= 0.45
      if (filter !== 'all') return r.tags.includes(filter)
      return true
    })

    if (filter === 'pantry') {
      return [...list].sort(
        (a, b) => (pantryMatchMap.get(b.id)?.ratio ?? 0) - (pantryMatchMap.get(a.id)?.ratio ?? 0)
      )
    }
    if (filter === 'Proteinreich') {
      return [...list].sort((a, b) => b.proteinGrams - a.proteinGrams)
    }

    return [...list].sort((a, b) => {
      const voteDiff = (votes[b.id]?.length ?? 0) - (votes[a.id]?.length ?? 0)
      if (voteDiff !== 0) return voteDiff
      const favDiff = Number(Boolean(b.favorite)) - Number(Boolean(a.favorite))
      if (favDiff !== 0) return favDiff
      const aBasic = budgetTier === 'basic' && a.tier === 'basic' ? 1 : 0
      const bBasic = budgetTier === 'basic' && b.tier === 'basic' ? 1 : 0
      return bBasic - aBasic
    })
  }, [recipes, query, filter, plannedByRecipe, votes, pantryMatchMap, budgetTier])

  const handleSurprise = () => {
    const unplanned = filteredRecipes.filter((r) => !plannedByRecipe.has(r.id))
    const pool = unplanned.length > 0 ? unplanned : recipes
    if (pool.length === 0) return
    onOpenDetail(pool[secureRandomIndex(pool.length)])
  }

  const openPlannedCount = plannedMeals.filter((m) => !m.cooked).length

  return (
    <section aria-labelledby="dishes-heading">
      <div className="page-head">
        <div>
          <h1 id="dishes-heading" className="page-title">
            Was kommt auf den Tisch?
          </h1>
          <p className="page-subtitle">
            Antippen zum Einplanen, ❤️ merken oder 👍 wünschen — die Einkaufsliste denkt mit.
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
            Zufall
          </button>
          <button
            type="button"
            id="btn-new-recipe"
            className="btn btn-primary btn-sm"
            onClick={onOpenNewRecipe}
          >
            <Plus size={16} />
            Neu / Import
          </button>
        </div>
      </div>

      {openPlannedCount > 0 && (
        <div className="surface-card planned-banner-card">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.86rem' }}>
            <Sparkles size={17} color="var(--sage)" />
            <span>
              <strong>
                {openPlannedCount} {openPlannedCount === 1 ? 'Gericht' : 'Gerichte'}
              </strong>{' '}
              für diese Woche · Standard: <strong>{defaultServings} Pers.</strong>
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
            placeholder="Gericht oder Zutat suchen (z. B. Pasta, Lachs, Protein)…"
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
            {f.id === 'favorite' && favoritesCount > 0 ? ` (${favoritesCount})` : ''}
            {f.id === 'planned' && openPlannedCount > 0 ? ` (${openPlannedCount})` : ''}
            {f.id === 'voted' && totalVotesCount > 0 ? ` (${totalVotesCount})` : ''}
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
            const primaryPlan = entries.find((m) => !m.isLeftover) ?? entries[0]
            const isPlanned = entries.length > 0
            const pantryMatch = pantryMatchMap.get(recipe.id)
            const voterIds = votes[recipe.id] ?? []
            const iVoted = voterIds.includes(currentMemberId)

            return (
              <article key={recipe.id} className={`dish-card ${isPlanned ? 'planned' : ''}`}>
                <div className="dish-media" onClick={() => onOpenDetail(recipe)}>
                  <DishCover recipe={recipe} />
                  <div className="dish-media-badges">
                    <span className="dish-pill">
                      <Clock size={12} />
                      {recipe.prepMinutes} Min.
                    </span>
                    {isPlanned ? (
                      <span className="dish-pill planned-pill">
                        <Check size={12} />
                        {entries.some((e) => e.isLeftover)
                          ? '2 Tage geplant'
                          : entries.length > 1
                            ? `${entries.length}× geplant`
                            : 'Geplant'}
                      </span>
                    ) : pantryMatch && pantryMatch.have >= 3 ? (
                      <span className="dish-pill pantry-pill">
                        {pantryMatch.have}/{pantryMatch.total} da
                      </span>
                    ) : null}
                  </div>
                  <button
                    type="button"
                    className={`dish-fav-overlay ${recipe.favorite ? 'active' : ''}`}
                    aria-label={
                      recipe.favorite
                        ? `${recipe.title} aus Favoriten entfernen`
                        : `${recipe.title} als Favorit merken`
                    }
                    onClick={(e) => {
                      e.stopPropagation()
                      onToggleFavorite(recipe.id)
                    }}
                  >
                    <Heart size={14} fill={recipe.favorite ? 'currentColor' : 'none'} />
                  </button>
                </div>

                <div className="dish-body">
                  <div className="dish-title-row">
                    <h2 className="dish-title" onClick={() => onOpenDetail(recipe)}>
                      {recipe.title}
                    </h2>
                    <button
                      type="button"
                      className={`vote-btn ${iVoted ? 'voted' : ''}`}
                      onClick={() => onToggleVote(recipe.id)}
                      title="Für diese Woche wünschen"
                    >
                      <ThumbsUp size={13} />
                      {voterIds.length > 0 && (
                        <span>
                          {voterIds
                            .slice(0, 3)
                            .map((id) => memberMap.get(id)?.avatar ?? '')
                            .join('')}{' '}
                          {voterIds.length}
                        </span>
                      )}
                    </button>
                  </div>

                  <p className="dish-subtitle" onClick={() => onOpenDetail(recipe)}>
                    {recipe.subtitle}
                  </p>

                  <div className="dish-meta">
                    <span className={`tier-tag ${recipe.tier}`}>
                      {recipe.tier === 'basic' ? '€ Günstig' : 'Normal'}
                    </span>
                    {recipe.proteinGrams >= 25 && (
                      <span
                        className="tier-tag"
                        style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}
                      >
                        <Dumbbell size={11} />
                        {recipe.proteinGrams} g Protein
                      </span>
                    )}
                    {recipe.cookedCount && recipe.cookedCount > 0 ? (
                      <span className="tier-tag">{recipe.cookedCount}× gekocht</span>
                    ) : null}
                    {recipe.isCustom && <span className="tier-tag">Eigenes</span>}
                  </div>

                  <div className="dish-footer">
                    {primaryPlan ? (
                      <>
                        <div className="stepper" aria-label="Personen">
                          <button
                            type="button"
                            className="stepper-btn"
                            aria-label="Weniger Personen"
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
                            aria-label="Mehr Personen"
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
