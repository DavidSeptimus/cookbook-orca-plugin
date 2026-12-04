/**
 * A whole recipe written as a new Cooklang file, from the recipe model (Save as… from Paprika).
 *
 * Cooklang has no ingredient list of its own: ingredients are marked where a step names them. So
 * each ingredient is marked, with its amount, unit and note, at the first place a step names it
 * (`matchIngredients` in `src/cook.ts`, the matching Cook mode uses). Ingredients are looked for in
 * the steps of their own group first (a `FILLING` group in the `Filling` steps), then anywhere. One
 * that no step names goes into a "Have ready: …" step at the start of its group's section, so
 * nothing is lost. Durations written in a step (`bake for 30-35 minutes`) become timers.
 */

import { findDurations, matchIngredients, timerSeconds, type IngredientMatch } from '../../cook'
import { allIngredients } from '../../model'
import type { Ingredient, IngredientSection, Recipe, Step, StepToken } from '../../model'
import type { SerializeOptions, Serialized } from '../types'
import { ingredientMarkup, noteMarkup, yamlScalar } from './markup'

const URL_RE = /^https?:\/\//i

/** Text after a sigil that the reader takes as a braced name: anything up to a `{` on the same line. */
const BRACED_NAME = '[^\\s@#~{}][^\\n@#~{}]*\\{'

function norm(title: string): string {
  return title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
}

/** The step section an ingredient group goes with: same title, or one title inside the other (`LEMON TAHINI DRESSING`, `Dressing`). */
function pairSections(recipe: Recipe): Map<IngredientSection, number> {
  const pairs = new Map<IngredientSection, number>()
  const steps = recipe.stepSections
  if (recipe.ingredientSections.length === 1 && steps.length === 1) {
    pairs.set(recipe.ingredientSections[0], 0)
    return pairs
  }
  const used = new Set<number>()
  for (const group of recipe.ingredientSections) {
    const a = norm(group.title)
    const index = steps.findIndex((s, i) => {
      const b = norm(s.title)
      if (used.has(i)) {
        return false
      }
      return a === '' || b === '' ? a === b : a === b || ` ${a} `.includes(` ${b} `) || ` ${b} `.includes(` ${a} `)
    })
    if (index >= 0) {
      used.add(index)
      pairs.set(group, index)
    }
  }
  return pairs
}

function plainText(step: Step): string {
  return step.tokens.map((t) => (t.kind === 'text' ? t.text : t.name)).join('')
}

const hasMarkup = (step: Step) => step.tokens.some((t) => t.kind !== 'text')

/** Keeps the longest matches that don't overlap each other or `taken`. */
function accept(matches: IngredientMatch[], taken: IngredientMatch[]): IngredientMatch[] {
  const out: IngredientMatch[] = []
  for (const m of [...matches].sort((a, b) => b.end - b.start - (a.end - a.start))) {
    if (![...taken, ...out].some((t) => m.start < t.end && t.start < m.end)) {
      out.push(m)
    }
  }
  return out
}

/**
 * A name as a braced Cooklang name can hold it: no markup (`@ # ~ { }`), comment (`--`, `[-`) or
 * `\\`, no leading modifier, and no leading `./` that would make it a recipe reference.
 */
