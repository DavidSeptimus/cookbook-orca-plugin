import { assert, test } from 'orca/testing'
import { readFileSync } from 'node:fs'
import { formatForFile, formats } from '../src/formats'
import { parseIngredientLine, splitIngredientLine } from '../src/ingredient-line'
import { displayQuantity } from '../src/quantity'
import { humanDuration, parseHumanDuration } from '../src/duration'

type Editor = { id: string; extensions: string[]; entry: string; contentKind?: string }
const manifest = JSON.parse(readFileSync(new URL('../orca-plugin.json', import.meta.url), 'utf8'))
const editors: Editor[] = manifest.contributes.customEditors

test('every adapter has a custom editor with the same id, suffixes and content kind', () => {
  assert.deepEqual(editors.map((e) => e.id).sort(), formats.map((f) => f.id).sort())
  for (const adapter of formats) {
    const editor = editors.find((e) => e.id === adapter.id) as Editor
    assert.deepEqual(editor.extensions, adapter.extensions, adapter.id)
    assert.equal(editor.contentKind ?? 'text', adapter.contentKind, adapter.id)
    const entry = readFileSync(new URL(`../${editor.entry}`, import.meta.url), 'utf8')
    assert.match(entry, /\brun\(/, `${editor.entry} calls run(adapter)`)
  }
})

test('a file name picks its adapter by the longest suffix', () => {
  assert.equal(formatForFile('Shakshuka.cook')?.id, 'cooklang')
  assert.equal(formatForFile('bread.Recipe.JSON')?.id, 'schema-org')
  assert.equal(formatForFile('x.paprikarecipes')?.id, 'paprika')
  assert.equal(formatForFile('package.json'), undefined)
  assert.equal(formatForFile('.cook'), undefined)
})

test('quantities display the kitchen way', () => {
  assert.equal(displayQuantity('1/2'), '½')
  assert.equal(displayQuantity('1 1/2'), '1½')
  assert.equal(displayQuantity('2-3'), '2–3')
  assert.equal(displayQuantity('a pinch'), 'a pinch')
})

test('ingredient lines split into amount, unit, name and note', () => {
  assert.deepEqual(parseIngredientLine('2 cups flour, sifted'), { quantity: '2', unit: 'cups', name: 'flour', note: 'sifted' })
  assert.deepEqual(parseIngredientLine('1 (14 oz) can tomatoes'), { quantity: '1', unit: '(14 oz) can', name: 'tomatoes', note: '' })
  assert.deepEqual(parseIngredientLine('2 x 400 g tins chickpeas, drained'), { quantity: '2', unit: 'x 400 g tins', name: 'chickpeas', note: 'drained' })
  assert.deepEqual(parseIngredientLine('2 x 400g chickpeas'), { quantity: '2', unit: 'x 400g', name: 'chickpeas', note: '' })
  assert.deepEqual(parseIngredientLine('4 large eggs'), { quantity: '4', unit: '', name: 'large eggs', note: '' })
  assert.deepEqual(parseIngredientLine('salt (to taste)'), { quantity: '', unit: '', name: 'salt', note: 'to taste' })
  assert.deepEqual(parseIngredientLine('½ tsp chilli'), { quantity: '½', unit: 'tsp', name: 'chilli', note: '' })
})

test('a comma inside brackets doesn’t split the name from the note', () => {
  assert.deepEqual(parseIngredientLine('3 tbsp soy sauce (NOT dark soy, Note 1)'), { quantity: '3', unit: 'tbsp', name: 'soy sauce', note: 'NOT dark soy, Note 1' })
  assert.deepEqual(parseIngredientLine('1 onion (red, or white), diced'), { quantity: '1', unit: '', name: 'onion (red, or white)', note: 'diced' }, 'the first comma outside them splits')
  assert.deepEqual(parseIngredientLine('2 cups stock (chicken, or vegetable'), { quantity: '2', unit: 'cups', name: 'stock (chicken, or vegetable', note: '' }, 'an unclosed bracket keeps the rest')
  assert.deepEqual(parseIngredientLine('salt), to taste'), { quantity: '', unit: '', name: 'salt)', note: 'to taste' }, 'a stray closing bracket opens nothing')
})

test('the line parser says how the note was written, for the chat card', () => {
  assert.equal(splitIngredientLine('2 cups flour, sifted').wrap, ',')
  assert.equal(splitIngredientLine('1 egg (beaten)').wrap, '(')
  assert.equal(splitIngredientLine('3 tbsp soy sauce (NOT dark soy, Note 1)').wrap, '(')
  assert.equal(splitIngredientLine('4 large eggs').wrap, '')
})

test('durations read the ways people type them', () => {
  assert.equal(humanDuration('PT1H30M'), '1 h 30 min')
  assert.equal(humanDuration('45 minutes'), '45 minutes')
  assert.equal(parseHumanDuration('1h30m'), 90)
  assert.equal(parseHumanDuration('1 hour 15 minutes'), 75)
  assert.equal(parseHumanDuration('1:05'), 65)
  assert.equal(parseHumanDuration('soon'), null)
})
