/**
 * Scaling and US/metric conversion for the Cook view, ported from the recipe card chat skill
 * (skills/recipe-card/template.html: UNITS, qtyUnit, convertText, convertTemps, toMetric, toUS)
 * so a recipe reads the same in chat and in the editor.
 *
 * Structured amounts (Cooklang `@x{qty%unit}`, parsed JSON and Paprika lines) go through
 * {@link amountText}; free text such as step prose and notes goes through {@link convertText}.
 * Nothing here touches the file: both the factor and the mode are view state.
 */

import { isPlural, pluralWord, singularWord, unitFor } from './plural'
import { currentRegion, findMeasure, isLiquid, MEASURES, measurePattern, regionSize, splitModifier, withMeasures, type Kind, type Measure, type Region } from './unit-table'
import { displayQuantity, NUMBER_SOURCE, parseNumber, usesDecimalComma, VULGAR_CHARS } from './quantity'

export type UnitMode = 'orig' | 'us' | 'metric'

/** The Scale dropdown, as in the recipe card chat skill. */
export const SCALE_OPTIONS: [number, string][] = [
  [0.25, '¼×'],
  [1 / 3, '⅓×'],
  [0.5, '½×'],
  [2 / 3, '⅔×'],
  [0.75, '¾×'],
  [1, '1×'],
  [1.25, '1¼×'],
  [1.5, '1½×'],
  [2, '2×'],
  [2.5, '2½×'],
  [3, '3×'],
  [4, '4×']
]

export const UNIT_OPTIONS: [UnitMode, string][] = [
  ['orig', 'As written'],
  ['us', 'US'],
  ['metric', 'Metric']
]

export type { Kind, System } from './unit-table'

/** A number as `quantity.ts` reads it (`1,5`, `.5`, `1 1/2`, `1½`), captured. */
const NUM = `(${NUMBER_SOURCE})`
const RANGE = `(?:\\s*(?:-|–|—|to)\\s*${NUM})?`
/** In running text a number starts after a space or punctuation, not inside a word or another number. */
const NUM_START = '(?<![\\p{L}\\p{N}_.,])'
/** An amount with a unit in running text: `2 cups`, `250ml`, `1,5 l`, `2 Tbsp`, `1 c.`. */
const UNIT_SRC = `${NUM_START}${NUM}${RANGE}\\s*(${measurePattern(true)})(?![A-Za-z])`
/**
 * A temperature: `350°F`, `350 °F`, `350 degrees F`, `180 degrees Celsius`, `180℃`, `-18°C`, a
 * range `180-200°C`, or a bare letter (`350F`, `180 C`) when the number is 100 or more or signed,
 * so `1 C milk` stays a cup.
 */
const TEMP_SRC =
  `${NUM_START}([-−]?)(\\d{1,3})(?:\\s*(?:-|–|—|to)\\s*([-−]?\\d{1,3}))?` +
  `(?:\\s*(?:[°º˚]\\s*|degrees?\\s*)([FCfc])(?:ahrenheit|elsius)?|\\s*([℉℃])|\\s?([FC])(?=[^A-Za-z]|$))(?![A-Za-z])`

/** Kitchen fractions, as the recipe card chat skill writes them: 1½, ⅔, 2¼. */
export function fmt(n: number): string {
  let whole = Math.floor(n + 1e-9)
  const frac = n - whole
  const opts: [number, string][] = [
    [0, ''], [1 / 8, '⅛'], [1 / 4, '¼'], [1 / 3, '⅓'], [3 / 8, '⅜'], [1 / 2, '½'],
    [5 / 8, '⅝'], [2 / 3, '⅔'], [3 / 4, '¾'], [7 / 8, '⅞'], [1, '']
  ]
  let best = opts[0]
  for (const o of opts) {
    if (Math.abs(o[0] - frac) < Math.abs(best[0] - frac)) {
      best = o
    }
  }
  if (best[0] === 1) {
    whole += 1
    best = opts[0]
  }
  if (whole === 0 && !best[1]) {
    return n > 0 ? '⅛' : '0'
  }
  return (whole ? String(whole) : '') + best[1]
}

/** `n` rounded to `step`, without trailing zeros. */
export function dec(n: number, step: number): string {
  const v = Math.round(n / step) * step
  return String(+v.toFixed(2))
}

/** How far a rounded metric amount may sit from the true one, as a share of it (Mealie's 2.5%). */
export const METRIC_TOLERANCE = 0.025
const METRIC_STEPS = [5, 2.5, 2, 1]

/**
 * A metric amount rounded to the coarsest step of 5, 2.5, 2 or 1 (at any power of ten) that
 * stays within 2.5%: 236.6 → 240, 226.8 → 225, 166.7 → 170, 78.9 → 80, 56.7 → 56, 0.333 → 0.33.
 * A step of 2.5 is used only from 25 up, so no `57.5 g`. Never 0.
 */
export function roundMetric(v: number): number {
  if (!(v > 0)) {
    return v
  }
  // Already a round number (two significant figures: 230, 1.5, 0.25): leave it, so 115 g at 2× is 230 g.
  const two = +v.toPrecision(2)
  if (Math.abs(two - v) < v * 1e-9) {
    return two
  }
  for (let power = 10 ** Math.floor(Math.log10(v)); power > v * 1e-6; power /= 10) {
    for (const s of METRIC_STEPS) {
      // 25 g and 250 ml are kitchen steps; 2.5 g (57.5 g) and 0.25 kg are not.
      if (s === 2.5 && power < 10) {
        continue
      }
      const step = s * power
      const r = Math.round(v / step) * step
      if (r > 0 && Math.abs(r - v) <= v * METRIC_TOLERANCE) {
        return +r.toPrecision(12)
      }
    }
  }
  return v
}

/** A metric number as written: `1.5`, or `1,5` when the recipe uses decimal commas. */
function metricNumber(v: number, comma: boolean): string {
  const text = String(+roundMetric(v).toPrecision(12))
  return comma ? text.replace('.', ',') : text
}

function joinRange(vals: number[], f: (v: number) => string): string {
  return vals.map(f).join('–')
}

/**
 * Millilitres or grams as metric: the unit (ml or L, g or kg) is chosen from the size, in both
 * directions, and the number rounded within 2.5% ({@link roundMetric}). A range takes one unit.
 */
