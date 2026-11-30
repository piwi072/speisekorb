import type { Recipe } from '../types'
import { inferDishArtId } from '../utils/dishArt'
import { DishIllustration } from './DishIllustration'

interface DishCoverProps {
  recipe: Pick<Recipe, 'title' | 'image' | 'tags' | 'ingredients' | 'coverEmoji'>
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

  const artId = inferDishArtId(recipe)
  return <DishIllustration artId={artId} compact={compact} className={className} />
}
