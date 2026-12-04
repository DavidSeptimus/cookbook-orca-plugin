import { assert, test } from 'orca/testing'
import { loadStyle, saveStyle } from '../src/book'
import { fingerprintBytes, fingerprintText, LEASE_MS, migrateEntries, openTab, PING_KEY, pingTabs, prune, readView, similarity, TAB_LIMIT, type TabView } from '../src/tab-memory'
import { loadUnits, saveUnits } from '../src/view-memory'
import { DEFAULT_VIEW_SETTINGS, settleTab, type ViewSettings } from '../src/view-settings'

/** One localStorage, as every editor frame of the plugin shares it. */
function sharedStorage() {
  const map = new Map<string, string>()
  return {
    map,
    get length() {
      return map.size
    },
    key: (i: number) => Array.from(map.keys())[i] ?? null,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
    entries: () => Array.from(map.keys()).filter((k) => k.startsWith('cookbook.tab.'))
  }
}

let ids = 0
const options = (now = () => 1_000_000) => ({ now, newId: () => `id${++ids}` })

/** What a frame starts from for a recipe it hasn't seen: the global defaults. */
function defaults(storage: ReturnType<typeof sharedStorage>): TabView {
  return { mode: 'read', style: loadStyle(storage), styleChosen: false, styleSetting: null, factor: 1, units: loadUnits(storage), unitsChosen: false, unitsSetting: null, region: null, step: -1, index: 0, filter: '', category: null, checked: [], scroll: 0, focus: null, drafts: [] }
}

/** A frame starting on `text`: what it shows first (restored or the defaults) and its handle. */
function frame(storage: ReturnType<typeof sharedStorage>, text: string, workspace = 'ws', now?: () => number, aliveSince?: number) {
  const base = defaults(storage)
  const tab = openTab(storage, fingerprintText(text), workspace, base, { ...options(now), aliveSince })
  return { tab, view: tab.restored ?? base }
}

/** A frame that saves what it shows and goes, as Orca does on a tab switch (its pagehide drops the lease). */
function visit(storage: ReturnType<typeof sharedStorage>, text: string, workspace = 'ws', now?: () => number) {
  const f = frame(storage, text, workspace, now)
  f.tab.release()
  return f
}

const pick = (v: TabView) => ({ units: v.units, unitsChosen: v.unitsChosen, style: v.style, styleChosen: v.styleChosen })

const entryOf = (storage: ReturnType<typeof sharedStorage>, key: string) => JSON.parse(storage.getItem(key) ?? '{}') as { hash: string; prev: string; lines: string[]; view: TabView }

const SOUP = '---\ntitle: Soup\n---\nChop @onion{1}.\nSimmer in @stock{1%l} for ~{20%minutes}.\nSeason with @salt.\n'
const BREAD = '---\ntitle: Bread\n---\nMix @flour{500%g} and @water{350%ml}.\nKnead, rise ~{1%hour}, bake.\n'

test('two tabs sharing one storage each come back as they were left (the reported bug)', () => {
  const storage = sharedStorage()
  // Tab A: Cookbook view. Tab B: Edit mode, with a title typed and not sent yet.
  const a = frame(storage, SOUP)
  a.tab.save(a.view)
  const b = frame(storage, BREAD)
  b.tab.save({ ...b.view, mode: 'edit', focus: { key: 'meta:title', start: 9, end: 9 }, drafts: [{ key: 'meta:title', value: 'Bread lo', original: 'Bread' }], scroll: 340 })
  a.tab.save({ ...a.view, style: 'book' })
  saveStyle(storage, 'book')

  // Orca destroyed A's frame when B took its place, then B's when A came back, and so on.
  a.tab.release()
  b.tab.release()
  const a2 = frame(storage, SOUP)
  assert.equal(a2.tab.match, 'exact')
  assert.equal(a2.view.style, 'book')
  assert.equal(a2.view.mode, 'read')
  const b2 = frame(storage, BREAD)
  assert.equal(b2.view.mode, 'edit', 'the Edit tab is still in Edit mode')
  assert.equal(b2.view.style, 'card', 'and keeps its own style although A chose Cookbook since')
  assert.deepEqual(b2.view.drafts, [{ key: 'meta:title', value: 'Bread lo', original: 'Bread' }])
  assert.deepEqual(b2.view.focus, { key: 'meta:title', start: 9, end: 9 })
  assert.equal(b2.view.scroll, 340)
  assert.equal(storage.entries().length, 2, 'one entry per tab, however often it is recreated')
})

