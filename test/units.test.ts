import { assert, test } from 'orca/testing'
import { parseIngredientLine } from '../src/ingredient-line'
import { ingredientView } from '../src/ingredient-view'
import { amountText, convertText, dashRanges, fmt, GAS_MARKS, hasConvertible, prose, servingsText, unitIndex, type UnitMode } from '../src/units'

test('scaled spoons and cups pick the handiest measure', () => {
  assert.equal(amountText('2/3', 'tbsp', 1, 'orig'), '⅔ tbsp', 'unscaled stays as written')
  assert.equal(amountText('1', 'tbsp', 2 / 3, 'orig'), '2 tsp')
  assert.equal(amountText('1', 'tbsp', 4, 'orig'), '¼ cup')
  assert.equal(amountText('3', 'tbsp', 4, 'orig'), '¾ cup')
  assert.equal(amountText('1', 'cup', 0.25, 'orig'), '¼ cup')
  assert.equal(amountText('1', 'cup', 1 / 8, 'orig'), '2 tbsp')
  assert.equal(amountText('1/2', 'cup', 3, 'orig'), '1½ cups')
  assert.equal(amountText('3', 'tbsp', 4, 'metric'), '175 ml', 'scaled spoons over ¼ cup go to ml in Metric')
  assert.equal(amountText('1', 'tsp', 2, 'metric'), '2 tsp', 'small spoons stay spoons')
})

test('teaspoons and tablespoons stay when converting', () => {
  assert.equal(amountText('1', 'tsp', 1, 'metric'), '1 tsp')
  assert.equal(amountText('2', 'tbsp', 1, 'us'), '2 tbsp')
  assert.equal(convertText('Add 1 tbsp oil', 'metric'), 'Add 1 tbsp oil')
})

test('a bare amount and running text keep cups in ml; only the ingredient list weighs staples', () => {
  assert.equal(amountText('2', 'cups', 1, 'metric'), '475 ml')
  assert.equal(amountText('1', 'cup', 1, 'metric'), '240 ml')
  assert.equal(convertText('Whisk in 1/2 cup flour', 'metric'), 'Whisk in 120 ml flour')
})

test('metric and US mass, volume and length', () => {
  assert.equal(amountText('8', 'oz', 1, 'metric'), '225 g')
  assert.equal(amountText('3', 'lb', 1, 'metric'), '1.35 kg')
  assert.equal(amountText('1', 'quart', 1, 'metric'), '950 ml')
  assert.equal(amountText('2', 'quarts', 1, 'metric'), '1.9 L')
  assert.equal(amountText('115', 'g', 1, 'us'), '4 oz')
  assert.equal(amountText('900', 'g', 1, 'us'), '2 lb')
  assert.equal(amountText('500', 'ml', 1, 'us'), '2 cups + 2 tbsp')
  assert.equal(amountText('150', 'ml', 1, 'us'), '⅝ cup')
  assert.equal(convertText('a 9 inch pan', 'metric'), 'a 23 cm pan')
  assert.equal(convertText('a 23 cm tin', 'us'), 'a 9 in tin')
  assert.equal(amountText('115', 'g', 1, 'metric'), '115 g', 'already metric stays')
})

test('°F and °C convert both ways', () => {
  assert.equal(convertText('Bake at 350°F.', 'metric'), 'Bake at 180°C.')
  assert.equal(convertText('Heat the oven to 190°C', 'us'), 'Heat the oven to 375°F')
  assert.equal(convertText('at 150 degrees C', 'us'), 'at 300°F')
  assert.equal(convertText('at 425 °F', 'us'), 'at 425 °F', 'US leaves Fahrenheit')
  assert.equal(convertText('Bake at 350°F.', 'orig'), 'Bake at 350°F.')
})

