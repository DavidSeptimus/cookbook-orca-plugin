import { assert, test } from 'orca/testing'
import { readFileSync } from 'node:fs'
import { findDurations, formatClock, formatDuration, stepIngredients, stepParts, timerSeconds, type StepPart } from '../src/cook'
import { parseCooklang } from '../src/formats/cooklang'
import { parsePaprika } from '../src/formats/paprika'
import { parseSchemaOrg } from '../src/formats/schema-org'
import { ingredientView } from '../src/ingredient-view'
import { allSteps, type Step } from '../src/model'
import type { UnitMode } from '../src/units'

const cook = parseCooklang(readFileSync(new URL('../samples/shakshuka.cook', import.meta.url), 'utf8')).recipes[0]
const json = parseSchemaOrg(readFileSync(new URL('../samples/banana-bread.recipe.json', import.meta.url), 'utf8')).recipes[0]

test('timer lengths from Cooklang timers; ranges start low', () => {
  assert.equal(timerSeconds('8', 'minutes'), 480)
  assert.equal(timerSeconds('10-12', 'minutes'), 600)
  assert.equal(timerSeconds('1/2', 'hour'), 1800)
  assert.equal(timerSeconds('90', 's'), 90)
  assert.equal(timerSeconds('some', 'minutes'), null)
  assert.equal(timerSeconds('5', 'cups'), null)
})

test('durations in prose become timers', () => {
  const secs = (t: string) => findDurations(t).map((d) => d.seconds)
  assert.deepEqual(secs('Cool for 10 minutes, then bake for 55–65 minutes.'), [600, 3300])
  assert.deepEqual(secs('Chill for 30 mins and rest 1 hour 15 minutes'), [1800, 4500])
  assert.deepEqual(secs('Simmer for an hour'), [3600])
  assert.deepEqual(secs('Microwave 90 seconds'), [90])
  assert.deepEqual(secs('a 30-minute rest'), [1800])
  assert.deepEqual(secs('Bake at 190°C in a 23 cm tin'), [])
  assert.deepEqual(secs('Add 2 eggs'), [])
  assert.deepEqual(secs('Bake for an hour and a half'), [5400])
  assert.deepEqual(secs('Bake for 2 hours and a half'), [9000])
  assert.deepEqual(secs('Rest for half an hour, then a half-hour more'), [1800, 1800])
  assert.deepEqual(secs('Leave for half a minute'), [30])
  assert.deepEqual(secs('Cook for 1 h 30 m'), [5400])
  assert.deepEqual(secs('Prove 1h30m, then 2 h'), [5400, 7200])
  assert.deepEqual(secs('Braise 1½ hours'), [5400])
  assert.deepEqual(secs('Walk 30 m to the shop'), [], 'a lone m could be metres')
  assert.deepEqual(secs('Use 4 hands and an h-shaped tin'), [])
  const text = 'Cook for 6 minutes, until set.'
  const [d] = findDurations(text)
  assert.equal(text.slice(d.start, d.end), '6 minutes')
  // `between N and M` is a range from its number on, not a timer for the high end.
  const between = 'Let rise between 2 and 4 hours.'
  const [b] = findDurations(between)
  assert.equal(between.slice(b.start, b.end), '2 and 4 hours')
  assert.equal(b.seconds, 7200)
  assert.deepEqual(secs('Stir 2 and 4 minutes later'), [240], 'and joins a range only after between')
})

/** A Cooklang step as the card draws it: chips in brackets with their seconds. */
const drawn = (source: string) =>
  stepParts(parseCooklang(source).recipes[0].stepSections[0].steps[0].tokens, 'orig')
    .map((p) => (p.kind === 'timer' ? `[${p.text}|${p.seconds}]` : p.kind === 'text' ? p.text : p.name))
    .join('')

test('a range written around a timer is one range on the card, counting down from its low end', () => {
  // Fragments from the survey of 1,301 recipes, where this is the commonest mistake (645 files).
  assert.equal(drawn('Bake for 55 to ~{65%minutes}.'), 'Bake for [55–65 minutes|3300].')
  assert.equal(drawn('Ferment at room temperature for 12 to ~{18%hours}.'), 'Ferment at room temperature for [12–18 hours|43200].')
  assert.equal(drawn('Beat 8 to ~{10%minutes} at medium-low speed.'), 'Beat [8–10 minutes|480] at medium-low speed.')
  assert.equal(drawn('Cook for 1 1/2 to ~{2%hours}, or 2.5 to ~{3%hours}.'), 'Cook for [1½–2 hours|5400], or [2.5–3 hours|9000].')
  assert.equal(drawn('Simmer 10-~{12%minutes}, then 3–~{4%minutes}.'), 'Simmer [10–12 minutes|600], then [3–4 minutes|180].')
  assert.equal(drawn('It may take between 10 and ~{15%minutes} more.'), 'It may take [10–15 minutes|600] more.')
  assert.equal(drawn('Whisk for about ~{3%minutes} to ~{5%minutes}.'), 'Whisk for about [3–5 minutes|180].')
  // Not a range: a high end below the low, different units, or a written range already.
  assert.equal(drawn('Bake at 180 - ~{20%minutes}.'), 'Bake at 180 - [20 minutes|1200].')
  assert.equal(drawn('Rest ~{45%minutes} to ~{1%hour}.'), 'Rest [45 minutes|2700] to [1 hour|3600].')
  assert.equal(drawn('Bake 50 to ~{55-60%minutes}.'), 'Bake 50 to [55–60 minutes|3300].')
  // The source is untouched: Edit still shows what the author wrote.
  assert.equal(parseCooklang('Bake for 55 to ~{65%minutes}.').recipes[0].stepSections[0].steps[0].source, 'Bake for 55 to ~{65%minutes}.')
})

