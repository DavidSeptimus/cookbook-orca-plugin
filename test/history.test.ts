// The card editor's one undo history (src/history.ts, editor/controller.ts): card actions, fixes,
// ratings and favorites are single steps; an outside change is a step too; a field's typing has
// steps of its own until it commits; and a tab's memory brings the history back only to the very
// text it ends at. Recipes are fragments from the survey of 1,301 real recipes.
import { assert, mockEditorHost, test } from 'orca/testing'
import { HISTORY_LIMIT, OUTSIDE_BURST_MS, RecipeController } from '../editor/controller'
import { startText } from '../editor/sync'
import { cooklang } from '../src/formats'
import { applyFixes, stepIssues } from '../src/formats/cooklang/issues'
import { changedField, changeEnd, FieldHistory, readStoredHistory, restoreHistory, storeHistory, TYPING_PAUSE_MS, type HistoryStep } from '../src/history'
import { fingerprintText, openTab, type TabView } from '../src/tab-memory'

// From cook/breads/Another Lemon Blueberry Bread.cook, and two fragments the survey quotes.
const BREAD = `>> source: https://www.glorioustreats.com/lemon-blueberry-bread/
>> total time: 1 hour 30 minutes
>> serves: 10

In a #medium bowl{}, whisk the @all-purpose flour{1.5%cups}, @baking powder{1%tsp} and @salt{1%tsp}, and set aside.

Combine the @soy milk{1%cup}, @honey{2%tsp}, @almond butter (optional){1.5%tsp}, @vanilla{1/2%tsp} in a #small saucepan{}.

Immediately pour batter into prepared pan and bake for 55 to ~{65%minutes}, or until a toothpick inserted in the center of the loaf comes out clean.

Add drained @diced tomatoes{14.5%oz%can}; cook ~{2%minutes}.
`

async function open(text: string, now?: () => number) {
  const host = mockEditorHost({ text })
  const session = await startText(cooklang)
  const controller = new RecipeController(cooklang, session, { now })
  const recipe = () => controller.state.file?.recipes[0]
  return {
    host,
    session,
    controller,
    steps: () => recipe()?.stepSections.flatMap((s) => s.steps) ?? [],
    recipe,
    close() {
      controller.dispose()
      session.dispose()
      host.dispose()
    }
  }
}

/** A clock the test moves. */
function clock(start = 1_000_000) {
  let t = start
  return { now: () => t, tick: (ms: number) => void (t += ms) }
}

test('card actions, a field commit, a Fix, Fix all, a rating and a favorite are one step each, undone in order', async () => {
  const t = await open(BREAD)
  const texts = [t.controller.source]
  const step = (edit: Parameters<typeof t.controller.apply>[0], origin: string | null = null) => {
    assert.ok(t.controller.apply(edit, origin))
    texts.push(t.controller.source)
  }
  const optional = t.steps()[1]
  step({ kind: 'step.update', id: optional.id, source: optional.source.replace('@honey{2%tsp}', '@honey{1%Tbsp}') }, `${optional.id}:source`)
  const problem = stepIssues(t.steps()[1].source).find((p) => p.fix && t.steps()[1].source.slice(p.start, p.end).includes('optional'))
  assert.ok(problem, 'the survey’s (optional) inside a name has a fix')
  step({ kind: 'step.update', id: optional.id, source: applyFixes(t.steps()[1].source, [problem]) }, `${optional.id}:source`)
  assert.ok(t.controller.source.includes('@?almond butter{1.5%tsp}'))
  step({ kind: 'markup.fix', issue: 'timer-range' })
  assert.ok(t.controller.source.includes('bake for ~{55-65%minutes}'))
  step({ kind: 'rating', value: 4 })
  step({ kind: 'favorite', value: true })
  step({ kind: 'step.remove', id: t.steps()[3].id })
  for (let i = texts.length - 2; i >= 0; i--) {
    assert.ok(t.controller.undo())
    assert.equal(t.controller.source, texts[i])
  }
  assert.equal(t.controller.undo(), null)
  for (let i = 1; i < texts.length; i++) {
    assert.ok(t.controller.redo())
    assert.equal(t.controller.source, texts[i])
  }
  await t.host.flush()
  assert.equal(t.host.text, texts[texts.length - 1])
  t.close()
})

test('a step remembers the field it was committed from', async () => {
  const t = await open(BREAD)
  t.controller.apply({ kind: 'meta', field: 'servings', value: '12' }, 'meta:servings')
  t.controller.apply({ kind: 'rating', value: 5 })
  assert.equal(t.controller.undo()?.origin, null)
  assert.equal(t.controller.undo()?.origin, 'meta:servings')
  t.close()
})

