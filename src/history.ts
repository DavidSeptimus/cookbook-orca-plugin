/**
 * The card editor's one undo history, without the DOM: the document's steps (editor/controller.ts
 * keeps them), what a step looks like stored in a tab's memory, and a field's own steps while it
 * holds typing it hasn't committed (editor/field-undo.ts keeps those).
 *
 * The document changes when a field commits (it is left, Enter, Cmd+Enter, a Fix) or a card action
 * runs, so each of those is one step, as is an outside change (another tab, git, an agent) or a
 * burst of them. Typing a field hasn't committed yet is the field's own: its steps break at a pause,
 * a change of kind (typing, deleting, a paste, a completion, a fix) or a jump of the caret, like a
 * code editor's, and once the field commits they become that one document step.
 */

/** One change to the document; `origin` is the key of the field it was committed from, if any. */
export type HistoryStep = { before: string; after: string; outside: boolean; at: number; origin: string | null }

/** Where two texts differ: `head` chars in common at the start, `tail` at the end. */
export function textDiff(a: string, b: string): { head: number; tail: number } {
  let head = 0
  while (head < a.length && head < b.length && a[head] === b[head]) {
    head++
  }
  let tail = 0
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) {
    tail++
  }
  return { head, tail }
}

/** Where the caret goes when `from` becomes `to` by undo or redo: at the end of what changed in `to`. */
export function changeEnd(from: string, to: string): number {
  return to.length - textDiff(from, to).tail
}

// ---------------------------------------------------------------- stored in a tab's memory

/** A step as its difference: `del` (the text before) became `ins` (after) at `at`. */
export type StoredStep = { at: number; del: string; ins: string; outside?: true; origin?: string; time: number }

/**
 * A history in a tab's memory (src/tab-memory.ts): `end` is the hash of the text it ends at, so it
 * is used only on that very text. `undo` runs oldest to newest; `redo` from the next redo on.
 */
export type StoredHistory = { end: string; undo: StoredStep[]; redo: StoredStep[] }

/** Characters of changed text a tab's memory keeps per tab; older steps go first. */
export const STORED_HISTORY_CHARS = 20_000

function storedStep(step: HistoryStep): StoredStep {
  const { head, tail } = textDiff(step.before, step.after)
  return {
    at: head,
    del: step.before.slice(head, step.before.length - tail),
    ins: step.after.slice(head, step.after.length - tail),
    ...(step.outside ? { outside: true as const } : {}),
    ...(step.origin ? { origin: step.origin } : {}),
    time: step.at
  }
}

const stepCache = new WeakMap<HistoryStep, StoredStep>()

function stored(step: HistoryStep): StoredStep {
  let s = stepCache.get(step)
  if (!s) {
    s = storedStep(step)
    stepCache.set(step, s)
  }
  return s
}

/**
 * The steps to keep in a tab's memory, newest undo first and then the next redos, within `budget`
 * characters of changed text. `end` is the hash of the text the history ends at.
 */
export function storeHistory(undo: readonly HistoryStep[], redo: readonly HistoryStep[], end: string, budget = STORED_HISTORY_CHARS): StoredHistory {
  let left = budget
  const keptUndo: StoredStep[] = []
  for (let i = undo.length - 1; i >= 0; i--) {
    const s = stored(undo[i])
    left -= s.del.length + s.ins.length
    if (left < 0) {
      break
    }
    keptUndo.unshift(s)
  }
  const keptRedo: StoredStep[] = []
  for (let i = redo.length - 1; i >= 0 && left >= 0; i--) {
    const s = stored(redo[i])
    left -= s.del.length + s.ins.length
    if (left < 0) {
      break
    }
    keptRedo.push(s)
  }
  return { end, undo: keptUndo, redo: keptRedo }
}

/**
 * The steps of a stored history, rebuilt on `text` (the text it ends at): undo oldest to newest,
 * redo with the next one last, as the controller keeps them. A step that doesn't fit the text stops
 * the rebuild there, so what comes back always leads exactly to `text`.
 */
export function restoreHistory(text: string, history: StoredHistory): { undo: HistoryStep[]; redo: HistoryStep[] } {
  const undo: HistoryStep[] = []
  let current = text
  for (let i = history.undo.length - 1; i >= 0; i--) {
    const s = history.undo[i]
    if (!isStep(s) || current.slice(s.at, s.at + s.ins.length) !== s.ins) {
      break
    }
    const before = current.slice(0, s.at) + s.del + current.slice(s.at + s.ins.length)
    undo.unshift({ before, after: current, outside: !!s.outside, at: s.time, origin: s.origin ?? null })
    current = before
  }
  const redo: HistoryStep[] = []
  current = text
  for (const s of history.redo) {
    if (!isStep(s) || current.slice(s.at, s.at + s.del.length) !== s.del) {
      break
    }
    const after = current.slice(0, s.at) + s.ins + current.slice(s.at + s.del.length)
    redo.unshift({ before: current, after, outside: !!s.outside, at: s.time, origin: s.origin ?? null })
    current = after
  }
  return { undo, redo }
}

