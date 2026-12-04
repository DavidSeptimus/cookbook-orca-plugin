import { assert, test } from 'orca/testing'
import { readFileSync } from 'node:fs'
import { crc32 } from 'node:zlib'
import { convertAll, convertRecipe, NOTES_FILE, photoOf, safeFileName, uniqueNames } from '../src/convert'
import { parseCooklang } from '../src/formats/cooklang'
import { parsePaprika, unzip } from '../src/formats/paprika'
import { EMBED_IMAGE_LIMIT, parseSchemaOrg } from '../src/formats/schema-org'
import { parseHumanDuration } from '../src/duration'
import { emptyRecipe, textTokens } from '../src/model'
import type { Ingredient, Recipe, Step } from '../src/model'
import { zip } from '../src/zip'

const SAMPLES = ['lemon-tart.paprikarecipe', 'weeknight.paprikarecipes', 'recipe-box.paprikarecipes']

async function sampleRecipes(name: string): Promise<Recipe[]> {
  return (await parsePaprika(new Uint8Array(readFileSync(new URL(`../samples/${name}`, import.meta.url))))).recipes
}

async function allSamples(): Promise<Recipe[]> {
  return (await Promise.all(SAMPLES.map(sampleRecipes))).flat()
}

const key = (i: Pick<Ingredient, 'name' | 'quantity' | 'unit' | 'note'>) => JSON.stringify([i.name, i.quantity, i.unit, i.note])
const ingredientKeys = (r: Recipe) => r.ingredientSections.flatMap((s) => s.items.map(key)).sort()
const nonEmpty = (r: Recipe) => r.stepSections.filter((s) => s.title || s.steps.length)
const stepText = (step: Step) =>
  step.tokens.map((t) => (t.kind === 'text' ? t.text : t.kind === 'timer' ? `${t.quantity} ${t.unit}` : t.name)).join('')

/** The words of a step, plural or singular alike, for "every word is still there, in order". */
function words(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .map((w) => w.replace(/(?:es|s)$/, ''))
}

function isSubsequence(small: string[], big: string[]): boolean {
  let at = 0
  for (const w of big) {
    if (w === small[at]) {
      at++
    }
  }
  return at === small.length
}

test('Paprika to Cooklang: every sample reads back with its title, times, sections, ingredients, steps and notes', async () => {
  for (const source of await allSamples()) {
    const { text } = convertRecipe(source, 'cooklang')
    const back = parseCooklang(text).recipes[0]
    const label = source.title
    assert.equal(back.title, source.title, label)
    assert.equal(back.description, source.description, label)
    assert.equal(back.servings, source.servings, label)
    assert.equal(back.prepTime, source.prepTime, label)
    assert.equal(back.cookTime, source.cookTime, label)
    assert.equal(back.totalTime, source.totalTime, label)
    assert.equal(back.source, source.source, label)
    assert.equal(back.sourceUrl, source.sourceUrl, label)
    assert.deepEqual(back.tags, source.tags, label)
    // Every ingredient, once, with its amount, unit and note. A name read as `of garlic` after a unit is `garlic`.
    const expected = source.ingredientSections.flatMap((s) => s.items.map((i) => key({ ...i, name: i.unit ? i.name.replace(/^of /, '') : i.name }))).sort()
    assert.deepEqual(ingredientKeys(back), expected, label)
    // The same step sections in order; the same steps, plus a "Have ready" step where an ingredient no step names went.
    const sections = nonEmpty(back)
    assert.deepEqual(sections.map((s) => s.title), nonEmpty(source).map((s) => s.title), label)
    nonEmpty(source).forEach((section, i) => {
      const steps = sections[i].steps.filter((s) => !stepText(s).startsWith('Have ready:'))
      assert.equal(steps.length, section.steps.length, `${label}: ${section.title}`)
      section.steps.forEach((step, j) => {
        const before = words(stepText(step))
        const after = words(stepText(steps[j]))
        assert.ok(isSubsequence(before, after), `${label}: step text kept\n  ${stepText(step)}\n  ${stepText(steps[j])}`)
      })
    })
    // Each line of a note is its own note, since Cooklang joins a note's lines.
    assert.deepEqual(back.notes.map((n) => n.text), source.notes.flatMap((n) => n.text.split('\n').map((l) => l.trim()).filter(Boolean)), label)
  }
})

