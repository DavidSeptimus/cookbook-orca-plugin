// Ported from the plugin's test/units.test.ts (steps 1, 2, 3, 5 and 6), test/regions.test.ts
// (step 7) and test/density.test.ts (step 9): the cases that apply to a chat card built from free-text
// Paprika lines. Cooklang, schema.org, Convert and print cases are left out; the card has none of those.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { RC, renderLine as line } from './rc.mjs'

const amountText = (q, u, f, mode) => RC.amountText(q, u, f, mode)
const { convertText, hasConvertible } = RC
/** Amount and name only, as the plugin's tests join them. */
const amountName = (text, f, mode) => {
  const { amount, name } = RC.ingredientView(RC.parseIngredientLine(text), f, mode)
  return `${amount.text} ${name}`
}

// ---------------------------------------------------------------- step 1: bounded rounding

test('scaled metric amounts pick g or kg, ml or L, by size, rounded within 2.5%', () => {
  assert.equal(amountText('1', 'kg', 0.25, 'orig'), '250 g')
  assert.equal(amountText('1', 'kg', 0.75, 'orig'), '750 g')
  assert.equal(amountText('1', 'kg', 1 / 3, 'orig'), '325 g')
  assert.equal(amountText('1.5', 'kg', 0.5, 'orig'), '750 g')
  assert.equal(amountText('2', 'litres', 1 / 3, 'orig'), '650 ml')
  assert.equal(amountText('500', 'g', 1 / 3, 'orig'), '170 g')
  assert.equal(amountText('250', 'ml', 1 / 3, 'orig'), '85 ml')
  assert.equal(amountText('1', 'g', 1 / 3, 'orig'), '0.34 g', 'small amounts keep their decimals, never 0')
  assert.equal(amountText('1250', 'g', 3, 'orig'), '3.8 kg')
  assert.equal(amountText('1', 'cup', 1, 'metric'), '240 ml')
  assert.equal(amountText('8', 'oz', 1, 'metric'), '225 g')
  assert.equal(amountText('2', 'oz', 1, 'metric'), '56 g', 'no 57.5 g')
  assert.equal(amountText('3', 'lb', 1, 'metric'), '1.35 kg')
  assert.equal(amountText('115', 'g', 2, 'orig'), '230 g', 'two significant figures stay')
})

test('rounding is bounded: within 5%, else two measures', () => {
  assert.equal(amountText('2 1/4', 'cups', 0.25, 'orig'), '½ cup + 1 tbsp', 'not ½ cup, 11% short')
  assert.equal(amountText('3', 'tbsp', 3, 'orig'), '½ cup + 1 tbsp', 'not ⅝ cup, 11% over')
  assert.equal(amountText('3/4', 'cup', 0.75, 'orig'), '½ cup + 1 tbsp')
  assert.equal(amountText('1 3/4', 'tsp', 0.25, 'orig'), 'scant ½ tsp', 'a scant measure is a tenth short')
  assert.equal(amountText('1/8', 'tsp', 1.5, 'orig'), '⅛ tsp + a pinch')
  assert.equal(amountText('1/3', 'tsp', 0.5, 'orig'), '⅙ tsp')
  assert.equal(amountText('1', 'tbsp', 2 / 3, 'orig'), '2 tsp', 'the handiest measure still wins when it is exact')
  assert.equal(amountText('1', 'quart', 1 / 3, 'orig'), '⅓ quart', 'a pint, quart or gallon keeps its unit while a fraction fits')
  assert.equal(amountText('1', 'quart', 1 / 8, 'orig'), '½ cup')
})

test('a range takes one unit for both ends', () => {
  assert.equal(amountText('2-3', 'tbsp', 3, 'orig'), '6–9 tbsp', 'not ⅜–⅝ cup')
  assert.equal(amountText('3-4', 'lb', 0.25, 'orig'), '¾–1 lb')
  assert.equal(amountText('10-12', 'oz', 2, 'orig'), '20–24 oz', 'ounces as written stay ounces up to 2 lb')
  assert.equal(amountText('12', 'oz', 3, 'orig'), '2¼ lb')
})

