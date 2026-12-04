/**
 * The fonts of a saved printable page, read from the plugin's own assets/fonts when the page is
 * saved. The editor frame can't always read them itself (Orca's iframe fallback allows no fetch),
 * so it asks the worker, which Orca imports from the plugin's folder as a file: module.
 */

import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { toBase64 } from '../src/convert'
import { FONT_FACES, type FontFile } from '../src/print'

const FONTS = new URL('../assets/fonts/', import.meta.url)

/** Each bundled face with its file's bytes as base64. */
export async function readPrintFonts(): Promise<FontFile[]> {
  return Promise.all(
    FONT_FACES.map(async (face) => ({ ...face, base64: toBase64(await readFile(fileURLToPath(new URL(face.file, FONTS)))) }))
  )
}
