import { assert, test } from 'orca/testing'
import { readFileSync } from 'node:fs'
import { applyCooklangEdit, parseCooklang } from '../src/formats/cooklang'
import { displayName, recipeReference, scanStep } from '../src/formats/cooklang/syntax'
import { recipeIssues, stepIssues } from '../src/formats/cooklang/issues'

const sample = readFileSync(new URL('../samples/shakshuka.cook', import.meta.url), 'utf8')
const recipe = () => parseCooklang(sample).recipes[0]

/** Lines that differ between two texts of the same length in lines, for "only this changed". */
function changedLines(a: string, b: string): string[] {
  const la = a.split('\n')
  const lb = b.split('\n')
  const out: string[] = []
  for (let i = 0; i < Math.max(la.length, lb.length); i++) {
    if (la[i] !== lb[i]) {
      out.push(`${la[i] ?? '∅'} => ${lb[i] ?? '∅'}`)
    }
  }
  return out
}

test('reads metadata from YAML front matter', () => {
  const r = recipe()
  assert.equal(r.title, 'Shakshuka')
  assert.equal(r.servings, '4')
  assert.equal(r.prepTime, '10 minutes')
  assert.equal(r.cookTime, '25 minutes')
  assert.equal(r.source, 'Family notebook')
  assert.equal(r.sourceUrl, 'https://example.com/shakshuka')
  assert.deepEqual(r.tags, ['breakfast', 'vegetarian', 'one-pan'])
  assert.match(r.description, /^Eggs poached/)
})

test('reads sections, steps, ingredients, cookware, timers and notes', () => {
  const r = recipe()
  assert.deepEqual(r.stepSections.map((s) => [s.title, s.steps.length]), [['', 0], ['Sauce', 3], ['Eggs', 2]])
  assert.deepEqual(r.notes.map((n) => n.text), ['Use the ripest tomatoes you can find; tinned are fine in winter.'])
  const sauce = r.ingredientSections[1].items
  assert.deepEqual(
    sauce.map((i) => [i.quantity, i.unit, i.name, i.note]),
    [
      ['3', 'tbsp', 'olive oil', ''],
      ['1', '', 'onion', 'thinly sliced'],
      ['2', '', 'red pepper', 'seeded and sliced'],
      ['3', 'cloves', 'garlic', 'crushed'],
      ['1', 'tsp', 'ground cumin', ''],
      ['2', 'tsp', 'sweet paprika', ''],
      ['1/2', 'tsp', 'chilli flakes', ''],
      ['800', 'g', 'chopped tomatoes', ''],
      ['1', 'tsp', 'salt', '']
    ]
  )
  assert.equal(sauce[6].optional, true)
  assert.equal(sauce[8].fixed, true)
  assert.deepEqual(r.cookware, ['frying pan', 'wooden spoon'])
  const step = r.stepSections[1].steps[1]
  assert.ok(step.tokens.some((t) => t.kind === 'timer' && t.quantity === '1' && t.unit === 'minute'))
  // Comments never reach the card.
  assert.ok(!step.tokens.some((t) => t.kind === 'text' && t.text.includes('burn')))
  const eggs = r.stepSections[2].steps[0]
  assert.ok(eggs.tokens.some((t) => t.kind === 'text' && t.text.includes('\n')), 'backslash keeps a line break')
  assert.ok(r.stepSections[1].steps[2].tokens.some((t) => t.kind === 'timer' && t.name === 'sauce' && t.quantity === '10-12'))
})

test('an edit that changes nothing returns the same text', () => {
  const r = recipe()
  const same = [
    applyCooklangEdit(sample, { kind: 'meta', field: 'title', value: 'Shakshuka' }),
    applyCooklangEdit(sample, { kind: 'meta', field: 'tags', value: r.tags }),
    applyCooklangEdit(sample, { kind: 'ingredient.update', id: r.ingredientSections[1].items[1].id, value: { quantity: '1', unit: '', name: 'onion', note: 'thinly sliced' } }),
    applyCooklangEdit(sample, { kind: 'step.update', id: r.stepSections[1].steps[0].id, source: r.stepSections[1].steps[0].source })
  ]
  for (const text of same) {
    assert.equal(text, sample)
  }
})

