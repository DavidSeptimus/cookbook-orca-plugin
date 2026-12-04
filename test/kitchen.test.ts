import { assert, test } from 'orca/testing'
import { parseCooklang } from '../src/formats/cooklang'
import { scaleHint, shownAmount } from '../src/kitchen'
import { emptyRecipe, type Recipe } from '../src/model'
import { servingsCount, yieldText } from '../src/servings'
import { loadUnits, saveUnits } from '../src/view-memory'

test('a pinch, dash or smidgen never shrinks below one', () => {
  assert.equal(shownAmount('1', 'pinch', 1 / 3, 'orig').text, '1 pinch')
  assert.equal(shownAmount('1', 'dash', 0.5, 'orig').text, '1 dash')
  assert.equal(shownAmount('1', 'smidgen', 0.25, 'orig').text, '1 smidgen')
  assert.equal(shownAmount('2', 'pinches', 1 / 3, 'orig').text, '1 pinch', 'two pinches at ⅓× are one')
  assert.equal(shownAmount('3', 'pinches', 0.5, 'orig').text, '1½ pinches')
  assert.equal(shownAmount('1', 'pinch', 2, 'orig').text, '2 pinches', 'they still scale up')
  assert.equal(shownAmount('1', 'Pinch', 3, 'orig').text, '3 Pinches')
})

test('an amount to taste stays as written', () => {
  assert.equal(shownAmount('1', 'tsp', 3, 'orig', false, 'to taste').text, '1 tsp')
  assert.equal(shownAmount('1', 'tsp', 0.25, 'orig', false, 'or to taste').text, '1 tsp')
  assert.equal(shownAmount('a pinch', '', 0.25, 'orig').text, 'a pinch', 'text was never scaled')
  assert.equal(shownAmount('1', 'tsp', 3, 'orig').text, '1 tbsp', 'without the note it scales')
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
  assert.equal(shownAmount('1', '', 1 / 3, 'orig', true).text, '1', 'a locked count stays')
  assert.equal(shownAmount('1', 'cup', 1 / 3, 'orig').text, '⅓ cup', 'measures keep their fractions')
})

test('the card names agree with the rounded count', () => {
  const r = parseCooklang('Beat @eggs{3}.').recipes[0]
  const eggs = r.ingredientSections[0].items[0]
  assert.deepEqual(shownAmount(eggs.quantity, eggs.unit, 0.4, 'orig').count, [1], '1.2 eggs show as 1, so the name is singular')
})

function withIngredients(...names: string[]): Recipe {
  return { ...emptyRecipe(), ingredientSections: [{ id: 's', title: '', items: names.map((name, i) => ({ id: String(i), quantity: '1', unit: 'tsp', name, note: '', optional: false, fixed: false, quantityEditable: true })) }] }
}

test('at 3× and above, a hint names the salt, leavening and spices the recipe has', () => {
  const bread = withIngredients('flour', 'fine sea salt', 'baking soda', 'ground cinnamon')
  assert.equal(scaleHint(bread, 2.5), null)
  assert.equal(scaleHint(bread, 3), 'Leavening, salt and spices may not need the full amount at 3×; taste as you go.')
  assert.equal(scaleHint(withIngredients('flour', 'salt'), 4), 'Salt may not need the full amount at 4×; taste as you go.')
  assert.equal(scaleHint(withIngredients('flour', 'instant yeast'), 3), 'Leavening may not need the full amount at 3×.', 'leavening isn’t tasted')
  assert.equal(scaleHint(withIngredients('red pepper', 'onion'), 4), null, 'a bell pepper is no spice')
  assert.equal(scaleHint(withIngredients('black pepper', 'smoked paprika'), 4), 'Spices may not need the full amount at 4×; taste as you go.')
})

test('a yield that counts people scales in whole people', () => {
  assert.equal(yieldText('Serves 4', 1 / 3, 'orig'), 'Serves 1')
  assert.equal(yieldText('4', 1 / 3, 'orig'), '1')
  assert.equal(yieldText('4 servings', 0.25, 'orig'), '1 serving')
  assert.equal(yieldText('1 serving', 2, 'orig'), '2 servings')
  assert.equal(yieldText('Feeds 2 people', 0.5, 'orig'), 'Feeds 1 person')
  assert.equal(yieldText('Serves 4', 1.25, 'orig'), 'Serves 5')
  assert.equal(yieldText('serves four', 2, 'orig'), 'serves 8', 'number words')
  assert.equal(yieldText('serves four', 1, 'orig'), 'serves four', 'as written at 1×')
  assert.equal(yieldText('Serves 4-6', 1 / 3, 'orig'), 'Serves 1–2')
  assert.equal(yieldText('2-3', 1 / 3, 'orig'), '1', 'a range that rounds to one number')
  assert.equal(yieldText('Feeds 6 to 8 people', 0.5, 'orig'), 'Feeds 3 to 4 people')
  assert.equal(yieldText('Serves 6', 0.01, 'orig'), 'Serves 1', 'never nobody')
})

test('Servings reads the count of people, and only that', () => {
  assert.equal(servingsCount('4'), 4)
  assert.equal(servingsCount('Serves 4'), 4)
  assert.equal(servingsCount('serves four'), 4)
  assert.equal(servingsCount('4-6 servings'), 4)
  assert.equal(servingsCount('Servings: 6'), 6)
  assert.equal(servingsCount('6 portions'), 6)
  assert.equal(servingsCount('1 loaf'), null)
  assert.equal(servingsCount('12 cookies'), null)
  assert.equal(servingsCount(''), null)
  assert.equal(servingsCount('0'), null)
})

test('the Units choice is remembered, and As written when storage is missing or refuses', () => {
  const store = new Map<string, string>()
  const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) }
  assert.equal(loadUnits(storage), 'orig')
  saveUnits(storage, 'metric')
  assert.equal(loadUnits(storage), 'metric')
  saveUnits(storage, 'us')
  assert.equal(loadUnits(storage), 'us')
  store.set('cookbook.units', 'imperial')
  assert.equal(loadUnits(storage), 'orig', 'an unknown value')
  assert.equal(loadUnits(undefined), 'orig')
  const refusing = { getItem: () => { throw new Error('denied') }, setItem: () => { throw new Error('denied') } }
  assert.equal(loadUnits(refusing), 'orig')
  saveUnits(refusing, 'us')
})
