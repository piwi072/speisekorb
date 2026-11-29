import type { CategoryId, StarterPack, SupermarketId, Unit } from '../types'

export interface CategoryMeta {
  id: CategoryId
  label: string
  shortLabel: string
  emoji: string
  isHousehold?: boolean
}

export const CATEGORIES: Record<CategoryId, CategoryMeta> = {
  produce: { id: 'produce', label: 'Obst & Gemüse', shortLabel: 'Gemüse', emoji: '🥬' },
  bakery: { id: 'bakery', label: 'Brot & Backwaren', shortLabel: 'Backwaren', emoji: '🥖' },
  dairy: { id: 'dairy', label: 'Kühlregal & Käse', shortLabel: 'Kühlregal', emoji: '🧀' },
  meat: { id: 'meat', label: 'Fleisch, Fisch & Veggie', shortLabel: 'Frische', emoji: '🥩' },
  pantry: { id: 'pantry', label: 'Nudeln, Reis & Vorrat', shortLabel: 'Vorrat', emoji: '🍝' },
  canned: { id: 'canned', label: 'Konserven & Gläser', shortLabel: 'Konserven', emoji: '🥫' },
  spices: { id: 'spices', label: 'Gewürze, Öle & Saucen', shortLabel: 'Gewürze', emoji: '🫒' },
  frozen: { id: 'frozen', label: 'Tiefkühl', shortLabel: 'Tiefkühl', emoji: '❄️' },
  drinks: { id: 'drinks', label: 'Getränke', shortLabel: 'Getränke', emoji: '🧃' },
  household: {
    id: 'household',
    label: 'Haushalt & Utensilien',
    shortLabel: 'Haushalt',
    emoji: '🧽',
    isHousehold: true,
  },
}

export interface SupermarketMeta {
  id: SupermarketId
  label: string
  hint: string
  aisleOrder: CategoryId[]
}

export const SUPERMARKETS: Record<SupermarketId, SupermarketMeta> = {
  standard: {
    id: 'standard',
    label: 'Standard',
    hint: 'Klassische Supermarkt-Reihenfolge',
    aisleOrder: ['produce', 'bakery', 'dairy', 'meat', 'pantry', 'canned', 'spices', 'frozen', 'drinks', 'household'],
  },
  rewe: {
    id: 'rewe',
    label: 'REWE',
    hint: 'Frische & Obst zuerst, Haushalt zum Schluss',
    aisleOrder: ['produce', 'bakery', 'meat', 'dairy', 'pantry', 'canned', 'spices', 'drinks', 'frozen', 'household'],
  },
  edeka: {
    id: 'edeka',
    label: 'EDEKA',
    hint: 'Obst, Frischetheke, Molkerei, Trockenware',
    aisleOrder: ['produce', 'bakery', 'dairy', 'meat', 'spices', 'pantry', 'canned', 'drinks', 'frozen', 'household'],
  },
  aldi: {
    id: 'aldi',
    label: 'ALDI',
    hint: 'Backshop & Obst am Eingang, Kühlung & Tiefkühl hinten',
    aisleOrder: ['bakery', 'produce', 'pantry', 'canned', 'spices', 'dairy', 'meat', 'frozen', 'drinks', 'household'],
  },
  lidl: {
    id: 'lidl',
    label: 'Lidl',
    hint: 'Backshop, Obst & Gemüse, Kühlregal, Haushalt',
    aisleOrder: ['bakery', 'produce', 'meat', 'dairy', 'pantry', 'canned', 'spices', 'frozen', 'household', 'drinks'],
  },
  dm: {
    id: 'dm',
    label: 'dm / Drogerie',
    hint: 'Haushalt & Utensilien zuerst, danach Bio-Vorrat',
    aisleOrder: ['household', 'drinks', 'pantry', 'spices', 'canned', 'bakery', 'dairy', 'produce', 'meat', 'frozen'],
  },
}

export interface CatalogItem {
  name: string
  category: CategoryId
  icon: string
  defaultUnit?: Unit
  defaultAmount?: number
  estimatedPrice: number
  keywords?: string[]
}

