import type { EditFeatures, Recipe, RecipeEdit, RecipeFile } from '../model'
import type { MarkupIssue } from './cooklang/issues'

/**
 * One recipe file format. A new format is one adapter: add it to `formats/index.ts`, give it an
 * editor entry that calls `run(adapter)` and list that entry under `customEditors` in the manifest
 * (a test checks the three agree).
 */
export type FormatAdapter = TextFormatAdapter | BytesFormatAdapter

type AdapterBase = {
  /** Matches the `customEditors[].id` that opens this format. */
  id: string
  /** Shown in the card, e.g. `Cooklang`. */
  title: string
  /** File-name suffixes with the dot, longest match wins, as in the manifest. */
  extensions: string[]
}

export type TextFormatAdapter = AdapterBase & {
  contentKind: 'text'
  /** Throws a readable `Error` when the text is not a recipe of this format. */
  parse(text: string): RecipeFile
  /**
   * Present for formats the card edits. Applies one edit to `text` and returns the new text,
   * touching only what the edit changes, or `text` itself when nothing changed.
   */
  edit?: {
    features: EditFeatures
    apply(text: string, edit: RecipeEdit): string
  }
  /**
   * Present for formats whose markup can read other than its author meant (Cooklang): the text's
   * markup problems, never errors, kept apart from `RecipeFile.warnings`.
   */
  issues?(text: string): MarkupIssue[]
  /**
   * Present for formats a recipe can be saved as. Writes a whole recipe from the model as a new
   * file, saying in `notices` what didn't carry over.
   */
  serialize?(recipe: Recipe, options?: SerializeOptions): Serialized
}

export type SerializeOptions = {
  /** The recipe's photo is saved beside it under this file name (as in a zip), so the recipe can point to it. */
  photoFile?: string
}

export type Serialized = {
  text: string
  /** What didn't carry over or had to change, in words for the person saving. */
  notices: string[]
}

/** Random access to a file's bytes: one already in memory, or one read piece by piece from disk. */
export type ByteSource = { size: number; read(offset: number, length: number): Promise<Uint8Array> }

export type BytesFormatAdapter = AdapterBase & {
  contentKind: 'bytes'
  /** Read-only formats; may be async (decompression). */
  parse(bytes: Uint8Array): Promise<RecipeFile>
  /**
   * Present when the Recipes panel's index can read the file piece by piece instead of whole, and
   * leave photos out without decoding them (an archive of photos can be hundreds of megabytes).
   */
  index?(source: ByteSource): Promise<RecipeFile>
}
