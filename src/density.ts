/**
 * Grams for cups of baking staples, shown in Metric only, beside the cups they came from:
 * `2 cups flour` is `240 g (2 cups) flour`. Weights per cup vary with how the cup was filled, so
 * these are estimates and the card says so. Display only: nothing is written to the file.
 *
 * Figures are King Arthur Baking's ingredient weight chart
 * (https://www.kingarthurbaking.com/learn/ingredient-weight-chart, read 2026-12-03), in grams per
 * US cup (236.6 ml); where the chart gives another measure (`½ cup`, `1 tablespoon`) it is
 * scaled to a cup. Each row names the chart row it comes from. A cup in another region's size
 * (250 ml) weighs in proportion.
 */

import type { Ingredient } from './model'
import { parseAmount } from './quantity'
import { findMeasure } from './unit-table'
import { amountText, compoundAmount, toMetric, type UnitMode } from './units'

export type Density = {
  /** Matched against the ingredient's name, in lower case. More specific rows come first. */
  match: RegExp
  /** Grams per US cup. */
  gPerCup: number
  /** The King Arthur chart row, for checking. */
  chart: string
}

const US_CUP_ML = 236.588
/** A stick of butter: ¼ lb, as the chart gives it (8 tablespoons, 113 g). */
const STICK_G = 113

