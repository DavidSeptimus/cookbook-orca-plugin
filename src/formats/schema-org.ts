/**
 * schema.org Recipe JSON (https://schema.org/Recipe), the JSON-LD recipe sites publish. Edits
 * change only the fields they name; every other key, its order and the file's indentation stay.
 */

import { humanDuration, minutesToIso, parseHumanDuration } from '../duration'
import { formatIngredientLine, headingTitle, isHeadingLine, parseIngredientLine } from '../ingredient-line'
import { emptyRecipe, isYes, keepSections, ratingOf, textTokens } from '../model'
import type { Ingredient, IngredientSection, MetaField, Recipe, RecipeEdit, RecipeFile, Step, StepSection } from '../model'
import type { SerializeOptions, Serialized, TextFormatAdapter } from './types'

type Json = null | boolean | number | string | Json[] | { [key: string]: Json }
type JsonObject = { [key: string]: Json }

const URL_RE = /^https?:\/\//i
/**
 * The cook's own rating (1 to 5) and favorite mark. schema.org has neither: `aggregateRating` is
 * an average of reviews, not one cook's opinion. So they are plain custom properties of the Recipe,
 * named as Cooklang's keys and Paprika's `rating` are, which JSON-LD readers ignore.
 */
const RATING = 'rating'
const FAVORITE = 'favorite'

