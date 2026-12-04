/**
 * Undo inside the card's fields, as the first part of the card's one history (src/history.ts):
 * the plugin keeps each field's typing in steps instead of leaving it to the browser, whose undo
 * forgets a field each time the card redraws it. Cmd+Z in a field takes back its typing step by
 * step, then the document's history takes over (app.ts); Cmd+Shift+Z and Cmd+Y mirror it. A
 * field's steps go when it commits (they're one document step from then on), when Escape puts its
 * text back, and when it's left holding what it was drawn with.
 */

import { FieldHistory, type FieldEditKind } from '../src/history'

/** What each field was drawn with, to tell text typed and not yet sent (a draft) from the document's. */
export const drawnValues = new WeakMap<Element, string>()

/** By the field's `data-key`, so they outlive a redraw; a field without one (the Add rows) by itself. */
const histories = new Map<string | Element, FieldHistory>()
/** An edit made from code (a completion, a fix) about to land, and what kind it is. */
const marked = new WeakMap<Element, FieldEditKind>()
/** Undo or redo is setting a field's text: its input event isn't typing. */
let replaying = false
let firstEdit: () => void = () => undefined

type TextField = HTMLInputElement | HTMLTextAreaElement

export function isCardField(target: EventTarget | null): target is TextField {
  return (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) && target.classList.contains('rc-field')
}

function idOf(el: TextField): string | Element {
  return el.dataset.key || el
}

function drawnOf(el: TextField): string {
  return drawnValues.get(el) ?? ''
}

/**
 * The field's history, dropped when it no longer describes the field: drawn with other text since,
 * or holding text the history didn't record (set from code, such as an Add field cleared after it
 * added its step).
 */
function historyOf(el: TextField): FieldHistory | null {
  const history = histories.get(idOf(el))
  if (history && (history.drawn !== drawnOf(el) || history.current !== el.value)) {
    histories.delete(idOf(el))
    return null
  }
  return history ?? null
}

function kindOf(e: Event): FieldEditKind {
  const type = (e as InputEvent).inputType ?? ''
  if (type === 'insertText' || type === 'insertCompositionText' || type === 'insertLineBreak') {
    return 'insert'
  }
  return type.startsWith('delete') ? 'delete' : 'other'
}

/** Records an edit that has landed; `beforeinput` already checked the history against the text before it. */
function record(el: TextField, kind: FieldEditKind): void {
  let history = histories.get(idOf(el))
  if (!history) {
    history = new FieldHistory(drawnOf(el))
    histories.set(idOf(el), history)
  }
  const had = history.canUndo
  history.record(el.value, el.selectionEnd ?? el.value.length, kind, Date.now())
  if (!had && history.canUndo) {
    firstEdit()
  }
}

/**
 * Records typing in the card's fields from now on. `onFirstEdit` runs when a field starts holding
 * typing of its own: a new edit, so the document's redo goes.
 */
export function installFieldUndo(onFirstEdit: () => void): void {
  firstEdit = onFirstEdit
  document.addEventListener('beforeinput', (e) => {
    if (isCardField(e.target)) {
      historyOf(e.target)
    }
  }, true)
  document.addEventListener('input', (e) => {
    const el = e.target
    if (replaying || !isCardField(el)) {
      return
    }
    const kind = marked.get(el) ?? kindOf(e)
    marked.delete(el)
    record(el, kind)
  }, true)
  document.addEventListener('focusout', (e) => {
    const el = e.target
    if (isCardField(el) && el.value === drawnOf(el)) {
      histories.delete(idOf(el))
    }
  })
}

/**
 * Makes `edit` (a completion or a fix, set from code) one step of its own in the field's history,
 * whether it lands through the editing commands (an input event) or by setting the text.
 */
export function asOneStep(el: TextField, kind: FieldEditKind, edit: () => void): void {
  const before = el.value
  historyOf(el)
  marked.set(el, kind)
  try {
    edit()
  } finally {
    if (marked.has(el)) {
      marked.delete(el)
      if (el.value !== before && isCardField(el)) {
        record(el, kind)
      }
    }
  }
}

/** The field committed or put its text back: its typing is the document's now, or gone. */
export function forgetField(el: TextField): void {
  histories.delete(idOf(el))
}

/** When the field's last step is a fix, its text before the fix, so typing and fix commit as two steps. */
export function textBeforeFix(el: TextField): string | null {
  return historyOf(el)?.beforeFix ?? null
}

/**
 * Undo (or redo) in the field itself: true when the field had typing to take back (or put back),
 * false when the document's history should have the key. A draft the field holds without steps
 * (put back by a redraw or from this tab's memory) is one step back to what it was drawn with.
 */
export function fieldUndo(el: TextField, redo: boolean): boolean {
  let history = historyOf(el)
  if (!history && el.value !== drawnOf(el)) {
    history = new FieldHistory(drawnOf(el))
    history.record(el.value, el.value.length, 'other', Date.now())
    histories.set(idOf(el), history)
  }
  const state = redo ? history?.redo() : history?.undo()
  if (!state) {
    return false
  }
  replaying = true
  try {
    el.value = state.value
    el.setSelectionRange(state.caret, state.caret)
    // The mirror, the problem line and completions follow the text as they do for the browser's own undo.
    el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: redo ? 'historyRedo' : 'historyUndo' }))
  } finally {
    replaying = false
  }
  return true
}
