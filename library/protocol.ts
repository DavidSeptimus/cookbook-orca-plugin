// The Recipes panel <-> worker contract, declared once: library/panel.tsx, library/worker.ts and the
// archive editor (editor/library-link.ts) all read it.

import { safeFileName } from '../src/filename'
import type { Target } from '../src/convert'

/** One recipe in the list. */
export type LibraryRow = {
  /** The file's path relative to the workspace, plus `#n` for the nth recipe of an archive. */
  key: string
  title: string
  /** `Cooklang`, `schema.org JSON` or `Paprika`. */
  format: string
  /** The file's path relative to the workspace, with `/` separators. */
  path: string
  /** Up to two categories or tags. */
  tags: string[]
  /** The `.paprikarecipes` archive's file name, when the recipe is one of an archive's. */
  archive: string | null
  /** 1 to 5 stars, 0 when unrated. */
  rating: number
  favorite: boolean
  /** How many other recipes in the workspace link to this one (Cooklang references, `@./sauces/Hollandaise{}`); absent when none. */
  usedIn?: number
}

/** The list's order: `match` is by title, or best match first while searching; `rating` puts the highest rated first. */
export type LibrarySort = 'match' | 'rating'

export type LibraryWorkspace = { id: string; name: string; path: string }

export type LibraryAnswer = {
  /** `ready` lists the workspace's recipes; the others say why there is nothing to list. */
  state: 'ready' | 'no-workspace' | 'remote' | 'unreadable'
  workspace: LibraryWorkspace | null
  /** Why the state is not `ready`, in a sentence. */
  message: string
  /** Rises each time the index changes. */
  revision: number
  /** Recipe files found, archives counted once. */
  files: number
  /** Recipes indexed, each recipe of an archive counted. */
  recipes: number
  /** Recipes matching the search and category, of which `rows` are the first. */
  matched: number
  rows: LibraryRow[]
  /** Every category across the workspace's recipes, most used first. */
  categories: { name: string; count: number }[]
  /** The category the answer filtered by: null when none was asked or it no longer exists. */
  category: string | null
  /** Files that could not be read, the first few of them. */
  problems: { path: string; message: string }[]
  problemCount: number
  /**
   * Recipes whose markup reads other than its author probably meant (Cooklang; src/formats/cooklang/issues.ts),
   * the first few by path, each with its first problem; never errors.
   */
  markupProblems: { key: string; path: string; message: string }[]
  markupProblemCount: number
  /** True when the folder held more recipe files than the library indexes (`files` of them, the first in path order). */
  truncated: boolean
  /** When truncated, the last file kept in path order: folder by folder, A to Z ignoring case. */
  keptThrough: string | null
  /** True while the worker walks the folder again after a switch back; `library.changed` follows when it's done. */
  updating: boolean
}

export type LibraryQuery = {
  /** The workspace the panel heard about; undefined asks the worker to read the focused one. */
  workspaceId?: string | null
  query: string
  category: string | null
  /** How many rows to send. */
  limit: number
  /** Re-read the folder first (the panel's Re-index button). */
  rescan?: boolean
  /** Only recipes marked as favorites. */
  favorites?: boolean
  /** Only recipes whose files have markup problems. */
  problems?: boolean
  sort?: LibrarySort
}

/** The file New recipe writes for a recipe called `name`. */
export function newRecipePath(name: string): string {
  return `${safeFileName(name.trim())}.cook`
}

/**
 * Which recipe of a file the panel opened, for its editor: an archive selects the recipe, and with
 * `edit` (a recipe opened from the markup problems) the card starts in Edit.
 */
export type ArchivePick = { size: number; index: number; title: string; edit?: boolean }

/**
 * A Paprika recipe open in the editor, as Convert names it to the worker. The editor never learns
 * its file's path, so the worker looks for the file by its size and the recipe's title, as the
 * archive's editor does for a Recipes panel pick (editor/library-link.ts).
 */
export type ConvertSource = {
  /** The Paprika file's size in bytes. */
  size: number
  /** Which recipe of the file, 0 for a `.paprikarecipe`. */
  index: number
  title: string
}

/** Where Convert writes the new file, and why there. */
export type ConvertPlace = {
  /** The folder, relative to the workspace with `/` separators; '' is its top level. */
  folder: string
  /** The Paprika file the new one goes beside, relative to the workspace, when the worker found it. */
  beside: string | null
  /**
   * `found`: the Recipes panel's index has the file, in one folder. `picked`: copies sit in several
   * folders and the panel last opened one of them. `several`: copies in several folders, none opened
   * from the panel. `missing`: the index doesn't have it (outside the workspace, in a folder the
   * library skips, past its file limit, or changed since).
   */
  reason: 'found' | 'picked' | 'several' | 'missing'
}

/** Convert's file names: the recipe file and, for Cooklang with a photo, the photo beside it, relative to the workspace. */
export type ConvertPaths = { path: string; photo: string | null }

