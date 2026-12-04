/**
 * The one table of units that both the ingredient-line parser (`src/ingredient-line.ts`) and
 * the converter (`src/units.ts`) read, so what one recognises the other can convert.
 *
 * Matching ignores case, except for the one-letter spoons: `T` is a tablespoon and `t` a
 * teaspoon (`Tbsp`, `TSP`, `C`, `mL` and `L` all match). A trailing dot is allowed (`c.`,
 * `lb.`, `fl. oz.`). A modifier may come before a unit (`2 heaped tbsp`) and stays with it.
 */

import { VULGAR_CHARS } from './quantity'

export type System = 'us' | 'spoon' | 'met'
export type Kind = 'vol' | 'mass' | 'len'

export type Measure = {
  /** The unit as the card writes it after converting. */
  key: string
  system: System
  kind: Kind
  /** Size in ml, g or mm. */
  size: number
  /** Spellings matched without regard to case. */
  names: string[]
  /** Spellings matched exactly (`T`, `t`). */
  exact?: string[]
  /** Spellings not read in running text, where they're ordinary words (`in`). */
  notInProse?: string[]
  /** Marks read as the unit only right after a digit or fraction (`1"` is an inch; a quote after a space stays a quote). */
  marks?: string[]
  /** Singular and plural words that follow the number (`cup`/`cups`). */
  words?: [string, string][]
  /**
   * Not the US measure of that name, so US mode converts it: an imperial pint, or a cup or
   * tablespoon read under another region's measures ({@link withMeasures}).
   */
  regional?: boolean
}

/** Sizes are the exact US customary (NIST Handbook 44) and SI values. */
export const MEASURES: Measure[] = [
  { key: 'tsp', system: 'spoon', kind: 'vol', size: 4.92892, names: ['teaspoons', 'teaspoon', 'tsps', 'tsp', 'tspn'], exact: ['t'] },
  { key: 'tbsp', system: 'spoon', kind: 'vol', size: 14.7868, names: ['tablespoons', 'tablespoon', 'tbsps', 'tbsp', 'tbls', 'tbs', 'tbl', 'tblsp', 'tblspn'], exact: ['T'] },
  // The UK dessertspoon, 10 ml.
  { key: 'dsp', system: 'spoon', kind: 'vol', size: 10, names: ['dessertspoons', 'dessertspoon', 'dsp', 'dssp', 'dstspn'] },
  { key: 'fl oz', system: 'us', kind: 'vol', size: 29.5735, names: ['fluid ounces', 'fluid ounce', 'fl. oz', 'fl oz', 'floz', 'fl.oz'] },
  { key: 'cup', system: 'us', kind: 'vol', size: 236.588, names: ['cups', 'cup', 'c'], words: [['cup', 'cups']] },
  { key: 'pint', system: 'us', kind: 'vol', size: 473.176, names: ['pints', 'pint', 'pt', 'pts'], words: [['pint', 'pints']] },
  { key: 'quart', system: 'us', kind: 'vol', size: 946.353, names: ['quarts', 'quart', 'qt', 'qts'], words: [['quart', 'quarts']] },
  { key: 'gallon', system: 'us', kind: 'vol', size: 3785.41, names: ['gallons', 'gallon', 'gal', 'gals'], words: [['gallon', 'gallons']] },
  // Imperial measures named as such, whatever the recipe's region (UK Weights and Measures Act 1985, Schedule 1).
  { key: 'imp fl oz', system: 'us', kind: 'vol', size: 28.4130625, regional: true, names: ['imperial fluid ounces', 'imperial fluid ounce', 'imperial fl oz', 'imp fl oz', 'UK fl oz'] },
  { key: 'imp pint', system: 'us', kind: 'vol', size: 568.26125, regional: true, names: ['imperial pints', 'imperial pint', 'imp pints', 'imp pint', 'UK pints', 'UK pint'] },
  { key: 'imp quart', system: 'us', kind: 'vol', size: 1136.5225, regional: true, names: ['imperial quarts', 'imperial quart', 'imp quarts', 'imp quart', 'imp qt', 'UK quarts', 'UK quart'] },
  { key: 'imp gallon', system: 'us', kind: 'vol', size: 4546.09, regional: true, names: ['imperial gallons', 'imperial gallon', 'imp gallons', 'imp gallon', 'imp gal', 'UK gallons', 'UK gallon'] },
  { key: 'oz', system: 'us', kind: 'mass', size: 28.3495, names: ['ounces', 'ounce', 'oz'], words: [['ounce', 'ounces']] },
  { key: 'lb', system: 'us', kind: 'mass', size: 453.592, names: ['pounds', 'pound', 'lbs', 'lb', '#'], words: [['pound', 'pounds']] },
  // `1"` is an inch right after a number, so `2.5cm / 1"` shows the author's own pair.
  { key: 'in', system: 'us', kind: 'len', size: 25.4, names: ['inches', 'inch', 'in'], notInProse: ['in'], marks: ['"', '″'], words: [['inch', 'inches']] },
  { key: 'ml', system: 'met', kind: 'vol', size: 1, names: ['millilitres', 'millilitre', 'milliliters', 'milliliter', 'mls', 'ml'] },
  { key: 'cl', system: 'met', kind: 'vol', size: 10, names: ['centilitres', 'centilitre', 'centiliters', 'centiliter', 'cl'] },
  { key: 'dl', system: 'met', kind: 'vol', size: 100, names: ['decilitres', 'decilitre', 'deciliters', 'deciliter', 'dl'] },
  { key: 'L', system: 'met', kind: 'vol', size: 1000, names: ['litres', 'litre', 'liters', 'liter', 'ltr', 'l'], words: [['litre', 'litres'], ['liter', 'liters']] },
  { key: 'mg', system: 'met', kind: 'mass', size: 0.001, names: ['milligrams', 'milligram', 'mg'] },
  { key: 'g', system: 'met', kind: 'mass', size: 1, names: ['grams', 'gram', 'grammes', 'gramme', 'grm', 'gr', 'gm', 'g'], words: [['gram', 'grams']] },
  { key: 'kg', system: 'met', kind: 'mass', size: 1000, names: ['kilograms', 'kilogram', 'kilos', 'kilo', 'kgs', 'kg'], words: [['kilogram', 'kilograms'], ['kilo', 'kilos']] },
  { key: 'mm', system: 'met', kind: 'len', size: 1, names: ['millimetres', 'millimetre', 'millimeters', 'millimeter', 'mm'] },
  { key: 'cm', system: 'met', kind: 'len', size: 10, names: ['centimetres', 'centimetre', 'centimeters', 'centimeter', 'cm'] }
]

