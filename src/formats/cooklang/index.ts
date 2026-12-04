import { emptyRecipe, isYes, ratingOf } from '../../model'
import type {
  Ingredient,
  IngredientSection,
  MentionAmount,
  MetaField,
  Recipe,
  RecipeEdit,
  RecipeFile,
  Step,
  StepSection
} from '../../model'
import { summedAmount } from '../../sums'
import type { TextFormatAdapter } from '../types'
import { amountText, ingredientMarkup, needsBraces, noteMarkup, yamlScalar } from './markup'
import { applyFixes, recipeIssues } from './issues'
import { serializeCooklang } from './write'
import {
  decodeEntities,
  mentionAmount,
  parseDocument,
  recipeReference,
  scanStep,
  stripComments,
  type CookDocument,
  type Mention,
  type ParagraphBlock,
  type YamlEntry
} from './syntax'

/** Metadata keys per field, canonical first (https://cooklang.org/docs/conventions/). */
const META_KEYS: Record<Exclude<MetaField, 'source' | 'sourceUrl'>, string[]> = {
  title: ['title'],
  description: ['description', 'introduction'],
  author: ['author', 'source.author'],
  servings: ['servings', 'serves', 'yield'],
  prepTime: ['prep time', 'time.prep'],
  cookTime: ['cook time', 'time.cook'],
  // `total time` isn’t in the conventions, but 46% of one large collection uses it: read, and written back under its own key.
  totalTime: ['time required', 'time', 'duration', 'total time'],
  tags: ['tags']
}
const IMAGE_KEYS = ['image', 'images', 'picture', 'pictures']
/** Not in Cooklang's conventions, which have no rating or favorite: plain lowercase keys, documented in docs/reference.md. */
const RATING_KEYS = ['rating']
const FAVORITE_KEYS = ['favorite', 'favourite']
const URL_RE = /^https?:\/\//i

type IngredientRow = {
  section: number
  key: string
  mentions: Mention[]
}

type Parsed = {
  doc: CookDocument
  recipe: Recipe
  steps: { id: string; block: ParagraphBlock; mentions: Mention[] }[]
  notes: { id: string; block: ParagraphBlock }[]
  rows: Map<string, IngredientRow>
}

function entries(doc: CookDocument): YamlEntry[] {
  return [...(doc.frontMatter?.entries ?? []), ...doc.legacy]
}

function findEntry(doc: CookDocument, paths: string[]): YamlEntry | undefined {
  const all = entries(doc)
  for (const path of paths) {
    const hit = all.find((e) => e.path === path && e.style !== 'map')
    if (hit) {
      return hit
    }
  }
  return undefined
}

/**
 * A metadata value as the card shows it: HTML entities decoded (`America&#8217;s`), and timer or
 * amount markup reduced to its words (`4 to ~{5%hours}` reads `4 to 5 hours`).
 */
function shown(value: string): string {
  return decodeEntities(value).replace(/~[^\s{}~]*\{([^{}]*)\}/g, (_, inner: string) => inner.replace(/%/g, ' ').replace(/\s+/g, ' ').trim())
}

function scalar(entry: YamlEntry | undefined): string {
  if (!entry) {
    return ''
  }
  return shown(Array.isArray(entry.value) ? entry.value.join(', ') : entry.value)
}

function list(entry: YamlEntry | undefined): string[] {
  if (!entry) {
    return []
  }
  if (Array.isArray(entry.value)) {
    return entry.value.map(shown)
  }
  return shown(entry.value)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
}

function rowKey(m: Mention): string {
  // A recipe reference is its path: `./sauces/Hollandaise` and an ingredient called Hollandaise are two rows.
  const reference = recipeReference(m.nameRaw)
  return `${reference ? `ref:${reference.toLowerCase()}` : m.name.toLowerCase()}${m.modifiers.includes('?') ? '?' : ''}`
}

