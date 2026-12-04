/**
 * Cooklang (https://cooklang.org/docs/spec/) read into a tree that remembers where everything
 * came from, so edits can splice the author's own text instead of rewriting the file.
 */

import type { MentionAmount, StepToken } from '../../model'
import { NUMBER_SOURCE, parseAmount } from '../../quantity'
import { summedAmount } from '../../sums'
import { findMeasure } from '../../unit-table'

export type Line = {
  text: string
  /** Offset of the first character. */
  start: number
  /** Offset just past the last character, before the line break. */
  end: number
}

export type YamlEntry = {
  /** Dotted for nested maps: `source.url`, `time.prep`. */
  path: string
  /** The key as written. */
  key: string
  value: string | string[]
  style: 'scalar' | 'inline-list' | 'block-list' | 'block-scalar' | 'map' | 'legacy'
  /** Inclusive line range of the whole entry. */
  firstLine: number
  lastLine: number
  indent: string
  /** Block lists: the indentation and dash of the first item, e.g. `  - `. */
  itemPrefix?: string
  parent?: YamlEntry
  children?: YamlEntry[]
}

export type FrontMatter = {
  /** Line indexes of the opening and closing `---`. */
  open: number
  close: number
  entries: YamlEntry[]
}

export type AmountPart = {
  /** Offsets of the whole `{...}`. */
  start: number
  end: number
  /** The text between the braces, as written. */
  raw: string
  /** Before and after the first `%`, as written. */
  quantity: string
  unit: string
  /** A locked amount, `{=1%tsp}`. */
  fixed: boolean
  /** How the card reads an amount written with extra text in it; absent when it reads as written. */
  reading?: AmountReading
}

/**
 * An amount read as its author meant it, where the text says more than `quantity%unit`. From a
 * survey of 1,301 real recipes:
 * - `unit-note`: a note in the unit, `{4.5%cups (540 g)}` or `{1%cup, divided}`, is read as
 *   `4.5 cups` with the note `540 g` (which then scales with it).
 * - `unit-range`: `{1%to 2 cloves}` is the range `1-2 cloves`.
 * - `parts`: `{3/4%cup + 1%Tbsp}` and `{1+3/4%cup}` are amounts to add up (src/sums.ts).
 * - `container`: `{14.5%oz%can}` is one can of 14.5 oz, `14.5 oz can`: scaling changes how many
 *   cans (`2 (14.5 oz) cans`), never the size (readContainer).
 * - `stray-percent`: `{15%oz%}`, a `%` at the end, is `15 oz`.
 */
export type AmountReading = {
  kind: 'unit-note' | 'unit-range' | 'parts' | 'container' | 'stray-percent'
  quantity: string
  unit: string
  /** Text moved out of the unit into the note. */
  note: string
  fixed: boolean
  parts?: MentionAmount[]
}

export type Mention = {
  kind: 'ingredient' | 'cookware' | 'timer'
  start: number
  end: number
  modifiers: string
  /** The name as written, including a recipe path such as `./sauces/Hollandaise`. */
  nameRaw: string
  /** What a person reads: the last path segment for a recipe reference. */
  name: string
  amount?: AmountPart
  note?: { start: number; end: number; text: string }
}

export type ParagraphBlock = {
  kind: 'step' | 'note' | 'comment'
  firstLine: number
  lastLine: number
  start: number
  end: number
  section: number
}

export type SectionHeader = {
  line: number
  title: string
  /** `=` signs before and after the title, to keep `== Dough ==` style on rename. */
  lead: string
  trail: string
}

export type CookDocument = {
  text: string
  eol: string
  lines: Line[]
  frontMatter?: FrontMatter
  legacy: YamlEntry[]
  /** Section 0 has no header unless the file starts with one. */
  sections: { header?: SectionHeader }[]
  blocks: ParagraphBlock[]
}

const SECTION_RE = /^\s*(=+)\s*(.*?)\s*(=*)\s*$/
const LEGACY_RE = /^\s*>>\s*([^:]+?)\s*:\s*(.*?)\s*$/

export function splitLines(text: string): Line[] {
  const lines: Line[] = []
  let start = 0
  const re = /\r\n|\n|\r/g
  let m: RegExpExecArray | null
  while ((m = re.exec(text))) {
    lines.push({ text: text.slice(start, m.index), start, end: m.index })
    start = m.index + m[0].length
  }
  lines.push({ text: text.slice(start), start, end: text.length })
  return lines
}

