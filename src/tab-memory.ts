/**
 * Each editor tab's view state, remembered in the editor frame's storage (localStorage) so a tab
 * comes back as it was left: Orca keeps one editor frame per tab group and destroys it when you
 * switch to another tab, then starts a new one when you come back, and a plugin reload does the same.
 *
 * Orca tells a frame nothing about which file it shows (no path, id or per-editor state), and every
 * frame of the plugin shares one storage. So an entry is found by the document itself: the exact
 * text Orca hands the new frame (its unsaved edits included), which the new frame takes over, or
 * failing that the entry whose lines it shares most (at least half, for a file changed outside
 * since), within the same workspace when Orca says which. A recipe with a title matches that way only
 * an entry with the same title: recipes started from one template share most of their lines, and a
 * tab switch in one group leaves the last tab's entry free, so the lines alone would hand one
 * recipe's view to the next. A match on shared lines is copied to a new entry, never taken over, as
 * the entry may still be another open file's.
 *
 * A frame holds a lease on its entry (an owner token and a time it renews every LEASE_BEAT_MS while
 * shown, dropped on pagehide), and a frame starting up never takes over an entry another live frame
 * holds: it copies the view into an entry of its own instead, so two open files with the same or
 * similar text (a copy beside its original) never share one. A lease can outlive its frame when
 * Orca removes the frame without a pagehide, so a frame that finds one pings the others first
 * (pingTabs) and counts the lease only if its owner renews it in answer. A frame writes only its own
 * entry; if it finds another live frame holding it (a lease it let lapse while hidden), it moves its
 * view to a new one. The Card | Cookbook and Units defaults (src/book.ts, src/view-memory.ts) apply
 * only to recipes without an entry. The Default units and Default style settings move a tab whose
 * reader never chose there (`unitsChosen`, `styleChosen`) only when the setting changed since it
 * was last shown (`unitsSetting`, `styleSetting`; src/view-settings.ts).
 *
 * Entries written before those flags existed get them once, the first time a frame starts after the
 * update (`migrateEntries`): a Units or style that differs from the last choice made in any tab
 * counts as chosen, since today such a tab visibly stands apart and reopens that way; one that
 * matches it counts as not chosen, so it follows a Default units or Default style set later. At
 * Last used, the default, a tab shows the same either way.
 *
 * An entry also keeps the tab's undo history (src/history.ts), as the steps' differences within
 * STORED_HISTORY_CHARS, with the hash of the text it ends at. It belongs to the tab and to that
 * text alone: a frame takes it on only from an entry it takes over (never one it copies, which may
 * be another file's or another frame's) and only when the document is exactly the text the history
 * ends at. Anything else, such as an edit that never reached Orca or a change made while the card
 * wasn't open, starts the tab with no history rather than one that would undo into the wrong text.
 */

import { loadStyle, type BookStyle } from './book'
import { readStoredHistory, type StoredHistory } from './history'
import type { Region } from './unit-table'
import type { UnitMode } from './units'
import { loadUnits } from './view-memory'

export type Mode = 'read' | 'cook' | 'edit'

/** A text control's caret, by the `data-key` the card draws it with. */
export type Caret = { key: string; start: number | null; end: number | null }
/** Text typed into a field and not yet sent to the document; `original` is what the field was drawn with. */
export type Draft = { key: string; value: string; original: string }

export type TabView = {
  mode: Mode
  style: BookStyle
  /** The reader picked Card or Cookbook in this tab, so the Default style setting leaves it. */
  styleChosen: boolean
  /** The Default style setting when this tab was last shown; null when not recorded (src/view-settings.ts). */
  styleSetting: BookStyle | 'last' | null
  factor: number
  /** The Units dropdown's choice. */
  units: UnitMode
  /** The reader picked Units in this tab, so the Default units setting leaves it. */
  unitsChosen: boolean
  /** The Default units setting when this tab was last shown; null when not recorded. */
  unitsSetting: UnitMode | 'last' | null
  region: { key: string; region: Region } | null
  /** Cook mode's step: -1 is Get ready. */
  step: number
  /** An archive's recipe, search and category. */
  index: number
  filter: string
  category: string | null
  checked: string[]
  scroll: number
  focus: Caret | null
  drafts: Draft[]
}

