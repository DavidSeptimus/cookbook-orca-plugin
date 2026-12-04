import { assert, test } from 'orca/testing'
import { readFileSync } from 'node:fs'
import { findDurations, formatClock, formatDuration, stepIngredients, stepParts, timerSeconds, type StepPart } from '../src/cook'
import { parseCooklang } from '../src/formats/cooklang'
import { parsePaprika } from '../src/formats/paprika'
import { parseSchemaOrg } from '../src/formats/schema-org'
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
