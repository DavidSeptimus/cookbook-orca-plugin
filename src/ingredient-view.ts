/**
 * One ingredient as the card, Cook mode and the printed page show it: the amount (summed,
 * scaled, converted, with the kitchen's rules), the author's equivalent beside it, the name in
 * the right number and the note, with amounts in it scaled where they belong to this ingredient.
 * Display only.
 *
 * The equivalent is the amount the author gave in parentheses or after a slash (`1 cup (2
 * sticks) butter`, `4 oz (115 g) chocolate`, `200g/7oz`); the line parser puts it first in the
 * note, as Cooklang keeps it (`@butter{1%cup}(2 sticks, softened)`), and an amount alone in a
 * note counts too (`1 cup walnuts (4 oz)`). Both scale, except a container's size (`1 can (15 oz)`
 * at 2× is `2 cans (15 oz)`). In US or Metric the card shows whichever
 * of the pair is already in that system, the author's own number, instead of converting both.
 *
 * In Metric, cups of a baking staple show an estimated weight with the cups beside it
 * (`240 g (2 cups) flour`, src/density.ts), unless the author gave a weight themselves.
 */

import type { Ingredient } from './model'
import { isUnitWord, nameFor } from './plural'
import { NUMBER_SOURCE } from './quantity'
import { shownAmount, type Shown } from './kitchen'
import { ingredientAmount } from './sums'
import { weighed } from './density'
import { countPattern, findMeasure, isContainer, isLiquid, measurePattern, MODIFIERS, withMeasures } from './unit-table'
import { amountText, convertText, type UnitMode } from './units'

export type IngredientShown = { amount: Shown; name: string; note: string }

const RANGED = `${NUMBER_SOURCE}(?:\\s*(?:-|–|—|to)\\s*${NUMBER_SOURCE})?`
/** An amount and nothing else: `2 sticks`, `about 115 g`, `7oz`. */
const AMOUNT_ONLY = new RegExp(`^(about\\s+)?(${RANGED})\\s*((?:${measurePattern(false)}|${countPattern()}))$`)
/** An equivalent at the start of a note, before a comma or semicolon. */
const NOTE_HEAD = /^([^,;]+?)\s*(?:[,;]\s*(.*))?$/
/** A leading parenthesised equivalent in a name (written that way in a Cooklang or JSON name). */
const NAME_HEAD = /^\(([^)]+)\)\s*(.*)$/
/** Amounts in a note that add to or stand in for the ingredient's own: `plus 2 tbsp`, `or 1/2 tsp table salt`, `about 2 cups`. */
const NOTE_AMOUNT = new RegExp(`(\\b(?:plus|or|about|another|additional|extra)\\s+)(${RANGED})\\s*(${measurePattern(false)}|${countPattern()})(?![A-Za-z])`, 'g')

type Equivalent = { about: string; quantity: string; unit: string }

function readAmount(text: string): Equivalent | null {
  const m = text.trim().match(AMOUNT_ONLY)
  return m ? { about: m[1] ?? '', quantity: m[2], unit: m[3] } : null
}

/**
 * A bare count after the same words (`about 1 lemon`, `or 1 red bell pepper`), up to the next
 * comma, semicolon or closing parenthesis.
 */
const NOTE_COUNT = new RegExp(`(\\b(?:plus|or|about|another|additional|extra)\\s+)(${RANGED})(\\s+)([A-Za-z][A-Za-z -]*?)(?=\\s*(?:[,;)]|$))`, 'g')
/** Size words that may stand alone after a count (`about 4 large`): they never take a plural. */
const SIZE_WORDS = new Set([...MODIFIERS, 'medium', 'whole'])

/**
 * Scales the amounts a note adds or offers instead (`plus 2 tbsp` at 2× is `plus ¼ cup`), and
 * the counts in it, in halves like any count, with the noun in the right number (`about 1 lemon`
 * at 2× is `about 2 lemons`). A size word alone stays (`about 4 large`).
 */
