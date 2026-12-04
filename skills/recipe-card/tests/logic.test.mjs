// Tests for the card's pure logic: the block between `// BEGIN LOGIC` and `// END LOGIC` in
// template.html, run in Node. Cases are ported from the plugin's test/units,
// plural, cook and book tests, adapted to the card's free-text ingredient lines.
// Run: /opt/homebrew/bin/node --test skills/recipe-card/tests/ (helpers in tests/rc.mjs)
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { RC, cardLine as line } from './rc.mjs'

/** The plugin's amountText(quantity, unit, factor, mode): one amount, as the card scales and converts it. */
const amount = (quantity, unit, factor, mode) => RC.amountText(quantity, unit, factor, mode)

// ---------------------------------------------------------------- units (test/units.test.ts)

test('scaled spoons and cups pick the handiest measure', () => {
  assert.equal(amount('2/3', 'tbsp', 1, 'orig'), '⅔ tbsp', 'unscaled stays as written, with a kitchen glyph')
  assert.equal(amount('1', 'tbsp', 2 / 3, 'orig'), '2 tsp')
  assert.equal(amount('1', 'tbsp', 4, 'orig'), '¼ cup')
  assert.equal(amount('3', 'tbsp', 4, 'orig'), '¾ cup')
  assert.equal(amount('1', 'cup', 0.25, 'orig'), '¼ cup')
  assert.equal(amount('1', 'cup', 1 / 8, 'orig'), '2 tbsp')
  assert.equal(amount('1/2', 'cup', 3, 'orig'), '1½ cups')
  assert.equal(amount('3', 'tbsp', 4, 'metric'), '175 ml', 'scaled spoons over ¼ cup go to ml in Metric')
  assert.equal(amount('1', 'tsp', 2, 'metric'), '2 tsp', 'small spoons stay spoons')
})

test('teaspoons and tablespoons stay when converting', () => {
  assert.equal(amount('1', 'tsp', 1, 'metric'), '1 tsp')
  assert.equal(amount('2', 'tbsp', 1, 'us'), '2 tbsp')
  assert.equal(RC.convertText('Add 1 tbsp oil', 'metric'), 'Add 1 tbsp oil')
})

test('a bare amount and running text keep cups in ml; only the ingredient list weighs staples', () => {
  assert.equal(amount('2', 'cups', 1, 'metric'), '475 ml')
  assert.equal(amount('1', 'cup', 1, 'metric'), '240 ml')
  assert.equal(RC.convertText('Whisk in 1/2 cup flour', 'metric'), 'Whisk in 120 ml flour')
})

test('metric and US mass, volume and length', () => {
  assert.equal(amount('8', 'oz', 1, 'metric'), '225 g')
  assert.equal(amount('3', 'lb', 1, 'metric'), '1.35 kg')
  assert.equal(amount('1', 'quart', 1, 'metric'), '950 ml')
  assert.equal(amount('2', 'quarts', 1, 'metric'), '1.9 L')
  assert.equal(amount('115', 'g', 1, 'us'), '4 oz')
  assert.equal(amount('900', 'g', 1, 'us'), '2 lb')
  assert.equal(amount('500', 'ml', 1, 'us'), '2 cups + 2 tbsp')
  assert.equal(amount('150', 'ml', 1, 'us'), '⅝ cup')
  assert.equal(RC.convertText('a 9 inch pan', 'metric'), 'a 23 cm pan')
  assert.equal(RC.convertText('a 23 cm tin', 'us'), 'a 9 in tin')
  assert.equal(amount('115', 'g', 1, 'metric'), '115 g', 'already metric stays')
})

test('°F and °C convert both ways', () => {
  assert.equal(RC.convertText('Bake at 350°F.', 'metric'), 'Bake at 180°C.', 'an oven to the nearest 10')
  assert.equal(RC.convertText('Heat the oven to 190°C', 'us'), 'Heat the oven to 375°F')
  assert.equal(RC.convertText('at 150 degrees C', 'us'), 'at 300°F')
  assert.equal(RC.convertText('at 425 °F', 'us'), 'at 425 °F', 'US leaves Fahrenheit')
  assert.equal(RC.convertText('Bake at 350°F.', 'orig'), 'Bake at 350°F.')
})

