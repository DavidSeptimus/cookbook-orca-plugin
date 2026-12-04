/**
 * The Edit view's Cooklang step fields: a plain textarea with the markup coloured as you type, and
 * completions for ingredients, cookware and units.
 *
 * The colours are a mirror: a div behind the same box, holding the same text with the same font,
 * padding and wrapping, cut into coloured spans (src/formats/cooklang/highlight.ts). It sits over
 * the textarea, ignores the pointer and is hidden from screen readers; the textarea's own text is
 * transparent, but its caret, selection, spellcheck marks, IME and focus are all still the
 * browser's own; undo is the card's (editor/field-undo.ts). Nothing about the field changes for the
 * rest of the card: it is the same textarea, so Cmd+S's commit (app.ts commitActiveField), Escape
 * and Cmd+Enter work as before.
 *
 * Completions (src/completion.ts) open as you type after `@`, `#` or `%`: this recipe's names
 * first, then the workspace's, which the Recipes panel's worker lists (`library.names`). After
 * `@./` or `@../` they offer the workspace's recipes, as paths from this recipe's folder with their
 * titles beside them, once the worker has said which file this is (editor/recipe-links.ts).
 *
 * Markup problems (src/formats/cooklang/issues.ts) are underlined, dotted, in the mirror; the
 * pointer over one shows its message as the field's title. With the caret in one, a line under the
 * field says what it is, with Fix when it has a fix and Fix all when the file has more of its kind.
 * A fix commits the field at once, as leaving it would, so the document and the card follow; Cmd+Z
 * undoes it as one step, and typing before it as another.
 */

import { completionContext, completionKey, initialActive, insertion, nameKey, rankNames, rankReferences, rankUnits, recipeNames, type CompletionContext, type Suggestion } from '../src/completion'
import { highlightPieces } from '../src/formats/cooklang/highlight'
import { stepIssues, type IssueKind, type MarkupIssue } from '../src/formats/cooklang/issues'
import type { LibraryNames } from '../library/protocol'
import { h } from './dom'
import { asOneStep } from './field-undo'
import { selfPath } from './recipe-links'

type WorkspaceNames = Pick<LibraryNames, 'ingredients' | 'cookware' | 'recipes'>

const NONE: WorkspaceNames = { ingredients: [], cookware: [], recipes: [] }
let workspaceNames: Promise<WorkspaceNames> | null = null
let listening = false

/** The workspace's names, asked of the worker once and again after the library changes; empty when it can't answer. */
export function workspace(): Promise<WorkspaceNames> {
  const plugin = globalThis.orca?.plugin
  if (!plugin) {
    return Promise.resolve(NONE)
  }
  if (!listening) {
    listening = true
    try {
      plugin.on('library.changed', () => {
        workspaceNames = null
      })
    } catch {
      // Older frames without posts: the names stay as first read.
    }
  }
  workspaceNames ??= plugin
    .request('library.names', {}, { timeoutMs: 5000 })
    .then((answer) => ({ ingredients: answer.ingredients, cookware: answer.cookware, recipes: answer.recipes ?? [] }))
    .catch(() => NONE)
  return workspaceNames
}

let fieldCount = 0
let status: HTMLElement | null = null

/** One polite live region for the whole card, announcing how many suggestions there are. */
function announce(text: string): void {
  if (!status || !status.isConnected) {
    status = h('div', { class: 'rc-sr', role: 'status', 'aria-live': 'polite' })
    document.body.append(status)
  }
  if (status.textContent !== text) {
    status.textContent = text
  }
}

/** What the mirror copies from the textarea, so both lay out the text alike. */
const METRICS = [
  'box-sizing', 'font-family', 'font-size', 'font-weight', 'font-style', 'font-stretch', 'font-kerning', 'font-feature-settings',
  'font-variant-ligatures', 'line-height', 'letter-spacing', 'word-spacing', 'tab-size', 'text-indent', 'text-transform',
  'text-align', 'padding-top', 'padding-right', 'padding-bottom', 'padding-left',
  'border-top-width', 'border-right-width', 'border-bottom-width', 'border-left-width'
]

