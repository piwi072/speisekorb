import { CATEGORIES } from '../data/catalog'
import type { CategoryId, StoreType, Unit } from '../types'

export interface SmartItemSuggestion {
  category: CategoryId
  store: StoreType
  icon: string
  defaultAmount: number
  defaultUnit: Unit
  matchedRule?: boolean
}

export interface ParsedQuickEntry {
  name: string
  explicitAmount?: number
  explicitUnit?: Unit
  specification?: string
}

export const QUICK_ICON_PALETTE: string[] = [
  '📦',
  '🧴',
  '✨',
  '🧼',
  '🪥',
  '🪒',
  '🧻',
  '🧽',
  '🧺',
  '🫧',
  '🍎',
  '🥬',
  '🥖',
  '🧀',
  '🥛',
  '🥚',
  '🥩',
  '🐟',
  '🍝',
  '🥣',
  '🍫',
  '🍪',
  '🍕',
  '🧊',
  '🥤',
  '☕',
  '🔋',
  '🐾',
]

const WORD_NUMBERS: Record<string, number> = {
  ein: 1,
  eine: 1,
  einen: 1,
  einmal: 1,
  zwei: 2,
  zweimal: 2,
  drei: 3,
  dreimal: 3,
  vier: 4,
  viermal: 4,
  fünf: 5,
  fuenf: 5,
  sechs: 6,
}

const UNIT_TOKEN_MAP: Array<[RegExp, Unit]> = [
  [/^(kg|kilo|kilogramm)\.?$/i, 'kg'],
  [/^(g|gr|gramm)\.?$/i, 'g'],
  [/^(ml|milliliter)\.?$/i, 'ml'],
  [/^(l|liter)\.?$/i, 'l'],
  [/^(pack\.?|packung(?:en)?|pck\.?|päckchen|pkt\.?|netz|tüte(?:n)?)$/i, 'Pack.'],
  [/^(becher|bch\.?)$/i, 'Becher'],
  [/^(dose(?:n)?)$/i, 'Dose'],
  [/^(bund|bd\.?)$/i, 'Bund'],
  [/^(stk\.?|stück|stueck|st\.?|flasche(?:n)?|rolle(?:n)?|glas|gläser|tafel(?:n)?)$/i, 'Stk'],
]

function matchUnitToken(token: string): Unit | undefined {
  const clean = token.trim()
  for (const [re, u] of UNIT_TOKEN_MAP) {
    if (re.test(clean)) return u
  }
  return undefined
}

function capitalizeGermanItem(raw: string): string {
  const trimmed = raw.trim().replace(/\s+/g, ' ')
  if (!trimmed) return ''
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1)
}

/**
 * Parses a single quick-add phrase like "einmal sprühdeo", "2x Deo", "500g Erdbeeren",
 * "1,5 l Wasser", or "Frischkäse (Kräuter)" into clean item name + optional explicit amount/unit.
 */
