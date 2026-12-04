/**
 * Ties a text format's adapter to the editor session: applies the card's edits to the latest
 * text, sends them, and re-reads the file when it changes outside. Kept free of the DOM so it
 * runs under `mockEditorHost` in tests.
 */

import type { EditorSession } from 'orca/frame'
import type { RecipeEdit, RecipeFile } from '../src/model'
import type { TextFormatAdapter } from '../src/formats/types'

export type ReadState = { file: RecipeFile; error: null } | { file: null; error: string }

export function read(adapter: TextFormatAdapter, text: string): ReadState {
  try {
    return { file: adapter.parse(text), error: null }
  } catch (error) {
    return { file: null, error: (error as Error).message }
  }
}

const HISTORY_LIMIT = 200

export class RecipeController {
  source: string
  state: ReadState
  private undoStack: string[] = []
  private redoStack: string[] = []
  private listeners = new Set<(reason: 'edit' | 'outside') => void>()
  private replaceSubscription: { dispose(): void }

  constructor(
    readonly adapter: TextFormatAdapter,
    readonly session: EditorSession<string>
  ) {
    this.source = session.value
    this.state = read(adapter, this.source)
    this.replaceSubscription = session.onReplace((value) => {
      // The file changed outside (or a conflict merged): earlier snapshots no longer describe it.
      this.undoStack = []
      this.redoStack = []
      this.set(value, 'outside')
    })
  }

  get editable(): boolean {
    return !!this.adapter.edit && !this.session.readOnly && this.state.file !== null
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

  /** Applies one edit; false when it changed nothing or the file cannot be edited. */
  apply(edit: RecipeEdit): boolean {
    if (!this.editable || !this.adapter.edit) {
      return false
    }
    const next = this.adapter.edit.apply(this.source, edit)
    if (next === this.source) {
      return false
    }
    this.undoStack.push(this.source)
    if (this.undoStack.length > HISTORY_LIMIT) {
      this.undoStack.shift()
    }
    this.redoStack = []
    this.commit(next)
    return true
  }

  undo(): boolean {
    const previous = this.undoStack.pop()
    if (previous === undefined || !this.editable) {
      return false
    }
    this.redoStack.push(this.source)
    this.commit(previous)
    return true
  }

  redo(): boolean {
    const next = this.redoStack.pop()
    if (next === undefined || !this.editable) {
      return false
    }
    this.undoStack.push(this.source)
    this.commit(next)
    return true
  }

  dispose() {
    this.replaceSubscription.dispose()
    this.listeners.clear()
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
