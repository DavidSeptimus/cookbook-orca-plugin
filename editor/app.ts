/**
 * The recipe card. Cook mode draws the recipe with a servings scaler and tick-off boxes (view
 * state only, never written). Edit mode, for formats with an `edit` adapter, turns the same card
 * into fields that send {@link RecipeEdit}s through the controller.
 */

import type { EditorSession } from 'orca/frame'
import type { BytesFormatAdapter, FormatAdapter, TextFormatAdapter } from '../src/formats/types'
import { allSteps, editableName, type EditFeatures, type Ingredient, type IngredientValue, type Recipe, type RecipeEdit, type RecipeFile, type Step } from '../src/model'
import { bookHeading, credit, kicker, loadStyle, metaLine, saveStyle, type BookStyle } from '../src/book'
import { stepParts } from '../src/cook'
import { capInitial } from '../src/drop-cap'
import { noteParts } from '../src/notes'
import { categoriesOf, filterRecipes } from '../src/search'
import { scaleHint } from '../src/kitchen'
import { formatNumber } from '../src/quantity'
import { servingsCount, yieldText } from '../src/servings'
import { ingredientView, weighedNames } from '../src/ingredient-view'
import { loadUnits, saveUnits } from '../src/view-memory'
import { fingerprintBytes, fingerprintText, LEASE_BEAT_MS, openTab, PING_KEY, PING_WAIT_MS, pingTabs, type Caret, type Draft, type Fingerprint, type TabHandle, type TabView } from '../src/tab-memory'
import { REGION_OPTIONS, regionHint, regionNote, usesRegionalUnits, type Region } from '../src/region'
import { COOK_TEXT_SCALE, DEFAULT_VIEW_SETTINGS, readViewSettings, settleTab, VIEW_SETTING_KEYS, type ViewSettings } from '../src/view-settings'
import { withMeasures } from '../src/unit-table'
import { metricFootnote } from '../src/density'
import {
  SCALE_OPTIONS,
  UNIT_OPTIONS,
  hasConvertible,
  prose,
  type UnitMode
} from '../src/units'
import { RecipeController } from './controller'
import { cookView } from './cook-mode'
import { h, iconButton, ICONS } from './dom'
import { saveControls, saveNoticeView, type SaveNotice } from './save-menu'
import { convertFormView } from './convert'
import { printControl } from './print'
import { stepNodes } from './step-text'
import { markupField } from './markup-field'
import { withRecipePaths } from './name-completion'
import { onLinksChanged, referenceNode, updateLinks } from './recipe-links'
import { ISSUE_TITLES, type IssueKind, type MarkupIssue } from '../src/formats/cooklang/issues'
import { Chime, frameChannels, listenForPresses, sendAlert } from './alerts'
import { TimerBoard } from './timers'
import { bookCss, fontFaces } from './book-styles'
import { markDropCap } from './drop-cap'
import { fitThemeColors, installThemeColors } from './palette-fit'
import { css } from './styles'
import type { ArchivePick } from '../library/protocol'
import { askPick, onPick, pickedIndex } from './library-link'
import { commitBeforeSave, startBytes, startText } from './sync'
import { isNewRecipe, NEW_RECIPE } from '../src/template'
import { caretAfterChange } from '../src/caret'
import { changedField } from '../src/history'
import { drawnValues, fieldUndo, forgetField, installFieldUndo, isCardField, textBeforeFix } from './field-undo'

type View = {
  /** `read` is the card; `cook` the step-by-step view; `edit` the card as fields. */
  mode: 'read' | 'cook' | 'edit'
  /** Cook mode: -1 is Get ready, a step index, or the step count for Done. */
  step: number
  /** Archive list: a category to narrow to. */
  category: string | null
  /** View state, never written: Scale (and Servings, which sets it) and Units. */
  factor: number
  /** The Units in effect: the reader's choice where the recipe has something to convert, else As written. */
  units: UnitMode
  /** The Units dropdown's choice, remembered for this tab (src/tab-memory.ts); where it starts follows the Default units setting (src/view-settings.ts). */
  unitsChoice: UnitMode
  /** The reader picked Units in this tab, so the Default units setting no longer moves it. */
  unitsChosen: boolean
  /** The Default units setting this tab's Units were settled under (src/view-settings.ts). */
  unitsSetting: UnitMode | 'last' | null
  /** The Measures dropdown's choice for one recipe (`key`), when the reader changed it from the hint; remembered for this tab, never written. */
  region: { key: string; region: Region } | null
  /** Recipe view and Cook mode: Orca's card, or a cookbook page. Remembered for this tab; where it starts follows the Default style setting. */
  style: BookStyle
  /** The reader picked Card or Cookbook in this tab, so the Default style setting no longer moves it. */
  styleChosen: boolean
  /** The Default style setting this tab's style was settled under. */
  styleSetting: BookStyle | 'last' | null
  checked: Set<string>
  /** Which recipe of an archive is showing. */
  index: number
  filter: string
}

type Model = {
  adapter: FormatAdapter
  file: RecipeFile | null
  error: string | null
  loading: boolean
  /** Why the card cannot edit this file, when it cannot. */
  readOnly: string | null
  /** Offers Save as… Cooklang or JSON (read-only formats, so the recipe can become an editable copy). */
  saveable: boolean
  /** The file's size in bytes, for Convert to find it (bytes formats); 0 otherwise. */
  size: number
  features: EditFeatures | null
  /** The file's markup problems (Cooklang; src/formats/cooklang/issues.ts), offsets into its text. */
  issues: readonly MarkupIssue[]
  apply: (edit: RecipeEdit) => void
  /** Takes back the document's last step; the field it was committed from, or null when nothing was undone. */
  undo: () => { origin: string | null } | null
  redo: () => { origin: string | null } | null
}

type FieldOptions = {
  key: string
  value: string
  onCommit: (value: string) => void
  multiline?: boolean
  placeholder?: string
  className?: string
  label?: string
  disabled?: boolean
  title?: string
  /** Id of helper text that describes the field. */
  describedBy?: string
}

/** The field committing now, for the step's origin (src/history.ts): undo puts the caret back there. */
let committing: string | null = null

/** An input that commits on change (blur or Enter; Cmd/Ctrl+Enter in a text area) and reverts on Escape. */
function field(o: FieldOptions): HTMLInputElement | HTMLTextAreaElement {
  const el = o.multiline ? h('textarea', { rows: 1 }) : h('input', { type: 'text' })
  el.className = `rc-field ${o.className ?? ''}`.trim()
  el.value = o.value
  drawnValues.set(el, o.value)
  el.dataset.key = o.key
  el.spellcheck = o.multiline ?? false
  if (o.placeholder) {
    el.placeholder = o.placeholder
  }
  if (o.label) {
    el.setAttribute('aria-label', o.label)
  }
  if (o.title) {
    el.title = o.title
  }
  if (o.describedBy) {
    el.setAttribute('aria-describedby', o.describedBy)
  }
  el.disabled = o.disabled ?? false
  // A committed value is sent, no longer a draft: the redraw shows what the file now says, which
  // may differ (a recipe reference renamed to `Béarnaise` reads `./sauces/Béarnaise`). The field's
  // typing becomes one document step (src/history.ts), and a fix after typing a second one.
  let busy = false
  const commit = () => {
    // Chromium fires change on a focused field the redraw removes: once inside the first of two
    // commits, it would commit the second in the middle of the first one's redraw.
    if (busy) {
      return
    }
    const typed = textBeforeFix(el)
    forgetField(el)
    if (el.value === o.value) {
      return
    }
    drawnValues.set(el, el.value)
    committing = o.key
    busy = true
    if (document.activeElement !== el) {
      // Focus is leaving the field (a click elsewhere, Tab): the redraw waits until it has landed.
      holdRedraws()
    }
    try {
      // Not when the typing adds a paragraph break: that splits the step, and the fix would land on the wrong one.
      if (typed !== null && typed !== o.value && !/\n[^\S\n]*\n/.test(typed)) {
        o.onCommit(typed)
      }
      o.onCommit(el.value)
    } finally {
      committing = null
      busy = false
    }
  }
  el.addEventListener('change', commit)
  el.addEventListener('keydown', (event) => {
    const e = event as KeyboardEvent
    if (e.key === 'Escape') {
      forgetField(el)
      el.value = o.value
      el.blur()
    } else if (o.multiline && e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
      e.preventDefault()
      commit()
    }
  })
  return el
}

// ---------------------------------------------------------------- shared pieces

function ingredientKey(recipeKey: string, section: string, name: string): string {
  return `${recipeKey}|i|${section}|${name}`
}

function stepKey(recipeKey: string, number: number, step: Step): string {
  return `${recipeKey}|s|${number}|${plainStep(step).slice(0, 40)}`
}

function checkItem(view: View, key: string, render: (label: HTMLLabelElement) => void): HTMLLIElement {
  const done = view.checked.has(key)
  const li = h('li', { class: done ? 'done' : '' })
  const label = h('label')
  const box = h('input', { type: 'checkbox' })
  box.checked = done
  box.dataset.key = `check:${key}`
  box.addEventListener('change', () => {
    if (box.checked) {
      view.checked.add(key)
    } else {
      view.checked.delete(key)
    }
    li.classList.toggle('done', box.checked)
  })
  label.append(box)
  render(label)
  li.append(label)
  return li
}

function openLink(url: string) {
  return (event: Event) => {
    event.preventDefault()
    void orca.shell?.openExternal(url).catch(() => undefined)
  }
}

// ---------------------------------------------------------------- the card

function starIcon(on: boolean): HTMLElement {
  const icon = h('span', { class: on ? 'rc-star-icon on' : 'rc-star-icon', 'aria-hidden': 'true' })
  icon.innerHTML = ICONS.star
  return icon
}

/** Focuses a control the redraw after an edit just drew. */
function refocus(key: string) {
  document.querySelector<HTMLElement>(`[data-key="${CSS.escape(key)}"]`)?.focus({ preventScroll: true })
}

/**
 * The favorite mark and the 1–5 star rating, small and inline: after the title in the Card, beside
 * the title field in Edit, at the end of the Cookbook's meta line. Formats the card edits write
 * them to the file like any other edit; read-only ones (Paprika) only show a rating they already have.
 */