/**
 * What identifies a document: a hash of the whole text and one per distinct line, and the line
 * naming the recipe's title (front matter `title:`, or Cooklang's `>> title:`) as one of those.
 */
export type Fingerprint = { hash: string; lines: string[]; title?: string }

/** `title`: the document's title line hash, '' for none; missing in entries saved before it was recorded. */
type Entry = { at: number; workspace: string; hash: string; prev: string; lines: string[]; title?: string; view: TabView; history?: StoredHistory }

export type TabMemoryOptions = {
  now?: () => number
  newId?: () => string
  /** Entries kept; the least recently used go first. */
  limit?: number
  /** Entries not used for this long go. */
  maxAgeMs?: number
  /** This frame's lease token; a new random one by default. */
  owner?: string
  /** A lease not renewed for this long is free. */
  leaseMs?: number
  /** Leases last renewed before this time are free: their owners didn't answer a ping sent then. */
  aliveSince?: number
  /** The last Units and style chosen in any tab, for entries written before the chosen flags; read from `storage` by default. */
  last?: LastChoice
}

/** The last Units and Card | Cookbook chosen in any tab (src/view-memory.ts, src/book.ts). */
export type LastChoice = { units: UnitMode; style: BookStyle }

export type Match = 'exact' | 'similar' | 'none'

export type TabHandle = {
  /** The remembered view, or null for a recipe this storage hasn't seen. */
  readonly restored: TabView | null
  readonly match: Match
  /** The matching entry was held by another live frame, so its view was copied to a new entry (as a `similar` one always is). */
  readonly contested: boolean
  /** This tab's undo history, only from an entry taken over whose history ends at this very text. */
  readonly history: StoredHistory | null
  /** Writes this tab's view; storage that is missing or full just forgets. */
  save(view: TabView): void
  /** The document changed (an edit or an outside write): the entry follows it. */
  setDocument(doc: Fingerprint): void
  /** The undo history to keep with the view from the next write; kept only while its `end` is the document's hash. */
  setHistory(history: StoredHistory | null): void
  /** Renews this frame's lease, or moves to a new entry if another live frame holds this one. */
  beat(): void
  /** Gives up the lease (the frame is going), so the next frame on this document takes the entry over. */
  release(): void
}

const PREFIX = 'cookbook.tab.'
const LEASE = 'cookbook.lease.'
/** Written by a starting frame that found a held entry; every live frame renews its lease when it changes. */
export const PING_KEY = 'cookbook.ping'
/** How often a shown frame renews its lease. */
export const LEASE_BEAT_MS = 3000
/** A lease not renewed for this long (three missed beats) is free. */
export const LEASE_MS = 10_000
/** How long a starting frame waits for live frames to answer its ping. */
export const PING_WAIT_MS = 200
export const TAB_LIMIT = 150
export const TAB_MAX_AGE_MS = 90 * 24 * 60 * 60 * 1000
const MAX_LINES = 300
const MAX_CHECKED = 500
const MAX_DRAFTS = 40
const MAX_DRAFT = 20000
const SIMILAR = 0.5

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'key' | 'length'>

// ---------------------------------------------------------------- fingerprints

function fnv(text: string, seed: number): number {
  let h = seed
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return h >>> 0
}

function hashText(text: string): string {
  return `${fnv(text, 0x811c9dc5).toString(36)}.${fnv(text, 0x9e3779b9).toString(36)}.${text.length.toString(36)}`
}