/** Units that count things rather than measure them: singular, plural. They scale and pluralise but never convert. */
export const COUNT_UNITS: [string, string][] = [
  ['pinch', 'pinches'], ['dash', 'dashes'], ['smidgen', 'smidgens'], ['drop', 'drops'], ['handful', 'handfuls'],
  ['sprig', 'sprigs'], ['clove', 'cloves'], ['can', 'cans'], ['tin', 'tins'], ['jar', 'jars'], ['bottle', 'bottles'],
  ['package', 'packages'], ['packet', 'packets'], ['pack', 'packs'], ['envelope', 'envelopes'], ['sachet', 'sachets'],
  ['bag', 'bags'], ['box', 'boxes'], ['carton', 'cartons'], ['tub', 'tubs'], ['sheet', 'sheets'], ['slice', 'slices'],
  ['stick', 'sticks'], ['bunch', 'bunches'], ['head', 'heads'], ['bulb', 'bulbs'], ['stalk', 'stalks'], ['piece', 'pieces'],
  ['leaf', 'leaves'], ['knob', 'knobs'], ['cube', 'cubes'], ['rasher', 'rashers'], ['strip', 'strips'], ['wedge', 'wedges'],
  ['pod', 'pods'], ['ear', 'ears'], ['link', 'links'], ['loaf', 'loaves'], ['fillet', 'fillets'], ['sprinkle', 'sprinkles'],
  ['container', 'containers'], ['pouch', 'pouches'], ['pkg', 'pkgs']
]

/** Count units that hold a fixed size: the size of a can (`1 can (15 oz)`) never scales, only how many. */
const CONTAINERS = new Set(['can', 'tin', 'jar', 'tub', 'package', 'pkg', 'packet', 'pack', 'container', 'bottle', 'box', 'bag', 'carton', 'pouch', 'envelope', 'sachet'])