export function toMetric(kind: Kind, vals: number[], comma = false, wholeCm = false): string {
  const max = Math.max(...vals.map(roundMetric))
  // Under 0.1 g (saffron, a recipe in mg) milligrams read better than 0.002 g.
  if (kind === 'mass' && max < 0.1) {
    return `${joinRange(vals, (v) => metricNumber(v * 1000, comma))} mg`
  }
  if (kind === 'vol' || kind === 'mass') {
    const [small, big] = kind === 'vol' ? ['ml', 'L'] : ['g', 'kg']
    return max >= 1000 ? `${joinRange(vals, (v) => metricNumber(v / 1000, comma))} ${big}` : `${joinRange(vals, (v) => metricNumber(v, comma))} ${small}`
  }
  if (max < 10) {
    return `${joinRange(vals, (v) => dec(Math.max(v, 1), 1))} mm`
  }
  // Pans and sizes go to whole centimetres, as tins are sold (9 x 5 in is 23 x 13 cm).
  return `${joinRange(vals, (v) => (v < 100 && !(wholeCm && v >= 40) ? dec(v / 10, 0.5) : dec(v / 10, 1)))} cm`
}

/** How far a kitchen fraction may sit from the true amount, as a share of it (Mealie's 5%). */
export const FRACTION_TOLERANCE = 0.05

/** [value, glyph, tier]: how readable a fraction is, 1 a half, 2 quarters and thirds, 4 eighths, 6 sixths. */
type Fraction = [number, string, number]
const FRACTIONS: Record<string, Fraction> = {
  '⅛': [1 / 8, '⅛', 4], '⅙': [1 / 6, '⅙', 6], '¼': [1 / 4, '¼', 2], '⅓': [1 / 3, '⅓', 2], '⅜': [3 / 8, '⅜', 4], '½': [1 / 2, '½', 1],
  '⅝': [5 / 8, '⅝', 4], '⅔': [2 / 3, '⅔', 2], '¾': [3 / 4, '¾', 2], '⅚': [5 / 6, '⅚', 6], '⅞': [7 / 8, '⅞', 4]
}
const fractions = (glyphs: string): Fraction[] => [...glyphs].map((g) => FRACTIONS[g])
/** The fractions each US measure is written in: tablespoons in halves and thirds (as cooklang-rs), cups and pounds to eighths. */
const EIGHTHS = fractions('⅛¼⅜½⅝¾⅞⅓⅔')
const ALLOWED: Record<string, Fraction[]> = {
  tsp: fractions('⅛¼⅜½⅝¾⅞⅓⅔⅙⅚'),
  tbsp: fractions('½⅓⅔'),
  cup: EIGHTHS,
  lb: EIGHTHS,
  oz: EIGHTHS,
  other: fractions('¼½¾⅓⅔')
}

type Rounded = { value: number; text: string; tier: number; error: number }

/**
 * `c` as a whole number and one of `allowed`'s fractions: the most readable one within 5%
 * (lowest tier, then nearest), or with `nearest`, the nearest whatever its error. Null when none
 * fits.
 */
export function kitchenRound(c: number, allowed: Fraction[], nearest = false): Rounded | null {
  if (!(c > 0)) {
    return null
  }
  const whole = Math.floor(c)
  const options: Rounded[] = []
  for (const w of [whole, whole + 1]) {
    for (const [f, glyph, tier] of [[0, '', 0] as Fraction, ...allowed]) {
      const value = w + f
      if (value > 0) {
        options.push({ value, text: w ? `${w}${glyph}` : glyph, tier, error: Math.abs(value - c) / c })
      }
    }
  }
  const fit = nearest ? options : options.filter((o) => o.error < FRACTION_TOLERANCE)
  fit.sort((a, b) => (nearest ? a.error - b.error : a.tier - b.tier || a.error - b.error))
  return fit[0] ?? null
}

/** A US measure the pickers may use: size in ml or g, the counts it reads well between, and its fractions. */
type Rung = { one: string; many: string; size: number; min: number; max: number; busyAbove: number; allowed: Fraction[]; crowdedAbove?: number }
const TSP = 4.92892
const OZ = 28.3495
const LB = 453.592
/** Teaspoons, tablespoons and cups in one region's sizes (US by default; 20 ml tablespoons and 250 ml cups in Australia). */
type Spoons = { tsp: Rung; tbsp: Rung; fewTbsp: Rung; cup: Rung }
const LADDERS = new Map<Region, Spoons>()

function spoons(region: Region): Spoons {
  let out = LADDERS.get(region)
  if (!out) {
    const tsp: Rung = { one: 'tsp', many: 'tsp', size: regionSize('tsp', region), min: 1 / 8, max: 6, busyAbove: Infinity, allowed: ALLOWED.tsp }
    // Past 3 tablespoons a count costs more, past 8 more again: 9 tbsp reads better as ½ cup + 1 tbsp, but a range stays 6–9 tbsp.
    const tbsp: Rung = { one: 'tbsp', many: 'tbsp', size: regionSize('tbsp', region), min: 1, max: 16, busyAbove: 3, crowdedAbove: 8, allowed: ALLOWED.tbsp }
    const cup: Rung = { one: 'cup', many: 'cups', size: regionSize('cup', region), min: 1 / 4, max: Infinity, busyAbove: Infinity, allowed: ALLOWED.cup }
    // Tablespoons before teaspoons in a compound: `2 tbsp + 2 tsp`, never `8 tbsp + 2 tsp`.
    out = { tsp, tbsp, fewTbsp: { ...tbsp, max: 3 }, cup }
    LADDERS.set(region, out)
  }
  return out
}
const OZ_RUNG: Rung = { one: 'oz', many: 'oz', size: OZ, min: 0, max: 16, busyAbove: Infinity, allowed: ALLOWED.oz }
const OZ_RUNG_TO_2LB: Rung = { ...OZ_RUNG, max: 32 }
const LB_RUNG: Rung = { one: 'lb', many: 'lb', size: LB, min: 1, max: Infinity, busyAbove: Infinity, allowed: ALLOWED.lb }

type Candidate = { text: string; cost: number; error: number }

const named = (count: string, rung: Pick<Rung, 'one' | 'many'>) => `${count} ${isPlural(shownCount(count)) ? rung.many : rung.one}`

