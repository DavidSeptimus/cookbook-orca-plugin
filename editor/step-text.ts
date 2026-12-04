/**
 * A step's text as the Recipe view and Cook mode draw it: ingredients and cookware marked, and
 * every duration a button that starts a timer on the shared strip.
 */

import { formatDuration, stepParts } from '../src/cook'
import type { StepToken } from '../src/model'
import { ingredientView } from '../src/ingredient-view'
import type { UnitMode } from '../src/units'
import { h, ICONS } from './dom'
import { referenceNode } from './recipe-links'
import type { TimerBoard } from './timers'

export type StepTextOptions = {
  units: UnitMode
  factor: number
  timers: TimerBoard
  /** The step's number, for timer labels on the strip (`Step 4 · 55–65 minutes`). */
  number: number
  /** The recipe's title, for the alert when a timer runs out. */
  recipe: string
  /** Cook mode: the alert names the step too. */
  cook: boolean
}

function timerChip(o: StepTextOptions, name: string, text: string, seconds: number, index: number): HTMLElement {
  const what = [name, text].filter(Boolean).join(' · ')
  const label = [`Step ${o.number}`, what].join(' · ')
  const icon = h('span', { class: 'rc-timer-icon', 'aria-hidden': 'true' })
  icon.innerHTML = ICONS.timer
  const chip = h('button', {
    type: 'button',
    class: 'rc-timer-chip',
    title: `Start a ${formatDuration(seconds)} timer`,
    onclick: (event: Event) => {
      // Inside a step's label in the Recipe view: start the timer, don't tick the step.
      event.preventDefault()
      o.timers.start({ label, what, seconds, recipe: o.recipe, step: o.cook ? o.number : undefined })
    }
  }, icon, text)
  chip.dataset.key = `timer:${o.number}:${index}`
  return chip
}

export function stepNodes(tokens: StepToken[], o: StepTextOptions): Node[] {
  return stepParts(tokens, o.units).map((part, index) => {
    switch (part.kind) {
      case 'text':
        return document.createTextNode(part.text)
      case 'ingredient': {
        // The same amount the ingredient list shows: scaled, converted, weighed in Metric.
        const shown = ingredientView({ quantity: part.quantity, unit: part.unit, name: part.name, note: part.note, fixed: part.fixed, parts: part.parts }, o.factor, o.units)
        const title = [shown.amount.text, shown.note].filter(Boolean).join(', ')
        // A recipe reference is a link to that recipe (editor/recipe-links.ts).
        return part.reference ? referenceNode(part.name, part.reference, { className: 'rc-m-ingredient', title }) : h('span', { class: 'rc-m-ingredient', title: title || undefined }, part.name)
      }
      case 'cookware':
        return h('span', { class: 'rc-m-cookware' }, part.name)
      case 'timer':
        return part.seconds
          ? timerChip(o, part.name, part.text, part.seconds, index)
          : h('span', { class: 'rc-m-timer', title: part.name || undefined }, part.text)
    }
  })
}
