// The card's one undo history through the real Edit view (editor/app.ts, editor/field-undo.ts) in
// happy-dom: typing grouped into steps, Cmd+Z falling back from a field's typing to the document's
// steps, redo, the caret going back to where the change was, a Fix after typing as two steps, and
// an outside change as a step. Recipes are fragments from the survey of 1,301 real recipes.
import { assert, test } from 'orca/testing'
import { Window } from 'happy-dom'
import { openEditor, type EditorUnderTest } from './dom/editor'

// From cook/breads/Another Lemon Blueberry Bread.cook.
const BREAD = `>> serves: 10

In a #medium bowl{}, whisk the @all-purpose flour{1.5%cups}, @baking powder{1%tsp} and @salt{1%tsp}, and set aside.

Immediately pour batter into prepared pan and bake for 55 to ~{65%minutes}, or until a toothpick inserted in the center of the loaf comes out clean.
`
const STEP0 = 'In a #medium bowl{}, whisk the @all-purpose flour{1.5%cups}, @baking powder{1%tsp} and @salt{1%tsp}, and set aside.'
const STEP1 = 'Immediately pour batter into prepared pan and bake for 55 to ~{65%minutes}, or until a toothpick inserted in the center of the loaf comes out clean.'

/** The clock the field's typing steps see while `type` runs, so a test can pause without waiting. */
let now = 1_000_000

/** Opens BREAD in Edit, runs `body`, and always closes the editor (its timers would keep the test running). */
async function edit(body: (t: EditorUnderTest) => Promise<void>) {
  const t = await openEditor(Window, BREAD)
  try {
    await t.mode('Edit')
    await body(t)
  } finally {
    t.close()
  }
}

const focused = (t: EditorUnderTest) => t.window.document.activeElement as unknown as HTMLTextAreaElement

/** Types `text` at the caret of the focused field, one key at a time, as the browser's editing does. */
function type(t: EditorUnderTest, text: string) {
  const real = Date.now
  Date.now = () => now
  try {
    for (const ch of text) {
      now += 50
      ;(t.window.document as unknown as Document).execCommand('insertText', false, ch)
    }
  } finally {
    Date.now = real
  }
}

/** Leaves the focused field as Tab would: the browser's change event, then blur. */
async function leave(t: EditorUnderTest) {
  const el = focused(t)
  el.dispatchEvent(new t.window.InputEvent('change', { bubbles: true }) as unknown as Event)
  await t.blur()
}

test('typing pauses are steps; Cmd+Z takes them back, then the document’s last step, with the caret where that was', async () => {
  await edit(async (t) => {
    // A committed edit in step 1: the document's step.
    t.caret(t.stepField(1), STEP1.length)
    type(t, ' Cool.')
    await leave(t)
    assert.equal(t.stepField(1).value, `${STEP1} Cool.`)
    // Two bursts of typing in step 0, a pause between.
    t.caret(t.stepField(0), STEP0.length)
    type(t, ' Sift')
    now += 2000
    type(t, ' twice')
    assert.equal(t.stepField(0).value, `${STEP0} Sift twice`)
    await t.key('z', { mod: true })
    assert.equal(t.stepField(0).value, `${STEP0} Sift`)
    assert.equal(focused(t).selectionStart, `${STEP0} Sift`.length)
    await t.key('z', { mod: true })
    assert.equal(t.stepField(0).value, STEP0)
    // Nothing of step 0's left: the document's last step, in step 1, and the caret goes there.
    await t.key('z', { mod: true })
    assert.equal(t.stepField(1).value, STEP1)
    assert.equal(focused(t), t.stepField(1))
    assert.equal(focused(t).selectionStart, STEP1.length)
    assert.equal(await t.text(), BREAD)
    // Redo mirrors it: Cmd+Shift+Z, and Cmd+Y.
    await t.key('z', { mod: true, shift: true })
    assert.equal(t.stepField(1).value, `${STEP1} Cool.`)
    assert.equal(focused(t).selectionStart, `${STEP1} Cool.`.length)
    await t.key('z', { mod: true })
    await t.key('y', { mod: true })
    assert.equal(await t.text(), BREAD.replace(STEP1, `${STEP1} Cool.`))
  })
})

