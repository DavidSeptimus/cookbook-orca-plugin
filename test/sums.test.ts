import { assert, test } from 'orca/testing'
import { parseCooklang } from '../src/formats/cooklang'
import type { Ingredient } from '../src/model'
import { amountsText, ingredientAmount } from '../src/sums'
import { amountText, type UnitMode } from '../src/units'

/** The ingredient list's row for `name` in a recipe whose steps mention it in `mentions`. */
function row(mentions: string[], name = 'flour'): Ingredient {
  const text = mentions.map((m, i) => `Step ${i + 1} adds @${name}{${m}}.`).join('\n\n')
  const item = parseCooklang(text).recipes[0].ingredientSections[0].items.find((i) => i.name === name)
  assert.ok(item, `${name} is listed`)
  return item as Ingredient
}

const shown = (mentions: string[], factor = 1, mode: UnitMode = 'orig') => ingredientAmount(row(mentions), factor, mode).text

test('the same unit in different spellings adds up and scales', () => {
  const flour = row(['1%cup', '2%cups'])
  assert.equal(flour.quantity, '3')
  assert.equal(flour.unit, 'cups')
  assert.equal(ingredientAmount(flour, 1, 'orig').text, '3 cups')
  assert.equal(ingredientAmount(flour, 2, 'orig').text, '6 cups')
  assert.equal(ingredientAmount(flour, 0.5, 'orig').text, '1½ cups')
  assert.equal(ingredientAmount(flour, 1, 'metric').text, '700 ml')
  assert.equal(shown(['1%tablespoon', '2%tablespoons']), '3 tablespoons', 'the spelling of the part whose number agrees')
  assert.equal(shown(['1%clove', '2%cloves']), '3 cloves', 'count units add up too')
})

test('different units of one system add up in the handiest measure', () => {
  assert.equal(shown(['1/2%cup', '4%tbsp']), '¾ cup')
  assert.equal(shown(['2%tbsp', '1%tsp']), '2⅓ tbsp')
  assert.equal(shown(['2%tbsp', '1%tbsp']), '3 tbsp', 'same unit keeps the author’s unit')
  assert.equal(shown(['1%lb', '4%oz']), '1¼ lb')
  assert.equal(shown(['500%g', '1%kg']), '1.5 kg')
  assert.equal(shown(['1/2%cup', '4%tbsp'], 2), '1½ cups')
  assert.equal(shown(['1/2%cup', '4%tbsp'], 1, 'metric'), '175 ml')
})

test('amounts that can’t add up scale and convert each part', () => {
  const flour = row(['100%g', '1/2%cup'])
  assert.equal(flour.quantity, '100 g + ½ cup')
  assert.equal(flour.unit, '')
  assert.equal(flour.quantityEditable, false)
  assert.equal(ingredientAmount(flour, 1, 'orig').text, '100 g + ½ cup')
  assert.equal(ingredientAmount(flour, 2, 'orig').text, '200 g + 1 cup')
  assert.equal(ingredientAmount(flour, 1, 'metric').text, '100 g + 120 ml')
  assert.equal(ingredientAmount(flour, 1, 'us').text, `${amountText('100', 'g', 1, 'us')} + ½ cup`, 'each part as it would show alone')
})

test('one dimension in two systems stays apart as written and adds up in US or Metric', () => {
  assert.equal(shown(['100%g', '4%oz']), '100 g + 4 oz')
  assert.equal(shown(['100%g', '4%oz'], 2), '200 g + 8 oz')
  assert.equal(shown(['100%g', '4%oz'], 1, 'metric'), '210 g')
  assert.equal(shown(['100%g', '4%oz'], 1, 'us'), amountText(String(100 + 4 * 28.3495), 'g', 1, 'us'), 'the sum as one amount')
})

test('locked amounts add up apart from the ones that scale', () => {
  const salt = row(['=1%tsp', '1%tsp'], 'salt')
  assert.equal(ingredientAmount(salt, 1, 'orig').text, '1 tsp + 1 tsp')
  assert.equal(ingredientAmount(salt, 2, 'orig').text, '1 tsp + 2 tsp')
  const locked = row(['=1%tsp', '=2%tsp'], 'salt')
  assert.equal(locked.fixed, true)
  assert.equal(ingredientAmount(locked, 2, 'orig').text, '3 tsp')
})

test('text amounts, ranges and counts', () => {
  assert.equal(amountsText([{ quantity: 'a pinch', unit: '', fixed: false }, { quantity: '1', unit: 'tsp', fixed: false }], 2, 'orig'), 'a pinch + 2 tsp')
  assert.equal(shown(['1-2%cups', '1%cup']), '2–3 cups')
  const eggs = row(['1', '2'], 'eggs')
  assert.equal(eggs.quantity, '3')
  assert.equal(ingredientAmount(eggs, 2, 'orig').text, '6')
  assert.deepEqual(ingredientAmount(eggs, 1 / 2, 'orig'), { text: '1½', count: [1.5] }, 'counts go in halves')
})

test('the steps keep their own amounts', () => {
  const r = parseCooklang('Mix @flour{1%cup}.\n\nAdd @flour{2%cups}.').recipes[0]
  const mentions = r.stepSections[0].steps.flatMap((s) => s.tokens.filter((t) => t.kind === 'ingredient'))
  assert.deepEqual(mentions.map((t) => (t.kind === 'ingredient' ? [t.quantity, t.unit] : [])), [['1', 'cup'], ['2', 'cups']])
})

test('one mention is shown as written', () => {
  const flour = row(['1/2%cup'])
  assert.equal(flour.parts, undefined)
  assert.equal(ingredientAmount(flour, 1, 'orig').text, '½ cup')
})