test('ranges scale and convert end to end; non-units stay', () => {
  assert.equal(amount('10-12', 'oz', 1, 'metric'), '280–340 g')
  assert.equal(amount('10–12', 'oz', 1, 'metric'), '280–340 g')
  assert.equal(amount('2-3', 'cloves', 2, 'orig'), '4–6 cloves')
  assert.equal(amount('1-2', 'tbsp', 1, 'orig'), '1–2 tbsp')
  assert.equal(amount('10-12', 'minutes', 1, 'metric'), '10–12 minutes')
  assert.equal(RC.convertText('Simmer for 10–12 minutes', 'metric'), 'Simmer for 10–12 minutes')
  assert.equal(RC.convertText('Bake for 55–65 minutes in a 900 g tin', 'us'), 'Bake for 55–65 minutes in a 2 lb tin')
})

test('fractions and plain counts scale with kitchen fractions', () => {
  assert.equal(amount('1/2', 'tsp', 1, 'orig'), '½ tsp', 'unscaled stays as written, with a kitchen glyph')
  assert.equal(amount('1 1/2', '', 2, 'orig'), '3')
  assert.equal(amount('6', '', 0.5, 'orig'), '3')
  assert.equal(amount('1', '', 1 / 3, 'orig'), '⅓')
  assert.equal(amount('3', 'cloves', 1.5, 'orig'), '4½ cloves')
  assert.equal(amount('800', 'g', 0.5, 'orig'), '400 g')
  assert.equal(amount('7.5', 'g', 1 / 3, 'orig'), '2.5 g')
  assert.equal(RC.fmt(0.01), '⅛')
  assert.equal(RC.fmt(2.99), '3')
})

test('scaled metric amounts roll over to kg and L (C)', () => {
  assert.equal(amount('800', 'g', 2, 'orig'), '1.6 kg')
  assert.equal(amount('750', 'ml', 2, 'metric'), '1.5 L')
  assert.equal(amount('600', 'ml', 2, 'orig'), '1.2 L')
  assert.equal(amount('400', 'g', 2, 'orig'), '800 g', 'under 1000 stays in g')
  assert.equal(amount('60', 'cm', 2, 'orig'), '120 cm', 'lengths never roll over')
})

test('text amounts stay; a parenthesised size converts', () => {
  assert.equal(amount('a pinch', '', 2, 'metric'), 'a pinch')
  assert.equal(amount('1', '(14 oz) can', 1, 'metric'), '1 (400 g) can')
})

test('yield: the leading count scales, sizes never do, and the noun follows', () => {
  assert.equal(RC.servingsText('4', 1.5, 'orig'), '6')
  assert.equal(RC.servingsText('1 loaf (10 slices)', 2, 'orig'), '2 loaves (20 slices)')
  assert.equal(RC.servingsText('6-8 portions', 0.5, 'orig'), '3–4 portions')
  assert.equal(RC.servingsText('2 cups', 1, 'metric'), '475 ml')
})

test('the Units dropdown shows only when something converts (D)', () => {
  assert.ok(RC.hasConvertible('2 cups flour'))
  assert.ok(RC.hasConvertible('Bake at 180°C'))
  assert.ok(!RC.hasConvertible('2 eggs, 1 tsp salt and 3 cloves garlic'), 'spoons alone never change')
  assert.ok(!RC.hasConvertible('2 tbsp olive oil\n1/2 tsp cumin'), 'tablespoons alone never change')
  assert.ok(RC.hasConvertible('100 g feta'))
  assert.ok(RC.hasConvertible('1 tsp salt\n1/8 inch deep'), 'a non-spoon unit after spoons still counts')
})

test('scaled spoons keep the simplest readable measure (A)', () => {
  assert.equal(amount('2', 'tsp', 2, 'orig'), '4 tsp', 'not 1⅓ tbsp')
  assert.equal(amount('2', 'tsp', 1.5, 'orig'), '1 tbsp')
  assert.equal(amount('1/2', 'tsp', 3, 'orig'), '1½ tsp')
  assert.equal(amount('2', 'tbsp', 3, 'orig'), '6 tbsp', 'not ⅜ cup')
  assert.equal(amount('1', 'tbsp', 4, 'orig'), '¼ cup')
  assert.equal(amount('1', 'tbsp', 12, 'orig'), '¾ cup')
  assert.equal(amount('2', 'tsp', 4, 'orig'), '2⅔ tbsp', 'past 6 tsp, tablespoons')
  assert.equal(amount('1/3', 'cup', 3, 'orig'), '1 cup')
  assert.equal(amount('1-2', 'tsp', 2, 'orig'), '2–4 tsp')
  assert.equal(amount('20', 'ml', 1, 'us'), '4 tsp')
  assert.equal(amount('15', 'ml', 1, 'us'), '1 tbsp')
})