export const GROCERY_CATALOG: CatalogItem[] = [
  // Obst & Gemüse
  { name: 'Tomaten', category: 'produce', icon: '🍅', defaultUnit: 'g', defaultAmount: 500, estimatedPrice: 2.2 },
  { name: 'Kirschtomaten', category: 'produce', icon: '🍅', defaultUnit: 'g', defaultAmount: 250, estimatedPrice: 1.9 },
  { name: 'Gurke', category: 'produce', icon: '🥒', defaultUnit: 'Stk', defaultAmount: 1, estimatedPrice: 0.9 },
  { name: 'Paprika', category: 'produce', icon: '🫑', defaultUnit: 'Stk', defaultAmount: 2, estimatedPrice: 1.6 },
  { name: 'Zwiebeln', category: 'produce', icon: '🧅', defaultUnit: 'Stk', defaultAmount: 3, estimatedPrice: 0.9 },
  { name: 'Rote Zwiebeln', category: 'produce', icon: '🧅', defaultUnit: 'Stk', defaultAmount: 2, estimatedPrice: 0.9 },
  { name: 'Frühlingszwiebeln', category: 'produce', icon: '🧅', defaultUnit: 'Bund', defaultAmount: 1, estimatedPrice: 0.9 },
  { name: 'Knoblauch', category: 'produce', icon: '🧄', defaultUnit: 'Stk', defaultAmount: 1, estimatedPrice: 0.7 },
  { name: 'Kartoffeln', category: 'produce', icon: '🥔', defaultUnit: 'kg', defaultAmount: 1.5, estimatedPrice: 2.4 },
  { name: 'Möhren', category: 'produce', icon: '🥕', defaultUnit: 'g', defaultAmount: 500, estimatedPrice: 1.1, keywords: ['karotten'] },
  { name: 'Brokkoli', category: 'produce', icon: '🥦', defaultUnit: 'Stk', defaultAmount: 1, estimatedPrice: 1.8 },
  { name: 'Zucchini', category: 'produce', icon: '🥒', defaultUnit: 'Stk', defaultAmount: 2, estimatedPrice: 1.5 },
  { name: 'Champignons', category: 'produce', icon: '🍄', defaultUnit: 'g', defaultAmount: 250, estimatedPrice: 1.9, keywords: ['pilze'] },
  { name: 'Babyspinat', category: 'produce', icon: '🥬', defaultUnit: 'g', defaultAmount: 200, estimatedPrice: 1.9, keywords: ['spinat'] },
  { name: 'Salat', category: 'produce', icon: '🥗', defaultUnit: 'Stk', defaultAmount: 1, estimatedPrice: 1.4, keywords: ['eisbergsalat', 'kopfsalat', 'feldsalat'] },
  { name: 'Lauch', category: 'produce', icon: '🥬', defaultUnit: 'Stk', defaultAmount: 1, estimatedPrice: 1.1, keywords: ['porree'] },
  { name: 'Sellerie', category: 'produce', icon: '🥬', defaultUnit: 'Stk', defaultAmount: 1, estimatedPrice: 1.5 },
  { name: 'Avocado', category: 'produce', icon: '🥑', defaultUnit: 'Stk', defaultAmount: 2, estimatedPrice: 2.6 },
  { name: 'Zitrone', category: 'produce', icon: '🍋', defaultUnit: 'Stk', defaultAmount: 1, estimatedPrice: 0.7 },
  { name: 'Limette', category: 'produce', icon: '🍋', defaultUnit: 'Stk', defaultAmount: 1, estimatedPrice: 0.6 },
  { name: 'Ingwer', category: 'produce', icon: '🫚', defaultUnit: 'Stk', defaultAmount: 1, estimatedPrice: 1.0 },
  { name: 'Äpfel', category: 'produce', icon: '🍎', defaultUnit: 'kg', defaultAmount: 1, estimatedPrice: 2.5 },
  { name: 'Bananen', category: 'produce', icon: '🍌', defaultUnit: 'Stk', defaultAmount: 5, estimatedPrice: 1.6 },
  { name: 'Beeren', category: 'produce', icon: '🫐', defaultUnit: 'g', defaultAmount: 250, estimatedPrice: 2.9, keywords: ['blaubeeren', 'himbeeren', 'erdbeeren'] },
  { name: 'Trauben', category: 'produce', icon: '🍇', defaultUnit: 'g', defaultAmount: 500, estimatedPrice: 2.5 },
  { name: 'Basilikum', category: 'produce', icon: '🌿', defaultUnit: 'Bund', defaultAmount: 1, estimatedPrice: 1.5 },
  { name: 'Petersilie', category: 'produce', icon: '🌿', defaultUnit: 'Bund', defaultAmount: 1, estimatedPrice: 1.0 },
  { name: 'Schnittlauch', category: 'produce', icon: '🌿', defaultUnit: 'Bund', defaultAmount: 1, estimatedPrice: 1.0 },
  { name: 'Rosmarin', category: 'produce', icon: '🌿', defaultUnit: 'Bund', defaultAmount: 1, estimatedPrice: 1.2 },

  // Brot & Backwaren
  { name: 'Brot', category: 'bakery', icon: '🍞', defaultUnit: 'Stk', defaultAmount: 1, estimatedPrice: 2.8, keywords: ['vollkornbrot', 'mischbrot'] },
  { name: 'Toastbrot', category: 'bakery', icon: '🍞', defaultUnit: 'Pack.', defaultAmount: 1, estimatedPrice: 1.6 },
  { name: 'Brötchen', category: 'bakery', icon: '🥖', defaultUnit: 'Stk', defaultAmount: 6, estimatedPrice: 2.4 },
  { name: 'Baguette', category: 'bakery', icon: '🥖', defaultUnit: 'Stk', defaultAmount: 1, estimatedPrice: 1.5 },
  { name: 'Fladenbrot', category: 'bakery', icon: '🫓', defaultUnit: 'Stk', defaultAmount: 1, estimatedPrice: 1.9, keywords: ['naan'] },
  { name: 'Tortilla-Wraps', category: 'bakery', icon: '🌯', defaultUnit: 'Pack.', defaultAmount: 1, estimatedPrice: 2.2, keywords: ['wraps'] },
  { name: 'Burger-Buns', category: 'bakery', icon: '🍔', defaultUnit: 'Pack.', defaultAmount: 1, estimatedPrice: 2.3 },

  // Kühlregal & Käse
  { name: 'Butter', category: 'dairy', icon: '🧈', defaultUnit: 'Pack.', defaultAmount: 1, estimatedPrice: 2.3 },
  { name: 'Frischkäse', category: 'dairy', icon: '🧀', defaultUnit: 'Becher', defaultAmount: 1, estimatedPrice: 1.7 },
  { name: 'Milch', category: 'dairy', icon: '🥛', defaultUnit: 'l', defaultAmount: 1, estimatedPrice: 1.2, keywords: ['hafermilch'] },
  { name: 'Eier', category: 'dairy', icon: '🥚', defaultUnit: 'Stk', defaultAmount: 6, estimatedPrice: 2.4 },
  { name: 'Gouda', category: 'dairy', icon: '🧀', defaultUnit: 'Pack.', defaultAmount: 1, estimatedPrice: 2.3, keywords: ['käse', 'scheibenkäse'] },
  { name: 'Reibekäse', category: 'dairy', icon: '🧀', defaultUnit: 'g', defaultAmount: 200, estimatedPrice: 2.2, keywords: ['emmentaler', 'bergkäse', 'cheddar'] },
  { name: 'Parmesan', category: 'dairy', icon: '🧀', defaultUnit: 'g', defaultAmount: 100, estimatedPrice: 2.8 },
  { name: 'Feta', category: 'dairy', icon: '🧀', defaultUnit: 'Pack.', defaultAmount: 1, estimatedPrice: 2.1, keywords: ['hirtenkäse'] },
  { name: 'Mozzarella', category: 'dairy', icon: '🧀', defaultUnit: 'Pack.', defaultAmount: 1, estimatedPrice: 1.3 },
  { name: 'Sahne', category: 'dairy', icon: '🥛', defaultUnit: 'ml', defaultAmount: 200, estimatedPrice: 1.2, keywords: ['schlagsahne', 'kochsahe'] },
  { name: 'Crème fraîche', category: 'dairy', icon: '🥣', defaultUnit: 'Becher', defaultAmount: 1, estimatedPrice: 1.5, keywords: ['schmand'] },
  { name: 'Joghurt', category: 'dairy', icon: '🥣', defaultUnit: 'g', defaultAmount: 500, estimatedPrice: 1.4, keywords: ['naturjoghurt', 'quark', 'kräuterquark'] },
  { name: 'Quark', category: 'dairy', icon: '🥣', defaultUnit: 'g', defaultAmount: 250, estimatedPrice: 1.1 },
  { name: 'Flammkuchenteig', category: 'dairy', icon: '🫓', defaultUnit: 'Pack.', defaultAmount: 1, estimatedPrice: 1.8 },
  { name: 'Spätzle (frisch)', category: 'dairy', icon: '🍝', defaultUnit: 'g', defaultAmount: 500, estimatedPrice: 2.2 },
  { name: 'Gnocchi', category: 'dairy', icon: '🥟', defaultUnit: 'g', defaultAmount: 500, estimatedPrice: 1.9 },
  { name: 'Maultaschen', category: 'dairy', icon: '🥟', defaultUnit: 'Pack.', defaultAmount: 1, estimatedPrice: 2.4 },
  { name: 'Hummus', category: 'dairy', icon: '🥣', defaultUnit: 'Becher', defaultAmount: 1, estimatedPrice: 1.9 },

  // Fleisch, Fisch & Veggie
  { name: 'Hackfleisch', category: 'meat', icon: '🥩', defaultUnit: 'g', defaultAmount: 500, estimatedPrice: 4.5, keywords: ['rinderhack', 'veggie hack'] },
  { name: 'Hähnchenbrust', category: 'meat', icon: '🍗', defaultUnit: 'g', defaultAmount: 400, estimatedPrice: 4.9, keywords: ['hähnchen', 'geflügel'] },
  { name: 'Lachsfilet', category: 'meat', icon: '🐟', defaultUnit: 'g', defaultAmount: 250, estimatedPrice: 5.5, keywords: ['lachs', 'fisch'] },
  { name: 'Aufschnitt / Wurst', category: 'meat', icon: '🥓', defaultUnit: 'Pack.', defaultAmount: 1, estimatedPrice: 2.1, keywords: ['salami', 'schinken', 'wurst'] },
  { name: 'Schinkenwürfel', category: 'meat', icon: '🥓', defaultUnit: 'g', defaultAmount: 125, estimatedPrice: 1.9, keywords: ['speck'] },
  { name: 'Wiener Würstchen', category: 'meat', icon: '🌭', defaultUnit: 'Pack.', defaultAmount: 1, estimatedPrice: 2.8, keywords: ['würstchen'] },
  { name: 'Schnitzel', category: 'meat', icon: '🥩', defaultUnit: 'Stk', defaultAmount: 4, estimatedPrice: 5.2 },
  { name: 'Tofu', category: 'meat', icon: '🧊', defaultUnit: 'g', defaultAmount: 200, estimatedPrice: 1.8 },

  // Nudeln, Reis & Vorrat
  { name: 'Spaghetti', category: 'pantry', icon: '🍝', defaultUnit: 'g', defaultAmount: 500, estimatedPrice: 1.3, keywords: ['nudeln', 'pasta'] },
  { name: 'Penne / Nudeln', category: 'pantry', icon: '🍝', defaultUnit: 'g', defaultAmount: 500, estimatedPrice: 1.3 },
  { name: 'Lasagneplatten', category: 'pantry', icon: '🍝', defaultUnit: 'Pack.', defaultAmount: 1, estimatedPrice: 1.8 },
  { name: 'Reis', category: 'pantry', icon: '🍚', defaultUnit: 'g', defaultAmount: 500, estimatedPrice: 1.9, keywords: ['basmatireis', 'jasminreis'] },
  { name: 'Milchreis', category: 'pantry', icon: '🍚', defaultUnit: 'g', defaultAmount: 500, estimatedPrice: 1.6 },
  { name: 'Rote Linsen', category: 'pantry', icon: '🫘', defaultUnit: 'g', defaultAmount: 500, estimatedPrice: 2.1, keywords: ['linsen'] },
  { name: 'Mehl', category: 'pantry', icon: '🌾', defaultUnit: 'kg', defaultAmount: 1, estimatedPrice: 1.0 },
  { name: 'Zucker', category: 'pantry', icon: '🍬', defaultUnit: 'kg', defaultAmount: 1, estimatedPrice: 1.5 },
  { name: 'Haferflocken', category: 'pantry', icon: '🥣', defaultUnit: 'g', defaultAmount: 500, estimatedPrice: 0.9 },
  { name: 'Paniermehl', category: 'pantry', icon: '🍞', defaultUnit: 'g', defaultAmount: 250, estimatedPrice: 1.1, keywords: ['semmelbrösel'] },
  { name: 'Pinienkerne', category: 'pantry', icon: '🌰', defaultUnit: 'g', defaultAmount: 50, estimatedPrice: 2.4 },
  { name: 'Nüsse / Studentenfutter', category: 'pantry', icon: '🥜', defaultUnit: 'Pack.', defaultAmount: 1, estimatedPrice: 2.5 },
  { name: 'Marmelade', category: 'pantry', icon: '🍓', defaultUnit: 'Stk', defaultAmount: 1, estimatedPrice: 2.4 },
  { name: 'Honig', category: 'pantry', icon: '🍯', defaultUnit: 'Stk', defaultAmount: 1, estimatedPrice: 3.5 },
  { name: 'Kaffee', category: 'pantry', icon: '☕', defaultUnit: 'Pack.', defaultAmount: 1, estimatedPrice: 5.5 },

  // Konserven & Gläser
  { name: 'Gehackte Tomaten', category: 'canned', icon: '🥫', defaultUnit: 'Dose', defaultAmount: 1, estimatedPrice: 0.9, keywords: ['passierte tomaten', 'dosentomaten'] },
  { name: 'Tomatenmark', category: 'canned', icon: '🍅', defaultUnit: 'Stk', defaultAmount: 1, estimatedPrice: 1.0 },
  { name: 'Kokosmilch', category: 'canned', icon: '🥥', defaultUnit: 'Dose', defaultAmount: 1, estimatedPrice: 1.5 },
  { name: 'Kidneybohnen', category: 'canned', icon: '🫘', defaultUnit: 'Dose', defaultAmount: 1, estimatedPrice: 1.0 },
  { name: 'Mais', category: 'canned', icon: '🌽', defaultUnit: 'Dose', defaultAmount: 1, estimatedPrice: 1.1 },
  { name: 'Kichererbsen', category: 'canned', icon: '🫘', defaultUnit: 'Dose', defaultAmount: 1, estimatedPrice: 1.1 },
  { name: 'Oliven', category: 'canned', icon: '🫒', defaultUnit: 'Stk', defaultAmount: 1, estimatedPrice: 1.8 },
  { name: 'Pesto', category: 'canned', icon: '🫙', defaultUnit: 'Stk', defaultAmount: 1, estimatedPrice: 2.4 },
  { name: 'Apfelmus', category: 'canned', icon: '🍏', defaultUnit: 'Stk', defaultAmount: 1, estimatedPrice: 1.5 },
  { name: 'Gewürzgurken', category: 'canned', icon: '🥒', defaultUnit: 'Stk', defaultAmount: 1, estimatedPrice: 1.6 },

  // Gewürze, Öle & Saucen
  { name: 'Olivenöl', category: 'spices', icon: '🫒', defaultUnit: 'ml', defaultAmount: 500, estimatedPrice: 5.9 },
  { name: 'Rapsöl / Bratöl', category: 'spices', icon: '🧴', defaultUnit: 'ml', defaultAmount: 500, estimatedPrice: 2.4, keywords: ['sonnenblumenöl', 'öl'] },
  { name: 'Sojasauce', category: 'spices', icon: '🥢', defaultUnit: 'ml', defaultAmount: 150, estimatedPrice: 2.4 },
  { name: 'Gemüsebrühe', category: 'spices', icon: '🧂', defaultUnit: 'Stk', defaultAmount: 1, estimatedPrice: 1.5, keywords: ['brühe'] },
  { name: 'Currypaste / Currypulver', category: 'spices', icon: '🌶️', defaultUnit: 'Stk', defaultAmount: 1, estimatedPrice: 2.2, keywords: ['curry'] },
  { name: 'Salz', category: 'spices', icon: '🧂', defaultUnit: 'Pack.', defaultAmount: 1, estimatedPrice: 0.7 },
  { name: 'Pfeffer', category: 'spices', icon: '🧂', defaultUnit: 'Stk', defaultAmount: 1, estimatedPrice: 1.8 },
  { name: 'Paprikapulver', category: 'spices', icon: '🌶️', defaultUnit: 'Stk', defaultAmount: 1, estimatedPrice: 1.5 },
  { name: 'Oregano', category: 'spices', icon: '🌿', defaultUnit: 'Stk', defaultAmount: 1, estimatedPrice: 1.2 },
  { name: 'Kreuzkümmel', category: 'spices', icon: '🧂', defaultUnit: 'Stk', defaultAmount: 1, estimatedPrice: 1.5 },
  { name: 'Zimt', category: 'spices', icon: '🤎', defaultUnit: 'Stk', defaultAmount: 1, estimatedPrice: 1.4 },
  { name: 'Ketchup / Burgersauce', category: 'spices', icon: '🍅', defaultUnit: 'Stk', defaultAmount: 1, estimatedPrice: 2.2 },
  { name: 'Essig', category: 'spices', icon: '🍾', defaultUnit: 'Stk', defaultAmount: 1, estimatedPrice: 1.8 },
  { name: 'Röstzwiebeln', category: 'spices', icon: '🧅', defaultUnit: 'Pack.', defaultAmount: 1, estimatedPrice: 1.5 },

  // Tiefkühl
  { name: 'TK-Erbsen', category: 'frozen', icon: '🫛', defaultUnit: 'g', defaultAmount: 450, estimatedPrice: 1.7, keywords: ['erbsen'] },
  { name: 'TK-Beeren', category: 'frozen', icon: '🫐', defaultUnit: 'g', defaultAmount: 300, estimatedPrice: 2.6 },
  { name: 'TK-Spinat', category: 'frozen', icon: '🥬', defaultUnit: 'g', defaultAmount: 450, estimatedPrice: 1.6 },
  { name: 'Pommes', category: 'frozen', icon: '🍟', defaultUnit: 'Pack.', defaultAmount: 1, estimatedPrice: 2.3 },

  // Getränke
  { name: 'Mineralwasser', category: 'drinks', icon: '💧', defaultUnit: 'Pack.', defaultAmount: 1, estimatedPrice: 3.0, keywords: ['wasser'] },
  { name: 'Apfelsaft / Schorle', category: 'drinks', icon: '🧃', defaultUnit: 'l', defaultAmount: 1, estimatedPrice: 1.6 },
  { name: 'Orangensaft', category: 'drinks', icon: '🍊', defaultUnit: 'l', defaultAmount: 1, estimatedPrice: 2.1 },
  { name: 'Tee', category: 'drinks', icon: '🫖', defaultUnit: 'Pack.', defaultAmount: 1, estimatedPrice: 2.0 },

  // Haushalt & Utensilien
  { name: 'Spülmittel', category: 'household', icon: '🧴', defaultUnit: 'Stk', defaultAmount: 1, estimatedPrice: 1.5, keywords: ['spüli'] },
  { name: 'Spülmaschinen-Tabs', category: 'household', icon: '🫧', defaultUnit: 'Pack.', defaultAmount: 1, estimatedPrice: 4.5, keywords: ['tabs'] },
  { name: 'Küchenrolle', category: 'household', icon: '🧻', defaultUnit: 'Pack.', defaultAmount: 1, estimatedPrice: 2.6 },
  { name: 'Toilettenpapier', category: 'household', icon: '🧻', defaultUnit: 'Pack.', defaultAmount: 1, estimatedPrice: 3.9, keywords: ['klopapier'] },
  { name: 'Müllbeutel', category: 'household', icon: '🗑️', defaultUnit: 'Pack.', defaultAmount: 1, estimatedPrice: 1.8 },
  { name: 'Backpapier', category: 'household', icon: '📜', defaultUnit: 'Pack.', defaultAmount: 1, estimatedPrice: 1.6 },
  { name: 'Frischhaltefolie', category: 'household', icon: '🎞️', defaultUnit: 'Stk', defaultAmount: 1, estimatedPrice: 1.5 },
  { name: 'Schwämme', category: 'household', icon: '🧽', defaultUnit: 'Pack.', defaultAmount: 1, estimatedPrice: 1.3 },
  { name: 'Waschmittel', category: 'household', icon: '🧺', defaultUnit: 'Stk', defaultAmount: 1, estimatedPrice: 4.9 },
  { name: 'Handseife', category: 'household', icon: '🧼', defaultUnit: 'Stk', defaultAmount: 1, estimatedPrice: 1.4, keywords: ['seife'] },
  { name: 'Zahnpasta', category: 'household', icon: '🪥', defaultUnit: 'Stk', defaultAmount: 1, estimatedPrice: 1.8 },
  { name: 'Taschentücher', category: 'household', icon: '🤧', defaultUnit: 'Pack.', defaultAmount: 1, estimatedPrice: 2.1 },
]

