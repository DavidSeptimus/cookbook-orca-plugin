// Ported from the plugin's test/kitchen.test.ts (lane B items 2, 3, 4 and 6) and the
// duration cases of test/cook.test.ts (lane B item 5).
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { RC, cardLine } from './rc.mjs'

const shownAmount = (q, u, f, mode, fixed = false, note = '') => RC.shownAmount(q, u, f, mode, fixed, note)

test('a pinch, dash or smidgen never shrinks below one', () => {
  assert.equal(shownAmount('1', 'pinch', 1 / 3, 'orig').text, '1 pinch')
  assert.equal(shownAmount('1', 'dash', 0.5, 'orig').text, '1 dash')
  assert.equal(shownAmount('1', 'smidgen', 0.25, 'orig').text, '1 smidgen')
  assert.equal(shownAmount('2', 'pinches', 1 / 3, 'orig').text, '1 pinch', 'two pinches at ⅓× are one')
  assert.equal(shownAmount('3', 'pinches', 0.5, 'orig').text, '1½ pinches')
  assert.equal(shownAmount('1', 'pinch', 2, 'orig').text, '2 pinches', 'they still scale up')
  assert.equal(shownAmount('1', 'Pinch', 3, 'orig').text, '3 Pinches')
  assert.equal(cardLine('1 pinch cayenne', 0.25), '1 pinch cayenne', 'on a Paprika line too')
})

test('an amount to taste stays as written', () => {
  assert.equal(shownAmount('1', 'tsp', 3, 'orig', false, 'to taste').text, '1 tsp')
  assert.equal(shownAmount('1', 'tsp', 0.25, 'orig', false, 'or to taste').text, '1 tsp')
  assert.equal(shownAmount('a pinch', '', 0.25, 'orig').text, 'a pinch', 'text was never scaled')
  assert.equal(shownAmount('1', 'tsp', 3, 'orig').text, '1 tbsp', 'without the note it scales')
  assert.equal(cardLine('1 tsp salt, or to taste', 3), '1 tsp salt, or to taste')
})

test('eggs and other counts go in halves, never to nothing', () => {
  assert.deepEqual(shownAmount('1', '', 1 / 3, 'orig'), { text: '½', count: [0.5], exact: '⅓' })
  assert.deepEqual(shownAmount('2', '', 1 / 3, 'orig'), { text: '½', count: [0.5], exact: '⅔' })
  assert.deepEqual(shownAmount('1', '', 0.25, 'orig'), { text: '½', count: [0.5], exact: '¼' }, 'never 0')
  assert.deepEqual(shownAmount('3', '', 1 / 3, 'orig'), { text: '1', count: [1] }, 'exact needs no note')
  assert.deepEqual(shownAmount('5', '', 1 / 3, 'orig'), { text: '1½', count: [1.5], exact: '1⅔' })
  assert.deepEqual(shownAmount('1', '', 1.25, 'orig'), { text: '1½', count: [1.5], exact: '1¼' })
  assert.deepEqual(shownAmount('2-3', '', 1 / 3, 'orig'), { text: '½–1', count: [0.5, 1], exact: '⅔–1' })
  assert.deepEqual(shownAmount('1-2', '', 0.25, 'orig'), { text: '½', count: [0.5, 0.5], exact: '¼–½' }, 'a range that rounds to one number')
  assert.deepEqual(shownAmount('3', '', 1, 'orig'), { text: '3', count: [3] }, 'as written at 1×')
  assert.equal(shownAmount('1', 'cup', 1 / 3, 'orig').text, '⅓ cup', 'measures keep their fractions')
  assert.deepEqual(shownAmount('3', '', 0.4, 'orig').count, [1], '1.2 eggs show as 1, so the name is singular')
  const p = RC.ingredientParts('1 large egg', 1 / 3, 'orig')
  assert.deepEqual([p.lead, p.name, p.exact], ['½', 'large egg', '⅓'], 'the card shows the exact count in a tooltip')
})

test('at 3× and above, a hint names the salt, leavening and spices the recipe has', () => {
  const bread = ['flour', 'fine sea salt', 'baking soda', 'ground cinnamon']
  assert.equal(RC.scaleHint(bread, 2.5), null)
  assert.equal(RC.scaleHint(bread, 3), 'Leavening, salt and spices may not need the full amount at 3×; taste as you go.')
  assert.equal(RC.scaleHint(['flour', 'salt'], 4), 'Salt may not need the full amount at 4×; taste as you go.')
  assert.equal(RC.scaleHint(['flour', 'instant yeast'], 3), 'Leavening may not need the full amount at 3×.', 'leavening isn’t tasted')
  assert.equal(RC.scaleHint(['red pepper', 'onion'], 4), null, 'a bell pepper is no spice')
  assert.equal(RC.scaleHint(['black pepper', 'smoked paprika'], 4), 'Spices may not need the full amount at 4×; taste as you go.')
})

