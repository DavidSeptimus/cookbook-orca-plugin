import { assert, test } from 'orca/testing'
import { convertRecipe } from '../src/convert'
import { parseCooklang } from '../src/formats/cooklang'
import { parseSchemaOrg } from '../src/formats/schema-org'
import { parseIngredientLine } from '../src/ingredient-line'
import { ingredientView } from '../src/ingredient-view'
import { emptyRecipe } from '../src/model'
import { printBody } from '../src/print'
import { regionHint, regionNote, usesRegionalUnits } from '../src/region'
import { isLiquid, withMeasures, type Region } from '../src/unit-table'
import { amountText, convertText, type UnitMode } from '../src/units'

test('regional measures: each region reads cups, tablespoons and pints in its own sizes', () => {
  // [region, quantity, unit, factor, mode, shown]
  const cases: [Region, string, string, number, UnitMode, string][] = [
    ['us', '1', 'cup', 1, 'metric', '240 ml'],
    ['uk', '1', 'cup', 1, 'metric', '250 ml'],
    ['au', '1', 'cup', 1, 'metric', '250 ml'],
    ['nz', '1', 'cup', 1, 'metric', '250 ml'],
    ['au', '1', 'cup', 1, 'us', '1 cup + 1 tbsp'],
    ['us', '1', 'cup', 1, 'us', '1 cup'],
    ['us', '1', 'pint', 1, 'metric', '475 ml'],
    ['uk', '1', 'pint', 1, 'metric', '575 ml'],
    ['uk', '½', 'pint', 1, 'metric', '280 ml'],
    ['uk', '1', 'pint', 1, 'us', '2½ cups'],
    ['uk', '10', 'fl oz', 1, 'metric', '280 ml'],
    ['us', '10', 'fl oz', 1, 'metric', '300 ml'],
    ['au', '1', 'tbsp', 1, 'us', '4 tsp'],
    ['au', '1', 'tbsp', 1, 'metric', '1 tbsp'],
    ['au', '1', 'tbsp', 0.5, 'orig', '2 tsp'],
    ['us', '1', 'tbsp', 0.5, 'orig', '1½ tsp'],
    ['uk', '1', 'tbsp', 1, 'us', '1 tbsp'],
    ['au', '1', 'cup', 1 / 3, 'orig', '⅓ cup'],
    ['au', '1', 'tbsp', 3, 'orig', '3 tbsp']
  ]
  for (const [region, q, u, f, mode, want] of cases) {
    assert.equal(withMeasures({ region }, () => amountText(q, u, f, mode)), want, `${region}: ${q} ${u} ${f}× ${mode}`)
  }
  assert.equal(amountText('1', 'cup', 1, 'metric'), '240 ml', 'US outside withMeasures')
})

test('imperial units named as such convert whatever the region', () => {
  const cases: [string, string, number, UnitMode, string][] = [
    ['1', 'UK pint', 1, 'metric', '575 ml'],
    ['1', 'imperial pint', 1, 'us', '2½ cups'],
    ['1', 'imp. pint', 1, 'metric', '575 ml'],
    ['2', 'UK pints', 0.5, 'orig', '1 UK pint'],
    ['5', 'imperial fl oz', 1, 'metric', '140 ml'],
    ['1', 'imperial gallon', 1, 'metric', '4.5 L']
  ]
  for (const [q, u, f, mode, want] of cases) {
    assert.equal(amountText(q, u, f, mode), want, `${q} ${u} ${f}× ${mode}`)
  }
  assert.equal(parseIngredientLine('1 UK pint milk').unit, 'UK pint')
})

