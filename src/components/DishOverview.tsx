import { useMemo, useState } from 'react'
import {
  Check,
  Clock,
  Film,
  Heart,
  Link2,
  Minus,
  Plus,
  Search,
  Shuffle,
  Sparkles,
  ThumbsUp,
  Users,
  X,
} from 'lucide-react'
import type {
  BudgetTier,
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
  budgetTier: BudgetTier
  onOpenDetail: (recipe: Recipe) => void
  onQuickPlan: (recipe: Recipe) => void
  onChangePlannedServings: (mealId: string, servings: number) => void
  onRemovePlanned: (mealId: string) => void
  onToggleVote: (recipeId: string) => void
  onToggleFavorite: (recipeId: string) => void
  onOpenNewRecipe: () => void
  onOpenInstagramRecipe?: () => void
  onJumpToShopping: () => void
}

type FilterId =
  | 'all'
  | 'favorite'
  | 'voted'
  | 'planned'
  | 'Schnell'
  | 'Proteinreich'
  | 'Vegetarisch'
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
  budgetTier,
  onOpenDetail,
  onQuickPlan,
  onChangePlannedServings,
  onRemovePlanned,
  onToggleVote,
  onToggleFavorite,
  onOpenNewRecipe,
  onOpenInstagramRecipe,
  onJumpToShopping,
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
      const total = Math.max(1, r.ingredients.length)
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
      if (filter === 'Schnell') return r.prepMinutes <= 25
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
            Neu
          </button>
        </div>
      </div>

      {openPlannedCount > 0 && (
        <div className="surface-card planned-banner-card">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.85rem' }}>
            <Sparkles size={16} color="var(--sage)" />
            <span>
              <strong>
                {openPlannedCount} {openPlannedCount === 1 ? 'Gericht' : 'Gerichte'}
              </strong>{' '}
              für diese Woche geplant
            </span>
          </div>
          <button
            type="button"
            id="btn-jump-shopping"
            className="btn btn-sage btn-sm"
            onClick={onJumpToShopping}
          >
            Einkaufsliste →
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
            const socialSource = detectSocialRecipeSource(recipe.sourceUrl)
            const foodTags = recipe.tags
              .filter(
                (t) =>
                  !['Klassiker', 'Familie', 'Basic', 'Proteinreich', 'Schnell', 'Mealprep'].includes(
                    t
                  )
              )
              .slice(0, 2)
            const nutLabels = (recipe.nutritionLabels ?? []).slice(0, 2)
            const hasMeta =
              Boolean(recipe.nutrition?.kcal) ||
              Boolean(recipe.nutrition?.protein) ||
              nutLabels.length > 0 ||
              foodTags.length > 0 ||
              Boolean(recipe.sourceUrl) ||
              Boolean(recipe.isCustom)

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
                      ) : recipe.sourceUrl ? (
                        <span className="tier-tag">
                          <Link2 size={11} /> Link
                        </span>
                      ) : null}
                      {recipe.nutrition?.kcal ? (
                        <span className="tier-tag">{recipe.nutrition.kcal} kcal</span>
                      ) : null}
                      {recipe.nutrition?.protein ? (
                        <span className="tier-tag basic">💪 {recipe.nutrition.protein} g Protein</span>
                      ) : (
                        nutLabels.map((lbl) => (
                          <span key={lbl} className="tier-tag basic">
                            {NUTRITION_EMOJI[lbl]} {lbl}
                          </span>
                        ))
                      )}
                      {foodTags.map((t) => (
                        <span key={t} className="tier-tag">
                          {t}
                        </span>
                      ))}
                      {recipe.isCustom && !recipe.sourceUrl && (
                        <span className="tier-tag">Eigenes</span>
                      )}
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