function analyse(text: string): Parsed {
  const doc = parseDocument(text)
  const recipe = emptyRecipe()
  recipe.title = scalar(findEntry(doc, META_KEYS.title))
  recipe.description = scalar(findEntry(doc, META_KEYS.description))
  recipe.author = scalar(findEntry(doc, META_KEYS.author))
  recipe.servings = scalar(findEntry(doc, META_KEYS.servings))
  recipe.prepTime = scalar(findEntry(doc, META_KEYS.prepTime))
  recipe.cookTime = scalar(findEntry(doc, META_KEYS.cookTime))
  recipe.totalTime = scalar(findEntry(doc, META_KEYS.totalTime))
  recipe.tags = list(findEntry(doc, META_KEYS.tags))
  const source = scalar(findEntry(doc, ['source']))
  const sourceName = scalar(findEntry(doc, ['source.name']))
  const sourceUrl = scalar(findEntry(doc, ['source.url']))
  recipe.sourceUrl = sourceUrl || (URL_RE.test(source) ? source : '')
  recipe.source = sourceName || (URL_RE.test(source) ? '' : source)
  recipe.locale = scalar(findEntry(doc, ['locale']))
  recipe.image = list(findEntry(doc, IMAGE_KEYS))[0] ?? ''
  recipe.rating = ratingOf(scalar(findEntry(doc, RATING_KEYS)))
  recipe.favorite = isYes(scalar(findEntry(doc, FAVORITE_KEYS)))

  const stepSections: StepSection[] = doc.sections.map((s, i) => ({
    id: `section:${i}`,
    title: s.header?.title ?? '',
    steps: []
  }))
  const steps: Parsed['steps'] = []
  const notes: Parsed['notes'] = []
  const cookware = new Set<string>()
  const rows = new Map<string, IngredientRow>()
  const rowOrder: string[][] = doc.sections.map(() => [])
  const byName = new Map<string, string>()
  for (const block of doc.blocks) {
    if (block.kind === 'note') {
      const id = `note:${notes.length}`
      notes.push({ id, block })
      const noteText = doc.lines
        .slice(block.firstLine, block.lastLine + 1)
        .map((l) => stripComments(l.text).replace(/^\s*>\s?/, '').trim())
        .join(' ')
        .trim()
      recipe.notes.push({ id, text: noteText })
      continue
    }
    if (block.kind !== 'step') {
      continue
    }
    const raw = text.slice(block.start, block.end)
    const scanned = scanStep(raw, block.start)
    if (!scanned.tokens.length) {
      continue
    }
    const id = `step:${steps.length}`
    steps.push({ id, block, mentions: scanned.mentions })
    const step: Step = { id, source: raw.replace(/\r\n?/g, '\n'), tokens: scanned.tokens }
    stepSections[block.section].steps.push(step)
    for (const m of scanned.mentions) {
      if (m.kind === 'cookware') {
        cookware.add(m.name)
      }
      if (m.kind !== 'ingredient' || m.modifiers.includes('-')) {
        continue
      }
      const key = rowKey(m)
      // `@&flour` refers to an earlier `@flour`, possibly in another section.
      const earlier = m.modifiers.includes('&') ? byName.get(key) : undefined
      const rowId = earlier ?? byName.get(`${block.section}|${key}`) ?? `ingredient:${block.section}:${rowOrder[block.section].length}`
      if (!rows.has(rowId)) {
        rows.set(rowId, { section: block.section, key, mentions: [] })
        rowOrder[block.section].push(rowId)
        byName.set(`${block.section}|${key}`, rowId)
        if (!byName.has(key)) {
          byName.set(key, rowId)
        }
      }
      rows.get(rowId)?.mentions.push(m)
    }
  }
  recipe.stepSections = stepSections
  recipe.cookware = [...cookware]
  recipe.ingredientSections = doc.sections.map(
    (s, i): IngredientSection => ({
      id: `section:${i}`,
      title: s.header?.title ?? '',
      items: rowOrder[i].map((rowId) => rowToIngredient(rowId, rows.get(rowId) as IngredientRow))
    })
  )
  return { doc, recipe, steps, notes, rows }
}

function quantifiedMentions(row: IngredientRow): Mention[] {
  return row.mentions.filter((m) => m.amount && (m.amount.quantity || m.amount.unit))
}