test('pounds and ounces: ounces below a pound, pounds and ounces when no fraction fits', () => {
  assert.equal(amountText('1 1/2', 'lb', 0.25, 'orig'), '6 oz', 'not ⅜ lb')
  assert.equal(amountText('500', 'g', 1, 'us'), '1 lb 2 oz', 'not 1⅛ lb')
  assert.equal(amountText('1', 'kg', 1, 'us'), '2¼ lb')
  assert.equal(amountText('400', 'g', 1, 'us'), '14 oz')
  assert.equal(amountText('1', 'lb', 1.25, 'orig'), '1¼ lb')
  assert.equal(amountText('1', 'oz', 0.25, 'orig'), '¼ oz')
  assert.equal(amountText('1.5', 'oz', 0.25, 'orig'), '⅜ oz', 'never 0 oz')
  assert.equal(amountText('16', 'oz', 1, 'orig'), '16 oz')
  assert.equal(amountText('4', 'lbs', 1.5, 'orig'), '6 lbs', 'the author’s word stays')
})

test('units follow the number as shown', () => {
  assert.equal(amountText('240', 'ml', 1, 'us'), '1 cup', 'not 1 cups')
  assert.equal(amountText('250', 'ml', 1, 'us'), '1 cup + 1 tbsp', '1 cup is 5.4% short')
  assert.equal(amountText('2', 'lbs', 0.5, 'orig'), '1 lb')
  assert.equal(amountText('1', '(14 oz) can', 2, 'orig'), '2 (14 oz) cans')
  assert.equal(amountText('2', '(14.5 oz) cans', 0.5, 'orig'), '1 (14.5 oz) can')
  assert.equal(amountText('1', 'heaping cup', 2, 'orig'), '2 heaping cups')
  assert.equal(amountText('1', 'heaping cup', 1, 'metric'), 'heaping 240 ml')
  assert.equal(amountText('2', 'heaped tbsp', 2, 'orig'), '4 heaped tbsp', 'no unit hopping under a modifier')
  assert.equal(amountText('1', 'envelope', 2, 'orig'), '2 envelopes')
})

// ---------------------------------------------------------------- step 2: one unit table, numbers, temperatures

test('decimal commas and leading dots are numbers', () => {
  assert.equal(amountText('1,5', 'kg', 0.5, 'orig'), '750 g')
  assert.equal(amountText('1,5', 'kg', 3, 'orig'), '4,5 kg', 'the comma stays on output')
  assert.equal(amountText('1,5', 'kg', 1, 'us'), '3⅓ lb')
  assert.equal(amountText('1,500', 'g', 2, 'orig'), '3 kg', 'a comma before three digits groups thousands')
  assert.equal(convertText('Add 1,5 kg potatoes', 'us'), 'Add 3⅓ lb potatoes')
  assert.equal(amountText('.5', 'cup', 2, 'orig'), '1 cup')
  assert.equal(amountText('.5', 'cup', 1, 'metric'), '120 ml')
  assert.equal(convertText('Add .5 cup milk', 'metric'), 'Add 120 ml milk')
  assert.equal(RC.ingredientParts('1,5 kg potatoes', 3, 'orig').lead, '4,5 kg', 'a Paprika line with a decimal comma scales')
})

test('small amounts never vanish', () => {
  assert.equal(amountText('2', 'g', 1, 'us'), '2 g', 'under 14 g stays in grams in US mode')
  assert.equal(amountText('15', 'g', 0.25, 'us'), '3.8 g')
  assert.equal(amountText('1/8', 'tsp', 0.25, 'orig'), 'smidgen')
  assert.equal(amountText('1/4', 'tsp', 0.25, 'orig'), 'pinch')
  assert.equal(amountText('3/8', 'tsp', 0.25, 'orig'), 'scant ⅛ tsp')
  assert.equal(amountText('1/2', 'tsp', 0.25, 'orig'), '⅛ tsp')
  assert.equal(amountText('1/16', 'tsp', 1, 'orig'), '1/16 tsp', 'an unscaled odd fraction stays as written')
  assert.equal(amountText('1/16', 'tsp', 2, 'orig'), '⅛ tsp')
})