export const DEFAULT_PANTRY_STAPLES: Array<{ name: string; category: CategoryId; icon: string }> = [
  { name: 'Salz', category: 'spices', icon: '🧂' },
  { name: 'Pfeffer', category: 'spices', icon: '🧂' },
  { name: 'Olivenöl', category: 'spices', icon: '🫒' },
  { name: 'Rapsöl / Bratöl', category: 'spices', icon: '🧴' },
  { name: 'Gemüsebrühe', category: 'spices', icon: '🧂' },
  { name: 'Paprikapulver', category: 'spices', icon: '🌶️' },
  { name: 'Oregano', category: 'spices', icon: '🌿' },
  { name: 'Zimt', category: 'spices', icon: '🤎' },
  { name: 'Sojasauce', category: 'spices', icon: '🥢' },
  { name: 'Mehl', category: 'pantry', icon: '🌾' },
  { name: 'Zucker', category: 'pantry', icon: '🍬' },
  { name: 'Reis', category: 'pantry', icon: '🍚' },
  { name: 'Spaghetti', category: 'pantry', icon: '🍝' },
  { name: 'Zwiebeln', category: 'produce', icon: '🧅' },
  { name: 'Knoblauch', category: 'produce', icon: '🧄' },
  { name: 'Butter', category: 'dairy', icon: '🧈' },
  { name: 'Eier', category: 'dairy', icon: '🥚' },
  { name: 'Milch', category: 'dairy', icon: '🥛' },
]