test('ranges scale and convert end to end; non-units stay', () => {
  assert.equal(amountText('10-12', 'oz', 1, 'metric'), '280–340 g')
  assert.equal(amountText('10–12', 'oz', 1, 'metric'), '280–340 g')
  assert.equal(amountText('2-3', 'cloves', 2, 'orig'), '4–6 cloves')
  assert.equal(amountText('1-2', 'tbsp', 1, 'orig'), '1–2 tbsp')
  assert.equal(amountText('10-12', 'minutes', 1, 'metric'), '10–12 minutes')
  assert.equal(convertText('Simmer for 10–12 minutes', 'metric'), 'Simmer for 10–12 minutes')
  assert.equal(convertText('Bake for 55–65 minutes in a 900 g tin', 'us'), 'Bake for 55–65 minutes in a 2 lb tin')
})

test('fractions and plain counts scale with kitchen fractions', () => {
  assert.equal(amountText('1/2', 'tsp', 1, 'orig'), '½ tsp')
  assert.equal(amountText('1 1/2', '', 2, 'orig'), '3')
  assert.equal(amountText('6', '', 0.5, 'orig'), '3')
  assert.equal(amountText('1', '', 1 / 3, 'orig'), '⅓')
  assert.equal(amountText('3', 'cloves', 1.5, 'orig'), '4½ cloves')
  assert.equal(amountText('800', 'g', 0.5, 'orig'), '400 g')
  assert.equal(amountText('800', 'g', 2, 'orig'), '1.6 kg')
  assert.equal(amountText('750', 'ml', 2, 'metric'), '1.5 L')
  assert.equal(amountText('7.5', 'g', 1 / 3, 'orig'), '2.5 g')
  assert.equal(fmt(0.01), '⅛')
  assert.equal(fmt(2.99), '3')
})

test('fixed amounts convert but do not scale; text amounts stay', () => {
  assert.equal(amountText('1', 'tsp', 3, 'orig', true), '1 tsp')
  assert.equal(amountText('8', 'oz', 2, 'metric', true), '225 g')
  assert.equal(amountText('a pinch', '', 2, 'metric'), 'a pinch')
  assert.equal(amountText('1', '(14 oz) can', 1, 'metric'), '1 (400 g) can')
  assert.equal(amountText('', '', 2, 'orig'), '')
})

test('yield: the leading count scales, sizes never do, and the noun follows', () => {
  assert.equal(servingsText('4', 1.5, 'orig'), '6')
  assert.equal(servingsText('1 loaf (10 slices)', 2, 'orig'), '2 loaves (20 slices)')
  assert.equal(servingsText('6-8 portions', 0.5, 'orig'), '3–4 portions')
  assert.equal(servingsText('2 cups', 1, 'metric'), '475 ml')
  assert.equal(servingsText('1 9-inch pie', 2, 'orig'), '2 9-inch pies', 'not 2 18-inch pie')
  assert.equal(servingsText('One 9x13 cake', 2, 'orig'), 'Two 9x13 cakes')
  assert.equal(servingsText('24 (2-inch) cookies', 2, 'orig'), '48 (2-inch) cookies')
  assert.equal(servingsText('1 (9-inch) tart', 2, 'orig'), '2 (9-inch) tarts')
  assert.equal(servingsText('2 x 1 lb loaves', 0.5, 'orig'), '1 x 1 lb loaf')
  assert.equal(servingsText('Makes 2 dozen', 2, 'orig'), 'Makes 4 dozen')
  assert.equal(servingsText('Makes about 3 cups', 1 / 3, 'orig'), 'Makes about 1 cup')
  assert.equal(servingsText('Makes 1 quart', 2, 'orig'), 'Makes 2 quarts')
})

test('the Units dropdown shows only when something converts', () => {
  assert.ok(hasConvertible('2 cups flour'))
  assert.ok(hasConvertible('Bake at 180°C'))
  assert.ok(!hasConvertible('2 eggs, 1 tsp salt and 3 cloves garlic'), 'spoons alone never change')
  assert.ok(hasConvertible('100 g feta'))
  assert.equal(unitIndex('Tbsp'), 1)
  assert.equal(unitIndex('handful'), -1)
})

