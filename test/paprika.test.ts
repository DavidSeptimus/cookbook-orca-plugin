import { assert, test } from 'orca/testing'
import { readFileSync } from 'node:fs'
import { crc32, gzipSync } from 'node:zlib'
import { bytesSource, paprika, parsePaprika, withoutPhotos } from '../src/formats/paprika'

const sample = (name: string) => new Uint8Array(readFileSync(new URL(`../samples/${name}`, import.meta.url)))

/** A zip with stored (uncompressed) entries, the other layout Paprika archives can have. */
function storedZip(files: { name: string; data: Uint8Array }[]): Uint8Array {
  const chunks: Uint8Array[] = []
  const central: Uint8Array[] = []
  let offset = 0
  const header = (size: number, fill: (v: DataView) => void) => {
    const b = new Uint8Array(size)
    fill(new DataView(b.buffer))
    return b
  }
  for (const f of files) {
    const name = new TextEncoder().encode(f.name)
    const crc = crc32(f.data)
    const at = offset
    chunks.push(
      header(30, (v) => {
        v.setUint32(0, 0x04034b50, true)
        v.setUint32(14, crc, true)
        v.setUint32(18, f.data.length, true)
        v.setUint32(22, f.data.length, true)
        v.setUint16(26, name.length, true)
      }),
      name,
      f.data
    )
    central.push(
      header(46, (v) => {
        v.setUint32(0, 0x02014b50, true)
        v.setUint32(16, crc, true)
        v.setUint32(20, f.data.length, true)
        v.setUint32(24, f.data.length, true)
        v.setUint16(28, name.length, true)
        v.setUint32(42, at, true)
      }),
      name
    )
    offset += 30 + name.length + f.data.length
  }
  const size = central.reduce((n, b) => n + b.length, 0)
  const end = header(22, (v) => {
    v.setUint32(0, 0x06054b50, true)
    v.setUint16(8, files.length, true)
    v.setUint16(10, files.length, true)
    v.setUint32(12, size, true)
    v.setUint32(16, offset, true)
  })
  const all = [...chunks, ...central, end]
  const out = new Uint8Array(all.reduce((n, b) => n + b.length, 0))
  let p = 0
  for (const b of all) {
    out.set(b, p)
    p += b.length
  }
  return out
}

test('reads one gzipped recipe', async () => {
  const file = await parsePaprika(sample('lemon-tart.paprikarecipe'))
  assert.equal(file.recipes.length, 1)
  const r = file.recipes[0]
  assert.equal(r.title, 'Lemon Tart')
  assert.equal(r.servings, '8 slices')
  assert.equal(r.totalTime, '2 hr')
  assert.equal(r.sourceUrl, 'https://example.com/lemon-tart')
  assert.deepEqual(r.tags, ['Dessert', 'Baking'])
  assert.deepEqual(r.ingredientSections.map((s) => [s.title, s.items.length]), [['PASTRY', 5], ['FILLING', 4]])
  assert.deepEqual(r.stepSections.map((s) => [s.title, s.steps.length]), [['Pastry', 3], ['Filling', 3]])
  assert.deepEqual(
    [r.ingredientSections[0].items[0]].map((i) => [i.quantity, i.unit, i.name]),
    [['175', 'g', 'plain flour']]
  )
  assert.equal(r.ingredientSections[0].items[4].quantity, '1-2')
  assert.equal(r.notes.length, 2)
  assert.match(r.image, /^data:image\/png;base64,iVBOR/)
})

test('reads every recipe in a .paprikarecipes archive, with ids that do not collide', async () => {
  const file = await parsePaprika(sample('weeknight.paprikarecipes'))
  assert.deepEqual(file.recipes.map((r) => r.title), ['Lemon Tart', 'Red Lentil Dal', 'Yoghurt Flatbreads'])
  assert.deepEqual(file.warnings, [])
  const dal = file.recipes[1]
  assert.deepEqual(dal.stepSections[0].steps.map((s) => s.source.slice(0, 12)), ['Simmer the l', 'Fry the onio', 'Stir the oni'])
  const ids = file.recipes.flatMap((r) => r.stepSections.flatMap((s) => s.steps.map((st) => st.id)))
  assert.equal(new Set(ids).size, ids.length)
})

test('reads stored zip entries and reports the ones it cannot read', async () => {
  const good = gzipSync(JSON.stringify({ name: 'Toast', ingredients: '2 slices bread', directions: 'Toast it.' }))
  const zip = storedZip([
    { name: 'Toast.paprikarecipe', data: new Uint8Array(good) },
    { name: 'Broken.paprikarecipe', data: new Uint8Array(gzipSync('not json')) }
  ])
  const file = await parsePaprika(zip)
  assert.deepEqual(file.recipes.map((r) => r.title), ['Toast'])
  assert.equal(file.warnings.length, 1)
  assert.match(file.warnings[0], /^Broken\.paprikarecipe: /)
})

test('says what is wrong with a file it cannot read', async () => {
  await assert.rejects(parsePaprika(new Uint8Array()), /empty/)
  await assert.rejects(parsePaprika(new Uint8Array(gzipSync('[]'))), /not a Paprika recipe/)
  await assert.rejects(parsePaprika(new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0, 0, 0])), /damaged/)
})

test('the library reads an archive without its photos, the same recipes in the same order', async () => {
  const bytes = sample('recipe-box.paprikarecipes')
  const full = await parsePaprika(bytes)
  const reads: number[] = []
  const source = bytesSource(bytes)
  const indexed = await (paprika.index as NonNullable<typeof paprika.index>)({ size: source.size, read: (offset, length) => (reads.push(length), source.read(offset, length)) })
  assert.deepEqual(indexed.recipes.map((r) => r.title), full.recipes.map((r) => r.title))
  assert.ok(full.recipes.some((r) => r.image.startsWith('data:')))
  assert.ok(indexed.recipes.every((r) => !r.image.startsWith('data:')), 'no photo decoded')
  assert.deepEqual(
    indexed.recipes.map((r) => ({ ...r, image: '' })),
    full.recipes.map((r) => ({ ...r, image: '' }))
  )
  assert.ok(reads.length > full.recipes.length, 'read an entry at a time')
})

test('photos are cut out before decoding, whatever the spacing, escapes or other photos', () => {
  const cut = (json: string) => JSON.parse(new TextDecoder().decode(withoutPhotos(new TextEncoder().encode(json))))
  assert.deepEqual(cut('{"name":"Soup","photo_data":"/9j\\/4AAQ+abc=","rating":3}'), { name: 'Soup', photo_data: null, rating: 3 })
  assert.deepEqual(cut('{ "photo_data" : "iVBOR==" ,\n "name": "Tea" }'), { photo_data: null, name: 'Tea' })
  assert.deepEqual(cut('{"photo_data":null,"photos":[{"name":"2","data":"AAAA"}]}'), { photo_data: null, photos: [{ name: '2', data: null }] })
  const notes = '{"notes":"Say \\"photo_data\\": \\"no\\"","data":"x"}'
  assert.deepEqual(cut(notes), { notes: 'Say "photo_data": "no"', data: null }, 'text that quotes a key stays')
  const plain = new TextEncoder().encode('{"name":"Bread"}')
  assert.equal(withoutPhotos(plain), plain, 'nothing to cut, no copy')
})
