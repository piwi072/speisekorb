import type { BasicBoardItem, BasicCollection, CategoryId, StoreType, SupermarketId, Unit } from '../types'

export interface CategoryMeta {
  id: CategoryId
  label: string
  shortLabel: string
  emoji: string
  defaultStore: StoreType
}

export const CATEGORIES: Record<CategoryId, CategoryMeta> = {
  produce: { id: 'produce', label: 'Obst & Gemüse', shortLabel: 'Gemüse', emoji: '🥬', defaultStore: 'supermarket' },
  bakery: { id: 'bakery', label: 'Brot & Backwaren', shortLabel: 'Backwaren', emoji: '🥖', defaultStore: 'bakery' },
  dairy: { id: 'dairy', label: 'Kühlregal & Käse', shortLabel: 'Kühlregal', emoji: '🧀', defaultStore: 'supermarket' },
  meat: { id: 'meat', label: 'Fleisch, Fisch & Veggie', shortLabel: 'Frische', emoji: '🥩', defaultStore: 'supermarket' },
  pantry: { id: 'pantry', label: 'Nudeln, Reis & Trockenvorrat', shortLabel: 'Vorrat', emoji: '🍝', defaultStore: 'supermarket' },
  canned: { id: 'canned', label: 'Konserven & Gläser', shortLabel: 'Konserven', emoji: '🥫', defaultStore: 'supermarket' },
  spices: { id: 'spices', label: 'Gewürze, Öle & Saucen', shortLabel: 'Gewürze', emoji: '🫒', defaultStore: 'supermarket' },
  frozen: { id: 'frozen', label: 'Tiefkühl', shortLabel: 'Tiefkühl', emoji: '❄️', defaultStore: 'supermarket' },
  drinks: { id: 'drinks', label: 'Getränke', shortLabel: 'Getränke', emoji: '🧃', defaultStore: 'supermarket' },
  household: { id: 'household', label: 'Haushalt & Utensilien', shortLabel: 'Haushalt', emoji: '🧽', defaultStore: 'drogerie' },
}

export const STORE_LABELS: Record<StoreType, { label: string; emoji: string }> = {
  supermarket: { label: 'Supermarkt', emoji: '🛒' },
  drogerie: { label: 'Drogerie / dm', emoji: '🧴' },
  bakery: { label: 'Bäcker', emoji: '🥐' },
}

export interface SupermarketMeta {
  id: SupermarketId
  label: string
  aisleOrder: CategoryId[]
}

export const SUPERMARKETS: Record<SupermarketId, SupermarketMeta> = {
  standard: {
    id: 'standard',
    label: 'Standard',
    aisleOrder: ['produce', 'bakery', 'dairy', 'meat', 'pantry', 'canned', 'spices', 'frozen', 'drinks', 'household'],
  },
  rewe: {
    id: 'rewe',
    label: 'REWE',
    aisleOrder: ['produce', 'bakery', 'meat', 'dairy', 'pantry', 'canned', 'spices', 'drinks', 'frozen', 'household'],
  },
  edeka: {
    id: 'edeka',
    label: 'EDEKA',
    aisleOrder: ['produce', 'bakery', 'dairy', 'meat', 'spices', 'pantry', 'canned', 'drinks', 'frozen', 'household'],
  },
  aldi: {
    id: 'aldi',
    label: 'ALDI',
    aisleOrder: ['bakery', 'produce', 'pantry', 'canned', 'spices', 'dairy', 'meat', 'frozen', 'drinks', 'household'],
  },
  lidl: {
    id: 'lidl',
    label: 'Lidl',
    aisleOrder: ['bakery', 'produce', 'meat', 'dairy', 'pantry', 'canned', 'spices', 'frozen', 'household', 'drinks'],
  },
  dm: {
    id: 'dm',
    label: 'dm / Drogerie',
    aisleOrder: ['household', 'drinks', 'pantry', 'spices', 'canned', 'bakery', 'dairy', 'produce', 'meat', 'frozen'],
  },
  custom: {
    id: 'custom',
    label: 'Eigene Sortierung',
    aisleOrder: ['produce', 'bakery', 'dairy', 'meat', 'pantry', 'canned', 'spices', 'frozen', 'drinks', 'household'],
  },
}

export interface PackageSpec {
  size: number // e.g., 250 (g) for 1 Pack. Butter
  baseUnit: 'g' | 'ml' | 'Stk'
  packUnit: Unit // e.g., 'Pack.' | 'Becher' | 'Dose' | 'l'
  pantryCoversUpTo?: number // If already in fridge/pantry, small recipe amounts <= this need NO purchase!
}

export interface CatalogItem {
  name: string
  category: CategoryId
  store?: StoreType
  icon: string
  defaultUnit?: Unit
  defaultAmount?: number
  pack?: PackageSpec
  keywords?: string[]
  isProtein?: boolean
  isFresh?: boolean // Shown in Kühlschrank quick-picker
  fridgeGroup?: 'gemuese' | 'obst' | 'kuehlung' | 'protein'
  longLasting?: boolean // Spices, oils, baking powder, sugar -> learned & assumed stocked until marked empty
}

