/**
 * Servings: a yield that counts people (`4`, `Serves 4`, `serves four`, `4–6 servings`) scales in
 * whole people, never `Serves 1⅓`, and gives the Servings field its count. Other yields
 * (`1 loaf`, `12 cookies`) scale as units.ts says.
 */

import { servingsText, type UnitMode } from './units'

const WORDS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, fifteen: 15, sixteen: 16, twenty: 20
}
const COUNT = `\\d+|${Object.keys(WORDS).join('|')}`
const SERVINGS = new RegExp(
  `^(\\s*(?:(?:serves|feeds|servings|portions|yield|yields)\\s*:?\\s*)?)(${COUNT})(?:(\\s*(?:-|–|—|to)\\s*)(${COUNT}))?(\\s*(?:servings?|portions?|people|persons?|plates?)?\\s*\\.?\\s*)$`,
  'i'
)

function countOf(text: string): number {
  return WORDS[text.toLowerCase()] ?? Number(text)
}

/** The number of people a yield serves (the lower end of a range), or null when it doesn't count people. */
export function servingsCount(servings: string): number | null {
  const m = servings.match(SERVINGS)
  const n = m ? countOf(m[2]) : 0
  return n > 0 ? n : null
}

/** The yield as shown: scaled (people in whole numbers, at least one) and converted. */
export function yieldText(servings: string, factor: number, mode: UnitMode): string {
  const m = factor === 1 ? null : servings.match(SERVINGS)
  if (!m || !(countOf(m[2]) > 0)) {
    return servingsText(servings, factor, mode)
  }
  const [, head, from, dash, to, tail] = m
  const scale = (n: string) => Math.max(1, Math.round(countOf(n) * factor))
  const low = scale(from)
  const high = to ? scale(to) : low
  const one = high === 1
  const noun = tail.replace(/\b(?:servings?|portions?|people|persons?|plates?)\b/i, (word) => {
    const base = /^(?:people|persons?)$/i.test(word) ? (one ? 'person' : 'people') : word.replace(/s$/i, '') + (one ? '' : 's')
    return word[0] === word[0].toUpperCase() ? base[0].toUpperCase() + base.slice(1) : base
  })
  return `${head}${high > low ? `${low}${/to/i.test(dash) ? dash : '–'}${high}` : low}${noun}`
}