function marks(r: Recipe, model: Model): HTMLElement | null {
  if (!model.features) {
    if (!r.rating && !r.favorite) {
      return null
    }
    const box = h('div', { class: 'rc-marks' })
    if (r.favorite) {
      const heart = h('span', { class: 'rc-fav-icon on', role: 'img', 'aria-label': 'Favorite', title: 'Favorite' })
      heart.innerHTML = ICONS.heart
      box.append(heart)
    }
    if (r.rating) {
      const paprika = model.adapter.contentKind === 'bytes'
      const label = paprika ? `Rated ${r.rating} of 5 in Paprika, read-only` : `Rated ${r.rating} of 5`
      box.append(h('span', { class: 'rc-stars', role: 'img', 'aria-label': label, title: label }, ...[1, 2, 3, 4, 5].map((n) => starIcon(n <= r.rating))))
      if (paprika) {
        box.append(h('span', { class: 'rc-marks-note', 'aria-hidden': 'true' }, 'Paprika'))
      }
    }
    return box
  }

  const box = h('div', { class: 'rc-marks' })
  const fav = h('button', {
    type: 'button',
    class: 'rc-mark rc-fav',
    'aria-pressed': String(r.favorite),
    'aria-label': 'Favorite',
    title: r.favorite ? 'Remove from favorites' : 'Mark as a favorite',
    'data-key': 'mark:favorite',
    onclick: () => {
      model.apply({ kind: 'favorite', value: !r.favorite })
      refocus('mark:favorite')
    }
  })
  fav.innerHTML = ICONS.heart
  const rate = (value: number) => {
    model.apply({ kind: 'rating', value })
    refocus(`mark:rating:${value || 1}`)
  }
  // A radio group: one tab stop (the rating, or the first star), arrows and 1–5 choose, 0 or Delete clears.
  const stars = h('div', { class: 'rc-stars editable', role: 'radiogroup', 'aria-label': 'Rating' })
  for (let n = 1; n <= 5; n++) {
    const label = n === 1 ? '1 star' : `${n} stars`
    const star = h('button', {
      type: 'button',
      role: 'radio',
      class: n <= r.rating ? 'rc-mark rc-star on' : 'rc-mark rc-star',
      'aria-checked': String(n === r.rating),
      'aria-label': label,
      title: n === r.rating ? `${label}; press again to clear` : `Rate ${label}`,
      tabindex: n === (r.rating || 1) ? '0' : '-1',
      'data-key': `mark:rating:${n}`,
      'data-stars': String(n),
      onclick: () => rate(n === r.rating ? 0 : n)
    })
    star.innerHTML = ICONS.star
    stars.append(star)
  }
  stars.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) {
      return
    }
    const at = Number((e.target as HTMLElement).dataset?.stars ?? (r.rating || 1))
    const next =
      e.key === 'ArrowRight' || e.key === 'ArrowUp'
        ? Math.min(5, at + 1)
        : e.key === 'ArrowLeft' || e.key === 'ArrowDown'
          ? Math.max(1, at - 1)
          : e.key === 'Home'
            ? 1
            : e.key === 'End'
              ? 5
              : /^[0-5]$/.test(e.key)
                ? Number(e.key)
                : e.key === 'Delete' || e.key === 'Backspace'
                  ? 0
                  : null
    if (next === null) {
      return
    }
    e.preventDefault()
    e.stopPropagation()
    if (next !== r.rating) {
      rate(next)
    }
  })
  box.append(fav, stars)
  if (r.rating) {
    // Shown while the pointer or focus is on the marks; always reachable with Tab.
    const clear = h('button', { type: 'button', class: 'rc-mark rc-mark-clear', 'aria-label': 'Clear rating', title: 'Clear rating', 'data-key': 'mark:clear', onclick: () => rate(0) })
    clear.innerHTML = ICONS.remove
    box.append(clear)
  }
  return box
}

function header(r: Recipe, view: View, model: Model, redraw: () => void): HTMLElement {
  const editing = view.mode === 'edit'
  const head = h('header', { class: 'rc-head' })
  const commit = (field: Exclude<RecipeEdit & { kind: 'meta' }, { field: 'tags' }>['field']) => (value: string) =>
    model.apply({ kind: 'meta', field, value } as RecipeEdit)
  if (editing) {
    head.append(
      h('div', { class: 'rc-title-line editing' }, field({ key: 'meta:title', value: r.title, onCommit: commit('title'), placeholder: 'Recipe title', className: 'rc-title bare', label: 'Title' }), marks(r, model)),
      field({ key: 'meta:description', value: r.description, onCommit: commit('description'), multiline: true, placeholder: 'Description', className: 'rc-desc bare', label: 'Description' })
    )
  } else {
    head.append(h('div', { class: 'rc-title-line' }, h('h1', { class: 'rc-title' }, r.title || 'Untitled recipe'), marks(r, model)))
    if (r.description) {
      head.append(h('p', { class: 'rc-desc' }, r.description))
    }
    if (r.author || r.source || r.sourceUrl) {
      const src = h('p', { class: 'rc-source' })
      if (r.author) {
        src.append(`By ${r.author}`)
      }
      if (r.source || r.sourceUrl) {
        src.append(r.author ? ' · Source: ' : 'Source: ')
        if (r.sourceUrl) {
          src.append(h('a', { href: r.sourceUrl, onclick: openLink(r.sourceUrl), title: r.sourceUrl }, r.source || r.sourceUrl.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')))
        } else {
          src.append(r.source)
        }
      }
      head.append(src)
    }
    if (r.tags.length) {
      head.append(h('div', { class: 'rc-tags' }, ...r.tags.map((t) => h('span', { class: 'rc-tag' }, t))))
    }
  }

  const chips: [string, keyof Recipe & ('servings' | 'prepTime' | 'cookTime' | 'totalTime'), string][] = [
    ['Yield', 'servings', 'Add'],
    ['Prep', 'prepTime', 'Add'],
    ['Cook', 'cookTime', 'Add'],
    ['Total', 'totalTime', 'Add']
  ]
  const meta = h('div', { class: editing ? 'rc-meta editing' : 'rc-meta' })
  const timesHint = editing && model.features?.times === 'duration' ? 'meta-times-hint' : undefined
  for (const [label, key, placeholder] of chips) {
    const value = r[key]
    if (editing) {
      const describedBy = key === 'servings' ? undefined : timesHint
      meta.append(h('div', { class: 'rc-chip' }, h('b', {}, label), field({ key: `meta:${key}`, value, onCommit: commit(key), placeholder, label, className: 'bare', describedBy })))
    } else if (value) {
      meta.append(h('div', { class: 'rc-chip' }, h('b', {}, label), h('span', {}, key === 'servings' ? yieldText(value, view.factor, view.units) : value)))
    }
  }
  if (meta.childNodes.length) {
    head.append(meta)
  }
  if (timesHint) {
    head.append(h('p', { class: 'rc-hint rc-field-hint', id: timesHint }, 'Type times as minutes (90), 1h30m or 1 hour 30 min.'))
  }

  if (editing) {
    const details = h('div', { class: 'rc-details' })
    const row = (label: string, key: 'author' | 'source' | 'sourceUrl', placeholder: string) => {
      const input = field({ key: `meta:${key}`, value: r[key], onCommit: commit(key), placeholder, label })
      input.id = `meta-${key}`
      details.append(h('label', { for: input.id }, label), input)
    }
    row('Author', 'author', 'Who wrote it')
    row('Source', 'source', 'Where it’s from')
    row('Source link', 'sourceUrl', 'Link to the original')
    const tags = field({
      key: 'meta:tags',
      value: r.tags.join(', '),
      onCommit: (v) => model.apply({ kind: 'meta', field: 'tags', value: v.split(',').map((s) => s.trim()).filter(Boolean) }),
      placeholder: 'Add tags',
      label: 'Tags',
      describedBy: 'meta-tags-hint'
    })
    tags.id = 'meta-tags'
    details.append(h('label', { for: 'meta-tags' }, 'Tags'), tags, h('span'), h('p', { class: 'rc-hint rc-field-hint', id: 'meta-tags-hint' }, 'Separate tags with commas.'))
    head.append(details)
  } else if (hasBody(r)) {
    head.append(controls(r, view, redraw))
  }
  return head
}

/** The chat skill's Scale and Units dropdowns, and Servings when the yield counts people; view state only. */
function controls(r: Recipe, view: View, redraw: () => void): HTMLElement {
  const box = h('div', { class: 'rc-controls' })
  box.append(
    selectGroup('Scale', 'cook:scale', scaleOptions(view.factor), view.factor, (factor) => {
      view.factor = factor
      redraw()
    })
  )
  const people = servingsCount(r.servings)
  if (people) {
    box.append(servingsField(people, view, redraw))
  }
  const text = recipeText(r)
  if (hasConvertible(text)) {
    box.append(
      selectGroup('Units', 'cook:units', UNIT_OPTIONS, view.units, (units) => {
        view.units = units
        view.unitsChoice = units
        view.unitsChosen = true
        saveUnits(frameStorage(), units)
        redraw()
      })
    )
    // Cups, tablespoons and pints differ by region: say whose the card reads, and let the reader change it.
    if (usesRegionalUnits(text)) {
      const hint = regionHint(r, viewSettings.measures)
      const why = hint.from === 'assumed' ? ' (assumed)' : hint.from === 'setting' ? ' (your default)' : ''
      const options = REGION_OPTIONS.map(([value, label]): [Region, string] => [value, value === hint.region ? label + why : label])
      box.append(
        selectGroup('Measures', 'cook:measures', options, regionOf(r, view), (region) => {
          view.region = { key: recipeKeyOf(r, view), region }
          redraw()
        })
      )
    }
  }
  return box
}

function recipeKeyOf(r: Recipe, view: View): string {
  return `${view.index}:${r.title}`
}

/** The region the card reads this recipe's measures in: the reader's choice, else the recipe's hint. */
function regionOf(r: Recipe, view: View): Region {
  return view.region?.key === recipeKeyOf(r, view) ? view.region.region : regionHint(r, viewSettings.measures).region
}

/** The line under the ingredients saying whose measures these are, when they change what's shown; else null. */
function measuresNote(r: Recipe, view: View): string | null {
  if ((view.units === 'orig' && view.factor === 1) || !usesRegionalUnits(recipeText(r))) {
    return null
  }
  return regionNote(regionOf(r, view), regionHint(r, viewSettings.measures))
}

/** The Scale choices, with the factor Servings set when it isn't one of them (`1¾×`). */
function scaleOptions(factor: number): [number, string][] {
  if (SCALE_OPTIONS.some(([value]) => value === factor)) {
    return SCALE_OPTIONS
  }
  const label = `${formatNumber(factor)}×`
  return [...SCALE_OPTIONS, [factor, label] as [number, string]].sort((a, b) => a[0] - b[0])
}

/** Servings: type how many to cook for and Scale follows (6 for a recipe that serves 4 is 1½×). */
function servingsField(people: number, view: View, redraw: () => void): HTMLElement {
  const id = 'rc-cook-servings'
  const input = h('input', {
    id,
    class: 'rc-input rc-servings',
    type: 'number',
    min: '1',
    max: '999',
    step: '1',
    inputmode: 'numeric',
    value: String(Math.max(1, Math.round(people * view.factor)))
  }) as HTMLInputElement
  input.dataset.key = 'cook:servings'
  const apply = () => {
    const n = Math.round(Number(input.value))
    if (Number.isFinite(n) && n >= 1 && n <= 999) {
      const factor = n / people
      if (Math.abs(factor - view.factor) > 1e-9) {
        view.factor = factor
        if (document.activeElement !== input) {
          // Left for another control: drawn once focus has landed there (holdRedraws).
          holdRedraws()
        }
        redraw()
      }
    } else {
      input.value = String(Math.max(1, Math.round(people * view.factor)))
    }
  }
  input.addEventListener('change', apply)
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      apply()
    }
  })
  return h('div', { class: 'rc-group' }, h('label', { for: id }, 'Servings'), input)
}