export const DENSITIES: Density[] = [
  // Flours: the specific ones before plain `flour`.
  { match: /\balmond (?:flour|meal)\b|\bground almonds\b/, gPerCup: 96, chart: 'Almond Flour, 1 cup 96 g' },
  { match: /\bcake flour\b/, gPerCup: 120, chart: 'Unbleached Cake Flour, 1 cup 120 g' },
  { match: /\b(?:whole ?wheat|wholemeal) pastry flour\b|\bgraham flour\b/, gPerCup: 96, chart: 'Whole Wheat Pastry Flour / Graham Flour, 1 cup 96 g' },
  { match: /\bpastry flour\b/, gPerCup: 106, chart: 'Pastry Flour, 1 cup 106 g' },
  { match: /\b(?:whole ?wheat|wholemeal) flour\b/, gPerCup: 113, chart: 'Whole Wheat Flour (Premium 100%), 1 cup 113 g' },
  { match: /\bself[- ]ra(?:i)?sing flour\b|\bself[- ]rising flour\b/, gPerCup: 113, chart: 'Self-Rising Flour, 1 cup 113 g' },
  { match: /\b(?:rye|pumpernickel) flour\b/, gPerCup: 106, chart: 'Medium Rye Flour, 1 cup 106 g' },
  { match: /\b(?:white )?rice flour\b/, gPerCup: 142, chart: 'Rice flour (white), 1 cup 142 g' },
  { match: /\bsemolina\b/, gPerCup: 163, chart: 'Semolina Flour, 1 cup 163 g' },
  { match: /\bcorn ?starch\b|\bcornflour\b/, gPerCup: 112, chart: 'Cornstarch, ¼ cup 28 g' },
  { match: /\bpolenta\b/, gPerCup: 163, chart: 'Polenta (coarse ground cornmeal), 1 cup 163 g' },
  { match: /\bcornmeal\b/, gPerCup: 138, chart: 'Cornmeal (whole), 1 cup 138 g' },
  { match: /\b(?:bread|strong(?: white)?) flour\b/, gPerCup: 120, chart: 'Bread Flour, 1 cup 120 g' },
  { match: /^(?:(?:unbleached |bleached )?all[- ]purpose |plain |white )?flour$|\ball[- ]purpose flour\b|\bplain flour\b/, gPerCup: 120, chart: 'All-Purpose Flour, 1 cup 120 g' },
  // Sugars and syrups.
  { match: /\b(?:confectioners'?|confectioner's|powdered|icing) sugar\b/, gPerCup: 113, chart: "Confectioners' sugar (unsifted), 1 cup 113 g" },
  { match: /\bbrown sugar\b/, gPerCup: 213, chart: 'Brown sugar (dark or light, packed), 1 cup 213 g' },
  { match: /\b(?:demerara|turbinado) sugar\b/, gPerCup: 220, chart: 'Demerara sugar, 1 cup 220 g' },
  { match: /\b(?:caster|castor|superfine) sugar\b/, gPerCup: 190, chart: "Baker's Special Sugar (superfine sugar, castor sugar), 1 cup 190 g" },
  { match: /\bcoconut sugar\b/, gPerCup: 154, chart: 'Coconut sugar, ½ cup 77 g' },
  { match: /^(?:white |granulated |white granulated |granulated white |cane )?sugar$|\bgranulated sugar\b/, gPerCup: 198, chart: 'Sugar (granulated white), 1 cup 198 g' },
  { match: /\bhoney\b/, gPerCup: 336, chart: 'Honey, 1 tablespoon 21 g' },
  { match: /\bmaple syrup\b/, gPerCup: 312, chart: 'Maple syrup, ½ cup 156 g' },
  { match: /\bmolasses\b/, gPerCup: 340, chart: 'Molasses, ¼ cup 85 g' },
  { match: /\bcorn syrup\b/, gPerCup: 312, chart: 'Corn syrup, 1 cup 312 g' },
  // Fats.
  { match: /\bpeanut butter\b/, gPerCup: 270, chart: 'Peanut butter, ½ cup 135 g' },
  { match: /(?<!\b(?:peanut|almond|cashew|apple|nut|cocoa|shea|sunflower|seed|pumpkin)\s)\bbutter\b(?!milk|nut|scotch)/, gPerCup: 227, chart: 'Butter, 8 tablespoons (½ cup) 113 g' },
  { match: /\bshortening\b/, gPerCup: 184, chart: 'Vegetable shortening, ¼ cup 46 g' },
  // Chocolate, oats, rice, fruit and nuts.
  { match: /\bcocoa\b(?! butter| nibs)/, gPerCup: 84, chart: 'Cocoa (unsweetened), ½ cup 42 g' },
  { match: /\bmini (?:chocolate )?chips\b/, gPerCup: 177, chart: 'Mini chocolate chips, 1 cup 177 g' },
  { match: /\bchocolate (?:chips|chunks|morsels)\b|\bchopped chocolate\b|\bchocolate,? chopped\b/, gPerCup: 170, chart: 'Chocolate Chips, 1 cup 170 g' },
  { match: /^(?!.*\bsteel[- ]cut\b).*\b(?:rolled|old[- ]fashioned|quick(?:[- ]cooking)?|porridge)? ?oats\b/, gPerCup: 89, chart: 'Oats (old-fashioned or quick-cooking), 1 cup 89 g' },
  { match: /^(?!.*\bcooked\b).*(?:\b(?:long[- ]grain|basmati|jasmine|white)(?: white)? rice\b|^(?:uncooked |dry )?rice$)/, gPerCup: 198, chart: 'Rice (long grain, dry), ½ cup 99 g' },
  { match: /\braisins\b|\bsultanas\b/, gPerCup: 149, chart: 'Raisins (loose), 1 cup 149 g' },
  { match: /\bdried cranberries\b|\bcraisins\b/, gPerCup: 114, chart: 'Cranberries (dried), ½ cup 57 g' },
  { match: /\bunsweetened shredded coconut\b|\bshredded unsweetened coconut\b/, gPerCup: 53, chart: 'Coconut (unsweetened, shredded), 1 cup 53 g' },
  { match: /\b(?:shredded|flaked|desiccated) coconut\b|\bcoconut,? (?:shredded|flaked|desiccated)\b/, gPerCup: 85, chart: 'Coconut (sweetened, shredded), 1 cup 85 g' },
  { match: /\bwalnut halves\b|\bwhole walnuts\b|\bwalnuts,? whole\b/, gPerCup: 128, chart: 'Walnuts (whole), ½ cup 64 g' },
  { match: /\bwalnuts\b/, gPerCup: 113, chart: 'Walnuts (chopped), 1 cup 113 g' },
  { match: /\bpecan halves\b|\bwhole pecans\b|\bpecans,? whole\b/, gPerCup: 105, chart: 'Pecans (whole), 1 cup 105 g' },
  { match: /\bpecans\b/, gPerCup: 114, chart: 'Pecans (diced), ½ cup 57 g' },
  { match: /\bsliced almonds\b|\balmonds,? sliced\b|\bflaked almonds\b/, gPerCup: 86, chart: 'Almonds (sliced), ½ cup 43 g' },
  { match: /\bslivered almonds\b|\balmonds,? slivered\b/, gPerCup: 114, chart: 'Almonds (slivered), ½ cup 57 g' },
  { match: /\b(?:whole )?almonds\b/, gPerCup: 142, chart: 'Almonds, whole (unblanched), 1 cup 142 g' },
  // Cheese and crumbs.
  { match: /\bparmesan\b|\bparmigiano\b/, gPerCup: 100, chart: 'Cheese (grated Parmesan), ½ cup 50 g' },
  { match: /\b(?:cheddar|mozzarella|swiss|monterey jack|jack|gruy[eè]re)(?: cheese)?\b/, gPerCup: 113, chart: 'Cheese (grated cheddar, jack, mozzarella, or Swiss), 1 cup 113 g' },
  { match: /\bpanko\b/, gPerCup: 50, chart: 'Breadcrumbs (Japanese Panko), 1 cup 50 g' },
  { match: /\bgraham cracker crumbs\b/, gPerCup: 100, chart: 'Graham cracker crumbs, 1 cup 100 g' },
  { match: /\b(?:dried |dry )?bread ?crumbs\b/, gPerCup: 112, chart: 'Breadcrumbs (dried), ¼ cup 28 g' }
]