test('scaled spoons keep the simplest readable measure', () => {
  assert.equal(amountText('2', 'tsp', 2, 'orig'), '4 tsp', 'not 1⅓ tbsp')
  assert.equal(amountText('2', 'tsp', 1.5, 'orig'), '1 tbsp')
  assert.equal(amountText('1/2', 'tsp', 3, 'orig'), '1½ tsp')
  assert.equal(amountText('2', 'tbsp', 3, 'orig'), '6 tbsp', 'not ⅜ cup')
  assert.equal(amountText('1', 'tbsp', 4, 'orig'), '¼ cup')
  assert.equal(amountText('1', 'tbsp', 12, 'orig'), '¾ cup')
  assert.equal(amountText('2', 'tsp', 4, 'orig'), '2⅔ tbsp', 'past 6 tsp, tablespoons')
  assert.equal(amountText('1/3', 'cup', 3, 'orig'), '1 cup')
  assert.equal(amountText('1-2', 'tsp', 2, 'orig'), '2–4 tsp')
  assert.equal(amountText('20', 'ml', 1, 'us'), '4 tsp')
  assert.equal(amountText('15', 'ml', 1, 'us'), '1 tbsp')
})

test('units and counted names follow the number', () => {
  assert.equal(amountText('1', 'handful', 2, 'orig'), '2 handfuls')
  assert.equal(amountText('2', 'cloves', 0.5, 'orig'), '1 clove')
  assert.equal(amountText('1', 'pinch', 3, 'orig'), '3 pinches')
  assert.equal(amountText('1-2', 'sprig', 1, 'orig'), '1–2 sprigs')
  assert.equal(amountText('1', 'pint', 2, 'orig'), '2 pints')
  assert.equal(amountText('2', 'g', 2, 'orig'), '4 g', 'abbreviations never change')
  assert.equal(amountText('1', 'Handful', 3, 'orig'), '3 Handfuls', 'keeps the capital')
})

test('number ranges in prose take an en dash', () => {
  assert.equal(dashRanges('Bake for 30-35 minutes'), 'Bake for 30–35 minutes')
  assert.equal(dashRanges('Add 2-3 cloves'), 'Add 2–3 cloves')
  assert.equal(dashRanges('Serves 10 - 12'), 'Serves 10–12')
  assert.equal(dashRanges('Serves 10- 12 or 10 -12'), 'Serves 10–12 or 10–12')
  assert.equal(dashRanges('Add 1/2-3/4 cup stock'), 'Add 1/2–3/4 cup stock')
  assert.equal(dashRanges('Add ½-1 tsp salt and 1½-2 cups'), 'Add ½–1 tsp salt and 1½–2 cups')
  assert.equal(dashRanges('Add 1 1/2-2 cups'), 'Add 1 1/2–2 cups')
  assert.equal(dashRanges('Use 1.5-2 kg or 1,5-2 kg'), 'Use 1.5–2 kg or 1,5–2 kg')
  assert.equal(dashRanges('Cut into 2-3cm cubes'), 'Cut into 2–3cm cubes', 'a unit may follow')
  assert.equal(dashRanges('Cut into 2-3-inch pieces'), 'Cut into 2–3-inch pieces', 'a hyphenated unit may follow')
  assert.equal(dashRanges('Heat to 180-200°C.'), 'Heat to 180–200°C.')
  assert.equal(dashRanges('(4-6 servings)'), '(4–6 servings)')
  assert.equal(dashRanges('Proof 1-2 hours, then 20-25 minutes'), 'Proof 1–2 hours, then 20–25 minutes')
  assert.equal(dashRanges('Open 10-11am'), 'Open 10–11am', 'a time range that counts up is a range')
  assert.equal(dashRanges('Made 1990-2005'), 'Made 1990–2005', 'a span of years is a range')
})

