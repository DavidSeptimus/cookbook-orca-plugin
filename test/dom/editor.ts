/**
 * The card's editor (editor/app.ts `run`) in a DOM, against a stand-in document session, for tests
 * that drive the real view: open a recipe, switch to Edit, put the caret in a step, press buttons
 * and keys, then read the fields, the ingredient list, the problems and the document back.
 *
 *   import { Window } from 'happy-dom'   // in the *.test.ts: Orca's loader allows bare imports only there
 *   const t = await openEditor(Window, 'Simmer 10 to ~{15%minutes}.\n')
 *   await t.mode('Edit')
 *   t.caret(t.stepField(0), 10)
 *   await t.press(t.button('Fix'))
 *   assert.equal(await t.text(), 'Simmer ~{10-15%minutes}.\n')
 *   t.close()
 *
 * The DOM is happy-dom (a devDependency only); `mockEditorHost` from orca/testing is the document
 * session. Each `openEditor` gets a fresh window, and `close` takes it and the host down again.
 * happy-dom does no layout, so nothing here measures. It has no `document.execCommand`, so this
 * gives it the two commands the card uses, `insertText` and `delete`, as a browser runs them on the
 * focused field: the selection replaced, then an `input` event.
 */
import { mockEditorHost, type MockEditorHost } from 'orca/testing'
import type { FormatAdapter } from '../../src/formats/types'

/** happy-dom's window class, which the test file imports and passes in. */
type WindowClass = new (options?: { url?: string; width?: number; height?: number }) => Window
type Window = {
  document: Document
  happyDOM: { abort(): Promise<void> | void }
  close(): void
  MouseEvent: new (type: string, init?: MouseEventInit) => unknown
  KeyboardEvent: new (type: string, init?: KeyboardEventInit) => unknown
  InputEvent: new (type: string, init?: InputEventInit) => unknown
}

/**
 * Node's globals the window's replace: its own DOM-ish classes, which happy-dom's elements don't
 * accept, and the browser globals Node 26 defines lazily (reading their descriptors can crash it).
 */
const REPLACE = ['Event', 'EventTarget', 'CustomEvent', 'navigator', 'localStorage', 'sessionStorage', 'MessageEvent', 'DOMException',
  // The window's timers, so closing it cancels the card's (its tab-memory heartbeat would keep Node running).
  'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval']

let installed: { names: string[]; previous: Map<string, PropertyDescriptor | undefined> } | null = null

function install(win: Window): void {
  uninstall()
  const g = globalThis as Record<string, unknown>
  const previous = new Map<string, PropertyDescriptor | undefined>()
  const names: string[] = []
  const source = win as unknown as Record<string, unknown>
  const own = new Set(Object.getOwnPropertyNames(g))
  const add = (name: string, value: unknown) => {
    Object.defineProperty(g, name, { value, configurable: true, writable: true })
    names.push(name)
  }
  for (const name of REPLACE) {
    // Node's lazy browser globals aren't put back: each test file runs in a process of its own.
    previous.set(name, own.has(name) && name !== 'navigator' && !/Storage$/.test(name) ? { value: g[name], configurable: true, writable: true } : undefined)
    const value = source[name]
    add(name, typeof value === 'function' && !/^[A-Z]/.test(name) ? (value as (...a: unknown[]) => unknown).bind(win) : value)
  }
  for (const name of new Set([...Object.getOwnPropertyNames(win), ...Object.getOwnPropertyNames(Object.getPrototypeOf(win))])) {
    if (own.has(name) || names.includes(name) || name === 'constructor' || /^on/.test(name)) {
      continue
    }
    let value: unknown
    try {
      value = source[name]
    } catch {
      continue
    }
    previous.set(name, undefined)
    add(name, typeof value === 'function' && !/^[A-Z]/.test(name) ? (value as (...a: unknown[]) => unknown).bind(win) : value)
  }
  installed = { names, previous }
  ;(win.document as { execCommand?: unknown }).execCommand = (command: string, _ui?: boolean, text = '') => {
    const el = (win.document as { activeElement: unknown }).activeElement as HTMLTextAreaElement | HTMLInputElement | null
    if (!el || !('setRangeText' in el) || (command !== 'insertText' && command !== 'delete')) {
      return false
    }
    const start = el.selectionStart ?? 0
    const end = el.selectionEnd ?? start
    const from = command === 'delete' && start === end ? Math.max(0, start - 1) : start
    const inserted = command === 'insertText' ? text : ''
    el.setRangeText(inserted, from, end, 'end')
    // happy-dom's 'end' puts the caret at the end of the whole text, not of what was inserted.
    el.setSelectionRange(from + inserted.length, from + inserted.length)
    el.dispatchEvent(new win.InputEvent('input', { bubbles: true, inputType: command === 'insertText' ? 'insertText' : 'deleteContentBackward', data: command === 'insertText' ? text : null }) as unknown as Event)
    return true
  }
}

function uninstall(): void {
  if (!installed) {
    return
  }
  const g = globalThis as Record<string, unknown>
  for (const name of installed.names) {
    const before = installed.previous.get(name)
    if (before) {
      Object.defineProperty(g, name, before)
    } else {
      delete g[name]
    }
  }
  installed = null
}

type Field = HTMLTextAreaElement | HTMLInputElement

