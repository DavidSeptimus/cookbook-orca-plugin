/**
 * The recipe library's index of one folder: every recipe file under it, parsed with the editor's
 * own adapters. A refresh parses only files whose modification time or size changed since the last
 * one, and, given the paths a file watcher reported, looks only there instead of walking the folder.
 * Archives are read an entry at a time without decoding their photos. Past MAX_FILES, the files kept
 * are the first in path order, whatever order the folders were read in. scripts/bench-library.mjs
 * measures all of this.
 */

import { lstat, open, readdir, readFile, stat, type Stats } from 'node:fs/promises'
import { basename, join, relative, sep } from 'node:path'
import { formatForFile } from '../src/formats'
import type { ByteSource } from '../src/formats/types'
import type { Recipe, RecipeFile } from '../src/model'
import { categoriesOf } from '../src/search'
import { fingerprintText } from '../src/tab-memory'

/** Folders never searched: dependencies and build output. Hidden folders (`.git`, `.venv`) are skipped too. */
export const SKIPPED_FOLDERS = new Set(['node_modules', 'bower_components', 'dist', 'build', 'out', 'target', 'coverage', '__pycache__'])

/** More recipe files than this and the rest are left out, so a stray huge folder can't exhaust memory. */
export const MAX_FILES = 20000
/**
 * A file read whole bigger than this is listed as a problem instead of read. Parsing a Cooklang file
 * peaks at over 30 times its size (32 MB took 1.2 GB), and real recipes are kilobytes.
 */
export const MAX_FILE_BYTES = 16 * 1024 * 1024
/** Archives are read an entry at a time, so only the zip format's own 4 GB limit applies. */
export const MAX_ARCHIVE_BYTES = 0xffffffff
/** The most an archive's reader may ask for at once: its directory, or one entry. */
export const MAX_PIECE_BYTES = 256 * 1024 * 1024
const PARALLEL_READS = 8

const FORMAT_LABELS: Record<string, string> = { cooklang: 'Cooklang', 'schema-org': 'schema.org JSON', paprika: 'Paprika' }

export function skipsFolder(name: string): boolean {
  return name.startsWith('.') || SKIPPED_FOLDERS.has(name)
}

/**
 * Whether a changed path (relative to the root, either separator) can change the index: anything
 * outside hidden, dependency and build folders. Its name can't tell a file from a folder
 * (`recipes.old` may be either), so the index looks at the path itself (RecipeIndex.refresh).
 */
export function mattersForIndex(relPath: string): boolean {
  return !relPath.split(/[\\/]/).filter(Boolean).some(skipsFolder)
}

/**
 * Path order, the same on every run and machine: folder by folder (`a/z.cook` before `a-b/x.cook`),
 * A to Z ignoring case, then by case.
 */
export function byPath(a: string, b: string): number {
  return compareCodes(a.toLowerCase(), b.toLowerCase()) || compareCodes(a, b)
}

/** Compares by UTF-16 code, with `/` before every other character, so a folder's paths stay together. */
function compareCodes(a: string, b: string): number {
  const n = Math.min(a.length, b.length)
  for (let i = 0; i < n; i++) {
    const x = a.charCodeAt(i)
    const y = b.charCodeAt(i)
    if (x !== y) {
      return (x === 47 ? -1 : x) - (y === 47 ? -1 : y)
    }
  }
  return a.length - b.length
}

export type LibraryItem = {
  key: string
  /** Absolute path of the file. */
  path: string
  /** Relative to the root, with `/` separators. */
  relPath: string
  /** The adapter's id. */
  format: string
  formatLabel: string
  /** Which recipe of the file, 0 for a one-recipe file. */
  index: number
  /** The archive's file name, when the file is a `.paprikarecipes` archive. */
  archive: string | null
  /** The parsed recipe, without its image, kept for search. */
  recipe: Recipe
  /**
   * A Cooklang file's text as recipe links identify the open recipe by (src/recipe-links.ts): its
   * hash and its distinct lines' hashes, space-separated. Absent for other formats.
   */
  text?: { hash: string; lines: string }
  /** Markup problems in the file (Cooklang; src/formats/cooklang/issues.ts): how many, and the first one's message; absent or null when none. */
  markup?: { count: number; first: string } | null
}