function isObject(v: Json | undefined): v is JsonObject {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function hasType(v: Json | undefined, type: string): boolean {
  if (!isObject(v)) {
    return false
  }
  const t = v['@type']
  return t === type || (Array.isArray(t) && t.includes(type))
}

/** The Recipe node: the root, an item of a root array, or an entry of `@graph`. */
function findRecipe(root: Json): JsonObject | null {
  if (hasType(root, 'Recipe')) {
    return root as JsonObject
  }
  const candidates = Array.isArray(root) ? root : isObject(root) && Array.isArray(root['@graph']) ? root['@graph'] : []
  for (const item of candidates) {
    const hit = findRecipe(item)
    if (hit) {
      return hit
    }
  }
  return null
}

function text(v: Json | undefined): string {
  if (typeof v === 'string') {
    return v.trim()
  }
  if (typeof v === 'number') {
    return String(v)
  }
  if (Array.isArray(v)) {
    return text(v[0])
  }
  if (isObject(v)) {
    return text(v.name ?? v.text ?? v.url ?? v['@id'])
  }
  return ''
}

function urlOf(v: Json | undefined): string {
  if (typeof v === 'string') {
    return URL_RE.test(v.trim()) ? v.trim() : ''
  }
  if (Array.isArray(v)) {
    return urlOf(v[0])
  }
  if (isObject(v)) {
    return urlOf(v.url ?? v.contentUrl ?? v['@id'])
  }
  return ''
}

/** HTML entities and tags that scraped recipes often carry. */
function clean(s: string): string {
  return s
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .trim()
}

// ---------------------------------------------------------------- where things live in the JSON

type StepLocation =
  | { kind: 'item'; list: Json[]; index: number }
  | { kind: 'line'; index: number }

type Layout = {
  root: Json
  recipe: JsonObject
  ingredientList: Json[] | null
  ingredientKey: string
  /** Ingredient row id -> index in the ingredient list. */
  ingredients: Map<string, number>
  /** Ingredient section id -> the index after its last line, where a new one goes. */
  ingredientSectionEnd: Map<string, number>
  steps: Map<string, StepLocation>
  /** Section id -> the list its steps live in (a HowToSection's `itemListElement`). */
  sections: Map<string, { list: Json[] | null; section?: JsonObject }>
  notes: Map<string, { list: Json[]; index: number }>
  /** `recipeInstructions` as a single string, split into lines. */
  lines: string[] | null
  lineSeparator: string
  recipeView: Recipe
}

function stepText(item: Json): string {
  if (typeof item === 'string') {
    return clean(item)
  }
  if (isObject(item)) {
    return clean(text(item.text ?? item.name ?? item.description))
  }
  return ''
}

function layout(source: string): Layout {
  let root: Json
  try {
    root = JSON.parse(source) as Json
  } catch (error) {
    throw new Error(`This file is not valid JSON: ${(error as Error).message}`)
  }
  const recipe = findRecipe(root)
  if (!recipe) {
    throw new Error('No schema.org Recipe found: expected an object with "@type": "Recipe".')
  }
  const r = emptyRecipe()
  r.title = clean(text(recipe.name))
  r.description = clean(text(recipe.description))
  r.author = text(recipe.author)
  r.servings = text(recipe.recipeYield ?? recipe.yield)
  r.prepTime = humanDuration(text(recipe.prepTime))
  r.cookTime = humanDuration(text(recipe.cookTime))
  r.totalTime = humanDuration(text(recipe.totalTime))
  r.sourceUrl = urlOf(recipe.url) || urlOf(recipe.isBasedOn) || urlOf(recipe.mainEntityOfPage)
  // `"en-GB"`, or a Language object whose `alternateName` is the code.
  const language = recipe.inLanguage
  r.locale = isObject(language) ? text(language.alternateName ?? language.name) : text(language)
  const basedOn = recipe.isBasedOn
  r.source = typeof basedOn === 'string' ? (URL_RE.test(basedOn) ? '' : basedOn) : isObject(basedOn) ? text(basedOn.name) : ''
  const keywords = recipe.keywords
  r.tags = Array.isArray(keywords)
    ? keywords.map((k) => text(k)).filter(Boolean)
    : text(keywords)
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
  r.image = urlOf(recipe.image) || (typeof recipe.image === 'string' && recipe.image.startsWith('data:') ? recipe.image : '')
  if (isObject(recipe.image) && typeof recipe.image.url === 'string' && recipe.image.url.startsWith('data:')) {
    r.image = recipe.image.url
  }
  r.rating = ratingOf(recipe[RATING])
  r.favorite = isYes(recipe[FAVORITE])

  const ingredientKey = 'recipeIngredient' in recipe || !('ingredients' in recipe) ? 'recipeIngredient' : 'ingredients'
  const rawIngredients = recipe[ingredientKey]
  const ingredientList = Array.isArray(rawIngredients) ? rawIngredients : typeof rawIngredients === 'string' ? null : null
  const ingredients = new Map<string, number>()
  const ingredientSectionEnd = new Map<string, number>()
  const sectionsOut: IngredientSection[] = [{ id: 'ingredients:0', title: '', items: [] }]
  const lines: Json[] = ingredientList ?? (typeof rawIngredients === 'string' ? rawIngredients.split('\n') : [])
  ingredientSectionEnd.set('ingredients:0', 0)
  lines.forEach((line, index) => {
    const s = clean(text(line))
    if (!s) {
      return
    }
    if (isHeadingLine(s)) {
      const id = `ingredients:${sectionsOut.length}`
      sectionsOut.push({ id, title: headingTitle(s), items: [] })
      ingredientSectionEnd.set(id, index + 1)
      return
    }
    const id = `ingredient:${index}`
    const value = parseIngredientLine(s)
    const item: Ingredient = { id, ...value, optional: false, fixed: false, raw: s, quantityEditable: true }
    sectionsOut[sectionsOut.length - 1].items.push(item)
    ingredients.set(id, index)
    ingredientSectionEnd.set(sectionsOut[sectionsOut.length - 1].id, index + 1)
  })
  r.ingredientSections = keepSections(sectionsOut, (s) => s.items.length)

  const steps = new Map<string, StepLocation>()
  const sections = new Map<string, { list: Json[] | null; section?: JsonObject }>()
  const notes = new Map<string, { list: Json[]; index: number }>()
  const stepSections: StepSection[] = []
  let stepCount = 0
  let instructionLines: string[] | null = null
  let lineSeparator = '\n'
  const instructions = recipe.recipeInstructions
  const newSection = (title: string, list: Json[] | null, section?: JsonObject): StepSection => {
    const s: StepSection = { id: `section:${stepSections.length}`, title, steps: [] }
    stepSections.push(s)
    sections.set(s.id, { list, section })
    return s
  }
  const addStep = (into: StepSection, value: string, location: StepLocation) => {
    const id = `step:${stepCount++}`
    steps.set(id, location)
    into.steps.push({ id, source: value, tokens: textTokens(value) })
  }
  const addNote = (value: string, list: Json[], index: number) => {
    const id = `note:${notes.size}`
    notes.set(id, { list, index })
    r.notes.push({ id, text: value })
  }
  if (typeof instructions === 'string') {
    lineSeparator = /\n\s*\n/.test(instructions) ? '\n\n' : '\n'
    instructionLines = instructions.split(/\r?\n/)
    const section = newSection('', null)
    instructionLines.forEach((line, index) => {
      const s = clean(line).replace(/^\d+[.)]\s+/, '')
      if (s) {
        addStep(section, s, { kind: 'line', index })
      }
    })
  } else {
    const list = Array.isArray(instructions) ? instructions : isObject(instructions) ? [instructions] : []
    let loose: StepSection | null = null
    list.forEach((item, index) => {
      if (hasType(item, 'HowToSection')) {
        const obj = item as JsonObject
        const inner = Array.isArray(obj.itemListElement) ? obj.itemListElement : isObject(obj.itemListElement) ? (obj.itemListElement = [obj.itemListElement]) : (obj.itemListElement = [])
        const section = newSection(clean(text(obj.name)), inner, obj)
        inner.forEach((child, childIndex) => {
          if (hasType(child, 'HowToTip')) {
            addNote(stepText(child), inner, childIndex)
          } else if (stepText(child)) {
            addStep(section, stepText(child), { kind: 'item', list: inner, index: childIndex })
          }
        })
        loose = null
        return
      }
      if (hasType(item, 'HowToTip')) {
        addNote(stepText(item), list, index)
        return
      }
      if (!stepText(item)) {
        return
      }
      loose ??= newSection('', list)
      addStep(loose, stepText(item), { kind: 'item', list, index })
    })
    if (!stepSections.length) {
      newSection('', list)
    }
  }
  r.stepSections = stepSections
  return {
    root,
    recipe,
    ingredientList,
    ingredientKey,
    ingredients,
    ingredientSectionEnd,
    steps,
    sections,
    notes,
    lines: instructionLines,
    lineSeparator,
    recipeView: r
  }
}