test('the pickers directly', () => {
  assert.equal(RC.pickUSVolume([19.7]), '4 tsp')
  assert.equal(RC.pickUSVolume([1.1]), 'scant ¼ tsp', 'nothing plain fits: a scant measure')
  assert.equal(RC.toUS('vol', [0.4]), 'pinch', 'below ⅛ tsp the kitchen’s names')
  assert.equal(RC.pickUSMass([226.8]), '8 oz')
  assert.equal(RC.pickUSMass([510]), '1 lb 2 oz')
})

test('units and counted names follow the number (B)', () => {
  assert.equal(amount('1', 'handful', 2, 'orig'), '2 handfuls')
  assert.equal(amount('2', 'cloves', 0.5, 'orig'), '1 clove')
  assert.equal(amount('1', 'pinch', 3, 'orig'), '3 pinches')
  assert.equal(amount('1-2', 'sprig', 1, 'orig'), '1–2 sprigs')
  assert.equal(amount('1', 'pint', 2, 'orig'), '2 pints')
  assert.equal(amount('2', 'g', 2, 'orig'), '4 g', 'abbreviations never change')
  assert.equal(amount('1', 'Handful', 3, 'orig'), '3 Handfuls', 'keeps the capital')
})

test('free-text ingredient lines take the scaled count', () => {
  assert.equal(line('1 large egg', 2), '2 large eggs')
  assert.equal(line('6 egg', 1), '6 eggs')
  assert.equal(line('2 lemons', 0.5), '1 lemon')
  assert.equal(line('1 can (14.75 oz) salmon', 2), '2 cans (14.75 oz) salmon', 'a can’s size is per can and stays')
  assert.equal(line('1 can (14.75 oz) salmon', 1, 'metric'), '1 can (425 g) salmon', 'rounded within 2.5%')
  assert.equal(line('1 medium tomato, diced (or 1 red bell pepper)', 2), '2 medium tomatoes, diced (or 2 red bell peppers)', 'the name ends at a comma; a count in the note scales')
  assert.equal(line('4 garlic cloves, roughly chopped', 0.25), '1 garlic clove, roughly chopped')
  assert.equal(line('1 egg (beaten)', 3), '3 eggs (beaten)', 'or at a closing parenthesis')
  assert.equal(line('1 small garlic clove, finely grated (optional)', 2), '2 small garlic cloves, finely grated (optional)')
  assert.equal(line('2 egg yolks or 1 egg', 0.5), '1 egg yolks or 1 egg', 'a digit in the name leaves it alone')
  assert.equal(line('2 garlic', 2), '4 garlic', 'mass noun')
  assert.equal(line('2 tbsp olive oil', 2), '¼ cup olive oil')
  assert.equal(line('Lemon wedges', 2), 'Lemon wedges', 'no number, no change')
})

test('counts in a note scale with the line; a size word alone stays', () => {
  assert.equal(line('3 tbsp fresh lemon juice (about 1 lemon)', 2), '6 tbsp fresh lemon juice (about 2 lemons)')
  assert.equal(line('2 cups carrots, diced (about 2 large; or diced yam)', 2), '4 cups carrots, diced (about 4 large; or diced yam)')
  assert.equal(line('1 medium tomato, diced (or 1 red bell pepper, or 1 tbsp tomato paste)', 2), '2 medium tomatoes, diced (or 2 red bell peppers, or 2 tbsp tomato paste)')
  assert.equal(line('3 tbsp fresh lemon juice (about 1 lemon)', 1 / 3), '1 tbsp fresh lemon juice (about ½ lemon)')
  assert.equal(line('1 tsp salt (see Note 1)', 2), '2 tsp salt (see Note 1)', 'a note number is no count')
})