test('Paprika to Cooklang: ingredients are marked where the steps name them, with amounts', async () => {
  const [tart] = await sampleRecipes('lemon-tart.paprikarecipe')
  const { text, notices } = convertRecipe(tart, 'cooklang')
  assert.match(text, /^---\ntitle: Lemon Tart\n/)
  assert.match(text, /\nsource:\n {2}name: Paprika sample\n {2}url: https:\/\/example\.com\/lemon-tart\n/)
  // Paprika's rating carries over as the plugin's own `rating:` key.
  assert.match(text, /\ntags:\n {2}- Dessert\n {2}- Baking\nrating: 5\n---\n/)
  assert.match(text, /Rub the @cold butter\{100%g\}\(diced\) into the @plain flour\{175%g\} and @icing sugar\{25%g\}/)
  // In its own section's steps, `sugar` is the caster sugar (the pastry's icing sugar is elsewhere).
  assert.match(text, /= Filling\n\nHave ready: @lemons\{4\}\(zested and juiced\)\.\n\nWhisk the zest, juice, @caster sugar\{150%g\}/)
  assert.match(text, /bake at 150°C for ~\{30-35%minutes\}/)
  assert.match(text, /^> Dust with icing sugar just before serving\.$/m)
  assert.ok(notices.some((n) => n.includes('“lemons”') && n.includes('Have ready')), notices.join('\n'))
  assert.ok(notices.some((n) => n.includes('photo')), 'a single .cook says where the photo went')
})

test('Paprika to schema.org JSON: every sample reads back field for field', async () => {
  for (const source of await allSamples()) {
    const { text, notices } = convertRecipe(source, 'schema-org')
    const json = JSON.parse(text)
    assert.equal(json['@context'], 'https://schema.org')
    assert.equal(json['@type'], 'Recipe')
    const back = parseSchemaOrg(text).recipes[0]
    const label = source.title
    assert.equal(back.title, source.title, label)
    assert.equal(back.description, source.description, label)
    assert.equal(back.servings, source.servings, label)
    for (const field of ['prepTime', 'cookTime', 'totalTime'] as const) {
      assert.equal(parseHumanDuration(back[field]), parseHumanDuration(source[field]), `${label}: ${field}`)
      if (source[field]) {
        assert.match(json[field], /^PT(\d+H)?(\d+M)?$/, `${label}: ${field} is ISO 8601`)
      }
    }
    assert.equal(back.source, source.source, label)
    assert.equal(back.sourceUrl, source.sourceUrl, label)
    assert.deepEqual(back.tags, source.tags, label)
    const strip = (r: Recipe) => r.ingredientSections.map((s) => ({ title: s.title, items: s.items.map(key) }))
    assert.deepEqual(strip(back), strip(source), label)
    const steps = (r: Recipe) => r.stepSections.map((s) => ({ title: s.title, steps: s.steps.map((st) => st.source) }))
    assert.deepEqual(steps(back), steps(source), label)
    assert.deepEqual(back.notes.map((n) => n.text), source.notes.map((n) => n.text), label)
    assert.equal(back.image, source.image, `${label}: small photos are embedded`)
    assert.deepEqual(notices, [], label)
  }
})

test('schema.org JSON: steps in sections, notes as tips, ingredient groups as header lines', async () => {
  const [tart] = await sampleRecipes('lemon-tart.paprikarecipe')
  const json = JSON.parse(convertRecipe(tart, 'schema-org').text)
  assert.deepEqual(json.recipeIngredient.slice(0, 2), ['PASTRY:', '175 g plain flour'])
  assert.equal(json.recipeInstructions[0]['@type'], 'HowToSection')
  assert.equal(json.recipeInstructions[0].name, 'Pastry')
  assert.equal(json.recipeInstructions[0].itemListElement[0]['@type'], 'HowToStep')
  assert.deepEqual(json.recipeInstructions.slice(-2).map((t: { '@type': string }) => t['@type']), ['HowToTip', 'HowToTip'])
  assert.equal(json.totalTime, 'PT2H')
  assert.equal(json.keywords, 'Dessert, Baking')
  assert.equal(json.url, 'https://example.com/lemon-tart')
  assert.equal(json.isBasedOn, 'Paprika sample')
})

test('schema.org JSON: a big photo is left out with a notice, or pointed to when saved beside it', () => {
  const r = { ...emptyRecipe(), title: 'Big', image: `data:image/jpeg;base64,${'A'.repeat(EMBED_IMAGE_LIMIT)}` }
  const single = convertRecipe(r, 'schema-org')
  assert.equal(JSON.parse(single.text).image, undefined)
  assert.ok(single.notices.some((n) => /too big to embed/.test(n)), single.notices.join('\n'))
  const beside = convertRecipe(r, 'schema-org', { photoFile: 'Big.jpg' })
  assert.equal(JSON.parse(beside.text).image, 'Big.jpg')
  assert.deepEqual(beside.notices, [])
})