test('a tab writes only its own entry; another open tab keeps its state', () => {
  const storage = sharedStorage()
  const a = frame(storage, SOUP)
  const b = frame(storage, BREAD)
  a.tab.save({ ...a.view, mode: 'cook', step: 2, factor: 2, units: 'metric', region: { key: 'recipe', region: 'uk' }, checked: ['recipe|i|onion'] })
  b.tab.save({ ...b.view, mode: 'edit' })
  a.tab.save({ ...a.view, mode: 'cook', step: 3, factor: 2, units: 'metric', region: { key: 'recipe', region: 'uk' }, checked: ['recipe|i|onion'] })
  a.tab.release()
  b.tab.release()
  const b2 = frame(storage, BREAD)
  assert.equal(b2.view.mode, 'edit')
  assert.equal(b2.view.factor, 1)
  assert.equal(b2.view.units, 'orig')
  const a2 = frame(storage, SOUP)
  assert.deepEqual(
    { mode: a2.view.mode, step: a2.view.step, factor: a2.view.factor, units: a2.view.units, region: a2.view.region, checked: a2.view.checked },
    { mode: 'cook', step: 3, factor: 2, units: 'metric', region: { key: 'recipe', region: 'uk' }, checked: ['recipe|i|onion'] }
  )
})

test('Card | Cookbook and Units are defaults only for recipes not opened before', () => {
  const storage = sharedStorage()
  const a = frame(storage, SOUP)
  a.tab.save(a.view)
  // Another tab picks Cookbook and Metric: that becomes the default…
  const b = frame(storage, BREAD)
  b.tab.save({ ...b.view, style: 'book', units: 'metric' })
  saveStyle(storage, 'book')
  saveUnits(storage, 'metric')
  // …for a recipe opened for the first time,
  const c = frame(storage, 'Boil @eggs{2} for ~{7%minutes}.\n')
  assert.equal(c.tab.match, 'none')
  assert.equal(c.view.style, 'book')
  assert.equal(c.view.units, 'metric')
  // but the tab already open keeps what it had.
  a.tab.release()
  const a2 = frame(storage, SOUP)
  assert.equal(a2.view.style, 'card')
  assert.equal(a2.view.units, 'orig')
})

/**
 * A frame starting on `text` with the settings in effect, as editor/app.ts's openMemory does: the
 * settings' start for a recipe not seen before, then the restored view, settled again.
 */
function start(storage: ReturnType<typeof sharedStorage>, text: string, settings: Partial<ViewSettings> = {}) {
  const s = { ...DEFAULT_VIEW_SETTINGS, ...settings }
  const settled = (view: TabView, current: boolean): TabView => ({ ...view, ...settleTab(current ? view : null, s, { units: loadUnits(storage), style: loadStyle(storage) }) })
  const base = settled(defaults(storage), false)
  const tab = openTab(storage, fingerprintText(text), 'ws', base, options())
  const view = tab.restored ? settled(tab.restored, true) : base
  tab.save(view)
  return { tab, view }
}

/** Starts, lets `act` change the view, saves it and leaves the tab. */
function use(storage: ReturnType<typeof sharedStorage>, text: string, settings: Partial<ViewSettings> = {}, act: (view: TabView) => TabView = (v) => v) {
  const f = start(storage, text, settings)
  const view = act(f.view)
  f.tab.save(view)
  f.tab.release()
  return view
}

/** The reader picks Units or style in the tab, as the dropdown and the switch do. */
const pickUnits = (units: TabView['units'], storage: ReturnType<typeof sharedStorage>) => (v: TabView): TabView => {
  saveUnits(storage, units)
  return { ...v, units, unitsChosen: true }
}
const pickStyle = (style: TabView['style'], storage: ReturnType<typeof sharedStorage>) => (v: TabView): TabView => {
  saveStyle(storage, style)
  return { ...v, style, styleChosen: true }
}
const EGGS = 'Boil @eggs{2} for ~{7%minutes}.\n'

test('settings at their defaults (Last used) behave as before: a tab keeps what it showed, a new recipe starts at the last choice', () => {
  const storage = sharedStorage()
  // Soup opens while nothing was ever chosen, and is left as it opened.
  assert.deepEqual(pick(use(storage, SOUP)), { units: 'orig', unitsChosen: false, style: 'card', styleChosen: false })
  // Bread: the reader picks Metric and Cookbook there.
  use(storage, BREAD, {}, (v) => pickStyle('book', storage)(pickUnits('metric', storage)(v)))
  // A recipe opened for the first time starts at the last choice, not chosen there…
  assert.deepEqual(pick(start(storage, EGGS).view), { units: 'metric', unitsChosen: false, style: 'book', styleChosen: false })
  // …Soup keeps As written and Card, as before the settings, and Bread its choice.
  assert.deepEqual(pick(start(storage, SOUP).view), { units: 'orig', unitsChosen: false, style: 'card', styleChosen: false })
  assert.deepEqual(pick(start(storage, BREAD).view), { units: 'metric', unitsChosen: true, style: 'book', styleChosen: true })
})