/** Each end of `vals` (ml or g) in one rung, or null when an end is out of its range or no fraction is within 5%. */
function inRung(vals: number[], rung: Rung, rank = 0): Candidate | null {
  const counts = vals.map((v) => v / rung.size)
  const top = Math.max(...counts)
  if (Math.min(...counts) < rung.min * (1 - FRACTION_TOLERANCE) || top > rung.max * (1 + FRACTION_TOLERANCE)) {
    return null
  }
  const ends = counts.map((c) => kitchenRound(c, rung.allowed))
  if (ends.some((e) => !e)) {
    return null
  }
  const done = ends as Rounded[]
  // Larger units win ties, so the cost leans slightly toward them.
  const cost = Math.max(...done.map((e) => e.tier)) + (top > rung.busyAbove ? 2 : 0) + (top > (rung.crowdedAbove ?? Infinity) ? 4 : 0) - rank * 0.01
  return { text: named(done.map((e) => e.text).join('–'), rung), cost, error: Math.max(...done.map((e) => e.error)) }
}

/** `big` plus a whole few of `small` (`½ cup + 1 tbsp`, `2 tbsp + 2 tsp`, `1 lb 2 oz`) within 5%, cheapest first, or null. */
function compound(v: number, big: Rung, small: Rung, smallCounts: number[], joiner: string, cost: number): Candidate | null {
  let best: Candidate | null = null
  for (const n of smallCounts) {
    const head = kitchenRound((v - n * small.size) / big.size, big.allowed)
    if (!head || head.value < big.min || head.value > big.max) {
      continue
    }
    const error = Math.abs(head.value * big.size + n * small.size - v) / v
    const tail = (kitchenRound(n, ALLOWED.tsp, true) as Rounded).text
    const c = { text: `${named(head.text, big)}${joiner}${named(tail, small)}`, cost: cost + head.tier, error }
    if (error < FRACTION_TOLERANCE && (!best || c.cost < best.cost || (c.cost === best.cost && c.error < best.error))) {
      best = c
    }
  }
  return best
}

/** The cheapest candidate within 5%, else the fallback. */
function cheapest(candidates: (Candidate | null)[], fallback: () => string): string {
  const ok = candidates.filter((c): c is Candidate => !!c && c.error < FRACTION_TOLERANCE)
  ok.sort((a, b) => a.cost - b.cost || a.error - b.error)
  return ok[0]?.text ?? fallback()
}

/** The nearest count in one rung for every end, whatever the error. */
function nearestIn(vals: number[], rung: Rung, allowed = rung.allowed): string {
  return named(vals.map((v) => (kitchenRound(v / rung.size, allowed, true) as Rounded).text).join('–'), rung)
}

/** A scant measure is about a tenth short of it (`scant ½ tsp` for 0.45 tsp). */
export const SCANT = 0.9

/** `scant ½ tsp`: a spoon or cup a tenth too big, within 5% of that, when nothing plain fits. */
function scant(ml: number, ladder: Spoons): Candidate | null {
  for (const rung of [ladder.tsp, ladder.tbsp, ladder.cup]) {
    const head = kitchenRound(ml / SCANT / rung.size, rung.allowed)
    if (head && head.value >= rung.min && head.value <= rung.max) {
      return { text: `scant ${named(head.text, rung)}`, cost: 5 + head.tier, error: Math.abs(head.value * SCANT * rung.size - ml) / ml }
    }
  }
  return null
}

/**
 * US spoons and cups for an amount in ml: the unit whose number reads simplest, within 5% of
 * the exact amount (4 tsp rather than 1⅓ tbsp, 1 tbsp rather than 3 tsp, ¼ cup rather than 4
 * tbsp, 6 tbsp rather than ⅜ cup). When no single unit fits, two (`½ cup + 1 tbsp`, `2 tbsp + 2
 * tsp`, `½ tsp + a pinch`). A range takes one unit for both ends (`6–9 tbsp`, not `⅜–⅝ cup`).
 */
export function pickUSVolume(ml: number[], region: Region = 'us'): string {
  const { tsp: TSP_RUNG, tbsp: TBSP_RUNG, fewTbsp: FEW_TBSP, cup: CUP_RUNG } = spoons(region)
  const single = [TSP_RUNG, TBSP_RUNG, CUP_RUNG].map((rung, rank) => inRung(ml, rung, rank))
  const v = ml[0]
  const pairs =
    ml.length === 1
      ? [
          compound(v, CUP_RUNG, TBSP_RUNG, [1, 2, 3], ' + ', 3),
          compound(v, CUP_RUNG, TSP_RUNG, [1, 2], ' + ', 3.5),
          compound(v, FEW_TBSP, TSP_RUNG, [0.5, 1, 1.5, 2], ' + ', 3),
          scant(v, spoons(region)),
          ...([[1 / 16, 'pinch'], [1 / 32, 'smidgen']] as [number, string][]).map(([n, word]) => {
            const head = kitchenRound(v / TSP_RUNG.size - n, ALLOWED.tsp)
            const error = head ? Math.abs((head.value + n) * TSP_RUNG.size - v) / v : 1
            return head && head.value >= 1 / 8 ? { text: `${named(head.text, TSP_RUNG)} + a ${word}`, cost: 6 + head.tier, error } : null
          })
        ]
      : []
  return cheapest([...single, ...pairs], () => {
    const top = Math.max(...ml)
    return top < TBSP_RUNG.size * 0.95 ? nearestIn(ml, TSP_RUNG) : top < CUP_RUNG.size / 4 ? nearestIn(ml, TBSP_RUNG, ALLOWED.tsp) : nearestIn(ml, CUP_RUNG)
  })
}

/**
 * Ounces and pounds for an amount in g: ounces below a pound (`6 oz`, not `⅜ lb`), from a pound
 * up pounds in halves, quarters or thirds within 5% (`2¼ lb`), else pounds and ounces
 * (`1 lb 2 oz`, rather than `1⅛ lb`). A range takes one unit.
 */
