/**
 * The Cookbook page's initial on the first step: whether the step gets one, and whether it drops
 * or is raised. The cap is always two lines tall. A step of two or more lines drops it two lines
 * (top on the first line's cap height, baseline on the second line's); a one-line step has no
 * second line to sink to, so its cap is raised: the same letter, its baseline on the first line,
 * rising above it. Shrinking a one-line step's drop to one line would leave a cap the size of the
 * text, so the initial would vanish rather than fit; raising it keeps one size of cap on every page.
 */

import type { StepPart } from './cook'

export type CapShape = 'drop' | 'raised'

/**
 * The letter a step's initial would be, or null when it goes without one. The step must start with
 * an upper-case letter (or one from a script without case) in plain text, an ingredient or a piece
 * of cookware, which the page sets as plain text. It goes without when it starts with a timer chip,
 * a digit (`350°F` would lose its 3), a quote or other punctuation, a space, or a lower-case letter
 * (`@eggs` reads `eggs`); and when the letter is followed by punctuation (`I,`), which the browser
 * would pull into the initial.
 */
export function capInitial(parts: StepPart[]): string | null {
  const first = parts[0]
  if (!first || first.kind === 'timer') {
    return null
  }
  const text = first.kind === 'text' ? first.text : first.name
  const m = /^\p{L}\p{M}*/u.exec(text)
  if (!m || !/^[\p{Lu}\p{Lt}\p{Lo}]/u.test(m[0])) {
    return null
  }
  const next = text.slice(m[0].length) || nextText(parts)
  if (/^\p{P}/u.test(next)) {
    return null
  }
  return m[0]
}

function nextText(parts: StepPart[]): string {
  const second = parts[1]
  if (!second) {
    return ''
  }
  return second.kind === 'text' || second.kind === 'timer' ? second.text : second.name
}

/** A one-line step raises its initial; any longer step drops it. */
export function capShape(lines: number): CapShape {
  return lines > 1 ? 'drop' : 'raised'
}

/**
 * How many lines the boxes of a step's text (after its initial) sit on. Boxes on one line overlap
 * vertically even when they differ in height (a timer chip is taller than the words beside it), so
 * a box starts a new line when its middle falls below the line so far.
 */
export function lineCount(boxes: { top: number; bottom: number }[]): number {
  const sorted = boxes.filter((b) => b.bottom > b.top).sort((a, b) => a.top - b.top)
  let lines = 0
  let bottom = -Infinity
  for (const box of sorted) {
    if ((box.top + box.bottom) / 2 > bottom) {
      lines += 1
      bottom = box.bottom
    } else {
      bottom = Math.max(bottom, box.bottom)
    }
  }
  return lines
}

/**
 * How far the initial reaches left of the words' edge, in px. It hangs in the step-number column
 * (`gutter` wide) and sits `gap` before its word, as the right-aligned step numbers sit before
 * theirs: a letter narrower than the column stays beside its word rather than leaving a hole in it,
 * and a wider one stops at the column's left edge (the section heading's), pushing the words beside
 * it right by the difference.
 */
export function capShift(capWidth: number, gap: number, gutter: number): number {
  return Math.min(gutter, capWidth + gap)
}