test('clock and duration labels', () => {
  assert.equal(formatClock(65), '1:05')
  assert.equal(formatClock(3725), '1:02:05')
  assert.equal(formatClock(-3), '0:00')
  assert.equal(formatDuration(600), '10 min')
  assert.equal(formatDuration(4500), '1 h 15 min')
  assert.equal(formatDuration(45), '45 s')
})

test('a Cooklang step lists its own mentions with their amounts', () => {
  const steps = allSteps(cook)
  assert.deepEqual(stepIngredients(cook, steps[0]).map((i) => [i.quantity, i.unit, i.name]), [
    ['3', 'tbsp', 'olive oil'],
    ['1', '', 'onion'],
    ['2', '', 'red pepper']
  ])
  const third = stepIngredients(cook, steps[2])
  assert.deepEqual(third.map((i) => [i.name, i.fixed]), [['chopped tomatoes', false], ['salt', true]])
  assert.equal(third[0].section, 'Sauce')
})

test('plain-text steps match ingredient names, including by their last word', () => {
  const steps = allSteps(json)
  assert.deepEqual(stepIngredients(json, steps[1]).map((i) => i.name), ['unsalted butter'])
  assert.deepEqual(stepIngredients(json, steps[2]).map((i) => i.name), [
    'unsalted butter',
    'very ripe bananas',
    'light brown sugar',
    'large eggs',
    'vanilla extract',
    'plain flour',
    'baking soda',
    'fine salt'
  ])
  assert.deepEqual(stepIngredients(json, steps[3]).map((i) => i.name), ['demerara sugar'])
  assert.deepEqual(stepIngredients(json, steps[0]).map((i) => i.name), [], '"baking paper" is not baking soda')
})

/** What the Recipe view and Cook mode draw for each step's timers: shown text and seconds. */
function timers(steps: Step[], units: UnitMode = 'orig'): [string, number | null][][] {
  return steps.map((step) =>
    stepParts(step.tokens, units)
      .filter((p): p is Extract<StepPart, { kind: 'timer' }> => p.kind === 'timer')
      .map((p) => [p.text, p.seconds])
  )
}

/** The step as plain shown text, to check what didn't become a timer. */
function shown(step: Step, units: UnitMode = 'orig'): string {
  return stepParts(step.tokens, units).map((p) => (p.kind === 'text' || p.kind === 'timer' ? p.text : p.name)).join('')
}

test('Recipe view timers: schema.org JSON steps', () => {
  const steps = allSteps(json)
  assert.deepEqual(timers(steps), [
    [],
    [['10 minutes', 600]],
    [],
    [['55–65 minutes', 3300]],
    [['15 minutes', 900]]
  ])
  assert.match(shown(steps[0]), /175°C .*900 g loaf tin/, 'temperature and tin size stay text')
})

test('Recipe view timers: Paprika steps, not temperatures or lengths', async () => {
  const tart = (await parsePaprika(new Uint8Array(readFileSync(new URL('../samples/lemon-tart.paprikarecipe', import.meta.url))))).recipes[0]
  const steps = allSteps(tart)
  assert.deepEqual(timers(steps), [
    [],
    [['30 minutes', 1800]],
    [['15 minutes', 900], ['5 minutes', 300]],
    [],
    [['30–35 minutes', 1800]],
    []
  ])
  assert.match(shown(steps[1]), /line a 23 cm tart tin/)
  assert.match(shown(steps[2]), /Blind bake at 190°C for/)
})

test('Recipe view timers follow Units but never scale or convert', async () => {
  const tart = (await parsePaprika(new Uint8Array(readFileSync(new URL('../samples/lemon-tart.paprikarecipe', import.meta.url))))).recipes[0]
  const steps = allSteps(tart)
  for (const units of ['us', 'metric'] as const) {
    assert.deepEqual(timers(steps, units), timers(steps), `times stay as written in ${units}`)
  }
  const us = shown(steps[2], 'us')
  assert.ok(!us.includes('190°C'), 'the temperature converts')
  assert.match(us, /for 15 minutes, then .* for 5 minutes more/)
  assert.deepEqual(timers(allSteps(json), 'us'), timers(allSteps(json)))
})

