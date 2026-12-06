import type { IngredientSpec } from '../types'

export type DishArtId =
  | 'pizza'
  | 'pasta'
  | 'soup'
  | 'salad'
  | 'curry'
  | 'burger'
  | 'wraps'
  | 'fish'
  | 'oven'
  | 'skillet'
  | 'pancakes'
  | 'baking'
  | 'breakfast'
  | 'plate'

export interface DishArtPreset {
  id: DishArtId
  label: string
  bgStart: string
  bgEnd: string
}

export const DISH_ART_PRESETS: DishArtPreset[] = [
  { id: 'pizza', label: 'Pizza & Flammkuchen', bgStart: '#D85A3A', bgEnd: '#B54228' },
  { id: 'pasta', label: 'Pasta & Nudeln', bgStart: '#CE5338', bgEnd: '#A43A24' },
  { id: 'curry', label: 'Curry, Wok & Reis', bgStart: '#D08324', bgEnd: '#A96114' },
  { id: 'oven', label: 'Ofen & Auflauf', bgStart: '#9E6234', bgEnd: '#7B4822' },
  { id: 'skillet', label: 'Pfanne & Fleisch', bgStart: '#8C5239', bgEnd: '#693925' },
  { id: 'soup', label: 'Suppe & Eintopf', bgStart: '#C9722C', bgEnd: '#9E531A' },
  { id: 'salad', label: 'Salat & Bowl', bgStart: '#327D56', bgEnd: '#215B3D' },
  { id: 'fish', label: 'Fisch & Meeresfrüchte', bgStart: '#356988', bgEnd: '#244B63' },
  { id: 'wraps', label: 'Wraps & Tacos', bgStart: '#C86636', bgEnd: '#9E4921' },
  { id: 'burger', label: 'Burger & Sandwich', bgStart: '#B5632E', bgEnd: '#8B461B' },
  { id: 'pancakes', label: 'Pfannkuchen & Süßspeisen', bgStart: '#C9852C', bgEnd: '#9D6219' },
  { id: 'baking', label: 'Kuchen & Gebäck', bgStart: '#B6545B', bgEnd: '#8E3B42' },
  { id: 'breakfast', label: 'Frühstück & Ei', bgStart: '#4F7E57', bgEnd: '#385E3F' },
  { id: 'plate', label: 'Teller (Klassisch)', bgStart: '#6F6358', bgEnd: '#52483F' },
]

export const DISH_ART_PRESET_MAP = new Map<DishArtId, DishArtPreset>(
  DISH_ART_PRESETS.map((p) => [p.id, p])
)

const TITLE_RULES: Array<[RegExp, DishArtId]> = [
  [/pizza|flammkuchen|calzone|focaccia|bruschetta|lahmacun|pide/i, 'pizza'],
  [
    /pasta|spaghetti|nudel|penne|fusilli|tagliatelle|lasagne|cannelloni|tortellini|ravioli|gnocchi|spätzle|spaetzle|makkaroni|mac\b|bolognese|carbonara|arrabbiata|pesto|kritharaki|orzo/i,
    'pasta',
  ],
  [
    /kuchen|torte|plätzchen|plaetzchen|engelsaugen|keks|cookie|muffin|brownie|gebäck|gebaeck|zimtschneck|streusel|croissant|tiramisu|kipferl|waffelherz/i,
    'baking',
  ],
  [
    /pfannkuchen|pancake|waffel|crêpe|crepe|kaiserschmarrn|milchreis|grieß|griess|french\s*toast|arme\s*ritter/i,
    'pancakes',
  ],
  [/burger|cheeseburger|sandwich|panini|bagel|hot\s*dog/i, 'burger'],
  [
    /wrap|taco|burrito|quesadilla|fajita|enchilada|döner|doener|dürüm|dueruem|pita|falafel|gyros/i,
    'wraps',
  ],
  [
    /suppe|eintopf|dal\b|dhal|linsen|chili\s*sin|chili\s*con|ramen|pho\b|brühe|bruehe|minestrone/i,
    'soup',
  ],
  [/lachs|fisch|forelle|kabeljau|garnelen|shrimp|thunfisch|dorade|seelachs|fischstäbchen/i, 'fish'],
  [/salat|poké|poke|couscous|quinoa|taboul|caesar|caprese|buddha\s*bowl|tsatsiki|tzatziki|zaziki/i, 'salad'],
  [
    /curry|tikka|masala|wok|risotto|paella|teriyaki|erdnuss|kokos|asia|gebratener\s*reis|reis[\s-]*pfanne|tomatenreis/i,
    'curry',
  ],
  [
    /auflauf|ofen|gratin|blech|überbacken|ueberbacken|quiche|rosmarinkartoffel|kartoffelspalten|süßkartoffel|suesskartoffel|moussaka/i,
    'oven',
  ],
  [
    /frühstück|fruehstueck|porridge|haferflocken|müsli|muesli|overnight|joghurt|quark|skyr|smoothie|rührei|ruehrei|omelett|spiegelei|spiegeleier|\beier\b|speck|bacon|brotzeit|abendbrot|stulle|\btoast\b|shakshuka/i,
    'breakfast',
  ],
  [
    /pfanne|geschnetzeltes|schnitzel|steak|hähnchen|haehnchen|puten|frikadelle|bulette|bratwurst|gulasch|pilz|maultasch|schupfnudel|tofu|kartoffel|bifteki|souvlaki/i,
    'skillet',
  ],
  [/\breis\b/i, 'curry'],
  [/\bbowl\b/i, 'salad'],
]

export function inferDishArtId(input: {
  title: string
  tags?: string[]
  ingredients?: Array<Pick<IngredientSpec, 'name'>>
  coverEmoji?: string
}): DishArtId {
  if (input.coverEmoji && input.coverEmoji.startsWith('art:')) {
    const explicit = input.coverEmoji.slice(4) as DishArtId
    if (DISH_ART_PRESET_MAP.has(explicit)) return explicit
  }

  const title = input.title || ''
  for (const [regex, artId] of TITLE_RULES) {
    if (regex.test(title)) return artId
  }

  const tags = input.tags ?? []
  if (tags.includes('Süß')) return 'baking'
  if (tags.includes('Frühstück')) return 'breakfast'
  if (tags.includes('Suppe')) return 'soup'
  if (tags.includes('Salat')) return 'salad'
  if (tags.includes('Pasta')) return 'pasta'
  if (tags.includes('Fisch')) return 'fish'
  if (tags.includes('Ofengericht')) return 'oven'
  if (tags.includes('Reis')) return 'curry'
  if (tags.includes('Pfanne') || tags.includes('Fleisch')) return 'skillet'

  const ingText = (input.ingredients ?? []).map((i) => i.name).join(' ')
  if (/spaghetti|penne|nudel|gnocchi|lasagne/i.test(ingText)) return 'pasta'
  if (/lachs|forelle|kabeljau|garnelen|thunfisch/i.test(ingText)) return 'fish'
  if (/tortilla|wrap/i.test(ingText)) return 'wraps'
  if (/mehl/i.test(ingText) && /zucker|honig|gelee|schoko/i.test(ingText)) return 'baking'
  if (/\breis\b|kokosmilch/i.test(ingText)) return 'curry'

  return 'plate'
}
