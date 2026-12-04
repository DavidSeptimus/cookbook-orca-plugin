import { assert, test } from 'orca/testing'
import { DENSITIES, densityFor, metricFootnote } from '../src/density'
import { parseIngredientLine } from '../src/ingredient-line'
import { ingredientView, weighedNames } from '../src/ingredient-view'
import { printBody } from '../src/print'
import { parseCooklang } from '../src/formats/cooklang'
import { withMeasures } from '../src/unit-table'
import type { UnitMode } from '../src/units'

const line = (text: string, factor: number, mode: UnitMode) => {
  const { amount, name, note } = ingredientView({ ...parseIngredientLine(text), fixed: false }, factor, mode)
  return [amount.text, name].filter(Boolean).join(' ') + (note ? `, ${note}` : '')
}

test('Metric weighs cups of baking staples, with the cups beside them', () => {
  // [line, factor, Metric]
  const cases: [string, number, string][] = [
    ['2 cups all-purpose flour', 1, '240 g (2 cups) all-purpose flour'],
    ['2 cups all-purpose flour', 0.5, '120 g (1 cup) all-purpose flour'],
    ['1 cup sugar', 1, '200 g (1 cup) sugar'],
    ['1 cup packed brown sugar', 1, '210 g (1 cup) packed brown sugar'],
    ['1 cup (2 sticks) butter, softened', 1, '225 g (1 cup, 2 sticks) butter, softened'],
    ['2 sticks butter', 1, '225 g (2 sticks) butter'],
    ['1/2 cup unsweetened cocoa powder', 1, '42 g (½ cup) unsweetened cocoa powder'],
    ['3 cups rolled oats', 1, '270 g (3 cups) rolled oats'],
    ['1 cup long-grain white rice', 1, '200 g (1 cup) long-grain white rice'],
    ['1/4 cup honey', 1, '84 g (¼ cup) honey'],
    ['1 cup plus 2 tbsp flour', 1, '135 g (1 cup plus 2 tbsp) flour'],
    ['2-3 cups flour', 1, '240–360 g (2–3 cups) flour'],
    ['1 cup chocolate chips', 1, '170 g (1 cup) chocolate chips'],
    ['1 cup peanut butter', 1, '270 g (1 cup) peanut butter'],
    ['1 cup self-raising flour', 1, '115 g (1 cup) self-raising flour']
  ]
  for (const [text, factor, want] of cases) {
    assert.equal(line(text, factor, 'metric'), want, `${text} ${factor}×`)
  }
})

test('weights are Metric only, never for spoons, and the author’s own weight wins', () => {
  assert.equal(line('2 cups all-purpose flour', 1, 'us'), '2 cups all-purpose flour')
  assert.equal(line('2 cups all-purpose flour', 2, 'orig'), '4 cups all-purpose flour')
  assert.equal(line('2 tbsp flour', 1, 'metric'), '2 tbsp flour', 'spoons stay spoons')
  assert.equal(line('1 cup (120 g) flour', 1, 'metric'), '120 g flour', 'the author’s grams')
  assert.equal(line('1 cup chopped walnuts (4 oz)', 1, 'metric'), '240 ml (115 g) chopped walnuts', 'the author’s ounces, converted')
  // Not weighed: liquids, sifted flour, cooked rice, steel-cut oats, oat milk.
  assert.equal(line('1 cup milk', 1, 'metric'), '240 ml milk')
  assert.equal(line('2 cups flour, sifted', 1, 'metric'), '475 ml flour, sifted')
  assert.equal(line('2 cups cooked rice', 1, 'metric'), '475 ml cooked rice')
  assert.equal(line('1 cup steel-cut oats', 1, 'metric'), '240 ml steel-cut oats')
  assert.equal(line('1 cup oat milk', 1, 'metric'), '240 ml oat milk')
  assert.equal(line('1 cup buttermilk', 1, 'metric'), '240 ml buttermilk')
  // A 250 ml cup weighs in proportion.
  assert.equal(withMeasures({ region: 'au' }, () => line('1 cup flour', 1, 'metric')), '125 g (1 cup) flour')
})