test('changing the title touches only the title line', () => {
  const next = applyCooklangEdit(sample, { kind: 'meta', field: 'title', value: 'Green shakshuka' })
  assert.deepEqual(changedLines(sample, next), ['title: Shakshuka => title: Green shakshuka'])
  assert.equal(parseCooklang(next).recipes[0].title, 'Green shakshuka')
})

test('a value YAML would misread is quoted', () => {
  const next = applyCooklangEdit(sample, { kind: 'meta', field: 'description', value: 'Note: eggs' })
  assert.ok(next.includes('description: "Note: eggs"'))
  assert.equal(parseCooklang(next).recipes[0].description, 'Note: eggs')
})

test('a new field goes before the closing ---, an empty one is removed', () => {
  const added = applyCooklangEdit(sample, { kind: 'meta', field: 'totalTime', value: '35 minutes' })
  assert.deepEqual(changedLines(sample.split('---')[1], added.split('---')[1]).length > 0, true)
  assert.ok(added.includes('time required: 35 minutes\n---'))
  assert.equal(parseCooklang(added).recipes[0].totalTime, '35 minutes')
  const removed = applyCooklangEdit(sample, { kind: 'meta', field: 'prepTime', value: '' })
  assert.ok(!removed.includes('prep time'))
  assert.equal(removed.split('\n').length, sample.split('\n').length - 1)
})

test('tags keep the block list style', () => {
  const next = applyCooklangEdit(sample, { kind: 'meta', field: 'tags', value: ['breakfast', 'brunch'] })
  assert.ok(next.includes('tags:\n  - breakfast\n  - brunch\n---'))
})

test('nested source fields change in place', () => {
  const next = applyCooklangEdit(sample, { kind: 'meta', field: 'sourceUrl', value: 'https://example.org/x' })
  assert.deepEqual(changedLines(sample, next), ['  url: https://example.com/shakshuka =>   url: https://example.org/x'])
})

test('an ingredient quantity edit rewrites only that mention', () => {
  const r = recipe()
  const oil = r.ingredientSections[1].items[0]
  const next = applyCooklangEdit(sample, { kind: 'ingredient.update', id: oil.id, value: { ...oil, quantity: '4' } })
  assert.equal(next, sample.replace('@olive oil{3%tbsp}', '@olive oil{4%tbsp}'))
})

test('renaming an ingredient keeps its amount, note and modifiers', () => {
  const r = recipe()
  const chilli = r.ingredientSections[1].items[6]
  const next = applyCooklangEdit(sample, { kind: 'ingredient.update', id: chilli.id, value: { ...chilli, name: 'pul biber', note: 'or chilli flakes' } })
  assert.equal(next, sample.replace('@?chilli flakes{1/2%tsp}', '@?pul biber{1/2%tsp}(or chilli flakes)'))
  const salt = r.ingredientSections[1].items[8]
  const salted = applyCooklangEdit(sample, { kind: 'ingredient.update', id: salt.id, value: { ...salt, quantity: '2' } })
  assert.ok(salted.includes('@salt{=2%tsp}'), 'a locked quantity stays locked')
})

test('a single-word ingredient gains braces when it needs them', () => {
  const r = recipe()
  const bread = r.ingredientSections[2].items.find((i) => i.name === 'bread')
  assert.ok(bread)
  const next = applyCooklangEdit(sample, { kind: 'ingredient.update', id: bread.id, value: { ...bread, name: 'flat bread', quantity: '4', unit: 'pieces' } })
  assert.ok(next.includes('Serve with @flat bread{4%pieces} for dipping.'))
})

