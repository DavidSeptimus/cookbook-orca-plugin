/**
 * The plugin's worker: the Recipes panel's library. It indexes the focused workspace's folder
 * (library/scan.ts), searches it with the archive editor's search (src/search.ts), watches the
 * folder for changes and opens recipes in the recipe editor. Orca starts it on the panel's first
 * request; everything here is in memory, so a restarted worker indexes the folder afresh. Switching
 * back to a workspace answers from its kept index at once and catches up in the background.
 */

import { watch, type FSWatcher } from 'node:fs'
import { readdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { OrcaWorkerApi } from 'orca/worker'
import { filterRecipes } from '../src/search'
import { isMarkupName, nameKey } from '../src/completion'
import { newRecipePath, type ArchivePick, type LibraryNames, type ConvertPlace, type ConvertSource, type LibraryAnswer, type LibraryQuery, type LibraryRow, type LibrarySort, type LibraryWorkspace } from './protocol'
import type { Recipe } from '../src/model'
import { newRecipe } from '../src/template'
import { mattersForIndex, RecipeIndex, type LibraryItem } from './scan'
import { convertPaths, inUse, placeFor, takenMessage, Uploads, writeConversion } from './convert'
import { isFile, linksFor, recipesOf, unresolvedLinks, usedByOf } from './links'
import { LINK_REASONS, normalizePath, REFERENCE_EXTENSIONS } from '../src/recipe-links'
import { readPrintFonts } from './print-fonts'

/** Wait after the last file change before indexing again. */
export const CHANGE_DEBOUNCE_MS = 300
const MAX_PROBLEMS = 20
/**
 * Indexes kept for workspaces visited lately, so switching back answers at once. Nothing watched
 * them meanwhile, so switching back also walks the folder again, in the background; the cache by
 * modification time and size keeps that to reading folders and parsing only what changed.
 */
const KEPT_INDEXES = 3
/** How long an archive opened from the panel waits for its editor to ask which recipe to show. */
const PICK_TTL_MS = 60000

/**
 * Node's file watcher. Tests swap in their own to deliver changes when they choose: under load,
 * macOS can deliver real events many seconds late.
 */
export const fileWatcher = { watch }

type Workspace = LibraryWorkspace & { local: boolean }

type HostWorkspace = { id: string; name: string; path: string; hostId: string | null }

export function rowOf(item: LibraryItem, usedIn = 0): LibraryRow {
  return {
    key: item.key,
    title: item.recipe.title || 'Untitled recipe',
    format: item.formatLabel,
    path: item.relPath,
    tags: item.recipe.tags.map((t) => t.trim()).filter(Boolean).slice(0, 2),
    archive: item.archive,
    rating: item.recipe.rating,
    favorite: item.recipe.favorite,
    ...(usedIn ? { usedIn } : {})
  }
}

/**
 * Narrows search hits (indexes into `recipes`, in the search's order) to favorites, or to recipes
 * with markup problems (`items[i].markup`), when asked, and
 * sorts them by rating, highest first and unrated last. Equal ratings keep the search's order.
 */
export function arrange(hits: number[], recipes: readonly Recipe[], options: { favorites?: boolean; sort?: LibrarySort; problems?: boolean }, items?: readonly LibraryItem[]): number[] {
  let kept = options.favorites ? hits.filter((i) => recipes[i].favorite) : hits
  if (options.problems && items) {
    kept = kept.filter((i) => !!items[i].markup)
  }
  return options.sort === 'rating' ? [...kept].sort((a, b) => recipes[b].rating - recipes[a].rating) : kept
}

/** The most names of each kind `library.names` sends: enough for any kitchen, well under Orca's 1 MiB answer. */
export const MAX_NAMES = 3000
/** The most units listed for one ingredient. */
export const MAX_UNITS = 8

const namesMemo = new WeakMap<readonly Recipe[], Pick<LibraryNames, 'ingredients' | 'cookware'>>()

/**
 * The ingredient and cookware names `recipes` use, each with how many recipes use it (a recipe
 * naming one twice counts once), most used first. Spellings that differ only in case or accents
 * count as one name, written the way most recipes write it. Names Cooklang can't hold in a mention
 * (`St. Agur`, `salt, to taste`) are left out, since completing one would break the step's markup.
 * Each ingredient lists the units recipes give it (`flour`: `cups` in 12 recipes, `g` in 5), for
 * the unit completion after `%`.
 */
export function namesOf(recipes: readonly Recipe[]): Pick<LibraryNames, 'ingredients' | 'cookware'> {
  let found = namesMemo.get(recipes)
  if (found) {
    return found
  }
  /** A name counted once per recipe, its spellings tallied so the most common one is shown. */
  type Tally = { count: number; spellings: Map<string, number>; units: Map<string, Tally> }
  const entry = (map: Map<string, Tally>, key: string): Tally => {
    let t = map.get(key)
    if (!t) {
      t = { count: 0, spellings: new Map(), units: new Map() }
      map.set(key, t)
    }
    return t
  }
  const spell = (t: Tally, name: string) => t.spellings.set(name, (t.spellings.get(name) ?? 0) + 1)
  const best = (t: Tally) => [...t.spellings].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0]
  const ranked = (map: Map<string, Tally>, limit: number) =>
    [...map.values()].map((t) => ({ t, name: best(t) })).sort((a, b) => b.t.count - a.t.count || a.name.localeCompare(b.name)).slice(0, limit)
  const ingredients = new Map<string, Tally>()
  const cookware = new Map<string, Tally>()
  for (const recipe of recipes) {
    const seen = new Set<string>()
    for (const item of recipe.ingredientSections.flatMap((s) => s.items)) {
      const name = item.name.trim().replace(/\s+/g, ' ')
      if (!isMarkupName(name)) {
        continue
      }
      const key = nameKey(name)
      const t = entry(ingredients, key)
      if (!seen.has(key)) {
        seen.add(key)
        t.count++
      }
      spell(t, name)
      // A summed amount's mentions each name their unit; each unit counts once per recipe too.
      for (const unit of (item.parts?.map((p) => p.unit) ?? [item.unit]).map((u) => u.trim().replace(/\s+/g, ' ')).filter(Boolean)) {
        const u = entry(t.units, unit.toLowerCase())
        if (!seen.has(`${key}|${unit.toLowerCase()}`)) {
          seen.add(`${key}|${unit.toLowerCase()}`)
          u.count++
        }
        spell(u, unit)
      }
    }
    const seenCookware = new Set<string>()
    for (const name of recipe.cookware.map((c) => c.trim().replace(/\s+/g, ' '))) {
      if (isMarkupName(name)) {
        const t = entry(cookware, nameKey(name))
        if (!seenCookware.has(nameKey(name))) {
          seenCookware.add(nameKey(name))
          t.count++
        }
        spell(t, name)
      }
    }
  }
  const unitsOf = (t: Tally) => ranked(t.units, MAX_UNITS).map(({ t: u, name }) => ({ name, count: u.count }))
  found = {
    ingredients: ranked(ingredients, MAX_NAMES).map(({ t, name }) => ({ name, count: t.count, units: unitsOf(t) })),
    cookware: ranked(cookware, MAX_NAMES).map(({ t, name }) => ({ name, count: t.count }))
  }
  namesMemo.set(recipes, found)
  return found
}