export function scaleNote(note: string, factor: number): string {
  if (factor === 1) {
    return note
  }
  const counted = note.replace(NOTE_COUNT, (all, lead: string, q: string, space: string, phrase: string) => {
    const first = phrase.split(/\s+/)[0]
    if (findMeasure(first) || isUnitWord(first)) {
      return all
    }
    const shown = shownAmount(q, '', factor, 'orig')
    const last = (phrase.match(/([A-Za-z]+)\s*$/) as RegExpMatchArray)[1].toLowerCase()
    return `${lead}${shown.text}${space}${SIZE_WORDS.has(last) ? phrase : nameFor(phrase, '', shown.count)}`
  })
  return counted.replace(NOTE_AMOUNT, (all, lead: string, q: string, u: string) => `${lead}${amountText(q, u, factor, 'orig')}`)
}

/** The system an amount's unit belongs to, for picking one of a pair: `us`, `met`, or null (spoons, counts). */
function systemOf(unit: string): 'us' | 'met' | null {
  const m = findMeasure(unit)
  return m && m.system !== 'spoon' ? m.system : null
}

type Item = Pick<Ingredient, 'quantity' | 'unit' | 'name' | 'note' | 'fixed' | 'parts'>

export function ingredientView(item: Item, factor: number, mode: UnitMode): IngredientShown {
  // `12 oz beer`: a liquid's ounces are fluid ounces (355 ml, not 340 g).
  return withMeasures({ liquidOunces: isLiquid(item.name) }, () => view(item, factor, mode))
}

/** The author's equivalent, read off the front of the note or name, and what's left of them. */
function splitEquivalent(item: Item, hasAmount: boolean): { name: string; note: string; equivalent: Equivalent | null } {
  if (hasAmount) {
    const fromNote = item.note.match(NOTE_HEAD)
    const fromName = item.name.match(NAME_HEAD)
    let equivalent: Equivalent | null
    if (fromNote && (equivalent = readAmount(fromNote[1]))) {
      return { name: item.name, note: fromNote[2] ?? '', equivalent }
    }
    if (fromName && item.unit.trim() && (equivalent = readAmount(fromName[1]))) {
      return { name: fromName[2], note: item.note, equivalent }
    }
  }
  return { name: item.name, note: item.note, equivalent: null }
}

/** Metric's estimated weight for cups of a baking staple, unless the author gave a weight. */
function estimate(item: Item, equivalent: Equivalent | null, factor: number, mode: UnitMode) {
  return equivalent && findMeasure(equivalent.unit)?.kind === 'mass' ? null : weighed(item, factor, mode)
}

/** The names of the ingredients Metric shows in estimated grams, for the note under the list. */
export function weighedNames(items: Item[], factor: number): string[] {
  return items.flatMap((item) =>
    withMeasures({ liquidOunces: isLiquid(item.name) }, () => {
      const { name, equivalent } = splitEquivalent(item, !!item.quantity.trim())
      return estimate(item, equivalent, factor, 'metric') ? [name] : []
    })
  )
}

function view(item: Item, factor: number, mode: UnitMode): IngredientShown {
  const amount = ingredientAmount(item, factor, mode)
  const { name, note, equivalent } = splitEquivalent(item, !!amount.text)
  const f = item.fixed ? 1 : factor
  let text = amount.text
  // A container's size is the container's: `1 can (15 oz)` at 2× is `2 cans (15 oz)`.
  const sizeFactor = isContainer(item.unit) ? 1 : f
  const scaled = (m: UnitMode) => `${equivalent?.about ?? ''}${amountText(equivalent?.quantity ?? '', equivalent?.unit ?? '', sizeFactor, m)}`
  // Metric weighs cups of baking staples (`240 g (2 cups)`), unless the author gave a weight.
  const weight = estimate(item, equivalent, factor, mode)
  if (weight) {
    text = `${weight.grams} (${[weight.asWritten, equivalent ? scaled('orig') : ''].filter(Boolean).join(', ')})`
  } else if (equivalent) {
    const target = mode === 'metric' ? 'met' : mode === 'us' ? 'us' : null
    const own = item.parts ? null : systemOf(item.unit)
    const theirs = systemOf(equivalent.unit)
    if (target && theirs === target && own && own !== target) {
      // `4 oz (115 g)` in Metric: the author's grams, not converted ounces.
      text = scaled('orig')
    } else if (!(target && own === target && theirs && theirs !== target)) {
      text = `${text} (${scaled(mode)})`
    }
  }
  return {
    amount: { ...amount, text },
    name: convertText(nameFor(name, item.unit, amount.count), mode),
    note: convertText(scaleNote(note, f), mode)
  }
}
