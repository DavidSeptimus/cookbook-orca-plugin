/**
 * Recipe references in the card and Cook mode (`@./sauces/Hollandaise{150%g}`): the name shows as
 * a link that opens the recipe it names. The editor never learns its own file's path, so it sends
 * the worker the document's fingerprint and its references (`recipe.links`); the worker finds which
 * file this is and where each reference leads (library/links.ts). The answer's `self` comes back
 * with the next question, so a tab is identified once, even after unsaved edits.
 *
 * A reference that can't be followed is plain text with a quiet title saying why; one the worker
 * hasn't answered yet is plain text too. Never a link that leads nowhere.
 */

import type { RecipeLink } from '../library/protocol'
import type { Recipe } from '../src/model'
import { fingerprintText } from '../src/tab-memory'
import { h } from './dom'

/** Wait after the last change before asking again. */
const ASK_DEBOUNCE_MS = 400

let self: string | null = null
let links = new Map<string, RecipeLink>()
/** What the last question was about: the references, and the text while the file is unknown. */
let askedFor = ''
let timer: ReturnType<typeof setTimeout> | null = null
let changed: () => void = () => undefined
let listening = false
/** The text and recipe last drawn, to ask again with when the workspace's recipes change. */
let latest: { text: string; recipe: Recipe | undefined } | null = null

/** The open recipe's file relative to the workspace, once the worker could tell; for completions after `@./`. */
export function selfPath(): string | null {
  return self
}

/** The references a recipe's steps make, as written, each once. */
export function referencesOf(recipe: Recipe | undefined): string[] {
  const out = new Set<string>()
  for (const step of recipe?.stepSections.flatMap((s) => s.steps) ?? []) {
    for (const t of step.tokens) {
      if (t.kind === 'ingredient' && t.reference) {
        out.add(t.reference)
      }
    }
  }
  return [...out]
}

/** Calls `redraw` whenever an answer changes what a link shows. */
export function onLinksChanged(redraw: () => void): void {
  changed = redraw
}

function sameLinks(a: Map<string, RecipeLink>, b: Map<string, RecipeLink>): boolean {
  if (a.size !== b.size) {
    return false
  }
  for (const [k, v] of a) {
    const w = b.get(k)
    if (!w || w.path !== v.path || w.title !== v.title || w.reason !== v.reason) {
      return false
    }
  }
  return true
}

async function ask(text: string, references: string[]): Promise<void> {
  const plugin = globalThis.orca?.plugin
  if (!plugin) {
    return
  }
  const doc = fingerprintText(text)
  try {
    const answer = await plugin.request('recipe.links', { doc: { hash: doc.hash, lines: doc.lines }, self, references }, { timeoutMs: 10000 })
    self = answer.self ?? self
    const next = new Map(answer.links.map((l) => [l.reference, l]))
    if (!sameLinks(links, next)) {
      links = next
      changed()
    }
  } catch {
    // No worker (not approved yet), or Orca outside the desktop app: the names stay plain text.
  }
}

/**
 * Asks the worker about the recipe's references, once its text settles: again only when the
 * references change, while the file is still unknown, or after the workspace's recipes changed.
 * A recipe without references asks only to learn its own path, for completions.
 */
export function updateLinks(text: string, recipe: Recipe | undefined): void {
  latest = { text, recipe }
  const references = referencesOf(recipe)
  const key = `${references.join('\n')}\u0000${self ? '' : fingerprintText(text).hash}`
  if (key === askedFor) {
    return
  }
  askedFor = key
  if (!listening) {
    listening = true
    try {
      globalThis.orca?.plugin?.on('library.changed', again)
    } catch {
      // Older frames without posts: links follow the recipe's own changes only.
    }
  }
  if (timer) {
    clearTimeout(timer)
  }
  timer = setTimeout(() => {
    timer = null
    void ask(text, references)
  }, links.size || self ? ASK_DEBOUNCE_MS : 0)
}

/** Asks again about the recipe last drawn, whatever was asked before. */
function again(): void {
  askedFor = ''
  if (latest) {
    updateLinks(latest.text, latest.recipe)
  }
}

/**
 * A reference's name as the card shows it: a link when it leads to a recipe, else plain text, with
 * a title saying why when the worker said. `className` styles it as the place it sits (a step's
 * ingredient); `title` adds to the link's own (the amount, in a step).
 */
export function referenceNode(name: string, reference: string | undefined, o: { className?: string; title?: string } = {}): Node {
  const link = reference ? links.get(reference) : undefined
  if (!reference || !link) {
    return o.className ? h('span', { class: o.className, title: o.title || undefined }, name) : document.createTextNode(name)
  }
  if (!link.path) {
    return h('span', { class: [o.className, 'rc-ref-off'].filter(Boolean).join(' '), title: [o.title, link.reason].filter(Boolean).join(' · ') }, name)
  }
  const path = link.path
  const where = link.title ? `${link.title} (${path})` : path
  const button = h('button', {
    type: 'button',
    class: [o.className, 'rc-ref'].filter(Boolean).join(' '),
    title: [o.title, `Open ${where}`].filter(Boolean).join(' · '),
    onclick: (event: Event) => {
      // Inside a tick-off label: open the recipe, don't tick the line.
      event.preventDefault()
      event.stopPropagation()
      void follow(path, button)
    }
  }, name)
  return button
}

async function follow(path: string, button: HTMLElement): Promise<void> {
  const plugin = globalThis.orca?.plugin
  if (!plugin) {
    return
  }
  try {
    const result = await plugin.request('recipe.follow', { path }, { timeoutMs: 10000 })
    if (!result.opened) {
      button.title = result.message
      again()
    }
  } catch (error) {
    button.title = `Couldn’t open ${path}: ${(error as Error).message || error}`
  }
}