test('a yield that counts people scales in whole people', () => {
  const y = RC.yieldText
  assert.equal(y('Serves 4', 1 / 3, 'orig'), 'Serves 1')
  assert.equal(y('4', 1 / 3, 'orig'), '1')
  assert.equal(y('4 servings', 0.25, 'orig'), '1 serving')
  assert.equal(y('1 serving', 2, 'orig'), '2 servings')
  assert.equal(y('Feeds 2 people', 0.5, 'orig'), 'Feeds 1 person')
  assert.equal(y('Serves 4', 1.25, 'orig'), 'Serves 5')
  assert.equal(y('serves four', 2, 'orig'), 'serves 8', 'number words')
  assert.equal(y('serves four', 1, 'orig'), 'serves four', 'as written at 1×')
  assert.equal(y('Serves 4-6', 1 / 3, 'orig'), 'Serves 1–2')
  assert.equal(y('2-3', 1 / 3, 'orig'), '1', 'a range that rounds to one number')
  assert.equal(y('Feeds 6 to 8 people', 0.5, 'orig'), 'Feeds 3 to 4 people')
  assert.equal(y('Serves 6', 0.01, 'orig'), 'Serves 1', 'never nobody')
  assert.equal(y('Servings 4', 2, 'orig'), 'Servings 8', 'Paprika’s own wording')
  assert.equal(RC.yieldLabel('Servings 8'), 'Serves 8', 'and the Cookbook reads it as people')
  assert.equal(y('1 9-inch pie', 2, 'orig'), '2 9-inch pies', 'anything else scales as a yield')
})

test('the Units choice is remembered, and As written when storage is missing or refuses', () => {
  const store = new Map()
  const storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => void store.set(k, v) }
  assert.equal(RC.loadUnits(storage), 'orig')
  RC.saveUnits(storage, 'metric')
  assert.equal(RC.loadUnits(storage), 'metric')
  RC.saveUnits(storage, 'us')
  assert.equal(RC.loadUnits(storage), 'us')
  store.set('recipe-card.units', 'imperial')
  assert.equal(RC.loadUnits(storage), 'orig', 'an unknown value')
  assert.equal(RC.loadUnits(undefined), 'orig')
  const refusing = { getItem: () => { throw new Error('denied') }, setItem: () => { throw new Error('denied') } }
  assert.equal(RC.loadUnits(refusing), 'orig')
  RC.saveUnits(refusing, 'us')
  RC.saveStyle(storage, 'book')
  assert.equal(RC.loadUnits(storage), 'orig', 'Style and Units are kept apart')
})

test('durations in prose become timers', () => {
  const secs = (t) => RC.findDurations(t).map((d) => d.seconds)
  assert.deepEqual(secs('Cool for 10 minutes, then bake for 55–65 minutes.'), [600, 3300])
  assert.deepEqual(secs('Chill for 30 mins and rest 1 hour 15 minutes'), [1800, 4500])
  assert.deepEqual(secs('Simmer for an hour'), [3600])
  assert.deepEqual(secs('Microwave 90 seconds'), [90])
  assert.deepEqual(secs('a 30-minute rest'), [1800])
  assert.deepEqual(secs('Bake at 190°C in a 23 cm tin'), [])
  assert.deepEqual(secs('Add 2 eggs'), [])
  assert.deepEqual(secs('Bake for an hour and a half'), [5400])
  assert.deepEqual(secs('Bake for 2 hours and a half'), [9000])
  assert.deepEqual(secs('Rest for half an hour, then a half-hour more'), [1800, 1800])
  assert.deepEqual(secs('Leave for half a minute'), [30])
  assert.deepEqual(secs('Cook for 1 h 30 m'), [5400])
  assert.deepEqual(secs('Prove 1h30m, then 2 h'), [5400, 7200])
  assert.deepEqual(secs('Braise 1½ hours'), [5400])
  assert.deepEqual(secs('Walk 30 m to the shop'), [], 'a lone m could be metres')
  assert.deepEqual(secs('Use 4 hands and an h-shaped tin'), [])
  const text = 'Rest for half an hour.'
  const [d] = RC.findDurations(text)
  assert.equal(text.slice(d.start, d.end), 'half an hour')
})