export function parseSingleQuickEntry(raw: string): ParsedQuickEntry | null {
  let text = raw.trim().replace(/\s+/g, ' ')
  if (!text) return null

  let specification: string | undefined
  const parenMatch = text.match(/\(([^)]+)\)\s*$/)
  if (parenMatch) {
    specification = parenMatch[1].trim()
    text = text.slice(0, parenMatch.index).trim()
  }

  // 1. Leading German word quantities ("einmal sprühdeo", "zweimal Deo", "zwei Packungen Nudeln")
  const wordMatch = text.match(
    /^(einmal|zweimal|dreimal|viermal|ein|eine|einen|zwei|drei|vier|fünf|fuenf|sechs)\s+(.+)$/i
  )
  if (wordMatch) {
    const qty = WORD_NUMBERS[wordMatch[1].toLowerCase()] ?? 1
    const rest = wordMatch[2].trim()
    const restParts = rest.split(' ')
    if (restParts.length >= 2) {
      const maybeUnit = matchUnitToken(restParts[0])
      if (maybeUnit) {
        const cleanName = capitalizeGermanItem(restParts.slice(1).join(' '))
        if (cleanName) {
          return {
            name: cleanName,
            explicitAmount: qty,
            explicitUnit: maybeUnit,
            specification,
          }
        }
      }
    }
    return {
      name: capitalizeGermanItem(rest),
      explicitAmount: qty,
      specification,
    }
  }

  // 2. Leading numeric quantity + optional unit ("2x Deo", "500g Erdbeeren", "1,5 l Cola", "2 Pack. Reis")
  const numLead = text.match(/^(\d+(?:[.,]\d+)?)\s*(?:x|×|mal\b)?\s*(.+)$/i)
  if (numLead) {
    const num = Number(numLead[1].replace(',', '.'))
    const rest = numLead[2].trim()
    if (Number.isFinite(num) && num > 0 && rest && !/^(%|er\b)/i.test(rest)) {
      // Attached unit like "500g Erdbeeren" -> rest starts with unit if "500" matched and "g Erdbeeren" is rest
      const firstSpace = rest.indexOf(' ')
      if (firstSpace > 0) {
        const firstToken = rest.slice(0, firstSpace)
        const maybeUnit = matchUnitToken(firstToken)
        if (maybeUnit) {
          const itemPart = capitalizeGermanItem(rest.slice(firstSpace + 1))
          if (itemPart) {
            return {
              name: itemPart,
              explicitAmount: num,
              explicitUnit: maybeUnit,
              specification,
            }
          }
        }
      }
      return {
        name: capitalizeGermanItem(rest),
        explicitAmount: num,
        specification,
      }
    }
  }

  // 3. Trailing numeric quantity with unit or x ("Erdbeeren 500g", "Milch 2l", "Deo 2x")
  const numTrail = text.match(/^(.+?)\s+(\d+(?:[.,]\d+)?)\s*(x|×|[a-zäöüß.]+)$/i)
  if (numTrail) {
    const num = Number(numTrail[2].replace(',', '.'))
    const unitRaw = (numTrail[3] ?? '').trim()
    const maybeUnit =
      unitRaw === 'x' || unitRaw === '×' ? undefined : matchUnitToken(unitRaw)
    if (
      Number.isFinite(num) &&
      num > 0 &&
      (maybeUnit || unitRaw === 'x' || unitRaw === '×')
    ) {
      const cleanName = capitalizeGermanItem(numTrail[1])
      if (cleanName.length >= 2) {
        return {
          name: cleanName,
          explicitAmount: num,
          explicitUnit: maybeUnit,
          specification,
        }
      }
    }
  }

  return {
    name: capitalizeGermanItem(text),
    specification,
  }
}

/**
 * Splits multi-item user input cleanly on commas ("Deo, Sprühdeo") or explicit quantified conjunctions
 * ("Deo und einmal Sprühdeo" / "Milch und 2 Brot") without breaking compound names like "Obst und Gemüse".
 */
export function parseQuickAddEntries(rawInput: string): ParsedQuickEntry[] {
  const parts = rawInput
    .split(/\s*[,;+\n]\s*|\s+und\s+(?=(?:einmal|zweimal|dreimal|viermal|\d+\s*(?:x|×|g|kg|ml|l|pack|becher|dose|stk)?\b)\s+\S)/i)
    .map((p) => p.trim())
    .filter(Boolean)

  const parsed: ParsedQuickEntry[] = []
  for (const part of parts) {
    const item = parseSingleQuickEntry(part)
    if (item && item.name) parsed.push(item)
  }
  return parsed
}

interface KeywordRule {
  pattern: RegExp
  category: CategoryId
  store?: StoreType
  icon: string
  defaultAmount: number
  defaultUnit: Unit
}

