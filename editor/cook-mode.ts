/**
 * Cook mode: the recipe one step at a time. A "Get ready" list first, then each step large with
 * the ingredients it uses beside it and its durations as tap-to-start timers, then a finish
 * screen. Ticks are shared with the card, and moving past a step ticks it there too. It follows
 * the Recipe view's Card | Cookbook choice; the Cookbook look is in book-styles.ts.
 */

import { bookHeading, type BookStyle } from '../src/book'
import { stepIngredients } from '../src/cook'
import { allSteps, type Ingredient, type Recipe, type Step } from '../src/model'
import { scaleHint } from '../src/kitchen'
import { ingredientView } from '../src/ingredient-view'
import type { UnitMode } from '../src/units'
import { h } from './dom'
import { referenceNode } from './recipe-links'
import { stepNodes } from './step-text'
import type { TimerBoard } from './timers'

export type CookContext = {
  recipe: Recipe
  /** -1 is Get ready; steps.length is Done. */
  step: number
  factor: number
  units: UnitMode
  /** Card is Orca's look; book sets Cook mode in the Cookbook page's paper, ink and type. */
  style: BookStyle
  timers: TimerBoard
  controls: HTMLElement
  goTo: (step: number) => void
  checkItem: (key: string, render: (label: HTMLLabelElement) => void) => HTMLLIElement
  ingredientKey: (section: string, name: string) => string
  stepKey: (number: number, step: Step) => string
  notes: HTMLElement | null
}

type Row = Pick<Ingredient, 'name' | 'quantity' | 'unit' | 'note' | 'fixed' | 'optional' | 'parts' | 'reference'>

function ingredientRow(ctx: CookContext, section: string, item: Row) {
  const { name, optional } = item
  return ctx.checkItem(ctx.ingredientKey(section, name), (label) => {
    const t = h('span', { class: 'rc-txt' })
    const shown = ingredientView(item, ctx.factor, ctx.units)
    const amount = shown.amount
    if (amount.text) {
      t.append(h('span', { class: 'rc-qty', title: amount.exact ? `Exactly ${amount.exact}` : undefined }, amount.text), ' ')
    }
    t.append(referenceNode(shown.name, item.reference))
    if (shown.note) {
      t.append(h('span', { class: 'rc-ing-note' }, `, ${shown.note}`))
    }
    if (optional) {
      t.append(' ', h('span', { class: 'rc-opt' }, '(optional)'))
    }
    label.append(t)
  })
}

function progress(ctx: CookContext, steps: Step[]): HTMLElement {
  const nav = h('nav', { class: 'ck-progress', 'aria-label': 'Steps' })
  const dot = (index: number, text: string, title: string) =>
    h('button', {
      type: 'button',
      class: `ck-dot${index === ctx.step ? ' current' : index < ctx.step ? ' past' : ''}`,
      title,
      'aria-current': index === ctx.step ? 'step' : undefined,
      onclick: () => ctx.goTo(index)
    }, text)
  nav.append(dot(-1, '✓', 'Get ready'))
  steps.forEach((step, i) => nav.append(dot(i, String(i + 1), `Step ${i + 1}`)))
  return nav
}

function getReady(ctx: CookContext): HTMLElement {
  const r = ctx.recipe
  const panel = h('div', { class: 'ck-panel' }, h('h2', {}, 'Get ready'), h('p', { class: 'ck-lede' }, 'Gather everything before you start. Ticks carry over to the recipe card.'))
  const cols = h('div', { class: 'ck-ready' })
  const ing = h('section', { class: 'rc-ing' })
  for (const section of r.ingredientSections.filter((s) => s.items.length)) {
    if (section.title) {
      ing.append(h('h3', {}, section.title))
    }
    ing.append(h('ul', {}, ...section.items.map((i) => ingredientRow(ctx, section.title, i))))
  }
  if (!ing.childNodes.length) {
    ing.append(h('p', { class: 'rc-empty' }, 'No ingredients listed.'))
  }
  const hint = scaleHint(r, ctx.factor)
  if (hint) {
    ing.append(h('p', { class: 'rc-foot' }, hint))
  }
  cols.append(ing)
  if (r.cookware.length) {
    cols.append(h('section', { class: 'rc-ing' }, h('h3', {}, 'Cookware'), h('ul', {}, ...r.cookware.map((name) => ctx.checkItem(ctx.ingredientKey('#cookware', name), (label) => label.append(h('span', { class: 'rc-txt' }, name)))))))
  }
  panel.append(cols)
  return panel
}

