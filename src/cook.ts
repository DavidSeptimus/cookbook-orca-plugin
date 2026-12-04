/**
 * Step helpers for the Recipe view and Cook mode: which ingredients a step uses, and the
 * durations in it that can become timers. Pure functions over the recipe model, so they run in
 * tests.
 */

import type { Ingredient, MentionAmount, Recipe, Step, StepToken } from './model'
import { displayQuantity, NUMBER_SOURCE, parseAmount, parseNumber } from './quantity'
import { prose, type UnitMode } from './units'

export type StepIngredient = {
  name: string
  quantity: string
  unit: string
  note: string
  fixed: boolean
  optional: boolean
  /** The ingredient section's title, for tick-off keys shared with the card. */
  section: string
  /** An amount to add up, `{3/4%cup + 1%Tbsp}` (src/sums.ts). */
  parts?: MentionAmount[]
  /** A Cooklang recipe reference's path (src/model.ts `Ingredient.reference`). */
  reference?: string
}

const SECONDS: [RegExp, number][] = [
  [/^(?:seconds?|secs?|s)$/i, 1],
  [/^(?:minutes?|mins?|m)$/i, 60],
  [/^(?:hours?|hrs?|hr|h)$/i, 3600],
  [/^(?:days?|d)$/i, 86400]
]

/** A timer's length in seconds; a range starts at its lower end, as the Cooklang spec asks. */
export function timerSeconds(quantity: string, unit: string): number | null {
  const factor = SECONDS.find(([re]) => re.test(unit.trim()))?.[1]
  const amount = parseAmount(quantity)
  if (!factor || !amount || amount.kind === 'text') {
    return null
  }
  const value = amount.kind === 'number' ? amount.value : Math.min(amount.from, amount.to)
  return value > 0 ? Math.round(value * factor) : null
}

export function formatClock(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = s % 60
  const pad = (n: number) => String(n).padStart(2, '0')
  return h ? `${h}:${pad(m)}:${pad(sec)}` : `${m}:${pad(sec)}`
}

export function formatDuration(seconds: number): string {
  if (seconds < 60) {
    return `${seconds} s`
  }
  const h = Math.floor(seconds / 3600)
  const m = Math.round((seconds % 3600) / 60)
  return [h ? `${h} h` : '', m ? `${m} min` : ''].filter(Boolean).join(' ')
}

export type Duration = { start: number; end: number; seconds: number }

const WORD_NUMBERS: Record<string, number> = {
  a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  fifteen: 15, twenty: 20, thirty: 30, forty: 40, 'forty-five': 45, sixty: 60
}
const NUM = `\\d+(?:[.,]\\d+)?|\\d*\\s*[½⅓⅔¼¾]|${Object.keys(WORD_NUMBERS).join('|')}`
const UNIT = 'seconds?|secs?|minutes?|mins?|hours?|hrs?|hr|h'
/**
 * `10 minutes`, `30-35 mins`, `between 2 and 4 hours` (from the number on), `1 hour 15 minutes`,
 * `1 h 30 m`, `1h30m`, `2 h`, `an hour and a half`, `half an hour`, `a half-hour`. A lone `m` is
 * never minutes (it could be metres), and `h` needs digits (`2 h`, not `an h`).
 */
const DURATION_RE = new RegExp(
  `(?<![\\p{L}\\p{N}])(?:(?:an?\\s+)?half[\\s-]+(?:an?\\s+)?(hours?|minutes?)|(${NUM})(?:(?:\\s*(?:-|–|—|to)\\s*|(?<=\\bbetween\\s+(?:${NUM}))\\s+and\\s+)(${NUM}))?[\\s-]*(${UNIT})(\\s+and\\s+a\\s+half)?(?:\\s*(?:and\\s*)?(\\d+)\\s*(minutes?|mins?|m))?)(?![\\p{L}])`,
  'giu'
)

function numberOf(text: string): number | null {
  const t = text.trim().toLowerCase()
  return WORD_NUMBERS[t] ?? parseNumber(t.replace(',', '.'))
}