export const GROCERY_CATALOG: CatalogItem[] = [
  // Obst & Gemüse
  { name: 'Tomaten', category: 'produce', icon: '🍅', defaultUnit: 'g', defaultAmount: 500, isFresh: true, fridgeGroup: 'gemuese' },
  { name: 'Kirschtomaten', category: 'produce', icon: '🍅', defaultUnit: 'g', defaultAmount: 250, pack: { size: 250, baseUnit: 'g', packUnit: 'Pack.' }, isFresh: true, fridgeGroup: 'gemuese' },
  { name: 'Gurke', category: 'produce', icon: '🥒', defaultUnit: 'Stk', defaultAmount: 1, isFresh: true, fridgeGroup: 'gemuese' },
  { name: 'Paprika', category: 'produce', icon: '🫑', defaultUnit: 'Stk', defaultAmount: 2, isFresh: true, fridgeGroup: 'gemuese' },
  { name: 'Zwiebeln', category: 'produce', icon: '🧅', defaultUnit: 'Stk', defaultAmount: 3, isFresh: true, fridgeGroup: 'gemuese' },
  { name: 'Rote Zwiebeln', category: 'produce', icon: '🧅', defaultUnit: 'Stk', defaultAmount: 2, isFresh: true, fridgeGroup: 'gemuese' },
  { name: 'Frühlingszwiebeln', category: 'produce', icon: '🧅', defaultUnit: 'Bund', defaultAmount: 1, isFresh: true, fridgeGroup: 'gemuese' },
  { name: 'Knoblauch', category: 'produce', icon: '🧄', defaultUnit: 'Stk', defaultAmount: 1, isFresh: true, fridgeGroup: 'gemuese' },
  { name: 'Kartoffeln', category: 'produce', icon: '🥔', defaultUnit: 'kg', defaultAmount: 1.5, pack: { size: 1500, baseUnit: 'g', packUnit: 'Pack.' }, isFresh: true, fridgeGroup: 'gemuese' },
  { name: 'Möhren', category: 'produce', icon: '🥕', defaultUnit: 'g', defaultAmount: 500, keywords: ['karotten'], isFresh: true, fridgeGroup: 'gemuese' },
  { name: 'Brokkoli', category: 'produce', icon: '🥦', defaultUnit: 'Stk', defaultAmount: 1, isFresh: true, fridgeGroup: 'gemuese' },
  { name: 'Zucchini', category: 'produce', icon: '🥒', defaultUnit: 'Stk', defaultAmount: 2, isFresh: true, fridgeGroup: 'gemuese' },
  { name: 'Champignons', category: 'produce', icon: '🍄', defaultUnit: 'g', defaultAmount: 250, pack: { size: 250, baseUnit: 'g', packUnit: 'Pack.' }, keywords: ['pilze'], isFresh: true, fridgeGroup: 'gemuese' },
  { name: 'Babyspinat', category: 'produce', icon: '🥬', defaultUnit: 'g', defaultAmount: 200, pack: { size: 200, baseUnit: 'g', packUnit: 'Pack.' }, keywords: ['spinat'], isFresh: true, fridgeGroup: 'gemuese' },
  { name: 'Salat', category: 'produce', icon: '🥗', defaultUnit: 'Stk', defaultAmount: 1, keywords: ['eisbergsalat', 'kopfsalat', 'feldsalat', 'rucola'], isFresh: true, fridgeGroup: 'gemuese' },
  { name: 'Lauch', category: 'produce', icon: '🥬', defaultUnit: 'Stk', defaultAmount: 1, keywords: ['porree'], isFresh: true, fridgeGroup: 'gemuese' },
  { name: 'Avocado', category: 'produce', icon: '🥑', defaultUnit: 'Stk', defaultAmount: 2, isFresh: true, fridgeGroup: 'obst' },
  { name: 'Zitrone', category: 'produce', icon: '🍋', defaultUnit: 'Stk', defaultAmount: 1, isFresh: true, fridgeGroup: 'obst' },
  { name: 'Limette', category: 'produce', icon: '🍋', defaultUnit: 'Stk', defaultAmount: 1, isFresh: true, fridgeGroup: 'obst' },
  { name: 'Ingwer', category: 'produce', icon: '🫚', defaultUnit: 'Stk', defaultAmount: 1, isFresh: true, fridgeGroup: 'gemuese' },
  { name: 'Äpfel', category: 'produce', icon: '🍎', defaultUnit: 'kg', defaultAmount: 1, isFresh: true, fridgeGroup: 'obst' },
  { name: 'Bananen', category: 'produce', icon: '🍌', defaultUnit: 'Stk', defaultAmount: 5, isFresh: true, fridgeGroup: 'obst' },
  { name: 'Beeren', category: 'produce', icon: '🫐', defaultUnit: 'g', defaultAmount: 250, keywords: ['blaubeeren', 'himbeeren', 'erdbeeren'], isFresh: true, fridgeGroup: 'obst' },
  { name: 'Trauben', category: 'produce', icon: '🍇', defaultUnit: 'g', defaultAmount: 500, isFresh: true, fridgeGroup: 'obst' },
  { name: 'Basilikum', category: 'produce', icon: '🌿', defaultUnit: 'Bund', defaultAmount: 1, isFresh: true, fridgeGroup: 'gemuese' },
  { name: 'Petersilie', category: 'produce', icon: '🌿', defaultUnit: 'Bund', defaultAmount: 1, isFresh: true, fridgeGroup: 'gemuese' },
  { name: 'Schnittlauch', category: 'produce', icon: '🌿', defaultUnit: 'Bund', defaultAmount: 1, isFresh: true, fridgeGroup: 'gemuese' },
  { name: 'Rosmarin', category: 'produce', icon: '🌿', defaultUnit: 'Bund', defaultAmount: 1 },

  // Brot & Backwaren
  { name: 'Brot', category: 'bakery', store: 'bakery', icon: '🍞', defaultUnit: 'Stk', defaultAmount: 1, keywords: ['vollkornbrot', 'mischbrot'] },
  { name: 'Toastbrot', category: 'bakery', store: 'supermarket', icon: '🍞', defaultUnit: 'Pack.', defaultAmount: 1 },
  { name: 'Brötchen', category: 'bakery', store: 'bakery', icon: '🥖', defaultUnit: 'Stk', defaultAmount: 6 },
  { name: 'Baguette', category: 'bakery', store: 'bakery', icon: '🥖', defaultUnit: 'Stk', defaultAmount: 1 },
  { name: 'Fladenbrot', category: 'bakery', store: 'bakery', icon: '🫓', defaultUnit: 'Stk', defaultAmount: 1, keywords: ['naan'] },
  { name: 'Tortilla-Wraps', category: 'bakery', store: 'supermarket', icon: '🌯', defaultUnit: 'Pack.', defaultAmount: 1, keywords: ['wraps'] },
  { name: 'Burger-Buns', category: 'bakery', store: 'supermarket', icon: '🍔', defaultUnit: 'Pack.', defaultAmount: 1 },

  // Kühlregal & Käse (mit echten Supermarkt-Packungsgrößen!)
  {
    name: 'Butter',
    category: 'dairy',
    icon: '🧈',
    defaultUnit: 'Pack.',
    defaultAmount: 1,
    pack: { size: 250, baseUnit: 'g', packUnit: 'Pack.', pantryCoversUpTo: 125 },
    isFresh: true,
    fridgeGroup: 'kuehlung',
  },
  {
    name: 'Frischkäse',
    category: 'dairy',
    icon: '🧀',
    defaultUnit: 'Becher',
    defaultAmount: 1,
    pack: { size: 200, baseUnit: 'g', packUnit: 'Becher', pantryCoversUpTo: 100 },
    isFresh: true,
    fridgeGroup: 'kuehlung',
  },
  {
    name: 'Milch',
    category: 'dairy',
    icon: '🥛',
    defaultUnit: 'l',
    defaultAmount: 1,
    pack: { size: 1000, baseUnit: 'ml', packUnit: 'l', pantryCoversUpTo: 300 },
    keywords: ['hafermilch'],
    isFresh: true,
    fridgeGroup: 'kuehlung',
  },
  {
    name: 'Eier',
    category: 'dairy',
    icon: '🥚',
    defaultUnit: 'Pack.',
    defaultAmount: 1,
    pack: { size: 6, baseUnit: 'Stk', packUnit: 'Pack.', pantryCoversUpTo: 4 },
    isProtein: true,
    isFresh: true,
    fridgeGroup: 'protein',
  },
  {
    name: 'Gouda',
    category: 'dairy',
    icon: '🧀',
    defaultUnit: 'Pack.',
    defaultAmount: 1,
    pack: { size: 200, baseUnit: 'g', packUnit: 'Pack.', pantryCoversUpTo: 100 },
    keywords: ['käse', 'scheibenkäse'],
    isFresh: true,
    fridgeGroup: 'kuehlung',
  },
  {
    name: 'Reibekäse',
    category: 'dairy',
    icon: '🧀',
    defaultUnit: 'Pack.',
    defaultAmount: 1,
    pack: { size: 200, baseUnit: 'g', packUnit: 'Pack.', pantryCoversUpTo: 80 },
    keywords: ['emmentaler', 'bergkäse', 'cheddar'],
    isFresh: true,
    fridgeGroup: 'kuehlung',
  },
  {
    name: 'Parmesan',
    category: 'dairy',
    icon: '🧀',
    defaultUnit: 'Pack.',
    defaultAmount: 1,
    pack: { size: 150, baseUnit: 'g', packUnit: 'Pack.', pantryCoversUpTo: 100 },
    isFresh: true,
    fridgeGroup: 'kuehlung',
  },
  {
    name: 'Feta',
    category: 'dairy',
    icon: '🧀',
    defaultUnit: 'Pack.',
    defaultAmount: 1,
    pack: { size: 200, baseUnit: 'g', packUnit: 'Pack.' },
    keywords: ['hirtenkäse'],
    isProtein: true,
    isFresh: true,
    fridgeGroup: 'kuehlung',
  },
  {
    name: 'Mozzarella',
    category: 'dairy',
    icon: '🧀',
    defaultUnit: 'Pack.',
    defaultAmount: 1,
    pack: { size: 125, baseUnit: 'g', packUnit: 'Pack.' },
    isProtein: true,
    isFresh: true,
    fridgeGroup: 'kuehlung',
  },
  {
    name: 'Sahne',
    category: 'dairy',
    icon: '🥛',
    defaultUnit: 'Becher',
    defaultAmount: 1,
    pack: { size: 200, baseUnit: 'ml', packUnit: 'Becher' },
    keywords: ['schlagsahne', 'kochsahne'],
    isFresh: true,
    fridgeGroup: 'kuehlung',
  },
  {
    name: 'Crème fraîche',
    category: 'dairy',
    icon: '🥣',
    defaultUnit: 'Becher',
    defaultAmount: 1,
    pack: { size: 200, baseUnit: 'g', packUnit: 'Becher' },
    keywords: ['schmand'],
    isFresh: true,
    fridgeGroup: 'kuehlung',
  },
  {
    name: 'Joghurt',
    category: 'dairy',
    icon: '🥣',
    defaultUnit: 'Becher',
    defaultAmount: 1,
    pack: { size: 500, baseUnit: 'g', packUnit: 'Becher', pantryCoversUpTo: 200 },
    keywords: ['naturjoghurt'],
    isFresh: true,
    fridgeGroup: 'kuehlung',
  },
  {
    name: 'Quark / Skyr',
    category: 'dairy',
    icon: '🥣',
    defaultUnit: 'Becher',
    defaultAmount: 1,
    pack: { size: 500, baseUnit: 'g', packUnit: 'Becher', pantryCoversUpTo: 200 },
    keywords: ['quark', 'skyr', 'magerquark'],
    isProtein: true,
    isFresh: true,
    fridgeGroup: 'protein',
  },
  { name: 'Flammkuchenteig', category: 'dairy', icon: '🫓', defaultUnit: 'Pack.', defaultAmount: 1 },
  { name: 'Spätzle (frisch)', category: 'dairy', icon: '🍝', defaultUnit: 'Pack.', defaultAmount: 1, pack: { size: 500, baseUnit: 'g', packUnit: 'Pack.' } },
  { name: 'Gnocchi', category: 'dairy', icon: '🥟', defaultUnit: 'Pack.', defaultAmount: 1, pack: { size: 500, baseUnit: 'g', packUnit: 'Pack.' } },
  { name: 'Maultaschen', category: 'dairy', icon: '🥟', defaultUnit: 'Pack.', defaultAmount: 1, isFresh: true, fridgeGroup: 'kuehlung' },
  { name: 'Hummus', category: 'dairy', icon: '🥣', defaultUnit: 'Becher', defaultAmount: 1, isFresh: true, fridgeGroup: 'kuehlung' },

  // Fleisch, Fisch & Proteine
  { name: 'Hackfleisch', category: 'meat', icon: '🥩', defaultUnit: 'g', defaultAmount: 500, pack: { size: 500, baseUnit: 'g', packUnit: 'Pack.' }, keywords: ['rinderhack', 'veggie hack'], isProtein: true, isFresh: true, fridgeGroup: 'protein' },
  { name: 'Hähnchenbrust', category: 'meat', icon: '🍗', defaultUnit: 'g', defaultAmount: 400, pack: { size: 400, baseUnit: 'g', packUnit: 'Pack.' }, keywords: ['hähnchen', 'pute', 'geflügel'], isProtein: true, isFresh: true, fridgeGroup: 'protein' },
  { name: 'Lachsfilet', category: 'meat', icon: '🐟', defaultUnit: 'g', defaultAmount: 250, pack: { size: 250, baseUnit: 'g', packUnit: 'Pack.' }, keywords: ['lachs', 'fisch'], isProtein: true, isFresh: true, fridgeGroup: 'protein' },
  { name: 'Aufschnitt / Wurst', category: 'meat', icon: '🥓', defaultUnit: 'Pack.', defaultAmount: 1, keywords: ['salami', 'schinken', 'wurst'], isFresh: true, fridgeGroup: 'protein' },
  { name: 'Schinkenwürfel', category: 'meat', icon: '🥓', defaultUnit: 'Pack.', defaultAmount: 1, pack: { size: 125, baseUnit: 'g', packUnit: 'Pack.' }, keywords: ['speck'] },
  { name: 'Wiener Würstchen', category: 'meat', icon: '🌭', defaultUnit: 'Pack.', defaultAmount: 1, keywords: ['würstchen'] },
  { name: 'Schnitzel', category: 'meat', icon: '🥩', defaultUnit: 'Stk', defaultAmount: 4, isProtein: true },
  { name: 'Tofu', category: 'meat', icon: '⬜', defaultUnit: 'Pack.', defaultAmount: 1, pack: { size: 200, baseUnit: 'g', packUnit: 'Pack.' }, isProtein: true, isFresh: true, fridgeGroup: 'protein' },

  // Trockenvorrat (Schublade)
  { name: 'Spaghetti', category: 'pantry', icon: '🍝', defaultUnit: 'Pack.', defaultAmount: 1, pack: { size: 500, baseUnit: 'g', packUnit: 'Pack.' }, keywords: ['nudeln', 'pasta'] },
  { name: 'Penne / Nudeln', category: 'pantry', icon: '🍝', defaultUnit: 'Pack.', defaultAmount: 1, pack: { size: 500, baseUnit: 'g', packUnit: 'Pack.' } },
  { name: 'Lasagneplatten', category: 'pantry', icon: '🍝', defaultUnit: 'Pack.', defaultAmount: 1 },
  { name: 'Reis', category: 'pantry', icon: '🍚', defaultUnit: 'Pack.', defaultAmount: 1, pack: { size: 500, baseUnit: 'g', packUnit: 'Pack.' }, keywords: ['basmatireis', 'jasminreis'] },
  { name: 'Milchreis', category: 'pantry', icon: '🍚', defaultUnit: 'Pack.', defaultAmount: 1, pack: { size: 500, baseUnit: 'g', packUnit: 'Pack.' } },
  { name: 'Rote Linsen', category: 'pantry', icon: '🫘', defaultUnit: 'Pack.', defaultAmount: 1, pack: { size: 500, baseUnit: 'g', packUnit: 'Pack.' }, isProtein: true },
  { name: 'Mehl', category: 'pantry', icon: '🌾', defaultUnit: 'Pack.', defaultAmount: 1, pack: { size: 1000, baseUnit: 'g', packUnit: 'Pack.', pantryCoversUpTo: 500 } },
  { name: 'Zucker', category: 'pantry', icon: '🍬', defaultUnit: 'Pack.', defaultAmount: 1, pack: { size: 1000, baseUnit: 'g', packUnit: 'Pack.', pantryCoversUpTo: 300 }, longLasting: true },
  { name: 'Backpulver', category: 'pantry', icon: '🧁', defaultUnit: 'Pack.', defaultAmount: 1, longLasting: true },
  { name: 'Haferflocken', category: 'pantry', icon: '🥣', defaultUnit: 'Pack.', defaultAmount: 1, pack: { size: 500, baseUnit: 'g', packUnit: 'Pack.', pantryCoversUpTo: 300 } },
  { name: 'Paniermehl', category: 'pantry', icon: '🍞', defaultUnit: 'Pack.', defaultAmount: 1, keywords: ['semmelbrösel'] },
  { name: 'Pinienkerne', category: 'pantry', icon: '🌰', defaultUnit: 'Pack.', defaultAmount: 1 },
  { name: 'Nüsse / Kerne', category: 'pantry', icon: '🥜', defaultUnit: 'Pack.', defaultAmount: 1, isProtein: true },
  { name: 'Marmelade', category: 'pantry', icon: '🍓', defaultUnit: 'Stk', defaultAmount: 1 },
  { name: 'Honig', category: 'pantry', icon: '🍯', defaultUnit: 'Stk', defaultAmount: 1, longLasting: true },
  { name: 'Kaffee', category: 'pantry', icon: '☕', defaultUnit: 'Pack.', defaultAmount: 1 },

  // Konserven & Gläser
  { name: 'Gehackte Tomaten', category: 'canned', icon: '🥫', defaultUnit: 'Dose', defaultAmount: 1, keywords: ['passierte tomaten', 'dosentomaten'] },
  { name: 'Tomatenmark', category: 'canned', icon: '🍅', defaultUnit: 'Stk', defaultAmount: 1 },
  { name: 'Kokosmilch', category: 'canned', icon: '🥥', defaultUnit: 'Dose', defaultAmount: 1 },
  { name: 'Kidneybohnen', category: 'canned', icon: '🫘', defaultUnit: 'Dose', defaultAmount: 1, isProtein: true },
  { name: 'Kichererbsen', category: 'canned', icon: '🫘', defaultUnit: 'Dose', defaultAmount: 1, isProtein: true },
  { name: 'Thunfisch (Dose)', category: 'canned', icon: '🐟', defaultUnit: 'Dose', defaultAmount: 1, isProtein: true, keywords: ['thunfisch'] },
  { name: 'Mais', category: 'canned', icon: '🌽', defaultUnit: 'Dose', defaultAmount: 1 },
  { name: 'Oliven', category: 'canned', icon: '🫒', defaultUnit: 'Stk', defaultAmount: 1 },
  { name: 'Pesto', category: 'canned', icon: '🫙', defaultUnit: 'Stk', defaultAmount: 1 },
  { name: 'Apfelmus', category: 'canned', icon: '🍏', defaultUnit: 'Stk', defaultAmount: 1 },
  { name: 'Gewürzgurken', category: 'canned', icon: '🥒', defaultUnit: 'Stk', defaultAmount: 1 },

  // Gewürze, Öle & Saucen (langlebig -> lernen automatisch mit & werden nie doppelt gekauft!)
  { name: 'Olivenöl', category: 'spices', icon: '🫒', defaultUnit: 'Stk', defaultAmount: 1, longLasting: true },
  { name: 'Rapsöl / Bratöl', category: 'spices', icon: '🧴', defaultUnit: 'Stk', defaultAmount: 1, keywords: ['sonnenblumenöl', 'öl'], longLasting: true },
  { name: 'Sojasauce', category: 'spices', icon: '🥢', defaultUnit: 'Stk', defaultAmount: 1, longLasting: true },
  { name: 'Gemüsebrühe', category: 'spices', icon: '🧂', defaultUnit: 'Stk', defaultAmount: 1, keywords: ['brühe'], longLasting: true },
  { name: 'Currypaste / Currypulver', category: 'spices', icon: '🌶️', defaultUnit: 'Stk', defaultAmount: 1, keywords: ['curry'], longLasting: true },
  { name: 'Salz', category: 'spices', icon: '🧂', defaultUnit: 'Pack.', defaultAmount: 1, longLasting: true },
  { name: 'Pfeffer', category: 'spices', icon: '🧂', defaultUnit: 'Stk', defaultAmount: 1, longLasting: true },
  { name: 'Paprikapulver', category: 'spices', icon: '🌶️', defaultUnit: 'Stk', defaultAmount: 1, longLasting: true },
  { name: 'Oregano', category: 'spices', icon: '🌿', defaultUnit: 'Stk', defaultAmount: 1, longLasting: true },
  { name: 'Basilikum (getrocknet)', category: 'spices', icon: '🌿', defaultUnit: 'Stk', defaultAmount: 1, keywords: ['getrocknetes basilikum', 'basilikum getrocknet'], longLasting: true },
  { name: 'Thymian', category: 'spices', icon: '🌿', defaultUnit: 'Stk', defaultAmount: 1, longLasting: true },
  { name: 'Kreuzkümmel', category: 'spices', icon: '🧂', defaultUnit: 'Stk', defaultAmount: 1, longLasting: true },
  { name: 'Chiliflocken', category: 'spices', icon: '🌶️', defaultUnit: 'Stk', defaultAmount: 1, keywords: ['chili'], longLasting: true },
  { name: 'Knoblauchpulver', category: 'spices', icon: '🧄', defaultUnit: 'Stk', defaultAmount: 1, longLasting: true },
  { name: 'Muskat', category: 'spices', icon: '🌰', defaultUnit: 'Stk', defaultAmount: 1, longLasting: true },
  { name: 'Zimt', category: 'spices', icon: '🤎', defaultUnit: 'Stk', defaultAmount: 1, longLasting: true },
  { name: 'Ketchup / Burgersauce', category: 'spices', icon: '🍅', defaultUnit: 'Stk', defaultAmount: 1, longLasting: true },
  { name: 'Essig', category: 'spices', icon: '🍾', defaultUnit: 'Stk', defaultAmount: 1, longLasting: true },

  // Tiefkühl
  { name: 'TK-Erbsen', category: 'frozen', icon: '🫛', defaultUnit: 'Pack.', defaultAmount: 1, keywords: ['erbsen'] },
  { name: 'TK-Beeren', category: 'frozen', icon: '🫐', defaultUnit: 'Pack.', defaultAmount: 1 },
  { name: 'TK-Spinat', category: 'frozen', icon: '🥬', defaultUnit: 'Pack.', defaultAmount: 1 },

  // Getränke
  { name: 'Mineralwasser', category: 'drinks', icon: '💧', defaultUnit: 'Pack.', defaultAmount: 1, keywords: ['wasser'] },
  { name: 'Apfelsaft / Schorle', category: 'drinks', icon: '🧃', defaultUnit: 'l', defaultAmount: 1 },
  { name: 'Orangensaft', category: 'drinks', icon: '🍊', defaultUnit: 'l', defaultAmount: 1 },
  { name: 'Tee', category: 'drinks', icon: '🫖', defaultUnit: 'Pack.', defaultAmount: 1 },

  // Haushalt & Utensilien (Drogerie / dm)
  { name: 'Spülmittel', category: 'household', store: 'drogerie', icon: '🧴', defaultUnit: 'Stk', defaultAmount: 1, keywords: ['spüli'] },
  { name: 'Spülmaschinen-Tabs', category: 'household', store: 'drogerie', icon: '🫧', defaultUnit: 'Pack.', defaultAmount: 1, keywords: ['tabs'] },
  { name: 'Küchenrolle', category: 'household', store: 'supermarket', icon: '🧻', defaultUnit: 'Pack.', defaultAmount: 1 },
  { name: 'Toilettenpapier', category: 'household', store: 'drogerie', icon: '🧻', defaultUnit: 'Pack.', defaultAmount: 1, keywords: ['klopapier'] },
  { name: 'Müllbeutel', category: 'household', store: 'drogerie', icon: '🗑️', defaultUnit: 'Pack.', defaultAmount: 1 },
  { name: 'Backpapier', category: 'household', store: 'drogerie', icon: '📜', defaultUnit: 'Pack.', defaultAmount: 1 },
  { name: 'Frischhaltefolie', category: 'household', store: 'drogerie', icon: '🎞️', defaultUnit: 'Stk', defaultAmount: 1 },
  { name: 'Schwämme', category: 'household', store: 'drogerie', icon: '🧽', defaultUnit: 'Pack.', defaultAmount: 1 },
  { name: 'Waschmittel', category: 'household', store: 'drogerie', icon: '🧺', defaultUnit: 'Stk', defaultAmount: 1 },
  { name: 'Handseife', category: 'household', store: 'drogerie', icon: '🧼', defaultUnit: 'Stk', defaultAmount: 1, keywords: ['seife'] },
  { name: 'Zahnpasta', category: 'household', store: 'drogerie', icon: '🪥', defaultUnit: 'Stk', defaultAmount: 1 },
  { name: 'Taschentücher', category: 'household', store: 'drogerie', icon: '🤧', defaultUnit: 'Pack.', defaultAmount: 1 },
]

