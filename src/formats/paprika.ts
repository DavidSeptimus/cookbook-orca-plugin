/**
 * Paprika exports, read-only: `.paprikarecipe` is one recipe as gzipped JSON, `.paprikarecipes`
 * a zip of those. Decompression uses the platform's `DecompressionStream`; nothing is fetched.
 */

import { headingTitle, isHeadingLine, parseIngredientLine } from '../ingredient-line'
import { emptyRecipe, keepSections, ratingOf, textTokens } from '../model'
import type { IngredientSection, Recipe, RecipeFile, StepSection } from '../model'
import type { ByteSource, BytesFormatAdapter } from './types'

type PaprikaRecipe = {
  name?: string
  description?: string
  ingredients?: string
  directions?: string
  notes?: string
  servings?: string
  prep_time?: string
  cook_time?: string
  total_time?: string
  source?: string
  source_url?: string
  categories?: string[]
  photo_data?: string | null
  image_url?: string | null
  difficulty?: string
  /** 0 to 5 stars; 0 is unrated. */
  rating?: number
}

/** Inflates through the platform's stream, chunk by chunk (a Blob or Response would hold native copies until collected). */
async function inflate(bytes: Uint8Array, format: 'gzip' | 'deflate-raw'): Promise<Uint8Array> {
  const stream = new DecompressionStream(format)
  const writer = stream.writable.getWriter()
  // Damaged data fails the read below; these would only repeat it.
  writer.write(bytes as BufferSource).catch(() => {})
  writer.close().catch(() => {})
  const reader = stream.readable.getReader()
  const chunks: Uint8Array[] = []
  let length = 0
  for (let next = await reader.read(); !next.done; next = await reader.read()) {
    chunks.push(next.value)
    length += next.value.length
  }
  if (chunks.length === 1) {
    return chunks[0]
  }
  const out = new Uint8Array(length)
  let o = 0
  for (const chunk of chunks) {
    out.set(chunk, o)
    o += chunk.length
  }
  return out
}

const isGzip = (b: Uint8Array) => b.length > 2 && b[0] === 0x1f && b[1] === 0x8b
const isZip = (b: Uint8Array) => b.length > 4 && b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04

export type ZipEntry = { name: string; data: Uint8Array }

export function bytesSource(bytes: Uint8Array): ByteSource {
  return { size: bytes.length, read: async (offset, length) => bytes.subarray(offset, offset + length) }
}

const viewOf = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength)

/** An entry as stored: `data()` inflates it. */
type StoredEntry = { name: string; data(): Promise<Uint8Array> }

/**
 * A zip's entries one at a time, found through its central directory; stored and deflated entries
 * only, as Paprika writes. Only the directory and the entries being read are in memory.
 */
async function* zipEntries(source: ByteSource): AsyncGenerator<StoredEntry> {
  const tailLength = Math.min(source.size, 22 + 0xffff)
  const tail = await source.read(source.size - tailLength, tailLength)
  const tailView = viewOf(tail)
  let eocd = -1
  for (let i = tail.length - 22; i >= 0; i--) {
    if (tailView.getUint32(i, true) === 0x06054b50) {
      eocd = i
      break
    }
  }
  if (eocd < 0) {
    throw new Error('This archive is damaged: no zip directory found.')
  }
  const count = tailView.getUint16(eocd + 10, true)
  const directory = await source.read(tailView.getUint32(eocd + 16, true), tailView.getUint32(eocd + 12, true))
  const view = viewOf(directory)
  const decoder = new TextDecoder()
  let p = 0
  for (let n = 0; n < count; n++) {
    if (p + 46 > directory.length || view.getUint32(p, true) !== 0x02014b50) {
      throw new Error('This archive is damaged: bad zip directory entry.')
    }
    const method = view.getUint16(p + 10, true)
    const compressedSize = view.getUint32(p + 20, true)
    const nameLength = view.getUint16(p + 28, true)
    const extraLength = view.getUint16(p + 30, true)
    const commentLength = view.getUint16(p + 32, true)
    const localOffset = view.getUint32(p + 42, true)
    const name = decoder.decode(directory.subarray(p + 46, p + 46 + nameLength))
    p += 46 + nameLength + extraLength + commentLength
    if (name.endsWith('/')) {
      continue
    }
    if (method !== 0 && method !== 8) {
      throw new Error(`${name} uses zip compression method ${method}, which this reader does not support.`)
    }
    const local = viewOf(await source.read(localOffset, 30))
    const start = localOffset + 30 + local.getUint16(26, true) + local.getUint16(28, true)
    const raw = await source.read(start, compressedSize)
    yield { name, data: async () => (method === 0 ? raw : inflate(raw, 'deflate-raw')) }
  }
}