test('temperatures: signs, ranges, bare letters and ℉/℃', () => {
  assert.equal(convertText('Freeze at -18°C', 'us'), 'Freeze at 0°F')
  assert.equal(convertText('Chill to 5°C', 'us'), 'Chill to 40°F')
  assert.equal(convertText('Preheat oven to 350 F', 'metric'), 'Preheat oven to 180°C')
  assert.equal(convertText('Preheat oven to 350F.', 'metric'), 'Preheat oven to 180°C.')
  assert.equal(convertText('Heat oven to 180C.', 'us'), 'Heat oven to 350°F.')
  assert.equal(convertText('Heat oven to 180 C and bake', 'us'), 'Heat oven to 350°F and bake')
  assert.equal(convertText('Bake at 350 degrees Fahrenheit', 'metric'), 'Bake at 180°C')
  assert.equal(convertText('Bake at 180℃', 'us'), 'Bake at 350°F')
  assert.equal(convertText('Bake at 350℉', 'metric'), 'Bake at 180°C')
  assert.equal(convertText('Heat to 180-200°C', 'us'), 'Heat to 350–400°F', 'both ends of a range')
  assert.equal(convertText('Add 1 C milk', 'metric'), 'Add 240 ml milk', 'a bare letter under 100 is not a temperature: C is a cup')
  assert.equal(convertText('Heat 2 C milk to 180 C', 'metric'), 'Heat 475 ml milk to 180 C', 'one sentence, both readings')
  assert.ok(hasConvertible('Preheat oven to 350 F'))
  assert.ok(hasConvertible('Add 2 C sugar'), 'C is a cup')
})

test('one unit table: any case but T/t, SI prefixes, count units and modifiers', () => {
  const parse = (l) => { const p = RC.parseIngredientLine(l); return [p.quantity, p.unit, p.name].join('|') }
  assert.equal(parse('2 Tbsp olive oil'), '2|Tbsp|olive oil')
  assert.equal(parse('1 TBSP honey'), '1|TBSP|honey')
  assert.equal(parse('1 C milk'), '1|C|milk')
  assert.equal(parse('250 mL milk'), '250|mL|milk')
  assert.equal(parse('1 L stock'), '1|L|stock')
  assert.equal(parse('1 T sugar'), '1|T|sugar')
  assert.equal(parse('1 t salt'), '1|t|salt')
  assert.equal(parse('2# potatoes'), '2|#|potatoes')
  assert.equal(parse('2 heaped tbsp cocoa'), '2|heaped tbsp|cocoa')
  assert.equal(parse('1 level tsp salt'), '1|level tsp|salt')
  assert.equal(parse('1 knob of ginger'), '1|knob|ginger')
  assert.equal(parse('1 smidgen cayenne'), '1|smidgen|cayenne')
  assert.equal(parse('1 sheet puff pastry'), '1|sheet|puff pastry')
  assert.equal(parse('2 large eggs'), '2||large eggs', 'a modifier alone is not a unit')
  assert.equal(amountText('1', 'T', 2, 'orig'), '2 tbsp')
  assert.equal(amountText('1', 't', 3, 'orig'), '1 tbsp')
  assert.equal(amountText('1', 'C', 1, 'metric'), '240 ml')
  assert.equal(amountText('1', 'L', 1, 'us'), '4¼ cups')
  assert.equal(amountText('5', 'cl', 2, 'orig'), '100 ml')
  assert.equal(amountText('2', 'dl', 1 / 3, 'orig'), '65 ml')
  assert.equal(amountText('1', 'dsp', 2, 'orig'), '4 tsp', 'a dessertspoon is 10 ml')
  assert.equal(amountText('1', 'kilo', 1, 'us'), '2¼ lb')
  assert.equal(amountText('1', 'mg', 2, 'orig'), '2 mg')
  assert.equal(amountText('1', '#', 2, 'orig'), '2 lb')
  assert.equal(convertText('Boil 3 L water', 'us'), 'Boil 13 cups water')
  assert.equal(convertText('Heat 1,5 l water', 'us'), 'Heat 6½ cups water')
  assert.equal(convertText('Cut 2 in half', 'metric'), 'Cut 2 in half', '“in” in running text is a word')
  assert.equal(amountText('1', 'in', 1, 'metric'), '2.5 cm')
  assert.equal(RC.ingredientParts('2 Tbsp olive oil', 2, 'orig').lead, '¼ cup', 'a Paprika line with Tbsp scales')
  assert.equal(RC.ingredientParts('250 mL milk', 1, 'us').lead, '1 cup + 1 tbsp')
})