export function parseSchemaOrg(source: string): RecipeFile {
  return { recipes: [layout(source).recipeView], warnings: [] }
}

// ---------------------------------------------------------------- editing

function detectIndent(source: string): string | number | undefined {
  const m = source.match(/^[[{]\s*?\r?\n([ \t]+)\S/)
  if (!m) {
    return source.includes('\n') ? 2 : undefined
  }
  return m[1].startsWith('\t') ? '\t' : m[1].length
}

function stringify(source: string, root: Json): string {
  const indent = detectIndent(source)
  let out = JSON.stringify(root, null, indent)
  if (/\r\n/.test(source)) {
    out = out.replace(/\n/g, '\r\n')
  }
  const trailing = source.match(/\s*$/)?.[0] ?? ''
  return out + trailing
}

function setOrDelete(obj: JsonObject, key: string, value: Json | undefined) {
  if (value === undefined || value === '') {
    delete obj[key]
  } else {
    obj[key] = value
  }
}

/**
 * Sets `key` on the Recipe, or deletes it for `undefined`. A new key goes after `after`'s first
 * present key (near the name), so the other keys keep their places.
 */
function setNear(obj: JsonObject, key: string, value: Json | undefined, after: string[]) {
  if (value === undefined) {
    delete obj[key]
    return
  }
  if (key in obj) {
    obj[key] = value
    return
  }
  const anchor = after.find((k) => k in obj)
  if (!anchor) {
    obj[key] = value
    return
  }
  const entries = Object.entries(obj)
  const at = entries.findIndex(([k]) => k === anchor) + 1
  entries.splice(at, 0, [key, value])
  for (const [k] of entries) {
    delete obj[k]
  }
  for (const [k, v] of entries) {
    obj[k] = v
  }
}

function setMeta(l: Layout, field: MetaField, value: string | string[]) {
  const recipe = l.recipe
  if (field === 'tags') {
    const tags = value as string[]
    const keywords = recipe.keywords
    setOrDelete(recipe, 'keywords', tags.length ? (Array.isArray(keywords) ? tags : tags.join(', ')) : undefined)
    return
  }
  const v = String(value).trim()
  switch (field) {
    case 'title':
      setOrDelete(recipe, 'name', v)
      return
    case 'description':
      setOrDelete(recipe, 'description', v)
      return
    case 'author': {
      const a = recipe.author
      const target = Array.isArray(a) ? a[0] : a
      if (isObject(target) && v) {
        target.name = v
      } else {
        setOrDelete(recipe, 'author', v)
      }
      return
    }
    case 'servings': {
      const y = recipe.recipeYield
      if (!v) {
        delete recipe.recipeYield
      } else if (typeof y === 'number' && /^\d+(\.\d+)?$/.test(v)) {
        recipe.recipeYield = Number(v)
      } else {
        recipe.recipeYield = Array.isArray(y) ? [v] : v
      }
      return
    }
    case 'prepTime':
    case 'cookTime':
    case 'totalTime': {
      const minutes = parseHumanDuration(v)
      setOrDelete(recipe, field, v ? (minutes === null ? v : minutesToIso(minutes)) : undefined)
      return
    }
    case 'sourceUrl':
      if (!('url' in recipe) && typeof recipe.isBasedOn === 'string' && URL_RE.test(recipe.isBasedOn)) {
        setOrDelete(recipe, 'isBasedOn', v)
      } else {
        setOrDelete(recipe, 'url', v)
      }
      return
    case 'source': {
      const b = recipe.isBasedOn
      if (isObject(b)) {
        b.name = v
      } else if (typeof b === 'string' && URL_RE.test(b) && v) {
        recipe.isBasedOn = { '@type': 'CreativeWork', name: v, url: b }
      } else {
        setOrDelete(recipe, 'isBasedOn', v)
      }
      return
    }
  }
}

function ingredientList(l: Layout): Json[] {
  if (l.ingredientList) {
    return l.ingredientList
  }
  const existing = l.recipe[l.ingredientKey]
  const list: Json[] = typeof existing === 'string' ? existing.split('\n') : []
  l.recipe[l.ingredientKey] = list
  l.ingredientList = list
  return list
}

function stepLocation(l: Layout, id: string): StepLocation {
  const location = l.steps.get(id)
  if (!location) {
    throw new Error(`No step ${id} in this recipe`)
  }
  return location
}

/** Turns a one-string `recipeInstructions` into a list so items can be added and moved. */
function instructionList(l: Layout): Json[] {
  if (l.lines) {
    const list: Json[] = l.lines.map((s) => s.trim()).filter(Boolean)
    l.recipe.recipeInstructions = list
    l.lines = null
    return list
  }
  if (!Array.isArray(l.recipe.recipeInstructions)) {
    l.recipe.recipeInstructions = isObject(l.recipe.recipeInstructions) ? [l.recipe.recipeInstructions] : []
  }
  return l.recipe.recipeInstructions as Json[]
}

/** A new step shaped like its neighbours: a plain string or a HowToStep. */
function newStep(list: Json[], value: string): Json {
  const sample = list.find((item) => typeof item === 'string' || hasType(item, 'HowToStep'))
  return typeof sample === 'string' ? value : { '@type': 'HowToStep', text: value }
}

function writeStep(item: Json, value: string): Json {
  if (isObject(item)) {
    if (typeof item.name === 'string' && clean(item.name) === stepText(item) && 'text' in item) {
      item.name = value
    }
    if ('text' in item || !('name' in item)) {
      item.text = value
    } else {
      item.name = value
    }
    return item
  }
  return value
}

function applyStepEdit(l: Layout, edit: RecipeEdit) {
  switch (edit.kind) {
    case 'step.update': {
      const location = stepLocation(l, edit.id)
      const value = edit.source.trim()
      if (!value) {
        applyStepEdit(l, { kind: 'step.remove', id: edit.id })
        return
      }
      if (location.kind === 'line' && l.lines) {
        if (clean(l.lines[location.index]).replace(/^\d+[.)]\s+/, '') === value) {
          return
        }
        l.lines[location.index] = l.lines[location.index].replace(/^(\s*(?:\d+[.)]\s+)?).*$/, `$1${value}`)
        l.recipe.recipeInstructions = l.lines.join('\n')
      } else if (location.kind === 'item' && stepText(location.list[location.index]) !== value) {
        location.list[location.index] = writeStep(location.list[location.index], value)
      }
      return
    }
    case 'step.remove': {
      const location = stepLocation(l, edit.id)
      if (location.kind === 'line' && l.lines) {
        l.lines.splice(location.index, 1)
        l.recipe.recipeInstructions = l.lines.join('\n').replace(/^\n+|\n+$/g, '').replace(/\n{3,}/g, '\n\n')
      } else if (location.kind === 'item') {
        location.list.splice(location.index, 1)
      }
      return
    }
    case 'step.add': {
      const value = edit.source.trim() || 'New step.'
      const after = edit.afterId ? l.steps.get(edit.afterId) : undefined
      if (l.lines) {
        const index = after?.kind === 'line' ? after.index + 1 : l.lines.length
        l.lines.splice(index, 0, ...(l.lineSeparator === '\n\n' ? ['', value] : [value]))
        l.recipe.recipeInstructions = l.lines.join('\n').replace(/^\n+/, '')
        return
      }
      if (after?.kind === 'item') {
        after.list.splice(after.index + 1, 0, newStep(after.list, value))
        return
      }
      const section = l.sections.get(edit.sectionId)
      const list = section?.list ?? instructionList(l)
      const lastStep = [...l.steps.values()].filter((s) => s.kind === 'item' && s.list === list).pop()
      const index = lastStep?.kind === 'item' ? lastStep.index + 1 : list.length
      list.splice(index, 0, newStep(list, value))
      return
    }
    case 'step.move': {
      const ids = [...l.steps.keys()]
      const location = stepLocation(l, edit.id)
      const otherId = ids[ids.indexOf(edit.id) + edit.offset]
      const other = otherId ? l.steps.get(otherId) : undefined
      if (!other) {
        return
      }
      if (location.kind === 'line' && other.kind === 'line' && l.lines) {
        const a = l.lines[location.index]
        l.lines[location.index] = l.lines[other.index]
        l.lines[other.index] = a
        l.recipe.recipeInstructions = l.lines.join('\n')
      } else if (location.kind === 'item' && other.kind === 'item' && location.list === other.list) {
        const a = location.list[location.index]
        location.list[location.index] = other.list[other.index]
        other.list[other.index] = a
      }
      return
    }
  }
}