test('an inch mark right after a number is inches, so the author’s pair shows', () => {
  const cut = '600g/ 1.4 lb chicken thighs, cut into 2.5cm / 1" pieces'
  assert.equal(line(cut, 1, 'us'), '1.4 lb chicken thighs, cut into 1" pieces')
  assert.equal(line(cut, 1, 'metric'), '600 g chicken thighs, cut into 2.5cm pieces')
  assert.equal(RC.convertText('Heat 2 cm / 4/5" oil', 'us'), 'Heat 4/5" oil')
  assert.equal(RC.convertText('Use a 9" pan', 'metric'), 'Use a 23 cm pan')
  assert.equal(RC.convertText('Add 2 "everything" bagels', 'metric'), 'Add 2 "everything" bagels', 'a quote after a space is a quote')
})

test('the ingredient note splits off at a comma or a closing parenthesis, and keeps its form', () => {
  const parse = (l) => { const p = RC.parseIngredientLine(l); return [p.quantity, p.unit, p.name, p.note, p.wrap] }
  assert.deepEqual(parse('1 large onion, diced (red onion is nice)'), ['1', '', 'large onion', 'diced (red onion is nice)', ','])
  assert.deepEqual(parse('1/2 tsp sumac (optional)'), ['1/2', 'tsp', 'sumac', 'optional', '('])
  assert.deepEqual(parse('1 can (14.75 oz) salmon'), ['1', 'can', 'salmon', '14.75 oz', ''])
  assert.deepEqual(parse('1 cup red lentils'), ['1', 'cup', 'red lentils', '', ''])
  assert.deepEqual(parse('3 tbsp soy sauce (NOT dark soy, Note 1)'), ['3', 'tbsp', 'soy sauce', 'NOT dark soy, Note 1', '('], 'a comma inside parentheses doesn’t split')
  assert.equal(line('1/2 tsp sumac (optional)', 2), '1 tsp sumac (optional)')
  assert.equal(line('3/4 cup chicken stock/broth , low sodium', 1), '¾ cup chicken stock/broth, low sodium')
})

// ---------------------------------------------------------------- plural (test/plural.test.ts)

test('count units follow the number, abbreviations stay', () => {
  assert.equal(RC.unitFor('handful', [2]), 'handfuls')
  assert.equal(RC.unitFor('clove', [1]), 'clove')
  assert.equal(RC.unitFor('cloves', [0.5]), 'clove')
  assert.equal(RC.unitFor('leaf', [3]), 'leaves')
  assert.equal(RC.unitFor('bunch', [1, 2]), 'bunches')
  assert.equal(RC.unitFor('tbsp', [3]), 'tbsp')
  assert.equal(RC.unitFor('kg', [2]), 'kg')
  assert.equal(RC.unitFor('(14 oz) can', [2]), '(14 oz) cans', 'only the last word changes; the size stays')
})

test('counted names follow the number where it is safe', () => {
  assert.equal(RC.nameFor('egg', '', [12]), 'eggs')
  assert.equal(RC.nameFor('red pepper', '', [4]), 'red peppers')
  assert.equal(RC.nameFor('onion', '', [2]), 'onions')
  assert.equal(RC.nameFor('tomato', '', [3]), 'tomatoes')
  assert.equal(RC.nameFor('cherry', '', [2]), 'cherries')
  assert.equal(RC.nameFor('peach', '', [2]), 'peaches')
  assert.equal(RC.nameFor('large eggs', '', [1]), 'large egg')
  assert.equal(RC.nameFor('lemons', '', [1]), 'lemon')
  assert.equal(RC.nameFor('egg', '', [1]), 'egg')
  assert.equal(RC.nameFor('eggs', '', [2]), 'eggs', 'already plural')
  assert.equal(RC.nameFor('garlic', '', [3]), 'garlic', 'mass noun')
  assert.equal(RC.nameFor('egg yolk', 'large', [2]), 'egg yolk', 'with a unit the unit carries the number')
  assert.equal(RC.nameFor('hummus', '', [1]), 'hummus')
  assert.equal(RC.nameFor('egg, beaten', '', [2]), 'egg, beaten', 'names with punctuation stay')
  assert.equal(RC.nameFor('Egg', '', [2]), 'Eggs')
  assert.equal(RC.nameFor('chilli', '', [2]), 'chillies')
})