test('the Units dropdown shows only when something converts', () => {
  assert.ok(hasConvertible('2 cups flour'))
  assert.ok(hasConvertible('Bake at 180°C'))
  assert.ok(!hasConvertible('2 eggs, 1 tsp salt and 3 cloves garlic'), 'spoons alone never change')
  assert.ok(hasConvertible('100 g feta'))
  assert.ok(hasConvertible('Bake at gas mark 4'), 'gas marks')
  assert.ok(hasConvertible('Cook in a moderate oven'), 'oven words')
  assert.ok(hasConvertible('Grease a 9x13-inch pan.'), 'pans')
})

// ---------------------------------------------------------------- step 3: sizes don't scale, equivalents do

test('yield: the leading count scales, sizes never do, and the noun follows', () => {
  const s = RC.servingsText
  assert.equal(s('4', 1.5, 'orig'), '6')
  assert.equal(s('1 loaf (10 slices)', 2, 'orig'), '2 loaves (20 slices)')
  assert.equal(s('6-8 portions', 0.5, 'orig'), '3–4 portions')
  assert.equal(s('2 cups', 1, 'metric'), '475 ml')
  assert.equal(s('1 9-inch pie', 2, 'orig'), '2 9-inch pies', 'not 2 18-inch pie')
  assert.equal(s('One 9x13 cake', 2, 'orig'), 'Two 9x13 cakes')
  assert.equal(s('24 (2-inch) cookies', 2, 'orig'), '48 (2-inch) cookies')
  assert.equal(s('1 (9-inch) tart', 2, 'orig'), '2 (9-inch) tarts')
  assert.equal(s('2 x 1 lb loaves', 0.5, 'orig'), '1 x 1 lb loaf')
  assert.equal(s('Makes 2 dozen', 2, 'orig'), 'Makes 4 dozen')
  assert.equal(s('Makes about 3 cups', 1 / 3, 'orig'), 'Makes about 1 cup')
  assert.equal(s('Makes 1 quart', 2, 'orig'), 'Makes 2 quarts')
})

test('the author’s equivalents scale with the amount, and conversion shows one of the pair', () => {
  assert.equal(line('1 cup (2 sticks) unsalted butter, softened', 2, 'orig'), '2 cups (4 sticks) unsalted butter, softened')
  assert.equal(line('1 cup (2 sticks) unsalted butter, softened', 1, 'metric'), '225 g (1 cup, 2 sticks) unsalted butter, softened', 'Metric weighs butter')
  assert.equal(line('4 oz (115 g) dark chocolate', 2, 'orig'), '8 oz (230 g) dark chocolate')
  assert.equal(line('4 oz (115 g) dark chocolate', 1, 'metric'), '115 g dark chocolate', 'the author’s grams, not converted ounces')
  assert.equal(line('4 oz (115 g) dark chocolate', 1, 'us'), '4 oz dark chocolate')
  assert.equal(line('2 cups (480 ml) milk', 2, 'metric'), '960 ml milk')
  assert.equal(line('200g/7oz dark chocolate', 1, 'us'), '7 oz dark chocolate')
  assert.equal(line('1 cup chopped walnuts (4 oz)', 2, 'orig'), '2 cups (8 oz) chopped walnuts')
  assert.equal(line('1 packet (7 g) dried yeast', 2, 'orig'), '2 packets (7 g) dried yeast', 'a container’s size is per container and stays')
  assert.equal(line('1 cup water, plus 2 tbsp', 2, 'orig'), '2 cups water, plus ¼ cup')
  assert.equal(line('1 tsp kosher salt (or 1/2 tsp table salt)', 3, 'orig'), '1 tbsp kosher salt, or 1½ tsp table salt')
  assert.equal(line('1 (14 oz) can tomatoes', 2, 'orig'), '2 (14 oz) cans tomatoes', 'a size before the unit is per can and stays')
  assert.equal(convertText('Heat oil to 375°F (190°C)', 'us'), 'Heat oil to 375°F')
  assert.equal(convertText('Heat oil to 375°F (190°C)', 'metric'), 'Heat oil to 190°C')
  assert.equal(convertText('Melt 200g/7oz chocolate', 'us'), 'Melt 7oz chocolate')
  assert.equal(convertText('Heat to 180°C (160°C fan)', 'us'), 'Heat to 350°F (325°F fan)')
})

