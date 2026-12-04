import { assert, test } from 'orca/testing'
import { readFileSync } from 'node:fs'
import { bookHeading, credit, kicker, loadStyle, metaLine, saveStyle, yieldLabel } from '../src/book'
import { parseCooklang } from '../src/formats/cooklang'
import { parseSchemaOrg } from '../src/formats/schema-org'

const cook = parseCooklang(readFileSync(new URL('../samples/shakshuka.cook', import.meta.url), 'utf8')).recipes[0]
const json = parseSchemaOrg(readFileSync(new URL('../samples/banana-bread.recipe.json', import.meta.url), 'utf8')).recipes[0]

test('servings read as Serves, other yields as Makes', () => {
  assert.equal(yieldLabel('4'), 'Serves 4')
  assert.equal(yieldLabel('4-6'), 'Serves 4–6')
  assert.equal(yieldLabel('6 portions'), 'Serves 6')
  assert.equal(yieldLabel('2 servings'), 'Serves 2')
  assert.equal(yieldLabel('1 loaf (10 slices)'), 'Makes 1 loaf (10 slices)')
  assert.equal(yieldLabel('8 slices'), 'Makes 8 slices')
  assert.equal(yieldLabel('serves 4'), 'Serves 4', 'already worded')
  assert.equal(yieldLabel(''), '')
  assert.equal(yieldLabel('Servings 8'), 'Serves 8', 'Paprika’s own wording serves people')
  assert.equal(yieldLabel('Servings: 4-6'), 'Serves 4–6')
  assert.equal(yieldLabel('Servings 1 loaf'), 'Makes Servings 1 loaf', 'not a number of people')
  assert.equal(yieldLabel('About 8 croquettes (serves 3-4)'), 'Makes about 8 croquettes (serves 3-4)', 'not Makes About')
})

test('the line under the title', () => {
  assert.deepEqual(metaLine(cook, '8'), ['Serves 8', 'Prep 10 minutes', 'Cook 25 minutes'])
  assert.deepEqual(metaLine(json, '1 loaf (10 slices)'), ['Makes 1 loaf (10 slices)', 'Prep 15 min', 'Cook 1 h', 'Total 1 h 15 min'])
})

test('kicker and credit', () => {
  assert.equal(kicker(cook), 'breakfast')
  assert.equal(credit(cook), 'From Family notebook')
  assert.equal(credit(json), 'From example.com, by Sam Rivera')
  assert.equal(credit({ ...json, sourceUrl: '' }), 'By Sam Rivera')
})

test('the style choice survives storage that is missing or refuses', () => {
  const store = new Map<string, string>()
  const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) }
  assert.equal(loadStyle(storage), 'card')
  saveStyle(storage, 'book')
  assert.equal(loadStyle(storage), 'book')
  const refusing = { getItem: () => { throw new Error('denied') }, setItem: () => { throw new Error('denied') } }
  assert.equal(loadStyle(refusing), 'card')
  saveStyle(refusing, 'book')
  assert.equal(loadStyle(undefined), 'card')
})

test('all-caps section titles are set in sentence case; others stay', () => {
  assert.equal(bookHeading('PASTRY'), 'Pastry')
  assert.equal(bookHeading('RED PEPPER MAYO (optional)'), 'Red pepper mayo (optional)', 'a trailing bracket is kept as written')
  assert.equal(bookHeading('FILLING (OPTIONAL):'), 'Filling (OPTIONAL)')
  assert.equal(bookHeading('Red pepper mayo (optional)'), 'Red pepper mayo (optional)')
  assert.equal(bookHeading('FOR THE TOP:'), 'For the top')
  assert.equal(bookHeading('Make the Bolognese'), 'Make the Bolognese')
  assert.equal(bookHeading('Sauce'), 'Sauce')
})
