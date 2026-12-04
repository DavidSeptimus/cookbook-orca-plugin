/**
 * Cookbook style: the words a printed cookbook uses around a recipe. Pure functions, so the
 * page's text is tested apart from its look.
 */

import type { Recipe } from './model'

export type BookStyle = 'card' | 'book'

const SERVING_WORDS = /^(?:servings?|people|persons?|portions?|guests?)$/i
const NUMBER = /^\d+(?:[.,]\d+)?(?:\s*(?:-|–|to)\s*\d+(?:[.,]\d+)?)?$/

/**
 * `4` and `4 servings` serve people: `Serves 4`. Anything else is a yield: `Makes 1 loaf`.
 * `servings` is the text as shown (already scaled).
 */
export function yieldLabel(servings: string): string {
  const s = servings.trim()
  if (!s) {
    return ''
  }
  if (/^(?:serves|makes|yields?)\b/i.test(s)) {
    return s[0].toUpperCase() + s.slice(1)
  }
  // Paprika's `Servings 4` or `Servings: 4` serves people too.
  const lead = s.match(/^(?:servings?|portions?)\s*:?\s*(.+)$/i)
  if (lead && NUMBER.test(lead[1])) {
    return `Serves ${lead[1].replace(/\s*(?:-|to)\s*/, '–')}`
  }
  const m = s.match(/^(\S+(?:\s*(?:-|–|to)\s*\S+)?)\s*(.*)$/)
  if (m && NUMBER.test(m[1]) && (!m[2] || SERVING_WORDS.test(m[2]))) {
    return `Serves ${m[1].replace(/\s*(?:-|to)\s*/, '–')}`
  }
  // `Makes about 8`, not `Makes About 8`.
  const made = /^(?:about|around|approx\.?|approximately|roughly|up to)\b/i.test(s) ? s[0].toLowerCase() + s.slice(1) : s
  return `Makes ${made}`
}

/** The small-caps line under the title: `Serves 4 · Prep 10 min · Cook 25 min`. */
export function metaLine(r: Recipe, servingsShown: string): string[] {
  return [
    yieldLabel(servingsShown),
    r.prepTime && `Prep ${r.prepTime}`,
    r.cookTime && `Cook ${r.cookTime}`,
    r.totalTime && `Total ${r.totalTime}`
  ].filter((part): part is string => !!part)
}

/** The line above the title: the recipe's first tag, or its section of the book. */
export function kicker(r: Recipe): string {
  return r.tags[0] ?? ''
}

/** The attribution under the description: `From Family notebook, by Sam Rivera`. */
export function credit(r: Recipe): string {
  const from = r.source || (r.sourceUrl ? r.sourceUrl.replace(/^https?:\/\/(www\.)?/, '').replace(/\/.*$/, '') : '')
  return [from && `From ${from}`, r.author && (from ? `by ${r.author}` : `By ${r.author}`)].filter(Boolean).join(', ')
}

const KEY = 'cookbook.style'

/** The last choice made in any tab, where a recipe not opened before starts (a tab keeps its own, src/tab-memory.ts); storage may be missing or refuse. */
export function loadStyle(storage: Pick<Storage, 'getItem'> | undefined, key = KEY): BookStyle {
  try {
    return storage?.getItem(key) === 'book' ? 'book' : 'card'
  } catch {
    return 'card'
  }
}

export function saveStyle(storage: Pick<Storage, 'setItem'> | undefined, style: BookStyle, key = KEY): void {
  try {
    storage?.setItem(key, style)
  } catch {
    // Not remembered; the switch still works for this tab.
  }
}

/**
 * A section title for print: `PASTRY` or `FILLING:` becomes `Pastry`; mixed case stays. A
 * trailing bracket is kept as written: `RED PEPPER MAYO (optional)` is `Red pepper mayo (optional)`.
 */
export function bookHeading(title: string): string {
  const t = title.trim().replace(/:$/, '')
  const m = t.match(/^(.*?\S)(\s*\([^)]*\))$/)
  const head = m ? m[1] : t
  const tail = m ? m[2] : ''
  if (!/[A-Z]/.test(head) || head !== head.toUpperCase()) {
    return t
  }
  const lower = head.toLowerCase()
  return lower[0].toUpperCase() + lower.slice(1) + tail
}