/** Durations written in prose: `10 minutes`, `30-35 minutes`, `between 2 and 4 hours`, `1 hour 15 minutes`, `an hour and a half`. */
export function findDurations(text: string): Duration[] {
  const out: Duration[] = []
  for (const m of text.matchAll(DURATION_RE)) {
    const [all, half, fromText, toText, unitText, andAHalf, extra] = m
    const start = m.index ?? 0
    const unitOf = (u: string) => SECONDS.find(([re]) => re.test(u))?.[1] ?? 60
    if (half) {
      out.push({ start, end: start + all.length, seconds: unitOf(half) / 2 })
      continue
    }
    const from = numberOf(fromText)
    const to = toText ? numberOf(toText) : null
    if (from === null || from <= 0 || (/^h$/i.test(unitText) && !/\d/.test(fromText))) {
      continue
    }
    const unit = unitOf(unitText)
    let seconds = (Math.min(from, to ?? from) + (andAHalf ? 0.5 : 0)) * unit
    if (extra) {
      seconds += Number(extra) * 60
    }
    out.push({ start, end: start + all.length, seconds: Math.round(seconds) })
  }
  return out
}

/**
 * A step as shown: text with Units applied, and every duration a timer. Cooklang's `~{}` timers
 * count, and so do durations written in the text (`bake for 55–65 minutes`), in every format.
 * Times are never scaled or converted; a range starts its timer at the low end. `seconds` is
 * null for a timer that can't be timed (`~{a while}`).
 */
export type StepPart =
  | { kind: 'text'; text: string }
  | { kind: 'timer'; text: string; name: string; seconds: number | null }
  | Extract<StepToken, { kind: 'ingredient' | 'cookware' }>

/**
 * The low end of a range written before a timer instead of inside it (`55 to ~{65%minutes}`,
 * `55-~{65%minutes}`, `between 1 and ~{2%hours}`): text ending in it, with the number in group 1.
 */
const RANGE_LEAD = new RegExp(`(?:\\bbetween\\s+(${NUMBER_SOURCE})\\s+and|(?<![\\p{L}\\p{N}/.,])(${NUMBER_SOURCE})(?:\\s+to|\\s*[-–]))\\s*$`, 'iu')
/** What joins two timers into one range: `~{3%minutes} to ~{5%minutes}`. */
const RANGE_JOIN = /^\s*(?:to|[-–])\s*$/i

/** A timer's quantity as a range from `low`, when `low` is a plain number below its own. */
function rangeFrom(low: string, quantity: string): string | null {
  const from = parseNumber(low.trim())
  const to = parseAmount(quantity)
  return from !== null && to?.kind === 'number' && from < to.value ? `${low.trim()}-${quantity.trim()}` : null
}

function timerPart(name: string, quantity: string, unit: string): Extract<StepPart, { kind: 'timer' }> {
  const shown = [displayQuantity(quantity), unit].filter(Boolean).join(' ') || name
  return { kind: 'timer', text: shown, name, seconds: timerSeconds(quantity, unit) }
}

const AMOUNT = `${NUMBER_SOURCE}(?:\\s*[-–]\\s*${NUMBER_SOURCE})?`
const TIME_UNIT = '(?:seconds?|secs?|minutes?|mins?|hours?|hrs?|hr|days?)'
/** `{20%minutes}` or `20%minutes` without the timer's `~`, and `{350%°F}`, a temperature in an amount's braces. */
const UNMARKED = new RegExp(
  `\\{\\s*(${AMOUNT})\\s*%\\s*(${TIME_UNIT})\\s*\\}|(?<![\\p{L}\\p{N}])(${AMOUNT})[ \\t]*%[ \\t]*(${TIME_UNIT})(?![\\p{L}])|\\{\\s*(${NUMBER_SOURCE})\\s*%\\s*(°\\s*[CF])\\s*\\}`,
  'giu'
)

/**
 * Markup typed without its sigil, as the author meant it: `about {5%minutes}` and `about
 * 5%minutes` read `about 5 minutes` (a timer, as any duration in the text is), `{350%°F}` reads
 * `350°F`. After a mention, the `{}` of a doubled `#bowl{}{}` and the extra `~` of `~~{3%minutes}`
 * (just before the timer) go. Display only.
 */
function unmarked(text: string, afterMention: boolean, beforeTimer: boolean): string {
  let out = text.replace(UNMARKED, (all, bq, bu, pq, pu, tq, tu) => (bq ? `${bq} ${bu}` : pq ? `${pq} ${pu}` : `${tq}${tu.replace(/\s+/g, '')}`))
  if (afterMention) {
    out = out.replace(/^\{\s*\}/, '')
  }
  if (beforeTimer) {
    out = out.replace(/(^|\s)~$/, '$1')
  }
  return out
}

