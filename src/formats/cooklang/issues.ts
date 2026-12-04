/**
 * Markup problems: Cooklang that reads, but not the way its author meant, so the reader had to
 * guess (docs/reference.md, "Markup problems"). The kinds come from a survey of 1,301 real recipes
 * converted from the web: a range written outside its timer, `(optional)` inside a name, a timer
 * without its `~`, a note inside the unit, `--` used as a dash.
 *
 * These are never errors and never change what the card reads; `RecipeFile.warnings` is for those.
 * Edit underlines them, the card counts them in one muted line, and the Recipes panel lists the
 * files that have them. Style (`>>` metadata, a space before a note, a size in a cookware name) is
 * not a problem here.
 *
 * Where a problem has one obvious rewrite of the author's own text, with nothing invented, it
 * carries a `fix`. A fix is applied only when the person asks for it, one at a time or every fix of
 * one kind in the file (`applyFixes`). Where the intent can't be recovered (a container size, an
 * amount with `+`, a comma in a name) there is no fix, only the problem.
 */

import { timerSeconds } from '../../cook'
import { parseNumber } from '../../quantity'
import { findMeasure } from '../../unit-table'
import { parseDocument, scanStep, type CookDocument, type Mention } from './syntax'

export type IssueKind =
  | 'timer-range'
  | 'amount-range'
  | 'optional-name'
  | 'note-in-name'
  | 'comma-name'
  | 'missing-tilde'
  | 'temperature'
  | 'bare-braces'
  | 'note-in-unit'
  | 'range-in-unit'
  | 'container-size'
  | 'compound-amount'
  | 'amount-typo'
  | 'cookware-amount'
  | 'doubled-markup'
  | 'timer-paren'
  | 'stray-brace'
  | 'amount-in-name'
  | 'note-without-braces'
  | 'dash-comment'
  | 'comment-heading'
  | 'heading-step'
  | 'tip-step'
  | 'ingredient-list-step'
  | 'html-entity'
  | 'zero-width'
  | 'stray-front-matter'
  | 'meta-markup'
  | 'meta-placeholder'

/** Replaces `start..end` of the text the issue was found in with `text`. */
export type IssueFix = { start: number; end: number; text: string }

export type MarkupIssue = {
  kind: IssueKind
  /** Offsets in the text that was checked: the characters to underline. */
  start: number
  end: number
  /** One line, for a tooltip: what the card reads, and what the author probably meant. */
  message: string
  fix?: IssueFix
}

/** A short name for each kind, for a list that groups them ("Fix all"). */
export const ISSUE_TITLES: Record<IssueKind, string> = {
  'timer-range': 'Range outside the timer',
  'amount-range': 'Range outside the amount',
  'optional-name': 'Optional written in the name',
  'note-in-name': 'Note in the name',
  'comma-name': 'Comma in the name',
  'missing-tilde': 'Timer without ~',
  temperature: 'Temperature in braces',
  'bare-braces': 'Braces without @, # or ~',
  'note-in-unit': 'Note in the unit',
  'range-in-unit': 'Range in the unit',
  'container-size': 'Container size in the unit',
  'compound-amount': 'Amount with +',
  'amount-typo': 'Amount the card can’t read',
  'cookware-amount': 'Cookware with an amount',
  'doubled-markup': 'Doubled markup',
  'timer-paren': 'Timer closed with )',
  'stray-brace': 'Brace without a partner',
  'amount-in-name': 'Amount in the name',
  'note-without-braces': 'Note without braces',
  'dash-comment': '-- used as a dash',
  'comment-heading': '-- used for a heading',
  'heading-step': 'Heading written as a step',
  'tip-step': 'Tip written as a step',
  'ingredient-list-step': 'Ingredient list as one step',
  'html-entity': 'HTML entity',
  'zero-width': 'Zero-width space',
  'stray-front-matter': 'Front matter below the top',
  'meta-markup': 'Markup in metadata',
  'meta-placeholder': 'Placeholder in metadata'
}

