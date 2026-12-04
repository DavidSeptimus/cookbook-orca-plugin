import { assert, test } from 'orca/testing'
import { readFileSync } from 'node:fs'
import { applySchemaOrgEdit, parseSchemaOrg } from '../src/formats/schema-org'

const sample = readFileSync(new URL('../samples/banana-bread.recipe.json', import.meta.url), 'utf8')
const recipe = (text = sample) => parseSchemaOrg(text).recipes[0]

function changedLines(a: string, b: string): string[] {
  const la = a.split('\n')
  const lb = b.split('\n')
  const out: string[] = []
  for (let i = 0; i < Math.max(la.length, lb.length); i++) {
    if (la[i] !== lb[i]) {
      out.push(`${la[i] ?? '∅'} => ${lb[i] ?? '∅'}`)
    }
  }
  return out
}

test('reads the recipe fields', () => {
  const r = recipe()
  assert.equal(r.title, 'Brown Butter Banana Bread')
  assert.equal(r.author, 'Sam Rivera')
  assert.equal(r.servings, '1 loaf (10 slices)')
  assert.equal(r.prepTime, '15 min')
  assert.equal(r.cookTime, '1 h')
  assert.equal(r.totalTime, '1 h 15 min')
  assert.equal(r.sourceUrl, 'https://example.com/brown-butter-banana-bread')
  assert.deepEqual(r.tags, ['banana', 'quick bread', 'brown butter'])
  assert.deepEqual(r.ingredientSections.map((s) => [s.title, s.items.length]), [['', 8], ['For the top', 1]])
  assert.deepEqual(
    [r.ingredientSections[0].items[0], r.ingredientSections[0].items[1]].map((i) => [i.quantity, i.unit, i.name, i.note]),
    [['115', 'g', 'unsalted butter', ''], ['3', '', 'very ripe bananas', 'mashed']]
  )
  assert.deepEqual(r.stepSections.map((s) => [s.title, s.steps.length]), [['Batter', 3], ['Bake', 2]])
  assert.deepEqual(r.notes.map((n) => n.text), ['The loaf keeps for 3 days wrapped at room temperature, and slices freeze well.'])
})

test('no-op edits return the same text', () => {
  const r = recipe()
  const ing = r.ingredientSections[0].items[1]
  for (const text of [
    applySchemaOrgEdit(sample, { kind: 'meta', field: 'title', value: r.title }),
    applySchemaOrgEdit(sample, { kind: 'ingredient.update', id: ing.id, value: ing }),
    applySchemaOrgEdit(sample, { kind: 'step.update', id: 'step:0', source: r.stepSections[0].steps[0].source }),
    applySchemaOrgEdit(sample, { kind: 'meta', field: 'prepTime', value: '15 min' }),
    applySchemaOrgEdit(sample, { kind: 'meta', field: 'tags', value: r.tags })
  ]) {
    assert.equal(text, sample)
  }
})

test('one field edit changes one line and keeps key order and indentation', () => {
  const next = applySchemaOrgEdit(sample, { kind: 'meta', field: 'title', value: 'Banana Bread' })
  assert.deepEqual(changedLines(sample, next), ['  "name": "Brown Butter Banana Bread", =>   "name": "Banana Bread",'])
  const author = applySchemaOrgEdit(sample, { kind: 'meta', field: 'author', value: 'Sam R.' })
  assert.deepEqual(changedLines(sample, author), ['    "name": "Sam Rivera" =>     "name": "Sam R."'])
})

test('times are written as ISO 8601 durations', () => {
  const next = applySchemaOrgEdit(sample, { kind: 'meta', field: 'cookTime', value: '1 h 5 min' })
  assert.deepEqual(changedLines(sample, next), ['  "cookTime": "PT1H", =>   "cookTime": "PT1H5M",'])
  assert.equal(recipe(next).cookTime, '1 h 5 min')
  assert.ok(applySchemaOrgEdit(sample, { kind: 'meta', field: 'prepTime', value: '90' }).includes('"prepTime": "PT1H30M"'))
})