test('schema.org JSON: a time that is not a duration is kept as written, with a notice', () => {
  const r = { ...emptyRecipe(), title: 'Slow', prepTime: 'overnight', cookTime: '1 hour 30 mins' }
  const { text, notices } = convertRecipe(r, 'schema-org')
  const json = JSON.parse(text)
  assert.equal(json.prepTime, 'overnight')
  assert.equal(json.cookTime, 'PT1H30M')
  assert.ok(notices.some((n) => n.includes('“overnight”')), notices.join('\n'))
})

function plainRecipe(steps: string[], ingredients: string[][], extra: Partial<Recipe> = {}): Recipe {
  const r = emptyRecipe()
  r.title = 'Test'
  r.ingredientSections = [
    {
      id: 'ingredients:0',
      title: '',
      items: ingredients.map(([quantity, unit, name, note], i) => ({ id: `ingredient:${i}`, quantity, unit, name, note, optional: false, fixed: false, quantityEditable: false }))
    }
  ]
  r.stepSections = [{ id: 'section:0', title: '', steps: steps.map((text, i) => ({ id: `step:${i}`, source: text, tokens: textTokens(text) })) }]
  return { ...r, ...extra }
}

test('Cooklang: text that would read as markup is made safe, and names lose only what Cooklang cannot hold', () => {
  const r = plainRecipe(
    ['Use a #2 tin -- or any tin. Email me@example.com, about ~{this}. Fold (gently) @(283g) milk {1%cup} in.', '= Not a section', 'Add the St. Agur and stir.', 'Mash the swede/rutabaga.'],
    [['100', 'g', 'St. Agur', 'crumbled (not too small)'], ['1', '', 'swede/rutabaga', '']],
    { notes: [{ id: 'note:0', text: 'Keeps -- covered -- for a week.' }] }
  )
  const { text, notices } = convertRecipe(r, 'cooklang')
  const back = parseCooklang(text).recipes[0]
  assert.deepEqual(back.ingredientSections.flatMap((s) => s.items.map(key)), [
    key({ name: 'St. Agur', quantity: '100', unit: 'g', note: 'crumbled [not too small]' }),
    key({ name: 'swede/rutabaga', quantity: '1', unit: '', note: '' })
  ])
  assert.deepEqual(back.cookware, [])
  const steps = back.stepSections.flatMap((s) => s.steps.map(stepText))
  assert.deepEqual(steps, [
    'Use a # 2 tin — or any tin. Email me@ example.com, about ~ {this}. Fold (gently) @ (283g) milk {1%cup} in.',
    'Not a section',
    'Add the St. Agur and stir.',
    'Mash the swede/rutabaga.'
  ])
  assert.deepEqual(back.notes.map((n) => n.text), ['Keeps — covered — for a week.'])
  assert.equal(notices.length, 2, notices.join('\n'))
  const renamed = convertRecipe(plainRecipe(['Add the ./sauces/salt{x}.'], [['', '', './sauces/salt{x}', '']]), 'cooklang')
  assert.match(renamed.text, /Add the @sauces\/salt x\{\}\./)
  assert.ok(renamed.notices[0].startsWith('Cooklang names can’t hold @, #, ~, braces or --'), renamed.notices[0])
})

test('Cooklang: plain durations become timers; compound and worded ones stay as text', () => {
  const r = plainRecipe(['Rest 1 hour 15 minutes, then bake 25–30 mins and leave an hour. Boil 1½ hours, a 10-minute rest.'], [])
  const { text } = convertRecipe(r, 'cooklang')
  assert.match(text, /Rest 1 hour 15 minutes, then bake ~\{25-30%mins\} and leave an hour\. Boil ~\{1½%hours\}, a 10-minute rest\./)
  // A range in words is one timer, never the low end left in the text (`between 2 and ~{4%hours}`).
  const ranges = convertRecipe(plainRecipe(['Let it rise for between 2 and 4 hours, then bake 55 to 65 minutes.'], []), 'cooklang').text
  assert.match(ranges, /Let it rise for ~\{2-4%hours\}, then bake ~\{55-65%minutes\}\./)
})