export function detectEol(text: string): string {
  const m = text.match(/\r\n|\n|\r/)
  return m ? m[0] : '\n'
}

function isBlank(line: string): boolean {
  return line.trim() === ''
}

function isCommentOnly(line: string): boolean {
  const t = line.trim()
  return t.startsWith('--') || (t.startsWith('[-') && t.endsWith('-]'))
}

export function parseDocument(text: string): CookDocument {
  const lines = splitLines(text)
  const eol = detectEol(text)
  let bodyStart = 0
  let frontMatter: FrontMatter | undefined
  if (lines[0]?.text.trim() === '---') {
    const close = lines.findIndex((l, i) => i > 0 && l.text.trim() === '---')
    if (close > 0) {
      frontMatter = { open: 0, close, entries: parseYaml(lines, 1, close - 1) }
      bodyStart = close + 1
    }
  }
  const legacy: YamlEntry[] = []
  const sections: { header?: SectionHeader }[] = [{}]
  const blocks: ParagraphBlock[] = []
  let current: { kind: ParagraphBlock['kind']; first: number; last: number; hasContent: boolean } | null =
    null
  const close = () => {
    if (current) {
      const kind = current.kind === 'step' && !current.hasContent ? 'comment' : current.kind
      blocks.push({
        kind,
        firstLine: current.first,
        lastLine: current.last,
        start: lines[current.first].start,
        end: lines[current.last].end,
        section: sections.length - 1
      })
      current = null
    }
  }
  for (let i = bodyStart; i < lines.length; i++) {
    const t = lines[i].text
    if (isBlank(t)) {
      close()
      continue
    }
    const legacyMatch = t.match(LEGACY_RE)
    if (legacyMatch) {
      close()
      legacy.push({
        path: legacyMatch[1].trim().toLowerCase(),
        key: legacyMatch[1].trim(),
        value: legacyMatch[2],
        style: 'legacy',
        firstLine: i,
        lastLine: i,
        indent: ''
      })
      continue
    }
    if (/^\s*>(?!>)/.test(t)) {
      if (current?.kind !== 'note') {
        close()
        current = { kind: 'note', first: i, last: i, hasContent: true }
      } else {
        current.last = i
      }
      continue
    }
    const section = t.match(SECTION_RE)
    if (section && t.trim().startsWith('=')) {
      close()
      sections.push({ header: { line: i, title: section[2], lead: section[1], trail: section[3] } })
      continue
    }
    if (current?.kind === 'note') {
      close()
    }
    if (!current) {
      current = { kind: 'step', first: i, last: i, hasContent: false }
    }
    current.last = i
    if (!isCommentOnly(t)) {
      current.hasContent = true
    }
  }
  close()
  return { text, eol, lines, frontMatter, legacy, sections, blocks }
}

// ---------------------------------------------------------------- YAML front matter (subset)