test('removing an ingredient leaves its words in the step', () => {
  const r = recipe()
  const cumin = r.ingredientSections[1].items[4]
  const next = applyCooklangEdit(sample, { kind: 'ingredient.remove', id: cumin.id })
  assert.ok(next.includes('(crushed), ground cumin, @sweet'))
  assert.ok(!parseCooklang(next).recipes[0].ingredientSections[1].items.some((i) => i.name === 'ground cumin'))
})

test('adding an ingredient to a step appends its markup before a comment', () => {
  const r = recipe()
  const step = r.stepSections[1].steps[1]
  const next = applyCooklangEdit(sample, { kind: 'ingredient.add', sectionId: 'section:1', stepId: step.id, value: { quantity: '1', unit: 'tsp', name: 'caraway', note: '' } })
  assert.ok(next.includes('Cook for ~{1%minute}. @caraway{1%tsp} -- don'))
  const fresh = applyCooklangEdit(sample, { kind: 'ingredient.add', sectionId: 'section:2', value: { quantity: '', unit: '', name: 'black pepper', note: '' } })
  assert.ok(fresh.endsWith('for dipping.\n\n@black pepper{}\n'))
})

test('steps: edit, add, remove and move keep the rest of the file', () => {
  const r = recipe()
  const [s1, s2, s3] = r.stepSections[1].steps
  const edited = applyCooklangEdit(sample, { kind: 'step.update', id: s3.id, source: 'Add the @chopped tomatoes{800%g}. Simmer for ~{15%minutes}.' })
  assert.equal(changedLines(sample, edited).length, 1)

  const added = applyCooklangEdit(sample, { kind: 'step.add', sectionId: 'section:1', afterId: s1.id, source: 'Taste.' })
  assert.equal(parseCooklang(added).recipes[0].stepSections[1].steps[1].source, 'Taste.')
  assert.equal(added.replace('\n\nTaste.', ''), sample)

  const removed = applyCooklangEdit(sample, { kind: 'step.remove', id: s2.id })
  assert.equal(parseCooklang(removed).recipes[0].stepSections[1].steps.length, 2)
  assert.ok(!removed.includes('\n\n\n'))
  assert.equal(applyCooklangEdit(removed, { kind: 'step.add', sectionId: 'section:1', afterId: 'step:0', source: s2.source }), sample)

  const moved = applyCooklangEdit(sample, { kind: 'step.move', id: s1.id, offset: 1 })
  const order = parseCooklang(moved).recipes[0].stepSections[1].steps.map((s) => s.source)
  assert.deepEqual(order, [s2.source, s1.source, s3.source])
  assert.equal(applyCooklangEdit(moved, { kind: 'step.move', id: 'step:1', offset: -1 }), sample)
  // Moving across a section boundary does nothing.
  assert.equal(applyCooklangEdit(sample, { kind: 'step.move', id: s3.id, offset: 1 }), sample)
})

test('sections and notes', () => {
  const renamed = applyCooklangEdit(sample, { kind: 'section.rename', id: 'section:1', title: 'Tomato sauce' })
  assert.deepEqual(changedLines(sample, renamed), ['= Sauce => = Tomato sauce'])
  const withSection = applyCooklangEdit(sample, { kind: 'section.add', title: 'To serve' })
  assert.ok(withSection.endsWith('for dipping.\n\n= To serve\n'))
  const note = applyCooklangEdit(sample, { kind: 'note.update', id: 'note:0', text: 'Ripe tomatoes matter.' })
  assert.deepEqual(changedLines(sample, note), ['> Use the ripest tomatoes you can find; tinned are fine in winter. => > Ripe tomatoes matter.'])
  const noNote = applyCooklangEdit(sample, { kind: 'note.remove', id: 'note:0' })
  assert.equal(parseCooklang(noNote).recipes[0].notes.length, 0)
  assert.ok(noNote.includes('---\n\n= Sauce'))
})