export type ConvertStart = ConvertSource & {
  target: Target
  /** The file name as typed, with or without the extension. */
  name: string
  /** The converted recipe's length in bytes (UTF-8). */
  textBytes: number
  /** The photo to write beside a Cooklang recipe. */
  photo: { extension: string; bytes: number } | null
}

/** The most one Convert uploads in a request: Orca refuses a frame's message over 64 KiB. */
export const CONVERT_CHUNK = 48000

/** Names used across the workspace's recipes, for the Edit view's completions (src/completion.ts). */
export type LibraryNames = {
  /** `ready` when the workspace's recipes were read; else the lists are empty. */
  state: LibraryAnswer['state']
  /** Rises each time the index changes, as in {@link LibraryAnswer}. */
  revision: number
  /**
   * Each name with how many recipes use it, most used first; only names Cooklang markup can hold.
   * `units`: the units recipes give that ingredient, with how many recipes do, most used first.
   */
  ingredients: { name: string; count: number; units: { name: string; count: number }[] }[]
  cookware: { name: string; count: number }[]
  /**
   * The workspace's Cooklang and schema.org JSON recipes (paths relative to the workspace, A to Z),
   * for completions after `@./`, which offer them relative to the open recipe; at most MAX_NAMES.
   */
  recipes: { path: string; title: string }[]
}

/** One recipe reference of the open recipe, as `recipe.links` resolves it. */
export type RecipeLink = {
  /** The path as written: `./sauces/Hollandaise`. */
  reference: string
  /** The recipe it leads to, relative to the workspace; null when it can't be followed. */
  path: string | null
  /** That recipe's title, '' when it has none or there is none. */
  title: string
  /** Why it can't be followed, in a sentence; '' when it can. */
  reason: string
}

export type RecipeLinks = {
  /** The open recipe's own file, relative to the workspace, when the worker could tell; send it back as `self`. */
  self: string | null
  /** How it knew (src/recipe-links.ts `identifyRecipe`). */
  how: 'hint' | 'exact' | 'similar' | 'none'
  links: RecipeLink[]
}

/** What the editor sends to have its recipe references resolved. */
export type RecipeLinksInput = {
  /** The open document's fingerprint (src/tab-memory.ts `fingerprintText`): its hash and line hashes. */
  doc: { hash: string; lines: string[] }
  /** The file an earlier answer found this document to be. */
  self?: string | null
  /** The references in the recipe, as written. */
  references: string[]
}

declare module 'orca' {
  interface PluginRequests {
    /** The ingredient and cookware names the focused workspace's recipes use, indexing it first if the panel never has. */
    'library.names': { input: { workspaceId?: string | null }; output: LibraryNames }
    /**
     * Where the open Cooklang recipe's references lead: finds the recipe's own file among the
     * focused workspace's (indexing it first if the panel never has), then each reference from its folder.
     */
    'recipe.links': { input: RecipeLinksInput; output: RecipeLinks }
    /** Opens a recipe a link leads to (a path `recipe.links` answered) in the recipe editor. */
    'recipe.follow': { input: { path: string }; output: { opened: boolean; message: string } }
    /** Indexes the workspace's folder if needed, then searches it. */
    'library.query': { input: LibraryQuery; output: LibraryAnswer }
    /** Opens a recipe's file in the recipe editor; an archive opens at that recipe, and `edit` opens the card in Edit. */
    'library.open': { input: { key: string; edit?: boolean }; output: { opened: boolean; message: string } }
    /** Writes a new Cooklang recipe titled `name`, from the plugin's template, as `<name>.cook` at the workspace's root, and opens it; never overwrites. */
    'library.create': { input: { name: string }; output: { opened: boolean; path: string; message: string } }
    /** The archive editor asks, once it has read an archive of `size` bytes, which recipe the panel opened it at. */
    'library.selection': { input: { size: number }; output: ArchivePick | null }
    /**
     * Convert to Cooklang or JSON: where the new file would go in the focused workspace. `place` is
     * null, with `message` saying why, when there is no workspace on this computer to write to.
     */
    'convert.place': { input: ConvertSource; output: { place: ConvertPlace | null; workspace: string; message: string } }
    /**
     * Starts a Convert: checks the name is free in the folder `convert.place` picks and returns an
     * upload id, or null with `message` saying why (a name in use, none typed, no workspace).
     */
    'convert.start': { input: ConvertStart; output: ConvertPaths & { id: string | null; place: ConvertPlace | null; message: string } }
    /** The next piece of a Convert's recipe text (UTF-8) or photo, as base64 of at most {@link CONVERT_CHUNK} characters. */
    'convert.part': { input: { id: string; file: 'recipe' | 'photo'; data: string }; output: { received: number } }
    /** Writes a Convert's files, never overwriting, and opens the recipe in the recipe editor. */
    'convert.finish': { input: { id: string }; output: ConvertPaths & { opened: boolean; message: string } }
  }
  interface PluginPanelEvents {
    /** The open workspace's recipes changed on disk and were indexed again, or a catch-up after a switch back ended. */
    'library.changed': { workspaceId: string; revision: number }
    /** The panel opened an archive at a recipe; an archive editor already showing it selects that recipe. */
    'library.select': ArchivePick
  }
}
