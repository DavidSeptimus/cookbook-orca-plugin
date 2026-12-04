/**
 * Finding recipes in a multi-recipe archive, or the Recipes panel's library, by title, category, ingredient or anything else in them.
 *
 * Every word typed must match. Titles, categories and ingredients match forgivingly: the text as
 * typed (anywhere, so `chick` finds `chickpeas`), then the other number (`tomato`, `tomatoes`) or
 * a synonym (`garbanzo`, `chickpea`; see `synonyms.ts`), then a typo of a whole word (`chikpeas`).
 * Steps, notes, description and source only match the text as typed, from the start of a word,
 * so long prose doesn't produce junk hits (`rice` never finds `price`).
 */

import type { Recipe } from './model'
import { pluralWord, singularWord } from './plural'
import { SYNONYMS } from './synonyms'

/** How much a field's match counts, by how it matched: within a field, as typed beats plural or synonym beats typo. */
const EXACT = 1
const CLOSE = 0.8
const TYPO = 0.6
/** More than any one term's field scores together, so a typo never outranks a sure match. */
const SURE = 100
const FUZZY_FIELDS = [['title', 8], ['tags', 4], ['ingredients', 2]] as const
const REST_WEIGHT = 1

function normalize(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/['’]/g, '')
}

function wordsOf(normalized: string): string[] {
  return normalized.match(/[\p{L}\p{N}]+/gu) ?? []
}

const formsMemo = new Map<string, string[]>()

/** A word with its singular and plural, by the card's own rules (`plural.ts`). */
function forms(word: string): string[] {
  let found = formsMemo.get(word)
  if (!found) {
    found = [...new Set([word, pluralWord(word), singularWord(word)].filter((w): w is string => !!w))]
    formsMemo.set(word, found)
  }
  return found
}

function sameWord(a: string, b: string): boolean {
  return a === b || forms(a).some((f) => forms(b).includes(f))
}

/** A field searched word by word: its text, its words in order ('' between items), and every form of them. */
type Field = { text: string; words: string[]; forms: Set<string> }

function field(parts: string[]): Field {
  const words: string[] = []
  for (const part of parts) {
    if (words.length) {
      words.push('')
    }
    words.push(...wordsOf(normalize(part)))
  }
  const all = new Set<string>()
  for (const word of words) {
    for (const f of word ? forms(word) : []) {
      all.add(f)
    }
  }
  return { text: normalize(parts.join(' ')), words, forms: all }
}

type Entry = { title: Field; tags: Field; ingredients: Field; rest: string }

/** Built once per archive: each recipe's fields, the words in them, and typo lookups so far. */
type Index = { entries: Entry[]; vocabulary: Set<string>; typos: Map<string, string[]> }

const indexes = new WeakMap<readonly Recipe[], Index>()
/** Each recipe's fields, kept while the recipe is: a list rebuilt around unchanged recipes reuses them. */
const entries = new WeakMap<Recipe, Entry>()

function entry(recipe: Recipe): Entry {
  let found = entries.get(recipe)
  if (!found) {
    found = fields(recipe)
    entries.set(recipe, found)
  }
  return found
}

function fields(recipe: Recipe): Entry {
  return {
    title: field([recipe.title]),
    tags: field(recipe.tags),
    ingredients: field(recipe.ingredientSections.flatMap((s) => s.items.map((i) => `${i.name} ${i.note}`))),
    rest: normalize(
      [
        recipe.description,
        recipe.source,
        ...recipe.notes.map((n) => n.text),
        ...recipe.stepSections.flatMap((s) => s.steps.map((st) => st.tokens.map((t) => (t.kind === 'text' ? t.text : t.name)).join('')))
      ].join(' ')
    )
  }
}

/** The list's search index, built the first time it is searched and kept while the list is. */
function searchIndex(recipes: readonly Recipe[]): Index {
  let index = indexes.get(recipes)
  if (!index) {
    const entries = recipes.map(entry)
    const vocabulary = new Set<string>()
    for (const e of entries) {
      for (const f of [e.title, e.tags, e.ingredients]) {
        for (const word of f.words) {
          if (/^\p{L}+$/u.test(word)) {
            vocabulary.add(word)
          }
        }
      }
    }
    index = { entries, vocabulary, typos: new Map() }
    indexes.set(recipes, index)
  }
  return index
}

/** Up to one typo in a word of 4 letters or more, two from 8. */
function allowedEdits(word: string): number {
  return word.length >= 8 ? 2 : word.length >= 4 ? 1 : 0
}

/** Damerau-Levenshtein (optimal string alignment) distance is at most `max`: a swap is one edit. */
export function withinEdits(a: string, b: string, max: number): boolean {
  if (Math.abs(a.length - b.length) > max) {
    return false
  }
  let before: number[] = []
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    const row = [i]
    let least = i
    for (let j = 1; j <= b.length; j++) {
      let d = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        d = Math.min(d, before[j - 2] + 1)
      }
      row[j] = d
      least = Math.min(least, d)
    }
    if (least > max) {
      return false
    }
    before = prev
    prev = row
  }
  return prev[b.length] <= max
}

