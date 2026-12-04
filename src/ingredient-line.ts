/** Free-text ingredient lines (`2 cups flour, sifted`), as schema.org and Paprika store them. */

import type { IngredientValue } from './model'
import { LEADING_AMOUNT, NUMBER_SOURCE } from './quantity'
import { countPattern, findMeasure, measurePattern, modifierPattern } from './unit-table'

/**
 * A unit after the amount: a measure or a count unit from the shared table, maybe with a
 * modifier in front (`heaped tbsp`), ignoring case except `T` (tbsp) and `t` (tsp).
 */
const UNIT_RE = new RegExp(`^((?:${modifierPattern()}\\s+)?(?:${measurePattern(false)}|${countPattern()}))(?=[\\s/]|$)`)
/** An amount with a unit: `2 sticks`, `115 g`, `7oz`, `1-2 cups`. */
export const AMOUNT_SOURCE = `${NUMBER_SOURCE}(?:\\s*(?:-|–|—|to)\\s*${NUMBER_SOURCE})?\\s*(?:${measurePattern(false)}|${countPattern()})`
/** The author's equivalent right after the unit: `1 cup (2 sticks) butter`, `4 oz (115 g) chocolate`, `200g/7oz chocolate`. */
const ALT_PAREN = new RegExp(`^\\(\\s*((?:about\\s+)?${AMOUNT_SOURCE})\\s*\\)\\s*`)
const ALT_SLASH = new RegExp(`^\\/\\s*(${AMOUNT_SOURCE})(?=\\s|$)\\s*`)
/** A second measure of the same kind: `1 lb 2 oz`, `1 cup plus 2 tbsp`, `1 kg 200 g`. */
const SECOND = new RegExp(`^((?:plus\\s+|\\+\\s*|and\\s+)?)(${NUMBER_SOURCE})\\s*(${measurePattern(false)})(?=\\s|$)\\s*`)
/** A size written before a count unit, joined (`14-ounce`, `400g`) or not (`28 oz`). */
const SIZE_BEFORE_COUNT = new RegExp(`^${NUMBER_SOURCE}(?:-|\\s*)(?:${measurePattern(false)})\\.?\\s+(?=(?:${countPattern()})(?:[\\s/]|$))`)
/** `1 knob of ginger`, `2 cups of flour`: the `of` belongs to neither. */
const OF = /^of\s+/i

/** The first comma outside parentheses, or -1: `soy sauce (NOT dark soy, Note 1)` has none. */
function topComma(text: string): number {
  let depth = 0
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (c === '(') {
      depth++
    } else if (c === ')') {
      depth = Math.max(0, depth - 1)
    } else if (c === ',' && !depth) {
      return i
    }
  }
  return -1
}

/** Splits a line into quantity, unit, name and note; anything unclear stays in the name. */
export function parseIngredientLine(line: string): IngredientValue {
  const { wrap: _, ...value } = splitIngredientLine(line)
  return value
}

/**
 * parseIngredientLine, and how the author wrote the note: after a comma (`,`), in a closing
 * parenthesis (`(`), or no note (empty), so the chat card can show it the same way.
 */
export function splitIngredientLine(line: string): IngredientValue & { wrap: ',' | '(' | '' } {
  let rest = line.trim()
  let quantity = ''
  let unit = ''
  let equivalent = ''
  const amount = rest.match(LEADING_AMOUNT)
  if (amount && (rest.length === amount[0].length || /^[\sa-zA-Z(#]/.test(rest.slice(amount[0].length)))) {
    quantity = amount[0].trim()
    rest = rest.slice(amount[0].length).trimStart()
    // A size belongs with the unit: `1 (14 oz) can tomatoes`, `2 x 400 g tins chickpeas`.
    const paren = rest.match(/^\([^)]*\)\s*/)
    const times = paren ? null : rest.match(/^[x×]\s*\d+(?:[.,]\d+)?\s*(?:g|kg|ml|l|oz|lb)?\.?\s+/i)
    // `1 14-ounce can`, `2 400g tins`, `1 2-inch piece`: a size before a count unit.
    const sized = paren || times ? null : rest.match(SIZE_BEFORE_COUNT)
    const size = paren ?? times ?? sized
    const afterSize = size ? rest.slice(size[0].length) : rest
    const unitMatch = afterSize.match(UNIT_RE)
    if (unitMatch && afterSize.length > unitMatch[0].length) {
      unit = ((size ? size[0] : '') + unitMatch[0]).trim()
      rest = afterSize.slice(unitMatch[0].length).trimStart()
      // `1 lb 2 oz flour` is one amount: it stays together as the quantity, with no unit.
      const first = size ? null : findMeasure(unit)
      const second = first && rest.match(SECOND)
      const next = second && findMeasure(second[3])
      if (second && next && next.kind === first.kind && next.size < first.size && rest.length > second[0].length) {
        quantity = `${quantity} ${unit} ${second[1]}${second[2]} ${second[3]}`.replace(/\s+/g, ' ')
        unit = ''
        rest = rest.slice(second[0].length)
      }
      // The author's equivalent goes first in the note, where Cooklang keeps it too: `(2 sticks, softened)`.
      const alt = rest.match(ALT_PAREN) ?? rest.match(ALT_SLASH)
      if (alt && rest.length > alt[0].length) {
        equivalent = alt[1].trim()
        rest = rest.slice(alt[0].length)
      }
      rest = rest.replace(OF, '')
    } else if (times && afterSize.trim()) {
      unit = times[0].trim()
      rest = afterSize
    }
  }
  let name = rest
  let note = ''
  let wrap: ',' | '(' | '' = ''
  const comma = topComma(rest)
  const paren = rest.match(/\s*\(([^)]*)\)\s*$/)
  if (comma > 0) {
    name = rest.slice(0, comma).trim()
    note = rest.slice(comma + 1).trim()
    wrap = ','
  } else if (paren && paren.index && paren.index > 0) {
    name = rest.slice(0, paren.index).trim()
    note = paren[1].trim()
    wrap = '('
  }
  return { quantity, unit, name, note: [equivalent, note].filter(Boolean).join(', '), wrap }
}

export function formatIngredientLine(value: IngredientValue): string {
  const head = [value.quantity, value.unit, value.name].map((s) => s.trim()).filter(Boolean).join(' ')
  const note = value.note.trim()
  return note ? `${head}, ${note}` : head
}

/** Heuristic for a heading line inside a free-text list: `For the sauce:` or `DOUGH`. */
export function isHeadingLine(line: string): boolean {
  const t = line.trim().replace(/\s*\([^)]*\)\s*$/, '')
  if (!t || t.length >= 50) {
    return false
  }
  if (/:$/.test(t)) {
    return true
  }
  return /[A-Z]/.test(t) && t === t.toUpperCase() && !/^\d/.test(t)
}

export function headingTitle(line: string): string {
  return line.trim().replace(/:$/, '').trim()
}