type FileEntry = { relPath: string; mtimeMs: number; size: number; items: LibraryItem[]; error: string | null }

/** One pass: recipe files found, how many were parsed or dropped, folders read, and how long it took. */
export type ScanStats = { files: number; parsed: number; removed: number; folders: number; ms: number }

function isArchive(name: string): boolean {
  return name.toLowerCase().endsWith('.paprikarecipes')
}

/** Reads `path` piece by piece while `use` runs, then closes it. */
async function withFileSource<T>(path: string, size: number, use: (source: ByteSource) => Promise<T>): Promise<T> {
  const handle = await open(path, 'r')
  try {
    return await use({
      size,
      read: async (offset, length) => {
        if (length > MAX_PIECE_BYTES) {
          throw new Error('too large to index')
        }
        const buffer = new Uint8Array(Math.max(0, Math.min(length, size - offset)))
        let filled = 0
        while (filled < buffer.length) {
          const { bytesRead } = await handle.read(buffer, filled, buffer.length - filled, offset + filled)
          if (!bytesRead) {
            break
          }
          filled += bytesRead
        }
        return buffer.subarray(0, filled)
      }
    })
  } finally {
    await handle.close()
  }
}

function sizeLimit(name: string): number {
  const adapter = formatForFile(name)
  return adapter?.contentKind === 'bytes' && adapter.index ? MAX_ARCHIVE_BYTES : MAX_FILE_BYTES
}

/**
 * The recipe as the index keeps it, without its photo: embedded photos can be hundreds of kilobytes
 * each, and neither search nor the list uses them. A recipe parsed from text is copied, because it
 * holds onto the parser's working strings: the copy is about a third of the size.
 */
function indexed(recipe: Recipe, fromText: boolean): Recipe {
  const kept = { ...recipe, image: '' }
  return fromText ? structuredClone(kept) : kept
}

/** Reads one recipe file with its format's adapter; throws a readable error. */
async function parseFile(path: string, relPath: string, size: number): Promise<LibraryItem[]> {
  const name = basename(path)
  const adapter = formatForFile(name)
  if (!adapter) {
    return []
  }
  let markup: LibraryItem['markup'] = null
  let known: LibraryItem['text']
  let file: RecipeFile
  if (adapter.contentKind === 'text') {
    const text = await readFile(path, 'utf8')
    file = adapter.parse(text)
    if (adapter.id === 'cooklang') {
      const print = fingerprintText(text)
      known = { hash: print.hash, lines: print.lines.join(' ') }
    }
    const issues = adapter.issues?.(text) ?? []
    markup = issues.length ? { count: issues.length, first: issues[0].message } : null
  } else {
    file = adapter.index ? await withFileSource(path, size, adapter.index) : await adapter.parse(await readFile(path))
  }
  const archive = isArchive(name) ? name : null
  return file.recipes.map((recipe, index) => ({
    key: archive ? `${relPath}#${index}` : relPath,
    path,
    relPath,
    format: adapter.id,
    formatLabel: FORMAT_LABELS[adapter.id] ?? adapter.title,
    index,
    archive,
    recipe: indexed(recipe, adapter.contentKind === 'text'),
    markup,
    ...(known ? { text: known } : {})
  }))
}

/** Runs `work` on every item, at most `limit` at a time. */
async function eachLimited<T>(items: T[], limit: number, work: (item: T) => Promise<void>): Promise<void> {
  let next = 0
  const lane = async () => {
    while (next < items.length) {
      await work(items[next++])
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, lane))
}

type Found = { path: string; relPath: string; mtimeMs: number; size: number }

/** More changed folders than this to walk in one pass and the whole folder is walked instead. */
export const MAX_CHANGED_PATHS = 200