function stepPanel(ctx: CookContext, steps: Step[]): HTMLElement {
  const step = steps[ctx.step]
  const section = ctx.recipe.stepSections.find((s) => s.steps.includes(step))
  const uses = stepIngredients(ctx.recipe, step)
  const sectionTitle = section?.title && (ctx.style === 'book' ? bookHeading(section.title) : section.title)
  const main = h('div', { class: 'ck-step' },
    h('p', { class: 'ck-kicker' }, [sectionTitle, `Step ${ctx.step + 1} of ${steps.length}`].filter(Boolean).join(' · ')),
    h('p', { class: 'ck-text' }, ...stepNodes(step.tokens, { units: ctx.units, factor: ctx.factor, timers: ctx.timers, number: ctx.step + 1, recipe: ctx.recipe.title, cook: true })))
  const aside = h('aside', { class: 'ck-uses rc-ing' }, h('h3', {}, 'For this step'))
  if (uses.length) {
    aside.append(h('ul', {}, ...uses.map((u) => ingredientRow(ctx, u.section, u))))
  } else {
    aside.append(h('p', { class: 'rc-empty' }, 'No ingredients.'))
  }
  return h('div', { class: 'ck-panel ck-split' }, main, aside)
}

function donePanel(ctx: CookContext): HTMLElement {
  const panel = h('div', { class: 'ck-panel ck-done' }, h('h2', {}, 'All done'), h('p', { class: 'ck-lede' }, `Enjoy the ${ctx.recipe.title || 'meal'}.`))
  if (ctx.notes) {
    panel.append(ctx.notes)
  }
  return panel
}

export function cookView(ctx: CookContext): HTMLElement {
  const steps = allSteps(ctx.recipe)
  const article = h('article', { class: ctx.style === 'book' ? 'rc-card ck rc-book ck-book' : 'rc-card ck' })
  article.append(
    h('header', { class: 'ck-head' },
      h('h1', { class: 'rc-title' }, ctx.recipe.title || 'Untitled recipe'),
      ctx.controls,
      progress(ctx, steps))
  )
  if (ctx.step < 0) {
    article.append(getReady(ctx))
  } else if (ctx.step >= steps.length) {
    article.append(donePanel(ctx))
  } else {
    article.append(stepPanel(ctx, steps))
  }
  const back = h('button', { type: 'button', class: 'rc-btn md', disabled: ctx.step < 0, onclick: () => ctx.goTo(ctx.step - 1) }, '← Back')
  const nextLabel = ctx.step < 0 ? 'Start cooking →' : ctx.step >= steps.length - 1 ? (ctx.step >= steps.length ? 'Start over' : 'Finish ✓') : 'Next →'
  const next = h('button', {
    type: 'button',
    class: 'rc-btn primary md',
    onclick: () => ctx.goTo(ctx.step >= steps.length ? -1 : ctx.step + 1)
  }, nextLabel)
  article.append(h('footer', { class: 'ck-foot' }, back, h('span', { class: 'ck-keys' }, '← → to move between steps'), next))
  if (ctx.style === 'book') {
    for (const heading of Array.from(article.querySelectorAll('h3'))) {
      heading.textContent = bookHeading(heading.textContent ?? '')
    }
  }
  return article
}
