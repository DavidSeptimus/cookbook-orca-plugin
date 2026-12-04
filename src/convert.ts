/**
 * Save as…: a recipe from the model written as a new Cooklang or schema.org JSON file, or a whole
 * archive as one zip of them. The source file is never touched; Orca's save dialog writes the
 * result. Pure functions, so the tests run them on the samples.
 */

import { cooklang } from './formats/cooklang'
import { schemaOrg } from './formats/schema-org'
import type { SerializeOptions, TextFormatAdapter } from './formats/types'
import type { Recipe } from './model'
import { zip, zipSize, type ZipFile } from './zip'
import { safeFileName } from './filename'

export { safeFileName }

export type Target = 'cooklang' | 'schema-org'

export const TARGETS: Record<Target, { label: string; short: string; extension: string; mime: string; adapter: TextFormatAdapter }> = {
  cooklang: { label: 'Cooklang', short: 'Cooklang', extension: '.cook', mime: 'text/plain', adapter: cooklang },
  'schema-org': { label: 'schema.org JSON', short: 'JSON', extension: '.recipe.json', mime: 'application/ld+json', adapter: schemaOrg }
}

/** The most Orca's save dialog takes at once. */
export const SAVE_LIMIT = 64 * 1024 * 1024

/** The notes file in a zip, when anything didn't carry over. */
export const NOTES_FILE = 'conversion-notes.txt'

/** Names unique without regard to case: `Pancakes`, `Pancakes (2)`. */
export function uniqueNames(names: string[]): string[] {
  const seen = new Set<string>()
  return names.map((name) => {
    let candidate = name
    for (let n = 2; seen.has(candidate.toLowerCase()); n++) {
      candidate = `${name} (${n})`
    }
    seen.add(candidate.toLowerCase())
    return candidate
  })
}

export type Photo = { bytes: Uint8Array; extension: string; mime: string }

const PHOTO_EXTENSIONS: Record<string, string> = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/gif': '.gif' }

const PHOTO_URL = /^data:(image\/[\w.+-]+);base64,/

/** The file extension of the embedded photo, without decoding it; null for none or a link. */
export function photoExtension(recipe: Recipe): string | null {
  const m = recipe.image.match(PHOTO_URL)
  return m ? (PHOTO_EXTENSIONS[m[1]] ?? '.jpg') : null
}

/** The embedded photo (a `data:` URL, as Paprika's are) as bytes; null for none or a link. */
export function photoOf(recipe: Recipe): Photo | null {
  const m = recipe.image.match(PHOTO_URL)
  if (!m) {
    return null
  }
  try {
    return { bytes: fromBase64(recipe.image.slice(m[0].length).replace(/\s+/g, '')), extension: PHOTO_EXTENSIONS[m[1]] ?? '.jpg', mime: m[1] }
  } catch {
    return null
  }
}

export type Converted = { name: string; text: string; notices: string[] }

/**
 * The base of a file name the person typed for Convert: the target's extension dropped if they
 * typed it, characters a file name can't hold removed (see {@link safeFileName}). Empty when there
 * is nothing left to name the file.
 */
export function convertBase(typed: string, target: Target): string {
  let name = typed.trim()
  const extensions = target === 'cooklang' ? ['.cook'] : ['.recipe.json', '.json']
  for (const extension of extensions) {
    if (name.toLowerCase().endsWith(extension)) {
      name = name.slice(0, -extension.length).trim()
      break
    }
  }
  return name.replace(/[\s.]+/g, '') ? safeFileName(name) : ''
}

/** What Convert writes: the recipe file's text and, for Cooklang, the photo to put beside it. */
export type Conversion = { text: string; notices: string[]; photo: Photo | null }

/**
 * A recipe converted for Convert to Cooklang or JSON. Cooklang keeps the photo as a file beside the
 * recipe with the same name (`Lemon Tart.cook`, `Lemon Tart.jpg`); JSON does what Save as does,
 * embedding a small photo and leaving a big one out.
 */
