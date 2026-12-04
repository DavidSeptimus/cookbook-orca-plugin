/**
 * Cooklang markup as coloured runs, for the Edit view's step fields (editor/markup-field.ts). The
 * runs come from the card's own reader (`scanStep`), so a field colours exactly what the card will
 * draw as an ingredient, cookware or timer, and markup the card reads as plain text stays plain.
 */

import { scanStep, type Mention } from './syntax'

/**
 * `ingredient`, `cookware`, `timer`: the sigil, name, quantity and unit, in the card's colours.
 * `punct`: braces, `%`, the fixed `=`, a note's parentheses and its text. `comment`: `--` and `[- -]`.
 */
export type HighlightKind = 'ingredient' | 'cookware' | 'timer' | 'punct' | 'comment'

export type HighlightSpan = { start: number; end: number; kind: HighlightKind }

function mentionSpans(m: Mention, text: string): HighlightSpan[] {
  const spans: HighlightSpan[] = []
  const add = (start: number, end: number, kind: HighlightKind) => {
    if (end > start) {
      spans.push({ start, end, kind })
    }
  }
  const role = m.kind
  const nameEnd = m.amount ? m.amount.start : m.note ? m.note.start : m.end
  add(m.start, nameEnd, role)
  if (m.amount) {
    const { start, end } = m.amount
    add(start, start + 1, 'punct')
    let p = start + 1
    const close = end - 1
    while (p < close && /\s/.test(text[p])) {
      p++
    }
    if (text[p] === '=') {
      add(p, p + 1, 'punct')
      p++
    }
    const pct = text.indexOf('%', p)
    if (pct >= 0 && pct < close) {
      add(p, pct, role)
      add(pct, pct + 1, 'punct')
      add(pct + 1, close, role)
    } else {
      add(p, close, role)
    }
    add(close, end, 'punct')
  }
  if (m.note) {
    add(m.note.start, m.note.end, 'punct')
  }
  return spans
}

/**
 * The coloured runs of a step's markup, in order and never overlapping. Text between them is
 * plain: prose, and markup still being typed that the card would read as words (`@olive oil{3`
 * colours `@olive`, as the card would show it, and leaves the rest plain).
 */
export function highlightSpans(text: string): HighlightSpan[] {
  const scanned = scanStep(text, 0)
  const spans: HighlightSpan[] = [
    ...scanned.mentions.flatMap((m) => mentionSpans(m, text)),
    ...scanned.comments.map((c) => ({ start: c.start, end: c.end, kind: 'comment' as const }))
  ]
  return spans.sort((a, b) => a.start - b.start)
}

/** `text` cut at the spans: plain pieces have no kind. Joined, the pieces are `text` again. */
export function highlightPieces(text: string): { text: string; kind: HighlightKind | null }[] {
  const pieces: { text: string; kind: HighlightKind | null }[] = []
  let at = 0
  for (const span of highlightSpans(text)) {
    if (span.start > at) {
      pieces.push({ text: text.slice(at, span.start), kind: null })
    }
    pieces.push({ text: text.slice(span.start, span.end), kind: span.kind })
    at = span.end
  }
  if (at < text.length) {
    pieces.push({ text: text.slice(at), kind: null })
  }
  return pieces
}