export function fingerprintText(text: string): Fingerprint {
  const lines: string[] = []
  const seen = new Set<string>()
  let title: string | undefined
  /** Inside the front matter: opened by a `---` first line, closed by the next. */
  let front: boolean | null = null
  for (const raw of text.split('\n')) {
    const line = raw.trim()
    if (!line) {
      continue
    }
    const fence = line === '---'
    const isTitle = (front === true && !fence && /^title\s*:/i.test(raw)) || /^>>\s*title\s*:/i.test(line)
    front = front === null ? fence : front && !fence
    const h = fnv(line, 0x811c9dc5).toString(36)
    if (isTitle && title === undefined) {
      title = h
    }
    if (!seen.has(h)) {
      seen.add(h)
      lines.push(h)
      if (lines.length === MAX_LINES) {
        break
      }
    }
  }
  return title === undefined ? { hash: hashText(text), lines } : { hash: hashText(text), lines, title }
}

const SAMPLE = 2 * 1024 * 1024

/** Binary files (Paprika) match only exactly; past 4 MiB the hash reads the first and last 2 MiB and the length. */
export function fingerprintBytes(bytes: Uint8Array): Fingerprint {
  let a = 0x811c9dc5
  let b = 0x9e3779b9
  const step = (i: number) => {
    a = Math.imul(a ^ bytes[i], 0x01000193)
    b = Math.imul(b ^ bytes[i], 0x01000193)
  }
  if (bytes.length <= 2 * SAMPLE) {
    for (let i = 0; i < bytes.length; i++) {
      step(i)
    }
  } else {
    for (let i = 0; i < SAMPLE; i++) {
      step(i)
    }
    for (let i = bytes.length - SAMPLE; i < bytes.length; i++) {
      step(i)
    }
  }
  return { hash: `b${(a >>> 0).toString(36)}.${(b >>> 0).toString(36)}.${bytes.length.toString(36)}`, lines: [] }
}

/**
 * Whether `entry` may be `doc`'s own text changed since: the same title, or neither has one. An
 * entry saved before titles were recorded has the title if its lines include it.
 */
function sameTitle(entry: Entry, doc: Fingerprint): boolean {
  if (entry.title !== undefined) {
    return entry.title === (doc.title ?? '')
  }
  return !doc.title || entry.lines.includes(doc.title)
}

/** Shared lines over all lines (Jaccard), 0 when either has none. */
export function similarity(a: string[], b: string[]): number {
  if (!a.length || !b.length) {
    return 0
  }
  const set = new Set(a)
  let shared = 0
  for (const line of b) {
    if (set.has(line)) {
      shared++
    }
  }
  return shared / (set.size + b.length - shared)
}

// ---------------------------------------------------------------- reading entries back

const MODES: readonly Mode[] = ['read', 'cook', 'edit']
const UNITS: readonly UnitMode[] = ['orig', 'us', 'metric']
const REGIONS: readonly Region[] = ['us', 'uk', 'au', 'nz']

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const num = (v: unknown, fallback: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : fallback)
const str = (v: unknown, fallback: string): string => (typeof v === 'string' ? v : fallback)
const pos = (v: unknown): number | null => (typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : null)

function caret(v: unknown): Caret | null {
  return isRecord(v) && typeof v.key === 'string' && v.key ? { key: v.key, start: pos(v.start), end: pos(v.end) } : null
}

/**
 * Whether an entry written before the chosen flags chose its Units and style: a value other than
 * the last one chosen in any tab counts as chosen (see the top of this file).
 */
function legacyChosen(s: Record<string, unknown>, last: LastChoice): { unitsChosen: boolean; styleChosen: boolean } {
  return {
    unitsChosen: UNITS.includes(s.units as UnitMode) && s.units !== last.units,
    styleChosen: (s.style === 'book' || s.style === 'card') && s.style !== last.style
  }
}

/**
 * A stored view, field by field: anything missing or malformed takes `defaults`' value. A view
 * without the chosen flags gets them from `last` (`legacyChosen`), defaulting to `defaults`' Units and style.
 */
