// Favorites and ratings in the recipe file: Cooklang front matter keys, schema.org custom
// properties and Paprika's own rating (read-only). Every edit touches only its own line.
import { assert, test } from 'orca/testing'
import { readFileSync } from 'node:fs'
import { convertRecipe } from '../src/convert'
import { applyCooklangEdit, parseCooklang } from '../src/formats/cooklang'
import { parsePaprika } from '../src/formats/paprika'
import { applySchemaOrgEdit, parseSchemaOrg } from '../src/formats/schema-org'
import { emptyRecipe, ratingOf } from '../src/model'

const url = (name: string) => new URL(`../samples/${name}`, import.meta.url)
const bytes = (name: string) => new Uint8Array(readFileSync(url(name)))
const cook = readFileSync(url('shakshuka.cook'), 'utf8')
const json = readFileSync(url('banana-bread.recipe.json'), 'utf8')
const cooklang = (text: string) => parseCooklang(text).recipes[0]
const schema = (text: string) => parseSchemaOrg(text).recipes[0]

/** The lines `after` has that `before` doesn't, and the reverse, when the rest is unchanged in order. */
function lineDiff(before: string, after: string): { added: string[]; removed: string[] } {
  const a = before.split('\n')
  const b = after.split('\n')
  let start = 0
  while (start < a.length && start < b.length && a[start] === b[start]) {
    start++
  }
  let endA = a.length
  let endB = b.length
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--
    endB--
  }
  return { added: b.slice(start, endB), removed: a.slice(start, endA) }
}

// ---------------------------------------------------------------- the model

test('a rating reads as whole stars from 1 to 5, and anything else as unrated', () => {
  assert.deepEqual([4, '4', ' 3 ', '4.6', '4/5', 7, '0', 0, -2, 'great', '', null, undefined, true].map(ratingOf), [4, 4, 3, 5, 4, 5, 0, 0, 0, 0, 0, 0, 0, 0])
})

// ---------------------------------------------------------------- Cooklang

test('Cooklang: reads rating and favorite from the front matter', () => {
  assert.equal(cooklang(cook).rating, 0)
  assert.equal(cooklang(cook).favorite, false)
  const marked = cook.replace('servings: 4\n', 'servings: 4\nrating: 4\nfavorite: true\n')
  assert.equal(cooklang(marked).rating, 4)
  assert.equal(cooklang(marked).favorite, true)
  assert.equal(cooklang('---\nrating: "5"\nfavourite: yes\n---\n\nBoil @water{1%l}.').rating, 5)
  assert.equal(cooklang('---\nfavourite: yes\n---\n\nBoil @water{1%l}.').favorite, true)
  assert.equal(cooklang('---\nfavorite: false\n---\n\nBoil @water{1%l}.').favorite, false)
})

test('Cooklang: reads the older >> metadata too', () => {
  const r = cooklang('>> title: Tea\n>> rating: 3\n>> favorite: true\n\nBoil @water{1%l}.')
  assert.equal(r.rating, 3)
  assert.equal(r.favorite, true)
})

test('Cooklang: rating a recipe adds one line at the end of the front matter', () => {
  const rated = applyCooklangEdit(cook, { kind: 'rating', value: 4 })
  assert.deepEqual(lineDiff(cook, rated), { added: ['rating: 4'], removed: [] })
  assert.match(rated, /\nrating: 4\n---\n/)
  assert.equal(cooklang(rated).rating, 4)
})

test('Cooklang: changing a rating rewrites only its line, and clearing removes it', () => {
  const rated = applyCooklangEdit(cook, { kind: 'rating', value: 4 })
  const changed = applyCooklangEdit(rated, { kind: 'rating', value: 2 })
  assert.deepEqual(lineDiff(rated, changed), { added: ['rating: 2'], removed: ['rating: 4'] })
  assert.equal(applyCooklangEdit(changed, { kind: 'rating', value: 0 }), cook)
  // The same number of stars changes nothing, so a rating written as `4.0` stays as written.
  const written = cook.replace('servings: 4\n', 'servings: 4\nrating: 4.0\n')
  assert.equal(applyCooklangEdit(written, { kind: 'rating', value: 4 }), written)
})

test('Cooklang: favoriting adds `favorite: true`; unfavoriting removes the line', () => {
  const fav = applyCooklangEdit(cook, { kind: 'favorite', value: true })
  assert.deepEqual(lineDiff(cook, fav), { added: ['favorite: true'], removed: [] })
  assert.equal(cooklang(fav).favorite, true)
  assert.equal(applyCooklangEdit(fav, { kind: 'favorite', value: true }), fav)
  assert.equal(applyCooklangEdit(fav, { kind: 'favorite', value: false }), cook)
})

test('Cooklang: an existing key is edited where it is, with its own spelling', () => {
  const text = '---\ntitle: Tea\nfavourite: yes\nrating: 3 # mine\nservings: 2\n---\n\nBoil @water{1%l}.\n'
  const rated = applyCooklangEdit(text, { kind: 'rating', value: 5 })
  assert.deepEqual(lineDiff(text, rated), { added: ['rating: 5'], removed: ['rating: 3 # mine'] })
  const unfav = applyCooklangEdit(text, { kind: 'favorite', value: false })
  assert.deepEqual(lineDiff(text, unfav), { added: [], removed: ['favourite: yes'] })
  const legacy = '>> title: Tea\n>> rating: 3\n\nBoil @water{1%l}.\n'
  assert.equal(applyCooklangEdit(legacy, { kind: 'rating', value: 1 }), '>> title: Tea\n>> rating: 1\n\nBoil @water{1%l}.\n')
  assert.equal(applyCooklangEdit(legacy, { kind: 'favorite', value: true }), '>> title: Tea\n>> rating: 3\n>> favorite: true\n\nBoil @water{1%l}.\n')
})