export function convertForWorkspace(recipe: Recipe, target: Target, base: string): Conversion {
  const photo = target === 'cooklang' ? photoOf(recipe) : null
  const converted = convertRecipe(recipe, target, { photoFile: photo ? base + photo.extension : undefined }, base)
  return { text: converted.text, notices: converted.notices, photo }
}

/** Bytes as base64, for JSON. */
export function toBase64(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  }
  return btoa(binary)
}

/** Base64 back to bytes; throws on anything that isn't base64. */
export function fromBase64(text: string): Uint8Array {
  const binary = atob(text)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i)
  }
  return bytes
}

export function convertRecipe(recipe: Recipe, target: Target, options: SerializeOptions = {}, base = safeFileName(recipe.title)): Converted {
  const t = TARGETS[target]
  const serialize = t.adapter.serialize
  if (!serialize) {
    throw new Error(`${t.label} can’t be written.`)
  }
  const { text, notices } = serialize(recipe, options)
  return { name: base + t.extension, text, notices }
}

export type Archive = {
  bytes: Uint8Array
  recipes: number
  photos: number
  /** Everything that didn't carry over, each line starting with the recipe's title. */
  notices: string[]
  /** Photos were left out to stay under {@link SAVE_LIMIT}. */
  photosDropped: boolean
}

function files(recipes: Recipe[], target: Target, withPhotos: boolean): { files: ZipFile[]; photos: number; notices: string[] } {
  const encoder = new TextEncoder()
  const bases = uniqueNames(recipes.map((r) => safeFileName(r.title)))
  const out: ZipFile[] = []
  const notices: string[] = []
  let photos = 0
  recipes.forEach((recipe, i) => {
    const photo = withPhotos ? photoOf(recipe) : null
    const source = withPhotos || !recipe.image.startsWith('data:') ? recipe : { ...recipe, image: '' }
    // Cooklang's convention: the photo beside the recipe, with the same name.
    const photoFile = photo ? bases[i] + photo.extension : undefined
    const converted = convertRecipe(source, target, { photoFile }, bases[i])
    out.push({ name: converted.name, data: encoder.encode(converted.text) })
    if (photo && photoFile) {
      out.push({ name: photoFile, data: photo.bytes })
      photos++
    }
    notices.push(...converted.notices.map((n) => `${recipe.title || 'Untitled recipe'}: ${n}`))
  })
  return { files: out, photos, notices }
}

function notesFile(notices: string[], target: Target): ZipFile {
  const text = [`Saved as ${TARGETS[target].label}. What didn’t carry over or had to change:`, '', ...notices.map((n) => `- ${n}`), ''].join('\n')
  return { name: NOTES_FILE, data: new TextEncoder().encode(text) }
}

const mb = (bytes: number) => `${Math.ceil(bytes / (1024 * 1024))} MB`

/**
 * Every recipe as one zip: one file per recipe, named after its title (made unique), with its
 * photo beside it under the same name, and {@link NOTES_FILE} when anything didn't carry over.
 * Over `limit` with photos, photos are left out (and the notes say so); over it without, it throws.
 */
export function convertAll(recipes: Recipe[], target: Target, options: { limit?: number; when?: Date } = {}): Archive {
  const limit = options.limit ?? SAVE_LIMIT
  let built = files(recipes, target, true)
  let notices = built.notices
  let photosDropped = false
  const size = (f: ZipFile[]) => zipSize(notices.length ? [...f, notesFile(notices, target)] : f)
  if (built.photos && size(built.files) > limit) {
    const withPhotos = size(built.files)
    built = files(recipes, target, false)
    photosDropped = true
    notices = [`Photos left out: with them the zip would be ${mb(withPhotos)}, over the ${mb(limit)} Orca can save at once. Each recipe’s photo is still in Paprika.`, ...built.notices]
  }
  if (size(built.files) > limit) {
    throw new Error(`These ${recipes.length} recipes come to ${mb(size(built.files))}${photosDropped ? ' even without photos' : ''}, over the ${mb(limit)} Orca can save at once. Export fewer recipes at a time from Paprika.`)
  }
  const all = notices.length ? [...built.files, notesFile(notices, target)] : built.files
  return { bytes: zip(all, options.when), recipes: recipes.length, photos: built.photos, notices, photosDropped }
}
