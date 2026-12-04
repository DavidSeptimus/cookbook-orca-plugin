import { assert, mockEditorHost, test } from 'orca/testing'
import { readFileSync } from 'node:fs'
import { RecipeController } from '../editor/controller'
import { startText } from '../editor/sync'
import { cooklang } from '../src/formats'
import type { RecipeEdit } from '../src/model'
import { isNewRecipe, NEW_RECIPE, newRecipe } from '../src/template'

const cook = readFileSync(new URL('../samples/shakshuka.cook', import.meta.url), 'utf8')

/** Applies `edits` in order from `text`, checking each result reads back as a recipe. */
function build(text: string, edits: RecipeEdit[]): string {
  let out = text
  for (const edit of edits) {
    out = cooklang.edit!.apply(out, edit)
    // Each step reads back as one recipe (parse throws on a file it can't read).
    assert.equal(cooklang.parse(out).recipes.length, 1, `after ${edit.kind}:\n${out}`)
  }
  return out
}

test('the template is empty, and is the file Orca copies for + → New recipe', () => {
  const file = readFileSync(new URL('../templates/new-recipe.cook', import.meta.url), 'utf8')
  assert.equal(NEW_RECIPE, '')
  assert.equal(file, NEW_RECIPE)
})

test('a named new recipe is front matter with only its title, quoted when YAML needs it', () => {
  assert.equal(newRecipe('Shakshuka'), '---\ntitle: Shakshuka\n---\n')
  assert.equal(cooklang.parse(newRecipe('Soup: the sequel')).recipes[0].title, 'Soup: the sequel')
  assert.equal(cooklang.parse(newRecipe('#1 chilli')).recipes[0].title, '#1 chilli')
})

test('an empty file reads as one blank recipe', () => {
  for (const text of [NEW_RECIPE, newRecipe('Shakshuka')]) {
    const { recipes } = cooklang.parse(text)
    assert.equal(recipes.length, 1)
    const r = recipes[0]
    assert.deepEqual([r.servings, r.prepTime, r.cookTime, r.totalTime, r.description], ['', '', '', '', ''])
    assert.deepEqual(r.tags, [])
    assert.deepEqual(r.notes, [])
    assert.deepEqual(r.cookware, [])
    // One untitled section to add to; nothing in it.
    assert.deepEqual(r.stepSections, [{ id: 'section:0', title: '', steps: [] }])
    assert.deepEqual(r.ingredientSections, [{ id: 'section:0', title: '', items: [] }])
  }
})

test('a new recipe is the template, untitled or under any title, until something else changes', () => {
  assert.ok(isNewRecipe(NEW_RECIPE))
  assert.ok(isNewRecipe('\n'))
  assert.ok(isNewRecipe(newRecipe('Shakshuka')))
  assert.ok(isNewRecipe(newRecipe('Soup: the sequel')))
  assert.ok(!isNewRecipe(cook))
  assert.ok(!isNewRecipe('---\ntitle: Shakshuka\nservings: 2\n---\n'))
  assert.ok(!isNewRecipe(`${newRecipe('Shakshuka')}\nBoil water.\n`))
  assert.ok(!isNewRecipe('Boil water.\n'))
})

test('from empty, the first metadata field starts the front matter; later ones join it', () => {
  assert.equal(build('', [{ kind: 'meta', field: 'title', value: 'Rice' }]), '---\ntitle: Rice\n---\n')
  assert.equal(build('', [{ kind: 'meta', field: 'prepTime', value: '10 minutes' }]), '---\nprep time: 10 minutes\n---\n')
  assert.equal(build('', [{ kind: 'meta', field: 'tags', value: ['quick', 'rice'] }]), '---\ntags:\n  - quick\n  - rice\n---\n')
  assert.equal(build('', [{ kind: 'rating', value: 4 }]), '---\nrating: 4\n---\n')
  assert.equal(build('', [{ kind: 'favorite', value: true }]), '---\nfavorite: true\n---\n')
  assert.equal(
    build('', [
      { kind: 'meta', field: 'servings', value: '2' },
      { kind: 'meta', field: 'cookTime', value: '20 minutes' },
      { kind: 'meta', field: 'title', value: 'Rice' }
    ]),
    '---\nservings: 2\ncook time: 20 minutes\ntitle: Rice\n---\n'
  )
  // Clearing the only field leaves an empty file again, not an empty front matter.
  assert.equal(build('---\ntitle: Rice\n---\n', [{ kind: 'meta', field: 'title', value: '' }]), '')
  assert.equal(build('---\ntags:\n  - quick\n---\n\nRinse the rice.\n', [{ kind: 'meta', field: 'tags', value: [] }]), 'Rinse the rice.\n')
  assert.equal(build('---\ntitle: Rice\nrating: 4\n---\n', [{ kind: 'rating', value: 0 }]), '---\ntitle: Rice\n---\n')
})