function rowToIngredient(id: string, row: IngredientRow): Ingredient {
  const named = row.mentions.find((m) => !m.modifiers.includes('&')) ?? row.mentions[0]
  const reference = recipeReference(named.nameRaw)
  const amounts = quantifiedMentions(row).map(mentionAmount)
  let quantity = ''
  let unit = ''
  let fixed = amounts.some((a) => a.fixed)
  // `{3/4%cup + 1%Tbsp}` adds up like two mentions do.
  const each = amounts.flatMap((a): MentionAmount[] => a.parts ?? [{ quantity: a.quantity, unit: a.unit, fixed: a.fixed }])
  let parts: MentionAmount[] | undefined
  if (each.length === 1) {
    ;({ quantity, unit } = each[0])
  } else if (each.length > 1) {
    parts = each
    ;({ quantity, unit, fixed } = summedAmount(parts))
  }
  return {
    id,
    quantity,
    unit,
    name: named.name,
    note: row.mentions.map(mentionAmount).find((a) => a.note)?.note ?? '',
    optional: named.modifiers.includes('?'),
    fixed,
    quantityEditable: each.length <= 1,
    ...(parts ? { parts } : {}),
    ...(reference ? { reference } : {})
  }
}

export function parseCooklang(text: string): RecipeFile {
  return { recipes: [analyse(text).recipe], warnings: [] }
}

// ---------------------------------------------------------------- editing

type Splice = { start: number; end: number; text: string }

function applySplices(text: string, splices: Splice[]): string {
  let out = text
  for (const s of [...splices].sort((a, b) => b.start - a.start)) {
    out = out.slice(0, s.start) + s.text + out.slice(s.end)
  }
  return out
}

function withEol(text: string, eol: string): string {
  return text.replace(/\r\n|\n|\r/g, eol)
}

/** Start of line `i`, or the end of the text past the last line. */
function lineStart(doc: CookDocument, i: number): number {
  return i < doc.lines.length ? doc.lines[i].start : doc.text.length
}

/** Removes whole lines `first..last` and one blank line around them, so no gap is left doubled. */
function removeLines(doc: CookDocument, first: number, last: number): Splice {
  const n = doc.lines.length
  const blank = (i: number) => i >= 0 && i < n && doc.lines[i].text.trim() === ''
  let a = first
  let b = last
  if (blank(a - 1) && (blank(b + 1) || b + 1 >= n)) {
    a -= 1
  } else if (a === 0 && blank(b + 1)) {
    b += 1
  }
  if (b + 1 < n) {
    return { start: doc.lines[a].start, end: lineStart(doc, b + 1), text: '' }
  }
  return { start: a === 0 ? 0 : doc.lines[a - 1].end, end: doc.text.length, text: '' }
}

/** Inserts a paragraph after `offset` (the end of a line), with a blank line on each side. */
function insertParagraph(doc: CookDocument, offset: number, paragraph: string): Splice {
  const eol = doc.eol
  const before = doc.text.slice(0, offset)
  const body = withEol(paragraph, eol)
  if (before.trim() === '') {
    const rest = doc.text.slice(offset).replace(/^[\r\n]+/, '')
    return { start: 0, end: doc.text.length - rest.length, text: rest ? body + eol + eol : body + eol }
  }
  const atEnd = doc.text.slice(offset).trim() === ''
  return { start: offset, end: offset, text: eol + eol + body + (atEnd && !doc.text.slice(offset) ? eol : '') }
}

/**
 * The name a mention is written with after the card's name field says `typed`. A plain name is
 * replaced as typed, so typing `./sauces/Hollandaise` makes it a recipe reference. A reference
 * stays one: its field holds the path (src/model.ts `editableName`), and what's typed is the new
 * path when it starts with `./` or `../`, else the name in the same folder (`Béarnaise` for
 * `./sauces/Hollandaise` is `./sauces/Béarnaise`). The path, its display name or nothing at all
 * changes nothing.
 */
function renamed(m: Mention, typed: string | undefined): string {
  if (typed === undefined) {
    return m.nameRaw
  }
  const t = typed.trim()
  const path = recipeReference(m.nameRaw)
  if (!path) {
    return t !== m.name ? t : m.nameRaw
  }
  if (t === '' || t === path || t === m.name) {
    return m.nameRaw
  }
  return /^\.{1,2}\//.test(t) ? t : `${path.slice(0, path.lastIndexOf('/') + 1)}${t}`
}