export function pickUSMass(g: number[]): string {
  if (Math.max(...g) < LB * (1 - FRACTION_TOLERANCE / 2)) {
    return inRung(g, OZ_RUNG)?.text ?? named(g.map((v) => String(Math.round(v / OZ))).join('–'), OZ_RUNG)
  }
  const pounds = inRung(g, LB_RUNG)
  const mixed = g.length === 1 ? compound(g[0], LB_RUNG, OZ_RUNG, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15], ' ', 3) : null
  return cheapest([pounds, mixed], () => nearestIn(g, LB_RUNG))
}


/**
 * Below ⅛ teaspoon no measuring spoon fits, so the amount gets the kitchen's names: a scant ⅛
 * tsp, a pinch (about 1/16 tsp) or a smidgen (about 1/32 tsp), never a rounded-up ⅛ and never 0.
 * Each name covers the teaspoons from its first number up to its second; the bands meet halfway
 * (on a log scale) between the named sizes. Dash, pinch and smidgen as ⅛, 1/16 and 1/32 tsp are
 * the US measuring-spoon convention, not a NIST definition.
 */
export const TINY_TSP: Record<string, [number, number]> = {
  smidgen: [0, 1 / 16 / Math.SQRT2],
  pinch: [1 / 16 / Math.SQRT2, 1 / 8 / Math.SQRT2],
  'scant ⅛ tsp': [1 / 8 / Math.SQRT2, (1 / 8) * 0.95]
}

/** The name for an amount below ⅛ tsp ({@link TINY_TSP}), or null at ⅛ tsp and above. */
export function tinyVolume(ml: number): string | null {
  const tsp = ml / TSP
  return Object.entries(TINY_TSP).find(([, [from, to]]) => tsp >= from && tsp < to)?.[0] ?? null
}

/** Grams this small have no useful ounce figure (½ oz is 14 g), so US mode keeps them in grams. */
const SMALL_GRAMS = 14

/**
 * An amount in ml, g or mm in US measures. Spoons and cups are US-sized with `usSpoons`
 * (US mode), else the current region's (as written, and tablespoons kept in Metric).
 */
export function toUS(kind: Kind, vals: number[], usSpoons = true): string {
  const max = Math.max(...vals)
  if (kind === 'vol') {
    return (vals.length === 1 ? tinyVolume(vals[0]) : null) ?? pickUSVolume(vals, usSpoons ? 'us' : currentRegion())
  }
  if (kind === 'mass') {
    return max < SMALL_GRAMS ? toMetric('mass', vals) : pickUSMass(vals)
  }
  // Lengths in inches to eighths within 5% (20 cm is 8 in), else the nearest eighth.
  return `${joinRange(vals, (v) => (kitchenRound(v / 25.4, EIGHTHS) ?? (kitchenRound(v / 25.4, EIGHTHS, true) as Rounded)).text)} in`
}

/** Which unit of the shared table (`src/unit-table.ts`) `unit` is, or -1. */
export function unitIndex(unit: string): number {
  const m = findMeasure(unit)
  return m ? MEASURES.findIndex((x) => x.key === m.key) : -1
}

/** A unit's system, dimension and size in ml, g or mm, or null when the card doesn't convert it (for src/sums.ts). */
export function unitInfo(unit: string): Pick<Measure, 'system' | 'kind' | 'size'> | null {
  return findMeasure(unit)
}

/** The plural of a shown amount follows the number as shown (`1 cup` for 250 ml), not the exact value. */
function shownCount(text: string): number[] {
  return text.split('–').map((t) => parseNumber(t) ?? 0)
}

/**
 * The chat skill's `qtyUnit`: values (already scaled by `factor`) in unit `ui`, shown for `mode`.
 * `written` is what to show when nothing changes.
 */
function measure(vals: number[], unit: Measure, unitWritten: string, factor: number, mode: UnitMode, written: string, comma = false): string {
  const { key, system, kind, size } = unit
  const want = mode === 'metric' ? 'met' : mode === 'us' ? 'us' : null
  // Another region's cup, tablespoon or pint isn't the US one, so US mode converts it.
  const foreign = want === 'us' && unit.regional
  // Spoons are used in both systems, so they stay spoons.
  if (!foreign && (!want || want === system || system === 'spoon')) {
    if (factor === 1) {
      return written
    }
    // Scaled spoons and cups pick the handiest measure: ⅔ tbsp -> 2 tsp, 4 tbsp -> ¼ cup.
    if (kind === 'vol' && (system === 'spoon' || key === 'cup')) {
      const ml = vals.map((v) => v * size)
      if (want === 'met' && Math.max(...ml) >= 59) {
        return toMetric('vol', ml)
      }
      return toUS('vol', ml, want === 'us')
    }
    // A scaled metric amount picks g or kg (ml or L) by its size: 1 kg at ¼× is 250 g.
    if (system === 'met' && kind !== 'len') {
      return toMetric(kind, vals.map((v) => v * size), comma)
    }
    if (system === 'met') {
      const nums = joinRange(vals, (v) => metricNumber(v, comma))
      return `${nums} ${unitFor(unitWritten, shownCount(nums))}`
    }
    // Scaled ounces and pounds: ounces below a pound, else pounds or pounds and ounces.
    if (kind === 'mass') {
      // Ounces as written stay ounces up to 2 lb (`16 oz cream cheese`, `24 oz`), as packs are sold.
      const ounces = key === 'oz' && Math.max(...vals) <= 32 ? inRung(vals.map((v) => v * size), OZ_RUNG_TO_2LB) : null
      const picked = ounces?.text ?? pickUSMass(vals.map((v) => v * size))
      // Still in the author's unit: keep their word for it (`4 lbs`, `1¼ pounds`).
      const same = picked.match(/^(\S+) (lb|oz)$/)
      return same && same[2] === key ? `${same[1]} ${unitFor(unitWritten, shownCount(same[1]))}` : picked
    }
    // Pints, quarts, gallons and fl oz keep their unit while a common fraction is within 5%.
    const ends = vals.map((v) => kitchenRound(v, ALLOWED.other))
    if (kind === 'vol' && ends.some((e) => !e)) {
      return pickUSVolume(vals.map((v) => v * size), want === 'us' ? 'us' : currentRegion())
    }
    const nums = kind === 'vol' ? ends.map((e) => (e as Rounded).text).join('–') : joinRange(vals, fmt)
    return `${nums} ${unitFor(unitWritten, shownCount(nums))}`
  }
  const base = vals.map((v) => v * size)
  return want === 'met' ? toMetric(kind, base, comma) : toUS(kind, base)
}

