/**
 * Links between recipes: Cooklang's recipe references (`@./sauces/Hollandaise{150%g}`, spec
 * "Recipe references"). A reference is a path relative to the folder of the recipe that holds it,
 * usually without the extension. The editor never learns its own file's path, so the plugin's
 * worker finds it (`identifyRecipe`) by the document's text among the files its library indexed,
 * then resolves each reference against that file's folder (`resolveReference`).
 *
 * Plain functions over relative paths with `/` separators, shared by the worker, the editor and the
 * tests; nothing here touches the disk.
 */

import { similarity, type Fingerprint } from './tab-memory'

/** The recipe files a reference can name, in the order tried when it names none: Cooklang first, as the spec's `.cook`. */
export const REFERENCE_EXTENSIONS = ['.cook', '.recipe.json'] as const

/** What a person reads when a reference can't be followed. */
export const LINK_REASONS = {
  missing: 'No recipe at this path in the workspace',
  outside: 'This path goes outside the workspace',
  unknownSelf: 'Cookbook can’t tell which file this recipe is, so links can’t be followed yet. Saving it can help.',
  ambiguous: 'Copies of this recipe sit in several folders, and this path leads somewhere different from each',
  noWorkspace: 'Links open recipes in the workspace, and there is none open on this computer',
  unindexed: 'The Recipes panel’s index doesn’t include this folder'
} as const

/** The folder of a file's relative path: '' at the workspace's top level. */
export function folderOf(relPath: string): string {
  const cut = relPath.lastIndexOf('/')
  return cut < 0 ? '' : relPath.slice(0, cut)
}

/** `a/./b/../c` as `a/c`; null when `..` climbs above the top. */
export function normalizePath(path: string): string | null {
  const out: string[] = []
  for (const part of path.split('/')) {
    if (part === '' || part === '.') {
      continue
    }
    if (part === '..') {
      if (!out.length) {
        return null
      }
      out.pop()
    } else {
      out.push(part)
    }
  }
  return out.join('/')
}

function hasRecipeExtension(path: string): boolean {
  const lower = path.toLowerCase()
  return REFERENCE_EXTENSIONS.some((ext) => lower.endsWith(ext))
}

/**
 * The files a reference can mean, relative to the workspace, in the order to try: as written when
 * it has a recipe extension, else with `.cook`, then `.recipe.json`. Null when it climbs out of the
 * workspace.
 */
export function referenceCandidates(fromRelPath: string, reference: string): string[] | null {
  const ref = reference.trim().replace(/\\/g, '/')
  const base = folderOf(fromRelPath)
  const joined = normalizePath(base ? `${base}/${ref}` : ref)
  if (joined === null || joined === '') {
    return null
  }
  return hasRecipeExtension(joined) ? [joined] : REFERENCE_EXTENSIONS.map((ext) => `${joined}${ext}`)
}

export type ReferenceResult = { path: string } | { path: null; reason: string }

/**
 * Where a reference in the recipe at `fromRelPath` leads, given which relative paths the workspace
 * has. An exact spelling wins; failing that, one file whose path differs only in case (macOS and
 * Windows folders don't care, and authors don't either).
 */
export function resolveReference(fromRelPath: string, reference: string, has: (relPath: string) => boolean, caseless?: (relPath: string) => string[]): ReferenceResult {
  const candidates = referenceCandidates(fromRelPath, reference)
  if (!candidates) {
    return { path: null, reason: LINK_REASONS.outside }
  }
  for (const candidate of candidates) {
    if (has(candidate)) {
      return { path: candidate }
    }
  }
  if (caseless) {
    for (const candidate of candidates) {
      const found = caseless(candidate)
      if (found.length === 1) {
        return { path: found[0] }
      }
    }
  }
  return { path: null, reason: LINK_REASONS.missing }
}

/** An indexed Cooklang file as `identifyRecipe` compares it: its text's hash and its line hashes. */
export type KnownText = { relPath: string; hash: string; lines: readonly string[] }

/** How sure the worker is which file the open recipe is. */
export type Identified = {
  /** The files it may be; several only when identical copies sit in different folders. */
  paths: string[]
  /** `hint`: the editor named the file it was found to be before; `exact`: the saved text matches; `similar`: most lines match (unsaved edits). */
  how: 'hint' | 'exact' | 'similar' | 'none'
}

/** Lines a document must share with a file (Jaccard) to be taken for it with unsaved edits; as the tab memory's. */
export const SIMILAR_ENOUGH = 0.5

/**
 * Which indexed file the open document is. The editor's earlier answer (`hint`) wins while the file
 * is still indexed: a tab never changes file. Otherwise the text's hash, which is exact while the
 * tab has no unsaved edits; several files with that same text are narrowed to the one Orca opened
 * last (`recent`), if it's one of them. With no exact match, the file sharing the most distinct
 * lines, at least {@link SIMILAR_ENOUGH} of them and ahead of the next by a clear margin.
 */