const SMART_KEYWORD_RULES: KeywordRule[] = [
  // 1. Spezifische Lebensmittel-Ausnahmen zuerst, damit Drogerie-/Getränke-/TK-Regeln sie nie verschlucken
  { pattern: /balsamico|rotweinessig|weißweinessig|apfelessig|weinessig/i, category: 'spices', store: 'supermarket', icon: '🍾', defaultAmount: 1, defaultUnit: 'Stk' },
  { pattern: /pizzateig|flammkuchenteig|blätterteig|hefeteig/i, category: 'dairy', store: 'supermarket', icon: '🫓', defaultAmount: 1, defaultUnit: 'Pack.' },
  { pattern: /pizzakäse|gratinkäse/i, category: 'dairy', store: 'supermarket', icon: '🧀', defaultAmount: 1, defaultUnit: 'Pack.' },
  { pattern: /kokosmilch/i, category: 'canned', store: 'supermarket', icon: '🥥', defaultAmount: 1, defaultUnit: 'Dose' },
  { pattern: /milchreis/i, category: 'pantry', store: 'supermarket', icon: '🍚', defaultAmount: 1, defaultUnit: 'Pack.' },
  { pattern: /weintraub/i, category: 'produce', store: 'supermarket', icon: '🍇', defaultAmount: 500, defaultUnit: 'g' },
  { pattern: /weinblätt/i, category: 'canned', store: 'supermarket', icon: '🫙', defaultAmount: 1, defaultUnit: 'Stk' },
  { pattern: /getrocknete\s*tomat|tomatenmark|passierte\s*tomat|gehackte\s*tomat|dosentomat/i, category: 'canned', store: 'supermarket', icon: '🥫', defaultAmount: 1, defaultUnit: 'Stk' },
  { pattern: /tomatensauce|tomatensoße|tomatensuppe|tomatenpesto|chilisauce|chilisoße|fischsauce|sojasauce|sojasoße|teriyaki|worcester|grillsauce/i, category: 'spices', store: 'supermarket', icon: '🥫', defaultAmount: 1, defaultUnit: 'Stk' },
  { pattern: /rinderbrühe|hühnerbrühe|gemüsebrühe|fleischbrühe|brühe|bouillon/i, category: 'spices', store: 'supermarket', icon: '🧂', defaultAmount: 1, defaultUnit: 'Stk' },
  { pattern: /fleischkäse|leberkäse/i, category: 'meat', store: 'supermarket', icon: '🥓', defaultAmount: 1, defaultUnit: 'Pack.' },
  { pattern: /erdnussbutter|mandelmus|cashewmus|kakaobutter/i, category: 'pantry', store: 'supermarket', icon: '🥜', defaultAmount: 1, defaultUnit: 'Stk' },
  { pattern: /stilltee|kräutertee|früchtetee|kamillentee|pfefferminztee|grüntee|schwarztee|(?:^|[^a-zäöüß])tee(?:$|[^a-zäöüß])/i, category: 'drinks', store: 'supermarket', icon: '🫖', defaultAmount: 1, defaultUnit: 'Pack.' },

  // 2. Drogerie, Körperpflege & Kosmetik (nach Lebensmittel-Ausnahmen, damit "Rasiergel" oder "Reiniger" sauber in Drogerie landen)
  { pattern: /sprühdeo|deospray|deo[\s-]*spray|körperspray|haarspray|raumspray|imprägnierspray|(?:^|[^a-zäöüß])spray(?:$|[^a-zäöüß])/i, category: 'household', store: 'drogerie', icon: '✨', defaultAmount: 1, defaultUnit: 'Stk' },
  { pattern: /(?:^|[^a-zäöüß])deo(?:$|[^a-zäöüß])|deodorant|deoroller|roll[\s-]*on|antitranspirant|deo[\s-]*stick/i, category: 'household', store: 'drogerie', icon: '🧴', defaultAmount: 1, defaultUnit: 'Stk' },
  { pattern: /duschgel|duschbad|dusche|shampoo|spülung|conditioner|haarkur|badezusatz|schaumbad|haaröl|haargel|haarwachs/i, category: 'household', store: 'drogerie', icon: '🧴', defaultAmount: 1, defaultUnit: 'Stk' },
  { pattern: /zahnpasta|zahncreme|mundspülung|mundwasser|haftcreme/i, category: 'household', store: 'drogerie', icon: '🪥', defaultAmount: 1, defaultUnit: 'Stk' },
  { pattern: /zahnbürst|aufsteckbürst|zahnseide|interdental/i, category: 'household', store: 'drogerie', icon: '🪥', defaultAmount: 1, defaultUnit: 'Pack.' },
  { pattern: /rasier|epilier|wachsstreifen/i, category: 'household', store: 'drogerie', icon: '🪒', defaultAmount: 1, defaultUnit: 'Pack.' },
  { pattern: /seife|waschgel|reinigungsschaum|mizellen/i, category: 'household', store: 'drogerie', icon: '🧼', defaultAmount: 1, defaultUnit: 'Stk' },
  { pattern: /bodybutter|körperbutter|creme|lotion|(?:^|[^a-zäöüß])(?:lippen|haut|fuß|hand|haar|bart|pflege)?balsam(?:$|[^a-zäöüß])|salbe|bodylotion|sonnenmilch|sonnenschutz|after[\s-]*sun|serum/i, category: 'household', store: 'drogerie', icon: '🧴', defaultAmount: 1, defaultUnit: 'Stk' },
  { pattern: /lippen|labello|mascara|wimpern|make[\s-]*up|nagellack|schmink|parfüm|parfum/i, category: 'household', store: 'drogerie', icon: '💄', defaultAmount: 1, defaultUnit: 'Stk' },
  { pattern: /watte|tampon|binden|slipeinlag|pflaster|verband|wundsalbe|wundspray|wundpflaster|desinfektion|schmerztablett|ibuprofen|paracetamol|nasenspray|hustenbonbon|kontaktlinsen/i, category: 'household', store: 'drogerie', icon: '🩹', defaultAmount: 1, defaultUnit: 'Pack.' },
  { pattern: /windel|pampers|schnuller|babynahrung|feuchttüch/i, category: 'household', store: 'drogerie', icon: '👶', defaultAmount: 1, defaultUnit: 'Pack.' },
  { pattern: /taschentüch|tempos/i, category: 'household', store: 'drogerie', icon: '🤧', defaultAmount: 1, defaultUnit: 'Pack.' },
  { pattern: /klopapier|toilettenpapier/i, category: 'household', store: 'drogerie', icon: '🧻', defaultAmount: 1, defaultUnit: 'Pack.' },
  { pattern: /küchenrolle|küchentüch|serviett/i, category: 'household', store: 'supermarket', icon: '🧻', defaultAmount: 1, defaultUnit: 'Pack.' },

  // 3. Haushalt, Putzen, Tierbedarf & Technik
  { pattern: /waschmittel|weichspüler|flecken|wäscheduft|wäsche/i, category: 'household', store: 'drogerie', icon: '🧺', defaultAmount: 1, defaultUnit: 'Stk' },
  { pattern: /spülmittel|spüli|reiniger|entkalker|scheuermilch|hygienespüler|wc[\s-]*stein|abfluss/i, category: 'household', store: 'drogerie', icon: '🫧', defaultAmount: 1, defaultUnit: 'Stk' },
  { pattern: /spülmaschin|(?:^|[^a-zäöüß])tabs(?:$|[^a-zäöüß])|klarspüler/i, category: 'household', store: 'drogerie', icon: '🫧', defaultAmount: 1, defaultUnit: 'Pack.' },
  { pattern: /schwamm|schwämme|putz|lappen|mikrofaser|bürste|besen|wischer|staubwedel/i, category: 'household', store: 'drogerie', icon: '🧽', defaultAmount: 1, defaultUnit: 'Pack.' },
  { pattern: /müllbeutel|mülltüt|abfallsack|gelber\s*sack/i, category: 'household', store: 'drogerie', icon: '🗑️', defaultAmount: 1, defaultUnit: 'Pack.' },
  { pattern: /backpapier|alufolie|frischhaltefolie|butterbrotpapier|gefrierbeutel|zip[\s-]*beutel/i, category: 'household', store: 'supermarket', icon: '📜', defaultAmount: 1, defaultUnit: 'Pack.' },
  { pattern: /batterie|akku|knopfzelle|ladekabel/i, category: 'household', store: 'supermarket', icon: '🔋', defaultAmount: 1, defaultUnit: 'Pack.' },
  { pattern: /glühbirn|led[\s-]*lampe|leuchtmittel/i, category: 'household', store: 'supermarket', icon: '💡', defaultAmount: 1, defaultUnit: 'Stk' },
  { pattern: /kerze|teelicht|duftkerze/i, category: 'household', store: 'drogerie', icon: '🕯️', defaultAmount: 1, defaultUnit: 'Pack.' },
  { pattern: /feuerzeug|streichhölz|grillkohle|anzünder/i, category: 'household', store: 'supermarket', icon: '🔥', defaultAmount: 1, defaultUnit: 'Pack.' },
  { pattern: /katzen|kater|katzenstreu/i, category: 'household', store: 'supermarket', icon: '🐱', defaultAmount: 1, defaultUnit: 'Pack.' },
  { pattern: /hunde|welpen|kauknochen|leckerli/i, category: 'household', store: 'supermarket', icon: '🐶', defaultAmount: 1, defaultUnit: 'Pack.' },
  { pattern: /vogelfutter|kleintier|(?:^|[^a-zäöüß])heu(?:$|[^a-zäöüß])|kleintierstreu/i, category: 'household', store: 'supermarket', icon: '🐾', defaultAmount: 1, defaultUnit: 'Pack.' },

  // 4. Tiefkühl
  { pattern: /(?:^|[^a-zäöüß])tk(?:$|[^a-zäöüß])|tiefkühl|fischstäbchen/i, category: 'frozen', store: 'supermarket', icon: '❄️', defaultAmount: 1, defaultUnit: 'Pack.' },
  { pattern: /pommes|kroketten|rösti|wedges/i, category: 'frozen', store: 'supermarket', icon: '🍟', defaultAmount: 1, defaultUnit: 'Pack.' },
  { pattern: /eiscreme|speiseeis|wassereis|stieleis|(?:^|[^a-zäöüß])eis(?:$|[^a-zäöüß])/i, category: 'frozen', store: 'supermarket', icon: '🍨', defaultAmount: 1, defaultUnit: 'Pack.' },
  { pattern: /tk[\s-]*pizza|(?:^|[^a-zäöüß])pizza(?:$|[^a-zäöüß])/i, category: 'frozen', store: 'supermarket', icon: '🍕', defaultAmount: 2, defaultUnit: 'Stk' },

  // 5. Getränke (mit sauberen Wortgrenzen gegen "Tomate", "Weintraube", "Stilltee")
  { pattern: /wasser|sprudel|(?:^|[^a-zäöüß])(?:medium|still(?:es)?)(?:$|[^a-zäöüß])/i, category: 'drinks', store: 'supermarket', icon: '💧', defaultAmount: 1, defaultUnit: 'Pack.' },
  { pattern: /saft|schorle|nektar|smoothie/i, category: 'drinks', store: 'supermarket', icon: '🧃', defaultAmount: 1, defaultUnit: 'l' },
  { pattern: /cola|limo|fanta|sprite|mezzo|spezi|eistee|club[\s-]*mate|(?:^|[^a-zäöüß])mate(?:$|[^a-zäöüß])|energy|red\s*bull|bitter\s*lemon|tonic/i, category: 'drinks', store: 'supermarket', icon: '🥤', defaultAmount: 1.5, defaultUnit: 'l' },
  { pattern: /bier|pils|weizen|radler|helles/i, category: 'drinks', store: 'supermarket', icon: '🍺', defaultAmount: 1, defaultUnit: 'Pack.' },
  { pattern: /(?:^|[^a-zäöüß])(?:rot|weiß|weiss|glüh)?wein(?:$|[^a-zäöüß])|rosé|sekt|prosecco|champagner|aperol|(?:^|[^a-zäöüß])gin(?:$|[^a-zäöüß])|likör/i, category: 'drinks', store: 'supermarket', icon: '🍷', defaultAmount: 1, defaultUnit: 'Stk' },

  // 6. Brot & Bäckerei
  { pattern: /brötchen|semmel|schrippe|wecken/i, category: 'bakery', store: 'bakery', icon: '🥖', defaultAmount: 6, defaultUnit: 'Stk' },
  { pattern: /brezel|laugen/i, category: 'bakery', store: 'bakery', icon: '🥨', defaultAmount: 4, defaultUnit: 'Stk' },
  { pattern: /croissant|schokobrötchen|franzbrötchen|plunder|berliner|krapfen/i, category: 'bakery', store: 'bakery', icon: '🥐', defaultAmount: 2, defaultUnit: 'Stk' },
  { pattern: /toast|sandwichscheiben|wraps|tortilla|buns|hotdog/i, category: 'bakery', store: 'supermarket', icon: '🍞', defaultAmount: 1, defaultUnit: 'Pack.' },
  { pattern: /brot|baguette|ciabatta|fladenbrot|focaccia/i, category: 'bakery', store: 'bakery', icon: '🍞', defaultAmount: 1, defaultUnit: 'Stk' },
  { pattern: /kuchen|(?:^|[^a-zäöüß])torte(?:$|[^a-zäöüß])|tortenboden|muffin|waffel/i, category: 'bakery', store: 'bakery', icon: '🍰', defaultAmount: 1, defaultUnit: 'Stk' },

  // 7. Kühlregal, Milchprodukte & Käse
  { pattern: /hafermilch|haferdrink|mandelmilch|mandeldrink|sojamilch|sojadrink|kokosdrink|buttermilch|vollmilch|frischmilch|kefir|(?:^|[^a-zäöüß])milch(?:$|[^a-zäöüß])/i, category: 'dairy', store: 'supermarket', icon: '🥛', defaultAmount: 1, defaultUnit: 'l' },
  { pattern: /(?:^|[^a-zäöüß])eier?(?:$|[^a-zäöüß])|freilandeier|bio[\s-]*eier/i, category: 'dairy', store: 'supermarket', icon: '🥚', defaultAmount: 1, defaultUnit: 'Pack.' },
  { pattern: /butter|margarine|streichfett/i, category: 'dairy', store: 'supermarket', icon: '🧈', defaultAmount: 1, defaultUnit: 'Pack.' },
  { pattern: /joghurt|quark|skyr|sahne|schmand|crème|creme\s*fraiche|pudding|mascarpone|ricotta|hüttenkäse/i, category: 'dairy', store: 'supermarket', icon: '🥣', defaultAmount: 1, defaultUnit: 'Becher' },
  { pattern: /käse|gouda|emmentaler|cheddar|parmesan|pecorino|mozzarella|feta|hirtenkäse|camembert|brie|halloumi|burrata|raclette|fondue/i, category: 'dairy', store: 'supermarket', icon: '🧀', defaultAmount: 1, defaultUnit: 'Pack.' },
  { pattern: /spätzle|gnocchi|schupfnudel|maultasch|tortellini|ravioli|kloßteig|(?:^|[^a-zäöüß])hefe(?:$|[^a-zäöüß])/i, category: 'dairy', store: 'supermarket', icon: '🥟', defaultAmount: 1, defaultUnit: 'Pack.' },

  // 8. Fleisch, Wurst & Fisch
  { pattern: /lachs|forelle|kabeljau|seelachs|dorade|thunfisch|(?:^|[^a-zäöüß])fisch(?:$|[^a-zäöüß])|hering|matjes/i, category: 'meat', store: 'supermarket', icon: '🐟', defaultAmount: 250, defaultUnit: 'g' },
  { pattern: /garnele|shrimp|krabben|meeresfrücht/i, category: 'meat', store: 'supermarket', icon: '🦐', defaultAmount: 1, defaultUnit: 'Pack.' },
  { pattern: /hähnchen|huhn|pute|puten|enten|geflügel/i, category: 'meat', store: 'supermarket', icon: '🍗', defaultAmount: 400, defaultUnit: 'g' },
  { pattern: /wurst|würstchen|bratwurst|wiener|salami|schinken|speck|bacon|aufschnitt|mortadella|lyoner|leberwurst|teewurst/i, category: 'meat', store: 'supermarket', icon: '🥓', defaultAmount: 1, defaultUnit: 'Pack.' },
  { pattern: /hack|hackfleisch|(?:^|[^a-zäöüß])rind(?:fleisch)?|rinder(?:hack|steak|filet|gulasch|roulad)|schwein|steak|schnitzel|gulasch|filet|braten|frikadell|cevapcici|gyros|fleisch/i, category: 'meat', store: 'supermarket', icon: '🥩', defaultAmount: 500, defaultUnit: 'g' },
  { pattern: /tofu|tempeh|seitan|falafel|veggie|ersatz/i, category: 'meat', store: 'supermarket', icon: '🌱', defaultAmount: 1, defaultUnit: 'Pack.' },

  // 9. Konserven & Gläser
  { pattern: /dose|konserve|kichererbs|kidneybohn|weiße\s*bohn|linsen.*dose|(?:^|[^a-zäöüß])mais(?:$|[^a-zäöüß])/i, category: 'canned', store: 'supermarket', icon: '🥫', defaultAmount: 1, defaultUnit: 'Dose' },
  { pattern: /pesto|oliven(?!öl)|kapern|apfelmus|fruchtmus|rotkohl.*glas|sauerkraut|essiggurk|gewürzgurk|ajvar/i, category: 'canned', store: 'supermarket', icon: '🫙', defaultAmount: 1, defaultUnit: 'Stk' },

  // 10. Gewürze, Öle & Saucen
  { pattern: /olivenöl|rapsöl|sonnenblumenöl|kokosöl|sesamöl|bratöl|(?:^|[^a-zäöüß])öl(?:$|[^a-zäöüß])/i, category: 'spices', store: 'supermarket', icon: '🫒', defaultAmount: 1, defaultUnit: 'Stk' },
  { pattern: /essig/i, category: 'spices', store: 'supermarket', icon: '🍾', defaultAmount: 1, defaultUnit: 'Stk' },
  { pattern: /ketchup|mayo|mayonnaise|senf|remoulade|sriracha|tabasco|dressing/i, category: 'spices', store: 'supermarket', icon: '🥫', defaultAmount: 1, defaultUnit: 'Stk' },
  { pattern: /salz|(?:^|[^a-zäöüß])pfeffer(?:$|[^a-zäöüß])|pfeffermühle|gewürz|curry|paprikapulver|chiliflocken|zimt|muskat|oregano|thymian|kümmel/i, category: 'spices', store: 'supermarket', icon: '🧂', defaultAmount: 1, defaultUnit: 'Stk' },

  // 11. Trockenvorrat, Süßigkeiten & Snacks
  { pattern: /schoko|nutella|pralin|riegel|kakao/i, category: 'pantry', store: 'supermarket', icon: '🍫', defaultAmount: 1, defaultUnit: 'Stk' },
  { pattern: /keks|cookie|plätzchen|lebkuchen|spekulatius|zwieback/i, category: 'pantry', store: 'supermarket', icon: '🍪', defaultAmount: 1, defaultUnit: 'Pack.' },
  { pattern: /chips|flips|nachos|popcorn|salzstangen|cracker|reiswaffel/i, category: 'pantry', store: 'supermarket', icon: '🥔', defaultAmount: 1, defaultUnit: 'Pack.' },
  { pattern: /gummibär|fruchtgummi|haribo|bonbon|lakritz|kaugummi|lutscher/i, category: 'pantry', store: 'supermarket', icon: '🍬', defaultAmount: 1, defaultUnit: 'Pack.' },
  { pattern: /kaffee|espresso|cappuccino/i, category: 'pantry', store: 'supermarket', icon: '☕', defaultAmount: 1, defaultUnit: 'Pack.' },
  { pattern: /nudel|pasta|spaghetti|penne|fusilli|tagliatelle|rigatoni|farfalle|makkaroni|lasagne|kritharaki|orzo/i, category: 'pantry', store: 'supermarket', icon: '🍝', defaultAmount: 1, defaultUnit: 'Pack.' },
  { pattern: /(?:^|[^a-zäöüß])(?:vollkorn|basmati|jasmin|natur|parboiled|wild|sushi|risotto)?reis(?:$|[^a-zäöüß])|risotto/i, category: 'pantry', store: 'supermarket', icon: '🍚', defaultAmount: 1, defaultUnit: 'Pack.' },
  { pattern: /haferflocken|müsli|cornflakes|porridge|cerealien/i, category: 'pantry', store: 'supermarket', icon: '🥣', defaultAmount: 1, defaultUnit: 'Pack.' },
  { pattern: /nüsse|walnuss|haselnuss|cashew|pistazi|erdnuss|mandeln|(?:^|[^a-zäöüß])kerne(?:$|[^a-zäöüß])|samen|chia|leinsamen/i, category: 'pantry', store: 'supermarket', icon: '🥜', defaultAmount: 1, defaultUnit: 'Pack.' },
  { pattern: /mehl|stärke|grieß|couscous|bulgur|quinoa|linsen|paniermehl/i, category: 'pantry', store: 'supermarket', icon: '🌾', defaultAmount: 1, defaultUnit: 'Pack.' },
  { pattern: /backpulver|vanillezucker|trockenhefe|kuvertüre|streusel|tortenguss|gelatine/i, category: 'pantry', store: 'supermarket', icon: '🧁', defaultAmount: 1, defaultUnit: 'Pack.' },
  { pattern: /honig|ahornsirup|agavendicksaft|sirup/i, category: 'pantry', store: 'supermarket', icon: '🍯', defaultAmount: 1, defaultUnit: 'Stk' },
  { pattern: /marmelade|konfitüre|gelee|aufstrich/i, category: 'pantry', store: 'supermarket', icon: '🍓', defaultAmount: 1, defaultUnit: 'Stk' },
  { pattern: /(?:^|[^a-zäöüß])(?:puder|rohr|brauner\s+|kristall|gelier|hagels?)?zucker(?:$|[^a-zäöüß])|süßstoff/i, category: 'pantry', store: 'supermarket', icon: '🍬', defaultAmount: 1, defaultUnit: 'Pack.' },

  // 12. Obst & Gemüse
  { pattern: /brokkoli|blumenkohl|rosenkohl/i, category: 'produce', store: 'supermarket', icon: '🥦', defaultAmount: 1, defaultUnit: 'Stk' },
  { pattern: /blume|strauß|tulpe|(?:^|[^a-zäöüß])rosen?(?:$|[^a-zäöüß])|pflanze|blumenerde/i, category: 'produce', store: 'supermarket', icon: '💐', defaultAmount: 1, defaultUnit: 'Bund' },
  { pattern: /erdbeer/i, category: 'produce', store: 'supermarket', icon: '🍓', defaultAmount: 500, defaultUnit: 'g' },
  { pattern: /blaubeer|heidelbeer|himbeer|brombeer|johannisbeer|beeren/i, category: 'produce', store: 'supermarket', icon: '🫐', defaultAmount: 250, defaultUnit: 'g' },
  { pattern: /apfel|äpfel/i, category: 'produce', store: 'supermarket', icon: '🍎', defaultAmount: 1, defaultUnit: 'kg' },
  { pattern: /birne/i, category: 'produce', store: 'supermarket', icon: '🍐', defaultAmount: 4, defaultUnit: 'Stk' },
  { pattern: /banan/i, category: 'produce', store: 'supermarket', icon: '🍌', defaultAmount: 5, defaultUnit: 'Stk' },
  { pattern: /traube/i, category: 'produce', store: 'supermarket', icon: '🍇', defaultAmount: 500, defaultUnit: 'g' },
  { pattern: /zitron|limett/i, category: 'produce', store: 'supermarket', icon: '🍋', defaultAmount: 2, defaultUnit: 'Stk' },
  { pattern: /orang|mandarin|clementin|grapefruit|pampelmuse/i, category: 'produce', store: 'supermarket', icon: '🍊', defaultAmount: 1, defaultUnit: 'Pack.' },
  { pattern: /melon/i, category: 'produce', store: 'supermarket', icon: '🍉', defaultAmount: 1, defaultUnit: 'Stk' },
  { pattern: /mango|papaya|maracuja/i, category: 'produce', store: 'supermarket', icon: '🥭', defaultAmount: 1, defaultUnit: 'Stk' },
  { pattern: /ananas/i, category: 'produce', store: 'supermarket', icon: '🍍', defaultAmount: 1, defaultUnit: 'Stk' },
  { pattern: /pfirsich|nektarin|aprikos|pflaum|zwetschg|kirsch/i, category: 'produce', store: 'supermarket', icon: '🍑', defaultAmount: 500, defaultUnit: 'g' },
  { pattern: /kiwi/i, category: 'produce', store: 'supermarket', icon: '🥝', defaultAmount: 4, defaultUnit: 'Stk' },
  { pattern: /avocado/i, category: 'produce', store: 'supermarket', icon: '🥑', defaultAmount: 2, defaultUnit: 'Stk' },
  { pattern: /tomat/i, category: 'produce', store: 'supermarket', icon: '🍅', defaultAmount: 500, defaultUnit: 'g' },
  { pattern: /gurke/i, category: 'produce', store: 'supermarket', icon: '🥒', defaultAmount: 1, defaultUnit: 'Stk' },
  { pattern: /paprika|chili|peperoni/i, category: 'produce', store: 'supermarket', icon: '🫑', defaultAmount: 2, defaultUnit: 'Stk' },
  { pattern: /kartoffel/i, category: 'produce', store: 'supermarket', icon: '🥔', defaultAmount: 1.5, defaultUnit: 'kg' },
  { pattern: /möhr|karott|pastinak/i, category: 'produce', store: 'supermarket', icon: '🥕', defaultAmount: 500, defaultUnit: 'g' },
  { pattern: /zwiebel|schalott/i, category: 'produce', store: 'supermarket', icon: '🧅', defaultAmount: 3, defaultUnit: 'Stk' },
  { pattern: /knoblauch/i, category: 'produce', store: 'supermarket', icon: '🧄', defaultAmount: 1, defaultUnit: 'Stk' },
  { pattern: /pilz|champignon|pfifferling/i, category: 'produce', store: 'supermarket', icon: '🍄', defaultAmount: 250, defaultUnit: 'g' },
  { pattern: /kräuter|basilikum|petersilie|schnittlauch|koriander|(?:^|[^a-zäöüß])dill(?:$|[^a-zäöüß])|minze/i, category: 'produce', store: 'supermarket', icon: '🌿', defaultAmount: 1, defaultUnit: 'Bund' },
  { pattern: /salat|rucola|spinat|mangold|kohl|lauch|porree|sellerie|fenchel|spargel|zucchini|zuckerschot|maiskolben/i, category: 'produce', store: 'supermarket', icon: '🥬', defaultAmount: 1, defaultUnit: 'Stk' },
  { pattern: /aubergin/i, category: 'produce', store: 'supermarket', icon: '🍆', defaultAmount: 1, defaultUnit: 'Stk' },
  { pattern: /kürbis/i, category: 'produce', store: 'supermarket', icon: '🎃', defaultAmount: 1, defaultUnit: 'Stk' },
]

export function inferUnknownItemDetails(
  name: string,
  fallbackCategory?: CategoryId
): SmartItemSuggestion {
  const clean = name.trim()
  for (const rule of SMART_KEYWORD_RULES) {
    if (rule.pattern.test(clean)) {
      const cat = fallbackCategory ?? rule.category
      return {
        category: cat,
        store: rule.store ?? CATEGORIES[cat].defaultStore,
        icon: rule.icon,
        defaultAmount: rule.defaultAmount,
        defaultUnit: rule.defaultUnit,
        matchedRule: true,
      }
    }
  }

  // Truly unknown custom item: neutral package icon & supermarket store (never false lettuce leaf!)
  const cat = fallbackCategory ?? 'household'
  return {
    category: cat,
    store: fallbackCategory ? CATEGORIES[fallbackCategory].defaultStore : 'supermarket',
    icon: fallbackCategory ? CATEGORIES[fallbackCategory].emoji : '📦',
    defaultAmount: 1,
    defaultUnit: 'Stk',
    matchedRule: false,
  }
}