function rewriteMention(
  m: Mention,
  original: string,
  change: { name?: string; quantity?: string; unit?: string; note?: string }
): string {
  const nameRaw = renamed(m, change.name)
  // Compared with the amount and note as the card reads them (`{4.5%cups (540 g)}` is 4.5 cups,
  // note `540 g`); a change writes them the spec's way, `{4.5%cups}(540 g)`.
  const read = mentionAmount(m)
  let amountRaw = m.amount?.raw
  const amountChanged =
    (change.quantity !== undefined || change.unit !== undefined) &&
    ((change.quantity ?? read.quantity).trim() !== read.quantity || (change.unit ?? read.unit).trim() !== read.unit)
  const noteChanged = change.note !== undefined && change.note.trim() !== read.note
  if (amountChanged || (noteChanged && m.amount?.reading?.note)) {
    amountRaw = amountText(m.amount?.fixed ?? false, (change.quantity ?? read.quantity).trim(), (change.unit ?? read.unit).trim())
  }
  let noteText = m.note?.text
  if (noteChanged) {
    noteText = (change.note ?? '').trim()
  } else if (amountChanged && m.amount?.reading?.note) {
    noteText = read.note
  }
  const hasNote = noteText !== undefined && noteText !== ''
  if (amountRaw === undefined && (needsBraces(nameRaw) || hasNote)) {
    amountRaw = ''
  }
  const sigil = m.kind === 'ingredient' ? '@' : m.kind === 'cookware' ? '#' : '~'
  const rebuilt = `${sigil}${m.modifiers}${nameRaw}${amountRaw !== undefined ? `{${amountRaw}}` : ''}${hasNote ? `(${noteText})` : ''}`
  // Keep the author's spelling when the parts read the same.
  return rebuilt === original || sameMention(rebuilt, original) ? original : rebuilt
}

function sameMention(a: string, b: string): boolean {
  const ma = scanStep(a, 0).mentions[0]
  const mb = scanStep(b, 0).mentions[0]
  return (
    !!ma &&
    !!mb &&
    ma.nameRaw === mb.nameRaw &&
    ma.modifiers === mb.modifiers &&
    (ma.amount?.quantity ?? '') === (mb.amount?.quantity ?? '') &&
    (ma.amount?.unit ?? '') === (mb.amount?.unit ?? '') &&
    (ma.amount?.fixed ?? false) === (mb.amount?.fixed ?? false) &&
    (ma.note?.text ?? '') === (mb.note?.text ?? '')
  )
}

function setMeta(p: Parsed, field: MetaField, value: string | string[]): Splice[] {
  const { doc } = p
  if (field === 'source' || field === 'sourceUrl') {
    return setSource(p, field, String(value))
  }
  const keys = META_KEYS[field]
  const entry = findEntry(doc, keys)
  return writeEntry(doc, entry, keys[0], value)
}

function setSource(p: Parsed, field: 'source' | 'sourceUrl', value: string): Splice[] {
  const { doc, recipe } = p
  const nested = findEntry(doc, [field === 'source' ? 'source.name' : 'source.url'])
  if (nested) {
    return writeEntry(doc, nested, nested.key, value)
  }
  const flat = findEntry(doc, ['source'])
  const flatIsUrl = flat ? URL_RE.test(scalar(flat)) : false
  if (!flat || scalar(flat) === '' || (field === 'sourceUrl') === flatIsUrl) {
    return writeEntry(doc, flat, 'source', value)
  }
  // `source` holds the other half: switch to the nested form the conventions describe.
  const name = field === 'source' ? value : recipe.source
  const url = field === 'sourceUrl' ? value : recipe.sourceUrl
  if (flat.style === 'legacy') {
    return [
      ...writeEntry(doc, flat, flat.key, field === 'source' ? recipe.sourceUrl : recipe.source),
      ...writeEntry(doc, undefined, field === 'source' ? 'source.name' : 'source.url', value)
    ]
  }
  const lines = [`${flat.indent}${flat.key}:`]
  if (name.trim()) {
    lines.push(`${flat.indent}  name: ${yamlScalar(name)}`)
  }
  if (url.trim()) {
    lines.push(`${flat.indent}  url: ${yamlScalar(url)}`)
  }
  return [replaceEntryLines(doc, flat, lines.join(doc.eol))]
}

