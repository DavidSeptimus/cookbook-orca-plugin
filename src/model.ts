/**
 * The one recipe model every format reads into. Adapters fill it from a file; the card draws it
 * and sends {@link RecipeEdit}s back to the adapter, which applies them to the file's own text.
 *
 * Ids are positional within one parse of one source text: the card always applies an edit to the
 * same text it drew, then parses again, so an id never outlives the text it came from.
 */

export type Recipe = {
  title: string
  description: string
  author: string
  /** Servings or yield as written, e.g. `4`, `6 portions`, `1 loaf`. */
  servings: string
  prepTime: string
  cookTime: string
  totalTime: string
  ingredientSections: IngredientSection[]
  stepSections: StepSection[]
  notes: Note[]
  /** Source as text, such as a book title, when it is not a link. */
  source: string
  sourceUrl: string
  /**
   * The recipe's language and region as it says (Cooklang `locale`, schema.org `inLanguage`):
   * `en_GB`, `en-AU`. Empty when it doesn't. It decides whose cups and pints the card reads.
   */
  locale: string
  tags: string[]
  /** A `data:` URL or a remote URL. The card draws only `data:` URLs (no network at runtime). */
  image: string
  /** Cookware named in the steps (Cooklang). */
  cookware: string[]
  /** The cook's own rating, 1 to 5 stars; 0 when unrated. */
  rating: number
  /** Marked as a favorite. Never set for Paprika recipes. */
  favorite: boolean
}

export type IngredientSection = {
  id: string
  title: string
  items: Ingredient[]
}

export type Ingredient = {
  id: string
  /** As written: `2`, `1/2`, `1 1/2`, `2-3`, `a pinch`. Empty when none. */
  quantity: string
  unit: string
  name: string
  note: string
  optional: boolean
  /** A locked quantity that the servings scaler leaves alone (Cooklang `{=1%tsp}`). */
  fixed: boolean
  /** The whole line, for formats that store ingredients as free text. */
  raw?: string
  /** False when the quantity is spread over several mentions and can only change in the steps. */
  quantityEditable: boolean
  /**
   * Each mention's amount when several mentions carry one (Cooklang), so the list can add them
   * up, scale and convert them (src/sums.ts); `quantity` and `unit` then hold the sum as written.
   */
  parts?: MentionAmount[]
  /**
   * Cooklang: the path of the recipe this ingredient is (`./sauces/Hollandaise` for
   * `@./sauces/Hollandaise{150%g}`), relative to the recipe's own folder; `name` is its last segment.
   */
  reference?: string
}

export type MentionAmount = { quantity: string; unit: string; fixed: boolean }

export type StepSection = {
  id: string
  title: string
  steps: Step[]
}

export type Step = {
  id: string
  /** The text the person edits: Cooklang markup for `.cook`, plain text elsewhere. */
  source: string
  /** What the card draws, with Cooklang ingredients, cookware and timers marked. */
  tokens: StepToken[]
}

export type StepToken =
  | { kind: 'text'; text: string }
  | { kind: 'ingredient'; name: string; quantity: string; unit: string; note: string; fixed: boolean; parts?: MentionAmount[]; reference?: string }
  | { kind: 'cookware'; name: string; quantity: string }
  | { kind: 'timer'; name: string; quantity: string; unit: string }

export type Note = {
  id: string
  text: string
}

/** One file holds one recipe, or several for an archive such as `.paprikarecipes`. */
export type RecipeFile = {
  recipes: Recipe[]
  /** Something the person should know, such as a recipe in an archive that could not be read. */
  warnings: string[]
}

export type MetaField =
  | 'title'
  | 'description'
  | 'author'
  | 'servings'
  | 'prepTime'
  | 'cookTime'
  | 'totalTime'
  | 'source'
  | 'sourceUrl'
  | 'tags'

export type IngredientValue = {
  quantity: string
  unit: string
  name: string
  note: string
}