test('a fixed Default units or style moves every tab whose reader never chose there, and no other', () => {
  const storage = sharedStorage()
  use(storage, SOUP)
  use(storage, BREAD, {}, (v) => pickStyle('book', storage)(pickUnits('us', storage)(v)))
  const fixed = { units: 'metric', style: 'card' } as const
  assert.deepEqual(pick(start(storage, SOUP, fixed).view), { units: 'metric', unitsChosen: false, style: 'card', styleChosen: false }, 'Soup follows the settings')
  assert.deepEqual(pick(start(storage, BREAD, fixed).view), { units: 'us', unitsChosen: true, style: 'book', styleChosen: true }, 'Bread keeps its choices')
  assert.deepEqual(pick(start(storage, EGGS, fixed).view), { units: 'metric', unitsChosen: false, style: 'card', styleChosen: false }, 'a new recipe starts at the settings, not the last choice')
  assert.equal(loadUnits(storage), 'us', 'the last choice is kept for Last used')
  // A choice made under a fixed setting sticks when the setting changes again; Soup follows it.
  use(storage, SOUP, fixed, pickUnits('orig', storage))
  const other = { units: 'us', style: 'book' } as const
  assert.deepEqual(pick(start(storage, SOUP, other).view), { units: 'orig', unitsChosen: true, style: 'book', styleChosen: false })
  // Back to Last used: a tab that never chose keeps what it showed last.
  assert.deepEqual(pick(start(storage, EGGS).view), { units: 'metric', unitsChosen: false, style: 'card', styleChosen: false })
})

/** Everything a reader can change in a tab, chosen in A: mode, Cook step, style, Units, Measures. */
function chooseAll(storage: ReturnType<typeof sharedStorage>, view: TabView): TabView {
  const picked = pickUnits(view.units === 'metric' ? 'us' : 'metric', storage)(pickStyle(view.style === 'book' ? 'card' : 'book', storage)(view))
  return { ...picked, mode: 'cook', step: 2, factor: 2, region: { key: '0:Soup', region: 'au' } }
}

const SETTINGS: Partial<ViewSettings>[] = [{}, { style: 'book' }, { style: 'card', units: 'metric' }, { units: 'us', style: 'book', measures: 'uk', cookText: 'xlarge' }]

for (const settings of SETTINGS) {
  test(`two open tabs: a choice in A never reaches B, whether B's frame stays or Orca recreates it (${JSON.stringify(settings)})`, () => {
    const storage = sharedStorage()
    const a = start(storage, SOUP, settings)
    const b = start(storage, BREAD, settings)
    const left = b.view
    // Both frames live (two tab groups); A's reader changes everything.
    a.tab.save(chooseAll(storage, a.view))
    // B's frame comes back while the old one still holds its entry, then after it went.
    const copied = start(storage, BREAD, settings)
    assert.ok(copied.tab.contested, 'the old frame still holds the entry')
    assert.deepEqual(copied.view, left, 'B as it was left, copied')
    copied.tab.release()
    b.tab.release()
    a.tab.release()
    const b2 = start(storage, BREAD, settings)
    assert.equal(b2.tab.match, 'exact')
    assert.deepEqual(b2.view, left, 'B as it was left')
    // A switch back to A shows A's choices; a recipe never opened starts at the setting, Last used being A's choice.
    const a2 = start(storage, SOUP, settings)
    assert.deepEqual({ mode: a2.view.mode, step: a2.view.step, region: a2.view.region, ...pick(a2.view) }, { mode: 'cook', step: 2, region: { key: '0:Soup', region: 'au' }, units: loadUnits(storage), unitsChosen: true, style: loadStyle(storage), styleChosen: true })
    const fresh = start(storage, EGGS, settings).view
    assert.deepEqual(pick(fresh), { units: settings.units ?? loadUnits(storage), unitsChosen: false, style: settings.style ?? loadStyle(storage), styleChosen: false })
    // Cook mode text size is never part of a tab's memory: one setting for every tab.
    assert.deepEqual(Object.keys(fresh).filter((k) => /text|size|scale/i.test(k)), [])
  })
}

test('a tab that never chose moves only when its setting changes to a fixed value, never when another tab chooses', () => {
  const storage = sharedStorage()
  use(storage, BREAD, { style: 'book' })
  // Another tab picks Card and Metric many times over: Bread stays Cookbook under the same setting.
  for (let i = 0; i < 3; i++) {
    use(storage, SOUP, { style: 'book' }, (v) => pickUnits('metric', storage)(pickStyle(i % 2 ? 'book' : 'card', storage)(v)))
    assert.deepEqual(pick(use(storage, BREAD, { style: 'book' })), { units: 'orig', unitsChosen: false, style: 'book', styleChosen: false })
  }
  // Last used: Bread keeps what it showed although the last choice elsewhere was Card and Metric.
  saveStyle(storage, 'card')
  assert.deepEqual(pick(use(storage, BREAD)), { units: 'orig', unitsChosen: false, style: 'book', styleChosen: false })
  // The setting changes to a fixed value: Bread follows it, once.
  assert.deepEqual(pick(use(storage, BREAD, { style: 'card', units: 'us' })), { units: 'us', unitsChosen: false, style: 'card', styleChosen: false })
  // A tab left under Cookbook showing Card, however it came to, comes back as left while the setting is unchanged.
  const doc = fingerprintText(EGGS)
  const view = { ...defaults(storage), style: 'card' as const, styleSetting: 'book' as const, unitsSetting: 'last' as const }
  storage.setItem('cookbook.tab.late', JSON.stringify({ at: 1_000_000, workspace: 'ws', hash: doc.hash, prev: '', lines: doc.lines, view }))
  assert.equal(start(storage, EGGS, { style: 'book' }).view.style, 'card')
})