test('legacy >> metadata keeps its style', () => {
  const text = '>> servings: 2\n>> source: https://example.com\n\nBoil @eggs{2} for ~{7%minutes}.\n'
  const r = parseCooklang(text).recipes[0]
  assert.equal(r.servings, '2')
  assert.equal(r.sourceUrl, 'https://example.com')
  const next = applyCooklangEdit(text, { kind: 'meta', field: 'servings', value: '4' })
  assert.equal(next, text.replace('>> servings: 2', '>> servings: 4'))
  const titled = applyCooklangEdit(text, { kind: 'meta', field: 'title', value: 'Eggs' })
  assert.ok(titled.startsWith('>> servings: 2\n>> source: https://example.com\n>> title: Eggs\n'))
})

test('a file with no metadata gets front matter on its first metadata edit', () => {
  const text = 'Boil @eggs{2} for ~{7%minutes}.\n'
  assert.equal(applyCooklangEdit(text, { kind: 'meta', field: 'title', value: 'Eggs' }), '---\ntitle: Eggs\n---\n\nBoil @eggs{2} for ~{7%minutes}.\n')
  assert.equal(applyCooklangEdit('', { kind: 'step.add', sectionId: 'section:0', source: 'Boil @eggs{2}.' }), 'Boil @eggs{2}.\n')
})

test('Windows line breaks survive an edit', () => {
  const text = sample.replace(/\n/g, '\r\n')
  const r = parseCooklang(text).recipes[0]
  const next = applyCooklangEdit(text, { kind: 'step.add', sectionId: 'section:2', source: 'Eat.\nNow.' })
  assert.ok(!/[^\r]\n/.test(next))
  assert.equal(r.title, 'Shakshuka')
})

test('spec examples parse', () => {
  const text = [
    'Then add @salt and @ground black pepper{} to taste.',
    '',
    'Poke holes in @potato{2}.',
    '',
    'Place @bacon strips{1%kg} on a baking sheet and glaze with @syrup{1/2%tbsp}.',
    '',
    'Mash the potatoes with a #potato masher{}. Bake for ~{25%minutes}.',
    '',
    'Pour over with @./sauces/Hollandaise{150%g}.',
    '',
    'Crush @garlic{2-3%cloves}. Season with @salt.'
  ].join('\n')
  const r = parseCooklang(text).recipes[0]
  const items = r.ingredientSections[0].items.map((i) => [i.name, i.quantity, i.unit])
  assert.deepEqual(items, [
    ['salt', '', ''],
    ['ground black pepper', '', ''],
    ['potato', '2', ''],
    ['bacon strips', '1', 'kg'],
    ['syrup', '1/2', 'tbsp'],
    ['Hollandaise', '150', 'g'],
    ['garlic', '2-3', 'cloves']
  ])
  assert.deepEqual(r.cookware, ['potato masher'])
})

// Fragments below are from the survey of 1,301 recipes in nicholaswilde/recipes (Cookbook's
// cooklang-mistakes survey), so tolerant reading is tested against what people actually write.

const firstStep = (text: string) => parseCooklang(text).recipes[0].stepSections[0].steps[0]
const items = (text: string) => parseCooklang(text).recipes[0].ingredientSections.flatMap((s) => s.items.map((i) => [i.name, i.quantity, i.unit, i.note]))