test('compound amounts are one amount', () => {
  const p = RC.parseIngredientLine('1 lb 2 oz flour')
  assert.deepEqual([p.quantity, p.unit, p.name], ['1 lb 2 oz', '', 'flour'])
  assert.equal(RC.parseIngredientLine('1 cup plus 2 tbsp sugar').quantity, '1 cup plus 2 tbsp')
  assert.equal(amountText('1 lb 2 oz', '', 1, 'orig'), '1 lb 2 oz')
  assert.equal(amountText('1 lb 2 oz', '', 2, 'orig'), '2¼ lb')
  assert.equal(amountText('1 lb 2 oz', '', 1, 'metric'), '500 g')
  assert.equal(amountText('1 cup plus 2 tbsp', '', 2, 'orig'), '2¼ cups')
  assert.equal(amountText('1 kg 200 g', '', 0.5, 'orig'), '600 g')
  assert.equal(convertText('Add 1 lb 2 oz of flour.', 'metric'), 'Add 500 g of flour.')
})

// ---------------------------------------------------------------- step 6: pans, lengths and ovens

test('pans and sizes: every dimension converts, hyphens and separators stay, whole centimetres', () => {
  const cases = [
    ['Grease a 9x13-inch pan.', 'metric', 'Grease a 23x33-cm pan.'],
    ['Grease a 9 x 13 inch pan.', 'metric', 'Grease a 23 x 33 cm pan.'],
    ['Grease a 9x13 in. pan', 'metric', 'Grease a 23x33 cm pan'],
    ['Use a 9x5x3-inch loaf pan', 'metric', 'Use a 23x13x8-cm loaf pan'],
    ['Line a 20 x 30 cm tin', 'us', 'Line an 8 x 12 in tin'],
    ['Use an 8-inch square pan.', 'metric', 'Use a 20-cm square pan.'],
    ['Cut into 2-inch pieces.', 'metric', 'Cut into 5-cm pieces.'],
    ['Roll to ¼-inch thickness.', 'metric', 'Roll to 6-mm thickness.'],
    ['Use a 12-inch skillet', 'metric', 'Use a 30-cm skillet'],
    ['Use a 2-quart saucepan', 'metric', 'Use a 1.9-L saucepan'],
    ['Add a 14-ounce can of tomatoes', 'metric', 'Add a 400-g can of tomatoes'],
    ['Roast a 4-lb chicken', 'metric', 'Roast a 1.8-kg chicken'],
    ['Use an 18-cm tin', 'us', 'Use a 7-inch tin'],
    ['Use a 9x13-inch pan', 'us', 'Use a 9x13-inch pan'],
    ['Line a 23cm springform tin.', 'us', 'Line a 9 in springform tin.']
  ]
  for (const [text, mode, want] of cases) assert.equal(convertText(text, mode), want, text)
})

test('a size before a count unit stays with it, and the count unit follows the number', () => {
  const cases = [
    ['1 14-ounce can coconut milk', 2, 'orig', '2 14-ounce cans coconut milk'],
    ['1 14-ounce can coconut milk', 1, 'metric', '1 420-ml can coconut milk'],
    ['1 14-ounce can tomatoes', 1, 'metric', '1 400-g can tomatoes'],
    ['1 400g tin chopped tomatoes', 2, 'orig', '2 400g tins chopped tomatoes'],
    ['1 400g tin chopped tomatoes', 1, 'us', '1 14 oz tin chopped tomatoes'],
    ['1 28 oz can tomatoes', 3, 'orig', '3 28 oz cans tomatoes'],
    ['1 2-inch piece ginger', 2, 'orig', '2 2-inch pieces ginger'],
    ['1 9-inch pie crust', 2, 'orig', '2 9-inch pie crusts'],
    ['1 9-inch pie crust', 1, 'metric', '1 23-cm pie crust']
  ]
  for (const [text, factor, mode, want] of cases) assert.equal(amountName(text, factor, mode), want, `${text} ${factor}× ${mode}`)
})

test('oven temperatures: °C to the nearest 10, °F to the nearest 25; others to the nearest 5', () => {
  const cases = [
    ['Preheat the oven to 350°F.', 'metric', 'Preheat the oven to 180°C.'],
    ['Bake at 325°F.', 'metric', 'Bake at 160°C.'],
    ['Bake at 375°F.', 'metric', 'Bake at 190°C.'],
    ['Bake at 400°F.', 'metric', 'Bake at 200°C.'],
    ['Bake at 425°F for 20 minutes.', 'metric', 'Bake at 220°C for 20 minutes.'],
    ['Roast at 450°F.', 'metric', 'Roast at 230°C.'],
    ['Heat oven to 180°C (160°C fan), gas mark 4.', 'us', 'Heat oven to 350°F (325°F fan), gas mark 4.'],
    ['Bake at 190°C.', 'us', 'Bake at 375°F.'],
    ['Heat oil to 350°F.', 'metric', 'Heat oil to 175°C.'],
    ['Cook the sugar to 240°F.', 'metric', 'Cook the sugar to 115°C.'],
    ['Chill to 5°C', 'us', 'Chill to 40°F']
  ]
  for (const [text, mode, want] of cases) assert.equal(convertText(text, mode), want, text)
})

