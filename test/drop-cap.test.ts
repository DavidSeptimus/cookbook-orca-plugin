import { assert, test } from 'orca/testing'
import { stepParts } from '../src/cook'
import { capInitial, capShape, capShift, lineCount } from '../src/drop-cap'
import { parseCooklang } from '../src/formats/cooklang'
import { parseSchemaOrg } from '../src/formats/schema-org'

/** The initial of a Cooklang recipe's first step, as the Cookbook page would draw it. */
function initial(step: string, units: 'orig' | 'metric' = 'orig'): string | null {
  const recipe = parseCooklang(`${step}\n`).recipes[0]
  return capInitial(stepParts(recipe.stepSections[0].steps[0].tokens, units))
}

test('a step starting with a capital letter gets it as its initial', () => {
  assert.equal(initial('Chop the onion and crush the garlic.'), 'C')
  assert.equal(initial('A pinch of @salt goes in.'), 'A', 'a one-letter word')
  assert.equal(initial('Élan: whisk hard.'), 'É')
  assert.equal(initial('Ñame se pela.'), 'Ñ')
})

test('a step starting with an ingredient or cookware takes the initial from its name', () => {
  assert.equal(initial('@Onions{2} go in first.'), 'O')
  assert.equal(initial('#Pan{} goes on the heat.'), 'P')
})

test('no initial where it would split a chip, a number or punctuation from its word', () => {
  assert.equal(initial('~{10%minutes} of resting makes it lighter.'), null, 'a Cooklang timer chip')
  assert.equal(initial('10 minutes of resting makes it lighter.'), null, 'a duration in the text is a chip too')
  assert.equal(initial('350°F is the oven; heat it first.'), null, 'a digit')
  assert.equal(initial('"Sweat" the onion gently.'), null, 'a straight quote')
  assert.equal(initial('“Sweat” the onion gently.'), null, 'a curly quote')
  assert.equal(initial('(Optional) toast the seeds.'), null, 'a bracket')
  assert.equal(initial('@onions{2} go in first.'), null, 'a lower-case ingredient name')
  assert.equal(initial('eggs first, then the milk.'), null, 'lower-case text')
  assert.equal(initial('I, for one, sift the flour.'), null, 'the browser would take the comma into the initial')
})

test('a letter right before a chip or ingredient is still an initial', () => {
  const parts = stepParts(parseCooklang('A @egg{1}, beaten.\n').recipes[0].stepSections[0].steps[0].tokens, 'orig')
  assert.equal(capInitial(parts), 'A')
  assert.equal(capInitial([{ kind: 'text', text: 'X' }, { kind: 'text', text: ', then' }]), null, 'punctuation in the next part')
})

test('scripts without case take an initial; empty steps do not', () => {
  assert.equal(capInitial([{ kind: 'text', text: '鍋に水を入れる。' }]), '鍋')
  assert.equal(capInitial([]), null)
  assert.equal(capInitial([{ kind: 'text', text: ' Chop' }]), null, 'a leading space')
})

test('schema.org steps follow the same rules', () => {
  const json = parseSchemaOrg(JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'Recipe',
    name: 'Toast',
    recipeInstructions: ['Toast the bread for 2 minutes.', 'Butter it.']
  })).recipes[0]
  assert.equal(capInitial(stepParts(json.stepSections[0].steps[0].tokens, 'orig')), 'T')
})

test('one line raises the initial; two or more drop it', () => {
  assert.equal(capShape(0), 'raised')
  assert.equal(capShape(1), 'raised')
  assert.equal(capShape(2), 'drop')
  assert.equal(capShape(3), 'drop')
  assert.equal(capShape(12), 'drop')
})

test('line count groups the boxes of each line, chips and all', () => {
  const lh = 26
  const line = (n: number, top = 2, height = 22) => ({ top: n * lh + top, bottom: n * lh + top + height })
  assert.equal(lineCount([]), 0)
  assert.equal(lineCount([line(0), line(0)]), 1, 'two text runs on one line')
  assert.equal(lineCount([line(0), line(0, -3, 30)]), 1, 'a taller chip on the same line')
  assert.equal(lineCount([line(0), line(1)]), 2)
  assert.equal(lineCount([line(0), line(1, -3, 30), line(1), line(2)]), 3, 'a chip on the second line')
  assert.equal(lineCount([line(2), line(0), line(1)]), 3, 'in any order')
  assert.equal(lineCount([line(0), { top: 30, bottom: 30 }]), 1, 'an empty box adds no line')
})

test('the initial sits beside its word, never past the number column', () => {
  const gutter = 43.44
  assert.equal(capShift(35.8, 8, gutter), gutter, 'a C with a drop gap fills the column')
  assert.equal(capShift(35.8, 3, gutter), 38.8, 'raised, it stays beside its word')
  assert.equal(capShift(18.6, 8, gutter), 26.6, 'a narrow I sits up to its word, as the numbers do')
  assert.equal(capShift(52, 8, gutter), gutter, 'a wide W stops at the heading’s edge')
})