function applyIngredientEdit(l: Layout, edit: RecipeEdit) {
  switch (edit.kind) {
    case 'ingredient.update': {
      const index = l.ingredients.get(edit.id)
      if (index === undefined) {
        throw new Error(`No ingredient ${edit.id} in this recipe`)
      }
      const list = ingredientList(l)
      const before = parseIngredientLine(clean(text(list[index])))
      const same = (['quantity', 'unit', 'name', 'note'] as const).every((k) => before[k] === edit.value[k].trim())
      if (!same) {
        list[index] = formatIngredientLine(edit.value)
      }
      return
    }
    case 'ingredient.remove': {
      const index = l.ingredients.get(edit.id)
      if (index !== undefined) {
        ingredientList(l).splice(index, 1)
      }
      return
    }
    case 'ingredient.add': {
      if (!edit.value.name.trim()) {
        return
      }
      const list = ingredientList(l)
      const at = l.ingredientSectionEnd.get(edit.sectionId) ?? list.length
      list.splice(at, 0, formatIngredientLine(edit.value))
      return
    }
    case 'ingredient.move': {
      const index = l.ingredients.get(edit.id)
      const ids = [...l.ingredients.keys()]
      const otherId = ids[ids.indexOf(edit.id) + edit.offset]
      const other = otherId ? l.ingredients.get(otherId) : undefined
      if (index === undefined || other === undefined || Math.abs(other - index) !== 1) {
        return
      }
      const list = ingredientList(l)
      const a = list[index]
      list[index] = list[other]
      list[other] = a
      return
    }
  }
}