test('Cooklang: an ingredient no step names goes in a "Have ready" step; nothing is lost', () => {
  const r = plainRecipe(['Mix everything.'], [['250', 'g', 'self-raising flour', ''], ['', '', 'salt', '']])
  const { text, notices } = convertRecipe(r, 'cooklang')
  assert.match(text, /\nHave ready: @self-raising flour\{250%g\}, @salt\.\n\nMix everything\.\n$/)
  assert.ok(notices[0].includes('“self-raising flour” and “salt”'), notices[0])
})

test('Cooklang: a mention never runs into the text after it', () => {
  const r = plainRecipe(['Sift the flour(twice) and add salt2 times.'], [['200', 'g', 'flour', ''], ['', '', 'salt', '']])
  const back = parseCooklang(convertRecipe(r, 'cooklang').text).recipes[0]
  assert.deepEqual(back.ingredientSections.flatMap((s) => s.items.map((i) => i.name)), ['flour', 'salt'])
  assert.equal(back.stepSections[0].steps[0].tokens.filter((t) => t.kind === 'ingredient').length, 2)
  // Nor into a parenthesis, which cooklang-rs reads as its note, braces or not.
  const paren = plainRecipe(['Season with salt(to taste).'], [['', '', 'salt', '']])
  const written = convertRecipe(paren, 'cooklang').text
  assert.match(written, /Season with @salt \(to taste\)\./)
  const step = parseCooklang(written).recipes[0].stepSections[0].steps[0]
  assert.deepEqual(step.tokens.map((t) => (t.kind === 'text' ? t.text : `${t.name}|${t.kind === 'ingredient' ? t.note : ''}`)), ['Season with ', 'salt|', ' (to taste).'])
})

test('file names are safe and unique', () => {
  assert.equal(safeFileName('Mac & Cheese: the "best" / easiest?'), 'Mac & Cheese the best easiest')
  assert.equal(safeFileName('  ...hidden. '), 'hidden')
  assert.equal(safeFileName(''), 'Untitled recipe')
  assert.equal(safeFileName('CON'), 'CON recipe')
  assert.equal(Array.from(safeFileName('é'.repeat(300))).length, 100)
  assert.deepEqual(uniqueNames(['Pancakes', 'pancakes', 'Pancakes', 'Waffles']), ['Pancakes', 'pancakes (2)', 'Pancakes (3)', 'Waffles'])
})

/** Checks a zip the way an unzip tool would: local headers, CRCs and the central directory agree. */
function checkZip(bytes: Uint8Array): { name: string; data: Uint8Array }[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const end = bytes.length - 22
  assert.equal(view.getUint32(end, true), 0x06054b50, 'end of central directory at the end')
  const count = view.getUint16(end + 10, true)
  let p = view.getUint32(end + 16, true)
  assert.equal(p + view.getUint32(end + 12, true), end, 'directory size and offset add up')
  const out: { name: string; data: Uint8Array }[] = []
  for (let i = 0; i < count; i++) {
    assert.equal(view.getUint32(p, true), 0x02014b50)
    const crc = view.getUint32(p + 16, true)
    const size = view.getUint32(p + 24, true)
    const nameLength = view.getUint16(p + 28, true)
    const local = view.getUint32(p + 42, true)
    assert.equal(view.getUint32(local, true), 0x04034b50, 'local header where the directory says')
    assert.equal(view.getUint32(local + 14, true), crc)
    assert.equal(view.getUint16(local + 6, true) & 0x0800, 0x0800, 'UTF-8 names')
    const name = new TextDecoder().decode(bytes.subarray(p + 46, p + 46 + nameLength))
    const start = local + 30 + view.getUint16(local + 26, true)
    const data = bytes.subarray(start, start + size)
    assert.equal(crc32(data), crc, `${name} CRC`)
    out.push({ name, data })
    p += 46 + nameLength
  }
  return out
}

test('zip: entries, CRCs and UTF-8 names read back', async () => {
  const files = [
    { name: 'Crème brûlée.cook', data: new TextEncoder().encode('Burn the @sugar.\n') },
    { name: 'empty.txt', data: new Uint8Array() }
  ]
  const bytes = zip(files, new Date(2026, 0, 2, 3, 4, 6))
  assert.deepEqual(checkZip(bytes).map((f) => [f.name, f.data.length]), [['Crème brûlée.cook', 17], ['empty.txt', 0]])
  const read = await unzip(bytes)
  assert.equal(new TextDecoder().decode(read[0].data), 'Burn the @sugar.\n')
})