export function stepParts(tokens: StepToken[], units: UnitMode): StepPart[] {
  const out: StepPart[] = []
  const text = (t: string) => {
    if (t) {
      out.push({ kind: 'text', text: t })
    }
  }
  // The last Cooklang timer drawn, for a range written across two of them.
  let lastTimer: { at: number; quantity: string; unit: string } | null = null
  tokens.forEach((token, i) => {
    if (token.kind === 'text') {
      const shown = prose(unmarked(token.text, i > 0, tokens[i + 1]?.kind === 'timer'), units)
      let last = 0
      for (const d of findDurations(shown)) {
        text(shown.slice(last, d.start))
        out.push({ kind: 'timer', text: shown.slice(d.start, d.end), name: '', seconds: d.seconds })
        last = d.end
      }
      text(shown.slice(last))
    } else if (token.kind === 'timer') {
      out.push(foldRange(out, token, lastTimer) ?? timerPart(token.name, token.quantity, token.unit))
      lastTimer = { at: out.length - 1, quantity: token.quantity, unit: token.unit }
    } else {
      out.push(token)
    }
  })
  return out
}

/**
 * A range the author split around a timer, read as they meant it: `bake 55 to ~{65%minutes}` shows
 * `bake 55–65 minutes`, and `~{3%minutes} to ~{5%minutes}` one `3–5 minutes`, each counting down
 * from the low end as the spec asks of ranges. Takes the low end (and what joins it) off `out`.
 * Display only: Edit shows the source as written.
 */
function foldRange(out: StepPart[], token: Extract<StepToken, { kind: 'timer' }>, lastTimer: { at: number; quantity: string; unit: string } | null): StepPart | null {
  const before = out[out.length - 1]
  if (before?.kind !== 'text') {
    return null
  }
  const lead = before.text.match(RANGE_LEAD)
  const quantity = lead ? rangeFrom(lead[1] ?? lead[2], token.quantity) : null
  if (lead && quantity) {
    const rest = before.text.slice(0, lead.index)
    // `between` goes with its range; a space before the low end stays.
    if (rest) {
      before.text = rest
    } else {
      out.pop()
    }
    return timerPart(token.name, quantity, token.unit)
  }
  const joined = lastTimer && lastTimer.at === out.length - 2 && RANGE_JOIN.test(before.text) && lastTimer.unit.trim().toLowerCase() === token.unit.trim().toLowerCase()
  const range = joined && lastTimer ? rangeFrom(lastTimer.quantity, token.quantity) : null
  if (range) {
    out.splice(out.length - 2, 2)
    return timerPart(token.name, range, token.unit)
  }
  return null
}

function plural(word: string): string[] {
  const w = word.toLowerCase()
  const forms = new Set([w])
  if (w.endsWith('ies')) {
    forms.add(`${w.slice(0, -3)}y`)
  } else if (w.endsWith('oes') || w.endsWith('es')) {
    forms.add(w.slice(0, -2))
    forms.add(w.slice(0, -1))
  } else if (w.endsWith('s')) {
    forms.add(w.slice(0, -1))
  } else {
    forms.add(`${w}s`)
    forms.add(`${w}es`)
  }
  return [...forms]
}

/** Where `phrase` first appears in `text` as whole words, its last word singular or plural. */
function findPhrase(text: string, phrase: string): { start: number; end: number } | null {
  const words = phrase.toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) {
    return null
  }
  const last = words.pop() as string
  const head = words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+')
  const tail = plural(last).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')
  const m = new RegExp(`(?<![\\p{L}])${head ? `${head}\\s+` : ''}(?:${tail})(?![\\p{L}])`, 'iu').exec(text)
  return m ? { start: m.index, end: m.index + m[0].length } : null
}

function plain(tokens: StepToken[]): string {
  return tokens.map((t) => (t.kind === 'text' ? t.text : t.name)).join('')
}

/** The section an ingredient lives in, by id. */
function sectionOf(recipe: Recipe, item: Ingredient): string {
  return recipe.ingredientSections.find((s) => s.items.includes(item))?.title ?? ''
}

/**
 * What a step uses. Cooklang steps say so (`@flour{200%g}`), with that mention's own amount.
 * Plain-text formats match ingredient names in the step: the full name first (`brown sugar`),
 * then its last word (`bananas` for `very ripe bananas`) when that word names one ingredient only.
 */
