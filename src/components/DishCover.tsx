import type { Recipe } from '../types'

interface DishCoverProps {
  recipe: Recipe
  compact?: boolean
  className?: string
}

export function DishCover({ recipe, compact = false, className }: DishCoverProps) {
  if (recipe.image) {
    return (
      <img
        src={recipe.image}
        alt={recipe.title}
        loading="lazy"
        className="dish-cover-img"
      />
    )
  }

  const accent = recipe.coverAccent ?? '#B85C3A'
  if (compact) {
    return (
      <div
        className={className}
        style={{
          width: '100%',
          height: '100%',
          borderRadius: 'inherit',
          background: `linear-gradient(135deg, ${accent}, ${accent}dd)`,
          color: '#fff',
          display: 'grid',
          placeItems: 'center',
          fontSize: '1.45rem',
        }}
        aria-hidden="true"
      >
        {recipe.coverEmoji ?? '🍽️'}
      </div>
    )
  }

  return (
    <div
      className={`dish-cover-art ${className ?? ''}`}
      style={{
        background: `linear-gradient(135deg, ${accent} 0%, ${accent}cc 100%)`,
      }}
    >
      <span className="dish-cover-emoji">{recipe.coverEmoji ?? '🍽️'}</span>
      <div className="dish-cover-ingredients">
        {recipe.ingredients.slice(0, 3).map((ing) => (
          <span key={ing.name} className="dish-cover-chip">
            {ing.name}
          </span>
        ))}
      </div>
    </div>
  )
}
