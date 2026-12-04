/**
 * Convert to Cooklang or JSON, the worker's half: where the new file goes, the upload of what the
 * editor converted, and writing it. The editor converts (src/convert.ts, as Save as does) and sends
 * the text and photo in pieces, since Orca refuses a frame's message over 64 KiB; the worker picks
 * the folder, writes without overwriting, and opens the result (library/worker.ts).
 */

import { lstat, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { convertBase, fromBase64, TARGETS } from '../src/convert'
import type { ConvertPaths, ConvertPlace, ConvertSource, ConvertStart } from './protocol'
import type { LibraryItem } from './scan'

/** The most one Convert may upload: the recipe text and photo together. */
export const MAX_UPLOAD_BYTES = 64 * 1024 * 1024
/** How long an upload waits for its next piece before it's dropped. */
export const UPLOAD_TTL_MS = 5 * 60 * 1000
/** Uploads kept at once; a new one past this drops the oldest. */
const MAX_UPLOADS = 4

const PHOTO_EXTENSION = /^\.(jpg|jpeg|png|webp|gif)$/

/**
 * Where a Convert of `source` goes: beside the Paprika file the index holds with the same size and
 * the same title at the same position. Copies in several folders go beside the one the Recipes
 * panel last opened (`picked`), if it's one of them; otherwise, and when nothing matches, the new
 * file goes at the workspace's top level.
 */
export function placeFor(items: readonly LibraryItem[], sizeOf: (item: LibraryItem) => number | undefined, source: ConvertSource, picked: string | null): ConvertPlace {
  const matches = new Set<string>()
  for (const item of items) {
    if (item.format === 'paprika' && item.index === source.index && item.recipe.title === source.title && sizeOf(item) === source.size) {
      matches.add(item.relPath)
    }
  }
  const folders = new Set([...matches].map(folderOf))
  if (folders.size === 1) {
    const beside = picked && matches.has(picked) ? picked : [...matches].sort()[0]
    return { folder: folderOf(beside), beside, reason: 'found' }
  }
  if (picked && matches.has(picked)) {
    return { folder: folderOf(picked), beside: picked, reason: 'picked' }
  }
  return { folder: '', beside: null, reason: folders.size ? 'several' : 'missing' }
}

function folderOf(relPath: string): string {
  const slash = relPath.lastIndexOf('/')
  return slash < 0 ? '' : relPath.slice(0, slash)
}

/** The files a Convert named `name` writes in `folder`; null when the name leaves nothing to name a file. */
export function convertPaths(folder: string, name: string, target: ConvertStart['target'], photo: ConvertStart['photo']): ConvertPaths | null {
  const base = convertBase(name, target)
  if (!base) {
    return null
  }
  const at = (file: string) => (folder ? `${folder}/${file}` : file)
  return { path: at(base + TARGETS[target].extension), photo: photo ? at(base + photo.extension) : null }
}

/** The first of `relPaths` already in use under `root` (as a file, folder or link), or null. */
export async function inUse(root: string, relPaths: (string | null)[]): Promise<string | null> {
  for (const relPath of relPaths) {
    if (relPath && (await lstat(join(root, ...relPath.split('/'))).then(() => true, () => false))) {
      return relPath
    }
  }
  return null
}

/** Why a name can't be used, in a sentence. */
export function takenMessage(relPath: string): string {
  return `${relPath} already exists. Pick another name.`
}

type Upload<T> = {
  /** The workspace the upload writes to. */
  to: T
  paths: ConvertPaths
  expected: { recipe: number; photo: number }
  parts: { recipe: Uint8Array[]; photo: Uint8Array[] }
  received: { recipe: number; photo: number }
  at: number
}

/** Uploads in progress, by id, each to write in a workspace `T`. */
export class Uploads<T> {
  private uploads = new Map<string, Upload<T>>()
  private next = 0
  constructor(private readonly now: () => number = Date.now) {}

  /** Checks the sizes and starts an upload to write `paths` in `to`; throws on sizes it won't take. */
  start(to: T, paths: ConvertPaths, input: Pick<ConvertStart, 'textBytes' | 'photo'>): string {
    const photo = input.photo?.bytes ?? 0
    if (!isSize(input.textBytes) || !isSize(photo) || input.textBytes + photo > MAX_UPLOAD_BYTES) {
      throw new Error('That recipe is too large to convert here. Use Save as… instead.')
    }
    if (input.photo && !PHOTO_EXTENSION.test(input.photo.extension)) {
      throw new Error(`A photo can’t be saved as ${input.photo.extension}.`)
    }
    this.sweep()
    while (this.uploads.size >= MAX_UPLOADS) {
      this.uploads.delete(this.uploads.keys().next().value as string)
    }
    const id = `convert-${++this.next}-${this.now()}`
    this.uploads.set(id, {
      to,
      paths,
      expected: { recipe: input.textBytes, photo },
      parts: { recipe: [], photo: [] },
      received: { recipe: 0, photo: 0 },
      at: this.now()
    })
    return id
  }

  /** Adds a piece; returns the bytes of that file received so far. */
  part(id: string, file: 'recipe' | 'photo', data: string): number {
    const upload = this.get(id)
    if (file !== 'recipe' && file !== 'photo') {
      throw new Error(`Unknown file ${String(file)}.`)
    }
    const bytes = fromBase64(data)
    if (upload.received[file] + bytes.length > upload.expected[file]) {
      this.uploads.delete(id)
      throw new Error('The converted recipe came in longer than announced. Try again.')
    }
    upload.parts[file].push(bytes)
    upload.received[file] += bytes.length
    upload.at = this.now()
    return upload.received[file]
  }

  /** Ends an upload: its paths and bytes once every piece came in; throws otherwise. */
  finish(id: string): { to: T; paths: ConvertPaths; recipe: Uint8Array; photo: Uint8Array | null } {
    const upload = this.get(id)
    this.uploads.delete(id)
    if (upload.received.recipe !== upload.expected.recipe || upload.received.photo !== upload.expected.photo) {
      throw new Error('Part of the converted recipe never arrived. Try again.')
    }
    return { to: upload.to, paths: upload.paths, recipe: concat(upload.parts.recipe), photo: upload.paths.photo ? concat(upload.parts.photo) : null }
  }

  private get(id: string): Upload<T> {
    this.sweep()
    const upload = this.uploads.get(id)
    if (!upload) {
      throw new Error('That conversion waited too long and was dropped. Try again.')
    }
    return upload
  }

  private sweep(): void {
    for (const [id, upload] of this.uploads) {
      if (this.now() - upload.at > UPLOAD_TTL_MS) {
        this.uploads.delete(id)
      }
    }
  }
}

function isSize(n: unknown): n is number {
  return typeof n === 'number' && Number.isInteger(n) && n >= 0
}

function concat(chunks: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0))
  let at = 0
  for (const chunk of chunks) {
    out.set(chunk, at)
    at += chunk.length
  }
  return out
}

/**
 * Writes the recipe and its photo, never overwriting (`wx`): both or neither. Resolves with the
 * path already in use when one is taken, else null.
 */
export async function writeConversion(root: string, paths: ConvertPaths, recipe: Uint8Array, photo: Uint8Array | null): Promise<string | null> {
  const full = (relPath: string) => join(root, ...relPath.split('/'))
  try {
    await writeFile(full(paths.path), recipe, { flag: 'wx' })
  } catch (error) {
    if ((error as { code?: string }).code === 'EEXIST') {
      return paths.path
    }
    throw error
  }
  if (paths.photo && photo) {
    try {
      await writeFile(full(paths.photo), photo, { flag: 'wx' })
    } catch (error) {
      await rm(full(paths.path), { force: true })
      if ((error as { code?: string }).code === 'EEXIST') {
        return paths.photo
      }
      throw error
    }
  }
  return null
}