export type EditorUnderTest = {
  window: Window
  host: MockEditorHost
  /** The card's root element. */
  root: HTMLElement
  /** The document as Orca holds it, once the editor has sent what it has (as a save asks it to). */
  text(): Promise<string>
  /** Waits for the card's async work (timers, promises) to settle. */
  settle(ms?: number): Promise<void>
  /** Presses Recipe, Cook or Edit in the bar. */
  mode(label: 'Recipe' | 'Cook' | 'Edit'): Promise<void>
  /** The Edit view's step fields, in order. */
  stepFields(): HTMLTextAreaElement[]
  stepField(index: number): HTMLTextAreaElement
  /** The Edit view's ingredient rows as `name|quantity|unit|note`. */
  ingredients(): string[]
  /** Focuses a field and puts the caret at `start` (to `end`), as a click there would. */
  caret(field: Field, start: number, end?: number): void
  /** A visible button by its text (exact, or a pattern), anywhere in the card. */
  button(label: string | RegExp): HTMLButtonElement
  /** A press as a person makes it: mousedown (which may keep focus where it is), then click. */
  press(el: HTMLElement): Promise<void>
  /** A key on the focused element (or `target`), with Cmd/Ctrl as `mod`. */
  key(key: string, options?: { mod?: boolean; shift?: boolean; target?: Element }): Promise<void>
  /** Leaves the focused field, as Tab or a click elsewhere does. */
  blur(): Promise<void>
  close(): void
}

/** Opens `text` in the card's editor, in the format `adapter` (Cooklang by default). */
export async function openEditor(Window: WindowClass, text: string, options: { adapter?: FormatAdapter; readOnly?: boolean } = {}): Promise<EditorUnderTest> {
  const win = new Window({ url: 'https://cookbook.test/editor/', width: 1000, height: 900 })
  install(win)
  const host = mockEditorHost({ text }, { readOnly: options.readOnly, colorScheme: 'light' })
  const { run } = await import('../../editor/app')
  const adapter = options.adapter ?? (await import('../../src/formats')).cooklang
  await run(adapter)
  const document = win.document as unknown as Document
  const root = document.querySelector('.rc-app') as HTMLElement
  const settle = async (ms = 0) => {
    if (ms > 0) {
      await new Promise((resolve) => setTimeout(resolve, ms))
    }
    // A turn of the event loop, for the promises the card started.
    await new Promise((resolve) => setTimeout(resolve, 0))
  }
  await settle()
  const visible = (el: Element) => !(el as HTMLElement).hidden && !el.closest('[hidden]')
  const t: EditorUnderTest = {
    window: win,
    host,
    root,
    async text() {
      await host.flush()
      return host.text ?? ''
    },
    settle,
    async mode(label) {
      await t.press(Array.from(root.querySelectorAll<HTMLButtonElement>('.rc-seg[aria-label=Mode] button')).find((b) => b.textContent === label) ?? fail(`no ${label} mode`))
    },
    stepFields: () => Array.from(root.querySelectorAll<HTMLTextAreaElement>('.rc-step-edit textarea')),
    stepField: (index) => t.stepFields()[index] ?? fail(`no step field ${index}`),
    ingredients: () => Array.from(root.querySelectorAll('.rc-ing-row')).map((row) => ['name', 'quantity', 'unit', 'note'].map((p) => row.querySelector<HTMLInputElement>(`[data-part=${p}]`)?.value ?? '').join('|')),
    caret(field, start, end = start) {
      field.focus()
      field.setSelectionRange(start, end)
      field.dispatchEvent(new win.MouseEvent('mouseup', { bubbles: true }) as unknown as Event)
      field.dispatchEvent(new win.KeyboardEvent('keyup', { key: 'ArrowRight', bubbles: true }) as unknown as Event)
    },
    button(label) {
      const all = Array.from(root.querySelectorAll<HTMLButtonElement>('button')).filter(visible)
      return all.find((b) => (typeof label === 'string' ? b.textContent?.trim() === label : label.test(b.textContent ?? ''))) ?? fail(`no button ${label} among ${all.map((b) => JSON.stringify(b.textContent)).join(', ')}`)
    },
    async press(el) {
      const down = new win.MouseEvent('mousedown', { bubbles: true, cancelable: true })
      if (el.dispatchEvent(down as unknown as Event)) {
        // Not prevented: the press takes focus, so the field the caret was in is left.
        const active = document.activeElement as HTMLElement | null
        if (active && active !== el && 'blur' in active) {
          active.blur()
        }
        el.focus?.()
      }
      el.dispatchEvent(new win.MouseEvent('mouseup', { bubbles: true }) as unknown as Event)
      el.click()
      await settle()
    },
    async key(key, { mod = false, shift = false, target } = {}) {
      const on = target ?? document.activeElement ?? document.body
      const event = new win.KeyboardEvent('keydown', { key, metaKey: mod, ctrlKey: false, shiftKey: shift, bubbles: true, cancelable: true })
      on.dispatchEvent(event as unknown as Event)
      on.dispatchEvent(new win.KeyboardEvent('keyup', { key, metaKey: mod, shiftKey: shift, bubbles: true }) as unknown as Event)
      await settle()
    },
    async blur() {
      ;(document.activeElement as HTMLElement | null)?.blur?.()
      await settle()
    },
    close() {
      host.dispose()
      void win.happyDOM.abort()
      win.close()
      uninstall()
    }
  }
  return t
}

function fail(message: string): never {
  throw new Error(message)
}