test('entries from before the chosen flags: a value other than the last choice counts as chosen, judged once', () => {
  const storage = sharedStorage()
  // Written by the plugin before the settings: no flags. The last choice was Metric and Cookbook.
  const legacy = (text: string, units: string, style: string, at: number) => {
    const doc = fingerprintText(text)
    const view = { ...defaults(storage), units, style } as Record<string, unknown>
    delete view.unitsChosen
    delete view.styleChosen
    storage.setItem(`cookbook.tab.old-${at}`, JSON.stringify({ at, workspace: 'ws', hash: doc.hash, prev: '', lines: doc.lines, view }))
  }
  saveUnits(storage, 'metric')
  saveStyle(storage, 'book')
  legacy(SOUP, 'metric', 'book', 1_000)
  legacy(BREAD, 'us', 'card', 2_000)
  legacy(EGGS, 'orig', 'book', 3_000)
  // At Last used nothing a reader sees changes.
  assert.deepEqual(pick(start(storage, SOUP).view), { units: 'metric', unitsChosen: false, style: 'book', styleChosen: false })
  // The first frame gave every entry its flags, keeping each entry's time.
  const flags = (key: string) => {
    const e = entryOf(storage, key) as unknown as { at: number; view: TabView }
    return [e.at, e.view.units, e.view.unitsChosen, e.view.style, e.view.styleChosen]
  }
  assert.deepEqual(flags('cookbook.tab.old-2000'), [2_000, 'us', true, 'card', true])
  assert.deepEqual(flags('cookbook.tab.old-3000'), [3_000, 'orig', true, 'book', false])
  // A choice made since doesn't change how they were judged.
  saveUnits(storage, 'us')
  assert.equal(migrateEntries(storage, { units: 'us', style: 'card' }), 0, 'nothing left to migrate')
  assert.deepEqual(pick(start(storage, BREAD).view), { units: 'us', unitsChosen: true, style: 'card', styleChosen: true })
  // Under fixed settings: Soup, which matched the last choice, follows them; Bread and Eggs keep what stood apart.
  const fixed = { units: 'orig', style: 'card' } as const
  assert.deepEqual(pick(start(storage, SOUP, fixed).view), { units: 'orig', unitsChosen: false, style: 'card', styleChosen: false })
  assert.deepEqual(pick(start(storage, BREAD, fixed).view), { units: 'us', unitsChosen: true, style: 'card', styleChosen: true })
  assert.deepEqual(pick(start(storage, EGGS, fixed).view), { units: 'orig', unitsChosen: true, style: 'card', styleChosen: false })
})

test('the entry follows the document through edits, and an edit that never reached Orca still matches', () => {
  const storage = sharedStorage()
  const a = frame(storage, SOUP)
  a.tab.save({ ...a.view, mode: 'edit' })
  const edited = SOUP.replace('title: Soup', 'title: Onion soup')
  a.tab.setDocument(fingerprintText(edited))
  a.tab.release()
  // Orca has the edit: the new frame gets the edited text.
  assert.equal(visit(storage, edited).tab.match, 'exact')
  // The frame went before the edit was sent: Orca hands back the text before it.
  const b = frame(storage, SOUP)
  assert.equal(b.tab.match, 'exact')
  assert.equal(b.view.mode, 'edit')
  assert.equal(storage.entries().length, 1)
})

test('a file changed outside comes back by its shared lines, copied to an entry of its own, without drafts', () => {
  const storage = sharedStorage()
  const a = frame(storage, SOUP)
  a.tab.save({ ...a.view, mode: 'cook', step: 1, drafts: [{ key: 'meta:title', value: 'x', original: 'Soup' }], focus: { key: 'meta:title', start: 1, end: 1 } })
  a.tab.release()
  const [key] = storage.entries()
  const before = storage.getItem(key)
  const agentWrote = SOUP.replace('Season with @salt.', 'Season with @salt and @pepper.')
  const b = frame(storage, agentWrote)
  assert.equal(b.tab.match, 'similar')
  assert.equal(b.tab.contested, false)
  assert.equal(b.view.mode, 'cook')
  assert.equal(b.view.step, 1)
  assert.deepEqual(b.view.drafts, [])
  assert.equal(b.view.focus, null)
  b.tab.save({ ...b.view, mode: 'read' })
  // A new entry for the new text; the old one is left as it was, as it might be another file's.
  assert.equal(storage.entries().length, 2)
  assert.equal(storage.getItem(key), before)
  const [mine] = storage.entries().filter((k) => k !== key)
  const entry = entryOf(storage, mine)
  assert.equal(entry.hash, fingerprintText(agentWrote).hash)
  assert.equal(entry.prev, '')
  assert.deepEqual(entry.lines, fingerprintText(agentWrote).lines)
  b.tab.release()
  const again = frame(storage, agentWrote)
  assert.equal(again.tab.match, 'exact')
  assert.equal(again.view.mode, 'read')
  assert.equal(storage.entries().length, 2)
})