/**
 * Lernendes Gewürz- & Dauer-Basis-Regal (nur wirklich langlebige Basics — Nudeln & Reis kommen normal auf die Liste!)
 */
export const DRY_DRAWER_STAPLES: Array<{ name: string; icon: string; group: 'gewuerze' | 'oele' | 'backen' }> = [
  { name: 'Salz', icon: '🧂', group: 'gewuerze' },
  { name: 'Pfeffer', icon: '🧂', group: 'gewuerze' },
  { name: 'Paprikapulver', icon: '🌶️', group: 'gewuerze' },
  { name: 'Oregano', icon: '🌿', group: 'gewuerze' },
  { name: 'Basilikum (getrocknet)', icon: '🌿', group: 'gewuerze' },
  { name: 'Thymian', icon: '🌿', group: 'gewuerze' },
  { name: 'Kreuzkümmel', icon: '🧂', group: 'gewuerze' },
  { name: 'Chiliflocken', icon: '🌶️', group: 'gewuerze' },
  { name: 'Knoblauchpulver', icon: '🧄', group: 'gewuerze' },
  { name: 'Muskat', icon: '🌰', group: 'gewuerze' },
  { name: 'Zimt', icon: '🤎', group: 'gewuerze' },
  { name: 'Currypaste / Currypulver', icon: '🌶️', group: 'gewuerze' },
  { name: 'Olivenöl', icon: '🫒', group: 'oele' },
  { name: 'Rapsöl / Bratöl', icon: '🧴', group: 'oele' },
  { name: 'Essig', icon: '🍾', group: 'oele' },
  { name: 'Sojasauce', icon: '🥢', group: 'oele' },
  { name: 'Gemüsebrühe', icon: '🧂', group: 'oele' },
  { name: 'Ketchup / Burgersauce', icon: '🍅', group: 'oele' },
  { name: 'Zucker', icon: '🍬', group: 'backen' },
  { name: 'Backpulver', icon: '🧁', group: 'backen' },
  { name: 'Honig', icon: '🍯', group: 'backen' },
]