/** `word` is a typo of `candidate`: within `max` edits, the first letter agreeing (or swapped with the second), and not its other number. */
function isTypo(word: string, candidate: string, max: number): boolean {
  const start = candidate[0] === word[0] || (candidate[0] === word[1] && candidate[1] === word[0])
  return start && !sameWord(candidate, word) && withinEdits(word, candidate, max)
}

/**
 * Words in the archive's titles, categories and ingredients that `word` could be a typo of, other
 * than its own singular or plural (those match as plurals, or not at all inside a `not` name). The
 * first letter must agree (or swap with the second): `rice` is not a typo of `ice` or `dice`.
 */
function typosOf(index: Index, word: string): string[] {
  const max = allowedEdits(word)
  if (!max || !/^\p{L}+$/u.test(word)) {
    return []
  }
  let found = index.typos.get(word)
  if (!found) {
    found = []
    for (const candidate of index.vocabulary) {
      if (isTypo(word, candidate, max)) {
        found.push(candidate)
      }
    }
    if (index.typos.size > 500) {
      index.typos.clear()
    }
    index.typos.set(word, found)
  }
  return found
}

/**
 * Words of the query matched together: as typed, by their words' other number or by synonyms
 * (either one only outside the group's `not` names), by typos.
 */
type Term = { text: string; words: string[]; synonyms: string[][]; not: string[][]; typos: string[] }

const SYNONYM_GROUPS = SYNONYMS.map((group) => ({
  names: group.names.map((name) => wordsOf(normalize(name))),
  not: (group.not ?? []).map((name) => wordsOf(normalize(name)))
}))

/**
 * What `words` name in the synonym list: the group's other names and its `not` names, nothing for
 * a `not` name itself (`ground coriander`), or null when the list doesn't know them.
 */
function synonymsOf(words: string[]): { synonyms: string[][]; not: string[][] } | null {
  const same = (name: string[]) => name.length === words.length && name.every((w, k) => sameWord(w, words[k]))
  for (const group of SYNONYM_GROUPS) {
    if (group.names.some(same)) {
      return { synonyms: group.names.filter((name) => !same(name)), not: group.not }
    }
    if (group.not.some(same)) {
      return { synonyms: [], not: [] }
    }
  }
  return null
}

function term(index: Index, text: string): Term {
  const words = wordsOf(text)
  const known = words.length ? synonymsOf(words) : null
  return { text, words, synonyms: known?.synonyms ?? [], not: known?.not ?? [], typos: words.length === 1 ? typosOf(index, words[0]) : [] }
}

/** `words` are the field's words from `at` on, each in either number. */
function wordsAt(f: Field, words: string[], at: number): boolean {
  return words.every((w, k) => !!f.words[at + k] && sameWord(f.words[at + k], w))
}

/** `words` appear in order in the field, each in either number, and not as part of a `not` name. */
function phraseIn(f: Field, words: string[], not: string[][] = []): boolean {
  if (!forms(words[0]).some((w) => f.forms.has(w))) {
    return false
  }
  if (words.length === 1 && !not.length) {
    return true
  }
  const inside = (at: number) =>
    not.some((name) => {
      for (let j = Math.max(0, at + words.length - name.length); j <= at; j++) {
        if (wordsAt(f, name, j)) {
          return true
        }
      }
      return false
    })
  for (let at = 0; at + words.length <= f.words.length; at++) {
    if (wordsAt(f, words, at) && !inside(at)) {
      return true
    }
  }
  return false
}

function tier(f: Field, t: Term): number {
  if (f.text.includes(t.text)) {
    return EXACT
  }
  if (t.words.length && phraseIn(f, t.words, t.not)) {
    return CLOSE
  }
  if (t.synonyms.some((name) => phraseIn(f, name, t.not))) {
    return CLOSE
  }
  if (t.typos.some((w) => f.forms.has(w))) {
    return TYPO
  }
  return 0
}

/** `term` appears in `text` where a word starts (or the term itself starts with punctuation). */
function atWordStart(text: string, term: string): boolean {
  const wordChar = /[\p{L}\p{N}]/u
  for (let i = text.indexOf(term); i >= 0; i = text.indexOf(term, i + 1)) {
    if (i === 0 || !wordChar.test(text[i - 1]) || !wordChar.test(term[0])) {
      return true
    }
  }
  return false
}

/**
 * A term's score in a recipe, or 0. A match that needs no typo anywhere in the recipe adds SURE,
 * so recipes that match every word without a typo come before those that need one.
 */
function termScore(e: Entry, t: Term): number {
  let total = atWordStart(e.rest, t.text) ? REST_WEIGHT : 0
  let sure = total > 0
  for (const [key, weight] of FUZZY_FIELDS) {
    const found = tier(e[key], t)
    total += weight * found
    sure ||= found > TYPO
  }
  return sure ? total + SURE : total
}