test('bare oz on a liquid is a fluid ounce; on anything else a weight', () => {
  const cases: [string, number, UnitMode, string][] = [
    ['12 oz beer', 1, 'metric', '350 ml beer'],
    ['16 oz chicken broth', 1, 'metric', '475 ml chicken broth'],
    ['4 oz heavy cream', 1, 'metric', '120 ml heavy cream'],
    ['12 oz beer', 2, 'orig', '24 oz beer'],
    ['8 oz cream cheese', 1, 'metric', '225 g cream cheese'],
    ['14 oz sweetened condensed milk', 1, 'metric', '400 g sweetened condensed milk'],
    ['8 oz butter', 1, 'metric', '225 g butter'],
    ['8 oz chocolate', 1, 'metric', '225 g chocolate']
  ]
  for (const [line, f, mode, want] of cases) {
    const { amount, name } = ingredientView({ ...parseIngredientLine(line), fixed: false }, f, mode)
    assert.equal(`${amount.text} ${name}`, want, `${line} ${f}× ${mode}`)
  }
  assert.equal(convertText('Add 12 oz beer and 8 oz cheese.', 'metric'), 'Add 350 ml beer and 225 g cheese.')
  assert.equal(convertText('Add 12 oz of cold beer.', 'metric'), 'Add 350 ml of cold beer.')
  for (const name of ['water', 'whole milk', 'olive oil', 'dry white wine', 'apple cider vinegar', 'coconut milk']) {
    assert.ok(isLiquid(name), name)
  }
  for (const name of ['cream cheese', 'sour cream', 'butter', 'milk chocolate', 'dried milk powder', 'flour']) {
    assert.ok(!isLiquid(name), name)
  }
})

test('the region hint: the recipe’s locale, then its source site, else US assumed', () => {
  const r = (locale: string, sourceUrl = '') => regionHint({ locale, sourceUrl })
  assert.deepEqual(r('en_GB'), { region: 'uk', from: 'locale', detail: 'en_GB' })
  assert.deepEqual(r('en-AU'), { region: 'au', from: 'locale', detail: 'en-AU' })
  assert.deepEqual(r('en-nz'), { region: 'nz', from: 'locale', detail: 'en-nz' })
  assert.deepEqual(r('en-IE'), { region: 'uk', from: 'locale', detail: 'en-IE' })
  assert.deepEqual(r('en-US', 'https://www.bbc.co.uk/food/x'), { region: 'us', from: 'locale', detail: 'en-US' }, 'the locale wins')
  assert.deepEqual(r('en-CA'), { region: 'us', from: 'locale', detail: 'en-CA' })
  assert.deepEqual(r('', 'https://www.bbc.co.uk/food/recipes/x'), { region: 'uk', from: 'site', detail: 'bbc.co.uk' })
  assert.deepEqual(r('', 'https://www.bbcgoodfood.com/recipes/x'), { region: 'uk', from: 'site', detail: 'bbcgoodfood.com' })
  assert.deepEqual(r('', 'https://www.taste.com.au/recipes/x'), { region: 'au', from: 'site', detail: 'taste.com.au' })
  assert.deepEqual(r('en', 'https://example.co.nz/x'), { region: 'nz', from: 'site', detail: 'example.co.nz' })
  assert.deepEqual(r('', 'https://www.recipetineats.com/chicken-x/'), { region: 'au', from: 'site', detail: 'recipetineats.com' }, 'Australian on .com')
  assert.deepEqual(r('', 'https://realfood.tesco.com/recipes/x'), { region: 'uk', from: 'site', detail: 'realfood.tesco.com' })
  assert.deepEqual(r('', 'https://www.deliaonline.com/recipes/x'), { region: 'uk', from: 'site', detail: 'deliaonline.com' })
  assert.deepEqual(r('', 'https://www.annabel-langbein.com/recipes/x'), { region: 'nz', from: 'site', detail: 'annabel-langbein.com' })
  assert.deepEqual(r('', 'https://notrecipetineats.com/x'), { region: 'us', from: 'assumed', detail: '' }, 'a whole name, not a suffix')
  assert.deepEqual(r('en-US', 'https://www.recipetineats.com/x'), { region: 'us', from: 'locale', detail: 'en-US' }, 'the locale still wins')
  assert.deepEqual(r('', 'https://www.seriouseats.com/x'), { region: 'us', from: 'assumed', detail: '' })
  assert.deepEqual(r('fr', ''), { region: 'us', from: 'assumed', detail: '' })
})