/** What the card asks an adapter to change. Every edit names ids from the latest parse. */
export type RecipeEdit =
  | { kind: 'meta'; field: Exclude<MetaField, 'tags'>; value: string }
  | { kind: 'meta'; field: 'tags'; value: string[] }
  | { kind: 'ingredient.update'; id: string; value: IngredientValue }
  | {
      kind: 'ingredient.add'
      sectionId: string
      value: IngredientValue
      /** Cooklang: the step that mentions the new ingredient; absent means a new step. */
      stepId?: string
    }
  | { kind: 'ingredient.remove'; id: string }
  | { kind: 'ingredient.move'; id: string; offset: -1 | 1 }
  | { kind: 'step.update'; id: string; source: string }
  | { kind: 'step.add'; sectionId: string; afterId?: string; source: string }
  | { kind: 'step.remove'; id: string }
  | { kind: 'step.move'; id: string; offset: -1 | 1 }
  | { kind: 'section.rename'; id: string; title: string }
  | { kind: 'section.add'; title: string }
  | { kind: 'note.update'; id: string; text: string }
  | { kind: 'note.add'; text: string }
  | { kind: 'note.remove'; id: string }
  /** 1 to 5 stars; 0 clears the rating. */
  | { kind: 'rating'; value: number }
  /** Cooklang: applies the fix of every markup problem of one kind in the file (src/formats/cooklang/issues.ts). */
  | { kind: 'markup.fix'; issue: string }
  | { kind: 'favorite'; value: boolean }

/** What the card offers for a format; anything false is hidden rather than refused. */
export type EditFeatures = {
  /** Ingredient order is its own list (false for Cooklang, where it follows the steps). */
  reorderIngredients: boolean
  /** Ingredients live inside the steps, so adding one asks which step mentions it. */
  ingredientsInSteps: boolean
  /** Step sections can be added and renamed. */
  sections: boolean
  notes: boolean
  /** Step text is Cooklang markup rather than plain text. */
  stepMarkup: 'cooklang' | 'plain'
  /** `duration`: times are saved as ISO 8601 durations, so the card says how to type them; `text`: saved as typed. */
  times: 'duration' | 'text'
}

export function emptyRecipe(): Recipe {
  return {
    title: '',
    description: '',
    author: '',
    servings: '',
    prepTime: '',
    cookTime: '',
    totalTime: '',
    ingredientSections: [],
    stepSections: [],
    notes: [],
    source: '',
    sourceUrl: '',
    locale: '',
    tags: [],
    image: '',
    cookware: [],
    rating: 0,
    favorite: false
  }
}

/** A rating as the model keeps it: a whole number of stars from 1 to 5, or 0 for none. */
export function ratingOf(value: unknown): number {
  const n = typeof value === 'number' ? value : typeof value === 'string' && /^\s*\d+(\.\d+)?\s*(\/\s*5\s*)?$/.test(value) ? parseFloat(value) : NaN
  return Number.isFinite(n) && n > 0 ? Math.min(5, Math.max(1, Math.round(n))) : 0
}

/** YAML's and JSON's ways of saying yes: `true`, `yes`, `on`, `1`. */
export function isYes(value: unknown): boolean {
  return value === true || value === 1 || (typeof value === 'string' && /^\s*(true|yes|on|1)\s*$/i.test(value))
}

export function textTokens(text: string): StepToken[] {
  return text ? [{ kind: 'text', text }] : []
}

/**
 * What an ingredient's name field in Edit holds: a recipe reference's path as written
 * (`./sauces/Hollandaise`), so a rename edits where it leads and never quietly drops the link;
 * otherwise the name.
 */
export function editableName(item: Pick<Ingredient, 'name' | 'reference'>): string {
  return item.reference ?? item.name
}

export function allSteps(recipe: Recipe): Step[] {
  return recipe.stepSections.flatMap((section) => section.steps)
}

export function allIngredients(recipe: Recipe): Ingredient[] {
  return recipe.ingredientSections.flatMap((section) => section.items)
}

/** Drops an untitled, empty leading section when titled ones follow; always keeps one. */
export function keepSections<S extends { title: string }>(sections: S[], size: (s: S) => number): S[] {
  const kept = sections.filter((s) => s.title || size(s) > 0)
  return kept.length ? kept : sections.slice(0, 1)
}
