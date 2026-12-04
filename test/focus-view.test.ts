// Leaving a field with typing in it, by a click or Tab, through the real Edit view (editor/app.ts)
// in happy-dom, with Chromium's focus change modelled (test/dom/editor.ts): the typing commits, the
// view shows it, and focus and the caret end up where the click landed, in every kind of field; a
// button clicked after typing is still pressed. The recipe is a fragment from the survey of 1,301
// real recipes (cook/breads/Another Lemon Blueberry Bread.cook).
import { assert, test } from 'orca/testing'
import { Window } from 'happy-dom'
import { openEditor, type EditorUnderTest } from './dom/editor'

const BREAD = `>> serves: 10

In a #medium bowl{}, whisk the @all-purpose flour{1.5%cups}, @baking powder{1%tsp} and @salt{1%tsp}, and set aside.

Immediately pour batter into prepared pan and bake for 55 to ~{65%minutes}, or until a toothpick inserted in the center of the loaf comes out clean.
`
const STEP0 = 'In a #medium bowl{}, whisk the @all-purpose flour{1.5%cups}, @baking powder{1%tsp} and @salt{1%tsp}, and set aside.'
const STEP1 = 'Immediately pour batter into prepared pan and bake for 55 to ~{65%minutes}, or until a toothpick inserted in the center of the loaf comes out clean.'

async function edit(body: (t: EditorUnderTest) => Promise<void>) {
  const t = await openEditor(Window, BREAD)
  try {
    await t.mode('Edit')
    await body(t)
  } finally {
    t.close()
  }
}

type Field = HTMLInputElement | HTMLTextAreaElement

const field = (t: EditorUnderTest, key: string) => (t.root.querySelector(`[data-key="${key}"]`) as Field | null) ?? assert.fail(`no field ${key}`)
const focused = (t: EditorUnderTest) => t.window.document.activeElement as unknown as Field

/** Puts the caret at the end of a field and types there, as the browser's editing does. */
function typeAtEnd(t: EditorUnderTest, el: Field, text: string) {
  t.caret(el, el.value.length)
  ;(t.window.document as unknown as Document).execCommand('insertText', false, text)
}

/** Focus is in the field drawn now for `key` (not one a redraw took out), with the caret at `at`. */
function assertCaret(t: EditorUnderTest, key: string, at: number) {
  assert.equal(t.focusedKey(), key)
  // Compared, not asserted equal: a failing assert.equal would print the whole DOM.
  assert.ok(focused(t) === field(t, key), `the focused ${key} is the one in the page`)
  assert.deepEqual([focused(t).selectionStart, focused(t).selectionEnd], [at, at])
}

test('a click from a step with typing into another step commits the typing and lands the caret where the click did', async () => {
  await edit(async (t) => {
    typeAtEnd(t, t.stepField(0), ' Whisk well.')
    await t.click(t.stepField(1), 'Immediately'.length)
    assert.equal(t.stepField(0).value, STEP0 + ' Whisk well.')
    assert.equal(await t.text(), BREAD.replace(STEP0, STEP0 + ' Whisk well.'))
    assertCaret(t, 'step:1:source', 'Immediately'.length)
    // What is typed next goes into the step clicked.
    ;(t.window.document as unknown as Document).execCommand('insertText', false, ',')
    assert.ok(t.stepField(1).value.startsWith('Immediately, pour'))
  })
})

test('a click from a step with typing into each part of an ingredient row lands there', async () => {
  await edit(async (t) => {
    // baking powder: name, 1, tsp, no note.
    for (const [part, at] of [['name', 'baking'.length], ['quantity', 1], ['unit', 2], ['note', 0]] as const) {
      typeAtEnd(t, t.stepField(1), ` ${part}`)
      await t.click(field(t, `ingredient:0:1:${part}`), at)
      assertCaret(t, `ingredient:0:1:${part}`, at)
      assert.ok(t.stepField(1).value.endsWith(` ${part}`), `the typing before ${part} is committed`)
    }
    assert.equal(await t.text(), BREAD.replace(STEP1, `${STEP1} name quantity unit note`))
  })
})

test('a click from an ingredient name into the step that mentions it shows the renamed step, the caret where the click landed', async () => {
  await edit(async (t) => {
    typeAtEnd(t, field(t, 'ingredient:0:1:name'), ' blend')
    await t.click(t.stepField(0), 'In a'.length)
    assert.equal(t.stepField(0).value, STEP0.replace('@baking powder{', '@baking powder blend{'))
    assert.deepEqual(t.ingredients()[1], 'baking powder blend|1|tsp|')
    assertCaret(t, 'step:0:source', 'In a'.length)
  })
})

test('a click from one ingredient part with typing into the next commits the row', async () => {
  await edit(async (t) => {
    typeAtEnd(t, field(t, 'ingredient:0:0:quantity'), '5')
    await t.click(field(t, 'ingredient:0:0:unit'), 1)
    assert.equal(t.ingredients()[0], 'all-purpose flour|1.55|cups|')
    assert.ok(t.stepField(0).value.includes('@all-purpose flour{1.55%cups}'))
    assertCaret(t, 'ingredient:0:0:unit', 1)
  })
})