/**
 * Part of the query: one word, or words that together name something in the synonym list
 * (`spring onion`, `ground coriander`). Those match only together, never word by word, so
 * `spring onion` doesn't find `onion` in one place and `spring` in another; the part counts once
 * per word.
 */
type Part = { term: Term; count: number }

function parse(index: Index, query: string): Part[] {
  const texts = normalize(query).split(/\s+/).filter(Boolean)
  const words = texts.map(wordsOf)
  const parts: Part[] = []
  for (let i = 0; i < texts.length; ) {
    let end = texts.length
    while (end > i + 1 && !synonymsOf(words.slice(i, end).flat())) {
      end--
    }
    parts.push({ term: term(index, texts.slice(i, end).join(' ')), count: end - i })
    i = end
  }
  return parts
}

/** A recipe's score for every part of the query (all must match), or 0 when one does not. */
function score(e: Entry, parts: Part[]): number {
  let total = 0
  for (const { term, count } of parts) {
    const s = termScore(e, term) * count
    if (!s) {
      return 0
    }
    total += s
  }
  return total
}

/**
 * Indexes of the recipes that match `query` (every word, anywhere) and `category`, best first:
 * recipes that match without a typo, then those that need one; in each, title matches, then
 * categories, then ingredients, then the rest, with the text as typed above plural or synonym
 * above typo in each field. Ties keep archive order.
 */
export function filterRecipes(recipes: readonly Recipe[], query: string, category: string | null): number[] {
  const index = searchIndex(recipes)
  const parts = parse(index, query)
  const wanted = category ? normalize(category) : null
  const hits: { index: number; score: number }[] = []
  recipes.forEach((recipe, i) => {
    if (wanted && !recipe.tags.some((t) => normalize(t) === wanted)) {
      return
    }
    const s = parts.length ? score(index.entries[i], parts) : 1
    if (s) {
      hits.push({ index: i, score: s })
    }
  })
  return hits.sort((a, b) => b.score - a.score || a.index - b.index).map((h) => h.index)
}

/** Categories across the archive, most used first. */
export function categoriesOf(recipes: Recipe[]): { name: string; count: number }[] {
  const counts = new Map<string, { name: string; count: number }>()
  for (const recipe of recipes) {
    for (const tag of new Set(recipe.tags.map((t) => t.trim()).filter(Boolean))) {
      const key = normalize(tag)
      const entry = counts.get(key) ?? { name: tag, count: 0 }
      entry.count++
      counts.set(key, entry)
    }
  }
  return [...counts.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
}

/** How a name matched a query, best first; see {@link nameMatcher}. */
export type NameMatch = 'prefix' | 'word' | 'exact' | 'close' | 'typo'

/**
 * Matches names (ingredients, cookware) against what's typed so far, by the search's rules for
 * ingredients: the whole name starting with it, a later word starting with it, the text as typed
 * anywhere, then the other number or a synonym, then a typo (of a whole word, or of the start of
 * one, so a half-typed `chikp` finds `chickpeas`). Null when it doesn't match. The query is parsed
 * once, so ranking a few thousand names per keystroke stays cheap.
 */
export function nameMatcher(query: string): (name: string) => NameMatch | null {
  const q = normalize(query).replace(/\s+/g, ' ').trimStart()
  const bare: Index = { entries: [], vocabulary: new Set(), typos: new Map() }
  const parts = parse(bare, q)
  const typed = wordsOf(q)
  const last = typed[typed.length - 1] ?? ''
  return (name) => {
    const n = normalize(name)
    if (!q || n.startsWith(q)) {
      return 'prefix'
    }
    const words = wordsOf(n)
    const atWord = (i: number) => typed.every((t, k) => (k === typed.length - 1 ? !!words[i + k]?.startsWith(t) : words[i + k] === t))
    if (typed.length && words.some((_, i) => i > 0 && atWord(i))) {
      return 'word'
    }
    if (!parts.length) {
      return null
    }
    const f = field([name])
    let worst = EXACT
    for (const { term } of parts) {
      let found = tier(f, term)
      if (!found && term.words.length === 1) {
        const max = allowedEdits(term.words[0])
        found = words.some((w) => isTypo(term.words[0], w, max)) ? TYPO : 0
      }
      worst = Math.min(worst, found)
    }
    if (!worst && typed.length && last.length >= 4) {
      // A word still being typed: a typo of the start of a word in the name, the earlier words as typed.
      const head = typed.slice(0, -1)
      const max = allowedEdits(last)
      const fits = (i: number) => {
        const word = words[i + head.length]
        // The start of the word as long as what's typed, give or take the letter a typo adds or drops.
        return !!word && head.every((t, k) => words[i + k] === t) && [0, -1, 1].some((d) => isTypo(last, word.slice(0, last.length + d), max))
      }
      if (words.some((_, i) => fits(i))) {
        worst = TYPO
      }
    }
    return worst === EXACT ? 'exact' : worst === CLOSE ? 'close' : worst === TYPO ? 'typo' : null
  }
}