const LABELS = { ingredient: ['ingredient', 'ingredients'], cookware: ['piece of cookware', 'pieces of cookware'], unit: ['unit', 'units'], recipe: ['recipe', 'recipes'] }
const LIST_LABELS = { ingredient: 'Ingredients', cookware: 'Cookware', unit: 'Units', recipe: 'Recipes' }

export type MarkupFieldOptions = {
  /** The recipe's other steps as written, for this recipe's own names; the field's own text is read live. */
  others: () => readonly string[]
  /** How many fixable problems of a kind the whole file has, for Fix all; absent, there is no Fix all. */
  fixableInFile?: (kind: IssueKind) => number
  /** Fixes every problem of a kind in the file, at the person's click. */
  fixAll?: (kind: IssueKind) => void
}

/**
 * Wraps `el` (already set up by app.ts's `field`) in a box with the coloured mirror and the
 * completion list, with the problem line below it, and returns what to place where the textarea would go.
 */
export function markupField(el: HTMLTextAreaElement, options: MarkupFieldOptions): HTMLElement {
  const id = `rc-complete-${++fieldCount}`
  const mirror = h('div', { class: 'rc-hl-mirror', 'aria-hidden': 'true' })
  const list = h('div', { class: 'rc-complete', role: 'listbox', id, hidden: true })
  const box = h('div', { class: 'rc-hl' }, el, mirror, list)
  const problemId = `rc-problem-${fieldCount}`
  const problemLine = h('div', { class: 'rc-problem', id: problemId, hidden: true })
  const wrap = h('div', { class: 'rc-hl-field' }, box, problemLine)
  el.classList.add('rc-hl-input')
  el.setAttribute('aria-autocomplete', 'list')

  // ------------------------------------------------------------ the mirror

  /** The field's own title (a hint such as ⌘/Ctrl+Enter), put back when the pointer leaves a problem. */
  const ownTitle = el.getAttribute('title')
  const describedBy = el.getAttribute('aria-describedby')
  let problems: MarkupIssue[] = []
  /** The problem the line under the field describes. */
  let shown: MarkupIssue | null = null
  const render = () => {
    const text = el.value
    problems = stepIssues(text)
    const nodes: Node[] = highlightPieces(text, problems).map((p) => {
      if (!p.kind && p.problem === null) {
        return document.createTextNode(p.text)
      }
      const span = h('span', { class: [p.kind ? `rc-hl-${p.kind}` : '', p.problem !== null ? 'rc-hl-problem' : ''].filter(Boolean).join(' ') }, p.text)
      if (p.problem !== null) {
        span.dataset.problem = String(p.problem)
      }
      return span
    })
    // A last empty line has height in a textarea but none in a div.
    if (text === '' || text.endsWith('\n')) {
      nodes.push(document.createTextNode('\u200b'))
    }
    mirror.replaceChildren(...nodes)
    follow()
    showProblem()
  }
  /** The textarea's text metrics, copied so the mirror wraps where it does; again whenever its size changes. */
  const fit = () => {
    const style = getComputedStyle(el)
    for (const prop of METRICS) {
      mirror.style.setProperty(prop, style.getPropertyValue(prop))
    }
    // A scrollbar (after the field is dragged smaller) narrows the textarea's text; the mirror has none.
    const bar = el.offsetWidth - el.clientWidth - parseFloat(style.borderLeftWidth || '0') - parseFloat(style.borderRightWidth || '0')
    if (bar > 0) {
      mirror.style.paddingRight = `calc(${style.paddingRight} + ${bar}px)`
    }
    follow()
  }
  /** Keeps the mirror on the textarea's scroll. */
  const follow = () => {
    mirror.scrollTop = el.scrollTop
    mirror.scrollLeft = el.scrollLeft
  }
  // Setting the value from code (Escape's revert, a redraw keeping half-typed text) fires no input event.
  const native = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')
  if (native?.get && native.set) {
    const { get, set } = native
    Object.defineProperty(el, 'value', {
      configurable: true,
      get() {
        return get.call(el)
      },
      set(v: string) {
        set.call(el, v)
        render()
        close()
      }
    })
  }
  el.addEventListener('scroll', follow)
  new ResizeObserver(fit).observe(el)
  el.addEventListener('focus', fit)
  render()

  // ------------------------------------------------------------ markup problems

  /** The problem the pointer is over, from the underlined pieces' boxes: the mirror ignores the pointer. */
  function problemAt(x: number, y: number): MarkupIssue | null {
    for (const span of Array.from(mirror.querySelectorAll<HTMLElement>('.rc-hl-problem'))) {
      for (const r of Array.from(span.getClientRects())) {
        if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) {
          return problems[Number(span.dataset.problem)] ?? null
        }
      }
    }
    return null
  }
  el.addEventListener('mousemove', (e) => {
    const title = problemAt(e.clientX, e.clientY)?.message ?? ownTitle
    if (title !== el.getAttribute('title')) {
      if (title) {
        el.setAttribute('title', title)
      } else {
        el.removeAttribute('title')
      }
    }
  })

  /** The problem the caret is in, while the field has focus. */
  function caretProblem(): MarkupIssue | null {
    if (document.activeElement !== el || el.selectionStart !== el.selectionEnd) {
      return null
    }
    const caret = el.selectionStart
    return problems.find((p) => caret >= p.start && caret <= p.end) ?? null
  }

  /**
   * Applies one fix and commits the field, as leaving it would: the document, the ingredient list,
   * the marks and the counts all follow at once, and Cmd+Z undoes it as one step. The caret ends
   * after the fixed text.
   */
  function applyFix(problem: MarkupIssue): void {
    const fix = problem.fix
    if (!fix) {
      return
    }
    el.focus()
    el.setSelectionRange(fix.start, fix.end)
    // A step of its own, so the commit below makes typing before it and the fix two document steps.
    asOneStep(el, 'fix', () => {
      const done = fix.text ? document.execCommand('insertText', false, fix.text) : fix.end > fix.start ? document.execCommand('delete') : true
      if (!done) {
        el.setRangeText(fix.text, fix.start, fix.end, 'end')
        render()
      }
    })
    el.setSelectionRange(fix.start + fix.text.length, fix.start + fix.text.length)
    showProblem()
    el.dispatchEvent(new Event('change'))
  }

  function showProblem(): void {
    const problem = caretProblem()
    if (problem === shown || (problem && shown && problem.start === shown.start && problem.message === shown.message && !!problem.fix === !!shown.fix)) {
      shown = problem
      return
    }
    shown = problem
    if (!problem) {
      problemLine.hidden = true
      problemLine.replaceChildren()
      if (describedBy) {
        el.setAttribute('aria-describedby', describedBy)
      } else {
        el.removeAttribute('aria-describedby')
      }
      return
    }
    const actions: Node[] = []
    const button = (label: string, onClick: () => void) => {
      const b = h('button', { type: 'button', class: 'rc-btn ghost tiny' }, label)
      // Keep focus (and the caret) in the field.
      b.addEventListener('mousedown', (e) => e.preventDefault())
      b.addEventListener('click', onClick)
      return b
    }
    if (problem.fix) {
      actions.push(button('Fix', () => applyFix(problem)))
      const all = options.fixableInFile?.(problem.kind) ?? 0
      if (all > 1 && options.fixAll) {
        const fixAll = options.fixAll
        actions.push(button(`Fix all ${all}`, () => fixAll(problem.kind)))
      }
    }
    problemLine.replaceChildren(h('span', { class: 'rc-problem-text' }, problem.message), actions.length ? h('span', { class: 'rc-problem-actions' }, ...actions) : '')
    problemLine.hidden = false
    el.setAttribute('aria-describedby', [describedBy, problemId].filter(Boolean).join(' '))
  }
  el.addEventListener('keyup', showProblem)
  el.addEventListener('mouseup', showProblem)
  el.addEventListener('focus', showProblem)
  // Leaving the field hides the line, unless focus went to one of its buttons.
  wrap.addEventListener('focusout', (e) => {
    if (!wrap.contains(e.relatedTarget as Node | null)) {
      shown = null
      problemLine.hidden = true
      problemLine.replaceChildren()
    }
  })

  // ------------------------------------------------------------ completions

  let ctx: CompletionContext | null = null
  let items: Suggestion[] = []
  let active = -1
  /** Where the list was closed with Escape: it stays closed while the caret is in the same mention. */
  let dismissed: number | null = null
  let composing = false
  let generation = 0

  function close(): void {
    generation++
    ctx = null
    items = []
    active = -1
    if (!list.hidden) {
      list.hidden = true
      list.replaceChildren()
      el.removeAttribute('aria-controls')
      el.removeAttribute('aria-activedescendant')
      window.removeEventListener('scroll', place, true)
      window.removeEventListener('resize', place)
    }
  }

  /** A point in the mirror's text, where the same offset in the textarea is drawn. */
  function pointAt(offset: number): DOMRect | null {
    let left = offset
    const walker = document.createTreeWalker(mirror, NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const length = (node.textContent ?? '').length
      if (left <= length) {
        const range = document.createRange()
        range.setStart(node, left)
        range.setEnd(node, left)
        const rects = range.getClientRects()
        return rects[rects.length - 1] ?? range.getBoundingClientRect()
      }
      left -= length
    }
    return null
  }

  /** Under the name being typed, or above it when there's no room below. Fixed, so the card's rounded corners don't clip it. */
  function place(): void {
    if (!el.isConnected) {
      // Redrawn away while open (an outside change): drop the window listeners too.
      close()
      return
    }
    if (!ctx || list.hidden) {
      return
    }
    const at = pointAt(ctx.start) ?? el.getBoundingClientRect()
    const width = list.offsetWidth
    const height = list.offsetHeight
    const left = Math.max(4, Math.min(at.left - 9, window.innerWidth - width - 4))
    const below = at.bottom + 4
    const top = below + height > window.innerHeight - 4 && at.top - height - 4 >= 4 ? at.top - height - 4 : below
    list.style.left = `${left}px`
    list.style.top = `${top}px`
  }

  function show(): void {
    if (!ctx) {
      return
    }
    const kind = ctx.kind
    list.setAttribute('aria-label', LIST_LABELS[kind])
    list.replaceChildren(
      ...items.map((item, i) => {
        const detail = item.detail ?? (item.source === 'recipe' ? 'this recipe' : item.source === 'workspace' ? `${item.count} ${item.count === 1 ? 'recipe' : 'recipes'}` : '')
        const option = h('div', { class: 'rc-complete-item', role: 'option', id: `${id}-${i}`, 'aria-selected': String(i === active) },
          h('span', { class: 'rc-complete-name' }, item.name),
          detail ? h('span', { class: 'rc-complete-detail' }, detail) : null)
        // Keep focus (and the caret) in the field.
        option.addEventListener('mousedown', (e) => e.preventDefault())
        option.addEventListener('click', () => accept(i))
        return option
      })
    )
    const wasHidden = list.hidden
    list.hidden = false
    el.setAttribute('aria-controls', id)
    highlight()
    if (wasHidden) {
      window.addEventListener('scroll', place, true)
      window.addEventListener('resize', place)
    }
    place()
    const [one, many] = LABELS[kind]
    announce(`${items.length} ${items.length === 1 ? one : many}`)
  }

  function highlight(): void {
    list.querySelectorAll('[role="option"]').forEach((option, i) => option.setAttribute('aria-selected', String(i === active)))
    if (active >= 0) {
      el.setAttribute('aria-activedescendant', `${id}-${active}`)
      list.children[active]?.scrollIntoView({ block: 'nearest' })
    } else {
      el.removeAttribute('aria-activedescendant')
    }
  }

  function suggestions(c: CompletionContext, ws: WorkspaceNames): Suggestion[] {
    if (c.kind === 'recipe') {
      return rankReferences(c.query, selfPath(), ws.recipes)
    }
    // This field as typed, without the mention being typed, which isn't a name the recipe uses yet.
    const own = recipeNames([...options.others(), el.value.slice(0, c.start) + el.value.slice(c.end)])
    if (c.kind === 'unit') {
      if (c.of === 'timer') {
        return rankUnits(c, { recipe: own.timerUnits, workspace: [] })
      }
      const k = nameKey(c.name ?? '')
      return rankUnits(c, { recipe: own.ingredientUnits.get(k) ?? [], workspace: ws.ingredients.find((i) => nameKey(i.name) === k)?.units ?? [] })
    }
    return c.kind === 'ingredient' ? rankNames(c.query, own.ingredients, ws.ingredients) : rankNames(c.query, own.cookware, ws.cookware)
  }

  /** Reads where the caret is and opens, updates or closes the list. Typing (`typed`) opens it; moving the caret only updates it. */
  async function update(typed: boolean): Promise<void> {
    const caret = el.selectionStart === el.selectionEnd ? el.selectionStart : -1
    const next = composing || caret < 0 || document.activeElement !== el ? null : completionContext(el.value, caret)
    if (!next || next.start !== dismissed) {
      dismissed = null
    }
    if (!next || next.start === dismissed || (!typed && list.hidden)) {
      close()
      return
    }
    const mine = ++generation
    const ws = next.kind === 'unit' && next.of === 'timer' ? NONE : await workspace()
    if (mine !== generation) {
      return
    }
    ctx = next
    items = suggestions(next, ws)
    if (!items.length) {
      close()
      return
    }
    // Typing changes the best match, so the highlight goes back to it; moving the caret keeps it.
    active = typed ? initialActive(next) : Math.min(active, items.length - 1)
    show()
  }

  function accept(i: number): void {
    const item = items[i]
    const c = ctx
    if (!item || !c) {
      return
    }
    const ins = insertion(c, item.name)
    close()
    // The list stays closed for this mention: what was chosen is done.
    dismissed = c.start
    el.setSelectionRange(ins.start, ins.end)
    // One step of the field's undo (editor/field-undo.ts).
    asOneStep(el, 'other', () => {
      if (!document.execCommand('insertText', false, ins.text)) {
        el.setRangeText(ins.text, ins.start, ins.end, 'end')
        render()
      }
    })
    el.setSelectionRange(ins.caret, ins.caret)
  }

  el.addEventListener('input', () => {
    render()
    void update(true)
  })
  el.addEventListener('compositionstart', () => {
    composing = true
  })
  el.addEventListener('compositionend', () => {
    composing = false
    void update(true)
  })
  // The caret moving (arrows, a click) updates an open list, or closes it; it never opens one.
  el.addEventListener('keyup', (e) => {
    if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) {
      void update(false)
    }
  })
  el.addEventListener('mouseup', () => void update(false))
  el.addEventListener('blur', close)
  // Before the field's own keys (Escape reverts it, Cmd+Enter commits it): capture on the box.
  box.addEventListener(
    'keydown',
    (e) => {
      if (e.target !== el || list.hidden) {
        return
      }
      const action = completionKey(e.key, { meta: e.metaKey, ctrl: e.ctrlKey, alt: e.altKey, shift: e.shiftKey, composing: e.isComposing || composing }, items.length, active)
      if (!action) {
        return
      }
      e.preventDefault()
      e.stopPropagation()
      if (action.kind === 'move') {
        active = action.active
        highlight()
      } else if (action.kind === 'accept') {
        accept(active)
      } else {
        dismissed = ctx?.start ?? null
        close()
      }
    },
    true
  )
  return wrap
}