function applyOtherEdit(l: Layout, edit: RecipeEdit) {
  switch (edit.kind) {
    case 'meta':
      setMeta(l, edit.field, edit.value)
      return
    case 'rating': {
      // Unchanged when it already shows as this many stars, so `4.0` or `"4"` stays as written.
      const value = ratingOf(edit.value)
      if (value !== l.recipeView.rating) {
        setNear(l.recipe, RATING, value || undefined, ['name', '@type'])
      }
      return
    }
    case 'favorite':
      if (edit.value !== l.recipeView.favorite) {
        setNear(l.recipe, FAVORITE, edit.value ? true : undefined, [RATING, 'name', '@type'])
      }
      return
    case 'section.rename': {
      const section = l.sections.get(edit.id)
      if (section?.section) {
        setOrDelete(section.section, 'name', edit.title.trim())
      } else if (section && edit.title.trim()) {
        // Untitled loose steps become a named HowToSection.
        const list = instructionList(l)
        const owned = [...l.steps.values()].filter((s) => s.kind === 'item' && s.list === list).map((s) => (s.kind === 'item' ? s.index : -1))
        const first = owned.length ? Math.min(...owned) : list.length
        const items = list.slice(first, owned.length ? Math.max(...owned) + 1 : first)
        list.splice(first, items.length, { '@type': 'HowToSection', name: edit.title.trim(), itemListElement: items })
      }
      return
    }
    case 'section.add': {
      const list = instructionList(l)
      list.push({ '@type': 'HowToSection', name: edit.title.trim() || 'New section', itemListElement: [] })
      return
    }
    case 'note.update': {
      const note = l.notes.get(edit.id)
      if (!note) {
        throw new Error(`No note ${edit.id} in this recipe`)
      }
      if (!edit.text.trim()) {
        note.list.splice(note.index, 1)
      } else if (stepText(note.list[note.index]) !== edit.text.trim()) {
        note.list[note.index] = writeStep(note.list[note.index], edit.text.trim())
      }
      return
    }
    case 'note.add':
      if (edit.text.trim()) {
        instructionList(l).push({ '@type': 'HowToTip', text: edit.text.trim() })
      }
      return
    case 'note.remove': {
      const note = l.notes.get(edit.id)
      note?.list.splice(note.index, 1)
      return
    }
  }
}