// ---------------------------------------------------------------- en dash (E)

test('number ranges in prose get an en dash', () => {
  // Cases from the plugin's test/units.test.ts (dashRanges), same rule.
  const d = RC.enDash
  assert.equal(d('Bake for 30-35 minutes'), 'Bake for 30–35 minutes')
  assert.equal(d('Add 2-3 cloves'), 'Add 2–3 cloves')
  assert.equal(d('Serves 10 - 12'), 'Serves 10–12')
  assert.equal(d('Serves 10- 12 or 10 -12'), 'Serves 10–12 or 10–12')
  assert.equal(d('Add 1/2-3/4 cup stock'), 'Add 1/2–3/4 cup stock')
  assert.equal(d('Add ½-1 tsp salt and 1½-2 cups'), 'Add ½–1 tsp salt and 1½–2 cups')
  assert.equal(d('Add 1 1/2-2 cups'), 'Add 1 1/2–2 cups')
  assert.equal(d('Use 1.5-2 kg or 1,5-2 kg'), 'Use 1.5–2 kg or 1,5–2 kg')
  assert.equal(d('Cut into 2-3cm cubes'), 'Cut into 2–3cm cubes', 'a unit may follow')
  assert.equal(d('Cut into 2-3-inch pieces'), 'Cut into 2–3-inch pieces', 'a hyphenated unit may follow')
  assert.equal(d('Heat to 180-200°C.'), 'Heat to 180–200°C.')
  assert.equal(d('(4-6 servings)'), '(4–6 servings)')
  assert.equal(d('Proof 1-2 hours, then 20-25 minutes'), 'Proof 1–2 hours, then 20–25 minutes')
  assert.equal(d('Open 10-11am'), 'Open 10–11am', 'a time range that counts up is a range')
  assert.equal(d('Made 1990-2005'), 'Made 1990–2005', 'a span of years is a range')
  assert.equal(RC.prose('Bake 20-25 min at 350°F', 'metric'), 'Bake 20–25 min at 180°C')
})

test('hyphens that are not ranges stay', () => {
  const same = (text, why) => assert.equal(RC.enDash(text), text, why)
  same('Made on 2024-01-15.', 'ISO date')
  same('estimated on 2026-12-01 from a by-eye recipe', 'the salmon notes date')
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
  same('a 14-oz can', 'only between numbers')
})

test('prose converts units and dashes only real ranges', () => {
  assert.equal(RC.prose('Baked 2024-01-15: bake 30-35 minutes', 'orig'), 'Baked 2024-01-15: bake 30–35 minutes')
  assert.equal(RC.prose('Use a 9-10 inch tin from batch 2024-01-15', 'metric'), 'Use a 23–25 cm tin from batch 2024-01-15')
  assert.equal(RC.prose('Code `a-1-2` then 2-3 cloves', 'orig'), 'Code `a-1-2` then 2–3 cloves')
})

// ---------------------------------------------------------------- cook (test/cook.test.ts)

test('durations in prose become timers', () => {
  const secs = (t) => RC.findDurations(t).map((d) => d.seconds)
  assert.deepEqual(secs('Cool for 10 minutes, then bake for 55–65 minutes.'), [600, 3300])
  assert.deepEqual(secs('Chill for 30 mins and rest 1 hour 15 minutes'), [1800, 4500])
  assert.deepEqual(secs('Simmer for an hour'), [3600])
  assert.deepEqual(secs('Microwave 90 seconds'), [90])
  assert.deepEqual(secs('a 30-minute rest'), [1800])
  assert.deepEqual(secs('Bake at 190°C in a 23 cm tin'), [])
  assert.deepEqual(secs('Add 2 eggs'), [])
  assert.deepEqual(secs('Cook the onion and garlic 3–4 minutes until fragrant.'), [180], 'a range starts low')
  assert.deepEqual(secs('Simmer 1½ hours'), [5400])
  const text = 'Cook for 6 minutes, until set.'
  const [d] = RC.findDurations(text)
  assert.equal(text.slice(d.start, d.end), '6 minutes')
})