test('Save all as Cooklang: one zip, a .cook per recipe, each photo beside its recipe, and the notes', async () => {
  const recipes = await sampleRecipes('recipe-box.paprikarecipes')
  const archive = convertAll(recipes, 'cooklang')
  const entries = checkZip(archive.bytes)
  const names = entries.map((e) => e.name)
  assert.equal(new Set(names.map((n) => n.toLowerCase())).size, names.length, 'unique names')
  const cooks = entries.filter((e) => e.name.endsWith('.cook'))
  assert.equal(cooks.length, recipes.length)
  recipes.forEach((recipe, i) => {
    const entry = cooks[i]
    assert.equal(entry.name, `${safeFileName(recipe.title)}.cook`)
    assert.equal(parseCooklang(new TextDecoder().decode(entry.data)).recipes[0].title, recipe.title)
    const photo = photoOf(recipe)
    const image = entries.find((e) => e.name === `${safeFileName(recipe.title)}${photo?.extension}`)
    assert.equal(!!image, !!photo, `${recipe.title}: photo beside it`)
    if (photo && image) {
      assert.deepEqual([...image.data], [...photo.bytes])
    }
  })
  assert.equal(archive.photos, recipes.filter((r) => photoOf(r)).length)
  assert.ok(archive.photos > 0)
  const notes = entries.find((e) => e.name === NOTES_FILE)
  assert.ok(notes && archive.notices.length, 'notes file when anything did not carry over')
  assert.ok(!archive.notices.some((n) => /photo/i.test(n)), 'photos in the zip need no notice')
})

test('Save all as JSON: photos beside the recipes, small ones also embedded; same titles get unique names', async () => {
  const [tart] = await sampleRecipes('lemon-tart.paprikarecipe')
  const archive = convertAll([tart, tart, { ...tart, image: `data:image/jpeg;base64,${'A'.repeat(EMBED_IMAGE_LIMIT + 4)}` }], 'schema-org')
  const entries = checkZip(archive.bytes)
  assert.deepEqual(entries.map((e) => e.name), [
    'Lemon Tart.recipe.json',
    'Lemon Tart.png',
    'Lemon Tart (2).recipe.json',
    'Lemon Tart (2).png',
    'Lemon Tart (3).recipe.json',
    'Lemon Tart (3).jpg'
  ])
  const json = (i: number) => JSON.parse(new TextDecoder().decode(entries[i].data))
  assert.match(json(0).image, /^data:image\/png;base64,/)
  assert.equal(json(4).image, 'Lemon Tart (3).jpg')
  assert.deepEqual(archive.notices, [])
})

test('Save all as: over the save limit, photos are left out; still over, it says so', async () => {
  const recipes = await sampleRecipes('recipe-box.paprikarecipes')
  const full = convertAll(recipes, 'cooklang')
  const smaller = convertAll(recipes, 'cooklang', { limit: full.bytes.length - 1 })
  assert.ok(smaller.photosDropped)
  assert.equal(smaller.photos, 0)
  assert.match(smaller.notices[0], /^Photos left out/)
  assert.ok(checkZip(smaller.bytes).every((e) => !/\.(jpg|png|webp)$/.test(e.name)))
  assert.throws(() => convertAll(recipes, 'cooklang', { limit: 1000 }), /over the 1 MB Orca can save at once/)
})

test('Convert to Cooklang: Paprika-style unit spellings become units, never part of the name', () => {
  const lines = [
    '2 Tbsp olive oil', '1 C milk', '250 mL milk', '1 L stock', '1 T sugar', '1 t salt', '1 c. buttermilk', '2# potatoes',
    '5 cl vodka', '2 dl cream', '2 heaped tbsp cocoa', '1 knob of ginger', '1 smidgen cayenne', '1 envelope gelatin', '1 TBSP honey'
  ]
  const json = JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'Recipe',
    name: 'Units',
    recipeIngredient: lines,
    recipeInstructions: [{ '@type': 'HowToStep', text: 'Mix.' }]
  })
  const { text } = convertRecipe(parseSchemaOrg(json).recipes[0], 'cooklang')
  for (const mark of [
    '@olive oil{2%Tbsp}', '@milk{1%C}', '@milk{250%mL}', '@stock{1%L}', '@sugar{1%T}', '@salt{1%t}', '@buttermilk{1%c.}', '@potatoes{2%#}',
    '@vodka{5%cl}', '@cream{2%dl}', '@cocoa{2%heaped tbsp}', '@ginger{1%knob}', '@cayenne{1%smidgen}', '@gelatin{1%envelope}', '@honey{1%TBSP}'
  ]) {
    assert.ok(text.includes(mark), `${mark} in\n${text}`)
  }
  assert.ok(!/@(?:Tbsp|C|mL|L) /.test(text), text)
})