test('the Measures when a recipe doesn’t say setting: only when neither locale nor site says, US as before', () => {
  const none = { locale: '', sourceUrl: '' }
  assert.deepEqual(regionHint(none, 'us'), { region: 'us', from: 'assumed', detail: '' }, 'US, the default, reads as before')
  assert.deepEqual(regionHint(none), regionHint(none, 'us'))
  for (const region of ['uk', 'au', 'nz'] as const) {
    assert.deepEqual(regionHint(none, region), { region, from: 'setting', detail: '' })
    assert.deepEqual(regionHint({ locale: 'fr', sourceUrl: 'https://www.seriouseats.com/x' }, region), { region, from: 'setting', detail: '' }, 'a locale without a country and an unknown site say nothing')
    assert.deepEqual(regionHint({ locale: 'en-US', sourceUrl: '' }, region), { region: 'us', from: 'locale', detail: 'en-US' }, 'the locale wins')
    assert.deepEqual(regionHint({ locale: '', sourceUrl: 'https://www.bbc.co.uk/food' }, region), { region: 'uk', from: 'site', detail: 'bbc.co.uk' }, 'the site wins')
  }
  assert.equal(regionNote('au', regionHint(none, 'au')), 'Measures: Australian, 250 ml cups, 20 ml tablespoons and imperial pints (568 ml), from your settings: the recipe doesn’t say whose measures it uses.')
  assert.equal(regionNote('us', regionHint(none, 'au')), 'Measures: US, US cups (237 ml), tablespoons (15 ml) and pints (473 ml), as chosen.', 'a Measures picked in the tab')
  // The setting's region converts like any other: 1 Australian tablespoon is 4 US teaspoons.
  const r = parseCooklang('Add @butter{1%tbsp}.\n').recipes[0]
  const item = r.ingredientSections[0].items[0]
  assert.equal(withMeasures({ region: regionHint(r, 'au').region }, () => ingredientView(item, 1, 'us').amount.text), '4 tsp')
})

test('the Measures note says whose measures and why', () => {
  const assumed = regionHint({ locale: '', sourceUrl: '' })
  assert.equal(regionNote('us', assumed), 'Measures: US, US cups (237 ml), tablespoons (15 ml) and pints (473 ml), assumed: the recipe doesn’t say whose measures it uses.')
  assert.equal(regionNote('au', regionHint({ locale: 'en_AU', sourceUrl: '' })), 'Measures: Australian, 250 ml cups, 20 ml tablespoons and imperial pints (568 ml), from the recipe’s locale (en_AU).')
  assert.equal(regionNote('uk', regionHint({ locale: '', sourceUrl: 'https://www.bbc.co.uk/food' })), 'Measures: UK, 250 ml cups, 15 ml tablespoons and imperial pints (568 ml), from the source site (bbc.co.uk).')
  assert.equal(regionNote('uk', assumed), 'Measures: UK, 250 ml cups, 15 ml tablespoons and imperial pints (568 ml), as chosen.')
  assert.ok(usesRegionalUnits('2 cups flour'))
  assert.ok(usesRegionalUnits('1 pint milk'))
  assert.ok(usesRegionalUnits('2 T butter'))
  assert.ok(!usesRegionalUnits('200 g flour\n1 tsp salt'))
  assert.ok(!usesRegionalUnits('Cut into cups of lettuce'))
})

test('the locale is read from Cooklang `locale` and schema.org `inLanguage`, and kept by Convert', () => {
  const cook = parseCooklang('---\ntitle: Scones\nlocale: en_GB\n---\n\nRub @butter{50%g} into @flour{1%cup}.').recipes[0]
  assert.equal(cook.locale, 'en_GB')
  const json = parseSchemaOrg(JSON.stringify({ '@context': 'https://schema.org', '@type': 'Recipe', name: 'Pav', inLanguage: 'en-AU' })).recipes[0]
  assert.equal(json.locale, 'en-AU')
  const object = parseSchemaOrg(JSON.stringify({ '@type': 'Recipe', name: 'Pav', inLanguage: { '@type': 'Language', name: 'English', alternateName: 'en-NZ' } })).recipes[0]
  assert.equal(object.locale, 'en-NZ')
  assert.match(convertRecipe(cook, 'schema-org').text, /"inLanguage": "en_GB"/)
  assert.match(convertRecipe(json, 'cooklang').text, /\nlocale: en-AU\n/)
  assert.ok(!convertRecipe({ ...emptyRecipe(), title: 'Tea' }, 'cooklang').text.includes('locale'))
})

test('print reads measures in the recipe’s region and prints the note', () => {
  const r = { ...parseCooklang('---\ntitle: Pav\nlocale: en_AU\n---\n\nWhisk @milk{1%cup} and @cornflour{1%tbsp}.').recipes[0] }
  const html = printBody(r, { factor: 1, units: 'metric', region: 'au', measuresNote: regionNote('au', regionHint(r)) })
  assert.match(html, /250 ml/)
  assert.match(html, /from the recipe’s locale \(en_AU\)/)
  assert.match(printBody(r, { factor: 1, units: 'metric' }), /240 ml/, 'US without a region')
})