/** The chat skill's `selectGroup`: a label and a pill-shaped dropdown. */
function selectGroup<T>(label: string, key: string, options: [T, string][], current: T, onPick: (value: T) => void): HTMLElement {
  const id = `rc-${key.replace(/\W/g, '-')}`
  const select = h('select', { id, class: 'rc-select' })
  select.dataset.key = key
  options.forEach(([value, text], i) => {
    const option = h('option', { value: String(i) }, text)
    option.selected = value === current
    select.append(option)
  })
  select.addEventListener('change', () => onPick(options[Number(select.value)][0]))
  return h('div', { class: 'rc-group' }, h('label', { for: id }, label), select)
}

/** Everything the Units dropdown could change, to decide whether to show it. */
function recipeText(r: Recipe): string {
  const ingredients = r.ingredientSections.flatMap((s) => s.items.map((i) => `${i.quantity} ${i.unit} ${i.name} ${i.note}`))
  const steps = r.stepSections.flatMap((s) => s.steps.map((st) => st.tokens.map((t) => (t.kind === 'text' ? t.text : '')).join(' ')))
  return [...ingredients, ...steps, ...r.notes.map((n) => n.text), r.servings].join('\n')
}

function ingredientLine(item: Ingredient, view: View): HTMLElement {
  const t = h('span', { class: 'rc-txt' })
  const shown = ingredientView(item, view.factor, view.units)
  const amount = shown.amount
  if (amount.text) {
    t.append(h('span', { class: 'rc-qty', title: amount.exact ? `Exactly ${amount.exact}` : undefined }, amount.text), ' ')
  }
  t.append(referenceNode(shown.name, item.reference))
  if (shown.note) {
    t.append(h('span', { class: 'rc-ing-note' }, `, ${shown.note}`))
  }
  if (item.optional) {
    t.append(' ', h('span', { class: 'rc-opt' }, '(optional)'))
  }
  return t
}

function ingredientsColumn(r: Recipe, view: View, model: Model, redraw: () => void, recipeKey: string): HTMLElement {
  const col = h('section', { class: 'rc-col rc-ing' }, h('h2', {}, 'Ingredients'))
  const editing = view.mode === 'edit' && model.features
  if (!editing) {
    const sections = r.ingredientSections.filter((s) => s.items.length)
    if (!sections.length) {
      col.append(h('p', { class: 'rc-empty' }, 'No ingredients listed.'))
    }
    for (const section of sections) {
      if (section.title) {
        col.append(h('h3', {}, section.title))
      }
      col.append(
        h('ul', {}, ...section.items.map((item) =>
          checkItem(view, ingredientKey(recipeKey, section.title, item.name), (label) => label.append(ingredientLine(item, view)))
        ))
      )
    }
    const hint = scaleHint(r, view.factor)
    if (hint) {
      col.append(h('p', { class: 'rc-foot' }, hint))
    }
    if (view.units === 'metric') {
      col.append(h('p', { class: 'rc-foot' }, metricFootnote(weighedNames(sections.flatMap((s) => s.items), view.factor))))
    }
    const measures = measuresNote(r, view)
    if (measures) {
      col.append(h('p', { class: 'rc-foot' }, measures))
    }
    if (r.cookware.length) {
      col.append(
        h('div', { class: 'rc-cookware' }, h('h2', {}, 'Cookware'),
          h('ul', {}, ...r.cookware.map((name) => checkItem(view, ingredientKey(recipeKey, '#cookware', name), (label) => label.append(h('span', { class: 'rc-txt' }, name))))))
      )
    }
    return col
  }
  const features = model.features as EditFeatures
  for (const section of r.ingredientSections) {
    if (isSpareSection(section, section.items.length, r.ingredientSections.length)) {
      continue
    }
    if (section.title) {
      col.append(h('h3', {}, section.title))
    }
    const list = h('ul')
    section.items.forEach((item, i) => {
      const row = h('div', { class: 'rc-ing-row' })
      const value = (): IngredientValue => ({
        quantity: (row.querySelector('[data-part=quantity]') as HTMLInputElement).value,
        unit: (row.querySelector('[data-part=unit]') as HTMLInputElement).value,
        name: (row.querySelector('[data-part=name]') as HTMLInputElement).value,
        note: (row.querySelector('[data-part=note]') as HTMLInputElement).value
      })
      const commit = () => model.apply({ kind: 'ingredient.update', id: item.id, value: value() })
      const part = (name: keyof IngredientValue, placeholder: string, extra: Partial<FieldOptions> = {}) => {
        // A recipe reference's name field holds its path, so a rename can't drop the link.
        const f = field({ key: `${item.id}:${name}`, value: name === 'name' ? editableName(item) : item[name], onCommit: commit, placeholder, label: `${item.name} ${name}`, ...extra })
        f.dataset.part = name
        return f
      }
      const locked = !item.quantityEditable
      const lockedHint = locked ? 'This amount is spread over several steps; change it in the steps.' : undefined
      const tools = h('span', { class: 'rc-tools' })
      if (features.reorderIngredients) {
        tools.append(
          iconButton('up', `Move ${item.name} up`, () => model.apply({ kind: 'ingredient.move', id: item.id, offset: -1 }), { disabled: i === 0 }),
          iconButton('down', `Move ${item.name} down`, () => model.apply({ kind: 'ingredient.move', id: item.id, offset: 1 }), { disabled: i === section.items.length - 1 })
        )
      }
      tools.append(iconButton('remove', `Remove ${item.name}`, () => model.apply({ kind: 'ingredient.remove', id: item.id }), { danger: true }))
      // The name gets its own line so it never truncates in the narrow column.
      const nameField = part('name', 'ingredient', { className: 'rc-part-name' })
      if (features.stepMarkup === 'cooklang') {
        withRecipePaths(nameField as HTMLInputElement)
      }
      row.append(
        nameField,
        part('quantity', 'qty', { disabled: locked, title: lockedHint, className: 'rc-part-qty' }),
        part('unit', 'unit', { disabled: locked, title: lockedHint, className: 'rc-part-unit' }),
        part('note', 'note', { className: 'rc-part-note' }),
        tools
      )
      list.append(h('li', {}, row))
    })
    col.append(list, addIngredientForm(r, section.id, features, model))
  }
  if (features.ingredientsInSteps) {
    col.append(h('p', { class: 'rc-hint' }, 'In Cooklang the ingredient list comes from the steps: its order follows them, and removing one keeps its words in the step.'))
  }
  return col
}

function addIngredientForm(r: Recipe, sectionId: string, features: EditFeatures, model: Model): HTMLElement {
  const form = h('div', { class: 'rc-add' })
  const input = (part: keyof IngredientValue, placeholder: string) => {
    const el = h('input', { type: 'text', class: 'rc-field', placeholder, 'aria-label': `New ingredient ${part}` })
    el.dataset.key = `add:${sectionId}:${part}`
    el.dataset.part = part
    el.addEventListener('keydown', (e) => {
      if ((e as KeyboardEvent).key === 'Enter') {
        e.preventDefault()
        submit()
      }
    })
    return el
  }
  const name = input('name', 'Add an ingredient…')
  if (features.stepMarkup === 'cooklang') {
    withRecipePaths(name)
  }
  const row = h('div', { class: 'rc-edit-row' }, input('quantity', 'qty'), input('unit', 'unit'), name)
  const note = input('note', 'note')
  note.classList.add('rc-note-field')
  row.append(h('span'), h('span'), note)
  form.append(row)
  let stepSelect: HTMLSelectElement | null = null
  const foot = h('div', { class: 'rc-add-foot' })
  if (features.ingredientsInSteps) {
    const section = r.stepSections.find((s) => s.id === sectionId)
    const numbers = new Map(allSteps(r).map((s, i) => [s.id, i + 1]))
    stepSelect = h('select', { class: 'rc-select', 'aria-label': 'Step that uses it' })
    stepSelect.dataset.key = `add:${sectionId}:step`
    for (const step of section?.steps ?? []) {
      stepSelect.append(h('option', { value: step.id }, `Step ${numbers.get(step.id)}: ${plainStep(step).slice(0, 32)}…`))
    }
    stepSelect.append(h('option', { value: '' }, 'A new step'))
    stepSelect.value = section?.steps.at(-1)?.id ?? ''
    foot.append(h('span', {}, 'Used in'), stepSelect)
  }
  const submit = () => {
    const get = (part: string) => (form.querySelector(`[data-part=${part}]`) as HTMLInputElement).value
    const value: IngredientValue = { quantity: get('quantity'), unit: get('unit'), name: get('name'), note: get('note') }
    if (!value.name.trim()) {
      ;(form.querySelector('[data-part=name]') as HTMLInputElement).focus()
      return
    }
    pendingFocus = `add:${sectionId}:quantity`
    model.apply({ kind: 'ingredient.add', sectionId, value, stepId: stepSelect?.value || undefined })
  }
  foot.append(h('span', { class: 'rc-spacer' }), h('button', { type: 'button', class: 'rc-btn', onclick: submit }, 'Add ingredient'))
  form.append(foot)
  return form
}