test('hyphens that are not ranges stay', () => {
  const same = (text: string, why: string) => assert.equal(dashRanges(text), text, why)
  same('Made on 2024-01-15.', 'ISO date')
  same('Made on 15-01-2024 and 1-15-24', 'numeric dates')
  same('Call 555-123-4567', 'phone number')
  same('Order 12-34-56-78', 'ID with several hyphens')
  same('Call 555 - 123 - 4567', 'spaced groups')
  same('Batch 2024-01', 'zero-padded part')
  same('On 01-15', 'zero-padded date')
  same('Won 3-1', 'score: the first number is larger')
  same('The 2023-24 season', 'season')
  same('Open 11-1pm', 'clock range across noon is not counting up')
  same('Same 2-2', 'equal numbers')
  same('Serve 10:30-11:00', 'clock times')
  same('Take vitamin B12-15 and A1-2', 'inside a word')
  same('See example.com/recipe/12-34 or ?id=12-34', 'inside a link')
  same('Model x_1-2', 'after an underscore')
  same('Set `range(1-2)` and `2024-1-2` and `1-2`', 'inside code')
  same('Cool to -5-0°C', 'a minus sign before the first number')
  same('No digits - here', 'no numbers')
})

test('prose converts units and dashes only real ranges', () => {
  assert.equal(prose('Baked 2024-01-15: bake 30-35 minutes', 'orig'), 'Baked 2024-01-15: bake 30–35 minutes')
  assert.equal(prose('Use a 9-10 inch tin from batch 2024-01-15', 'metric'), 'Use a 23–25 cm tin from batch 2024-01-15')
  assert.equal(prose('Code `a-1-2` then 2-3 cloves', 'orig'), 'Code `a-1-2` then 2–3 cloves')
})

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
})

test('decimal commas and leading dots are numbers', () => {
  assert.equal(amountText('1,5', 'kg', 0.5, 'orig'), '750 g')
  assert.equal(amountText('1,5', 'kg', 3, 'orig'), '4,5 kg', 'the comma stays on output')
  assert.equal(amountText('1,5', 'kg', 1, 'us'), '3⅓ lb')
  assert.equal(amountText('1,500', 'g', 2, 'orig'), '3 kg', 'a comma before three digits groups thousands')
  assert.equal(convertText('Add 1,5 kg potatoes', 'us'), 'Add 3⅓ lb potatoes')
  assert.equal(amountText('.5', 'cup', 2, 'orig'), '1 cup')
  assert.equal(amountText('.5', 'cup', 1, 'metric'), '120 ml')
  assert.equal(convertText('Add .5 cup milk', 'metric'), 'Add 120 ml milk')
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
  const parse = (line: string) => {
    const p = parseIngredientLine(line)
    return [p.quantity, p.unit, p.name].join('|')
  }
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
})