export function stepIngredients(recipe: Recipe, step: Step): StepIngredient[] {
  const marked = step.tokens.filter((t): t is Extract<StepToken, { kind: 'ingredient' }> => t.kind === 'ingredient')
  const items = recipe.ingredientSections.flatMap((s) => s.items)
  if (marked.length) {
    const seen = new Set<string>()
    return marked.flatMap((t) => {
      const key = `${t.reference ?? t.name}|${t.quantity}|${t.unit}`
      if (seen.has(key)) {
        return []
      }
      seen.add(key)
      const item = items.find((i) => (t.reference ? i.reference === t.reference : !i.reference && i.name.toLowerCase() === t.name.toLowerCase())) ?? items.find((i) => i.name.toLowerCase() === t.name.toLowerCase())
      return [{ name: t.name, quantity: t.quantity, unit: t.unit, note: t.note, fixed: t.fixed, optional: item?.optional ?? false, section: item ? sectionOf(recipe, item) : '', ...(t.parts ? { parts: t.parts } : {}), ...(t.reference ? { reference: t.reference } : {}) }]
    })
  }
  const text = plain(step.tokens)
  return matchIngredients(text, items, items).map(({ item }) => ({
    name: item.name,
    quantity: item.quantity,
    unit: item.unit,
    note: item.note,
    fixed: item.fixed,
    optional: item.optional,
    section: sectionOf(recipe, item)
  }))
}

export type IngredientMatch = {
  item: Ingredient
  /** Where the text names it: `brown sugar` in `the brown sugar` for `light brown sugar`. */
  start: number
  end: number
}

/**
 * Which of `candidates` plain `text` names, and where: the full name first (`brown sugar`), then
 * shorter tails of it, then its last word (`bananas` for `very ripe bananas`) when no other item of
 * `all` uses that word. `all` decides ambiguity, so a lone word stays ambiguous among every
 * ingredient even when only some are candidates. Results keep the order of `candidates`.
 */
export function matchIngredients(text: string, candidates: Ingredient[], all: Ingredient[]): IngredientMatch[] {
  // How many ingredient names use each word, so a lone word only matches when it is unambiguous.
  const wordUse = new Map<string, number>()
  for (const item of all) {
    for (const word of new Set(item.name.toLowerCase().split(/\s+/))) {
      wordUse.set(word, (wordUse.get(word) ?? 0) + 1)
    }
  }
  return candidates.flatMap((item): IngredientMatch[] => {
    for (const { phrase, lone } of phrasesFor(item.name)) {
      if (lone && (phrase.length < 4 || wordUse.get(phrase) !== 1)) {
        continue
      }
      const hit = findPhrase(text, phrase)
      if (hit) {
        return [{ item, ...hit }]
      }
    }
    return []
  })
}

/** Last words that name a form or part of the ingredient: `vanilla` for `vanilla extract`, `garlic` for `garlic cloves`. */
const PART_TAIL = /^(?:extract|essence|paste|pods?|seeds|powder|cloves?|sticks?|stalks?|sprigs?|leaves|fillets?|heads?|bunch(?:es)?)$/

/**
 * What a step might call an ingredient, best first: the full name (`light brown sugar`), shorter
 * tails of it (`brown sugar`, then `sugar`), the name without a part word (`garlic` for `garlic
 * cloves`), the words before `of` (`bicarbonate` for `bicarbonate of soda`), and each side of an
 * `or` (`ghee or oil`). A `lone` phrase is one word cut from a longer name, which only counts when
 * no other ingredient uses that word.
 */
function phrasesFor(name: string): { phrase: string; lone: boolean }[] {
  const out: { phrase: string; lone: boolean }[] = []
  const add = (words: string[], cut: boolean) => {
    const phrase = words.join(' ')
    if (phrase && !out.some((p) => p.phrase === phrase)) {
      out.push({ phrase, lone: cut && words.length === 1 })
    }
  }
  // A tail never starts at a joining word: `of salt` is not a name.
  const tails = (words: string[], cut: boolean) =>
    words.forEach((word, i) => {
      if (!/^(?:of|and|or|with|for)$/.test(word)) {
        add(words.slice(i), cut || i > 0)
      }
    })
  const whole = name.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const alternatives = whole.join(' ').split(/\s+or\s+/).map((a) => a.split(' ').filter(Boolean))
  alternatives.forEach((words) => tails(words, alternatives.length > 1))
  for (const words of alternatives) {
    if (words.length > 1 && PART_TAIL.test(words[words.length - 1])) {
      tails(words.slice(0, -1), true)
    }
    const of = words.indexOf('of')
    if (of > 0 && of < words.length - 1) {
      tails(words.slice(0, of), true)
    }
  }
  return out
}