/** A recipe as the old New recipe template started it, under its own title and cooking time. */
const fromTemplate = (title: string, time: string) =>
  `---\ntitle: ${title}\nservings: 2\nprep time: 10 minutes\ncook time: 20 minutes\ntags:\n  - weeknight\n---\n\n> A line or two about the dish.\n\n= Prep\n\nChop the @onion{1}(finely) and crush the @garlic{2%cloves}.\n\n= Cook\n\nWarm the @olive oil{2%tbsp} in a #frying pan{} over medium heat. Add the onion and garlic and cook for ~{${time}}, until soft.\n\nSeason with @salt and @black pepper{} to taste.\n`
const STEW = fromTemplate('Stew', '5%minutes')
const CURRY = fromTemplate('Curry', '4%seconds')

test('two recipes from one template in one tab group keep their own views both ways (the reported bug)', () => {
  assert.ok(similarity(fingerprintText(STEW).lines, fingerprintText(CURRY).lines) >= 0.5, 'they share most of their lines')
  const storage = sharedStorage()
  // One group: each tab switch ends the shown frame (its lease dropped) and starts one for the next tab.
  const stew = visit(storage, STEW)
  stew.tab.save({ ...stew.view, style: 'book', styleChosen: true, mode: 'cook', step: 2 })
  saveStyle(storage, 'book')
  // Curry, opened for the first time: the Last used style, nothing else from Stew.
  const curry = frame(storage, CURRY)
  assert.equal(curry.tab.match, 'none')
  assert.deepEqual({ mode: curry.view.mode, step: curry.view.step, styleChosen: curry.view.styleChosen }, { mode: 'read', step: -1, styleChosen: false })
  curry.tab.save({ ...curry.view, style: 'card', styleChosen: true, units: 'metric', unitsChosen: true, scroll: 80 })
  saveStyle(storage, 'card')
  saveUnits(storage, 'metric')
  curry.tab.release()
  // Back to Stew: as it was left, whatever Curry chose since…
  const stew2 = frame(storage, STEW)
  assert.equal(stew2.tab.match, 'exact')
  assert.deepEqual({ style: stew2.view.style, units: stew2.view.units, mode: stew2.view.mode, step: stew2.view.step, scroll: stew2.view.scroll }, { style: 'book', units: 'orig', mode: 'cook', step: 2, scroll: 0 })
  // …and a choice in Stew now doesn't reach Curry: the reverse.
  stew2.tab.save({ ...stew2.view, style: 'card', mode: 'read' })
  stew2.tab.release()
  const curry2 = frame(storage, CURRY)
  assert.equal(curry2.tab.match, 'exact')
  assert.deepEqual({ style: curry2.view.style, units: curry2.view.units, mode: curry2.view.mode, scroll: curry2.view.scroll }, { style: 'card', units: 'metric', mode: 'read', scroll: 80 })
  curry2.tab.save({ ...curry2.view, style: 'book', mode: 'edit' })
  curry2.tab.release()
  const stew3 = frame(storage, STEW)
  assert.deepEqual({ style: stew3.view.style, mode: stew3.view.mode }, { style: 'card', mode: 'read' })
  assert.equal(storage.entries().length, 2, 'one entry each')
})

test('an entry already shared by two recipes from one template goes back to the one it was last written for', () => {
  // Before the fix, Curry took Stew's free entry over and rewrote it for its own text.
  const storage = sharedStorage()
  const old = { at: 1, workspace: 'ws', hash: fingerprintText(CURRY).hash, prev: '', lines: fingerprintText(CURRY).lines, view: { ...defaults(storage), style: 'book', styleChosen: true, mode: 'cook' } }
  storage.setItem('cookbook.tab.shared', JSON.stringify(old))
  const stew = frame(storage, STEW)
  assert.equal(stew.tab.match, 'none', 'the entry has Curry’s title line, not Stew’s')
  assert.deepEqual({ style: stew.view.style, mode: stew.view.mode }, { style: 'card', mode: 'read' })
  assert.equal(frame(storage, CURRY).tab.match, 'exact')
})