test('a new edit clears redo, and so does typing starting in a field', async () => {
  const t = await open(BREAD)
  t.controller.apply({ kind: 'favorite', value: true })
  t.controller.undo()
  assert.ok(t.controller.canRedo)
  t.controller.apply({ kind: 'rating', value: 3 })
  assert.equal(t.controller.canRedo, false)
  t.controller.apply({ kind: 'rating', value: 4 })
  t.controller.undo()
  assert.ok(t.controller.canRedo)
  t.controller.dropRedo()
  assert.equal(t.controller.canRedo, false)
  assert.ok(t.controller.canUndo, 'undo is kept')
  t.close()
})

test('an outside change (Source view, git, an agent) is a step: undo goes back across it exactly, redo puts it back', async () => {
  const c = clock()
  const t = await open(BREAD, c.now)
  t.controller.apply({ kind: 'markup.fix', issue: 'timer-range' })
  const fixed = t.controller.source
  await t.host.flush()
  c.tick(5000)
  // Another tab of the file, in Source view, fixes the container size by hand.
  const outside = fixed.replace('@diced tomatoes{14.5%oz%can}', '@diced tomatoes{1%can}(14.5 oz)')
  t.host.replace(outside)
  await t.host.flush()
  assert.equal(t.controller.source, outside)
  assert.equal(t.controller.undo()?.outside, true)
  assert.equal(t.controller.source, fixed)
  assert.ok(t.controller.undo())
  assert.equal(t.controller.source, BREAD)
  await t.host.flush()
  assert.equal(t.host.text, BREAD)
  t.controller.redo()
  t.controller.redo()
  await t.host.flush()
  assert.equal(t.host.text, outside)
  t.close()
})

test('outside changes in a burst are one step; a pause or a card edit between makes two', async () => {
  const c = clock()
  const t = await open(BREAD, c.now)
  // Source view typing `>> servings: 12` a few characters at a time.
  for (const v of ['1', '12']) {
    t.host.replace(BREAD.replace('>> serves: 10', `>> serves: 10\n>> yield: ${v}`))
    await t.host.flush()
    c.tick(OUTSIDE_BURST_MS / 4)
  }
  assert.ok(t.controller.undo())
  assert.equal(t.controller.source, BREAD, 'the burst is one step')
  assert.equal(t.controller.canUndo, false)
  t.controller.redo()
  c.tick(OUTSIDE_BURST_MS + 1)
  t.host.replace(t.controller.source.replace('yield: 12', 'yield: 14'))
  await t.host.flush()
  t.controller.undo()
  assert.ok(t.controller.source.includes('yield: 12'), 'after a pause, a step of its own')
  t.close()
})

test('an outside change that breaks the file can be undone from the card', async () => {
  const t = await open('---\ntitle: Toast\n---\nToast @bread{2%slices}.\n')
  t.host.replace('---\ntitle: [Toast\n---\nToast @bread{2%slices}.\n')
  await t.host.flush()
  if (t.controller.state.error) {
    assert.equal(t.controller.editable, false)
  }
  assert.ok(t.controller.undo())
  assert.equal(t.controller.source, '---\ntitle: Toast\n---\nToast @bread{2%slices}.\n')
  t.close()
})

test('the history keeps its last 200 steps', async () => {
  const t = await open(BREAD)
  for (let i = 0; i < HISTORY_LIMIT + 5; i++) {
    t.controller.apply({ kind: 'meta', field: 'servings', value: String(i + 11) })
  }
  let undone = 0
  while (t.controller.undo()) {
    undone++
  }
  assert.equal(undone, HISTORY_LIMIT)
  assert.ok(t.controller.source.includes('servings: 15') || t.controller.source.includes('serves: 15'))
  t.close()
})

// ---------------------------------------------------------------- a field's own steps

