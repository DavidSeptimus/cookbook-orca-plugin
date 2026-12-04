/**
 * Recipe paths completed in an ingredient's name field (Edit, Cooklang): once what's typed starts
 * with `./` or `../`, the field is a recipe reference's path, and the list offers the workspace's
 * recipes as paths from this recipe's folder, with their titles (src/completion.ts
 * `rankReferences`), as a step field does after `@./`. The list looks and keys like the step
 * fields' (editor/markup-field.ts); it sits in the page, fixed under the field, so the ingredient
 * row's layout doesn't change. Taking one fills in the path; Enter or leaving the field then saves it.
 */

import { completionKey, initialActive, rankReferences, type Suggestion } from '../src/completion'
import { h } from './dom'
import { asOneStep } from './field-undo'
import { workspace } from './markup-field'
import { selfPath } from './recipe-links'

const PATH_START = /^\.{1,2}\//

let lists = 0

/** Adds the completion to `el`, an ingredient's name field; returns `el`. */
export function withRecipePaths(el: HTMLInputElement): HTMLInputElement {
  const id = `rc-path-complete-${++lists}`
  const list = h('div', { class: 'rc-complete', role: 'listbox', id, hidden: true, 'aria-label': 'Recipes' })
  el.setAttribute('aria-autocomplete', 'list')
  let items: Suggestion[] = []
  let active = -1
  let generation = 0

  function close(): void {
    generation++
    items = []
    active = -1
    list.hidden = true
    list.replaceChildren()
    list.remove()
    el.removeAttribute('aria-controls')
    el.removeAttribute('aria-activedescendant')
    window.removeEventListener('scroll', place, true)
    window.removeEventListener('resize', place)
  }

  function place(): void {
    if (!el.isConnected) {
      close()
      return
    }
    const at = el.getBoundingClientRect()
    const height = list.offsetHeight
    const left = Math.max(4, Math.min(at.left, window.innerWidth - list.offsetWidth - 4))
    const below = at.bottom + 4
    list.style.left = `${left}px`
    list.style.top = `${below + height > window.innerHeight - 4 && at.top - height - 4 >= 4 ? at.top - height - 4 : below}px`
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

  function accept(i: number): void {
    const item = items[i]
    if (!item) {
      return
    }
    close()
    el.focus()
    el.select()
    // One step of the field's undo (editor/field-undo.ts), as typing it would be.
    asOneStep(el, 'other', () => {
      if (!document.execCommand('insertText', false, item.name)) {
        el.value = item.name
      }
    })
    el.setSelectionRange(el.value.length, el.value.length)
  }

  async function update(): Promise<void> {
    const typed = el.value
    if (document.activeElement !== el || !PATH_START.test(typed) || el.selectionStart !== typed.length) {
      close()
      return
    }
    const mine = ++generation
    const names = await workspace()
    if (mine !== generation) {
      return
    }
    items = rankReferences(typed, selfPath(), names.recipes)
    if (!items.length) {
      close()
      return
    }
    active = initialActive({ kind: 'recipe', query: typed, start: 0, end: typed.length, braced: false })
    list.replaceChildren(
      ...items.map((item, i) => {
        const option = h('div', { class: 'rc-complete-item', role: 'option', id: `${id}-${i}`, 'aria-selected': String(i === active) },
          h('span', { class: 'rc-complete-name' }, item.name),
          item.detail ? h('span', { class: 'rc-complete-detail' }, item.detail) : null)
        // Keep focus (and the caret) in the field.
        option.addEventListener('mousedown', (e) => e.preventDefault())
        option.addEventListener('click', () => accept(i))
        return option
      })
    )
    if (list.hidden) {
      document.body.append(list)
      list.hidden = false
      window.addEventListener('scroll', place, true)
      window.addEventListener('resize', place)
    }
    el.setAttribute('aria-controls', id)
    highlight()
    place()
  }

  el.addEventListener('input', () => void update())
  el.addEventListener('blur', close)
  // Before the field's own keys (Escape reverts it, Enter saves it).
  el.addEventListener(
    'keydown',
    (e) => {
      if (list.hidden) {
        return
      }
      const action = completionKey(e.key, { meta: e.metaKey, ctrl: e.ctrlKey, alt: e.altKey, shift: e.shiftKey, composing: e.isComposing }, items.length, active)
      if (!action) {
        return
      }
      e.preventDefault()
      e.stopImmediatePropagation()
      if (action.kind === 'move') {
        active = action.active
        highlight()
      } else if (action.kind === 'accept') {
        accept(active)
      } else {
        close()
      }
    },
    true
  )
  return el
}
