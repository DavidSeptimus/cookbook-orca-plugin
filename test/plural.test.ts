import { assert, test } from 'orca/testing'
import { nameFor, unitFor } from '../src/plural'
import { scaledCount } from '../src/units'

test('count units follow the number, abbreviations stay', () => {
  assert.equal(unitFor('handful', [2]), 'handfuls')
  assert.equal(unitFor('clove', [1]), 'clove')
  assert.equal(unitFor('cloves', [0.5]), 'clove')
  assert.equal(unitFor('leaf', [3]), 'leaves')
  assert.equal(unitFor('bunch', [1, 2]), 'bunches')
  assert.equal(unitFor('tbsp', [3]), 'tbsp')
  assert.equal(unitFor('kg', [2]), 'kg')
  assert.equal(unitFor('(14 oz) can', [2]), '(14 oz) cans', 'the last word changes, a size in front stays')
  assert.equal(unitFor('(14.5 oz) cans', [1]), '(14.5 oz) can')
  assert.equal(unitFor('x 400 g tins', [1]), 'x 400 g tin')
  assert.equal(unitFor('heaping cup', [2]), 'heaping cups')
  assert.equal(unitFor('lbs', [1]), 'lb', 'a pluralised abbreviation goes back to the abbreviation at one')
  assert.equal(unitFor('lbs', [2]), 'lbs', 'and is the author’s above one')
  assert.equal(unitFor('lb', [2]), 'lb')
  assert.equal(unitFor('envelope', [2]), 'envelopes')
  assert.equal(unitFor('Sheets', [1]), 'Sheet')
})

test('counted names follow the number where it is safe', () => {
  assert.equal(nameFor('egg', '', [12]), 'eggs')
  assert.equal(nameFor('red pepper', '', [4]), 'red peppers')
  assert.equal(nameFor('onion', '', [2]), 'onions')
  assert.equal(nameFor('tomato', '', [3]), 'tomatoes')
  assert.equal(nameFor('cherry', '', [2]), 'cherries')
  assert.equal(nameFor('peach', '', [2]), 'peaches')
  assert.equal(nameFor('large eggs', '', [1]), 'large egg')
  assert.equal(nameFor('lemons', '', [1]), 'lemon')
  assert.equal(nameFor('egg', '', [1]), 'egg')
  assert.equal(nameFor('eggs', '', [2]), 'eggs', 'already plural')
  assert.equal(nameFor('garlic', '', [3]), 'garlic', 'mass noun')
  assert.equal(nameFor('egg yolk', 'large', [2]), 'egg yolk', 'with a unit the unit carries the number')
  assert.equal(nameFor('hummus', '', [1]), 'hummus')
  assert.equal(nameFor('egg, beaten', '', [2]), 'egg, beaten', 'names with punctuation stay')
  assert.equal(nameFor('Egg', '', [2]), 'Eggs')
})

test('scaled counts for ranges, fractions, fixed and text', () => {
  assert.deepEqual(scaledCount('1/2', 2), [1])
  assert.deepEqual(scaledCount('2-3', 2), [4, 6])
  assert.deepEqual(scaledCount('1', 3, true), [1])
  assert.deepEqual(scaledCount('a pinch', 2), [])
})