/** The untitled, empty part before the first section header, when titled sections follow. */
function isSpareSection(section: { id: string; title: string }, size: number, count: number): boolean {
  return !section.title && size === 0 && count > 1
}

function plainStep(step: Step): string {
  return step.tokens.map((t) => (t.kind === 'text' ? t.text : t.kind === 'timer' ? [t.quantity, t.unit].join(' ') : t.name)).join('').replace(/\s+/g, ' ').trim()
}

function stepsColumn(r: Recipe, view: View, model: Model, redraw: () => void, recipeKey: string): HTMLElement {
  const col = h('section', { class: 'rc-col rc-steps' }, h('h2', {}, 'Directions'))
  const editing = view.mode === 'edit' && model.features
  let n = 0
  if (!editing) {
    const sections = r.stepSections.filter((s) => s.steps.length)
    if (!sections.length) {
      col.append(h('p', { class: 'rc-empty' }, 'No directions listed.'))
    }
    for (const section of sections) {
      if (section.title) {
        col.append(h('h3', {}, section.title))
      }
      col.append(
        h('ol', {}, ...section.steps.map((step) => {
          n += 1
          const number = n
          return checkItem(view, stepKey(recipeKey, number, step), (label) => {
            label.append(h('span', { class: 'rc-num' }, String(number)), h('span', { class: 'rc-txt' }, ...stepNodes(step.tokens, { units: view.units, factor: view.factor, timers, number, recipe: r.title, cook: false })))
          })
        }))
      )
    }
    // One muted line, only when the file has markup problems; Edit is where they show.
    if (view.mode === 'read' && model.issues.length) {
      const editable = !!model.features && !model.readOnly
      col.append(h('p', { class: 'rc-foot rc-problems-line' },
        problemCount(model.issues.length),
        editable ? ' · ' : null,
        editable ? h('button', { type: 'button', class: 'rc-text-btn', onclick: () => {
          view.mode = 'edit'
          redraw()
        } }, 'Edit') : null))
    }
    return col
  }
  const features = model.features as EditFeatures
  const mono = features.stepMarkup === 'cooklang'
  // One syntax hint for every step field, beside the heading rather than inside a field.
  const syntaxHint = mono ? 'rc-syntax-hint' : undefined
  if (syntaxHint) {
    const heading = col.firstChild as HTMLElement
    col.replaceChildren(
      h('div', { class: 'rc-col-head' },
        heading,
        h('p', { class: 'rc-syntax', id: syntaxHint },
          h('code', {}, '@ingredient{qty%unit}'), ' · ', h('code', {}, '#cookware{}'), ' · ', h('code', {}, '~{time%unit}')))
    )
  }
  const all = allSteps(r)
  // Cooklang steps colour their markup and complete names as you type (editor/markup-field.ts).
  const fixable = (kind: IssueKind) => model.issues.filter((i) => i.kind === kind && i.fix).length
  const markup = (el: HTMLInputElement | HTMLTextAreaElement, step?: Step): HTMLElement =>
    mono && el instanceof HTMLTextAreaElement
      ? markupField(el, { others: () => all.filter((s) => s !== step).map((s) => s.source), fixableInFile: fixable, fixAll: (kind) => fixAll(model, kind) })
      : el
  r.stepSections.forEach((section) => {
    if (isSpareSection(section, section.steps.length, r.stepSections.length)) {
      return
    }
    if (features.sections && (section.title || r.stepSections.length > 1)) {
      col.append(field({ key: `${section.id}:title`, value: section.title, onCommit: (title) => model.apply({ kind: 'section.rename', id: section.id, title }), placeholder: 'Section name', className: 'rc-section-title bare', label: 'Section name' }))
    } else if (section.title) {
      col.append(h('h3', {}, section.title))
    }
    const list = h('ol')
    for (const step of section.steps) {
      n += 1
      const index = all.indexOf(step)
      const sameSection = (other: Step | undefined) => !!other && section.steps.includes(other)
      list.append(
        h('li', {},
          h('div', { class: 'rc-step-edit' },
            h('span', { class: 'rc-num' }, String(n)),
            markup(field({ key: `${step.id}:source`, value: step.source, onCommit: (source) => model.apply({ kind: 'step.update', id: step.id, source }), multiline: true, className: mono ? 'rc-mono' : '', label: `Step ${n}`, describedBy: syntaxHint }), step),
            h('span', { class: 'rc-tools' },
              iconButton('up', `Move step ${n} up`, () => model.apply({ kind: 'step.move', id: step.id, offset: -1 }), { disabled: !sameSection(all[index - 1]) }),
              iconButton('down', `Move step ${n} down`, () => model.apply({ kind: 'step.move', id: step.id, offset: 1 }), { disabled: !sameSection(all[index + 1]) }),
              iconButton('remove', `Remove step ${n}`, () => model.apply({ kind: 'step.remove', id: step.id }), { danger: true }))))
      )
    }
    col.append(list)
    const add = field({ key: `${section.id}:add-step`, value: '', onCommit: () => undefined, multiline: true, placeholder: 'Add a step…', className: mono ? 'rc-mono' : '', label: 'New step', describedBy: syntaxHint })
    const submit = () => {
      if (add.value.trim()) {
        pendingFocus = `${section.id}:add-step`
        model.apply({ kind: 'step.add', sectionId: section.id, source: add.value })
      }
    }
    add.addEventListener('keydown', (e) => {
      const k = e as KeyboardEvent
      if (k.key === 'Enter' && (k.metaKey || k.ctrlKey)) {
        e.preventDefault()
        submit()
      }
    })
    add.title = '⌘/Ctrl+Enter adds it'
    col.append(h('div', { class: 'rc-add rc-add-inline' }, markup(add), h('button', { type: 'button', class: 'rc-btn', onclick: submit }, 'Add step')))
  })
  if (features.sections) {
    col.append(addSectionForm(r, model))
  }
  const problems = problemList(model)
  if (problems) {
    col.append(problems)
  }
  return col
}

/** Fixes every markup problem of one kind in the file, after committing the field being typed in. */
function fixAll(model: Model, kind: IssueKind): void {
  commitActiveField()
  model.apply({ kind: 'markup.fix', issue: kind })
}

function problemCount(n: number): string {
  return `${n} markup ${n === 1 ? 'problem' : 'problems'}`
}

/**
 * Edit: the file's markup problems by kind, closed until opened, with Fix all for the kinds that
 * have fixes. It also lists problems outside the step fields (metadata, comments, notes).
 */
function problemList(model: Model): HTMLElement | null {
  if (!model.issues.length) {
    return null
  }
  const kinds = new Map<IssueKind, MarkupIssue[]>()
  for (const issue of model.issues) {
    kinds.set(issue.kind, [...(kinds.get(issue.kind) ?? []), issue])
  }
  const rows = [...kinds].map(([kind, issues]) => {
    const fixes = issues.filter((i) => i.fix).length
    let button: HTMLElement = h('span')
    if (fixes) {
      button = h('button', { type: 'button', class: 'rc-btn ghost tiny', onclick: () => fixAll(model, kind) }, fixes === 1 ? 'Fix' : `Fix all ${fixes}`)
      // The field being typed in commits in fixAll, not on blur: a blur redraws the card under the pointer.
      button.addEventListener('mousedown', (e) => e.preventDefault())
    }
    return h('li', { class: 'rc-problems-row' },
      h('span', { class: 'rc-problems-kind', title: issues[0].message }, ISSUE_TITLES[kind]),
      h('span', { class: 'rc-problems-n' }, String(issues.length)),
      button)
  })
  const list = h('details', { class: 'rc-problems' }, h('summary', {}, problemCount(model.issues.length)), h('ul', {}, ...rows))
  list.open = problemsOpen
  list.addEventListener('toggle', () => {
    problemsOpen = list.open
  })
  return list
}

/** Edit's problem list stays open across redraws (every edit redraws) once opened. */
let problemsOpen = false

/** A name field and a button, so a new section starts with the name typed rather than a stand-in. */
function addSectionForm(r: Recipe, model: Model): HTMLElement {
  const name = h('input', { type: 'text', class: 'rc-field', placeholder: 'Add a section…', 'aria-label': 'New section name' })
  name.dataset.key = 'section:add'
  const submit = () => {
    if (!name.value.trim()) {
      name.focus()
      return
    }
    pendingFocus = `section:${r.stepSections.length}:add-step`
    model.apply({ kind: 'section.add', title: name.value })
  }
  name.addEventListener('keydown', (e) => {
    const k = e as KeyboardEvent
    if (k.key === 'Enter') {
      e.preventDefault()
      submit()
    } else if (k.key === 'Escape') {
      name.value = ''
      name.blur()
    }
  })
  return h('div', { class: 'rc-add rc-add-inline rc-section-add' }, name, h('button', { type: 'button', class: 'rc-btn', onclick: submit }, 'Add section'))
}

function notesSection(r: Recipe, view: View, model: Model): HTMLElement | null {
  const editing = view.mode === 'edit' && model.features?.notes
  if (!editing) {
    if (!r.notes.length) {
      return null
    }
    return h('section', { class: 'rc-notes' }, h('h2', {}, 'Notes'), ...r.notes.map((note) => h('p', {}, ...noteNodes(prose(note.text, view.units)))))
  }
  const section = h('section', { class: 'rc-notes' }, h('h2', {}, 'Notes'))
  for (const note of r.notes) {
    section.append(
      h('div', { class: 'rc-note-edit' },
        field({ key: `${note.id}:text`, value: note.text, onCommit: (text) => model.apply({ kind: 'note.update', id: note.id, text }), multiline: true, label: 'Note' }),
        iconButton('remove', 'Remove note', () => model.apply({ kind: 'note.remove', id: note.id }), { danger: true }))
    )
  }
  const add = field({ key: 'note:add', value: '', onCommit: () => undefined, multiline: true, placeholder: 'Add a note…', label: 'New note' })
  const submit = () => {
    if (add.value.trim()) {
      pendingFocus = 'note:add'
      model.apply({ kind: 'note.add', text: add.value })
    }
  }
  section.append(h('div', { class: 'rc-add' }, add, h('div', { class: 'rc-add-foot' }, h('span', { class: 'rc-spacer' }), h('button', { type: 'button', class: 'rc-btn', onclick: submit }, 'Add note'))))
  return section
}