test('typing in a field clears the document’s redo', async () => {
  await edit(async (t) => {
    t.caret(t.stepField(1), STEP1.length)
    type(t, ' Cool.')
    await leave(t)
    await t.key('z', { mod: true, target: t.root })
    assert.equal(t.stepField(1).value, STEP1)
    t.caret(t.stepField(0), 0)
    type(t, 'Then')
    await t.key('z', { mod: true })
    assert.equal(t.stepField(0).value, STEP0, 'the typing first')
    await t.key('z', { mod: true, shift: true })
    assert.equal(t.stepField(0).value, `Then${STEP0}`, 'redo in the field puts the typing back')
    await t.key('z', { mod: true, shift: true })
    assert.equal(t.stepField(1).value, STEP1, 'the undone document step is gone from redo')
  })
})

test('a Fix after typing commits as two steps: one Cmd+Z takes back the fix, the next the typing', async () => {
  await edit(async (t) => {
    t.caret(t.stepField(1), STEP1.length)
    type(t, ' Cool.')
    t.caret(t.stepField(1), 'Immediately pour batter into prepared pan and bake for 5'.length)
    await t.press(t.button('Fix'))
    const fixed = STEP1.replace('55 to ~{65%minutes}', '~{55-65%minutes}')
    assert.equal(t.stepField(1).value, `${fixed} Cool.`)
    assert.equal(await t.text(), BREAD.replace(STEP1, `${fixed} Cool.`))
    await t.key('z', { mod: true })
    assert.equal(t.stepField(1).value, `${STEP1} Cool.`)
    await t.key('z', { mod: true })
    assert.equal(t.stepField(1).value, STEP1)
    assert.equal(await t.text(), BREAD)
  })
})

test('Cmd+Z outside a field undoes a rating and a favorite, one each', async () => {
  await edit(async (t) => {
    await t.press(t.root.querySelector<HTMLButtonElement>('[data-key="mark:rating:4"]') as HTMLButtonElement)
    await t.press(t.root.querySelector<HTMLButtonElement>('[data-key="mark:favorite"]') as HTMLButtonElement)
    const both = await t.text()
    assert.match(both, /rating: 4/)
    await t.key('z', { mod: true })
    assert.ok(!/favorite/.test(await t.text()))
    assert.match(await t.text(), /rating: 4/)
    await t.key('z', { mod: true })
    assert.equal(await t.text(), BREAD)
  })
})

test('an outside change is a step: Cmd+Z in a field takes it back after the field’s own typing', async () => {
  await edit(async (t) => {
    t.host.replace(BREAD.replace('>> serves: 10', '>> serves: 12'))
    await t.settle()
    t.caret(t.stepField(0), 0)
    type(t, 'First, ')
    await t.key('z', { mod: true })
    assert.equal(t.stepField(0).value, STEP0)
    await t.key('z', { mod: true })
    assert.equal(await t.text(), BREAD)
    await t.key('z', { mod: true, shift: true })
    assert.match(await t.text(), /serves: 12/)
  })
})

test('Escape puts the field’s text back and Cmd+Z then goes to the document', async () => {
  await edit(async (t) => {
    await t.press(t.root.querySelector<HTMLButtonElement>('[data-key="mark:favorite"]') as HTMLButtonElement)
    t.caret(t.stepField(0), 0)
    type(t, 'xx')
    await t.key('Escape')
    t.caret(t.stepField(0), 0)
    await t.key('z', { mod: true })
    assert.equal(t.stepField(0).value, STEP0)
    assert.equal(await t.text(), BREAD)
  })
})