test('typing in a field: steps break at a pause, a change of kind or a caret jump; undo then redo walk them', () => {
  const drawn = 'bake for 55 to ~{65%minutes}'
  const f = new FieldHistory(drawn)
  let now = 0
  const type = (value: string, caret: number, kind: 'insert' | 'delete' = 'insert', gap = 100) => {
    now += gap
    f.record(value, caret, kind, now)
  }
  // ", or" typed in one go, then a pause, then " until"
  type(`${drawn},`, drawn.length + 1)
  type(`${drawn}, o`, drawn.length + 3)
  type(`${drawn}, or`, drawn.length + 4)
  type(`${drawn}, or until`, drawn.length + 10, 'insert', TYPING_PAUSE_MS + 1)
  // Backspace twice: a change of kind.
  type(`${drawn}, or unt`, drawn.length + 8, 'delete')
  // A caret jump to the start: a new step even though it's quick typing again.
  type(`Then ${drawn}, or unt`, 5)
  assert.deepEqual(f.undo(), { value: `${drawn}, or unt`, caret: 0 })
  assert.deepEqual(f.undo(), { value: `${drawn}, or until`, caret: drawn.length + 10 })
  assert.deepEqual(f.undo(), { value: `${drawn}, or`, caret: drawn.length + 4 })
  assert.deepEqual(f.undo(), { value: drawn, caret: drawn.length })
  assert.equal(f.undo(), null, 'back at what was drawn: the document’s history takes over')
  assert.deepEqual(f.redo(), { value: `${drawn}, or`, caret: drawn.length + 4 })
  // Typing after an undo drops the redo.
  type(`${drawn}, or!`, drawn.length + 5, 'insert', TYPING_PAUSE_MS + 1)
  assert.equal(f.canRedo, false)
})

test('a paste, a completion and a fix are always steps of their own; a fix after typing commits as two', () => {
  const drawn = 'Add drained @diced tomatoes{14.5%oz%can}'
  const f = new FieldHistory(drawn)
  f.record(`${drawn}; cook`, drawn.length + 6, 'insert', 10)
  assert.equal(f.beforeFix, null)
  const fixed = `Add drained @diced tomatoes{1%can}(14.5 oz); cook`
  f.record(fixed, 34, 'fix', 20)
  assert.equal(f.beforeFix, `${drawn}; cook`)
  f.record(`${fixed} ~{2%minutes}`, fixed.length + 13, 'other', 30)
  f.record(`${fixed} ~{2%minutes}.`, fixed.length + 14, 'other', 40)
  assert.equal(f.undo()?.value, `${fixed} ~{2%minutes}`)
  assert.equal(f.undo()?.value, fixed)
  assert.equal(f.undo()?.value, `${drawn}; cook`)
})

test('undo’s caret goes to the end of what changed', () => {
  assert.equal(changeEnd('@salt{1%tsp}, and set aside', '@salt{1%tsp}'), '@salt{1%tsp}'.length)
  assert.equal(changeEnd('@salt{1%tsp}', '@salt{1%tsp}, and set aside'), '@salt{1%tsp}, and set aside'.length)
  assert.equal(changeEnd('bake for ~{55-65%minutes}, or', 'bake for 55 to ~{65%minutes}, or'), 'bake for 55 to ~{'.length)
})

test('after undo the caret goes to the field the step came from, else the focused one, else the first that changed', () => {
  const before: [string, string][] = [['ingredient:0:0:name', 'all-purpose flour'], ['step:0:source', 'whisk @salt{1%tsp}'], ['step:1:source', 'bake for 55 to ~{65%minutes}']]
  const after: [string, string][] = [['ingredient:0:0:name', 'flour'], ['step:0:source', 'whisk @salt{1%tsp}'], ['step:1:source', 'bake for ~{55-65%minutes}']]
  assert.deepEqual(changedField(before, after, ['step:1:source', null]), { key: 'step:1:source', at: 'bake for ~{55-'.length })
  assert.deepEqual(changedField(before, after, [null, 'step:1:source']), { key: 'step:1:source', at: 'bake for ~{55-'.length })
  assert.deepEqual(changedField(before, after, [null, 'step:0:source']), { key: 'ingredient:0:0:name', at: 0 }, 'the focused field didn’t change: the first that did')
  assert.equal(changedField(before, before, [null, null]), null, 'a rating changes no field')
  // A step brought back by undo is a field drawn only after.
  assert.deepEqual(changedField(before, [...before, ['step:2:source', 'cook ~{2%minutes}']], [null, null]), { key: 'step:2:source', at: 'cook ~{2%minutes}'.length })
})

// ---------------------------------------------------------------- a tab's memory

const VIEW: TabView = { mode: 'edit', style: 'card', styleChosen: false, styleSetting: null, factor: 1, units: 'orig', unitsChosen: false, unitsSetting: null, region: null, step: -1, index: 0, filter: '', category: null, checked: [], scroll: 0, focus: null, drafts: [] }

function storage() {
  const map = new Map<string, string>()
  return {
    map,
    get length() {
      return map.size
    },
    key: (i: number) => Array.from(map.keys())[i] ?? null,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k)
  }
}