/** `**strong**`, `*emphasis*` and `[links](https://…)` in notes, as Cooklang notes allow. */
function noteNodes(text: string): Node[] {
  return noteParts(text).map((part) => {
    switch (part.kind) {
      case 'strong':
        return h('strong', {}, part.text)
      case 'em':
        return h('em', {}, part.text)
      case 'link':
        return h('a', { href: part.href, onclick: openLink(part.href) }, part.text)
      default:
        return document.createTextNode(part.text)
    }
  })
}

/** Ingredients or steps to show. Without either, the Recipe view and Cook mode show `emptyBody` instead of empty lists. */
function hasBody(r: Recipe): boolean {
  return r.ingredientSections.some((s) => s.items.length > 0) || r.stepSections.some((s) => s.steps.length > 0)
}

/** A new or emptied recipe: one quiet line, and the way to Edit when the file can be edited. */
function emptyBody(text: string, view: View, model: Model, redraw: () => void): HTMLElement {
  const box = h('div', { class: 'rc-blank' }, h('p', { class: 'rc-empty' }, text))
  if (model.features && !model.readOnly) {
    box.append(h('button', {
      type: 'button',
      class: 'rc-btn',
      onclick: () => {
        view.mode = 'edit'
        redraw()
      }
    }, 'Edit recipe'))
  }
  return box
}

function card(r: Recipe, view: View, model: Model, redraw: () => void, recipeKey: string): HTMLElement {
  const article = h('article', { class: 'rc-card' })
  if (r.image.startsWith('data:image/')) {
    article.append(h('img', { class: 'rc-photo', src: r.image, alt: r.title }))
  }
  article.append(
    header(r, view, model, redraw),
    view.mode === 'edit' || hasBody(r)
      ? h('div', { class: 'rc-body' }, ingredientsColumn(r, view, model, redraw, recipeKey), stepsColumn(r, view, model, redraw, recipeKey))
      : emptyBody('No ingredients or steps yet.', view, model, redraw)
  )
  const notes = notesSection(r, view, model)
  if (notes) {
    article.append(notes)
  }
  return article
}

/** The Recipe view set as a cookbook page: same lists and ticks, a printed page's type. */
function cookbook(r: Recipe, view: View, model: Model, redraw: () => void, recipeKey: string): HTMLElement {
  const article = h('article', { class: 'rc-card rc-book' })
  if (r.image.startsWith('data:image/')) {
    article.append(h('img', { class: 'rc-photo', src: r.image, alt: r.title }))
  }
  const head = h('header', { class: 'bk-head' })
  const top = kicker(r)
  if (top) {
    head.append(h('p', { class: 'bk-kicker' }, top))
  }
  head.append(h('h1', { class: 'bk-title' }, r.title || 'Untitled recipe'))
  if (r.description) {
    head.append(h('p', { class: 'bk-desc' }, r.description))
  }
  const by = credit(r)
  if (by) {
    const line = h('p', { class: 'bk-credit' })
    if (r.sourceUrl) {
      line.append(h('a', { href: r.sourceUrl, onclick: openLink(r.sourceUrl), title: r.sourceUrl }, by))
    } else {
      line.append(by)
    }
    head.append(line)
  }
  head.append(h('div', { class: 'bk-rule', 'aria-hidden': 'true' }, '❦'))
  const meta = metaLine(r, yieldText(r.servings, view.factor, view.units))
  const marked = marks(r, model)
  if (meta.length || marked) {
    head.append(h('div', { class: 'bk-meta' }, ...meta.map((m) => h('span', {}, m)), marked))
  }
  if (!hasBody(r)) {
    article.append(head, emptyBody('No ingredients or steps yet.', view, model, redraw))
    const notes = notesSection(r, view, model)
    if (notes) {
      notes.querySelector('h2')?.replaceChildren('Cook’s notes')
      article.append(notes)
    }
    return article
  }
  head.append(controls(r, view, redraw))
  article.append(
    head,
    h('div', { class: 'rc-body bk-body' }, ingredientsColumn(r, view, model, redraw, recipeKey), stepsColumn(r, view, model, redraw, recipeKey))
  )
  for (const heading of Array.from(article.querySelectorAll('h3'))) {
    heading.textContent = bookHeading(heading.textContent ?? '')
  }
  // The first step drawn opens with an initial, when its first word takes one.
  const firstStep = r.stepSections.find((s) => s.steps.length)?.steps[0]
  const firstText = article.querySelector<HTMLElement>('.rc-steps ol .rc-txt')
  const initial = firstStep && capInitial(stepParts(firstStep.tokens, view.units))
  if (firstText && initial) {
    markDropCap(firstText, initial)
  }
  const notes = notesSection(r, view, model)
  if (notes) {
    notes.querySelector('h2')?.replaceChildren('Cook’s notes')
    article.append(notes)
  }
  return article
}

function selectRecipe(view: View, index: number) {
  if (index !== view.index) {
    view.index = index
    view.factor = 1
    view.step = -1
  }
}

/** The archive's recipes, with search (title, category, ingredients, text) and a category filter. */
function recipeList(file: RecipeFile, view: View, redraw: () => void): HTMLElement {
  const total = file.recipes.length
  const results = filterRecipes(file.recipes, view.filter, view.category)
  const nav = h('nav', { class: 'rc-list', 'aria-label': 'Recipes in this archive' })
  const filtered = view.filter.trim() || view.category
  nav.append(h('h2', {}, filtered ? `${results.length} of ${total} recipes` : `${total} recipes`))
  if (total > 5) {
    const search = h('input', { type: 'search', class: 'rc-input', placeholder: 'Search recipes, ingredients…', 'aria-label': 'Search recipes', value: view.filter })
    search.dataset.key = 'list:filter'
    search.addEventListener('input', () => {
      view.filter = search.value
      const next = filterRecipes(file.recipes, view.filter, view.category)
      if (next.length && !next.includes(view.index)) {
        selectRecipe(view, next[0])
      }
      redraw()
    })
    // Up and down walk the results without leaving the search box.
    search.addEventListener('keydown', (e) => {
      const key = (e as KeyboardEvent).key
      if ((key === 'ArrowDown' || key === 'ArrowUp') && results.length) {
        e.preventDefault()
        const at = results.indexOf(view.index)
        const to = key === 'ArrowDown' ? Math.min(results.length - 1, at + 1) : Math.max(0, at - 1)
        selectRecipe(view, results[at < 0 ? 0 : to])
        redraw()
      } else if (key === 'Escape' && view.filter) {
        view.filter = ''
        redraw()
      }
    })
    nav.append(search)
    const categories = categoriesOf(file.recipes)
    if (categories.length > 1) {
      const select = h('select', { class: 'rc-select', 'aria-label': 'Category' })
      select.dataset.key = 'list:category'
      select.append(h('option', { value: '' }, 'All categories'))
      for (const c of categories) {
        const option = h('option', { value: c.name }, `${c.name} (${c.count})`)
        option.selected = c.name === view.category
        select.append(option)
      }
      select.addEventListener('change', () => {
        view.category = select.value || null
        const next = filterRecipes(file.recipes, view.filter, view.category)
        if (next.length && !next.includes(view.index)) {
          selectRecipe(view, next[0])
        }
        redraw()
      })
      nav.append(select)
    }
  }
  const ul = h('ul')
  for (const i of results) {
    const recipe = file.recipes[i]
    ul.append(h('li', {}, h('button', {
      type: 'button',
      'aria-current': String(i === view.index),
      onclick: () => {
        selectRecipe(view, i)
        redraw()
        window.scrollTo(0, 0)
      }
    }, recipe.title || 'Untitled recipe', recipe.tags.length ? h('span', { class: 'rc-list-tags' }, recipe.tags.join(', ')) : null)))
  }
  if (!results.length) {
    ul.append(h('li', { class: 'rc-empty rc-list-empty' }, 'No recipes match.'))
  }
  nav.append(ul)
  return nav
}

// ---------------------------------------------------------------- drawing and focus

let pendingFocus: string | null = null

/**
 * Redraws held while focus moves out of a field that commits as it goes. Chromium takes focus off
 * the field first (the body is the active element during its change event), then focuses the
 * element the click or Tab was going to, but only if that element is still in the page; and it
 * clicks only an element still there from mousedown to mouseup. A redraw replaces every element,
 * so drawn in the middle of the move it left focus nowhere and a button unpressed. Held, the
 * browser puts focus and the caret where the click landed (its own hit test: wrapped lines,
 * proportional type), the button gets its click, and the redraw then carries focus and the caret
 * to the new elements by `data-key`, as any redraw does. The commit itself is not held: the
 * document has the typing at once.
 */
const held = { on: false, pointer: false, redraw: null as (() => void) | null }

function holdRedraws() {
  if (!held.on) {
    held.on = true
    if (!held.pointer) {
      // Tab, or a field left from code: focus has moved by the next task.
      setTimeout(releaseRedraws, 0)
    }
  }
}

function releaseRedraws() {
  const redraw = held.redraw
  held.on = false
  held.redraw = null
  redraw?.()
}

/** `redraw`, or nothing yet while redraws are held: the latest one asked for runs when they are released. */
function unlessHeld(redraw: () => void): () => void {
  return () => {
    if (held.on) {
      held.redraw = redraw
    } else {
      redraw()
    }
  }
}

/** Listens for the pointer going down and for what ends a press, which releases held redraws. */
function installRedrawHold() {
  held.on = false
  held.pointer = false
  held.redraw = null
  window.addEventListener('mousedown', () => {
    held.pointer = true
  }, true)
  // The click comes in the same task as mouseup: released after it. A dropdown's menu, a drag or
  // the frame losing focus may take the mouseup; then what they end with releases them.
  for (const type of ['mouseup', 'dragend', 'keydown', 'blur', 'change'] as const) {
    window.addEventListener(type, (e) => {
      // Not a field's blur or change: those are the move itself.
      if ((type === 'blur' && e.target !== window) || (type === 'change' && !(e.target instanceof HTMLSelectElement))) {
        return
      }
      held.pointer = false
      if (held.on) {
        setTimeout(releaseRedraws, 0)
      }
    }, true)
  }
}