function emptyAnswer(state: LibraryAnswer['state'], workspace: LibraryWorkspace | null, message: string): LibraryAnswer {
  return {
    state,
    workspace,
    message,
    revision: 0,
    files: 0,
    recipes: 0,
    matched: 0,
    rows: [],
    categories: [],
    category: null,
    problems: [],
    problemCount: 0,
    markupProblems: [],
    markupProblemCount: 0,
    truncated: false,
    keptThrough: null,
    updating: false
  }
}

function publicWorkspace(w: Workspace): LibraryWorkspace {
  return { id: w.id, name: w.name, path: w.path }
}

export default function activate(orca: OrcaWorkerApi): void {
  const indexes = new Map<string, RecipeIndex>()
  let workspace: Workspace | null = null
  /** The id the panel last named for `workspace`, which may be spelt differently from `workspace.list`'s. */
  let askedFor: string | null = null
  let watcher: { root: string; handle: FSWatcher } | null = null
  let timer: ReturnType<typeof setTimeout> | null = null
  let pick: (ArchivePick & { at: number }) | null = null
  /** The Paprika file the panel last opened, which Convert puts the new file beside when copies sit in several folders. */
  let lastOpened: { root: string; relPath: string } | null = null
  /** The file the plugin last had Orca open, of any format: recipe links take it to settle identical copies. */
  let recent: { root: string; relPath: string } | null = null
  /** Opens a file of `w` in Orca's editor and remembers it as the last opened. */
  async function openFile(w: { id: string; path: string }, relPath: string): Promise<void> {
    recent = { root: w.path, relPath }
    // Orca takes the path relative to the workspace.
    await orca.host.call('editor.open', { workspaceId: w.id, path: relPath })
  }
  const uploads = new Uploads<Workspace>()
  /** Folders whose kept index is being caught up after a switch back. */
  const catchingUp = new Set<string>()

  /** The index for a folder, newest last in the map so the oldest is dropped first. */
  function indexFor(root: string): RecipeIndex {
    let index = indexes.get(root)
    if (index) {
      indexes.delete(root)
    } else {
      index = new RecipeIndex(root)
    }
    indexes.set(root, index)
    while (indexes.size > KEPT_INDEXES) {
      indexes.delete(indexes.keys().next().value as string)
    }
    return index
  }

  function stopWatching(): void {
    if (timer) {
      clearTimeout(timer)
      timer = null
    }
    watcher?.handle.close()
    watcher = null
  }

  /** Watches the workspace's folder; changes to recipe files re-index it once they settle. */
  function watchFolder(w: Workspace): void {
    if (watcher?.root === w.path) {
      return
    }
    stopWatching()
    try {
      // The paths changed since the last pass; null when a change came without one, so the whole folder is walked.
      let changed: Set<string> | null = new Set()
      const handle = fileWatcher.watch(w.path, { recursive: true, persistent: false }, (_event, filename) => {
        if (filename && !mattersForIndex(filename)) {
          return
        }
        if (!filename) {
          changed = null
        } else {
          changed?.add(filename)
        }
        if (timer) {
          clearTimeout(timer)
        }
        timer = setTimeout(() => {
          timer = null
          const paths = changed
          changed = new Set()
          void reindex(w, paths ?? undefined)
        }, CHANGE_DEBOUNCE_MS)
      })
      handle.on('error', (error) => {
        orca.log(`Stopped watching ${w.path}: ${error.message}`)
        if (watcher?.handle === handle) {
          stopWatching()
        }
      })
      watcher = { root: w.path, handle }
    } catch (error) {
      // The list still works; it only won't follow changes until the panel asks again.
      orca.log(`Cannot watch ${w.path}: ${(error as Error).message}`)
    }
  }

  /** Indexes the workspace again: only `changed` (relative paths) when given, else the whole folder. */
  async function reindex(w: Workspace, changed?: Iterable<string>): Promise<void> {
    const index = indexFor(w.path)
    try {
      if ((await index.refresh(changed)) && workspace?.id === w.id) {
        orca.panels.post('library.changed', { workspaceId: w.id, revision: index.revision })
      }
    } catch (error) {
      orca.log(`Indexing ${w.path} failed: ${(error as Error).message}`)
    }
  }

  /**
   * Walks a kept index's folder again after a switch back, while the panel shows what it had. Tells
   * the panel when done even if nothing changed, since its answer said `updating`.
   */
  async function catchUp(w: Workspace, index: RecipeIndex): Promise<void> {
    catchingUp.add(w.path)
    try {
      await index.refresh()
    } catch (error) {
      orca.log(`Indexing ${w.path} failed: ${(error as Error).message}`)
    } finally {
      catchingUp.delete(w.path)
    }
    if (workspace?.path === w.path) {
      orca.panels.post('library.changed', { workspaceId: workspace.id, revision: index.revision })
    }
  }

  /** The workspace the panel names, or the focused one; its folder from `workspace.list`. */
  async function resolve(id: string | null | undefined): Promise<Workspace | null> {
    if (id === null) {
      return null
    }
    const wanted = id ?? (await orca.host.call('workspace.readContext'))?.workspaceId
    if (!wanted) {
      return null
    }
    if (workspace && (workspace.id === wanted || askedFor === wanted)) {
      return workspace
    }
    const { workspaces } = (await orca.host.call('workspace.list')) as { workspaces: HostWorkspace[] }
    const row = workspaces.find((w) => w.id === wanted) ?? workspaces.find((w) => wanted.endsWith(`::${w.path}`))
    if (!row) {
      return null
    }
    // `local` is this machine; null is a folder on it that names no host.
    return { id: row.id, name: row.name, path: row.path, local: row.hostId === null || row.hostId === 'local' }
  }

  function answer(index: RecipeIndex, w: Workspace, input: LibraryQuery): LibraryAnswer {
    const category = input.category && index.categories.some((c) => c.name === input.category) ? input.category : null
    const hits = arrange(filterRecipes(index.recipes, input.query, category), index.recipes, input, index.items)
    const used = usedByOf(index.items)
    const rows = hits.slice(0, Math.max(1, Math.min(input.limit, 500))).map((i) => rowOf(index.items[i], index.items[i].archive ? 0 : used.get(index.items[i].relPath)))
    return {
      state: 'ready',
      workspace: publicWorkspace(w),
      message: '',
      revision: index.revision,
      files: index.fileCount,
      recipes: index.items.length,
      matched: hits.length,
      rows,
      categories: index.categories.slice(0, 499),
      category,
      problems: index.problems.slice(0, MAX_PROBLEMS),
      problemCount: index.problems.length,
      markupProblems: index.markupProblems.slice(0, MAX_PROBLEMS).map(({ key, path, message }) => ({ key, path, message })),
      markupProblemCount: index.markupProblems.length,
      truncated: index.truncated,
      keptThrough: index.keptThrough,
      updating: catchingUp.has(w.path)
    }
  }

  orca.panels.handle('library.query', async (input) => {
    const w = await resolve(input.workspaceId)
    askedFor = input.workspaceId ?? null
    // Switching here from another folder, or from none: this folder went unwatched meanwhile.
    const switched = w?.path !== workspace?.path
    if (!w) {
      workspace = null
      stopWatching()
      return emptyAnswer('no-workspace', null, 'Open a workspace to see its recipes.')
    }
    workspace = w
    if (!w.local) {
      stopWatching()
      return emptyAnswer('remote', publicWorkspace(w), 'This workspace is on another machine. The library reads folders on this computer only.')
    }
    const index = indexFor(w.path)
    watchFolder(w)
    if (index.revision === 0 || input.rescan) {
      await index.refresh()
    } else if (switched && !catchingUp.has(w.path)) {
      void catchUp(w, index)
    }
    if (index.fileCount === 0 && !(await folderReadable(w.path))) {
      return emptyAnswer('unreadable', publicWorkspace(w), `The folder ${w.path} could not be read.`)
    }
    return answer(index, w, input)
  })

  orca.panels.handle('library.names', async (input): Promise<LibraryNames> => {
    const none = (state: LibraryNames['state']): LibraryNames => ({ state, revision: 0, ingredients: [], cookware: [], recipes: [] })
    const w = await resolve(input?.workspaceId)
    if (!w) {
      return none('no-workspace')
    }
    if (!w.local) {
      return none('remote')
    }
    const index = await readyIndex(w)
    if (!index) {
      return none('unreadable')
    }
    return { state: 'ready', revision: index.revision, ...namesOf(index.recipes), recipes: recipesOf(index.items) }
  })

  /** The index of a local workspace's folder, indexed first if nothing has asked yet; null when that failed. */
  async function readyIndex(w: Workspace): Promise<RecipeIndex | null> {
    const index = indexes.get(w.path) ?? indexFor(w.path)
    if (index.revision === 0) {
      try {
        await index.refresh()
      } catch (error) {
        orca.log(`Indexing ${w.path} failed: ${(error as Error).message}`)
        return null
      }
    }
    return index
  }

  orca.panels.handle('recipe.links', async (input) => {
    const w = await resolve(undefined)
    if (!w?.local) {
      return unresolvedLinks(input.references, LINK_REASONS.noWorkspace)
    }
    const index = await readyIndex(w)
    if (!index) {
      return unresolvedLinks(input.references, LINK_REASONS.unknownSelf)
    }
    return linksFor(w.path, index.items, input, recent?.root === w.path ? recent.relPath : null)
  })

  orca.panels.handle('recipe.follow', async ({ path: asked }) => {
    const w = await resolve(undefined)
    if (!w?.local) {
      return { opened: false, message: LINK_REASONS.noWorkspace }
    }
    const path = normalizePath(asked.replace(/\\/g, '/'))
    if (!path || !REFERENCE_EXTENSIONS.some((ext) => path.toLowerCase().endsWith(ext))) {
      return { opened: false, message: 'That link doesn’t lead to a recipe file.' }
    }
    if (!(await isFile(w.path, path))) {
      return { opened: false, message: `${path} is no longer in this workspace.` }
    }
    await openFile(w, path)
    return { opened: true, message: '' }
  })

  orca.panels.handle('library.open', async ({ key, edit }) => {
    const index = workspace ? indexes.get(workspace.path) : undefined
    const item = index?.item(key)
    if (!workspace || !index || !item) {
      return { opened: false, message: 'That recipe is no longer in this workspace.' }
    }
    if (item.format === 'paprika') {
      lastOpened = { root: workspace.path, relPath: item.relPath }
    }
    if (item.archive || edit) {
      const size = index.sizeOf(item.path) ?? -1
      const chosen: ArchivePick = { size, index: item.index, title: item.recipe.title, ...(edit ? { edit: true } : {}) }
      pick = { ...chosen, at: Date.now() }
      // A file already open in a tab follows it now; one opening asks with `library.selection`.
      orca.panels.post('library.select', chosen)
    }
    await openFile(workspace, item.relPath)
    return { opened: true, message: '' }
  })

  // Save printable page… embeds these; the answer is about 90 KB of Orca's 1 MiB.
  orca.panels.handle('print.fonts', async () => ({ fonts: await readPrintFonts() }))

  orca.panels.handle('library.selection', ({ size }) => {
    const found = pick
    if (!found || found.size !== size || Date.now() - found.at > PICK_TTL_MS) {
      return null
    }
    pick = null
    return { size: found.size, index: found.index, title: found.title, ...(found.edit ? { edit: true } : {}) }
  })

  orca.panels.handle('library.create', async ({ name }) => {
    if (!workspace?.local) {
      return { opened: false, path: '', message: 'Open a workspace on this computer first.' }
    }
    const title = name.trim()
    if (!title) {
      return { opened: false, path: '', message: 'Type a name for the recipe.' }
    }
    const path = newRecipePath(title)
    try {
      // `wx` never overwrites.
      await writeFile(join(workspace.path, path), newRecipe(title), { flag: 'wx' })
    } catch (error) {
      if ((error as { code?: string }).code === 'EEXIST') {
        return { opened: false, path, message: `${path} already exists. Pick another name.` }
      }
      throw error
    }
    await reindex(workspace)
    await openFile(workspace, path)
    return { opened: true, path, message: '' }
  })

  /** The focused workspace, when it's a folder on this computer Convert can write to; else why not. */
  async function convertTarget(): Promise<Workspace | string> {
    const w = await resolve(undefined)
    if (!w) {
      return 'Open a workspace first. Save as… can save the file anywhere.'
    }
    if (!w.local) {
      return 'This workspace is on another machine, and Convert writes to folders on this computer only. Save as… can save the file anywhere.'
    }
    return w
  }

  /** Where a Convert of `source` goes in `w`; indexes the folder first if the panel never has. */
  async function placeIn(w: Workspace, source: ConvertSource): Promise<ConvertPlace> {
    const index = indexes.get(w.path) ?? indexFor(w.path)
    if (index.revision === 0) {
      try {
        await index.refresh()
      } catch (error) {
        // Then nothing matches, and the file goes at the top level.
        orca.log(`Indexing ${w.path} failed: ${(error as Error).message}`)
      }
    }
    const picked = lastOpened?.root === w.path ? lastOpened.relPath : null
    return placeFor(index.items, (item) => index.sizeOf(item.path), source, picked)
  }

  orca.panels.handle('convert.place', async (source) => {
    const w = await convertTarget()
    if (typeof w === 'string') {
      return { place: null, workspace: '', message: w }
    }
    return { place: await placeIn(w, source), workspace: w.name, message: '' }
  })

  orca.panels.handle('convert.start', async (input) => {
    const none = { id: null, path: '', photo: null }
    const w = await convertTarget()
    if (typeof w === 'string') {
      return { ...none, place: null, message: w }
    }
    const place = await placeIn(w, input)
    const paths = convertPaths(place.folder, input.name, input.target, input.photo)
    if (!paths) {
      return { ...none, place, message: 'Type a name for the file.' }
    }
    const taken = await inUse(w.path, [paths.path, paths.photo])
    if (taken) {
      return { id: null, ...paths, place, message: takenMessage(taken) }
    }
    const id = uploads.start(w, paths, input)
    return { id, ...paths, place, message: '' }
  })

  orca.panels.handle('convert.part', ({ id, file, data }) => ({ received: uploads.part(id, file, data) }))

  orca.panels.handle('convert.finish', async ({ id }) => {
    const done = uploads.finish(id)
    const w = done.to
    const taken = await writeConversion(w.path, done.paths, done.recipe, done.photo)
    if (taken) {
      return { opened: false, ...done.paths, message: takenMessage(taken) }
    }
    // The watcher would catch it too; this lists it in the panel before the tab opens.
    if (indexes.has(w.path)) {
      await reindex(w, [done.paths.path])
    }
    await openFile(w, done.paths.path)
    return { opened: true, ...done.paths, message: '' }
  })

  deactivations.push(stopWatching)
}

async function folderReadable(path: string): Promise<boolean> {
  try {
    await readdir(path, { withFileTypes: true })
    return true
  } catch {
    return false
  }
}

const deactivations: (() => void)[] = []

export function deactivate(): void {
  for (const stop of deactivations.splice(0)) {
    stop()
  }
}