/** A frame on `text` that edits, keeps its history in the tab's memory, saves and goes (a tab switch). */
async function editAndLeave(store: ReturnType<typeof storage>, edits: (c: RecipeController) => void) {
  const t = await open(BREAD)
  const tab = openTab(store, fingerprintText(t.controller.source), 'ws', VIEW, { newId: () => 'tab1' })
  const keep = () => {
    const doc = fingerprintText(t.controller.source)
    tab.setHistory(t.controller.storedHistory(doc.hash))
    tab.setDocument(doc)
  }
  t.controller.onUpdate(keep)
  tab.save(VIEW)
  edits(t.controller)
  tab.save(VIEW)
  tab.release()
  const left = t.controller.source
  t.close()
  return left
}

test('a tab switched away and back keeps its undo history', async () => {
  const store = storage()
  const texts: string[] = []
  const left = await editAndLeave(store, (c) => {
    texts.push(c.source)
    c.apply({ kind: 'markup.fix', issue: 'timer-range' })
    texts.push(c.source)
    c.apply({ kind: 'rating', value: 4 }, null)
    texts.push(c.source)
    c.apply({ kind: 'favorite', value: true })
    c.undo()
  })
  // Orca starts a new frame on the same text.
  const t = await open(left)
  const tab = openTab(store, fingerprintText(left), 'ws', VIEW)
  assert.equal(tab.match, 'exact')
  assert.ok(tab.history)
  t.controller.restoreHistory(tab.history)
  assert.ok(t.controller.redo(), 'redo comes back too')
  assert.ok(t.controller.source.includes('favorite: yes') || t.controller.source.includes('favorite: true'))
  t.controller.undo()
  assert.ok(t.controller.undo())
  assert.equal(t.controller.source, texts[1])
  assert.ok(t.controller.undo())
  assert.equal(t.controller.source, texts[0])
  assert.equal(t.controller.undo(), null)
  t.close()
})

test('a tab’s memory never brings back a history for other text', async () => {
  const store = storage()
  const left = await editAndLeave(store, (c) => {
    c.apply({ kind: 'markup.fix', issue: 'timer-range' })
  })
  // Changed while the card wasn't open (Source view in the same tab, git): the entry still matches
  // on its lines and keeps the view, but the history ended at another text.
  const changed = left.replace('>> serves: 10', '>> serves: 12')
  const similar = openTab(store, fingerprintText(changed), 'ws', VIEW)
  assert.notEqual(similar.match, 'none')
  assert.equal(similar.history, null)
  // The text before the last edit, as when that edit never reached Orca.
  const lost = openTab(store, fingerprintText(BREAD), 'ws', VIEW)
  assert.equal(lost.match, 'exact')
  assert.equal(lost.history, null)
})

test('a second tab of the same file starts with no history of its own', async () => {
  const store = storage()
  const t = await open(BREAD)
  const first = openTab(store, fingerprintText(BREAD), 'ws', VIEW, { newId: () => 'tab1', owner: 'one' })
  t.controller.apply({ kind: 'rating', value: 2 })
  const doc = fingerprintText(t.controller.source)
  first.setHistory(t.controller.storedHistory(doc.hash))
  first.setDocument(doc)
  first.save(VIEW)
  // The first tab is still open, holding its entry: the second copies the view, not the history.
  const second = openTab(store, doc, 'ws', VIEW, { newId: () => 'tab2', owner: 'two' })
  assert.equal(second.contested, true)
  assert.equal(second.history, null)
  t.close()
})

test('a stored history keeps the newest steps within its budget and rebuilds exactly', () => {
  const texts = ['a', 'ab', 'abc', 'abcd', 'abcde']
  const steps: HistoryStep[] = texts.slice(1).map((after, i) => ({ before: texts[i], after, outside: i === 1, at: i, origin: i === 2 ? 'step:0:source' : null }))
  const all = storeHistory(steps, [], 'end')
  const back = restoreHistory('abcde', all)
  assert.deepEqual(back.undo, steps)
  const two = storeHistory(steps, [], 'end', 2)
  assert.deepEqual(restoreHistory('abcde', two).undo.map((s) => s.before), ['abc', 'abcd'])
  // Redo: the next redo first in storage, last in the stack.
  const redo: HistoryStep[] = [{ before: 'abcde', after: 'abcdef', outside: false, at: 9, origin: null }, { before: 'abcd', after: 'abcde', outside: false, at: 8, origin: null }]
  const stored = storeHistory([], redo, 'end')
  assert.deepEqual(restoreHistory('abcd', stored).redo, redo)
  // A step that doesn't fit the text stops the rebuild there.
  assert.equal(restoreHistory('abXde', all).undo.length, 2)
  assert.equal(readStoredHistory({ end: 1 }), null)
  assert.deepEqual(readStoredHistory({ end: 'h', undo: [{ at: -1, del: '', ins: 'x', time: 0 }, { at: 0, del: '', ins: 'x', time: 0 }], redo: [] })?.undo.length, 1)
})