test('the author’s equivalents scale with the amount, and conversion shows one of the pair', () => {
  const line = (text: string, f: number, mode: UnitMode) => {
    const i = parseIngredientLine(text)
    const v = ingredientView({ ...i, fixed: false }, f, mode)
    return [v.amount.text, v.name].filter(Boolean).join(' ') + (v.note ? `, ${v.note}` : '')
  }
  assert.equal(line('1 cup (2 sticks) unsalted butter, softened', 2, 'orig'), '2 cups (4 sticks) unsalted butter, softened')
  assert.equal(line('1 cup (2 sticks) unsalted butter, softened', 1, 'metric'), '225 g (1 cup, 2 sticks) unsalted butter, softened', 'Metric weighs butter')
  assert.equal(line('4 oz (115 g) dark chocolate', 2, 'orig'), '8 oz (230 g) dark chocolate')
  assert.equal(line('4 oz (115 g) dark chocolate', 1, 'metric'), '115 g dark chocolate', 'the author’s grams, not converted ounces')
  assert.equal(line('4 oz (115 g) dark chocolate', 1, 'us'), '4 oz dark chocolate')
  assert.equal(line('2 cups (480 ml) milk', 2, 'metric'), '960 ml milk')
  assert.equal(line('200g/7oz dark chocolate', 1, 'us'), '7 oz dark chocolate')
  assert.equal(line('1 cup chopped walnuts (4 oz)', 2, 'orig'), '2 cups (8 oz) chopped walnuts')
  assert.equal(line('1 packet (7 g) dried yeast', 2, 'orig'), '2 packets (7 g) dried yeast', 'a container’s size is per container and stays')
  assert.equal(line('1 can (15 oz) black beans', 2, 'metric'), '2 cans (425 g) black beans', 'converted, not scaled')
  assert.equal(line('1 cup water, plus 2 tbsp', 2, 'orig'), '2 cups water, plus ¼ cup')
  assert.equal(line('1 tsp kosher salt (or 1/2 tsp table salt)', 3, 'orig'), '1 tbsp kosher salt, or 1½ tsp table salt')
  assert.equal(line('1 (14 oz) can tomatoes', 2, 'orig'), '2 (14 oz) cans tomatoes', 'a size before the unit is per can and stays')
  assert.equal(convertText('Heat oil to 375°F (190°C)', 'us'), 'Heat oil to 375°F')
  assert.equal(convertText('Heat oil to 375°F (190°C)', 'metric'), 'Heat oil to 190°C')
  assert.equal(convertText('Melt 200g/7oz chocolate', 'us'), 'Melt 7oz chocolate')
  assert.equal(convertText('Heat to 180°C (160°C fan)', 'us'), 'Heat to 350°F (325°F fan)')
})

test('counts in a note scale with the line, the noun in the right number; a size word alone stays', () => {
  const line = (text: string, f: number) => {
    const v = ingredientView({ ...parseIngredientLine(text), fixed: false }, f, 'orig')
    return [v.amount.text, v.name].filter(Boolean).join(' ') + (v.note ? `, ${v.note}` : '')
  }
  assert.equal(line('3 tbsp fresh lemon juice (about 1 lemon)', 2), '6 tbsp fresh lemon juice, about 2 lemons')
  assert.equal(line('3 tbsp fresh lemon juice (about 1 lemon)', 1 / 3), '1 tbsp fresh lemon juice, about ½ lemon', 'in halves, like any count')
  assert.equal(line('1 medium tomato, diced (or 1 red bell pepper)', 2), '2 medium tomatoes, diced (or 2 red bell peppers)')
  assert.equal(line('2 cups carrots, diced (about 2 large; or diced yam)', 2), '4 cups carrots, diced (about 4 large; or diced yam)', 'a size word stays as it is')
  assert.equal(
    line('1 medium tomato, diced (or 1 red bell pepper, or 1 tbsp tomato paste)', 2),
    '2 medium tomatoes, diced (or 2 red bell peppers, or 2 tbsp tomato paste)',
    'a measured amount still scales as an amount'
  )
  assert.equal(line('1 tsp salt (see Note 1)', 2), '2 tsp salt, see Note 1', 'a note number is no count')
  assert.equal(line('2 cloves garlic (or 1 clove elephant garlic)', 2), '4 cloves garlic, or 2 cloves elephant garlic', 'a count unit scales as an amount')
  assert.equal(line('3 tbsp lemon juice (about 1 lemon)', 1), '3 tbsp lemon juice, about 1 lemon', 'unchanged at 1×')
})