export function readView(stored: unknown, defaults: TabView, last: LastChoice = { units: defaults.units, style: defaults.style }): TabView {
  if (!isRecord(stored)) {
    return defaults
  }
  const s = stored
  const legacy = legacyChosen(s, last)
  const region = isRecord(s.region) && typeof s.region.key === 'string' && REGIONS.includes(s.region.region as Region) ? { key: s.region.key, region: s.region.region as Region } : null
  const factor = num(s.factor, defaults.factor)
  const drafts = Array.isArray(s.drafts)
    ? s.drafts.filter((d): d is Draft => isRecord(d) && typeof d.key === 'string' && !!d.key && typeof d.value === 'string' && typeof d.original === 'string').map((d) => ({ key: d.key, value: d.value, original: d.original }))
    : defaults.drafts
  return {
    mode: MODES.includes(s.mode as Mode) ? (s.mode as Mode) : defaults.mode,
    style: s.style === 'book' || s.style === 'card' ? s.style : defaults.style,
    styleChosen: typeof s.styleChosen === 'boolean' ? s.styleChosen : legacy.styleChosen,
    styleSetting: s.styleSetting === 'last' || s.styleSetting === 'card' || s.styleSetting === 'book' ? s.styleSetting : null,
    factor: factor > 0 && factor <= 100 ? factor : defaults.factor,
    units: UNITS.includes(s.units as UnitMode) ? (s.units as UnitMode) : defaults.units,
    unitsChosen: typeof s.unitsChosen === 'boolean' ? s.unitsChosen : legacy.unitsChosen,
    unitsSetting: s.unitsSetting === 'last' || UNITS.includes(s.unitsSetting as UnitMode) ? (s.unitsSetting as UnitMode | 'last') : null,
    region,
    step: Math.max(-1, Math.trunc(num(s.step, defaults.step))),
    index: Math.max(0, Math.trunc(num(s.index, defaults.index))),
    filter: str(s.filter, defaults.filter),
    category: typeof s.category === 'string' ? s.category : null,
    checked: Array.isArray(s.checked) ? s.checked.filter((k): k is string => typeof k === 'string').slice(0, MAX_CHECKED) : defaults.checked,
    scroll: Math.max(0, num(s.scroll, defaults.scroll)),
    focus: caret(s.focus),
    drafts: drafts.slice(0, MAX_DRAFTS)
  }
}

function readEntry(raw: string | null): Entry | null {
  if (!raw) {
    return null
  }
  try {
    const e = JSON.parse(raw) as unknown
    if (!isRecord(e) || typeof e.at !== 'number' || typeof e.hash !== 'string' || !isRecord(e.view)) {
      return null
    }
    return {
      at: e.at,
      workspace: str(e.workspace, ''),
      hash: e.hash,
      prev: str(e.prev, ''),
      lines: Array.isArray(e.lines) ? e.lines.filter((l): l is string => typeof l === 'string') : [],
      ...(typeof e.title === 'string' ? { title: e.title } : {}),
      view: e.view as TabView,
      ...storedHistoryOf(e.history)
    }
  } catch {
    return null
  }
}

function storedHistoryOf(v: unknown): { history?: StoredHistory } {
  const history = v === undefined ? null : readStoredHistory(v)
  return history ? { history } : {}
}

function keysWith(storage: Store, prefix: string): string[] {
  const keys: string[] = []
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i)
    if (key?.startsWith(prefix)) {
      keys.push(key)
    }
  }
  return keys
}

type Lease = { owner: string; at: number }

function readLease(raw: string | null): Lease | null {
  if (!raw) {
    return null
  }
  try {
    const l = JSON.parse(raw) as unknown
    return isRecord(l) && typeof l.owner === 'string' && typeof l.at === 'number' ? { owner: l.owner, at: l.at } : null
  } catch {
    return null
  }
}

/** Tells every live frame to renew its lease now; returns the time to pass as `aliveSince`. */
export function pingTabs(storage: Store | undefined, now = Date.now()): number {
  try {
    storage?.setItem(PING_KEY, String(now))
  } catch {
    // Unanswered: leases count by their age alone.
  }
  return now
}

/**
 * Drops entries past `maxAgeMs`, unreadable ones, then the least recently used down to `keep`, and
 * leases not renewed for `leaseMs`. Returns how many entries are left.
 */