function replaceEntryLines(doc: CookDocument, entry: YamlEntry, text: string): Splice {
  return { start: doc.lines[entry.firstLine].start, end: doc.lines[entry.lastLine].end, text }
}

function entryText(doc: CookDocument, entry: YamlEntry | undefined, key: string, value: string | string[], indent: string, raw = false): string {
  if (Array.isArray(value)) {
    if (entry?.style === 'inline-list') {
      return `${indent}${key}: [${value.map(yamlScalar).join(', ')}]`
    }
    if (entry?.style === 'scalar' || entry?.style === 'legacy') {
      return `${indent}${key}: ${value.join(', ')}`
    }
    const prefix = entry?.itemPrefix ?? `${indent}  - `
    return [`${indent}${key}:`, ...value.map((v) => `${prefix}${yamlScalar(v)}`)].join(doc.eol)
  }
  return `${indent}${key}: ${raw ? value.trim() : yamlScalar(value)}`
}

/** `raw` writes a scalar as is, for YAML numbers and booleans (`rating: 4`, `favorite: true`) that `yamlScalar` would quote. */
function writeEntry(doc: CookDocument, entry: YamlEntry | undefined, key: string, value: string | string[], raw = false): Splice[] {
  const empty = Array.isArray(value) ? value.length === 0 : value.trim() === ''
  if (entry) {
    const current = entry.value
    if (JSON.stringify(Array.isArray(current) ? current : current.trim()) === JSON.stringify(Array.isArray(value) ? value : value.trim())) {
      return []
    }
    if (empty) {
      const parent = entry.parent
      const gone = parent && parent.children?.length === 1 ? parent : entry
      const fm = doc.frontMatter
      if (fm && gone.firstLine === fm.open + 1 && gone.lastLine === fm.close - 1) {
        // The last field: the front matter goes too, rather than staying as an empty `---` pair.
        return [removeLines(doc, fm.open, fm.close)]
      }
      return [removeLines(doc, gone.firstLine, gone.lastLine)]
    }
    if (entry.style === 'legacy') {
      const line = doc.lines[entry.firstLine]
      const lead = line.text.match(/^\s*>>\s*/)?.[0] ?? '>> '
      const v = Array.isArray(value) ? value.join(', ') : value.trim()
      return [{ start: line.start, end: line.end, text: `${lead}${entry.key}: ${v}` }]
    }
    return [replaceEntryLines(doc, entry, entryText(doc, entry, entry.key, value, entry.indent, raw))]
  }
  if (empty) {
    return []
  }
  if (doc.frontMatter) {
    const close = doc.lines[doc.frontMatter.close]
    return [{ start: close.start, end: close.start, text: entryText(doc, undefined, key, value, '', raw) + doc.eol }]
  }
  if (doc.legacy.length) {
    const last = doc.lines[doc.legacy[doc.legacy.length - 1].firstLine]
    const v = Array.isArray(value) ? value.join(', ') : value.trim()
    return [{ start: last.end, end: last.end, text: `${doc.eol}>> ${key}: ${v}` }]
  }
  // No metadata yet: start the YAML front matter the spec describes.
  const block = ['---', entryText(doc, undefined, key, value, '', raw), '---'].join(doc.eol)
  const rest = doc.text.replace(/^[\r\n]+/, '')
  return [{ start: 0, end: doc.text.length - rest.length, text: block + doc.eol + (rest ? doc.eol : '') }]
}

function stepById(p: Parsed, id: string) {
  const step = p.steps.find((s) => s.id === id)
  if (!step) {
    throw new Error(`No step ${id} in this recipe`)
  }
  return step
}

function sectionIndex(id: string): number {
  const n = Number(id.split(':')[1])
  return Number.isInteger(n) ? n : 0
}