/** Whether `unit` counts containers: `can`, `cans`, `pkg.`, and a sized `(15 oz) can`. */
export function isContainer(unit: string): boolean {
  const word = unit.trim().replace(/^\([^()]*\)\s*/, '').replace(/\.$/, '').toLowerCase()
  const one = COUNT_UNITS.find(([, many]) => many === word)?.[0] ?? word
  return CONTAINERS.has(one)
}

/** Words that qualify a measure and stay with it: `2 heaped tbsp`, `1 scant cup`. */
export const MODIFIERS = ['heaped', 'heaping', 'level', 'scant', 'generous', 'rounded', 'good', 'big', 'small', 'large']

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** A spelling as a pattern that ignores case without the `i` flag, so `T` and `t` can stay apart. */
function anyCase(s: string): string {
  return [...s]
    .map((ch) => (ch === ' ' ? '\\s*' : ch.toLowerCase() !== ch.toUpperCase() ? `[${ch.toLowerCase()}${ch.toUpperCase()}]` : escape(ch)))
    .join('')
}

type Spelling = { pattern: string; length: number }

function spellings(prose: boolean): Spelling[] {
  const out: Spelling[] = []
  for (const m of MEASURES) {
    for (const n of m.names) {
      if (!(prose && m.notInProse?.includes(n))) {
        out.push({ pattern: anyCase(n.replace(/\./g, '')).replace(/\\s\*/g, '\\.?\\s*'), length: n.length })
      }
    }
    for (const n of m.exact ?? []) {
      out.push({ pattern: escape(n), length: n.length })
    }
    for (const n of m.marks ?? []) {
      out.push({ pattern: `(?<=[\\d${VULGAR_CHARS}])${escape(n)}`, length: n.length })
    }
  }
  return out.sort((a, b) => b.length - a.length)
}

/** A measure's spelling in a pattern (no flags needed), longest first, with an optional trailing dot. */
export function measurePattern(prose: boolean): string {
  return `(?:${spellings(prose).map((s) => s.pattern).join('|')})\\.?`
}

/** A count unit's spelling (either number) in a pattern, ignoring case. */
export function countPattern(): string {
  return `(?:${COUNT_UNITS.flat().sort((a, b) => b.length - a.length).map(anyCase).join('|')})\\.?`
}

export function modifierPattern(): string {
  return `(?:${MODIFIERS.map(anyCase).join('|')})`
}

const MEASURE_EXACT = MEASURES.map((m) => ({
  m,
  re: new RegExp(`^(?:${[...m.names.map((n) => anyCase(n.replace(/\./g, '')).replace(/\\s\*/g, '\\.?\\s*')), ...[...(m.exact ?? []), ...(m.marks ?? [])].map(escape)].join('|')})\\.?$`)
}))

/**
 * Whose measures a recipe uses. Cups, tablespoons, pints and fluid ounces differ: the US cup
 * is 236.6 ml and the metric cup (Australia, New Zealand, the UK today) 250 ml; the Australian
 * tablespoon is 20 ml; the imperial pint (UK, and Australia and New Zealand before metric) is
 * 568 ml against the US 473 ml. US is the default.
 */
export type Region = 'us' | 'uk' | 'au' | 'nz'

const IMPERIAL = { 'fl oz': 28.4130625, pint: 568.26125, quart: 1136.5225, gallon: 4546.09 }
/** Sizes in ml that differ from the US table, per region (Wikipedia, Cup and Tablespoon; Weights and Measures Act 1985). */
export const REGION_SIZES: Record<Region, Record<string, number>> = {
  us: {},
  uk: { tsp: 5, tbsp: 15, cup: 250, ...IMPERIAL },
  au: { tsp: 5, tbsp: 20, cup: 250, ...IMPERIAL },
  nz: { tsp: 5, tbsp: 15, cup: 250, ...IMPERIAL }
}

/** How the card is reading measures right now: the recipe's region, and whether a bare `oz` is a liquid's fluid ounce. */
type MeasureContext = { region: Region; liquidOunces: boolean }
let context: MeasureContext = { region: 'us', liquidOunces: false }

