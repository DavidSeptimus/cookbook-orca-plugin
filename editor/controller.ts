/**
 * Ties a text format's adapter to the editor session: applies the card's edits to the latest
 * text, sends them, and re-reads the file when it changes outside. Kept free of the DOM so it
 * runs under `mockEditorHost` in tests.
 *
 * It also keeps the card's one document history (src/history.ts): every card edit is a step, and
 * so is an outside change (another tab of the same file, git, an agent), recorded rather than
 * clearing the history, since the text before it is known: undo after one takes the document back
 * across it, exactly, and redo puts it back. Outside changes that arrive in a burst (another tab's
 * Source view sending as its reader types) are one step. A new step, outside ones included, clears
 * redo.
 */

import type { EditorSession } from 'orca/frame'
import type { RecipeEdit, RecipeFile } from '../src/model'
import type { TextFormatAdapter } from '../src/formats/types'
import { restoreHistory, storeHistory, type HistoryStep, type StoredHistory } from '../src/history'

export type ReadState = { file: RecipeFile; error: null } | { file: null; error: string }

export function read(adapter: TextFormatAdapter, text: string): ReadState {
  try {
    return { file: adapter.parse(text), error: null }
  } catch (error) {
    return { file: null, error: (error as Error).message }
  }
}

export const HISTORY_LIMIT = 200
/** Outside changes this close together are one step. */
export const OUTSIDE_BURST_MS = 1000

export type ControllerOptions = { now?: () => number }

export class RecipeController {
  source: string
  state: ReadState
  private undoStack: HistoryStep[] = []
  private redoStack: HistoryStep[] = []
  private listeners = new Set<(reason: 'edit' | 'outside') => void>()
  private replaceSubscription: { dispose(): void }
  private readonly now: () => number

  constructor(
    readonly adapter: TextFormatAdapter,
    readonly session: EditorSession<string>,
    options: ControllerOptions = {}
  ) {
    this.now = options.now ?? Date.now
    this.source = session.value
    this.state = read(adapter, this.source)
    this.replaceSubscription = session.onReplace((value) => {
      if (value !== this.source) {
        this.record(this.source, value, true, null)
      }
      this.set(value, 'outside')
    })
  }

  get editable(): boolean {
    return !!this.adapter.edit && !this.session.readOnly && this.state.file !== null
  }

  /** Undo and redo only put back texts the file has had, so they work while the file can't be read too. */
  private get writable(): boolean {
    return !!this.adapter.edit && !this.session.readOnly
  }

  get canUndo(): boolean {
    return this.undoStack.length > 0
  }

  get canRedo(): boolean {
    return this.redoStack.length > 0
  }

  onUpdate(listener: (reason: 'edit' | 'outside') => void): { dispose(): void } {
    this.listeners.add(listener)
    return { dispose: () => this.listeners.delete(listener) }
  }

  /**
   * Applies one edit as one step; false when it changed nothing or the file cannot be edited.
   * `origin` is the key of the field it was committed from, for the caret on undo.
   */
  apply(edit: RecipeEdit, origin: string | null = null): boolean {
    if (!this.editable || !this.adapter.edit) {
      return false
    }
    const next = this.adapter.edit.apply(this.source, edit)
    if (next === this.source) {
      return false
    }
    this.record(this.source, next, false, origin)
    this.commit(next)
    return true
  }

  /** Takes back the last step; the step, or null when there is none. */
  undo(): HistoryStep | null {
    const step = this.undoStack[this.undoStack.length - 1]
    if (!step || !this.writable) {
      return null
    }
    if (step.after !== this.source) {
      // Never put back a text the history no longer leads from.
      this.clearHistory()
      return null
    }
    this.undoStack.pop()
    this.redoStack.push(step)
    this.commit(step.before)
    return step
  }

  /** Puts back the last step undone; the step, or null when there is none. */
  redo(): HistoryStep | null {
    const step = this.redoStack[this.redoStack.length - 1]
    if (!step || !this.writable) {
      return null
    }
    if (step.before !== this.source) {
      this.clearHistory()
      return null
    }
    this.redoStack.pop()
    this.undoStack.push(step)
    this.commit(step.after)
    return step
  }

  /** Typing started in a field: a new edit, so what was undone can't be redone. */
  dropRedo(): void {
    this.redoStack = []
  }

  clearHistory(): void {
    this.undoStack = []
    this.redoStack = []
  }

  /** The history for a tab's memory; `end` is the hash of the current text. */
  storedHistory(end: string): StoredHistory {
    return storeHistory(this.undoStack, this.redoStack, end)
  }

  /**
   * Takes on a history from this tab's memory, which the caller has matched to the current text by
   * its hash. Only into an empty history: an outside change that landed first would sit between them.
   */
  restoreHistory(history: StoredHistory): void {
    if (this.undoStack.length || this.redoStack.length) {
      return
    }
    const { undo, redo } = restoreHistory(this.source, history)
    this.undoStack = undo.slice(-HISTORY_LIMIT)
    this.redoStack = redo.slice(-HISTORY_LIMIT)
  }

  dispose() {
    this.replaceSubscription.dispose()
    this.listeners.clear()
  }

  private record(before: string, after: string, outside: boolean, origin: string | null) {
    const now = this.now()
    const top = this.undoStack[this.undoStack.length - 1]
    if (outside && top?.outside && top.after === before && !this.redoStack.length && now - top.at <= OUTSIDE_BURST_MS) {
      this.undoStack[this.undoStack.length - 1] = { ...top, after, at: now }
    } else {
      this.undoStack.push({ before, after, outside, at: now, origin })
      if (this.undoStack.length > HISTORY_LIMIT) {
        this.undoStack.shift()
      }
    }
    this.redoStack = []
  }

  private commit(next: string) {
    this.session.change(next)
    this.set(next, 'edit')
  }

  private set(text: string, reason: 'edit' | 'outside') {
    this.source = text
    this.state = read(this.adapter, text)
    for (const listener of this.listeners) {
      listener(reason)
    }
  }
}
