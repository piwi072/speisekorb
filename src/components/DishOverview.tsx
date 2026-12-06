import { useMemo, useState } from 'react'
import {
  Check,
  Clock,
  Film,
  Heart,
  Minus,
  Plus,
  Search,
  Shuffle,
  ThumbsUp,
  Users,
  X,
} from 'lucide-react'
import type {
  HouseholdMember,
  NutritionLabel,
  PantryInventory,
  PlannedMeal,
  PurchaseRecord,
  Recipe,
  ShoppingItem,
} from '../types'
import { secureRandomIndex } from '../utils/id'
import {
  buildCanonicalKeySet,
  normalizeKey,
  resolveCanonicalCatalogKey,
} from '../utils/ingredients'
import { detectSocialRecipeSource } from '../utils/recipeImport'
import { getRecentlyBoughtItems } from '../utils/tracker'
import { DishCover } from './DishCover'

const NUTRITION_EMOJI: Record<NutritionLabel, string> = {
  Proteinreich: '💪',
  Sättigend: '🥣',
  Leicht: '🪶',
  Ballaststoffreich: '🌾',
}

function isProteinRichRecipe(r: Recipe): boolean {
  return (
    Boolean(r.nutritionLabels?.includes('Proteinreich')) ||
    r.tags.includes('Proteinreich') ||
    (r.nutrition?.protein ?? r.proteinGrams) >= 28
  )
}

interface DishOverviewProps {
  recipes: Recipe[]
  plannedMeals: PlannedMeal[]
  pantry: PantryInventory
  purchaseHistory?: PurchaseRecord[]
  shoppingItems?: ShoppingItem[]
  votes: Record<string, string[]>
  members: HouseholdMember[]
  currentMemberId: string
  onOpenDetail: (recipe: Recipe) => void
  onQuickPlan: (recipe: Recipe) => void
  onChangePlannedServings: (mealId: string, servings: number) => void
  onRemovePlanned: (mealId: string) => void
  onToggleVote: (recipeId: string) => void
  onToggleFavorite: (recipeId: string) => void
  onOpenNewRecipe: () => void
  onQuickCreateRecipe?: (title: string) => void
  onOpenInstagramRecipe?: () => void
}

type FilterId =
  | 'all'
  | 'favorite'
  | 'voted'
  | 'planned'
  | 'Schnell'
  | 'Proteinreich'
  | 'Vegetarisch'
  | 'Griechisch'
  | 'pantry'
  | 'Frühstück'

const FILTERS: Array<{ id: FilterId; label: string }> = [
  { id: 'all', label: 'Alle' },
  { id: 'favorite', label: '❤️ Favoriten' },
  { id: 'voted', label: '👍 Gewünscht' },
  { id: 'planned', label: '✓ Geplant' },
  { id: 'Schnell', label: '⚡ Schnell' },
  { id: 'Proteinreich', label: '💪 Protein' },
  { id: 'Vegetarisch', label: 'Vegetarisch' },
  { id: 'Griechisch', label: '🇬🇷 Griechisch' },
  { id: 'pantry', label: '♻️ Vorrat' },
  { id: 'Frühstück', label: 'Frühstück' },
]