test('the density table: about 30 staples, each matched to the right row', () => {
  assert.ok(DENSITIES.length >= 30, `${DENSITIES.length} rows`)
  const cases: [string, number | null][] = [
    ['flour', 120], ['all-purpose flour', 120], ['plain flour', 120], ['bread flour', 120], ['strong white flour', 120],
    ['cake flour', 120], ['whole wheat flour', 113], ['almond flour', 96], ['rye flour', 106], ['cornmeal', 138], ['cornstarch', 112],
    ['sugar', 198], ['granulated sugar', 198], ['light brown sugar', 213], ['powdered sugar', 113], ['icing sugar', 113], ['caster sugar', 190],
    ['butter', 227], ['unsalted butter', 227], ['peanut butter', 270], ['buttermilk', null], ['cocoa powder', 84], ['cocoa butter', null],
    ['old-fashioned oats', 89], ['steel-cut oats', null], ['basmati rice', 198], ['rice vinegar', null], ['honey', 336], ['maple syrup', 312],
    ['molasses', 340], ['chocolate chips', 170], ['walnuts', 113], ['walnut halves', 128], ['pecans', 114], ['sliced almonds', 86],
    ['raisins', 149], ['shredded coconut', 85], ['grated parmesan', 100], ['shredded cheddar cheese', 113], ['panko', 50], ['dried breadcrumbs', 112],
    ['milk', null], ['olive oil', null], ['eggs', null]
  ]
  for (const [name, g] of cases) {
    assert.equal(densityFor(name)?.gPerCup ?? null, g, name)
  }
})

test('the Metric note names what was weighed and says the weights are estimates', () => {
  // Nothing weighed: no claim that dry goods are never weighed.
  assert.equal(metricFootnote([]), 'Metric keeps teaspoons and tablespoons and shows cups in ml.')
  assert.equal(
    metricFootnote(['Flour', 'sugar', 'butter', 'flour']),
    'Metric keeps teaspoons and tablespoons and shows cups in ml, except the flour, sugar and butter, shown as estimated grams beside the amount as written.'
  )
  assert.equal(metricFootnote(['flour']), 'Metric keeps teaspoons and tablespoons and shows cups in ml, except the flour, shown as estimated grams beside the amount as written.')
  const items = (lines: string[]) => lines.map((l) => ({ ...parseIngredientLine(l), fixed: false }))
  assert.deepEqual(weighedNames(items(['2 cups flour', '1 cup milk', '1 tsp salt', '1 cup sugar', '2 sticks butter']), 1), ['flour', 'sugar', 'butter'])
  // Only what the list shows in estimated grams: the author's own weight, spoons, sifted flour and liquids aren't.
  assert.deepEqual(weighedNames(items(['1 cup (200 g) sugar', '2 tbsp flour', '1 cup sifted flour', '1 cup milk', '120 g flour']), 1), [])
  // A weighed staple in the list always comes with its name in the note, and nothing else does.
  for (const l of ['2 cups flour', '1 cup (2 sticks) butter', '1 cup (200 g) sugar', '3/4 cup sugar', '1 cup milk', '1 cup walnuts (4 oz)']) {
    const shown = line(l, 1, 'metric')
    assert.equal(weighedNames(items([l]), 1).length > 0, / g \(/.test(shown), `${l} → ${shown}`)
  }
  const r = parseCooklang('Mix @flour{2%cups}, @sugar{1%cup} and @milk{1%cup}.').recipes[0]
  const html = printBody(r, { factor: 1, units: 'metric' })
  assert.match(html, /240 g \(2 cups\)/)
  assert.match(html, /except the flour and sugar, shown as estimated grams/)
  assert.ok(!printBody(r, { factor: 1, units: 'orig' }).includes(' g ('), 'never As written')
  const none = printBody(parseCooklang('Mix @milk{1%cup} and @salt{1%tsp}.').recipes[0], { factor: 1, units: 'metric' })
  assert.match(none, /shows cups in ml\.</)
  assert.ok(!/grams/.test(none), none)
})