const NUMBER = String.raw`\d+(?:[.,]\d+)?(?:\/\d+)?`
const TIME_UNIT = String.raw`(?:seconds?|secs?|minutes?|mins?|hours?|hrs?|hr|days?)`
const TEMPERATURE_UNIT = /^(?:°\s*[CF]|degrees?(?:\s*[CF])?)$/i
const OPTIONAL_IN_NAME = /\s*\((?:optional|opt\.?)\)\s*|\s*,\s*optional\s*$/i
/** Markup characters an entity must not turn into, or decoding it would add markup. */
const MARKUP_CHARS = /[@#~{}%[\]=>|-]/
const ENTITY = /&(?:#(\d{1,6})|#x([0-9a-f]{1,6})|([a-z][a-z0-9]{1,7}));/gi
const NAMED_ENTITIES: Record<string, string> = {
  amp: '&', quot: '"', apos: '\'', lt: '<', gt: '>', nbsp: '\u00a0', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“',
  ndash: '–', mdash: '—', hellip: '…', deg: '°', frac12: '½', frac14: '¼', frac34: '¾', times: '×', eacute: 'é', egrave: 'è'
}

/** A mention as the problems see it: the reader's, or the name read on to its `{` as cooklang-rs reads it. */
type Read = {
  kind: Mention['kind']
  start: number
  end: number
  sigil: string
  modifiers: string
  name: string
  nameEnd: number
  amount?: { start: number; end: number; raw: string; quantity: string; unit: string }
  note?: { start: number; end: number; text: string }
}

function decodeEntity(entity: string): string | null {
  ENTITY.lastIndex = 0
  const m = ENTITY.exec(entity)
  if (!m) {
    return null
  }
  if (m[3]) {
    return NAMED_ENTITIES[m[3].toLowerCase()] ?? null
  }
  const code = m[1] ? Number(m[1]) : parseInt(m[2], 16)
  return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : null
}

function lineStartOf(text: string, i: number): number {
  return text.lastIndexOf('\n', i - 1) + 1
}

function lineEndOf(text: string, i: number): number {
  const nl = text.indexOf('\n', i)
  return nl < 0 ? text.length : nl
}

/**
 * The reader's mentions, with the name read on to the `{` where the reader stopped at punctuation
 * (`@almond butter (optional){1.5%tsp}`, `@butter, melted{1%Tbsp}`): what the author meant to be
 * one name, as the Cooklang spec and cooklang-rs read it.
 */
function readMentions(text: string, mentions: Mention[]): Read[] {
  return mentions.map((m): Read => {
    const sigil = text[m.start]
    const nameStart = m.start + 1 + m.modifiers.length
    const read: Read = { kind: m.kind, start: m.start, end: m.end, sigil, modifiers: m.modifiers, name: m.nameRaw, nameEnd: m.amount ? m.amount.start : nameStart + m.nameRaw.length }
    if (m.amount) {
      read.amount = { start: m.amount.start, end: m.amount.end, raw: m.amount.raw, quantity: m.amount.quantity, unit: m.amount.unit }
      if (m.note) {
        read.note = { ...m.note }
      }
      return read
    }
    if (m.kind === 'timer') {
      return read
    }
    // On to a `{` on the same line, unless another mention or a comment comes first.
    const lineEnd = lineEndOf(text, nameStart)
    const brace = text.indexOf('{', nameStart)
    const close = brace < 0 ? -1 : text.indexOf('}', brace)
    if (brace < 0 || close < 0 || close > lineEnd) {
      return read
    }
    const name = text.slice(nameStart, brace)
    if (/[@#~{}]|--|\[-/.test(name) || /^\s/.test(name)) {
      return read
    }
    const raw = text.slice(brace + 1, close)
    const body = raw.trim().replace(/^=\s*/, '')
    const pct = body.indexOf('%')
    read.name = name
    read.nameEnd = brace
    read.amount = { start: brace, end: close + 1, raw, quantity: (pct < 0 ? body : body.slice(0, pct)).trim(), unit: pct < 0 ? '' : body.slice(pct + 1).trim() }
    read.end = close + 1
    if (m.kind === 'ingredient' && text[close + 1] === '(') {
      const paren = text.indexOf(')', close + 1)
      if (paren > 0 && paren < lineEnd) {
        read.note = { start: close + 1, end: paren + 1, text: text.slice(close + 2, paren).trim() }
        read.end = paren + 1
      }
    }
    return read
  })
}

function isPlainNumber(s: string): boolean {
  return new RegExp(`^${NUMBER}$`).test(s.trim())
}

function amountText(quantity: string, unit: string): string {
  return unit ? `{${quantity}%${unit}}` : `{${quantity}}`
}

/**
 * The problems in one Cooklang step as written (a paragraph of the file, or an Edit field's text).
 * Offsets are into `text`, plus `offset`.
 */
export function stepIssues(text: string, offset = 0): MarkupIssue[] {
  const issues: MarkupIssue[] = []
  const scanned = scanStep(text, 0)
  const comments = scanned.comments
  const reads = readMentions(text, scanned.mentions)
  const inComment = (i: number) => comments.some((c) => i >= c.start && i < c.end)
  const inMention = (i: number) => reads.some((m) => i >= m.start && i < m.end)
  const add = (kind: IssueKind, start: number, end: number, message: string, fix?: IssueFix) => {
    issues.push({ kind, start: start + offset, end: end + offset, message, ...(fix ? { fix: { start: fix.start + offset, end: fix.end + offset, text: fix.text } } : {}) })
  }

  // ------------------------------------------------------------ mentions

  // `#mixing #bowl{}{}`: a sigil on each word of one name.
  for (const hit of text.matchAll(/([@#])([\p{L}\p{N}_-]+)((?: \1[\p{L}\p{N}_-]+)+)(\{[^{}\n]*\})((?:\{\s*\})+)/gu)) {
    const start = hit.index ?? 0
    if (inComment(start)) {
      continue
    }
    const words = [hit[2], ...hit[3].trim().split(' ').map((w) => w.slice(1))]
    const fixed = `${hit[1]}${words.join(' ')}${hit[4]}`
    add('doubled-markup', start, start + hit[0].length, `Did you mean ${fixed}? Each ${hit[1]} starts another name.`, { start, end: start + hit[0].length, text: fixed })
  }
  for (const m of reads) {
    const { amount } = m
    if (m.kind !== 'timer' && amount) {
      const optional = m.name.match(OPTIONAL_IN_NAME)
      const bare = optional ? (m.name.slice(0, optional.index) + ' ' + m.name.slice((optional.index ?? 0) + optional[0].length)).replace(/\s+/g, ' ').trim() : ''
      if (optional && bare && !/^[(/]/.test(bare)) {
        const modifiers = m.modifiers.includes('?') ? m.modifiers : `${m.modifiers}?`
        const head = `${m.sigil}${modifiers}${bare}`
        add('optional-name', m.start, amount.start, `Did you mean ${head}${amountText(amount.quantity, amount.unit)}? @? marks it optional.`, { start: m.start, end: amount.start, text: head })
      } else if (/^optional$/i.test(amount.raw.trim()) && !/[(,]/.test(m.name)) {
        const modifiers = m.modifiers.includes('?') ? m.modifiers : `${m.modifiers}?`
        const fixed = `${m.sigil}${modifiers}${m.name}{}`
        add('optional-name', m.start, amount.end, `Did you mean ${fixed}? “optional” is read as the amount.`, { start: m.start, end: amount.end, text: fixed })
      } else if (m.kind === 'ingredient' && /^[(/]|^[–-]\d/.test(m.name)) {
        add('amount-in-name', m.start, m.end, 'The name starts with part of an amount, which the card shows as written.')
      } else if (m.kind === 'ingredient' && /\([^)]*\)/.test(m.name)) {
        const paren = m.name.match(/\s*\(([^)]*)\)\s*$/)
        const hint = paren && !m.note ? `; a note goes after the amount: @${m.name.slice(0, paren.index)}${amountText(amount.quantity, amount.unit)}(${paren[1]})` : ''
        add('note-in-name', m.start, amount.start, `The parentheses are read as part of the name${hint}`)
      } else if (m.kind === 'ingredient' && m.name.includes(',')) {
        const comma = m.name.indexOf(',')
        const hint = m.note ? '' : `; a note goes after the amount: @${m.name.slice(0, comma).trim()}${amountText(amount.quantity, amount.unit)}(${m.name.slice(comma + 1).trim()})`
        add('comma-name', m.start, amount.start, `Read as one name, “${m.name.trim()}”${hint}`)
      }
    }
    if (amount && amount.raw.includes('{')) {
      add('stray-brace', amount.start, amount.end, 'A { inside the braces: the amount ends at the first }.')
      continue
    }
    if (m.kind === 'ingredient' && amount) {
      ingredientAmount(m, amount)
    }
    if (m.kind === 'cookware' && amount) {
      const q = amount.raw.trim()
      if (q && !/^\d+$/.test(q) && !/^(?:one|two|three|four|five|six|a|an)$/i.test(q)) {
        add('cookware-amount', amount.start, amount.end, `Cookware braces hold a count; “${q}” shows as one.`)
      }
    }
    if (m.kind === 'timer' && amount && !/%/.test(amount.raw) && new RegExp(`^\\s*${NUMBER}\\s*${TIME_UNIT}\\s*$`, 'i').test(amount.raw)) {
      const [, n, u] = amount.raw.trim().match(new RegExp(`^(${NUMBER})\\s*(.+)$`)) ?? []
      add('amount-typo', amount.start, amount.end, `No % between the number and the unit, so it isn’t timed: did you mean {${n}%${u}}?`)
    }
    if (m.kind === 'ingredient' && !amount && text[m.end] === '(') {
      add('note-without-braces', m.start, m.end + 1, `A note goes after braces: ${m.sigil}${m.modifiers}${m.name}{}(…)`)
    }
    // `@salt{1%tsp}{}`: the second pair shows as written.
    if (amount) {
      const after = text.slice(m.end).match(/^\{\s*\}/)
      if (after && !issues.some((i) => i.start - offset <= m.end && i.end - offset >= m.end + after[0].length)) {
        add('doubled-markup', m.end, m.end + after[0].length, 'The second {} shows as written.', { start: m.end, end: m.end + after[0].length, text: '' })
      }
    }
  }

  function ingredientAmount(m: Read, amount: NonNullable<Read['amount']>): void {
    const { quantity, unit, raw } = amount
    if (/\d\s*(?:%[^+]*)?\+\s*\d/.test(raw)) {
      add('compound-amount', amount.start, amount.end, `Read as one amount, “${raw.trim()}”, so it doesn’t scale or convert.`)
      return
    }
    if (/%[^%]*%/.test(raw)) {
      const [first, second] = unit.split('%').map((s) => s.trim())
      add('container-size', amount.start, amount.end, `Read as the unit “${unit}”, so scaling changes the size; a size goes in a note: {1%${second}}(${quantity} ${first})`)
      return
    }
    const range = unit.match(new RegExp(`^(?:to|-|–)\\s*(${NUMBER})\\s+(.+)$`, 'i'))
    if (range && isPlainNumber(quantity)) {
      add('range-in-unit', amount.start, amount.end, `Read as the unit “${unit}”: did you mean {${quantity}-${range[1]}%${range[2]}}?`)
      return
    }
    const note = unit.match(/^([^(),]*[^(),\s])\s*\(([^()]+)\)$/) ?? unit.match(/^([^(),]*[^(),\s])\s*,\s*(.+)$/)
    if (note && quantity) {
      const pct = raw.indexOf('%')
      const head = raw.slice(0, Math.min(...[raw.indexOf('(', pct), raw.indexOf(',', pct)].filter((i) => i >= 0))).trimEnd()
      const fixed = `{${head}}(${note[2].trim()})`
      if (m.note) {
        add('note-in-unit', amount.start, amount.end, `Read as the unit “${unit}”; “${note[2].trim()}” belongs in the note.`)
      } else {
        add('note-in-unit', amount.start, amount.end, `Did you mean ${fixed}? “${note[2].trim()}” is read as part of the unit.`, { start: amount.start, end: amount.end, text: fixed })
      }
      return
    }
    if (/^[lIO]$/.test(quantity) && unit) {
      add('amount-typo', amount.start, amount.end, `“${quantity}” is read as a word, not a number, so it doesn’t scale.`)
      return
    }
    const glued = !unit && !raw.includes('%') ? quantity.match(new RegExp(`^(${NUMBER}(?:\\s+\\d+\\/\\d+)?)\\s*([^\\d\\s/.,].*)$`)) : null
    if (glued && (findMeasure(glued[2]) || /^(?:pinch(?:es)?|cloves?|inch(?:es)?)\b/i.test(glued[2]))) {
      add('amount-typo', amount.start, amount.end, `No % between the number and the unit, so it doesn’t scale: did you mean {${glued[1]}%${glued[2]}}?`)
      return
    }
    if (raw.trim().endsWith('%') && quantity) {
      add('amount-typo', amount.start, amount.end, 'Nothing after the %, so there is no unit.')
    }
  }

  // Ranges written outside their timer or amount: `55 to ~{65%minutes}`, `between 2 and ~{4%hours}`.
  for (const m of reads) {
    if ((m.kind !== 'timer' && m.kind !== 'ingredient') || !m.amount || !isPlainNumber(m.amount.quantity)) {
      continue
    }
    const before = text.slice(lineStartOf(text, m.start), m.start)
    const re = m.kind === 'timer'
      ? new RegExp(`(?:\\bbetween\\s+(${NUMBER})\\s+and|(?<![\\p{L}\\p{N}.,/])(${NUMBER})\\s*(?:to|-|–|—))\\s*$`, 'iu')
      : new RegExp(`(?<![\\p{L}\\p{N}.,/])(${NUMBER})\\s*(?:to|-|–)\\s*$`, 'iu')
    const hit = before.match(re)
    if (!hit) {
      continue
    }
    const low = hit[1] ?? hit[2]
    const from = parseNumber(low.replace(',', '.'))
    const to = parseNumber(m.amount.quantity.replace(',', '.'))
    if (from === null || to === null || from >= to) {
      continue
    }
    const start = m.start - before.length + (hit.index ?? 0)
    const range = amountText(`${low}-${m.amount.quantity}`, m.amount.unit)
    if (m.kind === 'timer') {
      const fixed = `~${m.name}${range}`
      add('timer-range', start, m.end, `Range outside the timer: did you mean ${fixed}?`, { start, end: m.amount.end, text: fixed })
    } else {
      add('amount-range', start, m.amount.end, `Range outside the amount: did you mean ${m.sigil}${m.modifiers}${m.name}${range}?`)
    }
  }

  for (const hit of text.matchAll(/~{2,}(?=[^\s~{}]*\{)/g)) {
    const start = hit.index ?? 0
    if (!inComment(start)) {
      add('doubled-markup', start, start + hit[0].length, 'The extra ~ shows as written.', { start, end: start + hit[0].length - 1, text: '' })
    }
  }
  // `~{20%minutes)`: closed with a parenthesis, so it isn't read.
  for (const hit of text.matchAll(/~\{([^{}()\n]*\d[^{}()\n]*)\)/g)) {
    const start = hit.index ?? 0
    if (!inComment(start) && !inMention(start)) {
      add('timer-paren', start, start + hit[0].length, `Did you mean ~{${hit[1]}}? A timer closes with }.`, { start: start + hit[0].length - 1, end: start + hit[0].length, text: '}' })
    }
  }

  // ------------------------------------------------------------ braces outside mentions

  const claimed = (i: number) => inMention(i) || inComment(i) || issues.some((s) => i >= s.start - offset && i < s.end - offset)
  // `@(283g) milk…`, `@/4 cup…`: an amount split around the sigil by a converter.
  for (const hit of text.matchAll(/@(?=\(\d|\/\d|[–-]\d)/g)) {
    const start = hit.index ?? 0
    if (!claimed(start)) {
      const whole = text.slice(start).match(/^@[^@#~{}\n]*\{[^{}\n]*\}/)
      const word = text.slice(start).match(/^@\S+/)
      const end = start + (whole ?? word ?? ['@'])[0].length
      add('amount-in-name', start, end, 'Part of an amount sits after the @, so the card shows it as written.')
    }
  }

  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if ((ch !== '{' && ch !== '}') || claimed(i)) {
      continue
    }
    if (ch === '}') {
      add('stray-brace', i, i + 1, 'A } with no { before it shows as written.')
      continue
    }
    const lineEnd = lineEndOf(text, i)
    const close = text.indexOf('}', i)
    const reopen = text.indexOf('{', i + 1)
    if (close < 0 || close > lineEnd || (reopen >= 0 && reopen < close)) {
      // Unclosed: most often half typed, so not a problem yet.
      continue
    }
    const inner = text.slice(i + 1, close)
    const amount = inner.match(new RegExp(`^\\s*(${NUMBER}(?:\\s*-\\s*${NUMBER})?)\\s*%\\s*(.*?)\\s*$`))
    if (amount && timerSeconds(amount[1], amount[2]) !== null) {
      add('missing-tilde', i, close + 1, `Not a timer without ~: did you mean ~{${inner}}?`, { start: i, end: i, text: '~' })
    } else if (amount && TEMPERATURE_UNIT.test(amount[2])) {
      const shown = amount[2].startsWith('°') ? `${amount[1]}${amount[2]}` : `${amount[1]} ${amount[2]}`
      add('temperature', i, close + 1, `Braces around a temperature show as written: did you mean ${shown}?`, { start: i, end: close + 1, text: shown })
    } else {
      add('bare-braces', i, close + 1, 'Braces without @, # or ~ before them show as written.')
    }
    i = close
  }

  // `20%minutes` in prose.
  for (const hit of text.matchAll(new RegExp(`(?<![\\p{L}\\p{N}{%.,/])(${NUMBER})\\s*%\\s*(${TIME_UNIT})(?![\\p{L}])`, 'giu'))) {
    const start = hit.index ?? 0
    if (claimed(start)) {
      continue
    }
    const fixed = `~{${hit[1]}%${hit[2]}}`
    add('missing-tilde', start, start + hit[0].length, `Not a timer without ~{}: did you mean ${fixed}?`, { start, end: start + hit[0].length, text: fixed })
  }

  // ------------------------------------------------------------ comments

  for (const hit of text.matchAll(/(?<=\S[ \t]*)(?<![-[])--(?!-)(?=[ \t]*[a-z])/g)) {
    const start = hit.index ?? 0
    const lineStart = lineStartOf(text, start)
    const before = text.slice(lineStart, start)
    // Inside an earlier `[- -]` on the line, or the line is itself a comment.
    if (/^\s*--/.test(before) || /\[-(?![\s\S]*-\])/.test(before)) {
      continue
    }
    add('dash-comment', start, lineEndOf(text, start), '-- starts a comment, so the rest of the line is hidden: did you mean —?', { start, end: start + 2, text: '—' })
  }
  for (const hit of text.matchAll(/^([ \t]*)--(?!-)[ \t]*([A-Z][^\n.:;!?()@#~{}]{1,40}?)[ \t]*$/gm)) {
    const title = hit[2]
    // Title Case or capitals: `-- Pastry Cream`, not `-- Adapted from a book`.
    if (!title.split(/\s+/).every((w) => w.length <= 3 || /^[\p{Lu}\p{N}&]/u.test(w))) {
      continue
    }
    const start = (hit.index ?? 0) + hit[1].length
    add('comment-heading', start, start + hit[0].length - hit[1].length, `A comment, so it’s hidden: did you mean the section = ${title}?`, { start, end: start + hit[0].length - hit[1].length, text: `= ${title}` })
  }

  // ------------------------------------------------------------ the step as a whole

  const content = text.split('\n').filter((l) => l.trim() && !/^\s*--/.test(l))
  const body = content.join('\n').trim()
  if (content.length === 1 && !reads.length && /^[^@#~{}]{2,60}:$/.test(body) && !/^(?:tips?|notes?|variations?)\s*:/i.test(body)) {
    const start = text.indexOf(body)
    const title = body.slice(0, -1).trim()
    add('heading-step', start, start + body.length, `Read as a step: did you mean the section = ${title}?`, { start, end: start + body.length, text: `= ${title}` })
  }
  const tip = body.match(/^(?:\*\*)?(?:tips?|notes?|variations?)(?:\*\*)?\s*:/i)
  if (tip) {
    const start = text.indexOf(body)
    const plain = !reads.length && !comments.length && content.length === text.split('\n').filter((l) => l.trim()).length
    const lines = body.split('\n')
    const fixed = lines.map((l) => `> ${l.trim()}`).join('\n')
    add('tip-step', start, start + tip[0].length, plain ? 'Read as a numbered step: did you mean a note? > makes one.' : 'Read as a numbered step; a note (>) would show its markup as written.', plain ? { start, end: start + body.length, text: fixed } : undefined)
  }
  if (content.length >= 3 && content.filter((l) => /^\s*@/.test(l)).length >= content.length - 1) {
    const start = text.indexOf(content[0])
    add('ingredient-list-step', start, start + content[0].trimEnd().length, 'One ingredient per line in one paragraph: the card shows them as a single step.')
  }

  // ------------------------------------------------------------ characters

  entityIssues(text, add, inComment)
  for (const hit of text.matchAll(/[\u200b-\u200d\u2060]/g)) {
    const start = hit.index ?? 0
    if (!inComment(start)) {
      add('zero-width', Math.max(0, start - 1), Math.min(text.length, start + 2), 'An invisible zero-width space sits here; it joins the words around it.')
    }
  }
  return issues.sort((a, b) => a.start - b.start || a.end - b.end)
}

function entityIssues(text: string, add: (kind: IssueKind, start: number, end: number, message: string, fix?: IssueFix) => void, skip: (i: number) => boolean = () => false): void {
  for (const hit of text.matchAll(ENTITY)) {
    const start = hit.index ?? 0
    const decoded = decodeEntity(hit[0])
    if (decoded === null || skip(start)) {
      continue
    }
    const shown = decoded === '\u00a0' ? 'a non-breaking space' : decoded
    if (MARKUP_CHARS.test(decoded)) {
      add('html-entity', start, start + hit[0].length, `“${hit[0]}” shows as written; it stands for ${shown}.`)
    } else {
      add('html-entity', start, start + hit[0].length, `“${hit[0]}” shows as written: did you mean ${shown}?`, { start, end: start + hit[0].length, text: decoded })
    }
  }
}

/** Every problem in a Cooklang file: its steps, comments and notes, and its metadata. Offsets are into `text`. */
export function recipeIssues(text: string, doc: CookDocument = parseDocument(text)): MarkupIssue[] {
  const issues: MarkupIssue[] = []
  for (const block of doc.blocks) {
    const raw = text.slice(block.start, block.end)
    if (block.kind === 'note') {
      entityIssues(raw, (kind, start, end, message, fix) => issues.push({ kind, start: start + block.start, end: end + block.start, message, ...(fix ? { fix: { ...fix, start: fix.start + block.start, end: fix.end + block.start } } : {}) }))
      continue
    }
    issues.push(...stepIssues(raw, block.start))
  }
  // Metadata: `>>` lines and front matter scalars.
  const entries = [...(doc.frontMatter?.entries ?? []), ...doc.legacy]
  for (const entry of entries) {
    if (entry.style !== 'legacy' && entry.style !== 'scalar') {
      continue
    }
    const line = doc.lines[entry.firstLine]
    const value = typeof entry.value === 'string' ? entry.value : ''
    const at = value ? line.text.lastIndexOf(value) : -1
    if (at < 0) {
      continue
    }
    const start = line.start + at
    const end = start + value.length
    if (/[@#~][^\s{}]*\{[^}]*\}|\{[^{}]*%[^{}]*\}/.test(value)) {
      issues.push({ kind: 'meta-markup', start, end, message: 'Markup in metadata shows as written.' })
    } else if (/^(?:none|null|nan|undefined)\b/i.test(value)) {
      issues.push({ kind: 'meta-placeholder', start, end, message: `“${value.split(/\s/)[0]}” is a converter’s placeholder, shown as written.` })
    }
    entityIssues(value, (kind, s, e, message, fix) => issues.push({ kind, start: s + start, end: e + start, message, ...(fix ? { fix: { ...fix, start: fix.start + start, end: fix.end + start } } : {}) }))
  }
  // A second front matter block below the top: `---` lines read as comments, what's between as steps.
  const bodyStart = doc.frontMatter ? doc.frontMatter.close + 1 : 0
  const dashes = doc.lines.map((l, i) => (i >= bodyStart && l.text.trim() === '---' ? i : -1)).filter((i) => i >= 0)
  for (let k = 0; k + 1 < dashes.length; k += 2) {
    const [a, b] = [dashes[k], dashes[k + 1]]
    const inner = doc.lines.slice(a + 1, b)
    if (inner.length && inner.length <= 20 && inner.some((l) => /^\s*[\w.-]+\s*:/.test(l.text))) {
      const line = doc.lines[a]
      issues.push({ kind: 'stray-front-matter', start: line.start, end: line.end, message: 'Front matter works only at the top of the file; here --- is a comment and the lines below it are steps.' })
    }
  }
  return issues.sort((a, b) => a.start - b.start || a.end - b.end)
}

/**
 * `text` with the fixes of `issues` applied, the first of any two that overlap winning. Each fix is
 * a rewrite of the author's own characters, so applying them never invents a value.
 */
export function applyFixes(text: string, issues: readonly MarkupIssue[]): string {
  const fixes = issues.flatMap((i) => (i.fix ? [i.fix] : [])).sort((a, b) => a.start - b.start || a.end - b.end)
  let out = ''
  let at = 0
  for (const fix of fixes) {
    if (fix.start < at) {
      continue
    }
    out += text.slice(at, fix.start) + fix.text
    at = fix.end
  }
  return out + text.slice(at)
}