function cleanName(name: string): string {
  return name
    .replace(/--|\[-|[@#~{}\\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^(?:[&?\-+=]|\.{1,2}\/)+\s*/, '')
}

/** An ingredient's parts as Cooklang can hold them. */
type Cleaned = { name: string; quantity: string; unit: string; note: string }

class Writer {
  notices: string[] = []
  private renamed: string[] = []
  private noteBrackets = false
  private textChanged = false

  clean(item: Ingredient): Cleaned {
    const oneLine = (s: string) => s.replace(/\s+/g, ' ').trim()
    let name = cleanName(item.name)
    // `1 head of garlic` reads as unit `head`, name `of garlic`; the mention is `@garlic{1%head}`.
    if (item.unit.trim()) {
      name = name.replace(/^of\s+/i, '')
    }
    if (!name) {
      name = cleanName(item.raw ?? '') || 'ingredient'
    }
    if (name !== oneLine(item.name) && name !== oneLine(item.name).replace(/^of\s+/i, '')) {
      this.renamed.push(`“${item.name.trim() || item.raw || ''}” as “${name}”`)
    }
    const note = oneLine(item.note.replace(/--/g, '—'))
    const bracketed = note.replace(/\(/g, '[').replace(/\)/g, ']')
    if (bracketed !== note) {
      this.noteBrackets = true
    }
    return {
      name,
      quantity: oneLine(item.quantity.replace(/[{}%]/g, ' ')).replace(/^=+/, ''),
      unit: oneLine(item.unit.replace(/[{}%]/g, ' ')),
      note: bracketed
    }
  }

  /** `@name{qty%unit}(note)`, with braces kept or a space added where the next character would join it. */
  mention(item: Ingredient, after: string): string {
    const c = this.clean(item)
    let s = ingredientMarkup(c, item.optional ? '?' : '', item.fixed)
    if (!/[})]$/.test(s) && /^[\p{L}\p{M}\p{N}_{]/u.test(after)) {
      s += '{}'
    }
    // `@salt(` or `@salt{}(` would read the parenthesis as its note.
    if (!s.endsWith(')') && after === '(') {
      s += ' '
    }
    return s
  }

  /**
   * Plain step or note text made safe as Cooklang: a sigil that would start markup gets a space
   * after it (`#1` as `# 1`), `--` (a comment) becomes an em dash, and `[-` a spaced bracket.
   * `after` is what follows, so a sigil at the end isn't joined to the next mention.
   */
  escape(text: string, after = ''): string {
    let out = this.uncomment(text + after)
      .replace(new RegExp(`@(?=[\\p{L}\\p{M}\\p{N}_@&?\\-+{.]|${BRACED_NAME})`, 'gu'), '@ ')
      .replace(new RegExp(`#(?=[\\p{L}\\p{M}\\p{N}_&?{]|${BRACED_NAME})`, 'gu'), '# ')
      .replace(new RegExp(`~(?=\\{|${BRACED_NAME})`, 'g'), '~ ')
    out = out.slice(0, out.length - after.length)
    if (out !== text) {
      this.textChanged = true
    }
    return out
  }

  /** `--` (a comment) as an em dash and `[-` as a spaced bracket, for notes and steps alike. */
  uncomment(text: string): string {
    const out = text.replace(/--+/g, '—').replace(/\[-/g, '[ -')
    if (out !== text) {
      this.textChanged = true
    }
    return out
  }

  /** Durations in plain text as `~{n%unit}` timers, when the number and unit are plain to read. */
  timers(text: string, after: string): string {
    let out = ''
    let last = 0
    for (const d of findDurations(text)) {
      const m = text
        .slice(d.start, d.end)
        .match(/^(\d+(?:\.\d+)?(?:\s*[½⅓⅔¼¾])?|[½⅓⅔¼¾])(?:(\s*[-–]\s*|\s+to\s+|\s+and\s+)(\d+(?:\.\d+)?(?:\s*[½⅓⅔¼¾])?|[½⅓⅔¼¾]))?\s*(seconds?|secs?|minutes?|mins?|hours?|hrs?|hr)$/i)
      if (!m) {
        continue
      }
      const quantity = (m[3] ? `${m[1]}-${m[3]}` : m[1]).replace(/\s+/g, '')
      if (timerSeconds(quantity, m[4]) === null) {
        continue
      }
      // `between 2 and 4 hours` is the range `~{2-4%hours}`, never `between 2 and ~{4%hours}`.
      const lead = /\band\b/i.test(m[2] ?? '') ? text.slice(last, d.start).replace(/\bbetween\s+$/i, '') : text.slice(last, d.start)
      out += this.escape(lead, '~') + `~{${quantity}%${m[4]}}`
      last = d.end
    }
    return out + this.escape(text.slice(last), after)
  }

  /** One step's text with its ingredients marked and durations as timers. */
  stepText(text: string, matches: IngredientMatch[]): string {
    let out = ''
    let at = 0
    for (const m of [...matches].sort((a, b) => a.start - b.start)) {
      out += this.timers(text.slice(at, m.start), '@')
      out += this.mention(m.item, text[m.end] ?? '')
      at = m.end
    }
    out += this.timers(text.slice(at), '')
    return this.lines(out)
  }

  /** A step from Cooklang tokens, as read from a `.cook` file. */
  tokenText(tokens: StepToken[]): string {
    const out = tokens
      .map((t, i) => {
        const next = tokens[i + 1]
        const after = next ? (next.kind === 'text' ? next.text[0] ?? '' : '@') : ''
        if (t.kind === 'text') {
          return this.escape(t.text, after)
        }
        if (t.kind === 'ingredient') {
          return this.mention({ ...t, id: '', optional: false, quantityEditable: true }, after)
        }
        if (t.kind === 'cookware') {
          return `#${t.name}{${t.quantity}}`
        }
        return `~${t.name}{${t.quantity}${t.unit ? `%${t.unit}` : ''}}`
      })
      .join('')
    return this.lines(out)
  }

  /** Line breaks inside a step as Cooklang's `\` breaks; a line can't start a section or note. */
  lines(text: string): string {
    return text
      .trim()
      .split(/\s*\n\s*/)
      .map((line) => {
        const safe = line.replace(/^[=>\s]+/, '')
        if (safe !== line) {
          this.textChanged = true
        }
        return safe
      })
      .filter(Boolean)
      .join(' \\\n')
  }

  finish(): void {
    if (this.renamed.length) {
      this.notices.push(`Cooklang names can’t hold @, #, ~, braces or --, so ${list(this.renamed)}.`)
    }
    if (this.noteBrackets) {
      this.notices.push('Brackets inside ingredient notes became [ ], since a Cooklang note ends at the first “)”.')
    }
    if (this.textChanged) {
      this.notices.push('Some step or note text had characters Cooklang reads as markup (@, #, ~, -- or a leading = or >), so they were spaced out or replaced.')
    }
  }
}

function list(items: string[]): string {
  return items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`
}

function frontMatter(r: Recipe): string[] {
  const lines: string[] = []
  const put = (key: string, value: string) => {
    if (value.trim()) {
      lines.push(`${key}: ${yamlScalar(value)}`)
    }
  }
  put('title', r.title)
  put('description', r.description)
  put('author', r.author)
  put('servings', r.servings)
  put('prep time', r.prepTime)
  put('cook time', r.cookTime)
  put('time required', r.totalTime)
  if (r.source.trim() && r.sourceUrl.trim()) {
    lines.push('source:', `  name: ${yamlScalar(r.source)}`, `  url: ${yamlScalar(r.sourceUrl)}`)
  } else {
    put('source', r.sourceUrl || r.source)
  }
  put('locale', r.locale)
  if (r.tags.length) {
    lines.push('tags:', ...r.tags.map((t) => `  - ${yamlScalar(t)}`))
  }
  if (URL_RE.test(r.image)) {
    put('image', r.image)
  }
  if (r.rating) {
    lines.push(`rating: ${r.rating}`)
  }
  if (r.favorite) {
    lines.push('favorite: true')
  }
  return lines.length ? ['---', ...lines, '---'] : []
}

export function serializeCooklang(recipe: Recipe, options: SerializeOptions = {}): Serialized {
  const w = new Writer()
  const items = allIngredients(recipe)
  const sections = recipe.stepSections.length ? recipe.stepSections : [{ id: 'section:0', title: '', steps: [] }]
  const placed = new Set<Ingredient>()
  const found = new Map<Step, IngredientMatch[]>()
  const native = sections.some((s) => s.steps.some(hasMarkup))

  if (native) {
    // Already Cooklang: the steps carry their ingredients.
    const named = new Set(sections.flatMap((s) => s.steps.flatMap((st) => st.tokens.flatMap((t) => (t.kind === 'ingredient' ? [t.name.toLowerCase()] : [])))))
    items.filter((i) => named.has(i.name.toLowerCase())).forEach((i) => placed.add(i))
  } else {
    const pairs = pairSections(recipe)
    const place = (step: Step, candidates: Ingredient[], all: Ingredient[]) => {
      const free = candidates.filter((i) => !placed.has(i))
      if (!free.length) {
        return
      }
      const taken = found.get(step) ?? []
      const kept = accept(matchIngredients(plainText(step), free, all), taken)
      kept.forEach((m) => placed.add(m.item))
      found.set(step, [...taken, ...kept])
    }
    // First each group in its own section's steps, where a lone word is less often ambiguous.
    for (const [group, index] of pairs) {
      for (const step of sections[index].steps) {
        place(step, group.items, group.items)
      }
    }
    // Then groups with no section of their own (`TO SERVE`), anywhere; then anything still loose.
    // Both judge a lone word against every ingredient.
    const unpaired = recipe.ingredientSections.filter((g) => !pairs.has(g)).flatMap((g) => g.items)
    for (const pool of [unpaired, items]) {
      for (const section of sections) {
        for (const step of section.steps) {
          place(step, pool, items)
        }
      }
    }
    const lostTitles = recipe.ingredientSections.filter((g) => g.title && !pairs.has(g)).map((g) => `“${g.title}”`)
    if (lostTitles.length) {
      w.notices.push(`Cooklang groups ingredients by the step section that uses them, and no section matches the ingredient group${lostTitles.length > 1 ? 's' : ''} ${list(lostTitles)}, so ${lostTitles.length > 1 ? 'those titles are' : 'that title is'} gone.`)
    }
  }

  // Ingredients no step names: a "Have ready" step at the start of their group's section.
  const leftovers = new Map<number, Ingredient[]>()
  if (items.some((i) => !placed.has(i))) {
    const pairs = pairSections(recipe)
    for (const group of recipe.ingredientSections) {
      for (const item of group.items.filter((i) => !placed.has(i))) {
        const at = pairs.get(group) ?? 0
        leftovers.set(at, [...(leftovers.get(at) ?? []), item])
      }
    }
    const names = [...leftovers.values()].flat().map((i) => `“${i.name || i.raw}”`)
    w.notices.push(`No step names ${list(names)}, so ${names.length > 1 ? 'they’re' : 'it’s'} in a “Have ready” step.`)
  }

  const paragraphs: string[] = []
  for (const note of recipe.notes) {
    // One `>` paragraph per line, since Cooklang joins the lines of one note.
    for (const line of note.text.split(/\r?\n/).filter((l) => l.trim())) {
      paragraphs.push(noteMarkup(w.uncomment(line.trim()), '\n'))
    }
  }
  sections.forEach((section, index) => {
    const title = section.title.replace(/\s+/g, ' ').trim()
    if (title || index > 0) {
      paragraphs.push(title ? `= ${title}` : '=')
    }
    const ready = leftovers.get(index)
    if (ready?.length) {
      paragraphs.push(`Have ready: ${ready.map((item, i) => w.mention(item, i < ready.length - 1 ? ',' : '.')).join(', ')}.`)
    }
    for (const step of section.steps) {
      const text = hasMarkup(step) ? w.tokenText(step.tokens) : w.stepText(plainText(step), found.get(step) ?? [])
      if (text) {
        paragraphs.push(text)
      }
    }
  })

  if (recipe.image.startsWith('data:') && !options.photoFile) {
    w.notices.push('A Cooklang file can’t hold a photo. Save it with Save as → Photo and keep it beside the recipe with the same name; Cooklang apps show it.')
  } else if (recipe.image && !recipe.image.startsWith('data:') && !URL_RE.test(recipe.image)) {
    w.notices.push('The photo isn’t a link or an embedded image, so it’s left out.')
  }
  w.finish()

  const head = frontMatter(recipe)
  const text = [head.join('\n'), ...paragraphs].filter(Boolean).join('\n\n') + '\n'
  return { text, notices: w.notices }
}