/** Words that change what a cup weighs, so no estimate: sifted flour, cooked rice, fresh breadcrumbs. */
const NOT_WEIGHED = /\b(?:sifted|cooked|fresh(?:ly made)? bread ?crumbs|melted chocolate)\b/

/** The density row for an ingredient's name, or null when it isn't a staple the chart covers. */
export function densityFor(name: string, note = ''): Density | null {
  const n = name.toLowerCase().replace(/\s+/g, ' ').trim()
  if (!n || NOT_WEIGHED.test(`${n} ${note.toLowerCase()}`)) {
    return null
  }
  return DENSITIES.find((d) => d.match.test(n)) ?? null
}

/**
 * Metric's weight for an ingredient measured in cups (or sticks of butter), as `240 g (2 cups)`,
 * or null. Only one amount (not several mentions summed), only cups, a cup with spoons
 * (`1 cup plus 2 tbsp`) and sticks: teaspoons and tablespoons stay spoons in Metric.
 */
export function weighed(item: Pick<Ingredient, 'quantity' | 'unit' | 'name' | 'note' | 'fixed' | 'parts'>, factor: number, mode: UnitMode): { grams: string; asWritten: string } | null {
  if (mode !== 'metric' || item.parts) {
    return null
  }
  const density = densityFor(item.name, item.note)
  const f = item.fixed ? 1 : factor
  const q = item.quantity.trim()
  const unit = item.unit.trim()
  if (!density || !q) {
    return null
  }
  const ml = cupsInMl(q, unit)
  const sticks = /^sticks?$/i.test(unit) && /\bbutter\b/.test(density.chart.toLowerCase()) ? countOf(q) : null
  const grams = ml !== null ? ml.map((v) => (v * density.gPerCup) / US_CUP_ML) : sticks ? sticks.map((n) => n * STICK_G) : null
  if (!grams) {
    return null
  }
  return { grams: toMetric('mass', grams.map((g) => g * f)), asWritten: amountText(q, unit, f, 'orig') }
}

/** The amount in ml when it's in cups (`2`, `cups`; `1 cup plus 2 tbsp`), in the current region's cup; else null. */
function cupsInMl(quantity: string, unit: string): number[] | null {
  const measure = findMeasure(unit)
  if (measure?.key === 'cup') {
    const n = countOf(quantity)
    return n ? n.map((v) => v * measure.size) : null
  }
  if (!unit) {
    const two = compoundAmount(quantity)
    return two && two.kind === 'vol' && /\bcups?\b/i.test(quantity) ? [two.base] : null
  }
  return null
}

/** `2` → [2], `1½` → [1.5], `2-3` → [2, 3]; text (`a handful`) → null. */
function countOf(quantity: string): number[] | null {
  const a = parseAmount(quantity)
  const values = !a || a.kind === 'text' ? [] : a.kind === 'number' ? [a.value] : [a.from, a.to]
  return values.length && values.every((v) => v > 0) ? values : null
}

/**
 * Metric's note under the ingredients: what it does with spoons and cups and, when it showed any
 * in grams (see {@link weighed}), which ones, since those weights are estimates.
 */
export function metricFootnote(weighedNames: string[]): string {
  const names = [...new Set(weighedNames.map((n) => n.trim().toLowerCase()).filter(Boolean))]
  const rule = 'Metric keeps teaspoons and tablespoons and shows cups in ml'
  if (!names.length) {
    return `${rule}.`
  }
  const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0]
  return `${rule}, except the ${list}, shown as estimated grams beside the amount as written.`
}
