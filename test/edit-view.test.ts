// The real Edit view (editor/app.ts `run`) in happy-dom against a stand-in document session
// (test/dom/editor.ts): Fix and Fix all on a recipe with two problems of a kind in one step and a
// kind spread over steps. After each action the step fields, the document, the ingredient list, the
// problem count, the caret, the card and one-step undo all agree.
import { assert, test } from 'orca/testing'
import { Window } from 'happy-dom'
import { openEditor, type EditorUnderTest } from './dom/editor'

// Two split timer ranges in one step; container sizes in two steps.
const RECIPE = `---
title: Bean Bake
---

Simmer 10 to ~{15%minutes}, rest, then bake 20 to ~{25%minutes}.

Add @beans{15%oz%can}(drained) and @tomatoes{2%14%oz%can}.

Stir in @corn{12%oz%can}.
`
const TIMERS_FIXED = 'Simmer ~{10-15%minutes}, rest, then bake ~{20-25%minutes}.'
const BEANS_FIXED = 'Add @beans{1%can}(15 oz, drained) and @tomatoes{2%14%oz%can}.'

const count = (t: EditorUnderTest) => t.root.querySelector('.rc-problems summary')?.textContent ?? 'none'
const focused = (t: EditorUnderTest) => t.window.document.activeElement as unknown as HTMLTextAreaElement

/** The Recipe view's muted line and its ingredient list, then back to Edit. */
async function card(t: EditorUnderTest): Promise<{ line: string; ingredients: string[] }> {
  await t.mode('Recipe')
  const seen = {
    line: t.root.querySelector('.rc-problems-line')?.textContent ?? '',
    ingredients: Array.from(t.root.querySelectorAll('.rc-col.rc-ing li')).map((li) => li.textContent ?? '')
  }
  await t.mode('Edit')
  return seen
}

test('Fix in a step updates the document, the ingredient list, the count and the card at once, and one Cmd+Z undoes it', async () => {
  const t = await openEditor(Window, RECIPE)
  await t.mode('Edit')
  assert.equal(count(t), '5 markup problems')
  t.caret(t.stepField(1), 'Add @beans{1'.length)
  await t.press(t.button('Fix'))
  // Regression (bug 1): the fix stayed in the field until it was left, the rest showing the old text.
  assert.equal(t.stepField(1).value, BEANS_FIXED)
  assert.deepEqual(t.ingredients(), ['beans|1|can|15 oz, drained', 'tomatoes|2|(14 oz) can|', 'corn||(12 oz) can|'])
  assert.equal(count(t), '4 markup problems')
  assert.equal(await t.text(), RECIPE.replace('@beans{15%oz%can}(drained)', '@beans{1%can}(15 oz, drained)'))
  // The caret stays in the step, after the fixed text.
  assert.equal(focused(t), t.stepField(1))
  assert.equal(focused(t).selectionStart, 'Add @beans{1%can}(15 oz, drained)'.length)

  await t.key('z', { mod: true })
  assert.equal(t.stepField(1).value, 'Add @beans{15%oz%can}(drained) and @tomatoes{2%14%oz%can}.')
  assert.deepEqual(t.ingredients(), ['beans||(15 oz) can|drained', 'tomatoes|2|(14 oz) can|', 'corn||(12 oz) can|'])
  assert.equal(count(t), '5 markup problems')
  assert.equal(await t.text(), RECIPE)

  await t.key('z', { mod: true, shift: true })
  assert.equal(t.stepField(1).value, BEANS_FIXED)
  const seen = await card(t)
  assert.equal(seen.line, '4 markup problems · Edit')
  assert.deepEqual(seen.ingredients, ['1 can (15 oz) beans, drained', '2 (14 oz) cans tomatoes', '12 oz can corn'])
  t.close()
})

test('Fix all with the caret on one of two in a step fixes both, and they stay fixed when the field is left', async () => {
  const t = await openEditor(Window, RECIPE)
  await t.mode('Edit')
  const caret = 'Simmer 10 to ~{15%minutes}, rest, then bake 20 to ~{2'.length
  t.caret(t.stepField(0), caret)
  await t.press(t.button('Fix all 2'))
  assert.equal(t.stepField(0).value, TIMERS_FIXED)
  assert.equal(count(t), '3 markup problems')
  // The caret stays in the range it was in.
  assert.equal(focused(t), t.stepField(0))
  assert.equal(TIMERS_FIXED.slice(0, focused(t).selectionStart ?? 0), 'Simmer ~{10-15%minutes}, rest, then bake ~{20-2')
  // Regression (bug 2): the focused field kept its old text, and leaving it saved that over the fix.
  await t.blur()
  assert.equal(t.stepField(0).value, TIMERS_FIXED)
  assert.equal(count(t), '3 markup problems')
  assert.equal(await t.text(), RECIPE.replace('Simmer 10 to ~{15%minutes}, rest, then bake 20 to ~{25%minutes}.', TIMERS_FIXED))
  assert.equal((await card(t)).line, '3 markup problems · Edit')

  // One Cmd+Z, from the step, undoes the whole Fix all.
  t.caret(t.stepField(0), 3)
  await t.key('z', { mod: true })
  assert.equal(t.stepField(0).value, 'Simmer 10 to ~{15%minutes}, rest, then bake 20 to ~{25%minutes}.')
  assert.equal(count(t), '5 markup problems')
  assert.equal(await t.text(), RECIPE)
  t.close()
})

test('Fix all from a step fixes the kind in every step, the selected one included, and the ingredient list follows', async () => {
  const t = await openEditor(Window, RECIPE)
  await t.mode('Edit')
  t.caret(t.stepField(2), 'Stir in @corn{1'.length)
  await t.press(t.button('Fix all 3'))
  await t.blur()
  assert.deepEqual(t.stepFields().map((f) => f.value).slice(1), ['Add @beans{1%can}(15 oz, drained) and @tomatoes{2%cans}(14 oz).', 'Stir in @corn{1%can}(12 oz).'])
  assert.deepEqual(t.ingredients(), ['beans|1|can|15 oz, drained', 'tomatoes|2|cans|14 oz', 'corn|1|can|12 oz'])
  assert.equal(count(t), '2 markup problems')
  t.close()
})

test('Fix all from the list under the steps commits the field being typed in first', async () => {
  const t = await openEditor(Window, RECIPE)
  await t.mode('Edit')
  // A draft in step 3, not yet committed.
  const field = t.stepField(2)
  t.caret(field, field.value.length)
  t.window.document.execCommand('insertText', false, ' Season.')
  await t.press(t.root.querySelector('.rc-problems summary') as HTMLElement)
  t.caret(t.stepField(2), t.stepField(2).value.length)
  const row = Array.from(t.root.querySelectorAll('.rc-problems button')).find((b) => b.textContent === 'Fix all 2') as HTMLElement
  await t.press(row)
  await t.blur()
  assert.equal(t.stepField(0).value, TIMERS_FIXED)
  assert.equal(t.stepField(2).value, 'Stir in @corn{12%oz%can}. Season.')
  assert.equal(await t.text(), RECIPE.replace('Simmer 10 to ~{15%minutes}, rest, then bake 20 to ~{25%minutes}.', TIMERS_FIXED).replace('@corn{12%oz%can}.', '@corn{12%oz%can}. Season.'))
  t.close()
})