export function DishOverview({
  recipes,
  plannedMeals,
  pantry,
  purchaseHistory = [],
  shoppingItems = [],
  votes,
  members,
  currentMemberId,
  onOpenDetail,
  onQuickPlan,
  onChangePlannedServings,
  onRemovePlanned,
  onToggleVote,
  onToggleFavorite,
  onOpenNewRecipe,
  onQuickCreateRecipe,
  onOpenInstagramRecipe,
}: DishOverviewProps) {
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<FilterId>('all')

  const memberMap = useMemo(() => new Map(members.map((m) => [m.id, m])), [members])
  const allPantrySet = useMemo(() => {
    const recentKeys = getRecentlyBoughtItems(purchaseHistory, shoppingItems, pantry, {
      maxAgeDays: 7,
    }).map((r) => r.normalizedKey)
    return buildCanonicalKeySet([...pantry.dryStapleKeys, ...pantry.fridgeKeys, ...recentKeys])
  }, [pantry, purchaseHistory, shoppingItems])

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
      if (r.ingredients.length === 0) {
        map.set(r.id, { have: 0, total: 0, ratio: 0 })
        continue
      }
      const total = r.ingredients.length
      const have = r.ingredients.filter((ing) => {
        const k = normalizeKey(ing.name)
        return allPantrySet.has(k) || allPantrySet.has(resolveCanonicalCatalogKey(k))
      }).length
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
        const inNut = (r.nutritionLabels ?? []).some((l) => l.toLowerCase().includes(q))
        const inIngs = r.ingredients.some((i) => i.name.toLowerCase().includes(q))
        if (!inTitle && !inSub && !inTags && !inNut && !inIngs) return false
      }

      if (filter === 'favorite') return Boolean(r.favorite)
      if (filter === 'planned') return plannedByRecipe.has(r.id)
      if (filter === 'voted') return (votes[r.id]?.length ?? 0) > 0
      if (filter === 'Schnell') return (r.prepMinutes > 0 && r.prepMinutes <= 25) || r.tags.includes('Schnell')
      if (filter === 'Proteinreich') return isProteinRichRecipe(r)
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
      return [...list].sort(
        (a, b) => (b.nutrition?.protein ?? b.proteinGrams) - (a.nutrition?.protein ?? a.proteinGrams)
      )
    }

    return [...list].sort((a, b) => {
      const voteDiff = (votes[b.id]?.length ?? 0) - (votes[a.id]?.length ?? 0)
      if (voteDiff !== 0) return voteDiff
      return Number(Boolean(b.favorite)) - Number(Boolean(a.favorite))
    })
  }, [recipes, query, filter, plannedByRecipe, votes, pantryMatchMap])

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
        <h1 id="dishes-heading" className="page-title">
          Gerichte
        </h1>

        <div className="page-head-actions">
          {onOpenInstagramRecipe && (
            <button
              type="button"
              id="btn-instagram-recipe"
              className="btn btn-instagram btn-sm"
              onClick={onOpenInstagramRecipe}
              title="Instagram-Rezept per Link speichern oder Reel-Video mit KI umwandeln"
            >
              <Film size={15} />
              <span>Instagram</span>
            </button>
          )}
          <button
            type="button"
            id="btn-new-recipe"
            className="btn btn-primary btn-sm"
            onClick={onOpenNewRecipe}
          >
            <Plus size={16} />
            Neu
          </button>
        </div>
      </div>

      <div className="search-bar">
        <div className="search-input-wrap">
          <Search size={17} className="search-icon" />
          <input
            id="dish-search-input"
            type="search"
            className="text-input"
            style={query ? { paddingRight: 38 } : undefined}
            placeholder="Gericht oder Zutat suchen…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {query && (
            <button
              type="button"
              className="search-clear-btn"
              aria-label="Suche löschen"
              onClick={() => setQuery('')}
            >
              <X size={14} />
            </button>
          )}
        </div>
      </div>

      <div className="chip-row" role="tablist" aria-label="Gerichte filtern">
        {FILTERS.filter((f) => {
          if (f.id === filter) return true
          if (f.id === 'favorite' && favoritesCount === 0) return false
          if (f.id === 'voted' && totalVotesCount === 0) return false
          if (f.id === 'planned' && openPlannedCount === 0) return false
          return true
        }).map((f) => (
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
        <button
          type="button"
          id="btn-surprise-dish"
          className="chip"
          onClick={handleSurprise}
          title="Zufälliges Gericht vorschlagen"
        >
          <Shuffle size={13} />
          Zufall
        </button>
      </div>

      {filteredRecipes.length === 0 ? (
        <div className="empty-state">
          <p style={{ margin: '0 0 12px', fontWeight: 600 }}>Keine passenden Gerichte gefunden.</p>
          <div style={{ display: 'flex', gap: 8, justifyContent: 'center', flexWrap: 'wrap' }}>
            {query.trim().length >= 2 && onQuickCreateRecipe && (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => {
                  const title = query.trim()
                  setQuery('')
                  setFilter('all')
                  onQuickCreateRecipe(title)
                }}
              >
                <Plus size={15} /> „{query.trim()}“ als Quick-Gericht anlegen
              </button>
            )}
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
        </div>
      ) : (
        <div className="dish-grid">
          {filteredRecipes.map((recipe) => {
            const entries = plannedByRecipe.get(recipe.id) ?? []
            const primaryPlan = entries[0]
            const isPlanned = entries.length > 0
            const pantryMatch = pantryMatchMap.get(recipe.id)
            const voterIds = votes[recipe.id] ?? []
            const iVoted = voterIds.includes(currentMemberId)
            const socialSource = detectSocialRecipeSource(recipe.sourceUrl)
            const primaryFoodTag = recipe.tags.find(
              (t) =>
                !['Klassiker', 'Familie', 'Basic', 'Proteinreich', 'Schnell', 'Mealprep'].includes(
                  t
                )
            )
            const firstNutLabel = recipe.nutritionLabels?.[0]
            const showProteinPill = Boolean(recipe.nutrition?.protein && recipe.nutrition.protein >= 25)
            const hasMeta =
              socialSource === 'instagram' ||
              socialSource === 'tiktok' ||
              showProteinPill ||
              Boolean(firstNutLabel) ||
              Boolean(primaryFoodTag) ||
              Boolean(recipe.isCustom)

            return (
              <article key={recipe.id} className={`dish-card ${isPlanned ? 'planned' : ''}`}>
                <div className="dish-media" onClick={() => onOpenDetail(recipe)}>
                  <DishCover recipe={recipe} />
                  <div className="dish-media-badges">
                    {recipe.prepMinutes > 0 && (
                      <span className="dish-pill">
                        <Clock size={12} />
                        {recipe.prepMinutes} Min.
                      </span>
                    )}
                    {isPlanned ? (
                      <span className="dish-pill planned-pill">
                        <Check size={12} />
                        {entries.length > 1 ? `${entries.length}× geplant` : 'Geplant'}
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

                  {hasMeta && (
                    <div className="dish-meta">
                      {socialSource === 'instagram' ? (
                        <span className="tier-tag instagram-tag">
                          <Film size={11} /> Instagram
                        </span>
                      ) : socialSource === 'tiktok' ? (
                        <span className="tier-tag instagram-tag">
                          <Film size={11} /> TikTok
                        </span>
                      ) : showProteinPill ? (
                        <span className="tier-tag basic">
                          💪 {recipe.nutrition!.protein} g Protein
                        </span>
                      ) : firstNutLabel ? (
                        <span className="tier-tag basic">
                          {NUTRITION_EMOJI[firstNutLabel]} {firstNutLabel}
                        </span>
                      ) : null}
                      {primaryFoodTag ? (
                        <span className="tier-tag">{primaryFoodTag}</span>
                      ) : recipe.isCustom && !socialSource ? (
                        <span className="tier-tag">
                          {recipe.ingredients.length === 0 && !recipe.sourceUrl ? 'Quick' : 'Eigenes'}
                        </span>
                      ) : null}
                    </div>
                  )}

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
                          {recipe.ingredients.length > 0 ? 'Zutaten' : 'Details'}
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
