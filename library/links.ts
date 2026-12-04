/**
 * Recipe links for the worker: which indexed file the open recipe is, and where its references
 * lead (src/recipe-links.ts has the rules). A reference may lead to a recipe file the index left
 * out (a hidden folder, one past its file limit), so paths the index doesn't have are looked up on
 * disk before a link is called missing.
 */

import { stat } from 'node:fs/promises'
import { join } from 'node:path'
import { identifyRecipe, LINK_REASONS, referenceCandidates, resolveFromAll, resolveReference, type KnownText } from '../src/recipe-links'
import type { RecipeLinks, RecipeLinksInput } from './protocol'
import { byPath, type LibraryItem } from './scan'

/** The most references one answer resolves; a recipe naming more is very unusual. */
export const MAX_LINKS = 200
/** The most recipes `library.names` lists for completions. */
export const MAX_RECIPES = 3000

type Paths = { exact: Set<string>; lower: Map<string, string[]>; titles: Map<string, string>; texts: KnownText[] }

const pathsMemo = new WeakMap<readonly LibraryItem[], Paths>()

/** The index's files by path, its titles, and its Cooklang files' text fingerprints; once per index revision. */
function pathsOf(items: readonly LibraryItem[]): Paths {
  let found = pathsMemo.get(items)
  if (!found) {
    found = { exact: new Set(), lower: new Map(), titles: new Map(), texts: [] }
    for (const item of items) {
      if (item.archive) {
        continue
      }
      found.exact.add(item.relPath)
      const key = item.relPath.toLowerCase()
      found.lower.set(key, [...(found.lower.get(key) ?? []), item.relPath])
      found.titles.set(item.relPath, item.recipe.title)
      if (item.text) {
        found.texts.push({ relPath: item.relPath, hash: item.text.hash, lines: item.text.lines ? item.text.lines.split(' ') : [] })
      }
    }
    pathsMemo.set(items, found)
  }
  return found
}

/** Whether `relPath` is a file in the folder `root`. */
export async function isFile(root: string, relPath: string): Promise<boolean> {
  try {
    return (await stat(join(root, ...relPath.split('/')))).isFile()
  } catch {
    return false
  }
}

/** Every reference unresolved, for the same reason. */
export function unresolvedLinks(references: readonly string[], reason: string): RecipeLinks {
  return { self: null, how: 'none', links: references.map((reference) => ({ reference, path: null, title: '', reason })) }
}

/**
 * Answers `recipe.links` from an index of the workspace folder `root`. `recent` is the file Orca
 * last opened for the plugin there, which settles identical copies.
 */
export async function linksFor(root: string, items: readonly LibraryItem[], input: RecipeLinksInput, recent: string | null): Promise<RecipeLinks> {
  const references = [...new Set(input.references.map((r) => r.trim()).filter(Boolean))].slice(0, MAX_LINKS)
  const paths = pathsOf(items)
  const found = identifyRecipe({ hash: input.doc.hash, lines: input.doc.lines }, paths.texts, input.self, recent)
  if (!found.paths.length) {
    return unresolvedLinks(references, LINK_REASONS.unknownSelf)
  }
  const onDisk = new Set<string>()
  const looked = new Set<string>()
  for (const self of found.paths) {
    for (const reference of references) {
      for (const candidate of referenceCandidates(self, reference) ?? []) {
        if (!paths.exact.has(candidate) && !looked.has(candidate)) {
          looked.add(candidate)
          if (await isFile(root, candidate)) {
            onDisk.add(candidate)
          }
        }
      }
    }
  }
  const has = (p: string) => paths.exact.has(p) || onDisk.has(p)
  const caseless = (p: string) => paths.lower.get(p.toLowerCase()) ?? []
  return {
    self: found.paths.length === 1 ? found.paths[0] : null,
    how: found.how,
    links: references.map((reference) => {
      const r = resolveFromAll(found.paths, reference, (from, ref) => resolveReference(from, ref, has, caseless))
      return r.path === null ? { reference, path: null, title: '', reason: r.reason } : { reference, path: r.path, title: paths.titles.get(r.path) ?? '', reason: '' }
    })
  }
}

const usedMemo = new WeakMap<readonly LibraryItem[], Map<string, number>>()

/**
 * How many recipe files link to each indexed file, by its relative path: every Cooklang recipe's
 * references resolved from its own folder against the index (exact or case-only spelling; files the
 * index doesn't have aren't counted). A recipe linking to itself doesn't count.
 */
export function usedByOf(items: readonly LibraryItem[]): Map<string, number> {
  let found = usedMemo.get(items)
  if (!found) {
    const paths = pathsOf(items)
    const has = (p: string) => paths.exact.has(p)
    const caseless = (p: string) => paths.lower.get(p.toLowerCase()) ?? []
    const users = new Map<string, Set<string>>()
    for (const item of items) {
      if (item.format !== 'cooklang') {
        continue
      }
      for (const ingredient of item.recipe.ingredientSections.flatMap((s) => s.items)) {
        if (!ingredient.reference) {
          continue
        }
        const r = resolveReference(item.relPath, ingredient.reference, has, caseless)
        if (r.path !== null && r.path !== item.relPath) {
          users.set(r.path, (users.get(r.path) ?? new Set()).add(item.relPath))
        }
      }
    }
    found = new Map([...users].map(([path, from]) => [path, from.size]))
    usedMemo.set(items, found)
  }
  return found
}

/** The recipes completions can link to: Cooklang and schema.org JSON files, by path. */
export function recipesOf(items: readonly LibraryItem[]): { path: string; title: string }[] {
  return items
    .filter((item) => !item.archive && (item.format === 'cooklang' || item.format === 'schema-org'))
    .map((item) => ({ path: item.relPath, title: item.recipe.title }))
    .sort((a, b) => byPath(a.path, b.path))
    .slice(0, MAX_RECIPES)
}