export function applySchemaOrgEdit(source: string, edit: RecipeEdit): string {
  const l = layout(source)
  const before = JSON.stringify(l.root)
  if (edit.kind.startsWith('step.')) {
    applyStepEdit(l, edit)
  } else if (edit.kind.startsWith('ingredient.')) {
    applyIngredientEdit(l, edit)
  } else {
    applyOtherEdit(l, edit)
  }
  return JSON.stringify(l.root) === before ? source : stringify(source, l.root)
}

// ---------------------------------------------------------------- a whole recipe, as a new file

/** The largest photo embedded as a `data:` URL (characters, about 73 KB of image); bigger ones are left out or saved beside. */
export const EMBED_IMAGE_LIMIT = 100_000

function plainStep(step: Step): string {
  return step.tokens
    .map((t) => (t.kind === 'text' ? t.text : t.kind === 'timer' ? [t.quantity, t.unit].filter(Boolean).join(' ') || t.name : t.name))
    .join('')
    .trim()
}

const TIME_LABELS = { prepTime: 'prep time', cookTime: 'cook time', totalTime: 'total time' } as const

/**
 * A schema.org Recipe (JSON-LD) from the recipe model. Ingredient lines keep their wording; groups
 * become header lines (`FILLING:`), which this plugin and many readers show as groups. Step
 * sections become `HowToSection`s and notes `HowToTip`s. Times become ISO 8601 durations.
 */