/** Every entry of a zip in memory. */
export async function unzip(bytes: Uint8Array): Promise<ZipEntry[]> {
  const entries: ZipEntry[] = []
  for await (const entry of zipEntries(bytesSource(bytes))) {
    entries.push({ name: entry.name, data: await entry.data() })
  }
  return entries
}

function lines(text: string | undefined): string[] {
  return (text ?? '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
}

function imageUrl(photo: string | null | undefined): string {
  if (!photo) {
    return ''
  }
  const type = photo.startsWith('iVBOR') ? 'image/png' : photo.startsWith('UklGR') ? 'image/webp' : 'image/jpeg'
  return `data:${type};base64,${photo.replace(/\s+/g, '')}`
}

export function paprikaToRecipe(p: PaprikaRecipe, prefix = ''): Recipe {
  const r = emptyRecipe()
  r.title = (p.name ?? '').trim()
  r.description = (p.description ?? '').trim()
  r.servings = (p.servings ?? '').trim()
  r.prepTime = (p.prep_time ?? '').trim()
  r.cookTime = (p.cook_time ?? '').trim()
  r.totalTime = (p.total_time ?? '').trim()
  const sourceUrl = (p.source_url ?? '').trim()
  r.sourceUrl = /^https?:\/\//i.test(sourceUrl) ? sourceUrl : ''
  r.source = (p.source ?? '').trim()
  r.tags = (p.categories ?? []).filter((c) => typeof c === 'string' && c.trim())
  // Shown read-only; Paprika recipes are never marked favorite here.
  r.rating = ratingOf(p.rating)
  // The photo itself, or the link Paprika saved it from (kept for Save as; the card draws only embedded photos).
  const imageLink = (p.image_url ?? '').trim()
  r.image = imageUrl(p.photo_data) || (/^https?:\/\//i.test(imageLink) ? imageLink : '')

  const ingredientSections: IngredientSection[] = [{ id: `${prefix}ingredients:0`, title: '', items: [] }]
  lines(p.ingredients).forEach((line, i) => {
    if (isHeadingLine(line)) {
      ingredientSections.push({ id: `${prefix}ingredients:${ingredientSections.length}`, title: headingTitle(line), items: [] })
      return
    }
    ingredientSections[ingredientSections.length - 1].items.push({
      id: `${prefix}ingredient:${i}`,
      ...parseIngredientLine(line),
      optional: false,
      fixed: false,
      raw: line,
      quantityEditable: false
    })
  })
  r.ingredientSections = keepSections(ingredientSections, (s) => s.items.length)

  const stepSections: StepSection[] = [{ id: `${prefix}section:0`, title: '', steps: [] }]
  let n = 0
  for (const line of lines(p.directions)) {
    if (isHeadingLine(line)) {
      stepSections.push({ id: `${prefix}section:${stepSections.length}`, title: headingTitle(line), steps: [] })
      continue
    }
    const text = line.replace(/^\d+[.)]\s+/, '')
    stepSections[stepSections.length - 1].steps.push({ id: `${prefix}step:${n++}`, source: text, tokens: textTokens(text) })
  }
  r.stepSections = keepSections(stepSections, (s) => s.steps.length)
  r.notes = (p.notes ?? '')
    .split(/\r?\n\s*\r?\n/)
    .map((t) => t.trim())
    .filter(Boolean)
    .map((text, i) => ({ id: `${prefix}note:${i}`, text }))
  return r
}

const QUOTE = 0x22
const NULL = new TextEncoder().encode('null')
const PHOTO_KEYS = ['"photo_data"', '"data"'].map((k) => new TextEncoder().encode(k))

function at(bytes: Uint8Array, pattern: Uint8Array, i: number): boolean {
  for (let j = 0; j < pattern.length; j++) {
    if (bytes[i + j] !== pattern[j]) {
      return false
    }
  }
  return true
}

/**
 * The recipe's JSON with its photos (`photo_data`, and `data` in `photos`) set to null, cut out of
 * the bytes before they become text: a photo is most of a recipe's size. Base64 holds no quote, so
 * a photo ends at the next one.
 */
export function withoutPhotos(json: Uint8Array): Uint8Array {
  const kept: Uint8Array[] = []
  let from = 0
  let i = json.indexOf(QUOTE)
  while (i >= 0) {
    const key = PHOTO_KEYS.find((k) => at(json, k, i))
    if (!key) {
      i = json.indexOf(QUOTE, i + 1)
      continue
    }
    let v = i + key.length
    while (json[v] === 0x20 || json[v] === 0x0a || json[v] === 0x0d || json[v] === 0x09 || json[v] === 0x3a) {
      v++
    }
    const end = json[v] === QUOTE ? json.indexOf(QUOTE, v + 1) : -1
    if (end < 0) {
      i = json.indexOf(QUOTE, i + 1)
      continue
    }
    kept.push(json.subarray(from, v), NULL)
    from = end + 1
    i = json.indexOf(QUOTE, from)
  }
  if (!kept.length) {
    return json
  }
  kept.push(json.subarray(from))
  const out = new Uint8Array(kept.reduce((n, part) => n + part.length, 0))
  let o = 0
  for (const part of kept) {
    out.set(part, o)
    o += part.length
  }
  return out
}

export type PaprikaOptions = {
  /** False leaves photos out without decoding them, for the library's index. Default true. */
  photos?: boolean
}

function parseJson(json: Uint8Array): unknown {
  return JSON.parse(new TextDecoder().decode(json))
}

async function readRecipe(data: Uint8Array, prefix: string, options: PaprikaOptions): Promise<Recipe> {
  const json = isGzip(data) ? await inflate(data, 'gzip') : data
  let parsed: unknown
  try {
    if (options.photos === false) {
      try {
        parsed = parseJson(withoutPhotos(json))
      } catch {
        // A cut in the wrong place: the whole text still says what the recipe is.
        parsed = parseJson(json)
      }
    } else {
      parsed = parseJson(json)
    }
  } catch {
    throw new Error('not a Paprika recipe (the JSON inside could not be read)')
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('not a Paprika recipe')
  }
  return paprikaToRecipe(parsed as PaprikaRecipe, prefix)
}

const PARALLEL_ENTRIES = 4

/** The archive's recipe entries in order, numbered, leaving out macOS resource forks. */
async function* numbered(entries: AsyncGenerator<StoredEntry>): AsyncGenerator<{ n: number; entry: StoredEntry }> {
  let n = 0
  for await (const entry of entries) {
    if (!entry.name.startsWith('__MACOSX/')) {
      yield { n: n++, entry }
    }
  }
}

/** A `.paprikarecipe`, or a `.paprikarecipes` archive read a few entries at a time. */
export async function readPaprika(source: ByteSource, options: PaprikaOptions = {}): Promise<RecipeFile> {
  if (!source.size) {
    throw new Error('This file is empty.')
  }
  if (!isZip(await source.read(0, 5))) {
    return { recipes: [await readRecipe(await source.read(0, source.size), '', options)], warnings: [] }
  }
  // Decompressing is most of the time, and runs off the main thread: a few entries at once go faster.
  const read: (Recipe | string)[] = []
  const entries = numbered(zipEntries(source))
  const lane = async () => {
    for (let next = await entries.next(); !next.done; next = await entries.next()) {
      const { n, entry } = next.value
      try {
        read[n] = await readRecipe(await entry.data(), `r${n}/`, options)
      } catch (error) {
        read[n] = `${entry.name}: ${(error as Error).message}`
      }
    }
  }
  await Promise.all(Array.from({ length: PARALLEL_ENTRIES }, lane))
  const recipes = read.filter((r): r is Recipe => typeof r !== 'string')
  const warnings = read.filter((r): r is string => typeof r === 'string')
  if (!recipes.length) {
    throw new Error(warnings.length ? `No recipe in this archive could be read. ${warnings.join(' ')}` : 'This archive holds no recipes.')
  }
  return { recipes, warnings }
}

export function parsePaprika(bytes: Uint8Array): Promise<RecipeFile> {
  return readPaprika(bytesSource(bytes))
}

export const paprika: BytesFormatAdapter = {
  id: 'paprika',
  title: 'Paprika export',
  extensions: ['.paprikarecipe', '.paprikarecipes'],
  contentKind: 'bytes',
  parse: parsePaprika,
  index: (source) => readPaprika(source, { photos: false })
}