test('Recipe view timers: Cooklang ~{} timers and durations in its text', () => {
  const steps = allSteps(cook)
  assert.deepEqual(timers(steps), [
    [['8 minutes', 480]],
    [['1 minute', 60]],
    [['10–12 minutes', 600]],
    [['6 minutes', 360]],
    []
  ])
  const named = stepParts(steps[2].tokens, 'orig').find((p) => p.kind === 'timer')
  assert.equal(named?.kind === 'timer' && named.name, 'sauce')
  const untimed = stepParts([{ kind: 'timer', name: 'rest', quantity: 'a while', unit: '' }], 'orig')
  assert.deepEqual(untimed, [{ kind: 'timer', text: 'a while', name: 'rest', seconds: null }])
  const prose = stepParts([{ kind: 'text', text: 'Rest for 20 minutes in a 20 cm tin at 180°C.' }], 'orig')
  assert.deepEqual(prose.map((p) => p.kind), ['text', 'timer', 'text'])
})

test('timer labels keep date hyphens and dash ranges', () => {
  const parts = stepParts([{ kind: 'text', text: 'Started 2024-01-15: bake 30-35 minutes.' }], 'orig')
  assert.deepEqual(parts, [
    { kind: 'text', text: 'Started 2024-01-15: bake ' },
    { kind: 'timer', text: '30–35 minutes', name: '', seconds: 1800 },
    { kind: 'text', text: '.' }
  ])
})

test('timer markup typed without its sigil is a timer on the card, with no braces or % showing', () => {
  // Fragments from the survey: braces without `~` (13 files), `%` without braces (10), temperatures in braces (16).
  assert.equal(drawn('Simmer about {5%minutes}, then for {20%minutes} before transferring.'), 'Simmer about [5 minutes|300], then for [20 minutes|1200] before transferring.')
  assert.equal(drawn('Rise until puffy, about 1%hour. Bake the bread for 20%minutes, stirring every 30 %minutes.'), 'Rise until puffy, about [1 hour|3600]. Bake the bread for [20 minutes|1200], stirring every [30 minutes|1800].')
  assert.equal(drawn('Preheat oven to {350%°F}.'), 'Preheat oven to 350°F.')
  assert.equal(stepParts([{ kind: 'text', text: 'Heat to {180%°C}.' }], 'us').map((p) => (p.kind === 'text' ? p.text : '')).join(''), 'Heat to 350°F.')
  // A doubled `{}` after a mention and a doubled `~` before a timer show as nothing.
  assert.equal(drawn('Use a #mixing #bowl{}{} and stir for ~~{3%minutes}.'), 'Use a mixing bowl and stir for [3 minutes|180].')
  // A percentage and other units in braces stay as written.
  assert.equal(drawn('Until increased by 50%, about ~{1%hour}. Divide into {10%pieces}.'), 'Until increased by 50%, about [1 hour|3600]. Divide into {10%pieces}.')
})

test('amounts written with extra text in the unit scale as the author meant', () => {
  const shown = (source: string, factor: number, mode: UnitMode = 'orig') => {
    const item = parseCooklang(source).recipes[0].ingredientSections[0].items[0]
    const v = ingredientView(item, factor, mode)
    return [v.amount.text, v.note].filter(Boolean).join(' · ')
  }
  // Survey fragments: the weight in the unit scales with it (it showed `2 Tbsp (15 g)`), the range
  // in the unit is a range (it showed `2 to 2 cloves`), the can keeps its size.
  assert.equal(shown('Add @butter{1%Tbsp (15 g)}.', 2), '2 tbsp (30 g)')
  assert.equal(shown('Crush @garlic{1%to 2 cloves}.', 2), '2–4 cloves')
  // A container's count scales and its size converts, but the size never scales.
  assert.equal(shown('Add @diced tomatoes{14.5%oz%can}.', 1), '14.5 oz can')
  assert.equal(shown('Add @black beans{15%oz%can%}.', 2), '2 (15 oz) cans')
  assert.equal(shown('Add @black beans{15%oz%can}.', 1, 'metric'), '425 g can')
  assert.equal(shown('Add @black beans{1%15%oz%can}.', 1), '1 (15 oz) can')
  assert.equal(shown('Add @black beans{2%15%oz%can}.', 2, 'metric'), '4 (425 g) cans')
  assert.equal(shown('Add @cake mix{12%oz%pkg}.', 2), '2 (12 oz) pkgs')
  // The spec's form, a size in the note: only the count scales; the size converts.
  assert.equal(shown('Add @black beans{1%can}(15 oz).', 1), '1 can (15 oz)')
  assert.equal(shown('Add @black beans{1%can}(15 oz).', 2), '2 cans (15 oz)')
  assert.equal(shown('Add @black beans{1%can}(15 oz).', 2, 'metric'), '2 cans (425 g)')
  assert.equal(shown('Add @yogurt{1%container}(5.3 oz, plain).', 2), '2 containers (5.3 oz) · plain')
  assert.equal(shown('Add @flour{1%cup}(120 g).', 2), '2 cups (240 g)', 'a measure’s equivalent still scales')
  assert.equal(shown('Stir in @buttermilk{3/4%cup + 1%Tbsp}.', 1), '¾ cup + 1 tbsp')
  assert.equal(shown('Sift @all-purpose flour{1+3/4%cup}.', 2), '3½ cups')
  assert.equal(shown('Whisk @sugar{1%cup, divided}.', 1), '1 cup · divided')
})
