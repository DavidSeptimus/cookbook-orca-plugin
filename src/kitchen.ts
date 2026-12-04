/**
 * Scaling as a cook would do it, on top of the arithmetic in units.ts: a pinch or dash never
 * shrinks below one, an amount "to taste" stays as written, eggs and other things counted
 * without a unit go in halves (never none), and past 3× a hint that salt, leavening and spices
 * don't scale in a straight line. Display only, like Scale itself.
 */

import type { Recipe } from './model'
import { formatNumber } from './quantity'
import { amountText, scaledCount, type UnitMode } from './units'

/** An amount as shown, the counts a name agrees with, and the exact amount when it was rounded. */
export type Shown = { text: string; count: number[]; exact?: string }

const NEVER_BELOW_ONE = /^(?:pinch(?:es)?|dash(?:es)?|smidgens?)$/i
const TO_TASTE = /\bto taste\b/i

function formatVals(vals: number[]): string {
  return vals.length > 1 && vals[0] === vals[1] ? formatNumber(vals[0]) : vals.map(formatNumber).join('–')
}

/**
 * {@link amountText} with the kitchen's rules. `note` is the ingredient's note, which may say
 * `to taste`.
 */
/** A container with its size and no count, `(15 oz) can` (Cooklang `{15%oz%can}`). */
const SIZED_CONTAINER = /^\(([^()]+)\)\s+(\S[^()]*)$/

export function shownAmount(quantity: string, unit: string, factor: number, mode: UnitMode, fixed = false, note = ''): Shown {
  if (!quantity.trim() && SIZED_CONTAINER.test(unit.trim())) {
    // One container: `15 oz can`, or `425 g can` in Metric, until scaling makes it `2 (15 oz) cans`.
    const one = shownAmount('1', unit, factor, mode, fixed, note)
    return (fixed ? 1 : factor) === 1 ? { ...one, text: one.text.replace(/^1\s+\(([^()]+)\)\s+/, '$1 ') } : one
  }
  const written = scaledCount(quantity, 1)
  const f = fixed ? 1 : factor
  if (!written.length || f === 1) {
    return { text: amountText(quantity, unit, factor, mode, fixed), count: scaledCount(quantity, factor, fixed) }
  }
  if (TO_TASTE.test(note)) {
    return { text: amountText(quantity, unit, 1, mode, true), count: written }
  }
  if (NEVER_BELOW_ONE.test(unit.trim())) {
    const count = written.map((v) => Math.max(v * f, Math.min(v, 1)))
    return { text: amountText(formatVals(count), unit, 1, mode), count }
  }
  if (!unit.trim()) {
    // Half an egg can be measured; a third of one can't.
    const exact = written.map((v) => v * f)
    const count = exact.map((v) => Math.max(0.5, Math.round(v * 2) / 2))
    const rounded = count.some((v, i) => Math.abs(v - exact[i]) > 1e-9)
    return { text: amountText(formatVals(count), '', 1, mode), count, ...(rounded ? { exact: formatVals(exact) } : {}) }
  }
  return { text: amountText(quantity, unit, factor, mode, fixed), count: scaledCount(quantity, factor, fixed) }
}

const KINDS: [string, RegExp][] = [
  ['leavening', /\b(?:baking (?:soda|powder)|bicarbonate|bicarb|yeast|cream of tartar|self[- ]raising|self[- ]rising)\b/i],
  ['salt', /\bsalt\b/i],
  [
    'spices',
    /\b(?:spices?|black pepper|white pepper|peppercorns?|cayenne|chill?i (?:flakes|powder)|chili powder|red pepper flakes|pul biber|cumin|paprika|cinnamon|nutmeg|cardamom|turmeric|allspice|ground (?:cloves|ginger|coriander)|garam masala|curry powder|five[- ]spice|ras el hanout|za.atar|sumac|saffron|mace|star anise|(?:coriander|fennel|mustard|caraway|nigella) seeds?|chipotle)\b/i
  ]
]

/** At 3× and above, a line saying that what the recipe has of salt, leavening and spices may not need the full amount. */
export function scaleHint(recipe: Recipe, factor: number): string | null {
  return scaleHintFor(recipe.ingredientSections.flatMap((s) => s.items.map((i) => i.name)), factor)
}

/** scaleHint for a list of ingredient names. */
export function scaleHintFor(names: string[], factor: number): string | null {
  if (factor < 3) {
    return null
  }
  const present = KINDS.filter(([, re]) => names.some((n) => re.test(n))).map(([kind]) => kind)
  if (!present.length) {
    return null
  }
  const list = present.length === 1 ? present[0] : `${present.slice(0, -1).join(', ')} and ${present[present.length - 1]}`
  const taste = present.some((kind) => kind !== 'leavening') ? '; taste as you go' : ''
  return `${list[0].toUpperCase()}${list.slice(1)} may not need the full amount at ${formatNumber(factor)}×${taste}.`
}