test('a braced name runs to its { with punctuation in it, as cooklang-rs reads it', () => {
  assert.deepEqual(items('Stir in @almond butter (optional){1.5%tsp}, @butter, melted{1%Tbsp} and @brandy, Cognac, dark rum, or bourbon{1/2%cup}.'), [
    ['almond butter (optional)', '1.5', 'tsp', ''],
    ['butter, melted', '1', 'Tbsp', ''],
    ['brandy, Cognac, dark rum, or bourbon', '1/2', 'cup', '']
  ])
  assert.deepEqual(items('Add @Mrs. Cubbison\'s stuffing{1} and @tahini(optional){1%Tbsp}.'), [
    ["Mrs. Cubbison's stuffing", '1', '', ''],
    ['tahini(optional)', '1', 'Tbsp', '']
  ])
  // A scraper line that starts with a parenthesis still keeps its amount.
  assert.deepEqual(items('@(283g) milk, lukewarm, divided{1.25%cups}'), [['(283g) milk, lukewarm, divided', '1.25', 'cups', '']])
  const r = parseCooklang('Grease #8.5 x 4.5 inch loaf pans{} and a #large, heavy saucepan{}.').recipes[0]
  assert.deepEqual(r.cookware, ['8.5 x 4.5 inch loaf pans', 'large, heavy saucepan'])
  assert.deepEqual(firstStep('Grease #8.5 x 4.5 inch loaf pans{}.').tokens.map((t) => t.kind), ['text', 'cookware', 'text'])
})

test('a name without braces on its line is one word, and a comment or other markup ends a braced one', () => {
  assert.deepEqual(items('Add @salt, then the eggs.'), [['salt', '', '', '']])
  assert.deepEqual(items('Add @salt -- and pepper{1}'), [['salt', '', '', '']])
  assert.deepEqual(items('Add @salt and #pan{} then @sugar{2%tbsp}'), [['salt', '', '', ''], ['sugar', '2', 'tbsp', '']])
  // The spec's reading, and cooklang-rs's: braces later on the line close the name, sentence and all.
  assert.deepEqual(items('Season with @salt. Serve in a bowl{}.'), [['salt. Serve in a bowl', '', '', '']])
})

test('only ./ and ../ names are recipe references; a slash elsewhere is part of the name', () => {
  assert.deepEqual(items('Use @swede/rutabaga{1.5%cups}, @raisins and/or nuts{1%cup}, @./sauces/Hollandaise{150%g} and @../Base/Pizza dough{1}.'), [
    ['swede/rutabaga', '1.5', 'cups', ''],
    ['raisins and/or nuts', '1', 'cup', ''],
    ['Hollandaise', '150', 'g', ''],
    ['Pizza dough', '1', '', '']
  ])
  assert.deepEqual(parseCooklang('Bake in an #8 1/2" x 4 1/2" loaf pan{} with a #paring knife / cake tester{}.').recipes[0].cookware, ['8 1/2" x 4 1/2" loaf pan', 'paring knife / cake tester'])
})

test('the reader exposes a reference path and the name a person reads in one place', () => {
  assert.equal(recipeReference('./sauces/Hollandaise'), './sauces/Hollandaise')
  assert.equal(recipeReference('../Base/Pizza dough '), '../Base/Pizza dough')
  assert.equal(recipeReference('swede/rutabaga'), null)
  assert.equal(displayName('./sauces/Hollandaise'), 'Hollandaise')
  assert.equal(displayName('swede/rutabaga'), 'swede/rutabaga')
})