test('ingredients: edit, add, remove, reorder', () => {
  const r = recipe()
  const bananas = r.ingredientSections[0].items[1]
  const edited = applySchemaOrgEdit(sample, { kind: 'ingredient.update', id: bananas.id, value: { ...bananas, quantity: '4' } })
  assert.deepEqual(changedLines(sample, edited), ['    "3 very ripe bananas, mashed", =>     "4 very ripe bananas, mashed",'])
  const added = applySchemaOrgEdit(sample, { kind: 'ingredient.add', sectionId: 'ingredients:0', value: { quantity: '50', unit: 'g', name: 'walnuts', note: 'chopped' } })
  const list = JSON.parse(added).recipeIngredient as string[]
  assert.equal(list[8], '50 g walnuts, chopped')
  assert.equal(list[9], 'For the top:')
  const topping = applySchemaOrgEdit(sample, { kind: 'ingredient.add', sectionId: 'ingredients:1', value: { quantity: '1', unit: 'pinch', name: 'flaky salt', note: '' } })
  assert.equal((JSON.parse(topping).recipeIngredient as string[]).at(-1), '1 pinch flaky salt')
  const removed = applySchemaOrgEdit(sample, { kind: 'ingredient.remove', id: bananas.id })
  assert.equal(recipe(removed).ingredientSections[0].items.length, 7)
  const moved = applySchemaOrgEdit(sample, { kind: 'ingredient.move', id: bananas.id, offset: -1 })
  assert.deepEqual((JSON.parse(moved).recipeIngredient as string[]).slice(0, 2), ['3 very ripe bananas, mashed', '115 g unsalted butter'])
})

test('steps, sections and notes', () => {
  const edited = applySchemaOrgEdit(sample, { kind: 'step.update', id: 'step:4', source: 'Cool in the tin for 20 minutes.' })
  assert.deepEqual(changedLines(sample, edited), ['          "text": "Cool in the tin for 15 minutes, then lift out onto a rack." =>           "text": "Cool in the tin for 20 minutes."'])
  const added = applySchemaOrgEdit(sample, { kind: 'step.add', sectionId: 'section:1', source: 'Slice and serve.' })
  const bake = JSON.parse(added).recipeInstructions[1].itemListElement
  assert.deepEqual(bake[2], { '@type': 'HowToStep', text: 'Slice and serve.' })
  assert.equal(bake[3]['@type'], 'HowToTip', 'a new step goes after the last step, before tips')
  const moved = applySchemaOrgEdit(sample, { kind: 'step.move', id: 'step:1', offset: 1 })
  assert.match(recipe(moved).stepSections[0].steps[1].source, /^Whisk/)
  const removed = applySchemaOrgEdit(sample, { kind: 'step.remove', id: 'step:0' })
  assert.equal(recipe(removed).stepSections[0].steps.length, 2)
  const renamed = applySchemaOrgEdit(sample, { kind: 'section.rename', id: 'section:0', title: 'Mix' })
  assert.deepEqual(changedLines(sample, renamed), ['      "name": "Batter", =>       "name": "Mix",'])
  const sectioned = applySchemaOrgEdit(sample, { kind: 'section.add', title: 'Serve' })
  assert.deepEqual(recipe(sectioned).stepSections.map((s) => s.title), ['Batter', 'Bake', 'Serve'])
  const noted = applySchemaOrgEdit(sample, { kind: 'note.add', text: 'Use frozen bananas, thawed.' })
  assert.deepEqual(recipe(noted).notes.map((n) => n.text).at(-1), 'Use frozen bananas, thawed.')
  const unnoted = applySchemaOrgEdit(sample, { kind: 'note.remove', id: 'note:0' })
  assert.equal(recipe(unnoted).notes.length, 0)
})

test('plain string instructions and @graph wrappers', () => {
  const text = JSON.stringify({
    '@context': 'https://schema.org',
    '@graph': [
      { '@type': 'WebPage', name: 'Page' },
      { '@type': ['Recipe'], name: 'Toast', recipeYield: 2, recipeIngredient: ['2 slices bread'], recipeInstructions: '1. Toast the bread.\n2. Butter it.' }
    ]
  })
  const r = recipe(text)
  assert.equal(r.title, 'Toast')
  assert.equal(r.servings, '2')
  assert.deepEqual(r.stepSections[0].steps.map((s) => s.source), ['Toast the bread.', 'Butter it.'])
  const next = applySchemaOrgEdit(text, { kind: 'step.update', id: 'step:1', source: 'Butter it well.' })
  assert.equal(JSON.parse(next)['@graph'][1].recipeInstructions, '1. Toast the bread.\n2. Butter it well.')
  assert.ok(!next.includes('\n  '), 'a minified file stays minified')
  const servings = applySchemaOrgEdit(text, { kind: 'meta', field: 'servings', value: '4' })
  assert.equal(JSON.parse(servings)['@graph'][1].recipeYield, 4)
})

test('a file that is not a recipe explains why', () => {
  assert.throws(() => parseSchemaOrg('{"@type": "Book"}'), /No schema.org Recipe/)
  assert.throws(() => parseSchemaOrg('{nope'), /not valid JSON/)
})