test('a recipe changed outside, title and all, keeps its view only if the title stayed', () => {
  const storage = sharedStorage()
  const a = visit(storage, STEW)
  a.tab.save({ ...a.view, mode: 'cook' })
  const edited = STEW.replace('5%minutes', '6%minutes')
  assert.equal(frame(storage, edited).view.mode, 'cook', 'an agent changed the time')
  const renamed = fromTemplate('Beef stew', '5%minutes')
  assert.equal(frame(storage, renamed).tab.match, 'none', 'a new title is another recipe')
})

test('untitled recipes sharing most lines: the second starts from the first one’s view once, then each keeps its own', () => {
  const plain = (time: string) => fromTemplate('x', time).replace('title: x\n', '')
  const [one, two] = [plain('5%minutes'), plain('4%seconds')]
  assert.equal(fingerprintText(one).title, undefined)
  const storage = sharedStorage()
  const a = visit(storage, one)
  a.tab.save({ ...a.view, mode: 'cook' })
  // Nothing tells a changed file from another file here: the view is copied, not taken over.
  const b = frame(storage, two)
  assert.equal(b.tab.match, 'similar')
  assert.equal(b.view.mode, 'cook')
  b.tab.save({ ...b.view, mode: 'edit' })
  b.tab.release()
  const a2 = frame(storage, one)
  assert.equal(a2.tab.match, 'exact')
  assert.equal(a2.view.mode, 'cook')
  a2.tab.save({ ...a2.view, mode: 'read' })
  a2.tab.release()
  assert.equal(frame(storage, two).view.mode, 'edit')
})

test('the title line: front matter title or >> title, nowhere else', () => {
  const line = (text: string) => fingerprintText(text).lines[0]
  assert.equal(fingerprintText(SOUP).title, fingerprintText('title: Soup').lines[0])
  assert.equal(fingerprintText('>> title: Soup\nChop @onion{1}.\n').title, line('>> title: Soup'))
  assert.equal(fingerprintText('>> servings: 2\n>>  Title : Soup\n').title, line('>>  Title : Soup'))
  assert.equal(fingerprintText('title: Soup\nChop @onion{1}.\n').title, undefined, 'not in front matter')
  assert.equal(fingerprintText('---\nservings: 2\n---\ntitle: Soup\n').title, undefined, 'after the front matter')
  assert.equal(fingerprintText('---\nsource:\n  title: Soups\ntitle: Soup\n---\n').title, line('title: Soup'), 'a nested title is not the recipe’s')
  assert.equal(fingerprintBytes(new Uint8Array([1, 2])).title, undefined)
})

test('a frame whose text changes records the new title', () => {
  const storage = sharedStorage()
  const a = frame(storage, STEW)
  a.tab.save(a.view)
  const renamed = fromTemplate('Beef stew', '5%minutes')
  a.tab.setDocument(fingerprintText(renamed))
  a.tab.release()
  const [key] = storage.entries()
  assert.equal((entryOf(storage, key) as { title?: string }).title, fingerprintText(renamed).title)
  assert.equal(frame(storage, renamed).tab.match, 'exact')
  assert.equal(frame(storage, STEW).tab.match, 'exact', 'the text before the edit, by prev')
})

test('a recipe open in another frame is never taken over: its view is copied, without drafts', () => {
  const storage = sharedStorage()
  const a = frame(storage, SOUP)
  const typed = { ...a.view, mode: 'edit' as const, scroll: 120, drafts: [{ key: 'meta:title', value: 'Soup!', original: 'Soup' }], focus: { key: 'meta:title', start: 5, end: 5 } }
  a.tab.save(typed)
  // A copy of the file, opened beside it: same text.
  const copy = frame(storage, SOUP)
  assert.equal(copy.tab.match, 'exact')
  assert.equal(copy.tab.contested, true)
  assert.equal(copy.view.mode, 'edit')
  assert.equal(copy.view.scroll, 120)
  assert.deepEqual(copy.view.drafts, [], "the other frame's typing stays there")
  assert.equal(copy.view.focus, null)
  copy.tab.save({ ...copy.view, mode: 'cook' })
  // A copy changed since (an agent's edit): similar text, same rule.
  const edited = SOUP.replace('Season with @salt.', 'Season with @salt and @pepper.')
  const near = frame(storage, edited)
  assert.equal(near.tab.match, 'similar')
  assert.equal(near.tab.contested, true)
  near.tab.save({ ...near.view, mode: 'read' })
  a.tab.save(typed)
  assert.equal(storage.entries().length, 3, 'one entry per open frame')
  assert.deepEqual(storage.entries().map((k) => entryOf(storage, k).view.mode).sort(), ['cook', 'edit', 'read'], 'each kept its own')
  // Once they go, a new frame on the text takes an entry over again.
  a.tab.release()
  copy.tab.release()
  near.tab.release()
  const again = frame(storage, SOUP)
  assert.equal(again.tab.contested, false)
  assert.equal(again.tab.match, 'exact')
})