test('from empty, the first step, ingredient, section or note is written on its own', () => {
  assert.equal(build('', [{ kind: 'step.add', sectionId: 'section:0', source: 'Rinse the rice.' }]), 'Rinse the rice.\n')
  assert.equal(
    build('', [{ kind: 'ingredient.add', sectionId: 'section:0', value: { quantity: '1', unit: 'cup', name: 'basmati rice', note: 'rinsed' } }]),
    '@basmati rice{1%cup}(rinsed)\n'
  )
  assert.equal(build('', [{ kind: 'section.add', title: 'Sauce' }]), '= Sauce\n')
  assert.equal(build('', [{ kind: 'note.add', text: 'Keeps for a day.' }]), '> Keeps for a day.\n')
  // Metadata set after the body goes on top, a blank line before the body.
  assert.equal(
    build('', [
      { kind: 'step.add', sectionId: 'section:0', source: 'Rinse the rice.' },
      { kind: 'meta', field: 'title', value: 'Rice' }
    ]),
    '---\ntitle: Rice\n---\n\nRinse the rice.\n'
  )
})

test('a first section on an empty recipe leaves no untitled section behind', () => {
  const text = build('', [
    { kind: 'section.add', title: 'Sauce' },
    { kind: 'step.add', sectionId: 'section:1', source: 'Warm the @butter{2%tbsp}.' }
  ])
  assert.equal(text, '= Sauce\n\nWarm the @butter{2%tbsp}.\n')
  const r = cooklang.parse(text).recipes[0]
  // The empty part before the heading is still there to read; the card hides it (isSpareSection).
  assert.deepEqual(r.stepSections.map((s) => [s.title, s.steps.length]), [['', 0], ['Sauce', 1]])
  assert.deepEqual(r.ingredientSections[1].items.map((i) => [i.name, i.quantity, i.unit]), [['butter', '2', 'tbsp']])
})

test('building a whole recipe up from the empty template writes well-formed Cooklang', () => {
  const text = build(newRecipe('Rice'), [
    { kind: 'meta', field: 'servings', value: '2' },
    { kind: 'meta', field: 'cookTime', value: '15 minutes' },
    { kind: 'meta', field: 'tags', value: ['side'] },
    { kind: 'step.add', sectionId: 'section:0', source: 'Rinse the rice.' },
    { kind: 'ingredient.add', sectionId: 'section:0', stepId: 'step:0', value: { quantity: '1', unit: 'cup', name: 'basmati rice', note: '' } },
    { kind: 'ingredient.add', sectionId: 'section:0', value: { quantity: '2', unit: 'cups', name: 'water', note: '' } },
    { kind: 'step.update', id: 'step:1', source: 'Boil the @water{2%cups} in a #saucepan{}, add the rice and simmer for ~{12%minutes}.' },
    { kind: 'section.add', title: 'To serve' },
    { kind: 'step.add', sectionId: 'section:1', source: 'Fluff with a fork and season with @salt.' },
    { kind: 'note.add', text: 'Keeps for a day in the fridge.' },
    { kind: 'rating', value: 5 }
  ])
  assert.equal(
    text,
    [
      '---',
      'title: Rice',
      'servings: 2',
      'cook time: 15 minutes',
      'tags:',
      '  - side',
      'rating: 5',
      '---',
      '',
      'Rinse the rice. @basmati rice{1%cup}',
      '',
      'Boil the @water{2%cups} in a #saucepan{}, add the rice and simmer for ~{12%minutes}.',
      '',
      '= To serve',
      '',
      'Fluff with a fork and season with @salt.',
      '',
      '> Keeps for a day in the fridge.',
      ''
    ].join('\n')
  )
  const r = cooklang.parse(text).recipes[0]
  assert.equal(r.title, 'Rice')
  assert.equal(r.servings, '2')
  assert.equal(r.cookTime, '15 minutes')
  assert.deepEqual(r.tags, ['side'])
  assert.equal(r.rating, 5)
  assert.deepEqual(r.stepSections.map((s) => [s.title, s.steps.length]), [['', 2], ['To serve', 1]])
  assert.deepEqual(r.ingredientSections.map((s) => s.items.map((i) => i.name)), [['basmati rice', 'water'], ['salt']])
  assert.deepEqual(r.cookware, ['saucepan'])
  assert.deepEqual(r.notes.map((n) => n.text), ['Keeps for a day in the fridge.'])
})

test('the card writes an untitled new recipe to the file as it fills in', async () => {
  const host = mockEditorHost({ text: NEW_RECIPE })
  const session = await startText(cooklang)
  const controller = new RecipeController(cooklang, session)
  assert.ok(controller.editable)
  assert.ok(controller.apply({ kind: 'meta', field: 'title', value: 'Rice' }))
  assert.ok(isNewRecipe(session.value))
  assert.ok(controller.apply({ kind: 'step.add', sectionId: 'section:0', source: 'Rinse the rice.' }))
  assert.ok(!isNewRecipe(session.value))
  await host.flush()
  assert.equal(host.text, '---\ntitle: Rice\n---\n\nRinse the rice.\n')
  controller.undo()
  controller.undo()
  await host.flush()
  assert.equal(host.text, NEW_RECIPE)
  controller.dispose()
  session.dispose()
  host.dispose()
})