test('a note, range or second unit written inside the braces is read as the author meant', () => {
  assert.deepEqual(items('Whisk @flour{4.5%cups (540 g)}, @butter{1%Tbsp (15 g)} and @sugar{1%cup, divided}(sifted).'), [
    ['flour', '4.5', 'cups', '540 g'],
    ['butter', '1', 'Tbsp', '15 g'],
    ['sugar', '1', 'cup', 'divided, sifted']
  ])
  assert.deepEqual(items('Crush @garlic{1%to 2 cloves}.'), [['garlic', '1-2', 'cloves', '']])
  // A size and a container: the count is the quantity (none written is one), `(14.5 oz) can` the
  // unit, as a Paprika line `1 (14.5 oz) can` reads.
  const can = (amount: string) => {
    const item = parseCooklang(`Add @diced tomatoes{${amount}}.`).recipes[0].ingredientSections[0].items[0]
    return [item.quantity, item.unit]
  }
  assert.deepEqual(can('14.5%oz%can'), ['', '(14.5 oz) can'])
  assert.deepEqual(can('15%oz%can%'), ['', '(15 oz) can'])
  assert.deepEqual(can('2%15%oz%can'), ['2', '(15 oz) can'])
  assert.deepEqual(can('2%15 oz%can'), ['2', '(15 oz) can'])
  assert.deepEqual(can('15%oz%'), ['15', 'oz'])
  assert.deepEqual(can('3%large%eggs'), ['3', 'large%eggs'], 'not a size: read as written')
  // As written for a reader that wants the text: the mention's own amount is untouched.
  const step = parseCooklang('Whisk @flour{4.5%cups (540 g)}.').recipes[0].stepSections[0].steps[0]
  assert.deepEqual(step.tokens[1], { kind: 'ingredient', name: 'flour', quantity: '4.5', unit: 'cups', note: '540 g', fixed: false })
})

test('an amount with + is parts that add up, in the list and the step', () => {
  const [buttermilk] = parseCooklang('Stir in @buttermilk{3/4%cup + 1%Tbsp}.').recipes[0].ingredientSections[0].items
  assert.deepEqual(buttermilk.parts, [{ quantity: '3/4', unit: 'cup', fixed: false }, { quantity: '1', unit: 'Tbsp', fixed: false }])
  assert.equal(buttermilk.quantityEditable, false)
  const [flour] = parseCooklang('Sift @all-purpose flour{1+3/4%cup}.').recipes[0].ingredientSections[0].items
  assert.deepEqual(flour.parts, [{ quantity: '1', unit: 'cup', fixed: false }, { quantity: '3/4', unit: 'cup', fixed: false }])
  assert.deepEqual([flour.quantity, flour.unit], ['1¾', 'cups'])
  const token = parseCooklang('Sift @all-purpose flour{1+3/4%cup}.').recipes[0].stepSections[0].steps[0].tokens[1]
  assert.ok(token.kind === 'ingredient' && token.parts?.length === 2)
  // Two mentions, one with +, add up all three parts.
  const [milk] = parseCooklang('Add @milk{1%cup + 2%Tbsp}, then @milk{1%cup}.').recipes[0].ingredientSections[0].items
  assert.equal(milk.parts?.length, 3)
})

test('editing an amount read out of its unit writes it the spec’s way', () => {
  const text = 'Whisk @flour{4.5%cups (540 g)} in.'
  const flour = parseCooklang(text).recipes[0].ingredientSections[0].items[0]
  assert.equal(applyCooklangEdit(text, { kind: 'ingredient.update', id: flour.id, value: { ...flour } }), text, 'no change, no rewrite')
  assert.equal(applyCooklangEdit(text, { kind: 'ingredient.update', id: flour.id, value: { ...flour, quantity: '5' } }), 'Whisk @flour{5%cups}(540 g) in.')
  assert.equal(applyCooklangEdit(text, { kind: 'ingredient.update', id: flour.id, value: { ...flour, note: '540 g, sifted' } }), 'Whisk @flour{4.5%cups}(540 g, sifted) in.')
  assert.equal(applyCooklangEdit(text, { kind: 'ingredient.update', id: flour.id, value: { ...flour, name: 'bread flour' } }), 'Whisk @bread flour{4.5%cups (540 g)} in.', 'a rename leaves the amount as written')
})