export const DEFAULT_STARTER_PACKS: StarterPack[] = [
  {
    id: 'pack-fridge-basic',
    name: 'Kühlschrank-Basic',
    description: 'Die wichtigsten Basics für jeden Tag',
    emoji: '🧈',
    items: [
      { name: 'Butter', amount: 1, unit: 'Pack.', category: 'dairy', icon: '🧈', estimatedPrice: 2.3 },
      { name: 'Frischkäse', amount: 1, unit: 'Becher', category: 'dairy', icon: '🧀', estimatedPrice: 1.7 },
      { name: 'Gouda', amount: 1, unit: 'Pack.', category: 'dairy', icon: '🧀', estimatedPrice: 2.3 },
      { name: 'Aufschnitt / Wurst', amount: 1, unit: 'Pack.', category: 'meat', icon: '🥓', estimatedPrice: 2.1 },
      { name: 'Milch', amount: 1, unit: 'l', category: 'dairy', icon: '🥛', estimatedPrice: 1.2 },
      { name: 'Eier', amount: 6, unit: 'Stk', category: 'dairy', icon: '🥚', estimatedPrice: 2.4 },
      { name: 'Joghurt', amount: 500, unit: 'g', category: 'dairy', icon: '🥣', estimatedPrice: 1.4 },
    ],
  },
  {
    id: 'pack-breakfast',
    name: 'Frühstücks-Paket',
    description: 'Alles für entspannte Morgenrunden',
    emoji: '🥐',
    items: [
      { name: 'Brot', amount: 1, unit: 'Stk', category: 'bakery', icon: '🍞', estimatedPrice: 2.8 },
      { name: 'Brötchen', amount: 6, unit: 'Stk', category: 'bakery', icon: '🥖', estimatedPrice: 2.4 },
      { name: 'Marmelade', amount: 1, unit: 'Stk', category: 'pantry', icon: '🍓', estimatedPrice: 2.4 },
      { name: 'Haferflocken', amount: 500, unit: 'g', category: 'pantry', icon: '🥣', estimatedPrice: 0.9 },
      { name: 'Bananen', amount: 5, unit: 'Stk', category: 'produce', icon: '🍌', estimatedPrice: 1.6 },
      { name: 'Kaffee', amount: 1, unit: 'Pack.', category: 'pantry', icon: '☕', estimatedPrice: 5.5 },
    ],
  },
  {
    id: 'pack-household',
    name: 'Haushalt & Utensilien',
    description: 'Küche & Bad schnell auffüllen',
    emoji: '🧽',
    items: [
      { name: 'Spülmittel', amount: 1, unit: 'Stk', category: 'household', icon: '🧴', estimatedPrice: 1.5 },
      { name: 'Küchenrolle', amount: 1, unit: 'Pack.', category: 'household', icon: '🧻', estimatedPrice: 2.6 },
      { name: 'Toilettenpapier', amount: 1, unit: 'Pack.', category: 'household', icon: '🧻', estimatedPrice: 3.9 },
      { name: 'Backpapier', amount: 1, unit: 'Pack.', category: 'household', icon: '📜', estimatedPrice: 1.6 },
      { name: 'Müllbeutel', amount: 1, unit: 'Pack.', category: 'household', icon: '🗑️', estimatedPrice: 1.8 },
    ],
  },
  {
    id: 'pack-fresh-snacks',
    name: 'Frische & Snacks',
    description: 'Obst, Rohkost & Kleinigkeiten für zwischendurch',
    emoji: '🍎',
    items: [
      { name: 'Äpfel', amount: 1, unit: 'kg', category: 'produce', icon: '🍎', estimatedPrice: 2.5 },
      { name: 'Gurke', amount: 1, unit: 'Stk', category: 'produce', icon: '🥒', estimatedPrice: 0.9 },
      { name: 'Paprika', amount: 2, unit: 'Stk', category: 'produce', icon: '🫑', estimatedPrice: 1.6 },
      { name: 'Kirschtomaten', amount: 250, unit: 'g', category: 'produce', icon: '🍅', estimatedPrice: 1.9 },
      { name: 'Hummus', amount: 1, unit: 'Becher', category: 'dairy', icon: '🥣', estimatedPrice: 1.9 },
    ],
  },
]

export const WEEKDAYS_SHORT = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa']
export const PLAN_DAY_NAMES = ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag']