function isRecipeFileName(name: string): boolean {
  return !name.startsWith('.') && !!formatForFile(name)
}

/** Folders read at once: Node reads them on its four I/O threads, so more gain little. */
const PARALLEL_FOLDERS = 4
/** Changed paths looked at at once. */
const PARALLEL_STATS = 16

/**
 * Every recipe file under `start` (inside `root`), skipping hidden, dependency and build folders
 * and symbolic links. Past `limit` files it keeps the first `limit` in path order (byPath), so the
 * same files are kept whichever folders were read first; it still reads every folder to know.
 */
async function walk(root: string, start: string, limit: number): Promise<{ found: Found[]; truncated: boolean; read: number }> {
  let found: Found[] = []
  const folders = [start]
  let truncated = false
  let read = 0
  let reading = 0
  // Sorts and cuts to the limit; done whenever the list reaches twice the limit, so it never holds more.
  const trim = () => {
    found.sort((a, b) => byPath(a.relPath, b.relPath))
    found = found.slice(0, limit)
    truncated = true
  }
  const readFolder = async (folder: string) => {
    let entries
    try {
      entries = await readdir(folder, { withFileTypes: true })
    } catch {
      // A folder removed mid-walk or one we may not read: nothing in it to list.
      return
    }
    const files: string[] = []
    for (const entry of entries) {
      if (entry.isDirectory()) {
        if (!skipsFolder(entry.name)) {
          folders.push(join(folder, entry.name))
        }
      } else if (entry.isFile() && isRecipeFileName(entry.name)) {
        files.push(join(folder, entry.name))
      }
    }
    const stats = await Promise.all(files.map((path) => stat(path).catch(() => null)))
    files.forEach((path, i) => {
      const s = stats[i]
      if (s?.isFile()) {
        found.push({ path, relPath: relPathOf(root, path), mtimeMs: s.mtimeMs, size: s.size })
      }
    })
    if (found.length >= 2 * limit) {
      trim()
    }
  }
  // Starts reading folders, up to the limit at once, as each read ends; done when none is left.
  await new Promise<void>((done) => {
    const pump = () => {
      while (reading < PARALLEL_FOLDERS && folders.length) {
        const folder = folders.pop() as string
        read++
        reading++
        const next = () => {
          reading--
          pump()
        }
        readFolder(folder).then(next, next)
      }
      if (!reading) {
        done()
      }
    }
    pump()
  })
  if (found.length > limit) {
    trim()
  }
  return { found, truncated, read }
}

function relPathOf(root: string, path: string): string {
  return relative(root, path).split(sep).join('/')
}

/** The changed paths that aren't inside another one, with `/` separators. */
function outermost(relPaths: Iterable<string>): string[] {
  const all = new Set([...relPaths].map((p) => p.split(/[\\/]/).filter(Boolean).join('/')))
  return [...all].filter((p) => {
    const parts = p.split('/')
    return !parts.slice(0, -1).some((_, i) => all.has(parts.slice(0, i + 1).join('/')))
  })
}

/** Whether `relPath` is one of `paths` or inside one. */
function within(relPath: string, paths: Set<string>): boolean {
  for (let p = relPath; ; ) {
    if (paths.has(p)) {
      return true
    }
    const cut = p.lastIndexOf('/')
    if (cut < 0) {
      return false
    }
    p = p.slice(0, cut)
  }
}

export class RecipeIndex {
  readonly root: string
  /** The most recipe files kept: MAX_FILES, or fewer in tests. */
  readonly maxFiles: number
  revision = 0
  /** True when the folder holds more recipe files than `maxFiles`; the first in path order are kept. */
  truncated = false
  /** The last path kept, in path order, when truncated. */
  keptThrough: string | null = null
  /** Sorted by title, then path; `recipes[i]` is `items[i].recipe`. */
  items: LibraryItem[] = []
  recipes: Recipe[] = []
  categories: { name: string; count: number }[] = []
  problems: { path: string; message: string }[] = []
  /** Recipes whose files have markup problems, by path: the recipe's key and the first problem. */
  markupProblems: { key: string; path: string; message: string; count: number }[] = []
  fileCount = 0
  lastScan: ScanStats | null = null
  private files = new Map<string, FileEntry>()
  private running: Promise<boolean> | null = null
  private pendingWalk = false
  private pendingPaths = new Set<string>()
  /** Every indexed file's relative path and the folders above it; built when needed, dropped when the files change. */
  private known: Set<string> | null = null