/**
 * Bring!-typisches Schnell-Brett für Alltags-Basics (Frühstück, Abendbrot, Haushalt — isoliert von Rezepten)
 */
export const WEEKLY_BASICS_BOARD: BasicBoardItem[] = [
  { id: 'basic-butter', name: 'Butter', amount: 1, unit: 'Pack.', category: 'dairy', store: 'supermarket', icon: '🧈' },
  { id: 'basic-frischkaese', name: 'Frischkäse', amount: 1, unit: 'Becher', category: 'dairy', store: 'supermarket', icon: '🧀' },
  { id: 'basic-gouda', name: 'Gouda', amount: 1, unit: 'Pack.', category: 'dairy', store: 'supermarket', icon: '🧀' },
  { id: 'basic-wurst', name: 'Aufschnitt / Wurst', amount: 1, unit: 'Pack.', category: 'meat', store: 'supermarket', icon: '🥓' },
  { id: 'basic-milch', name: 'Milch', amount: 1, unit: 'l', category: 'dairy', store: 'supermarket', icon: '🥛' },
  { id: 'basic-eier', name: 'Eier', amount: 1, unit: 'Pack.', category: 'dairy', store: 'supermarket', icon: '🥚' },
  { id: 'basic-brot', name: 'Brot', amount: 1, unit: 'Stk', category: 'bakery', store: 'bakery', icon: '🍞' },
  { id: 'basic-broetchen', name: 'Brötchen', amount: 6, unit: 'Stk', category: 'bakery', store: 'bakery', icon: '🥖' },
  { id: 'basic-joghurt', name: 'Joghurt', amount: 1, unit: 'Becher', category: 'dairy', store: 'supermarket', icon: '🥣' },
  { id: 'basic-quark', name: 'Quark / Skyr', amount: 1, unit: 'Becher', category: 'dairy', store: 'supermarket', icon: '🥣' },
  { id: 'basic-aepfel', name: 'Äpfel', amount: 1, unit: 'kg', category: 'produce', store: 'supermarket', icon: '🍎' },
  { id: 'basic-bananen', name: 'Bananen', amount: 5, unit: 'Stk', category: 'produce', store: 'supermarket', icon: '🍌' },
  { id: 'basic-gurke', name: 'Gurke', amount: 1, unit: 'Stk', category: 'produce', store: 'supermarket', icon: '🥒' },
  { id: 'basic-tomaten', name: 'Tomaten', amount: 500, unit: 'g', category: 'produce', store: 'supermarket', icon: '🍅' },
  { id: 'basic-spueli', name: 'Spülmittel', amount: 1, unit: 'Stk', category: 'household', store: 'drogerie', icon: '🧴' },
  { id: 'basic-kuechenrolle', name: 'Küchenrolle', amount: 1, unit: 'Pack.', category: 'household', store: 'supermarket', icon: '🧻' },
  { id: 'basic-klopapier', name: 'Toilettenpapier', amount: 1, unit: 'Pack.', category: 'household', store: 'drogerie', icon: '🧻' },
  { id: 'basic-backpapier', name: 'Backpapier', amount: 1, unit: 'Pack.', category: 'household', store: 'drogerie', icon: '📜' },
]