test('an expired, released or unanswered lease lets the next frame take the entry over', () => {
  const storage = sharedStorage()
  let now = 1_000_000
  const clock = () => now
  // Expired: the frame went without a pagehide and stopped renewing.
  const a = frame(storage, SOUP, 'ws', clock)
  a.tab.save({ ...a.view, mode: 'cook' })
  now += LEASE_MS - 1
  assert.equal(frame(storage, SOUP, 'ws', clock).tab.contested, true, 'still fresh')
  now += 2
  const b = frame(storage, SOUP, 'ws', clock)
  assert.equal(b.tab.contested, false)
  assert.equal(b.view.mode, 'cook')
  // Renewed: held again.
  b.tab.save({ ...b.view, mode: 'edit', drafts: [{ key: 'k', value: 'v', original: 'o' }] })
  now += LEASE_MS - 1
  b.tab.beat()
  now += LEASE_MS - 1
  assert.equal(frame(storage, SOUP, 'ws', clock).tab.contested, true)
  // Fresh but unanswered: the holder renewed before the ping and not since, so it is gone.
  const since = pingTabs(storage, now)
  assert.equal(storage.getItem(PING_KEY), String(now))
  now += 200
  const c = frame(storage, SOUP, 'ws', clock, since)
  assert.equal(c.tab.contested, false)
  assert.deepEqual(c.view.drafts, [{ key: 'k', value: 'v', original: 'o' }], 'the same tab back: its typing too')
  // Answered: the holder renewed after the ping.
  const since2 = pingTabs(storage, now)
  now += 5
  c.tab.beat()
  assert.equal(frame(storage, SOUP, 'ws', clock, since2).tab.contested, true)
  // Released.
  c.tab.release()
  assert.equal(frame(storage, SOUP, 'ws', clock).tab.contested, false)
  assert.equal(storage.entries().length, 1)
})

test('a frame that finds another live frame holding its entry moves its view to a new one', () => {
  const storage = sharedStorage()
  let now = 1_000_000
  const clock = () => now
  const a = frame(storage, SOUP, 'ws', clock)
  a.tab.save({ ...a.view, mode: 'cook' })
  // A is hidden and stops renewing; a frame on the same text takes the entry once the lease lapses.
  now += LEASE_MS
  const b = frame(storage, SOUP, 'ws', clock)
  assert.equal(b.tab.contested, false)
  b.tab.save({ ...b.view, mode: 'edit' })
  const [key] = storage.entries()
  // A shows again: its beat sees B's lease and moves.
  a.tab.beat()
  assert.equal(storage.entries().length, 2)
  assert.equal(entryOf(storage, key).view.mode, 'edit', "B's entry untouched")
  a.tab.save({ ...a.view, mode: 'read' })
  assert.equal(entryOf(storage, key).view.mode, 'edit')
  // The same through a save, without a beat first.
  now += LEASE_MS
  const c = frame(storage, BREAD, 'ws', clock)
  c.tab.save(c.view)
  now += LEASE_MS
  const d = frame(storage, BREAD, 'ws', clock)
  assert.equal(d.tab.contested, false)
  d.tab.save({ ...d.view, mode: 'cook' })
  c.tab.save({ ...c.view, mode: 'edit' })
  const bread = storage.entries().map((k) => entryOf(storage, k)).filter((e) => e.hash === fingerprintText(BREAD).hash)
  assert.deepEqual(bread.map((e) => e.view.mode).sort(), ['cook', 'edit'])
  // Once A goes, a new frame on its text takes A's entry, free, before B's, held.
  a.tab.release()
  b.tab.beat()
  const e = frame(storage, SOUP, 'ws', clock)
  assert.equal(e.tab.contested, false)
  assert.equal(e.view.mode, 'read')
  // Both held now: the next one copies.
  assert.equal(frame(storage, SOUP, 'ws', clock).tab.contested, true)
})

test('an unrelated recipe and another workspace start from the defaults', () => {
  const storage = sharedStorage()
  const a = frame(storage, SOUP, 'ws-1')
  a.tab.save({ ...a.view, mode: 'edit' })
  a.tab.release()
  assert.equal(frame(storage, BREAD, 'ws-1').tab.match, 'none')
  assert.equal(frame(storage, SOUP, 'ws-2').tab.match, 'none', 'the same file in another worktree')
  assert.equal(frame(storage, SOUP, '').tab.match, 'exact', 'Orca did not say which workspace')
})