export function identifyRecipe(doc: Pick<Fingerprint, 'hash' | 'lines'>, files: readonly KnownText[], hint?: string | null, recent?: string | null): Identified {
  if (hint && files.some((f) => f.relPath === hint)) {
    return { paths: [hint], how: 'hint' }
  }
  const exact = files.filter((f) => f.hash === doc.hash).map((f) => f.relPath)
  if (exact.length) {
    return { paths: recent && exact.includes(recent) ? [recent] : exact, how: 'exact' }
  }
  let best: { relPath: string; score: number } | null = null
  let second = 0
  for (const f of files) {
    const score = similarity(f.lines as string[], doc.lines)
    if (!best || score > best.score) {
      second = best?.score ?? 0
      best = { relPath: f.relPath, score }
    } else if (score > second) {
      second = score
    }
  }
  if (best && best.score >= SIMILAR_ENOUGH && best.score - second >= 0.1) {
    return { paths: [best.relPath], how: 'similar' }
  }
  if (recent && best && best.relPath === recent && best.score >= SIMILAR_ENOUGH) {
    return { paths: [recent], how: 'similar' }
  }
  return { paths: [], how: 'none' }
}

/**
 * A reference resolved from every file the recipe may be: the one answer they agree on, or why not.
 * With no file, the recipe can't be placed.
 */
export function resolveFromAll(selves: readonly string[], reference: string, resolve: (from: string, reference: string) => ReferenceResult): ReferenceResult {
  if (!selves.length) {
    return { path: null, reason: LINK_REASONS.unknownSelf }
  }
  const results = selves.map((self) => resolve(self, reference))
  const first = results[0]
  const agree = results.every((r) => r.path === first.path)
  return agree ? first : { path: null, reason: LINK_REASONS.ambiguous }
}

/**
 * How the recipe at `fromRelPath` refers to the recipe at `toRelPath`: `./` for its own folder and
 * below, `../` for each folder up, with a `.cook` extension left off as the spec writes it. A
 * `.recipe.json` path keeps its extension when a `.cook` file of the same name sits beside it,
 * since without it the reference would lead to that one.
 */
export function relativeReference(fromRelPath: string, toRelPath: string, has?: (relPath: string) => boolean): string {
  const from = folderOf(fromRelPath).split('/').filter(Boolean)
  const to = toRelPath.split('/').filter(Boolean)
  let common = 0
  while (common < from.length && common < to.length - 1 && from[common] === to[common]) {
    common++
  }
  const up = from.length - common
  const rest = to.slice(common).join('/')
  const path = up === 0 ? `./${rest}` : `${'../'.repeat(up)}${rest}`
  const lower = path.toLowerCase()
  if (lower.endsWith('.cook')) {
    return path.slice(0, -'.cook'.length)
  }
  if (lower.endsWith('.recipe.json')) {
    const stem = toRelPath.slice(0, -'.recipe.json'.length)
    return has?.(`${stem}.cook`) ? path : path.slice(0, -'.recipe.json'.length)
  }
  return path
}

/** Whether a path can sit in a reference's braced name: no markup, comment or line break in it. */
export function isReferencePath(path: string): boolean {
  return !/[@#~{}\n\r]|--|\[-/.test(path) && !/^\s|\s$/.test(path)
}

/** One recipe completions can offer after `@./`: its reference from the open recipe, and its title. */
export type RecipeChoice = { path: string; title: string }

/** Recipes in the workspace, as `library.names` lists them for completions. */
export type WorkspaceRecipe = { path: string; title: string }

/**
 * The recipes to offer for what's typed after `@` (`./`, `../sau`, `./sauces/Holl`), from the
 * recipe at `self`: references that start with what's typed first, then those whose path and
 * title hold every word typed after the leading `./` and `../`. Nearer folders first, then A to Z.
 * The recipe itself, and paths that markup can't hold, are left out.
 */
export function rankRecipes(typed: string, self: string, recipes: readonly WorkspaceRecipe[], limit = 50): RecipeChoice[] {
  const known = new Set(recipes.map((r) => r.path))
  const q = typed.toLowerCase()
  const rest = q.replace(/^(?:\.{1,2}\/)+/, '')
  const words = rest.split(/[\s/]+/).filter(Boolean)
  const ranked: { choice: RecipeChoice; tier: number; up: number }[] = []
  for (const r of recipes) {
    if (r.path === self) {
      continue
    }
    const path = relativeReference(self, r.path, (p) => known.has(p))
    if (!isReferencePath(path) || path === typed) {
      continue
    }
    const lower = path.toLowerCase()
    const hay = `${lower} ${r.title.toLowerCase()}`
    const tier = lower.startsWith(q) ? 0 : words.every((w) => hay.includes(w)) ? 1 : -1
    if (tier >= 0) {
      ranked.push({ choice: { path, title: r.title }, tier, up: (path.match(/\.\.\//g) ?? []).length })
    }
  }
  ranked.sort((a, b) => a.tier - b.tier || a.up - b.up || a.choice.path.localeCompare(b.choice.path))
  return ranked.slice(0, limit).map((r) => r.choice)
}