export const DEFAULT_BASIC_COLLECTIONS: BasicCollection[] = [
  {
    id: 'col-breakfast-dinner',
    name: 'Frühstück & Abendbrot',
    description: 'Brotzeit & Kühlschrank-Alltag ohne Rezepte',
    emoji: '🧈',
    items: [
      { name: 'Butter', amount: 1, unit: 'Pack.', category: 'dairy', store: 'supermarket', icon: '🧈' },
      { name: 'Frischkäse', amount: 1, unit: 'Becher', category: 'dairy', store: 'supermarket', icon: '🧀' },
      { name: 'Gouda', amount: 1, unit: 'Pack.', category: 'dairy', store: 'supermarket', icon: '🧀' },
      { name: 'Aufschnitt / Wurst', amount: 1, unit: 'Pack.', category: 'meat', store: 'supermarket', icon: '🥓' },
      { name: 'Brot', amount: 1, unit: 'Stk', category: 'bakery', store: 'bakery', icon: '🍞' },
      { name: 'Milch', amount: 1, unit: 'l', category: 'dairy', store: 'supermarket', icon: '🥛' },
      { name: 'Eier', amount: 1, unit: 'Pack.', category: 'dairy', store: 'supermarket', icon: '🥚' },
    ],
  },
  {
    id: 'col-household',
    name: 'Haushalt & Drogerie',
    description: 'Küche & Bad mit einem Tipp auffüllen',
    emoji: '🧽',
    items: [
      { name: 'Spülmittel', amount: 1, unit: 'Stk', category: 'household', store: 'drogerie', icon: '🧴' },
      { name: 'Küchenrolle', amount: 1, unit: 'Pack.', category: 'household', store: 'supermarket', icon: '🧻' },
      { name: 'Toilettenpapier', amount: 1, unit: 'Pack.', category: 'household', store: 'drogerie', icon: '🧻' },
      { name: 'Backpapier', amount: 1, unit: 'Pack.', category: 'household', store: 'drogerie', icon: '📜' },
      { name: 'Müllbeutel', amount: 1, unit: 'Pack.', category: 'household', store: 'drogerie', icon: '🗑️' },
    ],
  },
  {
    id: 'col-sport-protein',
    name: 'Sport & Protein-Basics',
    description: 'Schnelle Eiweiß-Vorräte für den Kühlschrank',
    emoji: '💪',
    items: [
      { name: 'Quark / Skyr', amount: 2, unit: 'Becher', category: 'dairy', store: 'supermarket', icon: '🥣' },
      { name: 'Eier', amount: 1, unit: 'Pack.', category: 'dairy', store: 'supermarket', icon: '🥚' },
      { name: 'Hähnchenbrust', amount: 400, unit: 'g', category: 'meat', store: 'supermarket', icon: '🍗' },
      { name: 'Beeren', amount: 250, unit: 'g', category: 'produce', store: 'supermarket', icon: '🫐' },
      { name: 'Haferflocken', amount: 1, unit: 'Pack.', category: 'pantry', store: 'supermarket', icon: '🥣' },
    ],
  },
]

export const WEEKDAYS_SHORT = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa']
export const PLAN_DAY_NAMES = ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag']
