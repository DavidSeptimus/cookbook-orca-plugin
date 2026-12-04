/**
 * Convert to Cooklang or JSON, from the Save as… menu above a Paprika recipe: asks for a file name,
 * then the plugin's worker writes the converted file in the focused workspace, beside the Paprika
 * file when it can tell where that is, and opens it (library/convert.ts). The card converts, as
 * Save as does, and sends the result in pieces: Orca refuses a frame's message over 64 KiB.
 */

import { convertBase, convertForWorkspace, photoExtension, TARGETS, toBase64, type Target } from '../src/convert'
import type { Recipe } from '../src/model'
import { CONVERT_CHUNK, type ConvertPaths, type ConvertPlace, type ConvertSource } from '../library/protocol'
import { h } from './dom'
import type { SaveNotice } from './save-menu'

/** The worker bridge: `orca.plugin` in Orca's frames, a stand-in in tests. */
export type Bridge = {
  request(name: string, input: unknown, options?: { timeoutMs?: number }): Promise<unknown>
}

/** A rate-limited piece waits this long before it's sent again. */
const RETRY_MS = 500
/** How many times a rate-limited piece is sent again before Convert gives up. */
const RETRIES = 60
/** Finding the folder may index the workspace first. */
const SLOW_MS = 60000

export const CONVERT_LABELS: Record<Target, string> = { cooklang: 'Cooklang', 'schema-org': 'JSON' }

function bridge(): Bridge | null {
  return (globalThis.orca?.plugin as unknown as Bridge | undefined) ?? null
}

