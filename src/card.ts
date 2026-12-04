/**
 * The recipe card skill's logic (skills/recipe-card/template.html, between `// BEGIN LOGIC` and
 * `// END LOGIC`): the plugin's own functions, plus the few adapters the card needs because it
 * reads a Paprika-shaped recipe (snake_case fields, newline-separated ingredient and direction
 * text) instead of the plugin's model. scripts/make-card-logic.mjs bundles this module into the
 * template as `var RC`; nothing in the plugin imports it. Display only.
 */

import {
  bookHeading, credit as bookCredit, kicker as bookKicker, loadStyle as loadStyleKey, metaLine as bookMetaLine, saveStyle as saveStyleKey, yieldLabel, type BookStyle
} from './book'
import { findDurations, formatClock, formatDuration, stepParts as tokenParts, type StepPart } from './cook'
import { DENSITIES, densityFor, metricFootnote, weighed } from './density'
import { capInitial, capShape, capShift, lineCount } from './drop-cap'
import { ANCHORS, assignRoles, CHIP_HOVER_TINT, CHIP_TINT, deriveHighlights, distinctAnchors, FIXED, freeHue, homeHues, huedAnchors, MIN_HUE_SEPARATION, ROLES } from './highlights'
import { headingTitle, isHeadingLine, splitIngredientLine } from './ingredient-line'
import { ingredientView, weighedNames } from './ingredient-view'
import { scaleHintFor as scaleHint, shownAmount } from './kitchen'
import type { Recipe } from './model'
import { AA, AA_TARGET, chroma, contrast, fitLightness, fitPage, fromOklch, hasHue, HUELESS_CHROMA, hueDistance, lightness, luminance, mixOklab, pageAccent, parseHex, searchLightness, tint, toHex, toOklch, withLightness, type Rgb } from './palette'
import { isPlural, nameFor, unitFor } from './plural'
import { displayQuantity, formatNumber, parseAmount, parseNumber, usesDecimalComma } from './quantity'
import { regionHint as recipeRegion, regionNote, usesRegionalUnits, type RegionHint } from './region'
import { yieldText } from './servings'
import { findMeasure, isLiquid, withMeasures } from './unit-table'
import {
  amountText, compoundAmount, convertTemps, convertText, dashRanges, dec, fmt, GAS_MARKS, hasConvertible, kitchenRound, pickUSMass, pickUSVolume,
  prose, roundMetric, SCALE_OPTIONS, SCANT, servingsText, tinyVolume, TINY_TSP, toMetric, toUS, UNIT_OPTIONS, type UnitMode
} from './units'
import { loadUnits as loadUnitsKey, saveUnits as saveUnitsKey } from './view-memory'

/** The recipe as render.py writes it into the card: Paprika's field names. */
export type CardRecipe = {
  name?: string
  servings?: string
  prep_time?: string
  cook_time?: string
  total_time?: string
  source?: string
  source_url?: string
  author?: string
  tags?: string[]
}

/** The card's fields in the plugin's model, for the Cookbook words (book.ts). */
function asRecipe(r: CardRecipe): Recipe {
  return {
    prepTime: r.prep_time ?? '',
    cookTime: r.cook_time ?? '',
    totalTime: r.total_time ?? '',
    source: r.source ?? '',
    sourceUrl: r.source_url ?? '',
    author: r.author ?? '',
    tags: r.tags ?? []
  } as Recipe
}

const metaLine = (r: CardRecipe, servingsShown: string): string[] => bookMetaLine(asRecipe(r), servingsShown)
const kicker = (r: CardRecipe): string => bookKicker(asRecipe(r))
const credit = (r: CardRecipe): string => bookCredit(asRecipe(r))

/** The card keeps its own keys: a chat card and the plugin's editor never share storage anyway. */
const STYLE_KEY = 'recipe-card.style'
const UNITS_KEY = 'recipe-card.units'
const loadStyle = (storage: Pick<Storage, 'getItem'> | undefined): BookStyle => loadStyleKey(storage, STYLE_KEY)
const saveStyle = (storage: Pick<Storage, 'setItem'> | undefined, style: BookStyle): void => saveStyleKey(storage, style, STYLE_KEY)
const loadUnits = (storage: Pick<Storage, 'getItem'> | undefined): UnitMode => loadUnitsKey(storage, UNITS_KEY)
const saveUnits = (storage: Pick<Storage, 'setItem'> | undefined, units: UnitMode): void => saveUnitsKey(storage, units, UNITS_KEY)

/** The card passes its locale and source URL as render.py wrote them; either may be missing. */
const regionHint = (r: { locale?: string; sourceUrl?: string }): RegionHint => recipeRegion({ locale: r.locale ?? '', sourceUrl: r.sourceUrl ?? '' })

