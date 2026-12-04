/**
 * The New recipe template. Orca copies `templates/new-recipe.cook` for the tab bar's + → New recipe;
 * the card and the Recipes panel's worker read this copy, since neither reads plugin files from
 * disk. test/save.test.ts checks the two are the same.
 *
 * It is empty: a new recipe opens in Edit mode, where the person fills in the fields, and the first
 * metadata field they set starts the front matter. Sample content would only have to be deleted.
 */

import { cooklang } from './formats'

export const NEW_RECIPE = ''

/** The template with its title set to `title`: front matter holding only the title, quoted as YAML needs. */
export function newRecipe(title: string): string {
  return cooklang.edit!.apply(NEW_RECIPE, { kind: 'meta', field: 'title', value: title })
}

/** True when `text` is the template, or the template under a title: a new recipe nobody has written yet. */
export function isNewRecipe(text: string): boolean {
  if (!text.trim()) {
    return true
  }
  try {
    const title = cooklang.parse(text).recipes[0]?.title ?? ''
    return !!title && text === newRecipe(title)
  } catch {
    return false
  }
}