/** Where a new paragraph goes at the end of section `index`. */
function sectionEnd(p: Parsed, index: number): number {
  const inSection = p.doc.blocks.filter((b) => b.section === index)
  const last = inSection[inSection.length - 1]
  if (last) {
    return last.end
  }
  const header = p.doc.sections[index]?.header
  if (header) {
    return p.doc.lines[header.line].end
  }
  const lastLegacy = p.doc.legacy[p.doc.legacy.length - 1]
  if (lastLegacy) {
    return p.doc.lines[lastLegacy.lastLine].end
  }
  if (p.doc.frontMatter) {
    return p.doc.lines[p.doc.frontMatter.close].end
  }
  return 0
}

function stepSplices(p: Parsed, edit: RecipeEdit): Splice[] {
  const { doc } = p
  switch (edit.kind) {
    case 'step.update': {
      const step = stepById(p, edit.id)
      const source = edit.source.replace(/\s+$/, '')
      if (!source.trim()) {
        return [removeLines(doc, step.block.firstLine, step.block.lastLine)]
      }
      const next = withEol(source, doc.eol)
      return next === doc.text.slice(step.block.start, step.block.end) ? [] : [{ start: step.block.start, end: step.block.end, text: next }]
    }
    case 'step.add': {
      const source = edit.source.replace(/\s+$/, '')
      const anchor = edit.afterId ? stepById(p, edit.afterId).block.end : sectionEnd(p, sectionIndex(edit.sectionId))
      return [insertParagraph(doc, anchor, source || 'New step.')]
    }
    case 'step.remove': {
      const step = stepById(p, edit.id)
      return [removeLines(doc, step.block.firstLine, step.block.lastLine)]
    }
    case 'step.move': {
      const index = p.steps.findIndex((s) => s.id === edit.id)
      const other = p.steps[index + edit.offset]
      const step = p.steps[index]
      if (!step || !other || other.block.section !== step.block.section) {
        return []
      }
      const a = doc.text.slice(step.block.start, step.block.end)
      const b = doc.text.slice(other.block.start, other.block.end)
      return [
        { start: step.block.start, end: step.block.end, text: b },
        { start: other.block.start, end: other.block.end, text: a }
      ]
    }
    default:
      return []
  }
}