/** Cook mode's step navigation, for the arrow keys; null outside cook mode. */
let cookNav: ((delta: number) => void) | null = null
/** Redraws whatever the editor shows; set once the document is open. */
let redrawAll: () => void = () => undefined
const chime = new Chime()
const alertChannels = frameChannels(chime)
const timers = new TimerBoard({
  onChange: () => redrawAll(),
  alerts: {
    arm: () => chime.arm(),
    finished: (t) => void sendAlert(t, alertChannels),
    silence: () => chime.silence(),
    idle: () => chime.rest()
  }
})
listenForPresses(window, chime, () => timers.timers.length > 0)
/** What the last Save as… carried over, until dismissed or the next save. */
let saveNotice: SaveNotice | null = null
/** A new recipe from + → New recipe: Orca names the file on its first save. */
let nameNotice: SaveNotice | null = null
/** After Print… or Save printable page…: where the page went, or why the dialog didn't open. */
let printNotice: SaveNotice | null = null

function cooking(recipe: Recipe, view: View, model: Model, redraw: () => void, recipeKey: string): HTMLElement {
  const steps = allSteps(recipe)
  if (!steps.length) {
    // Nothing to step through: no Get ready, progress dots or Next.
    return h('article', { class: view.style === 'book' ? 'rc-card ck rc-book ck-book' : 'rc-card ck' },
      h('header', { class: 'ck-head' }, h('h1', { class: 'rc-title' }, recipe.title || 'Untitled recipe')),
      emptyBody('No steps to cook yet.', view, model, redraw))
  }
  view.step = Math.max(-1, Math.min(view.step, steps.length))
  const goTo = (to: number) => {
    const target = Math.max(-1, Math.min(to, steps.length))
    // Moving on from a step ticks it off on the card too.
    for (let i = Math.max(0, view.step); i < target && i < steps.length; i++) {
      view.checked.add(stepKey(recipeKey, i + 1, steps[i]))
    }
    view.step = target
    redraw()
    window.scrollTo(0, 0)
  }
  cookNav = (delta) => goTo(view.step + delta)
  const notes = notesSection(recipe, { ...view, mode: 'read' }, model)
  if (notes && view.style === 'book') {
    notes.querySelector('h2')?.replaceChildren('Cook’s notes')
  }
  return cookView({
    recipe,
    step: view.step,
    factor: view.factor,
    units: view.units,
    style: view.style,
    timers,
    controls: controls(recipe, view, redraw),
    goTo,
    checkItem: (key, render) => checkItem(view, key, render),
    ingredientKey: (section, name) => ingredientKey(recipeKey, section, name),
    stepKey: (number, step) => stepKey(recipeKey, number, step),
    notes
  })
}

/** Draws the page with the showing recipe's measures in effect (src/region.ts). */
function draw(root: HTMLElement, model: Model, view: View, redraw: () => void) {
  const recipes = model.file?.recipes ?? []
  const showing = recipes[Math.min(view.index, recipes.length - 1)]
  withMeasures({ region: showing ? regionOf(showing, view) : 'us' }, () => drawPage(root, model, view, redraw))
  remember()
}

function drawPage(root: HTMLElement, model: Model, view: View, redraw: () => void) {
  // Keep focus, the caret and any half-typed text across a redraw.
  const active = document.activeElement as HTMLInputElement | HTMLTextAreaElement | null
  // The first draw that shows the recipe puts back where this tab was left (src/tab-memory.ts).
  const restore = carried && model.file?.recipes.length ? carried : null
  carried = restore ? null : carried
  const activeKey = pendingFocus ?? active?.dataset?.key ?? restore?.focus?.key ?? null
  const typed = !pendingFocus && active && 'value' in active && active.dataset?.key
    ? focusedText(active)
    : restore?.focus ? { value: null, start: restore.focus.start, end: restore.focus.end } : null
  const scroll = restore ? restore.scroll : window.scrollY
  pendingFocus = null

  const parts: Node[] = []
  const bar = h('div', { class: 'rc-bar' }, h('span', { class: 'rc-format' }, model.adapter.title))
  let converting: HTMLElement | null = null
  if (model.saveable && model.file?.recipes.length) {
    const index = Math.min(view.index, model.file.recipes.length - 1)
    const saved = (notice: SaveNotice | null) => {
      saveNotice = notice
      redraw()
    }
    bar.append(...saveControls(model.file, index, model.size, saved, redraw))
    converting = convertFormView(model.file.recipes[index], index, model.size, saved, redraw)
  }
  const editable = !!(model.features && !model.readOnly && model.file)
  if (view.mode === 'edit' && !editable) {
    view.mode = 'read'
  }
  const showing = model.file?.recipes[Math.min(view.index, model.file.recipes.length - 1)]
  // The remembered Units apply where the recipe has something to convert, so a hidden dropdown changes nothing.
  view.units = showing && hasConvertible(recipeText(showing)) ? view.unitsChoice : 'orig'
  if (view.mode === 'read' && showing && hasBody(showing)) {
    // Prints the recipe showing as the Cookbook page, in the Scale and Units on screen.
    bar.append(printControl(showing, { factor: view.factor, units: view.units, region: regionOf(showing, view), measuresNote: measuresNote(showing, view) ?? undefined }, (notice) => {
      printNotice = notice
      redraw()
    }))
  }
  if (model.file?.recipes.length) {
    const seg = h('div', { class: 'rc-seg', role: 'group', 'aria-label': 'Mode' })
    const modes = editable ? (['read', 'cook', 'edit'] as const) : (['read', 'cook'] as const)
    for (const mode of modes) {
      seg.append(h('button', {
        type: 'button',
        'aria-pressed': String(view.mode === mode),
        onclick: () => {
          view.mode = mode
          redraw()
        }
      }, mode === 'read' ? 'Recipe' : mode === 'cook' ? 'Cook' : 'Edit'))
    }
    bar.append(h('span', { class: 'rc-spacer' }))
    // Card or Cookbook, for the Recipe view and Cook mode alike.
    if (view.mode !== 'edit') {
      const styles = h('div', { class: 'rc-seg', role: 'group', 'aria-label': 'Page style' })
      for (const [style, label] of [['card', 'Card'], ['book', 'Cookbook']] as const) {
        styles.append(h('button', {
          type: 'button',
          'aria-pressed': String(view.style === style),
          onclick: () => {
            view.style = style
            view.styleChosen = true
            saveStyle(frameStorage(), style)
            redraw()
          }
        }, label))
      }
      bar.append(styles)
    }
    bar.append(seg)
  }
  parts.push(bar)
  if (converting) {
    parts.push(converting)
  }
  if (model.readOnly) {
    parts.push(h('div', { class: 'rc-notice', role: 'note' }, h('b', {}, 'Read-only. '), model.readOnly))
  }
  if (nameNotice) {
    parts.push(saveNoticeView(nameNotice, () => {
      nameNotice = null
      redraw()
    }))
  }
  if (saveNotice && model.saveable) {
    parts.push(saveNoticeView(saveNotice, () => {
      saveNotice = null
      redraw()
    }))
  }
  if (printNotice) {
    parts.push(saveNoticeView(printNotice, () => {
      printNotice = null
      redraw()
    }))
  }
  if (model.error) {
    parts.push(h('div', { class: 'rc-notice error', role: 'alert' }, h('b', {}, 'Can’t read this recipe. '), model.error, ' Switch to Source to fix the file; the card comes back once it reads again.'))
  } else if (model.loading) {
    parts.push(h('p', { class: 'rc-empty' }, 'Opening recipe…'))
  }
  for (const warning of model.file?.warnings ?? []) {
    parts.push(h('div', { class: 'rc-notice error', role: 'note' }, warning))
  }
  const strip = timers.render()
  if (strip) {
    parts.push(strip)
  }
  cookNav = null
  const file = model.file
  if (file && file.recipes.length) {
    view.index = Math.min(view.index, file.recipes.length - 1)
    const recipe = file.recipes[view.index]
    const recipeKey = file.recipes.length > 1 ? `${view.index}:${recipe.title}` : 'recipe'
    const body =
      view.mode === 'cook'
        ? cooking(recipe, view, model, redraw, recipeKey)
        : view.mode === 'read' && view.style === 'book'
          ? cookbook(recipe, view, model, redraw, recipeKey)
          : card(recipe, view, model, redraw, recipeKey)
    if (file.recipes.length > 1) {
      parts.push(h('div', { class: 'rc-shell' }, recipeList(file, view, redraw), body))
    } else {
      parts.push(body)
    }
  }
  root.classList.toggle('wide', (model.file?.recipes.length ?? 0) > 1)
  // The Cookbook page is centred at its reading width, with the bar and timers lined up on it.
  root.classList.toggle('book', !!file?.recipes.length && view.style === 'book' && view.mode !== 'edit')
  root.replaceChildren(...parts)
  if (restore) {
    putBackDrafts(root, restore.drafts)
  }
  window.scrollTo(0, scroll)

  if (activeKey) {
    const next = root.querySelector<HTMLInputElement | HTMLTextAreaElement>(`[data-key="${CSS.escape(activeKey)}"]`)
    if (next && !next.disabled) {
      next.focus({ preventScroll: true })
      if (typed && typed.value !== null && 'value' in next && typed.value !== next.value && next.tagName !== 'SELECT') {
        keepTyped(next, typed.value)
      }
      if (typed && typeof next.setSelectionRange === 'function' && next.type !== 'checkbox') {
        // The document's text replaced what the field showed (a fix, an undo): the caret follows the change.
        const moved = typed.value === null && typed.shown !== undefined && 'value' in next
          ? (at: number | null) => (at === null ? null : caretAfterChange(typed.shown as string, next.value, at))
          : (at: number | null) => at
        try {
          next.setSelectionRange(moved(typed.start), moved(typed.end))
        } catch {
          // Not a text control.
        }
      }
    }
  }
}

// ---------------------------------------------------------------- this tab's memory

/** This tab's entry in the frame's storage (src/tab-memory.ts); null until the document is in. */
let tabMemory: TabHandle | null = null
/** The view this frame shows, for saving it from event listeners. */
let shownView: View | null = null
/** Scroll, caret and drafts to put back on the first draw that shows the recipe. */
let carried: { scroll: number; focus: Caret | null; drafts: Draft[] } | null = null

function isTextControl(el: Element | null): el is HTMLInputElement | HTMLTextAreaElement {
  return el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && (el.type === 'text' || el.type === 'search'))
}