  constructor(root: string, options: { maxFiles?: number } = {}) {
    this.root = root
    this.maxFiles = options.maxFiles ?? MAX_FILES
  }

  /** The item a row's key names. */
  item(key: string): LibraryItem | undefined {
    return this.items.find((item) => item.key === key)
  }

  /** The size of an indexed file, as last read. */
  sizeOf(path: string): number | undefined {
    return this.files.get(path)?.size
  }

  /**
   * Parses what changed and resolves true when the index changed. With `changed` (paths relative
   * to the root, as a file watcher names them) it looks only there, at what each path is now: a
   * recipe file is read again, a folder walked (whatever its name), and the files of an indexed path
   * that's gone or is no longer a folder or recipe file are dropped. Without it, or the first time,
   * it walks the whole folder. Calls made while one runs share a single further pass, so a burst of
   * changes costs at most two.
   */
  refresh(changed?: Iterable<string>): Promise<boolean> {
    if (!changed || this.revision === 0) {
      this.pendingWalk = true
    } else {
      for (const path of changed) {
        this.pendingPaths.add(path)
      }
    }
    if (this.running) {
      return this.running
    }
    this.running = (async () => {
      let changed = false
      try {
        while (this.pendingWalk || this.pendingPaths.size) {
          const paths = outermost(this.pendingPaths)
          const whole = this.pendingWalk || this.truncated || paths.includes('')
          this.pendingWalk = false
          this.pendingPaths.clear()
          changed = (whole ? await this.scanAll() : await this.scanPaths(paths)) || changed
        }
      } finally {
        this.running = null
      }
      return changed
    })()
    return this.running
  }

  private async scanAll(): Promise<boolean> {
    const started = Date.now()
    const { found, truncated, read } = await walk(this.root, this.root, this.maxFiles)
    const seen = new Set(found.map((f) => f.path))
    const removed = this.drop((path) => !seen.has(path))
    const parsed = await this.parseStale(found)
    this.lastScan = { files: found.length, parsed, removed, folders: read, ms: Date.now() - started }
    const keptThrough = truncated ? (found.at(-1)?.relPath ?? null) : null
    const changed = parsed > 0 || removed > 0 || truncated !== this.truncated || keptThrough !== this.keptThrough || this.revision === 0
    this.truncated = truncated
    this.keptThrough = keptThrough
    return changed && this.rebuild()
  }

  /**
   * Looks again only at `relPaths` (none inside another) and what's under them. Each is looked at
   * on disk, since a name can't tell a folder from a file; more than MAX_CHANGED_PATHS folders to
   * walk and the whole folder is walked instead.
   */
  private async scanPaths(relPaths: string[]): Promise<boolean> {
    const started = Date.now()
    // In or itself a hidden, dependency or build folder, or a hidden file: never indexed.
    const kept = relPaths.filter((relPath) => !relPath.split('/').some(skipsFolder))
    const stats = new Map<string, Stats | null>()
    await eachLimited(kept, PARALLEL_STATS, async (relPath) => {
      stats.set(relPath, await lstat(join(this.root, ...relPath.split('/'))).catch(() => null))
    })
    const found: Found[] = []
    const folders: string[] = []
    /** Paths whose indexed files are looked at again: kept if found, else dropped. */
    const scopes = new Set<string>()
    for (const relPath of kept) {
      const s = stats.get(relPath)
      const path = join(this.root, ...relPath.split('/'))
      if (s?.isDirectory()) {
        folders.push(path)
        scopes.add(relPath)
      } else if (s?.isFile() && isRecipeFileName(basename(path))) {
        found.push({ path, relPath, mtimeMs: s.mtimeMs, size: s.size })
        scopes.add(relPath)
      } else if (this.knownPaths().has(relPath)) {
        // An indexed file or folder that went, or became something the index doesn't read.
        scopes.add(relPath)
      }
    }
    if (folders.length > MAX_CHANGED_PATHS) {
      return this.scanAll()
    }
    let read = 0
    for (const folder of folders) {
      const sub = await walk(this.root, folder, this.maxFiles)
      if (sub.truncated) {
        return this.scanAll()
      }
      found.push(...sub.found)
      read += sub.read
    }
    const seen = new Set(found.map((f) => f.path))
    const removed = scopes.size ? this.drop((path, entry) => !seen.has(path) && within(entry.relPath, scopes)) : 0
    const parsed = await this.parseStale(found)
    if (this.files.size > this.maxFiles) {
      return this.scanAll()
    }
    this.lastScan = { files: this.files.size, parsed, removed, folders: read, ms: Date.now() - started }
    return (parsed > 0 || removed > 0) && this.rebuild()
  }