test('an inch mark right after a number is inches, so the author’s pair shows', () => {
  const line = (text: string, f: number, mode: UnitMode) => {
    const v = ingredientView({ ...parseIngredientLine(text), fixed: false }, f, mode)
    return [v.amount.text, v.name].filter(Boolean).join(' ') + (v.note ? `, ${v.note}` : '')
  }
  const cut = '600g/ 1.4 lb chicken thighs, cut into 2.5cm / 1" pieces'
  assert.equal(line(cut, 1, 'us'), '1.4 lb chicken thighs, cut into 1" pieces')
  assert.equal(line(cut, 1, 'metric'), '600 g chicken thighs, cut into 2.5cm pieces')
  assert.equal(convertText('Heat 2 cm / 4/5" oil', 'us'), 'Heat 4/5" oil')
  assert.equal(convertText('Use a 9" pan', 'metric'), 'Use a 23 cm pan')
  assert.equal(convertText('Use a 9″ pan', 'metric'), 'Use a 23 cm pan', 'the double prime too')
  assert.equal(convertText('Use a 9" pan', 'us'), 'Use a 9" pan')
  assert.equal(convertText('Add 2 "everything" bagels', 'metric'), 'Add 2 "everything" bagels', 'a quote after a space is a quote')
  assert.equal(convertText('Say "hello" 3 times', 'metric'), 'Say "hello" 3 times')
  assert.ok(hasConvertible('Use a 9" pan'), 'a pan in inch marks converts')
})

test('compound amounts are one amount', () => {
  const p = parseIngredientLine('1 lb 2 oz flour')
  assert.deepEqual([p.quantity, p.unit, p.name], ['1 lb 2 oz', '', 'flour'])
  assert.equal(parseIngredientLine('1 cup plus 2 tbsp sugar').quantity, '1 cup plus 2 tbsp')
  assert.equal(amountText('1 lb 2 oz', '', 1, 'orig'), '1 lb 2 oz')
  assert.equal(amountText('1 lb 2 oz', '', 2, 'orig'), '2¼ lb')
  assert.equal(amountText('1 lb 2 oz', '', 1, 'metric'), '500 g')
  assert.equal(amountText('1 cup plus 2 tbsp', '', 2, 'orig'), '2¼ cups')
  assert.equal(amountText('1 kg 200 g', '', 0.5, 'orig'), '600 g')
  assert.equal(convertText('Add 1 lb 2 oz of flour.', 'metric'), 'Add 500 g of flour.')
})

test('pans and sizes: every dimension converts, hyphens and separators stay, whole centimetres', () => {
  const cases: [string, UnitMode, string][] = [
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
  for (const [text, mode, want] of cases) {
    assert.equal(convertText(text, mode), want, text)
  }
  assert.ok(hasConvertible('Grease a 9x13-inch pan.'))
  assert.ok(hasConvertible('Use an 8-inch square pan.'))
})

test('a size before a count unit stays with it, and the count unit follows the number', () => {
  const cases: [string, number, UnitMode, string][] = [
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
  for (const [line, factor, mode, want] of cases) {
    const { amount, name } = ingredientView({ ...parseIngredientLine(line), fixed: false }, factor, mode)
    assert.equal(`${amount.text} ${name}`, want, `${line} ${factor}× ${mode}`)
  }
})

test('oven temperatures: °C to the nearest 10, °F to the nearest 25; others to the nearest 5', () => {
  const cases: [string, UnitMode, string][] = [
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
  for (const [text, mode, want] of cases) {
    assert.equal(convertText(text, mode), want, text)
  }
})

test('gas marks and old oven words get the temperature beside them when the text has none', () => {
  const cases: [string, UnitMode, string][] = [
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
  for (const [text, mode, want] of cases) {
    assert.equal(convertText(text, mode), want, `${text} ${mode}`)
  }
  for (const [mark, c, f] of [['1', 140, 275], ['2', 150, 300], ['3', 170, 325], ['5', 190, 375], ['7', 220, 425], ['8', 230, 450], ['9', 240, 475]] as const) {
    assert.deepEqual(GAS_MARKS[mark], [c, f], `gas mark ${mark}`)
  }
  assert.ok(hasConvertible('Cook in a moderate oven'))
})