function isStep(s: unknown): s is StoredStep {
  const v = s as StoredStep
  return typeof v === 'object' && v !== null && Number.isInteger(v.at) && v.at >= 0 && typeof v.del === 'string' && typeof v.ins === 'string' && typeof v.time === 'number' && (v.origin === undefined || typeof v.origin === 'string')
}

/** A stored history read back from storage, or null when it isn't one. */
export function readStoredHistory(v: unknown): StoredHistory | null {
  const h = v as StoredHistory
  if (typeof h !== 'object' || h === null || typeof h.end !== 'string' || !Array.isArray(h.undo) || !Array.isArray(h.redo)) {
    return null
  }
  return { end: h.end, undo: h.undo.filter(isStep), redo: h.redo.filter(isStep) }
}

// ---------------------------------------------------------------- a field's own steps

/**
 * What an edit in a field was: typing, deleting, or one that is always a step of its own (a paste,
 * a drop, a completion, a fix).
 */
export type FieldEditKind = 'insert' | 'delete' | 'other' | 'fix'

/** Typing that pauses for longer than this starts a new step. */
export const TYPING_PAUSE_MS = 1000

type FieldEntry = { value: string; caret: number; kind: FieldEditKind; at: number }

/** The field's text after undo or redo, with the caret at the end of what changed. */
export type FieldState = { value: string; caret: number }

/**
 * A field's typing since it was drawn, in steps. The first entry is the text it was drawn with; it
 * has nothing to undo once it is back there, and the document's history takes over.
 */
export class FieldHistory {
  private entries: FieldEntry[]
  private index = 0

  constructor(readonly drawn: string) {
    this.entries = [{ value: drawn, caret: drawn.length, kind: 'other', at: 0 }]
  }

  /** The text the field holds by this history; when the field holds other text, the history is stale. */
  get current(): string {
    return this.entries[this.index].value
  }

  get canUndo(): boolean {
    return this.index > 0
  }

  get canRedo(): boolean {
    return this.index < this.entries.length - 1
  }

  /** The text before the last step when that step was a fix, so typing and the fix commit as two steps. */
  get beforeFix(): string | null {
    const last = this.entries[this.index]
    return this.index > 0 && last.kind === 'fix' ? this.entries[this.index - 1].value : null
  }

  /** The field now holds `value`, the caret at `caret`, after an edit of `kind`. */
  record(value: string, caret: number, kind: FieldEditKind, now: number): void {
    const last = this.entries[this.index]
    if (value === last.value) {
      return
    }
    this.entries.length = this.index + 1
    const { head, tail } = textDiff(last.value, value)
    const removed = last.value.length - head - tail
    const touching = head === last.caret || head + removed === last.caret
    const joins = this.index > 0 && (kind === 'insert' || kind === 'delete') && kind === last.kind && now - last.at <= TYPING_PAUSE_MS && touching
    if (joins) {
      this.entries[this.index] = { value, caret, kind, at: now }
    } else {
      this.entries.push({ value, caret, kind, at: now })
      this.index++
    }
  }

  undo(): FieldState | null {
    if (!this.canUndo) {
      return null
    }
    const from = this.entries[this.index].value
    this.index--
    const to = this.entries[this.index].value
    return { value: to, caret: changeEnd(from, to) }
  }

  redo(): FieldState | null {
    if (!this.canRedo) {
      return null
    }
    const from = this.entries[this.index].value
    this.index++
    const to = this.entries[this.index].value
    return { value: to, caret: changeEnd(from, to) }
  }
}

// ---------------------------------------------------------------- where an undo lands

/**
 * The field to put the caret in after undo or redo, and where in it: the field the step was
 * committed from when it changed, else the focused field when it changed, else the first field that
 * changed, in the order they're drawn. `before` and `after` are each field's text by key; a field
 * drawn only after counts as changed from empty. Null when no field changed (a rating, the file's
 * metadata outside the fields, or a view without fields).
 */
export function changedField(before: ReadonlyArray<readonly [string, string]>, after: ReadonlyArray<readonly [string, string]>, prefer: ReadonlyArray<string | null>): { key: string; at: number } | null {
  const old = new Map(before)
  const changed = new Map<string, number>()
  for (const [key, text] of after) {
    const was = old.get(key) ?? ''
    if (was !== text && !changed.has(key)) {
      changed.set(key, changeEnd(was, text))
    }
  }
  for (const key of prefer) {
    if (key !== null && changed.has(key)) {
      return { key, at: changed.get(key) as number }
    }
  }
  const first = changed.entries().next()
  return first.done ? null : { key: first.value[0], at: first.value[1] }
}