test('a click between metadata fields with typing commits it and lands the caret', async () => {
  await edit(async (t) => {
    typeAtEnd(t, field(t, 'meta:title'), 'Lemon Blueberry Bread')
    await t.click(field(t, 'meta:author'), 0)
    assert.ok((await t.text()).includes('Lemon Blueberry Bread'))
    assertCaret(t, 'meta:author', 0)

    typeAtEnd(t, field(t, 'meta:servings'), '2')
    await t.click(field(t, 'meta:prepTime'), 0)
    assert.ok((await t.text()).includes('serves: 102'))
    assert.equal(field(t, 'meta:servings').value, '102')
    assertCaret(t, 'meta:prepTime', 0)
  })
})

test('a click from a step with typing into the add-step and add-ingredient fields lands there', async () => {
  await edit(async (t) => {
    typeAtEnd(t, t.stepField(0), ' A')
    await t.click(field(t, 'section:0:add-step'), 0)
    assertCaret(t, 'section:0:add-step', 0)
    assert.equal(t.stepField(0).value, STEP0 + ' A')

    typeAtEnd(t, t.stepField(1), ' B')
    await t.click(field(t, 'add:section:0:name'), 0)
    assertCaret(t, 'add:section:0:name', 0)
    assert.equal(t.stepField(1).value, STEP1 + ' B')
  })
})

test('a button clicked after typing is pressed, after the typing commits', async () => {
  await edit(async (t) => {
    // A press on the icon's drawing inside the button, as most pointers land.
    typeAtEnd(t, field(t, 'ingredient:0:0:note'), 'sifted')
    await t.click(t.root.querySelector('button[aria-label="Remove all-purpose flour"] svg path') as Element)
    assert.deepEqual(t.ingredients().map((row) => row.split('|')[0]), ['baking powder', 'salt'])
    // The note went in first, as a step of its own: one Cmd+Z takes back only the removal.
    await t.key('z', { mod: true })
    assert.ok(t.stepField(0).value.includes('@all-purpose flour{1.5%cups}(sifted)'))
    await t.key('z', { mod: true, shift: true })
    const step0 = t.stepField(0).value
    assert.ok(!step0.includes('@all-purpose'))

    typeAtEnd(t, t.stepField(1), ' Cool.')
    await t.click(t.root.querySelector('button[aria-label="Move step 2 up"]') as Element)
    assert.deepEqual(t.stepFields().map((f) => f.value), [STEP1 + ' Cool.', step0])

    typeAtEnd(t, t.stepField(0), ' Slice.')
    await t.click(t.root.querySelector('button[aria-label="Remove step 2"]') as Element)
    assert.deepEqual(t.stepFields().map((f) => f.value), [STEP1 + ' Cool. Slice.'])
    assert.equal(await t.text(), '>> serves: 10\n\n' + STEP1 + ' Cool. Slice.\n')
  })
})

test('a mode button clicked after typing switches modes with the typing in the document', async () => {
  await edit(async (t) => {
    typeAtEnd(t, t.stepField(0), ' Then rest.')
    await t.click(t.button('Recipe'))
    assert.equal(t.root.querySelector('.rc-seg[aria-label=Mode] [aria-pressed=true]')?.textContent, 'Recipe')
    assert.ok(!t.root.querySelector('.rc-step-edit'), 'no step fields')
    assert.equal(await t.text(), BREAD.replace(STEP0, STEP0 + ' Then rest.'))
  })
})

test('Tab from a field with typing commits it and moves to the next field, Shift+Tab back', async () => {
  await edit(async (t) => {
    typeAtEnd(t, field(t, 'ingredient:0:2:quantity'), '.5')
    await t.tab()
    assert.equal(t.focusedKey(), 'ingredient:0:2:unit')
    assert.ok(focused(t) === field(t, 'ingredient:0:2:unit'))
    assert.deepEqual([focused(t).selectionStart, focused(t).selectionEnd], [0, 'tsp'.length])
    assert.ok(t.stepField(0).value.includes('@salt{1.5%tsp}'))

    typeAtEnd(t, field(t, 'ingredient:0:2:unit'), 's')
    await t.tab({ shift: true })
    assert.equal(t.focusedKey(), 'ingredient:0:2:quantity')
    assert.ok(focused(t) === field(t, 'ingredient:0:2:quantity'))
    assert.ok(t.stepField(0).value.includes('@salt{1.5%tsps}'))

    typeAtEnd(t, field(t, 'meta:servings'), '0')
    await t.tab()
    assert.equal(t.focusedKey(), 'meta:prepTime')
    assert.ok(focused(t) === field(t, 'meta:prepTime'))
    assert.ok((await t.text()).startsWith('>> serves: 100\n'))
  })
})

test('a click from a field without typing into another field still lands the caret', async () => {
  await edit(async (t) => {
    t.caret(t.stepField(0), 3)
    await t.click(t.stepField(1), 5)
    assertCaret(t, 'step:1:source', 5)
    assert.equal(await t.text(), BREAD)
  })
})

test('Servings with a new number, left for a button, scales and the button is pressed', async () => {
  const t = await openEditor(Window, BREAD)
  try {
    const servings = t.root.querySelector('[data-key="cook:servings"]') as HTMLInputElement
    servings.focus()
    servings.value = '20'
    await t.click(t.button('Cookbook'))
    assert.equal(t.root.querySelector('.rc-seg[aria-label="Page style"] [aria-pressed=true]')?.textContent, 'Cookbook')
    assert.equal((t.root.querySelector('[data-key="cook:servings"]') as HTMLInputElement | null)?.value, '20')
  } finally {
    t.close()
  }
})