export function prune(storage: Store, keep: number, maxAgeMs: number, now: number, leaseMs = LEASE_MS): number {
  for (const key of keysWith(storage, LEASE)) {
    const lease = readLease(storage.getItem(key))
    if (!lease || now - lease.at >= leaseMs) {
      storage.removeItem(key)
    }
  }
  const live: { key: string; at: number }[] = []
  for (const key of keysWith(storage, PREFIX)) {
    const entry = readEntry(storage.getItem(key))
    if (!entry || now - entry.at > maxAgeMs) {
      storage.removeItem(key)
    } else {
      live.push({ key, at: entry.at })
    }
  }
  live.sort((a, b) => b.at - a.at)
  for (const { key } of live.slice(keep)) {
    storage.removeItem(key)
  }
  return Math.min(live.length, keep)
}

/**
 * Gives every entry written before the chosen flags its `unitsChosen` and `styleChosen`, judged
 * against the last choice now (`legacyChosen`), so all of them are judged at the same moment: the
 * first time a frame starts after the update. Keeps each entry's time. Returns how many it wrote.
 */
export function migrateEntries(storage: Store, last: LastChoice): number {
  let migrated = 0
  for (const key of keysWith(storage, PREFIX)) {
    try {
      const raw = storage.getItem(key)
      const e = raw ? (JSON.parse(raw) as unknown) : null
      if (!isRecord(e) || !isRecord(e.view) || (typeof e.view.unitsChosen === 'boolean' && typeof e.view.styleChosen === 'boolean')) {
        continue
      }
      const legacy = legacyChosen(e.view, last)
      const view = {
        ...e.view,
        unitsChosen: typeof e.view.unitsChosen === 'boolean' ? e.view.unitsChosen : legacy.unitsChosen,
        styleChosen: typeof e.view.styleChosen === 'boolean' ? e.view.styleChosen : legacy.styleChosen
      }
      storage.setItem(key, JSON.stringify({ ...e, view }))
      migrated++
    } catch {
      // Unreadable or not written: readView judges it the same way when it is read.
    }
  }
  return migrated
}

function randomId(): string {
  const bytes = new Uint8Array(8)
  try {
    crypto.getRandomValues(bytes)
  } catch {
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = Math.floor(Math.random() * 256)
    }
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}

function trimmed(view: TabView): TabView {
  const drafts = view.drafts.filter((d) => d.value.length <= MAX_DRAFT && d.original.length <= MAX_DRAFT).slice(0, MAX_DRAFTS)
  return { ...view, checked: view.checked.slice(0, MAX_CHECKED), drafts }
}

/**
 * Finds this tab's entry when the frame starts and returns a handle that writes this tab's entry from
 * then on. The same text (or the text before an edit that never reached Orca) is taken over. Failing
 * that, the version sharing most lines under the same title is copied to a new entry, without its
 * drafts and caret since its fields may have changed: the entry may be another file's, a recipe
 * started from the same template, and stays as it was. An entry another live frame holds is never
 * taken over either: its view is copied, again without drafts and caret, which belong to that
 * frame's fields.
 */