/** Whether Convert can run here: Orca's frame, with the plugin's worker to write the file. */
export function canConvert(): boolean {
  return !!bridge()
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

function rateLimited(error: unknown): boolean {
  const e = error as { code?: string; message?: string } | null
  return e?.code === 'rate_limited' || /too many/i.test(e?.message ?? '')
}

/** A request that waits and tries again while Orca says too many went at once. */
async function send<T>(via: Bridge, name: string, input: unknown, timeoutMs?: number): Promise<T> {
  for (let tries = 0; ; tries++) {
    try {
      return (await via.request(name, input, timeoutMs ? { timeoutMs } : undefined)) as T
    } catch (error) {
      if (!rateLimited(error) || tries >= RETRIES) {
        throw error
      }
      await sleep(RETRY_MS)
    }
  }
}

/** Bytes as base64 pieces of at most `size` characters, each decodable on its own. */
export function base64Pieces(bytes: Uint8Array, size = CONVERT_CHUNK): string[] {
  const step = Math.floor(size / 4) * 3
  const pieces: string[] = []
  for (let at = 0; at < bytes.length; at += step) {
    pieces.push(toBase64(bytes.subarray(at, at + step)))
  }
  return pieces
}

export type ConvertResult = ConvertPaths & { opened: boolean; message: string; notices: string[] }

/** Where Convert would write `source`, or why it can't. */
export async function askPlace(source: ConvertSource, via = bridge()): Promise<{ place: ConvertPlace | null; message: string }> {
  if (!via) {
    return { place: null, message: 'Convert needs Orca’s desktop app. Save as… can save the file instead.' }
  }
  const answer = await send<{ place: ConvertPlace | null; message: string }>(via, 'convert.place', source, SLOW_MS)
  return { place: answer.place, message: answer.message }
}

/**
 * Converts `recipe` to `target` and has the worker write it as `name` and open it. Resolves with
 * `opened: false` and a message when the worker refused (a name in use, no workspace); throws when
 * a request failed.
 */
export async function convertInWorkspace(recipe: Recipe, target: Target, name: string, source: ConvertSource, via = bridge()): Promise<ConvertResult> {
  const none = { opened: false, path: '', photo: null, notices: [] }
  if (!via) {
    return { ...none, message: 'Convert needs Orca’s desktop app. Save as… can save the file instead.' }
  }
  const base = convertBase(name, target)
  if (!base) {
    return { ...none, message: 'Type a name for the file.' }
  }
  const converted = convertForWorkspace(recipe, target, base)
  const text = new TextEncoder().encode(converted.text)
  const photo = converted.photo
  const start = await send<ConvertPaths & { id: string | null; message: string }>(via, 'convert.start', {
    ...source,
    target,
    name,
    textBytes: text.length,
    photo: photo ? { extension: photo.extension, bytes: photo.bytes.length } : null
  }, SLOW_MS)
  if (!start.id) {
    return { ...none, path: start.path, photo: start.photo, message: start.message }
  }
  for (const data of base64Pieces(text)) {
    await send(via, 'convert.part', { id: start.id, file: 'recipe', data })
  }
  if (photo) {
    for (const data of base64Pieces(photo.bytes)) {
      await send(via, 'convert.part', { id: start.id, file: 'photo', data })
    }
  }
  const done = await send<ConvertPaths & { opened: boolean; message: string }>(via, 'convert.finish', { id: start.id }, SLOW_MS)
  return { ...done, notices: done.opened ? converted.notices : [] }
}

/** The last part of a `/` path. */
function fileName(relPath: string): string {
  return relPath.slice(relPath.lastIndexOf('/') + 1)
}

/** The helper text under the name: the file it writes, where, and why there. */
export function placeText(place: ConvertPlace, target: Target, name: string, photoExtension: string | null): string {
  const base = convertBase(name, target)
  if (!base) {
    return place.beside ? `Goes beside ${fileName(place.beside)}.` : 'Goes at the workspace’s top level.'
  }
  const path = (place.folder ? `${place.folder}/` : '') + base + TARGETS[target].extension
  const where = place.beside
    ? `Saved as ${path}, beside ${fileName(place.beside)}.`
    : `Saved as ${path} at the workspace’s top level${place.reason === 'several' ? ': copies of this file sit in more than one folder' : ''}.`
  return photoExtension ? `${where} Its photo goes beside it as ${base}${photoExtension}.` : where
}

type Form = {
  target: Target
  /** The recipe it converts, by its place in the file; another pick closes the form. */
  index: number
  name: string
  place: ConvertPlace | null
  /** Why it can't convert here, or why the last try failed. */
  error: string | null
  /** Waiting for the place, or converting. */
  busy: 'place' | 'convert' | null
  /** Focus the name on the next draw: `select` all of it (just opened), or put the caret at the `end` (after a refusal). */
  focus: 'select' | 'end' | null
}

let form: Form | null = null

/** Opens the name form for converting the recipe at `index` of the file showing. */
export function openConvert(target: Target, recipe: Recipe, index: number, size: number, redraw: () => void): void {
  const f: Form = { target, index, name: convertBase(recipe.title, target) || '', place: null, error: null, busy: 'place', focus: 'select' }
  form = f
  redraw()
  askPlace({ size, index, title: recipe.title }).then(
    ({ place, message }) => {
      if (form === f) {
        f.place = place
        f.error = place ? null : message
        f.busy = null
        redraw()
      }
    },
    (error: Error) => {
      if (form === f) {
        f.error = `Convert didn’t start: ${error.message} Save as… can save the file instead.`
        f.busy = null
        redraw()
      }
    }
  )
}

/** Closes the form, if open. */
export function closeConvert(): void {
  form = null
}

/**
 * The name form under the bar while a Convert is being set up, or null. `done` gets the notice
 * after converting; the form closes then.
 */
export function convertFormView(recipe: Recipe, index: number, size: number, done: (notice: SaveNotice) => void, redraw: () => void): HTMLElement | null {
  const f = form
  if (!f) {
    return null
  }
  if (f.index !== index) {
    form = null
    return null
  }
  const label = CONVERT_LABELS[f.target]
  const extension = TARGETS[f.target].extension
  const cancel = () => {
    form = null
    redraw()
  }
  const submit = () => {
    if (f.busy || !f.place || !convertBase(f.name, f.target)) {
      return
    }
    f.busy = 'convert'
    f.error = null
    redraw()
    convertInWorkspace(recipe, f.target, f.name, { size, index, title: recipe.title }).then(
      (result) => {
        if (form !== f) {
          return
        }
        f.busy = null
        if (!result.opened) {
          f.error = result.message
          f.focus = 'end'
          redraw()
          return
        }
        form = null
        const photo = result.photo ? `, with its photo beside it as ${fileName(result.photo)}` : ''
        done({
          error: false,
          title: `Converted “${recipe.title || 'Untitled recipe'}” to ${label}.`,
          lines: [`It’s ${result.path}${photo}, open in its own tab.`, ...(result.notices.length ? result.notices : ['Everything carried over.'])]
        })
      },
      (error: Error) => {
        if (form === f) {
          f.busy = null
          f.error = `Couldn’t convert: ${error.message}`
          f.focus = 'end'
          redraw()
        }
      }
    )
  }
  const errorId = 'rc-convert-error'
  const helpId = 'rc-convert-help'
  const input = h('input', {
    type: 'text',
    class: 'rc-input',
    placeholder: 'File name',
    'aria-label': 'File name',
    'aria-describedby': f.error ? `${errorId} ${helpId}` : helpId,
    'aria-invalid': f.error && f.place ? 'true' : undefined,
    autocomplete: 'off',
    value: f.name,
    readOnly: f.busy === 'convert',
    oninput: (e) => {
      f.name = (e.target as HTMLInputElement).value
      if (f.error && f.place) {
        f.error = null
      }
      redraw()
    },
    onkeydown: (e) => {
      const key = (e as KeyboardEvent).key
      if (key === 'Enter') {
        e.preventDefault()
        submit()
      } else if (key === 'Escape') {
        e.preventDefault()
        cancel()
      }
    }
  })
  input.dataset.key = 'convert:name'
  input.spellcheck = false
  const help = f.place
    ? placeText(f.place, f.target, f.name, f.target === 'cooklang' ? photoExtension(recipe) : null)
    : f.busy === 'place'
      ? 'Finding where it goes…'
      : ''
  const ready = !!f.place && !f.busy && !!convertBase(f.name, f.target)
  const view = h('div', { class: 'rc-notice rc-convert', role: 'group', 'aria-label': `Convert to ${label}` },
    h('b', {}, `Convert to ${label}`),
    h('div', { class: 'rc-convert-row' },
      h('span', { class: 'rc-convert-name' }, input, h('span', { class: 'rc-convert-ext', 'aria-hidden': 'true' }, extension)),
      h('span', { class: 'rc-convert-actions' },
        h('button', { type: 'button', class: 'rc-btn ghost sm', onclick: cancel }, 'Cancel'),
        h('button', { type: 'button', class: 'rc-btn primary sm', disabled: !ready, onclick: submit }, f.busy === 'convert' ? 'Converting…' : 'Convert'))),
    f.error ? h('p', { class: 'rc-convert-error', id: errorId, role: 'alert' }, f.error) : null,
    help ? h('p', { class: 'rc-convert-help', id: helpId }, help) : null)
  if (f.focus) {
    const how = f.focus
    f.focus = null
    requestAnimationFrame(() => {
      if (input.isConnected) {
        input.focus()
        if (how === 'select') {
          input.select()
        } else {
          input.setSelectionRange(input.value.length, input.value.length)
        }
      }
    })
  }
  return view
}