test('gas marks and old oven words get the temperature beside them when the text has none', () => {
  const cases = [
    ['Bake at gas mark 4 for 1 hour.', 'metric', 'Bake at gas mark 4 (180°C) for 1 hour.'],
    ['Bake at gas mark 4 for 1 hour.', 'us', 'Bake at gas mark 4 (350°F) for 1 hour.'],
    ['Bake at Gas 6', 'metric', 'Bake at Gas 6 (200°C)'],
    ['Bake at gas mark ½', 'us', 'Bake at gas mark ½ (250°F)'],
    ['Cook in a moderate oven', 'metric', 'Cook in a moderate oven (180°C)'],
    ['Bake in a hot oven for 10 minutes.', 'us', 'Bake in a hot oven (425°F) for 10 minutes.'],
    ['Bake in a very hot oven', 'metric', 'Bake in a very hot oven (240°C)'],
    ['Bake in a slow oven', 'us', 'Bake in a slow oven (300°F)'],
    ['200°C/180°C fan/gas 6', 'us', '400°F/350°F fan/gas 6'],
    ['Bake at gas mark 4', 'orig', 'Bake at gas mark 4']
  ]
  for (const [text, mode, want] of cases) assert.equal(convertText(text, mode), want, `${text} ${mode}`)
  const table = [['¼', 110, 225], ['½', 120, 250], ['1', 140, 275], ['2', 150, 300], ['3', 170, 325], ['4', 180, 350], ['5', 190, 375], ['6', 200, 400], ['7', 220, 425], ['8', 230, 450], ['9', 240, 475], ['10', 260, 500]]
  for (const [mark, c, f] of table) assert.deepEqual(RC.GAS_MARKS[mark], [c, f], `gas mark ${mark}`)
})

// ---------------------------------------------------------------- step 7: regional measures and liquid ounces

test('regional measures: each region reads cups, tablespoons and pints in its own sizes', () => {
  const cases = [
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
    assert.equal(RC.withMeasures({ region }, () => amountText(q, u, f, mode)), want, `${region}: ${q} ${u} ${f}× ${mode}`)
  }
  assert.equal(amountText('1', 'cup', 1, 'metric'), '240 ml', 'US outside withMeasures')
  assert.equal(RC.withMeasures({ region: 'uk' }, () => RC.ingredientParts('1/2 pint double cream', 1, 'metric').lead), '280 ml', 'a UK half pint is 284 ml, not 240')
})

test('imperial units named as such convert whatever the region', () => {
  const cases = [
    ['1', 'UK pint', 1, 'metric', '575 ml'],
    ['1', 'imperial pint', 1, 'us', '2½ cups'],
    ['1', 'imp. pint', 1, 'metric', '575 ml'],
    ['2', 'UK pints', 0.5, 'orig', '1 UK pint'],
    ['5', 'imperial fl oz', 1, 'metric', '140 ml'],
    ['1', 'imperial gallon', 1, 'metric', '4.5 L']
  ]
  for (const [q, u, f, mode, want] of cases) assert.equal(amountText(q, u, f, mode), want, `${q} ${u} ${f}× ${mode}`)
  assert.equal(RC.parseIngredientLine('1 UK pint milk').unit, 'UK pint')
})