test('Cooklang: a file with no metadata gets front matter; Windows line endings stay', () => {
  assert.equal(applyCooklangEdit('Boil @water{1%l}.\n', { kind: 'favorite', value: true }), '---\nfavorite: true\n---\n\nBoil @water{1%l}.\n')
  const crlf = cook.replace(/\n/g, '\r\n')
  const rated = applyCooklangEdit(crlf, { kind: 'rating', value: 3 })
  assert.ok(rated.includes('\r\nrating: 3\r\n---\r\n'))
  assert.ok(!/[^\r]\n/.test(rated))
})

// ---------------------------------------------------------------- schema.org JSON

test('schema.org: reads `rating` and `favorite`, never `aggregateRating`', () => {
  assert.equal(schema(json).rating, 0)
  assert.equal(schema(json).favorite, false)
  const reviewed = json.replace('"name": "Brown Butter Banana Bread",', '"name": "Brown Butter Banana Bread",\n  "aggregateRating": { "@type": "AggregateRating", "ratingValue": 4.8, "ratingCount": 120 },')
  assert.equal(schema(reviewed).rating, 0)
  const marked = json.replace('"name": "Brown Butter Banana Bread",', '"name": "Brown Butter Banana Bread",\n  "rating": 3,\n  "favorite": true,')
  assert.equal(schema(marked).rating, 3)
  assert.equal(schema(marked).favorite, true)
  const graph = JSON.stringify({ '@context': 'https://schema.org', '@graph': [{ '@type': 'WebPage' }, { '@type': 'Recipe', name: 'Tea', rating: '5', favorite: 'true' }] })
  assert.equal(schema(graph).rating, 5)
  assert.equal(schema(graph).favorite, true)
})

test('schema.org: rating adds one line after the name; changing and clearing touch only it', () => {
  const rated = applySchemaOrgEdit(json, { kind: 'rating', value: 4 })
  assert.deepEqual(lineDiff(json, rated), { added: ['  "rating": 4,'], removed: [] })
  assert.match(rated, /"name": "Brown Butter Banana Bread",\n {2}"rating": 4,\n/)
  const changed = applySchemaOrgEdit(rated, { kind: 'rating', value: 1 })
  assert.deepEqual(lineDiff(rated, changed), { added: ['  "rating": 1,'], removed: ['  "rating": 4,'] })
  assert.equal(applySchemaOrgEdit(changed, { kind: 'rating', value: 0 }), json)
})

test('schema.org: favorite is `true` beside the rating; unfavoriting removes it', () => {
  const rated = applySchemaOrgEdit(json, { kind: 'rating', value: 5 })
  const fav = applySchemaOrgEdit(rated, { kind: 'favorite', value: true })
  assert.deepEqual(lineDiff(rated, fav), { added: ['  "favorite": true,'], removed: [] })
  assert.match(fav, /"rating": 5,\n {2}"favorite": true,\n/)
  assert.equal(schema(fav).favorite, true)
  assert.equal(applySchemaOrgEdit(fav, { kind: 'favorite', value: false }), rated)
  // Without a rating it goes after the name; rating later still sits next to the name.
  const favOnly = applySchemaOrgEdit(json, { kind: 'favorite', value: true })
  assert.deepEqual(lineDiff(json, favOnly), { added: ['  "favorite": true,'], removed: [] })
  assert.match(applySchemaOrgEdit(favOnly, { kind: 'rating', value: 2 }), /"name": "Brown Butter Banana Bread",\n {2}"rating": 2,\n {2}"favorite": true,\n/)
})

test('schema.org: an existing value keeps its place; tabs and minified files stay so', () => {
  const tabs = '{\n\t"@type": "Recipe",\n\t"name": "Tea",\n\t"recipeIngredient": [\n\t\t"1 l water"\n\t],\n\t"rating": 2\n}\n'
  assert.equal(applySchemaOrgEdit(tabs, { kind: 'rating', value: 3 }), tabs.replace('"rating": 2', '"rating": 3'))
  assert.equal(applySchemaOrgEdit(tabs, { kind: 'rating', value: 2 }), tabs)
  const minified = '{"@type":"Recipe","name":"Tea"}'
  assert.equal(applySchemaOrgEdit(minified, { kind: 'favorite', value: true }), '{"@type":"Recipe","name":"Tea","favorite":true}')
})

// ---------------------------------------------------------------- Paprika

test('Paprika: reads its 0–5 rating (0 is unrated) and never a favorite', async () => {
  const [tart] = (await parsePaprika(bytes('lemon-tart.paprikarecipe'))).recipes
  assert.equal(tart.rating, 5)
  assert.equal(tart.favorite, false)
  const box = (await parsePaprika(bytes('recipe-box.paprikarecipes'))).recipes
  const ratings = new Set(box.map((r) => r.rating))
  assert.ok(ratings.has(3) && ratings.has(4) && ratings.has(5), [...ratings].join())
  assert.ok(box.every((r) => !r.favorite))
})

// ---------------------------------------------------------------- Save as

test('Save as writes the rating and favorite in both formats', () => {
  const r = { ...emptyRecipe(), title: 'Tea', rating: 4, favorite: true }
  const asCook = convertRecipe(r, 'cooklang').text
  assert.match(asCook, /^---\ntitle: Tea\nrating: 4\nfavorite: true\n---\n/)
  assert.equal(cooklang(asCook).rating, 4)
  const asJson = convertRecipe(r, 'schema-org').text
  assert.equal(schema(asJson).rating, 4)
  assert.equal(schema(asJson).favorite, true)
  const plain = convertRecipe({ ...emptyRecipe(), title: 'Tea' }, 'schema-org').text
  assert.ok(!/rating|favorite/.test(plain))
})
