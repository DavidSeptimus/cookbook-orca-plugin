/**
 * Singular and plural for what the card shows next to a number: `2 handfuls`, `12 eggs`,
 * `1 clove`. Display only; the file keeps the author's words. Conservative on purpose: an
 * abbreviation, a mass noun or anything it does not recognise stays as written.
 */

import { ABBREVIATION_PLURALS, measurePattern, unitWordPlurals } from './unit-table'

/** A size at the start of a name: `9-inch `, `3-lb `, `9x13-inch `, `(9-inch) `. */
const SIZE_LEAD = new RegExp(`^\\(?\\d+(?:[.,]\\d+)?(?:\\s*[x×]\\s*\\d+(?:[.,]\\d+)?)*(?:-|\\s*)(?:${measurePattern(false)})\\.?\\)?\\s+`)

/** Unit words: singular -> plural, from the shared unit table. Abbreviations (g, tsp, oz) never change. */
const UNIT_PLURALS: Record<string, string> = unitWordPlurals()
const UNIT_SINGULARS: Record<string, string> = {
  ...Object.fromEntries(Object.entries(UNIT_PLURALS).map(([one, many]) => [many, one])),
  ...ABBREVIATION_PLURALS
}

/** Words that name a quantity of stuff rather than things: never pluralised. */
const MASS = new Set(
  (
    'salt sugar flour rice water milk butter oil oils cream cheese yoghurt yogurt honey stock broth ' +
    'juice zest garlic ginger parsley cilantro coriander basil mint thyme rosemary oregano dill chives ' +
    'spinach kale lettuce feta parmesan mozzarella cheddar ricotta bread pasta spaghetti couscous quinoa ' +
    'oats granola cinnamon cumin paprika turmeric nutmeg vanilla chocolate cocoa coffee tea wine vinegar ' +
    'mustard ketchup mayonnaise jam syrup molasses yeast gelatin baking soda powder meat beef pork lamb ' +
    'chicken fish salmon tuna tofu dough batter sauce pesto hummus ice'
  ).split(' ')
)

function matchCase(word: string, like: string): string {
  return like === like.toUpperCase() && like !== like.toLowerCase() ? word.toUpperCase() : like[0] === like[0].toUpperCase() ? word[0].toUpperCase() + word.slice(1) : word
}

/** A word's plural (`tomato` -> `tomatoes`), or null for a mass noun or a word it doesn't know how to change. */
export function pluralWord(word: string): string | null {
  const w = word.toLowerCase()
  if (!/^[a-z]+$/.test(w) || w.length < 3 || MASS.has(w) || /(?:s|us|is)$/.test(w)) {
    return null
  }
  const irregular: Record<string, string> = { leaf: 'leaves', loaf: 'loaves', half: 'halves', knife: 'knives', potato: 'potatoes', tomato: 'tomatoes', mango: 'mangoes', chilli: 'chillies', chili: 'chilies' }
  if (irregular[w]) {
    return matchCase(irregular[w], word)
  }
  if (/(?:ch|sh|x|z)$/.test(w)) {
    return matchCase(`${w}es`, word)
  }
  if (/[^aeiou]y$/.test(w)) {
    return matchCase(`${w.slice(0, -1)}ies`, word)
  }
  return matchCase(`${w}s`, word)
}

/** A word's singular (`leaves` -> `leaf`), or null when it doesn't look plural. */
export function singularWord(word: string): string | null {
  const w = word.toLowerCase()
  if (!/^[a-z]+$/.test(w) || w.length < 4 || /(?:ss|us|is)$/.test(w)) {
    return null
  }
  const irregular: Record<string, string> = { leaves: 'leaf', loaves: 'loaf', halves: 'half', knives: 'knife', potatoes: 'potato', tomatoes: 'tomato', mangoes: 'mango', chillies: 'chilli', chilies: 'chili' }
  if (irregular[w]) {
    return matchCase(irregular[w], word)
  }
  if (/[^aeiou]ies$/.test(w)) {
    return matchCase(`${w.slice(0, -3)}y`, word)
  }
  if (/(?:ches|shes|xes|zes)$/.test(w)) {
    return matchCase(w.slice(0, -2), word)
  }
  if (/[^s]s$/.test(w)) {
    return matchCase(w.slice(0, -1), word)
  }
  return null
}

/** True when a word is a unit the card counts or measures in, either number (`lemons` isn't; `cloves` and `cups` are). */
export function isUnitWord(word: string): boolean {
  const w = word.toLowerCase()
  return Object.hasOwn(UNIT_PLURALS, w) || Object.hasOwn(UNIT_SINGULARS, w)
}

/** True when an amount means more than one (`2`, `1½`, `1–2`), false for one or less. */
export function isPlural(count: number[]): boolean {
  return Math.max(...count) > 1 + 1e-9
}

/**
 * A unit in the right number: `handful` at 2 is `handfuls`, `cloves` at 1 is `clove`, `lbs` at 1
 * is `lb`. Only the last word changes, so a size or modifier in front stays (`(14 oz) cans`,
 * `heaping cups`).
 */
export function unitFor(unit: string, count: number[]): string {
  const m = unit.trim().match(/^(.*?)([A-Za-z]+)(\.?)$/)
  if (!m || !count.length) {
    return unit
  }
  const [, head, word, dot] = m
  const key = word.toLowerCase()
  const next = isPlural(count) ? UNIT_PLURALS[key] : UNIT_SINGULARS[key]
  return next ? `${head}${matchCase(next, word)}${dot}` : unit
}

/**
 * An ingredient counted without a unit (`6 egg`, `2 red pepper`): the last word in the right
 * number. With a unit, or for a mass noun, the name stays as written.
 */
export function nameFor(name: string, unit: string, count: number[]): string {
  // A size in front stays as written: `1 9-inch pie crust` at 2× is `2 9-inch pie crusts`.
  const size = name.match(SIZE_LEAD)?.[0] ?? ''
  if (unit.trim() || !count.length || !name.trim() || /[,()\d]/.test(name.slice(size.length))) {
    return name
  }
  const m = name.match(/^(.*?)([A-Za-z]+)(\s*)$/)
  if (!m) {
    return name
  }
  const [, head, last, tail] = m
  if (MASS.has(last.toLowerCase())) {
    return name
  }
  const next = isPlural(count) ? pluralWord(last) : singularWord(last)
  return next ? `${head}${next}${tail}` : name
}