test('bare oz on a liquid is a fluid ounce; on anything else a weight', () => {
  const cases = [
    ['12 oz beer', 1, 'metric', '350 ml beer'],
    ['16 oz chicken broth', 1, 'metric', '475 ml chicken broth'],
    ['4 oz heavy cream', 1, 'metric', '120 ml heavy cream'],
    ['12 oz beer', 2, 'orig', '24 oz beer'],
    ['8 oz cream cheese', 1, 'metric', '225 g cream cheese'],
    ['14 oz sweetened condensed milk', 1, 'metric', '400 g sweetened condensed milk'],
    ['8 oz butter', 1, 'metric', '225 g butter'],
    ['8 oz chocolate', 1, 'metric', '225 g chocolate']
  ]
  for (const [text, f, mode, want] of cases) assert.equal(amountName(text, f, mode), want, `${text} ${f}× ${mode}`)
  assert.equal(convertText('Add 12 oz beer and 8 oz cheese.', 'metric'), 'Add 350 ml beer and 225 g cheese.')
  assert.equal(convertText('Add 12 oz of cold beer.', 'metric'), 'Add 350 ml of cold beer.')
  for (const name of ['water', 'whole milk', 'olive oil', 'dry white wine', 'apple cider vinegar', 'coconut milk']) assert.ok(RC.isLiquid(name), name)
  for (const name of ['cream cheese', 'sour cream', 'butter', 'milk chocolate', 'dried milk powder', 'flour']) assert.ok(!RC.isLiquid(name), name)
})

test('the region hint: the recipe’s locale, then its source site, else US assumed', () => {
  const r = (locale, sourceUrl = '') => RC.regionHint({ locale, sourceUrl })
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
  assert.deepEqual(r('', 'https://www.seriouseats.com/x'), { region: 'us', from: 'assumed', detail: '' })
  assert.deepEqual(r('fr', ''), { region: 'us', from: 'assumed', detail: '' })
  assert.deepEqual(RC.regionHint({}), { region: 'us', from: 'assumed', detail: '' }, 'a card with neither field')
})

test('the Measures note says whose measures and why', () => {
  const assumed = RC.regionHint({ locale: '', sourceUrl: '' })
  assert.equal(RC.regionNote('us', assumed), 'Measures: US, US cups (237 ml), tablespoons (15 ml) and pints (473 ml), assumed: the recipe doesn’t say whose measures it uses.')
  assert.equal(RC.regionNote('au', RC.regionHint({ locale: 'en_AU', sourceUrl: '' })), 'Measures: Australian, 250 ml cups, 20 ml tablespoons and imperial pints (568 ml), from the recipe’s locale (en_AU).')
  assert.equal(RC.regionNote('uk', RC.regionHint({ locale: '', sourceUrl: 'https://www.bbc.co.uk/food' })), 'Measures: UK, 250 ml cups, 15 ml tablespoons and imperial pints (568 ml), from the source site (bbc.co.uk).')
  assert.equal(RC.regionNote('uk', assumed), 'Measures: UK, 250 ml cups, 15 ml tablespoons and imperial pints (568 ml), as chosen.')
  assert.ok(RC.usesRegionalUnits('2 cups flour'))
  assert.ok(RC.usesRegionalUnits('1 pint milk'))
  assert.ok(RC.usesRegionalUnits('2 T butter'))
  assert.ok(!RC.usesRegionalUnits('200 g flour\n1 tsp salt'))
  assert.ok(!RC.usesRegionalUnits('Cut into cups of lettuce'))
})

// ---------------------------------------------------------------- step 9: grams for baking staples

