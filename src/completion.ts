/**
 * Completions in the Edit view's Cooklang step fields (editor/markup-field.ts draws them): after
 * `@` an ingredient, after `#` a piece of cookware, after `%` inside an ingredient's or timer's
 * braces a unit. Everything here is plain text in, plain text out, so the tests can drive it.
 */

import { needsBraces } from './formats/cooklang/markup'
import { scanStep } from './formats/cooklang/syntax'
import { nameMatcher, type NameMatch } from './search'
import { isPlural } from './plural'
import { parseAmount } from './quantity'
import { rankRecipes, type WorkspaceRecipe } from './recipe-links'
import { COUNT_UNITS, findMeasure, isLiquid, MEASURES, type System } from './unit-table'

export type NameCount = { name: string; count: number }

/** Where the caret is in markup that can be completed. `start`..`end` is the text a choice replaces. */
export type CompletionContext = {
  /** `recipe`: a recipe reference's path, after `@./` or `@../` (src/recipe-links.ts). */
  kind: 'ingredient' | 'cookware' | 'unit' | 'recipe'
  /** Units: whose braces these are, for which units to offer. */
  of?: 'ingredient' | 'timer'
  /** Units: the ingredient's (or timer's) name as written, and the quantity before `%`. */
  name?: string
  quantity?: string
  /** What's typed so far: from the name's (or unit's) start to the caret. */
  query: string
  start: number
  /** The caret, plus the rest of a word the caret is inside, so a choice replaces the whole word. */
  end: number
  /** The mention already has braces after `end`. */
  braced: boolean
}

/**
 * Characters that end what's typed after a sigil. The reader takes a braced name up to its `{`,
 * punctuation and all, but completion offers plain names only: punctuation in one is nearly always
 * a note or a typo (`@butter, melted{}`), so typing `,` or `.` ends the list.
 */
const NOT_NAME = '@#~{}.,;:!?()\\n\\r'
const MAX_QUERY = 60
/** The longest recipe path completion follows. */
const MAX_PATH = 200
const MAX_WORDS = 4