/** A {@link TEMP_SRC} match's values and scale, or null for a bare letter that isn't a temperature. */
function readTemp(m: string[]): { values: number[]; scale: 'F' | 'C' } | null {
  const [sign, n, to, letter, glyph, bare] = m
  const signed = (s: string) => Number(s.replace('−', '-'))
  const values = [signed(sign + n), ...(to ? [signed(to)] : [])]
  if (bare && !sign && Number(n) < 100) {
    return null
  }
  const scale = (letter ?? bare ?? (glyph === '℉' ? 'F' : 'C')).toUpperCase() as 'F' | 'C'
  return { values, scale }
}

/**
 * °F and °C, rounded for the kitchen. An oven temperature (`oven`) follows the oven convention:
 * °C to the nearest 10 (350°F is 180°C, 400°F is 200°C, 425°F is 220°C) and °F to the nearest 25
 * (180°C is 350°F). Others (oil, sugar, meat, a fridge) go to the nearest 5.
 */
export function convertTemps(text: string, mode: UnitMode, oven = false): string {
  if (mode === 'orig') {
    return text
  }
  return text.replace(new RegExp(TEMP_SRC, 'gu'), (all, ...m: string[]) => {
    const temp = readTemp(m)
    if (!temp) {
      return all
    }
    if (mode === 'metric' && temp.scale === 'F') {
      return `${joinRange(temp.values, (t) => dec(((t - 32) * 5) / 9, oven ? 10 : 5))}°C`
    }
    if (mode === 'us' && temp.scale === 'C') {
      return `${joinRange(temp.values, (t) => {
        const f = (t * 9) / 5 + 32
        return dec(f, f >= 250 || oven ? 25 : 5)
      })}°F`
    }
    return all
  })
}

/** Step and note text as shown: units converted, number ranges with an en dash (`30–35`). */
export function prose(text: string, units: UnitMode): string {
  return dashRanges(convertText(text, units))
}

/** A number in running text: `12`, `1.5`, `1,5`, `1/2`, `1 1/2`, `1½`, `½`. */
const PROSE_NUMBER = `(?:\\d+ \\d+\\/\\d+|\\d*[${VULGAR_CHARS}]|\\d+\\/\\d+|\\d+(?:[.,]\\d+)?)`
const PROSE_RANGE = new RegExp(
  `(?<![\\p{L}\\p{N}_.,/:=\\-–])(?<![-–]\\s)(${PROSE_NUMBER})\\s?-\\s?(${PROSE_NUMBER})(?![\\p{N}_]|[.,/:]\\p{N}|\\s?[-–]\\s?\\p{N})`,
  'gu'
)

/**
 * Hyphens between two numbers become en dashes, but only for a range: `30-35 minutes`,
 * `2-3 cloves`, `10 - 12`, `1/2-3/4 cup`, `½-1 tsp`, `10-11am`, `2-3-inch`. A range is exactly two
 * numbers and one hyphen, standing apart from letters, digits and code, and the first number is
 * smaller than the second. So dates (`2024-01-15`, `15-01-2024`, `1-15-24`), phone numbers and
 * IDs (`555-123-4567`), zero-padded numbers (`01-15`), scores and seasons (`3-1`, `2023-24`),
 * clock times (`10:30-11:00`), numbers in words or links (`B12-15`, `/recipe/12-34`) and
 * anything in backticks keep their hyphens. The recipe card chat skill applies the same rule.
 */