test('Metric weighs cups of baking staples, with the cups beside them', () => {
  const cases = [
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
  for (const [text, factor, want] of cases) assert.equal(line(text, factor, 'metric'), want, `${text} ${factor}×`)
})

test('weights are Metric only, never for spoons, and the author’s own weight wins', () => {
  assert.equal(line('2 cups all-purpose flour', 1, 'us'), '2 cups all-purpose flour')
  assert.equal(line('2 cups all-purpose flour', 2, 'orig'), '4 cups all-purpose flour')
  assert.equal(line('2 tbsp flour', 1, 'metric'), '2 tbsp flour', 'spoons stay spoons')
  assert.equal(line('1 cup (120 g) flour', 1, 'metric'), '120 g flour', 'the author’s grams')
  assert.equal(line('1 cup chopped walnuts (4 oz)', 1, 'metric'), '240 ml (115 g) chopped walnuts', 'the author’s ounces, converted')
  assert.equal(line('1 cup milk', 1, 'metric'), '240 ml milk')
  assert.equal(line('2 cups flour, sifted', 1, 'metric'), '475 ml flour, sifted')
  assert.equal(line('2 cups cooked rice', 1, 'metric'), '475 ml cooked rice')
  assert.equal(line('1 cup steel-cut oats', 1, 'metric'), '240 ml steel-cut oats')
  assert.equal(line('1 cup oat milk', 1, 'metric'), '240 ml oat milk')
  assert.equal(line('1 cup buttermilk', 1, 'metric'), '240 ml buttermilk')
  assert.equal(RC.withMeasures({ region: 'au' }, () => line('1 cup flour', 1, 'metric')), '125 g (1 cup) flour', 'a 250 ml cup weighs in proportion')
})

test('the density table: about 30 staples, each matched to the right row', () => {
  assert.ok(RC.DENSITIES.length >= 30, `${RC.DENSITIES.length} rows`)
  const cases = [
    ['flour', 120], ['all-purpose flour', 120], ['plain flour', 120], ['bread flour', 120], ['strong white flour', 120],
    ['cake flour', 120], ['whole wheat flour', 113], ['almond flour', 96], ['rye flour', 106], ['cornmeal', 138], ['cornstarch', 112],
    ['sugar', 198], ['granulated sugar', 198], ['light brown sugar', 213], ['powdered sugar', 113], ['icing sugar', 113], ['caster sugar', 190],
    ['butter', 227], ['unsalted butter', 227], ['peanut butter', 270], ['buttermilk', null], ['cocoa powder', 84], ['cocoa butter', null],
    ['old-fashioned oats', 89], ['steel-cut oats', null], ['basmati rice', 198], ['rice vinegar', null], ['honey', 336], ['maple syrup', 312],
    ['molasses', 340], ['chocolate chips', 170], ['walnuts', 113], ['walnut halves', 128], ['pecans', 114], ['sliced almonds', 86],
    ['raisins', 149], ['shredded coconut', 85], ['grated parmesan', 100], ['shredded cheddar cheese', 113], ['panko', 50], ['dried breadcrumbs', 112],
    ['milk', null], ['olive oil', null], ['eggs', null]
  ]
  for (const [name, g] of cases) assert.equal(RC.densityFor(name)?.gPerCup ?? null, g, name)
  assert.ok(RC.DENSITIES.every((d) => d.chart), 'each row names its King Arthur chart row')
})

test('the Metric note names exactly what the list shows in estimated grams', () => {
  // Nothing weighed: no claim that dry goods are never weighed.
  assert.equal(RC.metricFootnote([]), 'Metric keeps teaspoons and tablespoons and shows cups in ml.')
  assert.equal(
    RC.metricFootnote(['Flour', 'sugar', 'butter', 'flour']),
    'Metric keeps teaspoons and tablespoons and shows cups in ml, except the flour, sugar and butter, shown as estimated grams beside the amount as written.'
  )
  assert.equal(RC.metricFootnote(['flour']), 'Metric keeps teaspoons and tablespoons and shows cups in ml, except the flour, shown as estimated grams beside the amount as written.')
  const items = (lines) => lines.map(RC.parseIngredientLine)
  assert.deepEqual(RC.weighedNames(items(['2 cups flour', '1 cup milk', '1 tsp salt', '1 cup sugar', '2 sticks butter']), 1), ['flour', 'sugar', 'butter'])
  // Only what the list shows in estimated grams: the author's own weight, spoons, sifted flour and liquids aren't.
  assert.deepEqual(RC.weighedNames(items(['1 cup (200 g) sugar', '2 tbsp flour', '1 cup sifted flour', '1 cup milk', '120 g flour']), 1), [])
  // A weighed staple in the list always comes with its name in the note, and nothing else does.
  for (const l of ['2 cups flour', '1 cup (2 sticks) butter', '1 cup (200 g) sugar', '3/4 cup sugar', '1 cup milk', '1 cup walnuts (4 oz)']) {
    const shown = line(l, 1, 'metric')
    assert.equal(RC.weighedNames(items([l]), 1).length > 0, / g \(/.test(shown), `${l} → ${shown}`)
  }
})

test('the card’s Metric note adds the King Arthur credit only when it shows estimated grams (card addition)', () => {
  assert.equal(RC.metricNote([]), 'Metric keeps teaspoons and tablespoons and shows cups in ml.')
  assert.equal(
    RC.metricNote(['flour', 'sugar']),
    'Metric keeps teaspoons and tablespoons and shows cups in ml, except the flour and sugar, shown as estimated grams beside the amount as written. The weights are from King Arthur Baking’s ingredient weight chart.'
  )
})