function ingredientSplices(p: Parsed, edit: RecipeEdit): Splice[] {
  const { doc } = p
  switch (edit.kind) {
    case 'ingredient.update': {
      const row = p.rows.get(edit.id)
      if (!row) {
        throw new Error(`No ingredient ${edit.id} in this recipe`)
      }
      const ingredient = rowToIngredient(edit.id, row)
      const quantified = quantifiedMentions(row)
      const amountTarget = quantified.length === 1 ? quantified[0] : quantified.length === 0 ? row.mentions.find((m) => !m.modifiers.includes('&')) ?? row.mentions[0] : undefined
      const noteTarget = row.mentions.find((m) => mentionAmount(m).note) ?? row.mentions.find((m) => !m.modifiers.includes('&')) ?? row.mentions[0]
      const amountChanged = edit.value.quantity.trim() !== ingredient.quantity || edit.value.unit.trim() !== ingredient.unit
      const splices: Splice[] = []
      for (const m of row.mentions) {
        const original = doc.text.slice(m.start, m.end)
        const change: Parameters<typeof rewriteMention>[2] = { name: edit.value.name }
        if (m === amountTarget && amountChanged) {
          change.quantity = edit.value.quantity
          change.unit = edit.value.unit
        }
        if (m === noteTarget) {
          change.note = edit.value.note
        }
        const next = rewriteMention(m, original, change)
        if (next !== original) {
          splices.push({ start: m.start, end: m.end, text: next })
        }
      }
      return splices
    }
    case 'ingredient.remove': {
      const row = p.rows.get(edit.id)
      if (!row) {
        throw new Error(`No ingredient ${edit.id} in this recipe`)
      }
      // The words stay in the sentence; only the markup goes.
      return row.mentions.map((m) => ({ start: m.start, end: m.end, text: m.name }))
    }
    case 'ingredient.add': {
      if (!edit.value.name.trim()) {
        return []
      }
      const markup = ingredientMarkup(edit.value)
      if (edit.stepId) {
        const step = stepById(p, edit.stepId)
        const last = doc.lines[step.block.lastLine]
        const comment = last.text.search(/\s*(--|\[-)/)
        const at = comment >= 0 ? last.start + comment : last.end
        return [{ start: at, end: at, text: ` ${markup}` }]
      }
      return [insertParagraph(doc, sectionEnd(p, sectionIndex(edit.sectionId)), markup)]
    }
    default:
      return []
  }
}

function otherSplices(p: Parsed, edit: RecipeEdit): Splice[] {
  const { doc } = p
  switch (edit.kind) {
    case 'meta':
      return setMeta(p, edit.field, edit.value)
    case 'rating': {
      // Clearing removes the line; a rating already shown as this many stars stays as written.
      const value = ratingOf(edit.value)
      return value === p.recipe.rating ? [] : writeEntry(doc, findEntry(doc, RATING_KEYS), 'rating', value ? String(value) : '', true)
    }
    case 'favorite':
      // Unmarking removes the line rather than writing `favorite: false`.
      return edit.value === p.recipe.favorite ? [] : writeEntry(doc, findEntry(doc, FAVORITE_KEYS), 'favorite', edit.value ? 'true' : '', true)
    case 'section.rename': {
      const index = sectionIndex(edit.id)
      const header = doc.sections[index]?.header
      const title = edit.title.trim()
      if (header) {
        const line = doc.lines[header.line]
        const trail = header.trail ? ` ${header.trail}` : ''
        const next = `${header.lead}${title ? ` ${title}` : ''}${title ? trail : ''}`
        return header.title === title ? [] : [{ start: line.start, end: line.end, text: next }]
      }
      if (!title) {
        return []
      }
      const first = doc.blocks.find((b) => b.section === index)
      if (first) {
        return [{ start: first.start, end: first.start, text: `= ${title}${doc.eol}${doc.eol}` }]
      }
      return [insertParagraph(doc, sectionEnd(p, index), `= ${title}`)]
    }
    case 'section.add':
      return [insertParagraph(doc, doc.text.replace(/\s+$/, '').length, `= ${edit.title.trim() || 'New section'}`)]
    case 'note.update': {
      const note = p.notes.find((n) => n.id === edit.id)
      if (!note) {
        throw new Error(`No note ${edit.id} in this recipe`)
      }
      if (!edit.text.trim()) {
        return [removeLines(doc, note.block.firstLine, note.block.lastLine)]
      }
      const current = p.recipe.notes.find((n) => n.id === edit.id)?.text ?? ''
      if (current === edit.text.trim()) {
        return []
      }
      return [{ start: note.block.start, end: note.block.end, text: noteMarkup(edit.text, doc.eol) }]
    }
    case 'note.add': {
      if (!edit.text.trim()) {
        return []
      }
      const last = p.notes[p.notes.length - 1]
      const anchor = last ? last.block.end : doc.text.replace(/\s+$/, '').length
      return [insertParagraph(doc, anchor, noteMarkup(edit.text, '\n'))]
    }
    case 'note.remove': {
      const note = p.notes.find((n) => n.id === edit.id)
      return note ? [removeLines(doc, note.block.firstLine, note.block.lastLine)] : []
    }
    case 'ingredient.move':
      // Ingredient order follows the steps in Cooklang.
      return []
    default:
      return []
  }
}

export function applyCooklangEdit(text: string, edit: RecipeEdit): string {
  if (edit.kind === 'markup.fix') {
    return applyFixes(text, recipeIssues(text).filter((i) => i.kind === edit.issue))
  }
  const p = analyse(text)
  const splices = edit.kind.startsWith('step.')
    ? stepSplices(p, edit)
    : edit.kind.startsWith('ingredient.') && edit.kind !== 'ingredient.move'
      ? ingredientSplices(p, edit)
      : otherSplices(p, edit)
  return splices.length ? applySplices(text, splices) : text
}

export const cooklang: TextFormatAdapter = {
  id: 'cooklang',
  title: 'Cooklang',
  extensions: ['.cook'],
  contentKind: 'text',
  parse: parseCooklang,
  edit: {
    features: {
      reorderIngredients: false,
      ingredientsInSteps: true,
      sections: true,
      notes: true,
      stepMarkup: 'cooklang',
      times: 'text'
    },
    apply: applyCooklangEdit
  },
  issues: (text) => recipeIssues(text),
  serialize: serializeCooklang
}
