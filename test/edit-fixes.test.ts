// Edit's quick fixes against a stand-in document session: a Fix commits its step as leaving the
// field would, Fix all rewrites every problem of its kind in one edit, and after each the document,
// the ingredient list and the problem count agree. One Cmd+Z undoes each.
import { assert, mockEditorHost, test } from 'orca/testing'
import { RecipeController } from '../editor/controller'
import { startText } from '../editor/sync'
import { cooklang } from '../src/formats'
import { applyFixes, recipeIssues, stepIssues } from '../src/formats/cooklang/issues'
import { caretAfterChange } from '../src/caret'

// Two split timer ranges in one step and two container sizes, as in the survey's recipes.
const RECIPE = `---
title: Bean Bake
---

Simmer 10 to ~{15%minutes}, rest, then bake 20 to ~{25%minutes}.

Add @beans{15%oz%can}(drained) and @tomatoes{2%14%oz%can}.
`

async function open(text: string) {
  const host = mockEditorHost({ text })
  const session = await startText(cooklang)
  const controller = new RecipeController(cooklang, session)
  const recipe = () => controller.state.file?.recipes[0]
  return {
    host,
    controller,
    steps: () => recipe()?.stepSections.flatMap((s) => s.steps) ?? [],
    ingredients: () => recipe()?.ingredientSections.flatMap((s) => s.items.map((i) => [i.name, i.quantity, i.unit, i.note].join('|'))) ?? [],
    count: () => recipeIssues(controller.source).length,
    close() {
      controller.dispose()
      session.dispose()
      host.dispose()
    }
  }
}

test('a Fix commits its step: the document, the ingredient list and the count follow, and one undo takes it back', async () => {
  const t = await open(RECIPE)
  assert.equal(t.count(), 4)
  const step = t.steps()[1]
  // What the field does: the fix of the problem under the caret, then the step's commit.
  const problem = stepIssues(step.source).find((p) => p.kind === 'container-size' && step.source.slice(p.start, p.end).startsWith('{15'))
  assert.ok(problem?.fix)
  assert.ok(t.controller.apply({ kind: 'step.update', id: step.id, source: applyFixes(step.source, [problem]) }))
  assert.equal(t.steps()[1].source, 'Add @beans{1%can}(15 oz, drained) and @tomatoes{2%14%oz%can}.')
  assert.deepEqual(t.ingredients(), ['beans|1|can|15 oz, drained', 'tomatoes|2|(14 oz) can|'])
  assert.equal(t.count(), 3)
  await t.host.flush()
  assert.equal(t.host.text, t.controller.source)
  assert.ok(t.controller.undo())
  assert.equal(t.controller.source, RECIPE)
  assert.equal(t.count(), 4)
  t.close()
})

test('Fix all fixes every problem of its kind in the file, both in one step included, as one edit', async () => {
  const t = await open(RECIPE)
  assert.ok(t.controller.apply({ kind: 'markup.fix', issue: 'timer-range' }))
  assert.equal(t.steps()[0].source, 'Simmer ~{10-15%minutes}, rest, then bake ~{20-25%minutes}.')
  assert.equal(t.count(), 2)
  assert.ok(t.controller.apply({ kind: 'markup.fix', issue: 'container-size' }))
  assert.equal(t.steps()[1].source, 'Add @beans{1%can}(15 oz, drained) and @tomatoes{2%cans}(14 oz).')
  assert.deepEqual(t.ingredients(), ['beans|1|can|15 oz, drained', 'tomatoes|2|cans|14 oz'])
  assert.equal(t.count(), 0)
  assert.ok(t.controller.undo())
  assert.equal(t.count(), 2, 'one undo per Fix all')
  assert.ok(t.controller.undo())
  assert.equal(t.controller.source, RECIPE)
  t.close()
})

test('the caret follows a change made under it', () => {
  const before = 'Simmer 10 to ~{15%minutes}, rest, then bake 20 to ~{25%minutes}.'
  const after = 'Simmer ~{10-15%minutes}, rest, then bake ~{20-25%minutes}.'
  assert.equal(caretAfterChange(before, after, 3), 3, 'before the change: kept')
  assert.equal(caretAfterChange(before, after, before.length), after.length, 'after it: shifted')
  // Inside the second range: still inside it, before what didn't change.
  const inside = caretAfterChange(before, after, before.indexOf('{25') + 2)
  assert.equal(after.slice(0, inside), 'Simmer ~{10-15%minutes}, rest, then bake ~{20-2')
  assert.equal(caretAfterChange('abc', 'abc', 2), 2)
})