/**
 * Runs `fn` with measures read as `next` says: every {@link findMeasure} inside it gets the
 * region's sizes, and with `liquidOunces` a bare `oz` is a fluid ounce (`12 oz beer`). Display
 * code wraps a recipe's render in this; nothing is stored.
 */
export function withMeasures<T>(next: Partial<MeasureContext>, fn: () => T): T {
  const before = context
  context = { ...before, ...next }
  try {
    return fn()
  } finally {
    context = before
  }
}

/** The region measures are read in now (see {@link withMeasures}). */
export function currentRegion(): Region {
  return context.region
}

/** The size in ml of a spoon or cup in the current region: the ladder the scaled-spoon pickers climb. */
export function regionSize(key: 'tsp' | 'tbsp' | 'cup', region: Region = context.region): number {
  return REGION_SIZES[region][key] ?? (MEASURES.find((m) => m.key === key) as Measure).size
}

const adjusted = new Map<string, Measure>()

/** `m` with the current region's size, marked regional when it's more than 2% from the US one. */
function inRegion(m: Measure): Measure {
  const size = REGION_SIZES[context.region][m.key]
  if (size === undefined) {
    return m
  }
  const id = `${context.region}|${m.key}`
  let out = adjusted.get(id)
  if (!out) {
    out = { ...m, size, regional: Math.abs(size / m.size - 1) > 0.02 }
    adjusted.set(id, out)
  }
  return out
}

/** The measure a unit names (`Tbsp`, `c.`, `mL`, `#`), or null, sized for the current region. */
export function findMeasure(unit: string): Measure | null {
  const u = unit.trim()
  const m = u ? (MEASURE_EXACT.find(({ re }) => re.test(u))?.m ?? null) : null
  if (m && m.key === 'oz' && context.liquidOunces) {
    // A liquid's ounce is a fluid ounce; the author's word stays (`24 oz` at 2×).
    const fl = inRegion(MEASURES.find((x) => x.key === 'fl oz') as Measure)
    return { ...fl, key: 'oz', names: m.names, words: m.words }
  }
  return m ? inRegion(m) : null
}

/**
 * Bare `oz` on these is a fluid ounce: `12 oz beer` is 355 ml, not 340 g. Not on cream
 * cheese, sour cream, ice cream or condensed milk, which are sold by weight.
 */
const LIQUID = /\b(?:water|milk|buttermilk|stock|broth|beer|ale|stout|lager|wine|juice|cream|oil|vinegar|coffee|espresso|tea|rum|vodka|gin|tequila|whiske?y|bourbon|brandy|cognac|liqueur|sherry|vermouth|cider|soda|lemonade|kombucha|half-and-half|sake|mirin)\b/i
const NOT_LIQUID = /\b(?:cream\s+cheese|sour\s+cream|ice\s+cream|condensed|whipped|cheese|butter|powder(?:ed)?|dried|chocolate)\b/i

/** True when an ingredient name is a liquid whose `oz` means fluid ounces. */
export function isLiquid(name: string): boolean {
  return LIQUID.test(name) && !NOT_LIQUID.test(name)
}

/** A unit with a modifier in front (`heaped tbsp`): the modifier and the rest, or null. */
export function splitModifier(unit: string): { modifier: string; rest: string } | null {
  const m = unit.trim().match(new RegExp(`^(${modifierPattern()})\\s+(.+)$`))
  return m ? { modifier: m[1], rest: m[2] } : null
}

/** Abbreviations some authors pluralise: back to the abbreviation at one or less (`1 lbs` → `1 lb`), kept above. */
export const ABBREVIATION_PLURALS: Record<string, string> = { lbs: 'lb', ozs: 'oz', tsps: 'tsp', tbsps: 'tbsp', kgs: 'kg', mls: 'ml', qts: 'qt', pts: 'pt', gals: 'gal' }

/** Singular → plural for every unit word the card changes with the number. */
export function unitWordPlurals(): Record<string, string> {
  const out: Record<string, string> = Object.fromEntries(COUNT_UNITS)
  for (const m of MEASURES) {
    for (const [one, many] of m.words ?? []) {
      out[one] = many
    }
  }
  return out
}