const NAME_RE = new RegExp(`(^|[^\\p{L}\\p{M}\\p{N}_])([@#])([@&?+-]{0,3})([^${NOT_NAME}]*)$`, 'u')
const UNIT_RE = /([@~])([@&?+-]{0,3})([^@#~{}\n\r]*)\{[ \t]*=?[ \t]*([^%{}\n\r]*)%([ \t]*)([^%{}\n\r]*)$/u
const WORD_AFTER = /^[\p{L}\p{M}\p{N}_]*/u
/** A recipe reference being typed: `@./`, `@../sauces/Holl`; the path runs to the caret. */
const RECIPE_RE = /(^|[^\p{L}\p{M}\p{N}_])@([&?+-]{0,3})(\.{1,2}\/[^@#~{}\n\r]*)$/u
/** The rest of a path the caret is inside. */
const PATH_AFTER = /^[^@#~{}\s]*/u

function inComment(text: string, at: number): boolean {
  return scanStep(text, 0).comments.some((c) => at > c.start && at <= c.end)
}

/**
 * The completion the caret is in, or null. A sigil counts at the start or after a character that
 * isn't part of a word (so `me@example.com` offers nothing). A lone `@` followed by a space is
 * plain text, as are names past four words or 60 characters, and anything inside a comment.
 */
export function completionContext(text: string, caret: number): CompletionContext | null {
  if (caret < 0 || caret > text.length) {
    return null
  }
  const lineStart = Math.max(text.lastIndexOf('\n', caret - 1), text.lastIndexOf('\r', caret - 1)) + 1
  const before = text.slice(lineStart, caret)
  const after = text.slice(caret).match(WORD_AFTER)?.[0] ?? ''
  const unit = before.match(UNIT_RE)
  if (unit) {
    const typed = unit[6]
    if (inComment(text, caret) || /\s$/.test(typed)) {
      return null
    }
    const start = caret - typed.length
    const end = caret + after.length
    return { kind: 'unit', of: unit[1] === '~' ? 'timer' : 'ingredient', name: unit[3].trim(), quantity: unit[4].trim(), query: typed, start, end, braced: false }
  }
  const reference = before.match(RECIPE_RE)
  if (reference) {
    const typed = reference[3]
    if (/--|\[-|\s\s/.test(typed) || typed.length > MAX_PATH || inComment(text, caret)) {
      return null
    }
    const start = caret - typed.length
    const end = caret + (text.slice(caret).match(PATH_AFTER)?.[0] ?? '').length
    return { kind: 'recipe', query: typed, start, end, braced: text[end] === '{' }
  }
  const name = before.match(NAME_RE)
  if (!name) {
    return null
  }
  const kind = name[2] === '@' ? 'ingredient' : 'cookware'
  const modifiers = name[3]
  if (kind === 'cookware' && /[@+-]/.test(modifiers)) {
    return null
  }
  const typed = name[4]
  if (/^\s/.test(typed) || typed.length > MAX_QUERY || typed.trim().split(/\s+/).length > MAX_WORDS || /\s\s/.test(typed)) {
    return null
  }
  if (inComment(text, caret)) {
    return null
  }
  const start = caret - typed.length
  const end = caret + after.length
  return { kind, query: typed, start, end, braced: text[end] === '{' }
}

export type Suggestion = {
  /** What's inserted. */
  name: string
  /** `recipe`: used in this recipe; `workspace`: elsewhere in the workspace; `unit`: the unit table; `link`: a recipe to refer to. */
  source: 'recipe' | 'workspace' | 'unit' | 'link'
  /** Shown beside the name instead of the count: a linked recipe's title. */
  detail?: string
  /** Mentions in this recipe, or recipes in the workspace, that use it. */
  count: number
  match: NameMatch
}

const MATCH_ORDER: NameMatch[] = ['prefix', 'word', 'exact', 'close', 'typo']

/** A name completion offers: no punctuation, markup or comment, at most 60 characters, single spaces. */
export function isMarkupName(name: string): boolean {
  const n = name.trim()
  return !!n && n === name && n.length <= MAX_QUERY && !/[@#~{}.,;:!?()\n\r]|--|\[-/.test(n) && !/\s\s/.test(n)
}


/**
 * Recipes to refer to for what's typed after `@` (`./`, `../sau`), from the open recipe's file
 * `self`, each with its title (src/recipe-links.ts `rankRecipes`). None while `self` is unknown:
 * a reference is relative to it.
 */
export function rankReferences(query: string, self: string | null, recipes: readonly WorkspaceRecipe[], limit = 50): Suggestion[] {
  if (self === null) {
    return []
  }
  return rankRecipes(query, self, recipes, limit).map((r) => ({ name: r.path, source: 'link', count: 0, match: 'prefix', detail: r.title || undefined }))
}

/**
 * Suggestions for `query`: this recipe's names first, then the workspace's, each ranked by how they
 * match (the whole name starting with what's typed, then a word in it, then fuzzy by the search's
 * rules) and then by how often they're used. The workspace's names that this recipe already has are
 * left out, as is a name that is exactly what's typed and needs no braces, since choosing it would
 * change nothing.
 */
export function rankNames(query: string, recipe: readonly NameCount[], workspace: readonly NameCount[], limit = 50): Suggestion[] {
  const match = nameMatcher(query)
  const seen = new Set<string>()
  const ranked = (names: readonly NameCount[], source: Suggestion['source']): Suggestion[] => {
    const out: Suggestion[] = []
    for (const { name, count } of names) {
      const k = nameKey(name)
      if (seen.has(k) || !isMarkupName(name) || (name === query && !needsBraces(name))) {
        continue
      }
      seen.add(k)
      const m = match(name)
      if (m) {
        out.push({ name, source, count, match: m })
      }
    }
    return out.sort((a, b) => MATCH_ORDER.indexOf(a.match) - MATCH_ORDER.indexOf(b.match) || b.count - a.count || a.name.localeCompare(b.name))
  }
  return [...ranked(recipe, 'recipe'), ...ranked(workspace, 'workspace')].slice(0, limit)
}

type UnitKind = 'vol' | 'mass' | 'count' | 'time'

/** A unit to offer: its singular and plural (the same for an abbreviation), what it measures and in which system. */
type UnitForm = { one: string; many: string; kind: UnitKind; system?: System }

/** Whole words in the table (`teaspoons`, `grams`), not the rarer abbreviations (`tblspn`, `grm`). */
const isWord = (n: string) => /^[a-z]+( [a-z]+)?$/.test(n) && n.length >= 4 && /[aeiou]/.test(n)

/**
 * Cooking units, in the table's order: each measure's abbreviation and its words in both numbers
 * (the table's `words`, else its whole-word spellings, listed plural then singular), then the count
 * units. Lengths and the regional imperial measures, rare in an ingredient's amount, are left out;
 * they still read when typed.
 */
const INGREDIENT_UNITS: UnitForm[] = [
  ...MEASURES.filter((m) => (m.kind === 'vol' || m.kind === 'mass') && !m.regional).flatMap((m) => {
    const kind = m.kind as UnitKind
    const pairs: [string, string][] = m.words ? [...m.words] : []
    if (!pairs.length) {
      const words = m.names.filter((n) => n !== m.key && isWord(n))
      for (let i = 0; i + 1 < words.length; i += 2) {
        pairs.push([words[i + 1], words[i]])
      }
    }
    const forms: UnitForm[] = pairs.some(([one]) => one === m.key) ? [] : [{ one: m.key, many: m.key, kind, system: m.system }]
    return [...forms, ...pairs.map(([one, many]): UnitForm => ({ one, many, kind, system: m.system }))]
  }),
  ...COUNT_UNITS.map(([one, many]): UnitForm => ({ one, many, kind: 'count' }))
]

/** Time units as a timer reads them (src/cook.ts `timerSeconds`), words first, then the abbreviations. */
const TIME_UNITS: UnitForm[] = [
  { one: 'minute', many: 'minutes', kind: 'time' },
  { one: 'hour', many: 'hours', kind: 'time' },
  { one: 'second', many: 'seconds', kind: 'time' },
  { one: 'min', many: 'mins', kind: 'time' },
  { one: 'hr', many: 'hrs', kind: 'time' },
  { one: 'h', many: 'h', kind: 'time' },
  { one: 'sec', many: 'secs', kind: 'time' },
  { one: 'day', many: 'days', kind: 'time' }
]

const TIME_RE = /^(?:seconds?|secs?|s|minutes?|mins?|m|hours?|hrs?|hr|h|days?|d)$/i

/** What a unit as written measures, or null when the table doesn't know it (`x 400 g tins`). */
function kindOf(unit: string): { kind: UnitKind; system?: System } | null {
  const u = unit.trim().toLowerCase()
  if (TIME_RE.test(u)) {
    return { kind: 'time' }
  }
  if (COUNT_UNITS.some(([one, many]) => one === u || many === u)) {
    return { kind: 'count' }
  }
  const m = findMeasure(unit)
  return m && (m.kind === 'vol' || m.kind === 'mass') ? { kind: m.kind, system: m.system } : null
}

/**
 * The number the quantity means, for the unit's singular or plural: [n] or a range's ends, or null
 * when there's none yet or it isn't a number (`a few`), and then both are offered.
 */
function counted(quantity: string | undefined): number[] | null {
  const amount = parseAmount(quantity ?? '')
  return !amount || amount.kind === 'text' ? null : amount.kind === 'number' ? [amount.value] : [amount.from, amount.to]
}

/** The forms of `u` that fit the number: the singular for one or less, the plural above, both when unknown. */
function fitting(u: UnitForm, count: number[] | null): string[] {
  if (u.one === u.many) {
    return [u.one]
  }
  return count === null ? [u.many, u.one] : [isPlural(count) ? u.many : u.one]
}

/** A unit as written, in the number that fits, when the tables know its other form (`cups` at 1 is `cup`); else as written. */
function fitWritten(unit: string, table: readonly UnitForm[], count: number[] | null): string {
  const u = unit.trim()
  const form = table.find((f) => f.one === u.toLowerCase() || f.many === u.toLowerCase())
  return form && count !== null ? fitting(form, count)[0] : u
}

/** Units used so far, for ranking: this recipe's, then the workspace's, each with how often. */
export type UsedUnits = { recipe: readonly NameCount[]; workspace: readonly NameCount[] }

/**
 * Units for what's typed after `%`, starting with it (ignoring case), never exactly it.
 * - A timer (`~{8%…}`, `~rest{8%…}`): time units only, the ones this recipe's timers use first,
 *   then minutes, hours, seconds and their abbreviations.
 * - An ingredient (`@flour{2%…}`): cooking units only, never time units. First the units this
 *   ingredient already has in this recipe, then elsewhere in the workspace (most used first); then
 *   the table's units of the kinds those are (volume, mass or count), the same system first; with
 *   no history, volume first for a liquid; then the other measures (volume, then mass), then count units.
 * Words come in the number that fits the quantity (`1%cup`, `2%cups`; both before there's a number).
 */
export function rankUnits(ctx: Pick<CompletionContext, 'query' | 'of' | 'name' | 'quantity'>, used: UsedUnits, limit = 50): Suggestion[] {
  const timer = ctx.of === 'timer'
  const table = timer ? TIME_UNITS : INGREDIENT_UNITS
  const count = counted(ctx.quantity)
  const q = ctx.query.toLowerCase()
  const seen = new Set<string>()
  const out: Suggestion[] = []
  const offer = (name: string, source: Suggestion['source'], n: number) => {
    const k = name.toLowerCase()
    if (k.startsWith(q) && name !== ctx.query && !seen.has(k) && !/[{}%]/.test(name)) {
      seen.add(k)
      out.push({ name, source, count: n, match: 'prefix' })
    }
  }
  const kinds = new Set<UnitKind>()
  const systems = new Set<System>()
  for (const [list, source] of [[used.recipe, 'recipe'], [used.workspace, 'workspace']] as const) {
    for (const { name, count: n } of [...list].sort((a, b) => b.count - a.count)) {
      const k = kindOf(name)
      if (timer ? k?.kind !== 'time' : k?.kind === 'time') {
        continue
      }
      if (k) {
        kinds.add(k.kind)
        if (k.system) {
          systems.add(k.system)
        }
      }
      offer(fitWritten(name, table, count), source, n)
    }
  }
  if (!timer && !kinds.size && ctx.name && isLiquid(ctx.name)) {
    kinds.add('vol')
  }
  // Spoons are every system's: a cook measuring in cups or in grams still uses teaspoons.
  const otherSystem = (u: UnitForm) => !!u.system && u.system !== 'spoon' && systems.size > 0 && !systems.has(u.system)
  const tier = (u: UnitForm) => (timer ? 0 : kinds.has(u.kind) ? (otherSystem(u) ? 1 : 0) : u.kind === 'count' ? 3 : 2)
  const ordered = table.map((u, i) => ({ u, i })).sort((a, b) => tier(a.u) - tier(b.u) || a.i - b.i)
  for (const { u } of ordered) {
    for (const name of fitting(u, count)) {
      offer(name, 'unit', 0)
    }
  }
  return out.slice(0, limit)
}

/** Replace `start`..`end` with `text`, then put the caret at `caret`. */
export type Insertion = { start: number; end: number; text: string; caret: number }

/**
 * What choosing `name` writes: the name in place of what's typed (and the rest of the word the
 * caret is in). A name that needs braces (two words, a hyphen) gets `{}` unless they're already
 * there, and the caret goes inside them, ready for an amount; a one-word name leaves the caret after it.
 */
export function insertion(ctx: CompletionContext, name: string): Insertion {
  if (ctx.kind === 'unit') {
    return { start: ctx.start, end: ctx.end, text: name, caret: ctx.start + name.length }
  }
  if (ctx.braced) {
    return { start: ctx.start, end: ctx.end, text: name, caret: ctx.start + name.length + 1 }
  }
  // A recipe reference always takes braces: without them the reader stops at the `.`.
  if (ctx.kind === 'recipe' || needsBraces(name)) {
    return { start: ctx.start, end: ctx.end, text: `${name}{}`, caret: ctx.start + name.length + 1 }
  }
  return { start: ctx.start, end: ctx.end, text: name, caret: ctx.start + name.length }
}

/** `text` with `ins` applied: what the field holds afterwards. */
export function applyInsertion(text: string, ins: Insertion): string {
  return text.slice(0, ins.start) + ins.text + text.slice(ins.end)
}

/** Names compared ignoring case and accents: `Crème fraîche` and `creme fraiche` are one. */
export function nameKey(name: string): string {
  return name.trim().replace(/\s+/g, ' ').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
}

export type RecipeNames = {
  ingredients: NameCount[]
  cookware: NameCount[]
  /** The units each ingredient has in the steps, by {@link nameKey}. */
  ingredientUnits: Map<string, NameCount[]>
  /** The units the timers use. */
  timerUnits: NameCount[]
}

/** The ingredient names, cookware and units a recipe's steps use, with how often. */
export function recipeNames(sources: readonly string[]): RecipeNames {
  const tally = (map: Map<string, NameCount>, name: string) => {
    const k = nameKey(name)
    const found = map.get(k)
    if (found) {
      found.count++
    } else if (name) {
      map.set(k, { name, count: 1 })
    }
  }
  const ingredients = new Map<string, NameCount>()
  const cookware = new Map<string, NameCount>()
  const units = new Map<string, Map<string, NameCount>>()
  const timerUnits = new Map<string, NameCount>()
  for (const source of sources) {
    for (const m of scanStep(source, 0).mentions) {
      const unit = m.amount?.unit ?? ''
      if (m.kind === 'ingredient') {
        const name = m.nameRaw.trim()
        tally(ingredients, name)
        if (unit) {
          const k = nameKey(name)
          units.set(k, units.get(k) ?? new Map())
          tally(units.get(k) as Map<string, NameCount>, unit)
        }
      } else if (m.kind === 'cookware') {
        tally(cookware, m.nameRaw.trim())
      } else if (unit) {
        tally(timerUnits, unit)
      }
    }
  }
  return {
    ingredients: [...ingredients.values()],
    cookware: [...cookware.values()],
    ingredientUnits: new Map([...units].map(([k, v]) => [k, [...v.values()]])),
    timerUnits: [...timerUnits.values()]
  }
}

/** What a key does while the list is open: move the highlight, accept it, close the list, or nothing (the field gets the key). */
export type KeyAction = { kind: 'move'; active: number } | { kind: 'accept' } | { kind: 'close' } | null

/**
 * Keys while the list shows `count` suggestions with `active` highlighted (-1 for none): Up and
 * Down move (wrapping), Enter or Tab accept the highlighted one, Escape closes. With nothing
 * highlighted, Enter and Tab are the field's (a new line, the next control). Keys with Cmd, Ctrl or
 * Alt, and keys during an IME composition, are always the field's.
 */
export function completionKey(key: string, mods: { meta?: boolean; ctrl?: boolean; alt?: boolean; shift?: boolean; composing?: boolean }, count: number, active: number): KeyAction {
  if (count === 0 || mods.composing) {
    return null
  }
  if (key === 'Escape') {
    return { kind: 'close' }
  }
  if (mods.meta || mods.ctrl || mods.alt) {
    return null
  }
  if (key === 'ArrowDown') {
    return { kind: 'move', active: active < 0 ? 0 : (active + 1) % count }
  }
  if (key === 'ArrowUp') {
    return { kind: 'move', active: active < 0 ? count - 1 : (active - 1 + count) % count }
  }
  if ((key === 'Enter' || key === 'Tab') && !mods.shift && active >= 0) {
    return { kind: 'accept' }
  }
  return null
}

/**
 * Which suggestion starts highlighted: the first, unless what's typed ends in a space. Then the
 * person may be done with the name and going on with the sentence, so Enter stays a new line until
 * they pick one with the arrows.
 */
export function initialActive(ctx: CompletionContext): number {
  return /\s$/.test(ctx.query) ? -1 : 0
}