  /** The indexed files' relative paths and every folder above them. */
  private knownPaths(): Set<string> {
    if (!this.known) {
      const known = new Set<string>()
      for (const entry of this.files.values()) {
        for (let p = entry.relPath; p && !known.has(p); p = p.slice(0, Math.max(0, p.lastIndexOf('/')))) {
          known.add(p)
        }
      }
      this.known = known
    }
    return this.known
  }

  /** Forgets the files `gone` picks; returns how many. */
  private drop(gone: (path: string, entry: FileEntry) => boolean): number {
    let removed = 0
    for (const [path, entry] of [...this.files]) {
      if (gone(path, entry)) {
        this.files.delete(path)
        removed++
      }
    }
    if (removed) {
      this.known = null
    }
    return removed
  }

  /** Parses the found files that are new or changed since they were last read; returns how many. */
  private async parseStale(found: Found[]): Promise<number> {
    const stale = found.filter((f) => {
      const cached = this.files.get(f.path)
      return !cached || cached.mtimeMs !== f.mtimeMs || cached.size !== f.size
    })
    await eachLimited(stale, PARALLEL_READS, async (f) => {
      const base = { relPath: f.relPath, mtimeMs: f.mtimeMs, size: f.size }
      let entry: FileEntry
      if (f.size > sizeLimit(basename(f.path))) {
        entry = { ...base, items: [], error: 'too large to index' }
      } else {
        try {
          entry = { ...base, items: await parseFile(f.path, f.relPath, f.size), error: null }
        } catch (error) {
          entry = { ...base, items: [], error: (error as Error).message || String(error) }
        }
      }
      this.files.set(f.path, entry)
    })
    if (stale.length) {
      this.known = null
    }
    return stale.length
  }

  /** Rebuilds the sorted lists from the files; always true, for `return changed && this.rebuild()`. */
  private rebuild(): true {
    const items: LibraryItem[] = []
    const problems: { path: string; message: string }[] = []
    for (const entry of this.files.values()) {
      items.push(...entry.items)
      if (entry.error) {
        problems.push({ path: entry.relPath, message: entry.error })
      }
    }
    const collator = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true })
    items.sort((a, b) => collator.compare(a.recipe.title || '￿', b.recipe.title || '￿') || collator.compare(a.relPath, b.relPath) || a.index - b.index)
    problems.sort((a, b) => collator.compare(a.path, b.path))
    this.markupProblems = items
      .flatMap((item) => (item.markup ? [{ key: item.key, path: item.relPath, message: item.markup.first, count: item.markup.count }] : []))
      .sort((a, b) => collator.compare(a.path, b.path))
    this.items = items
    this.recipes = items.map((item) => item.recipe)
    this.categories = categoriesOf(this.recipes)
    this.problems = problems
    this.fileCount = this.files.size
    this.revision++
    return true
  }
}