/** The caret in a text control the card drew, and every field holding text it hasn't sent. */
function fieldState(): { focus: Caret | null; drafts: Draft[] } {
  const active = document.activeElement
  const focus = isTextControl(active) && active.dataset.key ? { key: active.dataset.key, start: active.selectionStart, end: active.selectionEnd } : null
  const drafts: Draft[] = []
  for (const el of Array.from(document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('.rc-field[data-key]'))) {
    const original = drawnValues.get(el) ?? ''
    if (el.dataset.key && el.value !== original) {
      drafts.push({ key: el.dataset.key, value: el.value, original })
    }
  }
  return { focus, drafts }
}

/**
 * The focused field before a redraw: its text when that is a draft, to keep, or null when it shows
 * what the card drew, so the redraw shows the document's text (a fix, an undo, an agent's edit)
 * rather than putting the old text back to be committed over it.
 */
function focusedText(el: HTMLInputElement | HTMLTextAreaElement): { value: string | null; start: number | null; end: number | null; shown?: string } {
  const drawn = drawnValues.get(el)
  const draft = drawn === undefined || el.value !== drawn
  return { value: draft ? el.value : null, start: el.selectionStart, end: el.selectionEnd, shown: el.value }
}

/** Puts typed text back into the fields that still show what it was typed over. */
function putBackDrafts(root: HTMLElement, drafts: Draft[]) {
  for (const draft of drafts) {
    const el = root.querySelector<HTMLInputElement | HTMLTextAreaElement>(`.rc-field[data-key="${CSS.escape(draft.key)}"]`)
    if (el && !el.disabled && el.value === draft.original) {
      keepTyped(el, draft.value)
    }
  }
}

/**
 * Sets text the reader typed into a newly drawn field (a redraw, or a tab coming back) so it still
 * commits: the browser fires no change for a value set from code, so leaving the field or Enter
 * sends it here unless a change already did.
 */
function keepTyped(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  el.value = value
  if (!el.classList.contains('rc-field')) {
    return
  }
  let changed = false
  el.addEventListener('change', () => {
    changed = true
  })
  const commit = () => {
    if (!changed && el.isConnected && el.value !== (drawnValues.get(el) ?? '')) {
      el.dispatchEvent(new Event('change'))
    }
  }
  el.addEventListener('blur', commit, { once: true })
  if (el instanceof HTMLInputElement) {
    el.addEventListener('keydown', (e) => {
      if ((e as KeyboardEvent).key === 'Enter') {
        commit()
      }
    })
  }
}

function tabView(view: View, where: Pick<TabView, 'scroll' | 'focus' | 'drafts'>): TabView {
  return {
    mode: view.mode,
    style: view.style,
    styleChosen: view.styleChosen,
    styleSetting: view.styleSetting,
    factor: view.factor,
    units: view.unitsChoice,
    unitsChosen: view.unitsChosen,
    unitsSetting: view.unitsSetting,
    region: view.region,
    step: view.step,
    index: view.index,
    filter: view.filter,
    category: view.category,
    checked: [...view.checked],
    ...where
  }
}

/** Saves this tab's view: after every draw, and when the reader types, ticks, moves between fields, scrolls or leaves. */
function remember() {
  if (tabMemory && shownView) {
    tabMemory.save(tabView(shownView, carried ?? { scroll: window.scrollY, ...fieldState() }))
  }
}

/** The workspace Orca shows, so the same recipe in two worktrees keeps two states; '' when Orca doesn't say in time. */
function workspaceId(): Promise<string> {
  const host = globalThis.orca?.host
  if (!host) {
    return Promise.resolve('')
  }
  const asked = host.call('workspace.readContext').then((context) => context?.workspaceId ?? '', () => '')
  return Promise.race([asked, new Promise<string>((resolve) => setTimeout(() => resolve(''), 250))])
}

/** The plugin's settings for the card (src/view-settings.ts), as last read; today's behaviour until Orca answers. */
let viewSettings: ViewSettings = DEFAULT_VIEW_SETTINGS
let settingsAsked = 0
let settingsRead = 0

/** Reads the settings again and puts them into effect; a later read that answers first wins. */
function loadViewSettings(): Promise<void> {
  const settings = globalThis.orca?.settings
  if (!settings) {
    return Promise.resolve()
  }
  const mine = ++settingsAsked
  return settings.get().then((all) => {
    if (mine > settingsRead) {
      settingsRead = mine
      changeViewSettings(readViewSettings(all))
    }
  }, () => undefined)
}

/**
 * New settings, live: Cook mode's text size at once, Measures for recipes that don't say, and
 * Units and style in this tab when the reader never chose them here and their setting changed to a
 * fixed value (`settleView`). Nothing another tab does reaches here.
 */
function changeViewSettings(next: ViewSettings) {
  const before = viewSettings
  viewSettings = next
  document.documentElement.style.setProperty('--rc-cook-scale', String(COOK_TEXT_SCALE[next.cookText]))
  const moved = shownView ? settleView(shownView, next, true) : false
  if (moved || next.measures !== before.measures) {
    redrawAll()
  }
}

/**
 * Puts Default units and Default style into effect on `view` (`settleTab`): `current` when it holds
 * what this tab showed, false for a recipe not opened before. True when Units or style changed.
 */
function settleView(view: View, settings: ViewSettings, current: boolean): boolean {
  const storage = frameStorage()
  const tab = current ? { units: view.unitsChoice, unitsChosen: view.unitsChosen, unitsSetting: view.unitsSetting, style: view.style, styleChosen: view.styleChosen, styleSetting: view.styleSetting } : null
  const next = settleTab(tab, settings, { units: loadUnits(storage), style: loadStyle(storage) })
  const changed = next.units !== view.unitsChoice || next.style !== view.style
  Object.assign(view, { ...next, unitsChoice: next.units })
  return changed
}

/** Finds this tab's memory for the document and takes on its view, with the settings in effect; false for a recipe not seen before. */
async function openMemory(view: View, doc: Fingerprint, workspace: Promise<string>, settings: Promise<void>, flush: () => void): Promise<boolean> {
  const storage = frameStorage()
  const [where] = await Promise.all([workspace, settings])
  settleView(view, viewSettings, false)
  const defaults = tabView(view, { scroll: 0, focus: null, drafts: [] })
  let tab = openTab(storage, doc, where, defaults)
  if (tab.contested) {
    // Another frame holds this recipe's entry, or held it and went without a pagehide (Orca
    // removing it on a tab switch): ask, and take the entry over unless its holder answers.
    tab.release()
    const since = pingTabs(storage)
    await new Promise((resolve) => setTimeout(resolve, PING_WAIT_MS))
    tab = openTab(storage, doc, where, defaults, { aliveSince: since })
  }
  tabMemory = tab
  shownView = view
  const saved = tabMemory.restored
  if (saved) {
    Object.assign(view, { mode: saved.mode, style: saved.style, styleChosen: saved.styleChosen, styleSetting: saved.styleSetting, factor: saved.factor, units: saved.units, unitsChoice: saved.units, unitsChosen: saved.unitsChosen, unitsSetting: saved.unitsSetting, region: saved.region, step: saved.step, index: saved.index, filter: saved.filter, category: saved.category, checked: new Set(saved.checked) })
    settleView(view, viewSettings, true)
    carried = { scroll: saved.scroll, focus: saved.focus, drafts: saved.drafts }
  }
  document.addEventListener('input', remember)
  document.addEventListener('change', remember)
  document.addEventListener('focusin', remember)
  let scrollTimer: ReturnType<typeof setTimeout> | null = null
  window.addEventListener('scroll', () => {
    scrollTimer ??= setTimeout(() => {
      scrollTimer = null
      remember()
    }, 100)
  }, { passive: true })
  // Orca destroys the frame when another tab takes its place, with no warning a frame can count on;
  // the frame usually loses focus first (a click on the tab bar), so send edits and save then.
  const leave = () => {
    remember()
    flush()
  }
  window.addEventListener('blur', leave)
  // The lease on this tab's entry: renewed while shown, and at once when a starting frame asks.
  let beats: ReturnType<typeof setInterval> | null = null
  const beat = () => {
    tabMemory?.beat()
    beats ??= setInterval(() => tabMemory?.beat(), LEASE_BEAT_MS)
  }
  const pause = () => {
    if (beats) {
      clearInterval(beats)
      beats = null
    }
  }
  window.addEventListener('storage', (e) => {
    if (e.key === PING_KEY) {
      tabMemory?.beat()
    }
  })
  window.addEventListener('pagehide', () => {
    leave()
    pause()
    tabMemory?.release()
  })
  window.addEventListener('pageshow', (e) => {
    if (e.persisted && document.visibilityState === 'visible') {
      beat()
    }
  })
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      leave()
      pause()
    } else {
      beat()
    }
  })
  if (document.visibilityState === 'visible') {
    beats = setInterval(() => tabMemory?.beat(), LEASE_BEAT_MS)
  }
  return saved !== null
}

/**
 * Sends card edits to Orca at once instead of after the session's quarter second, so an edit made
 * just before switching tabs reaches Orca before the frame goes; a burst (a held key) goes at the
 * session's pace, under the frame's message limit.
 */
function sender(session: EditorSession<string>): () => void {
  let last = 0
  return () => {
    const now = Date.now()
    if (!session.readOnly && now - last >= 1000) {
      last = now
      session.flush().catch(() => undefined)
    }
  }
}

/** Commits the field the cursor is in, as leaving it would. Orca's save asks for this first. */
function commitActiveField(): void {
  const el = document.activeElement
  if ((el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) && el.classList.contains('rc-field')) {
    el.dispatchEvent(new Event('change'))
  }
}

/** The save shortcut as this platform writes it. */
function saveKey(): string {
  return /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent) ? '⌘S' : 'Ctrl+S'
}

function isTextTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)
}

/** Each card field the page shows, by key, with the text it was drawn with, in the order drawn. */
function drawnFields(): [string, string][] {
  return Array.from(document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('.rc-field[data-key]')).map((el) => [el.dataset.key ?? '', drawnValues.get(el) ?? el.value])
}

/**
 * Undo or redo in the document's history, then the caret where the change was: in the field the
 * step was committed from, else the focused one, else the first that changed (src/history.ts
 * changedField). Nothing moves when no field changed (a rating, or a view without fields).
 */