test('amounts the card reads generously are still markup problems, saying how the card reads them', () => {
  const [can] = stepIssues('Add @black beans{15%oz%can%}.')
  assert.equal(can.kind, 'container-size')
  assert.match(can.message, /^Did you mean \{1%can\}\(15 oz\)\?/)
  assert.equal(can.fix?.text, '{1%can}(15 oz)')
  const [counted] = stepIssues('Add @black beans{2%15%oz%can}.')
  assert.match(counted.message, /^Did you mean \{2%cans\}\(15 oz\)\?/)
  const [plus] = stepIssues('Stir in @buttermilk{3/4%cup + 1%Tbsp}.')
  assert.equal(plus.kind, 'compound-amount')
  assert.match(plus.message, /^Added up here, as ¾ cup \+ 1 tbsp;/)
  const [stray] = stepIssues('Add @x{15%oz%}.')
  assert.deepEqual([stray.kind, stray.message], ['amount-typo', 'A % after the unit: did you mean {15%oz}?'])
})

test('total time is read as the total time and written back under its own key', () => {
  for (const [text, key] of [
    ['>> total time: 1 hour 30 minutes\n\nMix.', '>> total time: 2 hours'],
    ['---\ntotal time: 1 hour 30 minutes\n---\n\nMix.', 'total time: 2 hours']
  ]) {
    const r = parseCooklang(text).recipes[0]
    assert.equal(r.totalTime, '1 hour 30 minutes')
    assert.ok(applyCooklangEdit(text, { kind: 'meta', field: 'totalTime', value: '2 hours' }).includes(key))
  }
  // A file with both keeps reading the canonical one.
  assert.equal(parseCooklang('---\ntime required: 1 hour\ntotal time: 2 hours\n---\nMix.').recipes[0].totalTime, '1 hour')
})

test('metadata shows HTML entities and timer markup as the words they stand for', () => {
  const r = parseCooklang('>> source: America&#8217;s Test Kitchen\n>> cook time: 4 to ~{5%hours}\n>> servings: 2 to ~{3}\n>> total time: 5 to ~{6%weeks}\n>> tags: dips &amp; spreads\n\nMix.').recipes[0]
  assert.equal(r.source, 'America’s Test Kitchen')
  assert.equal(r.cookTime, '4 to 5 hours')
  assert.equal(r.servings, '2 to 3')
  assert.equal(r.totalTime, '5 to 6 weeks')
  assert.deepEqual(r.tags, ['dips & spreads'])
})

test('step text shows HTML entities decoded, and no space where a comment line came first', () => {
  const step = firstStep('Sift the @flour{2%cups} (spooned &amp; leveled) for the &quot;dough&quot;.')
  assert.deepEqual(step.tokens.map((t) => (t.kind === 'text' ? t.text : t.name)), ['Sift the ', 'flour', ' (spooned & leveled) for the "dough".'])
  assert.ok(step.source.includes('&amp;'), 'the source keeps what the author wrote')
  assert.deepEqual(items('Add @flour (spooned &amp; leveled){1%cup}.'), [['flour (spooned & leveled)', '1', 'cup', '']])
  // A numeric entity isn't the cookware `#8217` (Handmade Puff Pastry Rough Puff Method.cook).
  const numeric = firstStep('Roll it until it&#8217;s 1/2 inch thick, about 6&#215;12 inches, on a #board{}.')
  assert.deepEqual(numeric.tokens.map((t) => (t.kind === 'text' ? t.text : `#${t.name}`)), ['Roll it until it’s 1/2 inch thick, about 6×12 inches, on a ', '#board', '.'])
  const after = firstStep('-- Brioche Sponge\nIn a bowl, whisk @milk{1%cup}.')
  assert.deepEqual(after.tokens[0], { kind: 'text', text: 'In a bowl, whisk ' })
  // `--` stays a comment, as the spec says, even when it was meant as a dash.
  const dash = firstStep('Dip each @ladyfinger{24} into the espresso mixture -- they are quite porous -- and place them in the dish.')
  assert.deepEqual(dash.tokens.map((t) => (t.kind === 'text' ? t.text : t.name)), ['Dip each ', 'ladyfinger', ' into the espresso mixture'])
})

