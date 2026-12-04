/** The only code that talks to Orca's document: sends edits, keeps unsaved ones, merges outside writes. */

import type { EditorContent, EditorSession } from 'orca/frame'
import type { BytesFormatAdapter, TextFormatAdapter } from '../src/formats/types'
import { mergeText } from '../src/merge'

function documentApi() {
  const api = globalThis.orca?.document
  if (!api) {
    throw new Error('This file runs as a custom editor inside Orca.')
  }
  return api
}

/** A text recipe: the session value is the file's text; edits are whole new texts. */
export function startText(adapter: TextFormatAdapter): Promise<EditorSession<string>> {
  const isValid = (text: string) => {
    try {
      adapter.parse(text)
      return true
    } catch {
      return false
    }
  }
  return documentApi().session<string>({
    merge: (base, outside, mine) => mergeText(base, outside, mine, isValid)
  })
}

/**
 * Orca asks the frame for its pending edits before every save: Cmd/Ctrl+S (which Orca's frame
 * preload forwards from inside the editor), auto-save, and naming a new file. A field still being
 * typed in commits on blur or Enter, so its edit hasn't reached the session yet and Orca would save
 * without it. `commit` sends it, then the session sends everything waiting; Orca waits for both.
 */
export function commitBeforeSave(session: EditorSession<string>, commit: () => void): { dispose(): void } {
  const frame = globalThis.orca
  if (!frame?.on) {
    return { dispose: () => undefined }
  }
  return frame.on('editor.flush', () => {
    if (session.readOnly) {
      return undefined
    }
    commit()
    return session.flush()
  })
}

function toBytes(content: EditorContent): Uint8Array {
  return content.kind === 'bytes' ? new Uint8Array(content.bytes) : new TextEncoder().encode(content.text)
}

/** A read-only binary recipe; the card never calls `change`. */
export function startBytes(_adapter: BytesFormatAdapter): Promise<EditorSession<Uint8Array>> {
  return documentApi().session<Uint8Array>({
    decode: toBytes,
    encode: (bytes) => ({ kind: 'bytes', bytes: bytes.slice().buffer })
  })
}