function documentUndo(model: Model, redo: boolean): void {
  // The fields compared below are the ones drawn now, not a redraw still held from a field just left.
  if (held.on) {
    releaseRedraws()
  }
  const before = drawnFields()
  const step = redo ? model.redo() : model.undo()
  if (!step) {
    return
  }
  const active = document.activeElement
  const target = changedField(before, drawnFields(), [step.origin, isCardField(active) ? active.dataset.key ?? null : null])
  const el = target ? document.querySelector<HTMLInputElement | HTMLTextAreaElement>(`.rc-field[data-key="${CSS.escape(target.key)}"]`) : null
  if (!target || !el || el.disabled) {
    return
  }
  if (el !== active) {
    el.focus({ preventScroll: true })
    el.scrollIntoView({ block: 'nearest' })
  }
  el.setSelectionRange(target.at, target.at)
  remember()
}

/**
 * Cmd+Z, Cmd+Shift+Z and Cmd+Y (Ctrl on other platforms), and Undo and Redo from a menu: one
 * history for the card. In a card field the field's own typing goes first (editor/field-undo.ts),
 * then the document's steps; outside the fields (a button, a tick box, a dropdown), the document's
 * steps. Other text boxes (search, servings) keep the browser's own undo.
 */
function undoKey(target: EventTarget | null, redo: boolean, model: Model): boolean {
  if (isCardField(target)) {
    if (!fieldUndo(target, redo)) {
      documentUndo(model, redo)
    }
    return true
  }
  if (takesTyping(target)) {
    return false
  }
  documentUndo(model, redo)
  return true
}

/** A control with text of its own to undo: not a checkbox, a button or a dropdown, where Cmd+Z is the card's. */
function takesTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null
  if (!el) {
    return false
  }
  if (el instanceof HTMLInputElement) {
    return !['checkbox', 'radio', 'button', 'submit', 'reset', 'range', 'color', 'file'].includes(el.type)
  }
  return el.tagName === 'TEXTAREA' || el.isContentEditable
}

function installKeys(model: () => Model) {
  document.addEventListener('keydown', (e) => {
    if (cookNav && !e.metaKey && !e.ctrlKey && !e.altKey && !isTextTarget(e.target) && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) {
      e.preventDefault()
      cookNav(e.key === 'ArrowRight' ? 1 : -1)
      return
    }
    if (!(e.metaKey || e.ctrlKey) || e.altKey) {
      return
    }
    const key = e.key.toLowerCase()
    if ((key === 'z' || key === 'y') && undoKey(e.target, key === 'y' || e.shiftKey, model())) {
      e.preventDefault()
    }
  })
  document.addEventListener('beforeinput', (e) => {
    if ((e.inputType === 'historyUndo' || e.inputType === 'historyRedo') && isCardField(e.target)) {
      e.preventDefault()
      undoKey(e.target, e.inputType === 'historyRedo', model())
    }
  })
}

// ---------------------------------------------------------------- entry

/** The frame's localStorage, when it has one; a sandboxed frame may not. */
function frameStorage(): Storage | undefined {
  try {
    return window.localStorage
  } catch {
    return undefined
  }
}

function installStyles() {
  document.head.append(h('style', {}, fontFaces(import.meta.url) + css + bookCss))
  document.title = 'Recipe'
}

async function runText(root: HTMLElement, adapter: TextFormatAdapter, view: View, workspace: Promise<string>, settings: Promise<void>) {
  const session = await startText(adapter)
  // Theme tokens are in once the session starts.
  fitThemeColors()
  const controller = new RecipeController(adapter, session)
  commitBeforeSave(session, commitActiveField)
  const send = sender(session)
  const remembered = await openMemory(view, fingerprintText(session.value), workspace, settings, () => {
    if (!session.readOnly) {
      session.flush().catch(() => undefined)
    }
  })
  if (adapter.edit && !session.readOnly && isNewRecipe(session.value)) {
    // A recipe nobody has written yet opens ready to write, unless this tab was left in another mode.
    if (!remembered) {
      view.mode = 'edit'
    }
    if (session.value === NEW_RECIPE) {
      nameNotice = { error: false, title: 'Not named yet.', lines: [`Press ${saveKey()} and Orca asks for the file’s name and folder.`] }
    }
  }
  // The problems of the text last drawn, found again only when the text changes.
  let checked: { text: string; issues: MarkupIssue[] } | null = null
  const issuesOf = (text: string): MarkupIssue[] => {
    if (!adapter.issues) {
      return []
    }
    if (checked?.text !== text) {
      checked = { text, issues: adapter.issues(text) }
    }
    return checked.issues
  }
  const model = (): Model => ({
    adapter,
    file: controller.state.file,
    error: controller.state.error,
    loading: false,
    readOnly: session.readOnly ? 'This file can’t be changed from here, so the card only shows it.' : null,
    saveable: false,
    size: 0,
    features: adapter.edit && !session.readOnly && controller.state.file ? adapter.edit.features : null,
    issues: controller.state.file ? issuesOf(controller.source) : [],
    apply: (edit) => {
      try {
        controller.apply(edit, committing)
        send()
      } catch (error) {
        console.error(error)
      }
    },
    undo: () => {
      const step = controller.undo()
      send()
      return step
    },
    redo: () => {
      const step = controller.redo()
      send()
      return step
    }
  })
  const redraw = unlessHeld(() => draw(root, model(), view, redraw))
  redrawAll = redraw
  // This tab's undo history, from its memory when that ends at this very text (src/tab-memory.ts).
  if (tabMemory?.history) {
    controller.restoreHistory(tabMemory.history)
  }
  let docHash = fingerprintText(controller.source).hash
  const keepHistory = () => tabMemory?.setHistory(controller.storedHistory(docHash))
  keepHistory()
  // Typing in a field is a new edit: what was undone can't be redone.
  installFieldUndo(() => {
    controller.dropRedo()
    keepHistory()
  })
  // The entry follows the text first, so the save after the redraw carries it.
  controller.onUpdate(() => {
    const doc = fingerprintText(controller.source)
    docHash = doc.hash
    keepHistory()
    tabMemory?.setDocument(doc)
  })
  controller.onUpdate(redraw)
  if (adapter.id === 'cooklang') {
    // Recipe references become links once the worker says where they lead.
    onLinksChanged(redraw)
    const links = () => updateLinks(controller.source, controller.state.file?.recipes[0])
    controller.onUpdate(links)
    links()
  }
  installKeys(model)
  redraw()
  // Opened from the Recipes panel's markup problems: the card starts in Edit, where they show.
  const startEditing = (pick: ArchivePick | null) => {
    const shown = controller.state.file?.recipes[0]
    if (pick?.edit && shown && pick.title === shown.title && pick.size === new TextEncoder().encode(controller.source).length && view.mode !== 'edit') {
      view.mode = 'edit'
      redraw()
    }
  }
  onPick(startEditing)
  void askPick(new TextEncoder().encode(session.value).length).then(startEditing)
}

async function runBytes(root: HTMLElement, adapter: BytesFormatAdapter, view: View, workspace: Promise<string>, settings: Promise<void>) {
  const session = await startBytes(adapter)
  fitThemeColors()
  await openMemory(view, fingerprintBytes(session.value), workspace, settings, () => undefined)
  let file: RecipeFile | null = null
  let error: string | null = null
  let loading = true
  let generation = 0
  const model = (): Model => ({
    adapter,
    file,
    error,
    loading,
    readOnly: 'Paprika recipes can’t be edited here. Save as… writes a Cooklang or JSON copy you can edit.',
    saveable: true,
    size: session.value.length,
    features: null,
    issues: [],
    apply: () => undefined,
    undo: () => null,
    redo: () => null
  })
  const redraw = unlessHeld(() => draw(root, model(), view, redraw))
  redrawAll = redraw
  installKeys(model)
  const load = async (bytes: Uint8Array) => {
    const mine = ++generation
    try {
      const next = await adapter.parse(bytes)
      if (mine === generation) {
        file = next
        error = null
      }
    } catch (e) {
      if (mine === generation) {
        file = null
        error = (e as Error).message
      }
    }
    loading = false
    redraw()
  }
  session.onReplace((bytes) => {
    tabMemory?.setDocument(fingerprintBytes(bytes))
    void load(bytes)
  })
  // The Recipes panel can open an archive at one of its recipes (editor/library-link.ts).
  const showPick = (pick: ArchivePick | null) => {
    const index = file && file.recipes.length > 1 ? pickedIndex(pick, session.value.length, file.recipes.map((r) => r.title)) : null
    if (index !== null) {
      view.filter = ''
      view.category = null
      selectRecipe(view, index)
      redraw()
    }
  }
  onPick(showPick)
  redraw()
  await load(session.value)
  const loaded = file as RecipeFile | null
  if (loaded && loaded.recipes.length > 1) {
    showPick(await askPick(session.value.length))
  }
}

export async function run(adapter: FormatAdapter): Promise<void> {
  installStyles()
  installRedrawHold()
  installThemeColors()
  const root = h('div', { class: 'rc-app' })
  document.body.append(root)
  // Asked now, answered by the time the document is in.
  const workspace = workspaceId()
  // Like the workspace, at most a quarter second; an answer after that still applies (changeViewSettings).
  const settings = Promise.race([loadViewSettings(), new Promise<void>((resolve) => setTimeout(resolve, 250))])
  // Settings changed in Orca's Settings reach open tabs at once (changeViewSettings).
  globalThis.orca?.settings?.onDidChange?.(({ key }) => {
    if (VIEW_SETTING_KEYS.includes(key)) {
      void loadViewSettings()
    }
  })
  // The last Units and Card | Cookbook chosen in any tab; openMemory puts the settings into effect.
  const units = loadUnits(frameStorage())
  const view: View = { mode: 'read', style: loadStyle(frameStorage()), styleChosen: false, styleSetting: null, step: -1, factor: 1, units, unitsChoice: units, unitsChosen: false, unitsSetting: null, region: null, checked: new Set(), index: 0, filter: '', category: null }
  try {
    if (adapter.contentKind === 'text') {
      await runText(root, adapter, view, workspace, settings)
    } else {
      await runBytes(root, adapter, view, workspace, settings)
    }
  } catch (error) {
    root.replaceChildren(h('div', { class: 'rc-notice error', role: 'alert' }, h('b', {}, 'The recipe card could not start. '), (error as Error).message))
    console.error(error)
  }
}