function unquote(value: string): string {
  const v = value.trim()
  if (v.length >= 2 && v.startsWith('"') && v.endsWith('"')) {
    try {
      return JSON.parse(v) as string
    } catch {
      return v.slice(1, -1)
    }
  }
  if (v.length >= 2 && v.startsWith("'") && v.endsWith("'")) {
    return v.slice(1, -1).replace(/''/g, "'")
  }
  return v.replace(/\s+#.*$/, '')
}

function splitInlineList(value: string): string[] {
  const inner = value.trim().slice(1, -1)
  const items: string[] = []
  let cur = ''
  let quote = ''
  for (const ch of inner) {
    if (quote) {
      cur += ch
      if (ch === quote) {
        quote = ''
      }
    } else if (ch === '"' || ch === "'") {
      quote = ch
      cur += ch
    } else if (ch === ',') {
      items.push(cur)
      cur = ''
    } else {
      cur += ch
    }
  }
  items.push(cur)
  return items.map(unquote).filter((s) => s !== '')
}

const KEY_RE = /^(\s*)([^\s#\-][^:]*?|"[^"]*"|'[^']*')\s*:(?:\s+(.*?))?\s*$/

function indentOf(text: string): number {
  return text.match(/^\s*/)?.[0].length ?? 0
}

/** Reads `key: value`, lists, nested maps and block scalars; anything else is left alone. */
export function parseYaml(lines: Line[], first: number, last: number, base = 0, prefix = '', parent?: YamlEntry): YamlEntry[] {
  const entries: YamlEntry[] = []
  let i = first
  while (i <= last) {
    const text = lines[i].text
    if (isBlank(text) || text.trim().startsWith('#') || indentOf(text) !== base) {
      i++
      continue
    }
    const m = text.match(KEY_RE)
    if (!m) {
      i++
      continue
    }
    const key = unquote(m[2])
    const raw = m[3] ?? ''
    const path = prefix + key.toLowerCase()
    // The entry runs until the next line at this indentation or less.
    let end = i
    for (let j = i + 1; j <= last; j++) {
      const t = lines[j].text
      if (isBlank(t)) {
        continue
      }
      if (indentOf(t) <= base && !(indentOf(t) === base && /^\s*-\s/.test(t) && !raw)) {
        break
      }
      end = j
    }
    const entry: YamlEntry = { path, key, value: '', style: 'scalar', firstLine: i, lastLine: end, indent: m[1], parent }
    if (raw.startsWith('[') && raw.endsWith(']')) {
      entry.style = 'inline-list'
      entry.value = splitInlineList(raw)
    } else if (/^[|>][+-]?$/.test(raw)) {
      entry.style = 'block-scalar'
      const parts = lines.slice(i + 1, end + 1).map((l) => l.text.trim())
      entry.value = raw.startsWith('|') ? parts.join('\n').trim() : parts.filter(Boolean).join(' ')
    } else if (raw) {
      entry.value = unquote(raw)
    } else if (end > i) {
      const firstChild = lines.slice(i + 1, end + 1).find((l) => !isBlank(l.text))
      if (firstChild && /^\s*-(\s|$)/.test(firstChild.text)) {
        entry.style = 'block-list'
        entry.itemPrefix = firstChild.text.match(/^\s*-\s*/)?.[0] ?? '  - '
        entry.value = lines
          .slice(i + 1, end + 1)
          .filter((l) => /^\s*-(\s|$)/.test(l.text))
          .map((l) => unquote(l.text.replace(/^\s*-\s*/, '')))
          .filter(Boolean)
      } else if (firstChild) {
        entry.style = 'map'
        entry.children = parseYaml(lines, i + 1, end, indentOf(firstChild.text), `${path}.`, entry)
      }
    }
    entries.push(entry)
    if (entry.children) {
      entries.push(...entry.children)
    }
    i = end + 1
  }
  return entries
}

// ---------------------------------------------------------------- HTML entities

/** An HTML entity, `&amp;`, `&#8217;` or `&#x2019;`, left in by a converter from the web. */
export const ENTITY = /&(?:#(\d{1,6})|#x([0-9a-f]{1,6})|([a-z][a-z0-9]{1,7}));/gi
const NAMED_ENTITIES: Record<string, string> = {
  amp: '&', quot: '"', apos: '\'', lt: '<', gt: '>', nbsp: '\u00a0', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“',
  ndash: '–', mdash: '—', hellip: '…', deg: '°', frac12: '½', frac14: '¼', frac34: '¾', times: '×', eacute: 'é', egrave: 'è'
}

/** The character one entity stands for, or null for one this table doesn't know. */
export function decodeEntity(entity: string): string | null {
  const m = new RegExp(ENTITY.source, 'i').exec(entity)
  if (!m) {
    return null
  }
  if (m[3]) {
    return NAMED_ENTITIES[m[3].toLowerCase()] ?? null
  }
  const code = m[1] ? Number(m[1]) : parseInt(m[2], 16)
  return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : null
}

/** Text with its HTML entities decoded, for display (`America&#8217;s` as `America’s`). */
export function decodeEntities(text: string): string {
  return text.includes('&') ? text.replace(ENTITY, (e) => decodeEntity(e) ?? e) : text
}

// ---------------------------------------------------------------- inline markup in steps

const WORD = /^[\p{L}\p{M}\p{N}_]+/u
const MODIFIERS: Record<Mention['kind'], string> = { ingredient: '@&?-+', cookware: '&?', timer: '' }
const KINDS: Record<string, Mention['kind']> = { '@': 'ingredient', '#': 'cookware', '~': 'timer' }

/**
 * The path of a recipe reference (`@./sauces/Hollandaise{150%g}`), or null for an ordinary name.
 * Only a name that starts with `./` or `../` is a reference, as in cooklang-rs: `@swede/rutabaga{}`
 * and `#paring knife / cake tester{}` are names that happen to hold a slash.
 */
export function recipeReference(nameRaw: string): string | null {
  const trimmed = nameRaw.trim()
  return /^\.{1,2}\//.test(trimmed) ? trimmed : null
}

/** What a person reads for a name as written: a reference's last path segment, otherwise the name itself, entities decoded. */
export function displayName(nameRaw: string): string {
  const path = recipeReference(nameRaw)
  return decodeEntities(path ? path.split('/').filter(Boolean).pop() ?? path : nameRaw.trim())
}

function lineEndFrom(text: string, from: number): number {
  const nl = text.slice(from).search(/\r\n|\n|\r/)
  return nl < 0 ? text.length : from + nl
}

function readAmount(text: string, open: number, offset: number): AmountPart | null {
  const lineEnd = lineEndFrom(text, open)
  const close = text.indexOf('}', open)
  if (close < 0 || close > lineEnd) {
    return null
  }
  const raw = text.slice(open + 1, close)
  let body = raw.trim()
  const fixed = body.startsWith('=')
  if (fixed) {
    body = body.slice(1).trim()
  }
  const pct = body.indexOf('%')
  const quantity = (pct < 0 ? body : body.slice(0, pct)).trim()
  const unit = pct < 0 ? '' : body.slice(pct + 1).trim()
  const part: AmountPart = { start: offset + open, end: offset + close + 1, raw, quantity, unit, fixed }
  const reading = readGenerously(body, quantity, unit, fixed)
  if (reading) {
    part.reading = reading
  }
  return part
}

const NUMBER_ONLY = new RegExp(`^${NUMBER_SOURCE}$`)
const isNumber = (text: string) => NUMBER_ONLY.test(text.trim())

/** AmountReading for `body` (between the braces, after a `=`), or null when it reads as written. */
function readGenerously(body: string, quantity: string, unit: string, fixed: boolean): AmountReading | null {
  if (!quantity) {
    return null
  }
  if (/\+/.test(body)) {
    const sides = body.split('+').map((side) => {
      const at = side.indexOf('%')
      return { quantity: (at < 0 ? side : side.slice(0, at)).trim(), unit: at < 0 ? '' : side.slice(at + 1).trim(), fixed }
    })
    if (sides.length > 1 && sides.every((p) => parseAmount(p.quantity)?.kind === 'number' && !/%/.test(p.unit))) {
      // `1+3/4%cup`: a number with no unit takes the next one's.
      sides.forEach((p, i) => {
        p.unit ||= sides.slice(i + 1).find((q) => q.unit)?.unit ?? ''
      })
      const sum = summedAmount(sides)
      return { kind: 'parts', quantity: sum.quantity, unit: sum.unit, note: '', fixed, parts: sides }
    }
    return null
  }
  if (unit.includes('%')) {
    return readContainer(body, fixed)
  }
  const range = unit.match(new RegExp(`^(?:to|-|–)\\s*(${NUMBER_SOURCE})\\s+(\\S.*)$`, 'i'))
  if (range && isNumber(quantity)) {
    return { kind: 'unit-range', quantity: `${quantity}-${range[1]}`, unit: range[2].trim(), note: '', fixed }
  }
  const note = unit.match(/^([^(),]*[^(),\s])\s*\(([^()]+)\)$/) ?? unit.match(/^([^(),]*[^(),\s])\s*,\s*(.+)$/)
  if (note) {
    return { kind: 'unit-note', quantity, unit: note[1].trim(), note: note[2].trim(), fixed }
  }
  return null
}

const SIZE = new RegExp(`^(${NUMBER_SOURCE})\\s*-?\\s*(\\S.*)$`)

/**
 * A size and a container in one amount, `{15%oz%can}`, also with a `%` at the end
 * (`{15%oz%can%}`) or a count first (`{2%15%oz%can}`, `{2%15 oz%can}`): the count is the quantity
 * and `(15 oz) can` the unit, the form a Paprika line `2 (15 oz) cans` reads as, so the count
 * scales and the size converts but never scales. No count is one container, shown `15 oz can`.
 * `{15%oz%}` is just `15 oz`.
 */
function readContainer(body: string, fixed: boolean): AmountReading | null {
  const parts = body.split('%').map((p) => p.trim())
  while (parts.length > 1 && parts[parts.length - 1] === '') {
    parts.pop()
  }
  if (parts.length === 2 && isNumber(parts[0]) && parts[1]) {
    return { kind: 'stray-percent', quantity: parts[0], unit: parts[1], note: '', fixed }
  }
  const sized = (text: string) => {
    const m = text.match(SIZE)
    return m && findMeasure(m[2]) ? `${m[1]} ${m[2]}` : null
  }
  let count = ''
  let size: string | null = null
  let container = ''
  if (parts.length === 3 && isNumber(parts[0]) && sized(parts[1])) {
    ;[count, size, container] = [parts[0], sized(parts[1]), parts[2]]
  } else if (parts.length === 3 && isNumber(parts[0]) && findMeasure(parts[1])) {
    ;[size, container] = [`${parts[0]} ${parts[1]}`, parts[2]]
  } else if (parts.length === 4 && isNumber(parts[0]) && isNumber(parts[1]) && findMeasure(parts[2])) {
    ;[count, size, container] = [parts[0], `${parts[1]} ${parts[2]}`, parts[3]]
  }
  if (!size || !container || /[()]/.test(container)) {
    return null
  }
  return { kind: 'container', quantity: count, unit: `(${size}) ${container}`, note: '', fixed }
}

/**
 * What a mention's amount and note come to, read as the card reads them: the AmountReading where
 * there is one, its note before the note written after the braces (`{4.5%cups (540 g)}(sifted)` is
 * `540 g, sifted`, the equivalent first as the ingredient view expects).
 */
export function mentionAmount(m: Mention): { quantity: string; unit: string; fixed: boolean; note: string; parts?: MentionAmount[] } {
  const r = m.amount?.reading
  const written = m.note?.text ?? ''
  if (!r) {
    return { quantity: m.amount?.quantity ?? '', unit: m.amount?.unit ?? '', fixed: m.amount?.fixed ?? false, note: written }
  }
  const note = [r.note, written].filter(Boolean).join(', ')
  return { quantity: r.quantity, unit: r.unit, fixed: r.fixed, note, ...(r.parts ? { parts: r.parts } : {}) }
}

/** Reads one mention at `at` (the sigil), or null when the sigil is plain text there. */
function readMention(text: string, at: number, offset: number): Mention | null {
  const kind = KINDS[text[at]]
  let p = at + 1
  let modifiers = ''
  while (p < text.length && MODIFIERS[kind].includes(text[p]) && modifiers.length < 3) {
    modifiers += text[p]
    p++
  }
  const lineEnd = lineEndFrom(text, p)
  const brace = text.indexOf('{', p)
  let nameRaw = ''
  let amount: AmountPart | null = null
  let end = p
  if (brace >= 0 && brace < lineEnd) {
    // As cooklang-rs and the spec read it: a braced name runs to the first `{` on the line,
    // punctuation and all (`@butter, melted{1%tbsp}`), unless markup or a comment comes first.
    const candidate = text.slice(p, brace)
    if (!/[@#~{}]|--|\[-/.test(candidate) && !/^\s/.test(candidate) && (candidate !== '' || kind === 'timer')) {
      amount = readAmount(text, brace, offset)
      if (amount) {
        nameRaw = candidate
        end = amount.end - offset
      }
    }
  }
  if (!amount) {
    if (kind === 'timer') {
      return null
    }
    const word = text.slice(p).match(WORD)
    if (!word) {
      return null
    }
    nameRaw = word[0]
    end = p + word[0].length
  }
  const mention: Mention = {
    kind,
    start: offset + at,
    end: offset + end,
    modifiers,
    nameRaw,
    name: displayName(nameRaw)
  }
  if (amount) {
    mention.amount = amount
  }
  // As cooklang-rs reads it: a `(note)` right after the name or the braces, with no space, for an
  // ingredient or cookware, braced or not (`@salt(to taste)`, `#pan{}(s)`); never a timer's. It runs
  // to the first `)`, on the same line.
  if (kind !== 'timer' && text[end] === '(') {
    const close = text.indexOf(')', end)
    if (close > 0 && close < lineEndFrom(text, end)) {
      mention.note = { start: offset + end, end: offset + close + 1, text: text.slice(end + 1, close).trim() }
      mention.end = offset + close + 1
    }
  }
  return mention
}

export type ScannedStep = {
  mentions: Mention[]
  tokens: StepToken[]
  /** Comments (`-- to the line's end`, `[- block -]`), as offsets like the mentions'. */
  comments: { start: number; end: number }[]
}

/** Finds mentions in a step and builds what the card draws, with comments removed. */
export function scanStep(text: string, offset: number): ScannedStep {
  const mentions: Mention[] = []
  const tokens: StepToken[] = []
  const comments: ScannedStep['comments'] = []
  let buffer = ''
  const flush = () => {
    if (buffer) {
      tokens.push({ kind: 'text', text: decodeEntities(buffer) })
      buffer = ''
    }
  }
  let i = 0
  while (i < text.length) {
    const ch = text[i]
    if (ch === '-' && text[i + 1] === '-') {
      const end = lineEndFrom(text, i)
      comments.push({ start: offset + i, end: offset + end })
      i = end
      continue
    }
    if (ch === '[' && text[i + 1] === '-') {
      const close = text.indexOf('-]', i + 2)
      const end = close < 0 ? text.length : close + 2
      comments.push({ start: offset + i, end: offset + end })
      i = end
      continue
    }
    if (ch === '\\' && /^\\[ \t]*(\r\n|\n|\r)/.test(text.slice(i))) {
      buffer = buffer.replace(/[ \t]+$/, '') + '\n'
      i = lineEndFrom(text, i)
      i += text.startsWith('\r\n', i) ? 2 : 1
      while (text[i] === ' ' || text[i] === '\t') {
        i++
      }
      continue
    }
    if (ch === '\r' || ch === '\n') {
      if (!buffer.endsWith('\n') && !buffer.endsWith(' ')) {
        buffer += ' '
      }
      i += text.startsWith('\r\n', i) ? 2 : 1
      while (text[i] === ' ' || text[i] === '\t') {
        i++
      }
      continue
    }
    // `it&#8217;s` is an HTML entity a converter left, not the cookware `#8217`.
    const entity = ch === '#' && text[i - 1] === '&' && /^#(?:\d{1,6}|x[0-9a-f]{1,6});/i.test(text.slice(i, i + 9))
    if ((ch === '@' || ch === '#' || ch === '~') && !entity) {
      const mention = readMention(text, i, offset)
      if (mention) {
        flush()
        mentions.push(mention)
        tokens.push(mentionToken(mention))
        // The card lists cookware by name alone, so a cookware's note stays in the step as written.
        i = (mention.kind === 'cookware' && mention.note ? mention.note.start : mention.end) - offset
        continue
      }
    }
    buffer += ch
    i++
  }
  flush()
  // No space at either end: a comment line before the step's words would leave one at the start.
  const first = tokens[0]
  if (first?.kind === 'text') {
    first.text = first.text.replace(/^\s+/, '')
    if (!first.text) {
      tokens.shift()
    }
  }
  const last = tokens[tokens.length - 1]
  if (last?.kind === 'text') {
    last.text = last.text.replace(/\s+$/, '')
    if (!last.text) {
      tokens.pop()
    }
  }
  return { mentions, tokens, comments }
}

function mentionToken(m: Mention): StepToken {
  const quantity = m.amount?.quantity ?? ''
  const unit = m.amount?.unit ?? ''
  if (m.kind === 'ingredient') {
    const a = mentionAmount(m)
    const reference = recipeReference(m.nameRaw)
    return { kind: 'ingredient', name: m.name, quantity: a.quantity, unit: a.unit, note: a.note, fixed: a.fixed, ...(a.parts ? { parts: a.parts } : {}), ...(reference ? { reference } : {}) }
  }
  if (m.kind === 'cookware') {
    return { kind: 'cookware', name: m.name, quantity }
  }
  return { kind: 'timer', name: m.name, quantity, unit }
}

/** Removes comments and joins lines, for a note or a section title. */
export function stripComments(text: string): string {
  return text.replace(/\[-[\s\S]*?-\]/g, '').replace(/--.*$/gm, '')
}
