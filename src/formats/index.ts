import { cooklang } from './cooklang'
import { paprika } from './paprika'
import { schemaOrg } from './schema-org'
import type { FormatAdapter } from './types'

/** Every format the plugin opens. Adding one: write its adapter and list it here. */
export const formats: FormatAdapter[] = [cooklang, schemaOrg, paprika]

/** The adapter for a file name, by its longest matching suffix. */
export function formatForFile(fileName: string): FormatAdapter | undefined {
  const lower = fileName.toLowerCase()
  let best: { adapter: FormatAdapter; length: number } | undefined
  for (const adapter of formats) {
    for (const ext of adapter.extensions) {
      if (lower.endsWith(ext) && lower.length > ext.length && (!best || ext.length > best.length)) {
        best = { adapter, length: ext.length }
      }
    }
  }
  return best?.adapter
}

export { cooklang, paprika, schemaOrg }
export type { FormatAdapter }