export function serializeSchemaOrg(recipe: Recipe, options: SerializeOptions = {}): Serialized {
  const notices: string[] = []
  const out: JsonObject = { '@context': 'https://schema.org', '@type': 'Recipe', name: recipe.title }
  const put = (key: string, value: Json | undefined) => {
    if (value !== undefined && value !== '' && !(Array.isArray(value) && !value.length)) {
      out[key] = value
    }
  }
  put(RATING, recipe.rating || undefined)
  put(FAVORITE, recipe.favorite || undefined)
  put('description', recipe.description)
  const image = recipe.image
  if (image.startsWith('data:')) {
    if (image.length <= EMBED_IMAGE_LIMIT) {
      put('image', image)
    } else if (options.photoFile) {
      put('image', options.photoFile)
    } else {
      notices.push(`The photo (${Math.round((image.length * 3) / 4 / 1024)} KB) is too big to embed in the JSON, so it’s left out. Save it on its own with Save as → Photo.`)
    }
  } else if (URL_RE.test(image)) {
    put('image', image)
  }
  if (recipe.author.trim()) {
    put('author', { '@type': 'Person', name: recipe.author.trim() })
  }
  put('recipeYield', recipe.servings.trim())
  for (const field of ['prepTime', 'cookTime', 'totalTime'] as const) {
    const value = recipe[field].trim()
    const minutes = parseHumanDuration(value)
    if (value && minutes === null) {
      notices.push(`The ${TIME_LABELS[field]} “${value}” isn’t a length of time schema.org can read, so it’s kept as written.`)
    }
    put(field, value ? (minutes === null ? value : minutesToIso(minutes)) : undefined)
  }
  if (recipe.tags.length) {
    put('keywords', recipe.tags.some((t) => t.includes(',')) ? recipe.tags : recipe.tags.join(', '))
  }
  put('url', recipe.sourceUrl.trim())
  put('isBasedOn', recipe.source.trim())
  put('inLanguage', recipe.locale.trim())

  const ingredients: string[] = []
  for (const group of recipe.ingredientSections) {
    const title = group.title.replace(/\s+/g, ' ').trim()
    if (title) {
      const line = `${title}:`
      if (!isHeadingLine(line)) {
        notices.push(`The ingredient group “${title}” is too long to read as a group heading, so it’s listed as an ingredient line.`)
      }
      ingredients.push(line)
    }
    for (const item of group.items) {
      const note = [item.note, item.optional ? 'optional' : ''].filter(Boolean).join(', ')
      ingredients.push((item.raw ?? formatIngredientLine({ ...item, note })).replace(/\s+/g, ' ').trim())
    }
  }
  put('recipeIngredient', ingredients)

  const instructions: Json[] = []
  for (const section of recipe.stepSections) {
    const steps: Json[] = section.steps.map(plainStep).filter(Boolean).map((text) => ({ '@type': 'HowToStep', text }))
    if (section.title.trim()) {
      instructions.push({ '@type': 'HowToSection', name: section.title.trim(), itemListElement: steps })
    } else {
      instructions.push(...steps)
    }
  }
  for (const note of recipe.notes) {
    if (note.text.trim()) {
      instructions.push({ '@type': 'HowToTip', text: note.text.trim() })
    }
  }
  put('recipeInstructions', instructions)
  return { text: `${JSON.stringify(out, null, 2)}\n`, notices }
}

export const schemaOrg: TextFormatAdapter = {
  id: 'schema-org',
  title: 'schema.org Recipe',
  extensions: ['.recipe.json'],
  contentKind: 'text',
  parse: parseSchemaOrg,
  edit: {
    features: {
      reorderIngredients: true,
      ingredientsInSteps: false,
      sections: true,
      notes: true,
      stepMarkup: 'plain',
      times: 'duration'
    },
    apply: applySchemaOrgEdit
  },
  serialize: serializeSchemaOrg
}