export function dashRanges(text: string): string {
  return text
    .split(/(`[^`]*`)/)
    .map((part, i) =>
      i % 2
        ? part
        : part.replace(PROSE_RANGE, (all, from: string, to: string) => {
            const a = parseNumber(from)
            const b = parseNumber(to)
            const padded = /^0\d/.test(from) || /^0\d/.test(to)
            return a !== null && b !== null && a < b && !padded ? `${from}–${to}` : all
          })
    )
    .join('')
}

/** Converts measures and temperatures anywhere in running text, without scaling. */
export function convertText(text: string, mode: UnitMode): string {
  if (mode === 'orig' || !text) {
    return text
  }
  const target = mode === 'metric' ? 'met' : 'us'
  const spans = amountSpans(text)
  let out = ''
  let pos = 0
  for (let i = 0; i < spans.length; i++) {
    const a = spans[i]
    const b = spans[i + 1]
    out += text.slice(pos, a.start)
    pos = a.end
    // The author's pair, `375°F (190°C)` or `200g/7oz`: show the one already in the target system.
    const pair = b && text.slice(a.end, b.start).match(/^\s*(?:\(\s*|\/\s*)$/)
    const close = pair && pair[0].includes('(') ? text.slice(b.end).match(/^\s*\)/) : pair ? [''] : null
    if (b && pair && close && a.system !== b.system && a.system && b.system && (a.system === target || b.system === target)) {
      out += (a.system === target ? a : b).text
      pos = b.end + close[0].length
      i++
      continue
    }
    const shown = a.convert(mode)
    out = shown === a.text ? out : article(out, shown)
    out += shown
  }
  return glossOven(out + text.slice(pos), mode)
}

/** `a` or `an` before a converted size: `an 8-inch pan`, `a 20-cm pan`, `an 18-cm tin`. */
function article(before: string, shown: string): string {
  const m = before.match(/\b([Aa])(n?)(\s+)$/)
  if (!m) {
    return before
  }
  const an = /^(?:8|11(?!\d)|18(?!\d)|1[18]\d{2}(?!\d)|8\d*)/.test(shown) || /^[aeiou]/i.test(shown)
  return before.slice(0, before.length - m[0].length) + m[1] + (an ? 'n' : '') + m[3]
}

type Span = { start: number; end: number; text: string; system: 'us' | 'met' | null; convert: (mode: UnitMode) => string }

/**
 * Every temperature and measure in running text, in order. Temperatures are found first, so
 * `180 C` is never 180 cups, and two measures of one kind side by side are one amount
 * (`1 lb 2 oz`, `1 cup plus 2 tbsp`).
 */
function amountSpans(text: string): Span[] {
  const spans: Span[] = []
  const parts = splitTemps(text)
  let offset = 0
  parts.forEach((part, i) => {
    if (i % 2) {
      const m = part.match(new RegExp(TEMP_SRC, 'u'))
      const temp = m && readTemp(m.slice(1))
      const oven = ovenAt(text, offset)
      spans.push({ start: offset, end: offset + part.length, text: part, system: temp?.scale === 'F' ? 'us' : 'met', convert: (mode) => convertTemps(part, mode, oven) })
    } else {
      // Pans and sizes first (`9x13-inch`, `8-inch`, `14-ounce`), then plain measures where they don't overlap.
      const sized = sizeSpans(part, offset)
      spans.push(...sized.filter((sp) => sp.start < offset + part.length && sp.end <= offset + part.length))
      const taken = (from: number, to: number) => sized.some((sp) => from < sp.end && to > sp.start)
      for (const m of part.matchAll(new RegExp(UNIT_SRC, 'gu'))) {
        const found = findMeasure(m[3])
        if (!found || m.index === undefined || taken(offset + m.index, offset + m.index + m[0].length)) {
          continue
        }
        // `Add 12 oz beer`: ounces of a liquid are fluid ounces.
        const unit = found.key === 'oz' && found.kind === 'mass' && isLiquid(liquidAfter(part.slice(m.index + m[0].length))) ? (withMeasures({ liquidOunces: true }, () => findMeasure(m[3])) as Measure) : found
        const vals = [parseNumber(m[1]) ?? 0, ...(m[2] ? [parseNumber(m[2]) ?? 0] : [])]
        const start = offset + m.index
        const prev = spans[spans.length - 1]
        const between = prev ? text.slice(prev.end, start) : ''
        const two = prev && /^\s*(?:plus\s+|\+\s*|and\s+)?$/.test(between) ? compoundAmount(text.slice(prev.start, start + m[0].length)) : null
        if (two) {
          const written = text.slice(prev.start, start + m[0].length)
          spans[spans.length - 1] = { ...prev, end: start + m[0].length, text: written, convert: (mode) => compoundText(two, 1, mode, written) }
          continue
        }
        spans.push({
          start,
          end: start + m[0].length,
          text: m[0],
          system: unit.system === 'spoon' ? null : unit.system,
          convert: (mode) => measure(vals, unit, m[3], 1, mode, m[0], usesDecimalComma(m[0]))
        })
      }
    }
    offset += part.length
  })
  return spans.sort((a, b) => a.start - b.start)
}

/** The words naming what an amount in running text measures: `beer` in `12 oz cold beer, then`. */
function liquidAfter(rest: string): string {
  return rest.match(/^\s+(?:of\s+)?((?:[\p{L}-]+\s+){0,2}[\p{L}-]+)/u)?.[1] ?? ''
}

/** `9x13-inch`, `9 x 13 in.`, `23 x 33 cm`: every number of a pan's size, in one unit. */
const DIMENSION_SRC = `${NUM_START}${NUM}\\s*[x×]\\s*${NUM}(?:\\s*[x×]\\s*${NUM})?(\\s*-\\s*|\\s*)((?:${measurePattern(false)}))(?![A-Za-z])`
/** `8-inch`, `2-3-inch`, `14-ounce`, `4-lb`, `2-quart`, `23-cm`: a size written as an adjective. */
const HYPHEN_SRC = `${NUM_START}${NUM}(?:\\s*(?:-|–)\\s*${NUM})?-((?:${measurePattern(false)}))(?![A-Za-z])`

function sizeSpans(part: string, offset: number): Span[] {
  const out: Span[] = []
  for (const m of part.matchAll(new RegExp(DIMENSION_SRC, 'gu'))) {
    const unit = findMeasure(m[5])
    if (!unit || unit.kind !== 'len' || m.index === undefined) {
      continue
    }
    const vals = [m[1], m[2], m[3]].filter(Boolean).map((n) => (parseNumber(n as string) ?? 0) * unit.size)
    const sep = m[0].match(/\s*[x×]\s*/)?.[0] ?? 'x'
    const hyphen = m[4].includes('-')
    const written = m[0]
    out.push({
      start: offset + m.index,
      end: offset + m.index + m[0].length,
      text: written,
      system: unit.system === 'spoon' ? null : unit.system,
      convert: (mode) => {
        const want = mode === 'metric' ? 'met' : 'us'
        if (want === unit.system) {
          return written
        }
        const each = vals.map((v) => (want === 'met' ? toMetric('len', [v], false, true) : toUS('len', [v])))
        const symbol = each[0].split(' ')[1]
        return `${each.map((e) => e.split(' ')[0]).join(sep)}${hyphen ? '-' : ' '}${symbol}`
      }
    })
  }
  for (const m of part.matchAll(new RegExp(HYPHEN_SRC, 'gu'))) {
    const unit = findMeasure(m[3])
    const start = offset + (m.index ?? 0)
    if (!unit || m.index === undefined || out.some((sp) => start < sp.end && start + m[0].length > sp.start)) {
      continue
    }
    const vals = [m[1], m[2]].filter(Boolean).map((n) => parseNumber(n as string) ?? 0)
    const written = m[0]
    out.push({
      start,
      end: start + written.length,
      text: written,
      system: unit.system === 'spoon' ? null : unit.system,
      convert: (mode) => {
        const want = mode === 'metric' ? 'met' : 'us'
        if (want === unit.system || unit.system === 'spoon') {
          return written
        }
        const base = vals.map((v) => v * unit.size)
        const shown = want === 'met' ? toMetric(unit.kind, base, usesDecimalComma(written), true) : toUS(unit.kind, base)
        // `23-cm tin`, `400-g can`; two measures (`1 lb 2 oz`) stay apart.
        if (!/^\S+ \S+$/.test(shown)) {
          return shown
        }
        return shown.replace(/ in$/, ' inch').replace(' ', '-')
      }
    })
  }
  return out
}

/** `gas mark 4` and `a moderate oven` with the temperature beside them, where the text gives none. */
function glossOven(text: string, mode: UnitMode): string {
  if (mode === 'orig' || splitTemps(text).length > 1) {
    return text
  }
  const gloss = ([c, f]: [number, number]) => (mode === 'metric' ? `${c}°C` : `${f}°F`)
  let out = text.replace(new RegExp(GAS_SRC, 'gu'), (all: string, mark: string) => (GAS_MARKS[mark] ? `${all} (${gloss(GAS_MARKS[mark])})` : all))
  for (const [re, c, f] of OVEN_NAMES) {
    out = out.replace(re, (all) => `${all} (${gloss([c, f])})`)
  }
  return out
}

/** Words that put a temperature in an oven. */
const OVEN_WORDS = /\b(?:oven|preheat|pre-heat|bake[ds]?|baking|roast(?:ed|ing|s)?|gas(?:\s+mark)?|fan|broil)\b/i

/** True when the sentence around `index` is about an oven. */
function ovenAt(text: string, index: number): boolean {
  const start = Math.max(text.lastIndexOf('. ', index), text.lastIndexOf('; ', index), -1) + 1
  const next = text.slice(index).search(/[.;](?:\s|$)/)
  return OVEN_WORDS.test(text.slice(start, next < 0 ? undefined : index + next))
}

/** UK gas marks as °C and °F (Wikipedia, Gas mark; each mark from 1 adds 25°F). */
export const GAS_MARKS: Record<string, [number, number]> = {
  '¼': [110, 225], '1/4': [110, 225], '½': [120, 250], '1/2': [120, 250], '1': [140, 275], '2': [150, 300], '3': [170, 325],
  '4': [180, 350], '5': [190, 375], '6': [200, 400], '7': [220, 425], '8': [230, 450], '9': [240, 475], '10': [260, 500]
}
const GAS_SRC = '\\b[Gg]as(?:\\s+[Mm]ark)?\\s*(10|[1-9]|¼|½|1\\/4|1\\/2)(?![\\p{N}/])'
/** Old oven words, glossed the same way. */
const OVEN_NAMES: [RegExp, number, number][] = [
  [/\b(?:very\s+(?:slow|cool)|very\s+low)\s+oven\b/i, 120, 250],
  [/\b(?:slow|cool|low)\s+oven\b/i, 150, 300],
  [/\b(?:moderately\s+slow)\s+oven\b/i, 160, 325],
  [/\bmoderate(?:ly)?\s+oven\b/i, 180, 350],
  [/\b(?:moderately\s+hot|fairly\s+hot)\s+oven\b/i, 190, 375],
  [/\b(?<!very\s)hot\s+oven\b/i, 220, 425],
  [/\bvery\s+hot\s+oven\b/i, 240, 475]
]

/** Text split around its temperatures: odd parts are temperatures. */
function splitTemps(text: string): string[] {
  const out: string[] = []
  let last = 0
  for (const m of text.matchAll(new RegExp(TEMP_SRC, 'gu'))) {
    if (readTemp(m.slice(1)) && m.index !== undefined) {
      out.push(text.slice(last, m.index), m[0])
      last = m.index + m[0].length
    }
  }
  out.push(text.slice(last))
  return out
}

/**
 * A structured amount (quantity and unit as the format stores them), scaled and converted.
 * Fixed amounts (Cooklang `{=1%tsp}`) convert but never scale.
 */
export function amountText(quantity: string, unit: string, factor: number, mode: UnitMode, fixed = false): string {
  const q = quantity.trim()
  // `2#` is two pounds; the card says so.
  const u = unit.trim() === '#' ? 'lb' : unit.trim()
  const f = fixed ? 1 : factor
  const parts = q.match(new RegExp(`^${NUM}${RANGE}$`, 'u'))
  const two = parts || u ? null : compoundAmount(q)
  if (two) {
    return compoundText(two, f, mode, q)
  }
  if (!parts) {
    // Text such as `a pinch`, or no quantity at all: only the unit can convert.
    return [q, convertText(u, mode)].filter(Boolean).join(' ')
  }
  const vals = [(parseNumber(parts[1]) ?? 0) * f]
  if (parts[2]) {
    vals.push((parseNumber(parts[2]) ?? 0) * f)
  }
  const written = [displayQuantity(q), u].filter(Boolean).join(' ')
  const unitDef = findMeasure(u)
  if (unitDef) {
    return measure(vals, unitDef, u, f, mode, written, usesDecimalComma(q))
  }
  // `2 heaped tbsp`: the number scales in the written unit (a heaped ¼ cup isn't a thing), and
  // a converted amount keeps the word in front (`heaping 240 ml`).
  const modified = splitModifier(u)
  const inner = modified && findMeasure(modified.rest)
  if (modified && inner) {
    const want = mode === 'metric' ? 'met' : mode === 'us' ? 'us' : null
    if (!want || want === inner.system || inner.system === 'spoon') {
      const nums = f === 1 ? displayQuantity(q) : joinRange(vals, inner.system === 'met' ? (v) => metricNumber(v, usesDecimalComma(q)) : fmt)
      return `${nums} ${unitFor(u, f === 1 ? shownCount(displayQuantity(q)) : shownCount(nums))}`
    }
    return `${modified.modifier} ${measure(vals, inner, modified.rest, f, mode, written, usesDecimalComma(q))}`
  }
  const nums = f === 1 ? displayQuantity(q) : joinRange(vals, fmt)
  return [nums, convertText(unitFor(u, f === 1 ? vals : shownCount(nums)), mode)].filter(Boolean).join(' ')
}

const COMPOUND = new RegExp(`^${NUM}\\s*(${measurePattern(false)})\\s*(?:plus\\s+|\\+\\s*|and\\s+)?${NUM}\\s*(${measurePattern(false)})$`, 'u')

/** `1 lb 2 oz`, `1 cup plus 2 tbsp`, `1 kg 200 g`: two measures of one kind, as their total in ml or g. */
export function compoundAmount(quantity: string): { kind: Kind; system: Measure['system']; base: number } | null {
  const m = quantity.trim().match(COMPOUND)
  const a = m && findMeasure(m[2])
  const b = m && findMeasure(m[4])
  if (!m || !a || !b || a.kind !== b.kind) {
    return null
  }
  const base = (parseNumber(m[1]) ?? 0) * a.size + (parseNumber(m[3]) ?? 0) * b.size
  return { kind: a.kind, system: a.system === 'spoon' ? b.system : a.system, base }
}

/** A compound amount scaled and shown in its own system (`1 lb 2 oz` at 2× is `2 lb 4 oz`) or converted (`510 g`). */
function compoundText(two: NonNullable<ReturnType<typeof compoundAmount>>, factor: number, mode: UnitMode, written: string): string {
  const want = mode === 'metric' ? 'met' : mode === 'us' ? 'us' : two.system
  if (factor === 1 && (want === two.system || two.system === 'spoon')) {
    return written
  }
  const base = [two.base * factor]
  return want === 'met' && two.kind !== 'len' ? toMetric(two.kind, base) : toUS(two.kind, base)
}

/** The amount's numbers after scaling (both ends of a range); empty for text or no amount. */
export function scaledCount(quantity: string, factor: number, fixed = false): number[] {
  const parts = quantity.trim().match(new RegExp(`^${NUM}${RANGE}$`, 'u'))
  if (!parts) {
    return []
  }
  const f = fixed ? 1 : factor
  return [parts[1], parts[2]].filter(Boolean).map((p) => (parseNumber(p as string) ?? 0) * f)
}

const COUNT_WORDS: Record<string, number> = {
  a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12
}
/** A yield's leading count: `4`, `Makes 12`, `Makes about 3`, `One`, `Yield: 2-3`. */
const YIELD_HEAD = new RegExp(
  `^(\\s*(?:(?:makes|yields?|serves)\\s*:?\\s*)?(?:about\\s+|approx(?:\\.|imately)?\\s+)?)(${NUM}${RANGE}|${Object.keys(COUNT_WORDS).join('|')})(?![\\p{L}\\p{N}])`,
  'iu'
)
/** Sizes before the thing counted, never scaled: `9-inch`, `9x13`, `(2-inch)`, `x 1 lb`, `400 g`. */
const SIZE_WORD = new RegExp(`^\\s*(?:\\([^)]*\\)|[x×]\\s*${NUMBER_SOURCE}\\s*(?:${measurePattern(true)})|${NUMBER_SOURCE}(?:\\s*[x×]\\s*${NUMBER_SOURCE})*(?:-?\\s*(?:${measurePattern(false)})(?![A-Za-z])|-[A-Za-z]+)?)\\.?`, 'u')
/** A count in parentheses after it: `(10 slices)`, `(about 24 pieces)`. */
const YIELD_PAREN = new RegExp(`\\(\\s*((?:about\\s+)?)(${NUMBER_SOURCE}(?:\\s*(?:-|–|—|to)\\s*${NUMBER_SOURCE})?)\\s+([A-Za-z]+)(?![-\\w])`, 'gu')

/** The last word of a counted noun in the number shown: `loaf` at 2 is `loaves`, `cookies` at 1 is `cookie`. */
function countedNoun(phrase: string, count: number[]): string {
  const m = phrase.match(/^(.*?)([A-Za-z]+)(\s*)$/)
  if (!m || /^dozens?$/i.test(m[2])) {
    return phrase
  }
  const next = isPlural(count) ? pluralWord(m[2]) : singularWord(m[2])
  return next ? `${m[1]}${next}${m[3]}` : phrase
}

/**
 * The yield, scaled and converted. Only the leading count scales (`1 loaf` at 2× is `2
 * loaves`, `One 9x13 cake` is `2 9x13 cakes`), never a size joined to the thing (`9-inch`,
 * `9x13`, `x 1 lb`), and the noun follows the number. A leading amount is an amount (`Makes
 * about 3 cups` at 2× is `about 6 cups`). A count in parentheses scales too (`(10 slices)`).
 */
export function servingsText(servings: string, factor: number, mode: UnitMode): string {
  const head = factor === 1 ? null : servings.match(YIELD_HEAD)
  if (!head) {
    return convertText(servings, mode)
  }
  const [lead, intro, count] = head
  const rest = servings.slice(lead.length)
  const unit = rest.match(new RegExp(`^\\s*(${measurePattern(true)})(?![A-Za-z])`, 'u'))
  if (unit && !COUNT_WORDS[count.toLowerCase()]) {
    return `${intro}${amountText(count, unit[1], factor, mode)}${convertText(rest.slice(unit[0].length), mode)}`
  }
  const vals = scaledCount(count, factor)
  const scaled = vals.length ? vals : [(COUNT_WORDS[count.toLowerCase()] ?? 0) * factor]
  const word = Object.keys(COUNT_WORDS).find((w) => COUNT_WORDS[w] === scaled[0] && w.length > 2)
  // `One` stays a word: `Two 9x13 cakes`.
  const asWord = !vals.length && word && Number.isInteger(scaled[0])
  const shown = asWord ? (count[0] === count[0].toUpperCase() ? word[0].toUpperCase() + word.slice(1) : word) : joinRange(scaled, fmt)
  // The thing counted: past any sizes, up to a bracket, comma or `of`.
  let sizes = ''
  let tail = rest
  for (let size = tail.match(SIZE_WORD); size && size[0].trim(); size = tail.match(SIZE_WORD)) {
    sizes += size[0]
    tail = tail.slice(size[0].length)
  }
  const nounEnd = tail.search(/\s*(?:[(,;]|\bof\b|$)/)
  const noun = countedNoun(tail.slice(0, nounEnd), asWord ? scaled : shownCount(shown))
  const after = tail.slice(nounEnd).replace(YIELD_PAREN, (all, about: string, n: string, word: string) => {
    if (findMeasure(word)) {
      return all
    }
    const inner = joinRange(scaledCount(n, factor), fmt)
    return `(${about}${inner} ${countedNoun(word, shownCount(inner))}`
  })
  return convertText(`${intro}${shown}${sizes}${noun}${after}`, mode)
}

/** True when the Units dropdown would change something in this text. */
export function hasConvertible(text: string): boolean {
  const parts = splitTemps(text)
  if (parts.length > 1) {
    return true
  }
  // Pans and sizes (`9x13-inch`, `8-inch`), gas marks and oven words convert too.
  if (sizeSpans(text, 0).some((sp) => sp.system) || new RegExp(GAS_SRC, 'u').test(text) || OVEN_NAMES.some(([re]) => re.test(text))) {
    return true
  }
  // Spoons stay spoons in both systems, so they alone give the dropdown nothing to do.
  for (const m of text.matchAll(new RegExp(UNIT_SRC, 'gu'))) {
    if (findMeasure(m[3])?.system !== 'spoon') {
      return true
    }
  }
  return false
}