test('clock and duration labels', () => {
  assert.equal(RC.formatClock(65), '1:05')
  assert.equal(RC.formatClock(3725), '1:02:05')
  assert.equal(RC.formatClock(-3), '0:00')
  assert.equal(RC.formatDuration(600), '10 min')
  assert.equal(RC.formatDuration(4500), '1 h 15 min')
  assert.equal(RC.formatDuration(45), '45 s')
})

// ---------------------------------------------------------------- book (test/book.test.ts)

test('servings read as Serves, other yields as Makes', () => {
  assert.equal(RC.yieldLabel('4'), 'Serves 4')
  assert.equal(RC.yieldLabel('4-6'), 'Serves 4–6')
  assert.equal(RC.yieldLabel('6 portions'), 'Serves 6')
  assert.equal(RC.yieldLabel('2 servings'), 'Serves 2')
  assert.equal(RC.yieldLabel('1 loaf (10 slices)'), 'Makes 1 loaf (10 slices)')
  assert.equal(RC.yieldLabel('8 slices'), 'Makes 8 slices')
  assert.equal(RC.yieldLabel('serves 4'), 'Serves 4', 'already worded')
  assert.equal(RC.yieldLabel(''), '')
  assert.equal(RC.yieldLabel('About 8 croquettes (serves 3-4)'), 'Makes about 8 croquettes (serves 3-4)')
})

test('the line under the title', () => {
  const r = { prep_time: '10 minutes', cook_time: '25 minutes' }
  assert.deepEqual(RC.metaLine(r, '8'), ['Serves 8', 'Prep 10 minutes', 'Cook 25 minutes'])
  const b = { prep_time: '15 min', cook_time: '1 h', total_time: '1 h 15 min' }
  assert.deepEqual(RC.metaLine(b, '1 loaf (10 slices)'), ['Makes 1 loaf (10 slices)', 'Prep 15 min', 'Cook 1 h', 'Total 1 h 15 min'])
  assert.deepEqual(RC.metaLine({}, ''), [])
})

test('kicker and credit', () => {
  assert.equal(RC.kicker({ tags: ['breakfast', 'eggs'] }), 'breakfast')
  assert.equal(RC.kicker({}), '')
  assert.equal(RC.credit({ source: 'Family notebook' }), 'From Family notebook')
  const json = { source_url: 'https://www.example.com/banana-bread', author: 'Sam Rivera' }
  assert.equal(RC.credit(json), 'From example.com, by Sam Rivera')
  assert.equal(RC.credit({ ...json, source_url: '' }), 'By Sam Rivera')
})

test('the style choice survives storage that is missing or refuses', () => {
  const store = new Map()
  const storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => void store.set(k, v) }
  assert.equal(RC.loadStyle(storage), 'card')
  RC.saveStyle(storage, 'book')
  assert.equal(RC.loadStyle(storage), 'book')
  const refusing = { getItem: () => { throw new Error('denied') }, setItem: () => { throw new Error('denied') } }
  assert.equal(RC.loadStyle(refusing), 'card')
  RC.saveStyle(refusing, 'book')
  assert.equal(RC.loadStyle(undefined), 'card')
})

test('all-caps section titles are set in sentence case; others stay', () => {
  assert.equal(RC.bookHeading('PASTRY'), 'Pastry')
  assert.equal(RC.bookHeading('FOR THE TOP:'), 'For the top')
  assert.equal(RC.bookHeading('Make the Bolognese'), 'Make the Bolognese')
  assert.equal(RC.bookHeading('Sauce'), 'Sauce')
  assert.equal(RC.bookHeading('RED PEPPER MAYO (optional)'), 'Red pepper mayo (optional)')
})

// ---------------------------------------------------------------- structure

test('ALL CAPS or colon lines start groups', () => {
  const g = RC.groups('CROQUETTES\n1 egg\n\nRED PEPPER MAYO (optional)\n1/3 cup mayonnaise\nFor the top:\nsalt')
  assert.deepEqual(g.map((x) => [x.title, x.items.length]), [['CROQUETTES', 1], ['RED PEPPER MAYO (optional)', 1], ['For the top', 1]])
  assert.ok(!RC.isHeader('2 CUPS FLOUR'), 'a line starting with a number is not a heading')
})