test('old entries go, and storage keeps at most the limit', () => {
  const storage = sharedStorage()
  const day = 24 * 60 * 60 * 1000
  let now = 0
  const old = frame(storage, SOUP, 'ws', () => now)
  old.tab.save(old.view)
  now = 91 * day
  for (let i = 0; i < TAB_LIMIT + 20; i++) {
    now += 1
    const f = frame(storage, `Recipe ${i}\nStep @thing{${i}}.\n`, 'ws', () => now)
    f.tab.save(f.view)
  }
  assert.ok(storage.entries().length <= TAB_LIMIT + 1, `${storage.entries().length} entries`)
  // The 90-day-old entry was dropped on the next open.
  assert.equal(frame(storage, SOUP, 'ws', () => now).tab.match, 'none')
  // Least recently used first.
  assert.equal(prune(storage, 10, Infinity, now), 10)
  const kept = storage.entries().map((k) => JSON.parse(storage.getItem(k) ?? '{}').at as number)
  assert.equal(Math.min(...kept), now - 9)
  storage.setItem('cookbook.tab.broken', '{not json')
  storage.setItem('cookbook.lease.broken', '{not json')
  prune(storage, 10, Infinity, now)
  assert.equal(storage.getItem('cookbook.tab.broken'), null)
  assert.equal(storage.getItem('cookbook.lease.broken'), null)
  // Leases go once they lapse; live ones stay.
  const leases = () => Array.from(storage.map.keys()).filter((k) => k.startsWith('cookbook.lease.')).length
  assert.ok(leases() > 0)
  prune(storage, 10, Infinity, now + LEASE_MS - 1)
  assert.ok(leases() > 0)
  prune(storage, 10, Infinity, now + LEASE_MS)
  assert.equal(leases(), 0)
  assert.equal(storage.getItem('cookbook.style') ?? 'unset', 'unset', 'other keys are left alone')
})

test('a full storage makes room, and missing or refusing storage just forgets', () => {
  const storage = sharedStorage()
  for (let i = 0; i < 40; i++) {
    const f = frame(storage, `Recipe ${i}\n`)
    f.tab.save(f.view)
  }
  let full = true
  const setItem = storage.setItem
  storage.setItem = (k: string, v: string) => {
    if (full && k.startsWith('cookbook.tab.')) {
      full = false
      throw new Error('QuotaExceededError')
    }
    setItem(k, v)
  }
  const f = frame(storage, SOUP)
  f.tab.save({ ...f.view, mode: 'cook' })
  f.tab.release()
  assert.equal(frame(storage, SOUP).view.mode, 'cook')

  const none = openTab(undefined, fingerprintText(SOUP), 'ws', defaults(sharedStorage()))
  assert.equal(none.restored, null)
  none.save(defaults(sharedStorage()))
  const refusing = { length: 1, key: () => { throw new Error('denied') }, getItem: () => { throw new Error('denied') }, setItem: () => { throw new Error('denied') }, removeItem: () => { throw new Error('denied') } }
  const r = openTab(refusing, fingerprintText(SOUP), 'ws', defaults(sharedStorage()))
  assert.equal(r.match, 'none')
  r.save(defaults(sharedStorage()))
})

test('a stored view is read field by field, malformed parts taking the defaults', () => {
  const base = defaults(sharedStorage())
  assert.deepEqual(readView(null, base), base)
  const v = readView({ mode: 'fly', style: 'book', factor: -2, units: 'imperial', region: { key: 'r', region: 'mars' }, step: -9, index: 2.7, filter: 3, checked: ['a', 4], scroll: 'x', focus: { key: '' }, drafts: [{ key: 'k', value: 'v', original: 'o' }, { key: 'bad' }] }, base)
  // No chosen flags (an entry from before them): Cookbook differs from the last style chosen, Card, so it counts as chosen.
  assert.deepEqual(v, { ...base, style: 'book', styleChosen: true, step: -1, index: 2, checked: ['a'], drafts: [{ key: 'k', value: 'v', original: 'o' }] })
  assert.deepEqual(readView({ style: 'book', styleChosen: false, units: 'us', unitsChosen: 'yes' }, base, { units: 'metric', style: 'card' }), { ...base, style: 'book', units: 'us', unitsChosen: true })
})

test('fingerprints: same text same hash; lines compared as sets; bytes match exactly', () => {
  assert.equal(fingerprintText(SOUP).hash, fingerprintText(SOUP).hash)
  assert.notEqual(fingerprintText(SOUP).hash, fingerprintText(SOUP + ' ').hash)
  assert.equal(similarity(fingerprintText(SOUP).lines, fingerprintText(SOUP).lines), 1)
  assert.equal(similarity(fingerprintText(SOUP).lines, fingerprintText(BREAD).lines) < 0.5, true)
  assert.equal(similarity([], []), 0)
  const bytes = new Uint8Array([1, 2, 3])
  assert.equal(fingerprintBytes(bytes).hash, fingerprintBytes(new Uint8Array([1, 2, 3])).hash)
  assert.notEqual(fingerprintBytes(bytes).hash, fingerprintBytes(new Uint8Array([1, 2, 4])).hash)
  assert.deepEqual(fingerprintBytes(bytes).lines, [])
})