const enDash = dashRanges
const isHeader = isHeadingLine

/** Paprika's newline-separated list in groups: a short line in ALL CAPS or ending in `:` starts one. */
function groups(text: string | undefined): { title: string; items: string[] }[] {
  const out: { title: string; items: string[] }[] = []
  let cur = { title: '', items: [] as string[] }
  for (const raw of String(text ?? '').split(/\r?\n/)) {
    const line = raw.trim()
    if (!line) {
      continue
    }
    if (isHeadingLine(line)) {
      if (cur.items.length || cur.title) {
        out.push(cur)
      }
      cur = { title: headingTitle(line), items: [] }
    } else {
      cur.items.push(line)
    }
  }
  if (cur.items.length || cur.title) {
    out.push(cur)
  }
  return out
}

/** A Paprika line as the card shows it: the amount (bold), the name, and the note written the way the author wrote it. */
/** A Paprika line read as the plugin reads one, with the note's form (`wrap`) kept for the card. */
const parseIngredientLine = (line: string) => ({ ...splitIngredientLine(line), fixed: false })

function ingredientParts(line: string, factor: number, mode: UnitMode) {
  const item = parseIngredientLine(line)
  const v = ingredientView(item, factor, mode)
  const note = !v.note ? '' : item.wrap === '(' ? ` (${v.note})` : `, ${v.note}`
  return { lead: dashRanges(v.amount.text), exact: v.amount.exact ?? '', name: dashRanges(v.name), note: dashRanges(note), item }
}

/** The card's note under the list in Metric: the plugin's, plus the credit for the weights when it shows any. */
function metricNote(names: string[]): string {
  const note = metricFootnote(names)
  return /estimated grams/.test(note) ? `${note} The weights are from King Arthur Baking’s ingredient weight chart.` : note
}

/** One step's text, already converted, with every duration a timer. */
function stepParts(text: string): StepPart[] {
  return tokenParts([{ kind: 'text', text }], 'orig')
}

/** Timer chip fill on the Cookbook page, at rest and hovered (the CSS's light-dark() pairs). */
const BOOK_TINT = { light: [0.1, 0.16], dark: [0.14, 0.2] }

/**
 * The Cookbook page in a theme: the accent is the theme's primary, or the ink when the primary is
 * a grey (or missing: `neutral`, and the page's headings take their rule); soft text and accent
 * move in lightness only, toward the ink, for AA. Takes the resolved paper, ink and soft text;
 * returns the colours to set and their contrast.
 */
function bookColors({ dark, paper, ink, soft, primary }: { dark: boolean; paper: Rgb; ink: Rgb; soft: Rgb; primary: Rgb | null }) {
  const scheme = dark ? 'dark' : 'light'
  const accentBase = pageAccent(primary, ink)
  const [chipTint, chipHoverTint] = BOOK_TINT[scheme]
  const fit = fitPage({ paper, ink, soft, accent: accentBase, chipTint, chipHoverTint })
  return {
    neutral: accentBase === ink,
    accent: fit.accent === null ? accentBase : withLightness(accentBase, fit.accent),
    soft: fit.soft === null ? null : withLightness(soft, fit.soft),
    contrast: fit.contrast
  }
}

export {
  parseNumber, parseAmount, usesDecimalComma, formatNumber, displayQuantity, fmt, dec, roundMetric, toMetric, toUS, kitchenRound,
  pickUSVolume, pickUSMass, tinyVolume, TINY_TSP, SCANT, GAS_MARKS, findMeasure, isLiquid, withMeasures,
  unitFor, nameFor, isPlural, amountText, compoundAmount, convertTemps, convertText, enDash, prose,
  parseIngredientLine, ingredientView, ingredientParts, shownAmount, scaleHint, densityFor, weighed, metricFootnote, metricNote, weighedNames, DENSITIES,
  servingsText, yieldText, hasConvertible, regionHint, usesRegionalUnits, regionNote,
  isHeader, groups, findDurations, formatClock, formatDuration,
  yieldLabel, metaLine, kicker, credit, bookHeading, loadStyle, saveStyle, loadUnits, saveUnits,
  AA, AA_TARGET, parseHex, toHex, luminance, contrast, mixOklab, tint, toOklch, fromOklch, hueDistance, chroma, HUELESS_CHROMA, hasHue,
  lightness, withLightness, searchLightness, fitLightness, fitPage, pageAccent, BOOK_TINT, bookColors,
  ROLES, ANCHORS, FIXED, MIN_HUE_SEPARATION, CHIP_TINT, CHIP_HOVER_TINT, huedAnchors, distinctAnchors, homeHues, assignRoles, freeHue, deriveHighlights,
  stepParts, capInitial, capShape, lineCount, capShift, SCALE_OPTIONS, UNIT_OPTIONS
}