test('timer markup in metadata is still a markup problem, saying the card shows its words', () => {
  const [issue] = recipeIssues('>> cook time: 4 to ~{5%hours}\n\nMix.')
  assert.equal(issue.kind, 'meta-markup')
  assert.equal(issue.message, 'Timer markup in metadata: the card shows its words, other apps show the markup.')
})

test('a (note) right after a name or its braces, with no space, is its note, as cooklang-rs 0.23 reads it', () => {
  // An unbraced name is one word, and its note follows it directly.
  assert.deepEqual(items('Season with @salt(to taste) and @?pepper(fine).'), [['salt', '', '', 'to taste'], ['pepper', '', '', 'fine']])
  const step = firstStep('Season with @salt(to taste).')
  assert.deepEqual(step.tokens.map((t) => (t.kind === 'text' ? t.text : t.name)), ['Season with ', 'salt', '.'])
  const [m] = scanStep('Season with @salt(to taste).', 10).mentions
  assert.deepEqual([m.start, m.end, m.note], [22, 37, { start: 27, end: 37, text: 'to taste' }])
  // It runs to the first `)`.
  assert.deepEqual(firstStep('Add @salt(see (note)) now.').tokens.map((t) => (t.kind === 'ingredient' ? `${t.name}(${t.note})` : t.kind === 'text' ? t.text : t.name)), ['Add ', 'salt(see (note)', ') now.'])
  // Not a note: after a space, after an unbraced name's second word (survey 1.8), unclosed on its line, or a timer's.
  for (const [text, shown] of [
    ['Add @salt (to taste).', ['Add ', 'salt', ' (to taste).']],
    ['Whisk in @Dijon mustard(1 tsp).', ['Whisk in ', 'Dijon', ' mustard(1 tsp).']],
    ['Season with @salt. Serve (warm).', ['Season with ', 'salt', '. Serve (warm).']],
    ['Add @salt(to taste now.', ['Add ', 'salt', '(to taste now.']],
    ['Add @salt(to\ntaste) now.', ['Add ', 'salt', '(to taste) now.']],
    ['Simmer ~{5%min}(about).', ['Simmer ', '5 min', '(about).']]
  ] as const) {
    const s = firstStep(text)
    assert.deepEqual(s.tokens.map((t) => (t.kind === 'text' ? t.text : t.kind === 'timer' ? `${t.quantity} ${t.unit}` : t.name)), shown, text)
    assert.ok(s.tokens.every((t) => t.kind !== 'ingredient' || !t.note), text)
  }
  // After braces, as before: `@dates{1%cup} (pitted)` (survey 1.8) has none; braces later on the line take the name.
  assert.deepEqual(items('Add @dates{1%cup} (pitted) and @onion{1}(diced).'), [['dates', '1', 'cup', ''], ['onion', '1', '', 'diced']])
  assert.deepEqual(items('Add @tahini(optional){1%Tbsp}.'), [['tahini(optional)', '1', 'Tbsp', '']])
  assert.deepEqual(recipeIssues('Season with @salt(to taste).'), [])
})

test('cookware takes a (note) too, which the card shows in the step as written', () => {
  // Sourdough Discard Pizza Crust.cook
  const text = 'Cover the #pan{}(s) and let the dough rise until it\'s as thick as you like.'
  const [m] = scanStep(text, 0).mentions
  assert.deepEqual([m.kind, m.name, m.note?.text, text.slice(m.start, m.end)], ['cookware', 'pan', 's', '#pan{}(s)'])
  const r = parseCooklang(text).recipes[0]
  assert.deepEqual(r.cookware, ['pan'])
  assert.deepEqual(r.stepSections[0].steps[0].tokens.map((t) => (t.kind === 'text' ? t.text : `#${t.name}`)), ['Cover the ', '#pan', "(s) and let the dough rise until it's as thick as you like."])
  const bare = scanStep('Heat a #pan(large).', 0).mentions[0]
  assert.deepEqual([bare.name, bare.note?.text, bare.end], ['pan', 'large', 18])
})