export function openTab(storage: Store | undefined, doc: Fingerprint, workspace: string, defaults: TabView, options: TabMemoryOptions = {}): TabHandle {
  const now = options.now ?? Date.now
  const newId = options.newId ?? randomId
  const limit = options.limit ?? TAB_LIMIT
  const maxAgeMs = options.maxAgeMs ?? TAB_MAX_AGE_MS
  const leaseMs = options.leaseMs ?? LEASE_MS
  const owner = options.owner ?? randomId()
  const lastChoice = options.last ?? { units: loadUnits(storage), style: loadStyle(storage) }
  let id = newId()
  let match: Match = 'none'
  let contested = false
  let restored: TabView | null = null
  let restoredHistory: StoredHistory | null = null
  let history: StoredHistory | null = null
  let current = { hash: doc.hash, prev: '', lines: doc.lines, title: doc.title ?? '' }

  /** Another frame's lease on `entryId`, renewed lately (and since `since`, when given). */
  const heldByOther = (store: Store, entryId: string, since = -Infinity): boolean => {
    const lease = readLease(store.getItem(LEASE + entryId))
    return !!lease && lease.owner !== owner && now() - lease.at < leaseMs && lease.at >= since
  }
  const claim = () => {
    try {
      storage?.setItem(LEASE + id, JSON.stringify({ owner, at: now() } satisfies Lease))
    } catch {
      // Unleased: another frame on the same text may share the entry.
    }
  }

  try {
    if (storage) {
      prune(storage, limit, maxAgeMs, now(), leaseMs)
      migrateEntries(storage, lastChoice)
      let best: { key: string; entry: Entry; score: number; held: boolean } | null = null
      for (const key of keysWith(storage, PREFIX)) {
        const entry = readEntry(storage.getItem(key))
        if (!entry || (workspace && entry.workspace && entry.workspace !== workspace)) {
          continue
        }
        const score = entry.hash === doc.hash || entry.prev === doc.hash ? 2 : similarity(entry.lines, doc.lines)
        if (score < SIMILAR || (score < 2 && !sameTitle(entry, doc))) {
          continue
        }
        // Same score: a free entry before a held one, then the most recently used.
        const held = heldByOther(storage, key.slice(PREFIX.length), options.aliveSince)
        if (!best || score > best.score || (score === best.score && (held !== best.held ? !held : entry.at > best.entry.at))) {
          best = { key, entry, score, held }
        }
      }
      if (best) {
        match = best.score === 2 ? 'exact' : 'similar'
        restored = readView(best.entry.view, defaults, lastChoice)
        contested = best.held
        if (!contested && match === 'exact') {
          id = best.key.slice(PREFIX.length)
          restoredHistory = best.entry.history?.end === doc.hash ? best.entry.history : null
        }
        if (contested || match === 'similar') {
          restored = { ...restored, drafts: [], focus: null }
        }
      }
    }
  } catch {
    // Storage refused: start from the defaults and keep trying to write.
  }
  claim()

  let last: TabView | null = restored
  history = restoredHistory
  /** Another live frame took this entry (while this one was hidden): carry on in a new one. */
  const keepOwn = (store: Store) => {
    if (heldByOther(store, id)) {
      id = newId()
      claim()
    }
  }
  const write = (view: TabView) => {
    if (!storage) {
      return
    }
    const kept = history && history.end === current.hash && (history.undo.length || history.redo.length) ? { history } : {}
    const entry: Entry = { at: now(), workspace, hash: current.hash, prev: current.prev, lines: current.lines, title: current.title, view: trimmed(view), ...kept }
    const json = JSON.stringify(entry)
    try {
      keepOwn(storage)
      storage.setItem(PREFIX + id, json)
    } catch {
      // Full: make room among the oldest entries and try once more.
      try {
        prune(storage, Math.floor(limit / 2), maxAgeMs, now(), leaseMs)
        storage.setItem(PREFIX + id, json)
      } catch {
        // Not remembered; the tab still works.
      }
    }
  }
  return {
    restored,
    match,
    contested,
    history: restoredHistory,
    save(view) {
      last = view
      write(view)
    },
    setDocument(next) {
      if (next.hash === current.hash) {
        return
      }
      current = { hash: next.hash, prev: current.hash, lines: next.lines, title: next.title ?? '' }
      if (last) {
        write(last)
      }
    },
    setHistory(next) {
      history = next
    },
    beat() {
      if (!storage) {
        return
      }
      try {
        const moved = heldByOther(storage, id)
        if (moved) {
          id = newId()
        }
        claim()
        if (moved && last) {
          write(last)
        }
      } catch {
        // Storage refused; try again next beat.
      }
    },
    release() {
      try {
        if (storage && readLease(storage.getItem(LEASE + id))?.owner === owner) {
          storage.removeItem(LEASE + id)
        }
      } catch {
        // The lease lapses on its own.
      }
    }
  }
}
