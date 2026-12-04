// Markup problems (src/formats/cooklang/issues.ts), on fragments of real recipes: a collection of
// 1,301 Cooklang files converted from the web, surveyed for the mistakes their authors made.
import { assert, test } from 'orca/testing'
import { applyCooklangEdit, parseCooklang } from '../src/formats/cooklang'
import { applyFixes, recipeIssues, stepIssues, type IssueKind } from '../src/formats/cooklang/issues'

/** Each problem as `kind:underlined text`. */
function found(text: string): string[] {
  return stepIssues(text).map((i) => `${i.kind}:${text.slice(i.start, i.end)}`)
}

/** The step with every fix of `kind` applied. */
function fixed(text: string, kind?: IssueKind): string {
  return applyFixes(text, stepIssues(text).filter((i) => !kind || i.kind === kind))
}

function kinds(text: string): IssueKind[] {
  return stepIssues(text).map((i) => i.kind)
}

// ---------------------------------------------------------------- fixes

test('a range written before its timer becomes the timer’s range', () => {
  assert.deepEqual(found('Bake for 55 to ~{65%minutes}, until golden.'), ['timer-range:55 to ~{65%minutes}'])
  assert.equal(fixed('Bake for 55 to ~{65%minutes}, until golden.'), 'Bake for ~{55-65%minutes}, until golden.')
  assert.equal(fixed('Let rise for 12 to ~{18%hours}.'), 'Let rise for ~{12-18%hours}.')
  assert.equal(fixed('Beat 8 to ~{10%minutes} at medium-low speed.'), 'Beat ~{8-10%minutes} at medium-low speed.')
  assert.equal(fixed('Simmer for 30-~{35%minutes}.'), 'Simmer for ~{30-35%minutes}.')
  assert.equal(fixed('Braise for between 2 and ~{4%hours}.'), 'Braise for ~{2-4%hours}.')
  assert.equal(fixed('Rest 5 to ~rest{10%minutes}.'), 'Rest ~rest{5-10%minutes}.')
  assert.match(stepIssues('Bake for 55 to ~{65%minutes}.')[0].message, /~\{55-65%minutes\}/)
})

test('a range timer, or numbers that aren’t a range, are left alone', () => {
  assert.deepEqual(found('Bake for ~{55-65%minutes}.'), [])
  assert.deepEqual(found('Turn 3 to ~{2%minutes} more.'), [], 'the low end must be lower')
  assert.deepEqual(found('Step 1.5 to ~{2%hours}'), ['timer-range:1.5 to ~{2%hours}'])
  assert.deepEqual(found('Cut into 1/2 to ~{1%hour}'), ['timer-range:1/2 to ~{1%hour}'])
  assert.deepEqual(found('Use 350 ~{20%minutes}'), [])
})

test('“optional” in a name or amount becomes the @? marker', () => {
  assert.deepEqual(found('Add @almond butter (optional){1.5%tsp}.'), ['optional-name:@almond butter (optional)'])
  assert.equal(fixed('Add @almond butter (optional){1.5%tsp}.'), 'Add @?almond butter{1.5%tsp}.')
  assert.equal(fixed('Top with @vanilla ice cream{optional}.'), 'Top with @?vanilla ice cream{}.')
  assert.equal(fixed('Stir in @tahini(optional){1%Tbsp}.'), 'Stir in @?tahini{1%Tbsp}.')
  assert.equal(fixed('Garnish with @parsley, optional{}.'), 'Garnish with @?parsley{}.')
  assert.equal(fixed('Add @?water (optional){}.'), 'Add @?water{}.')
  assert.equal(fixed('Line a #baking sheet (optional){}.'), 'Line a #?baking sheet{}.')
})

test('a timer without its ~ gets one', () => {
  assert.equal(fixed('Knead for about {5%minutes}.'), 'Knead for about ~{5%minutes}.')
  assert.equal(fixed('Rest for {20%minutes} before transferring.'), 'Rest for ~{20%minutes} before transferring.')
  assert.equal(fixed('Let rise about 1%hour.'), 'Let rise about ~{1%hour}.')
  assert.equal(fixed('Bake the bread for 20%minutes.'), 'Bake the bread for ~{20%minutes}.')
  assert.equal(fixed('Stir every 30 %minutes over 2 %hours.'), 'Stir every ~{30%minutes} over ~{2%hours}.')
  assert.deepEqual(found('Add @flour{20%g} and 20% whole wheat.'), [])
})

test('a temperature in braces becomes plain text', () => {
  assert.deepEqual(found('Preheat oven to {350%°F}.'), ['temperature:{350%°F}'])
  assert.equal(fixed('Preheat oven to {350%°F}.'), 'Preheat oven to 350°F.')
  assert.equal(fixed('Heat to {180%degrees C}.'), 'Heat to 180 degrees C.')
})

test('a note written inside the unit moves after the braces', () => {
  assert.equal(fixed('Add @bread flour{4.5%cups (540 g)}.'), 'Add @bread flour{4.5%cups}(540 g).')
  assert.equal(fixed('Add @cream cheese{1%pkg (8 oz)}, softened.'), 'Add @cream cheese{1%pkg}(8 oz), softened.')
  assert.equal(fixed('Add @sugar{1%cup, divided}.'), 'Add @sugar{1%cup}(divided).')
  assert.equal(fixed('Add @salt{=1%tsp (6 g)}.'), 'Add @salt{=1%tsp}(6 g).')
  // A note already there: no fix, it would have to merge the two.
  const both = stepIssues('Add @sugar{1%cup, divided}(sifted).')
  assert.deepEqual(both.map((i) => [i.kind, !!i.fix]), [['note-in-unit', false]])
})

test('a container size in the unit becomes a count of containers with the size in the note', () => {
  assert.deepEqual(found('Add @diced tomatoes{14.5%oz%can}.'), ['container-size:{14.5%oz%can}'])
  assert.equal(fixed('Add @diced tomatoes{14.5%oz%can}.'), 'Add @diced tomatoes{1%can}(14.5 oz).')
  assert.equal(fixed('Add @chickpeas{15%oz%can%}.'), 'Add @chickpeas{1%can}(15 oz).')
  assert.equal(fixed('Add @chickpeas{2%15%oz%can}.'), 'Add @chickpeas{2%cans}(15 oz).')
  assert.equal(fixed('Add @chickpeas{15%oz%can}(drained).'), 'Add @chickpeas{1%can}(15 oz, drained).')
  assert.equal(fixed('Add @yellow cake mix{=18.5%oz%pkg}.'), 'Add @yellow cake mix{=1%pkg}(18.5 oz).')
  assert.match(stepIssues('Add @diced tomatoes{14.5%oz%can}.')[0].message, /\{1%can\}\(14\.5 oz\)/)
})

test('doubled markup loses the extra characters', () => {
  assert.equal(fixed('Cook for ~~{3%minutes}.'), 'Cook for ~{3%minutes}.')
  assert.deepEqual(found('In a #mixing #bowl{}{}, whisk.'), ['doubled-markup:#mixing #bowl{}{}'])
  assert.equal(fixed('In a #mixing #bowl{}{}, whisk.'), 'In a #mixing bowl{}, whisk.')
  assert.equal(fixed('Grease a #loaf #pan{}{}.'), 'Grease a #loaf pan{}.')
  assert.equal(fixed('Add @salt{1%tsp}{} and stir.'), 'Add @salt{1%tsp} and stir.')
})

test('a timer closed with ) is closed with }', () => {
  assert.deepEqual(kinds('Simmer about 15 to ~{20%minutes).'), ['timer-paren'])
  assert.equal(fixed('Simmer about 15 to ~{20%minutes).'), 'Simmer about 15 to ~{20%minutes}.')
  // Fixed, it's a range outside its timer, the next fix.
  assert.equal(fixed(fixed('Simmer about 15 to ~{20%minutes).')), 'Simmer about ~{15-20%minutes}.')
})

test('-- used as a dash becomes —, one at a time', () => {
  const spatula = 'Stir with a #rubber spatula{} -- don’t whisk—making sure to scrape the bottom of the pan.'
  assert.deepEqual(kinds(spatula), ['dash-comment'])
  assert.equal(fixed(spatula), 'Stir with a #rubber spatula{} — don’t whisk—making sure to scrape the bottom of the pan.')
  const tiramisu = 'Dip each @ladyfinger{24} into the espresso mixture -- they are quite porous and will fall apart if left in the liquid too long -- and place them rounded side up at the bottom of the baking dish.'
  assert.deepEqual(kinds(tiramisu), ['dash-comment', 'dash-comment'])
  assert.equal(fixed(tiramisu), 'Dip each @ladyfinger{24} into the espresso mixture — they are quite porous and will fall apart if left in the liquid too long — and place them rounded side up at the bottom of the baking dish.')
  // A comment that is meant as one: on its own line, or not prose.
  assert.deepEqual(found('-- don’t forget the salt\nAdd @salt{}.'), [])
  assert.deepEqual(found('Bake ~{20%minutes}. -- Check at 15'), [])
  // After a finished sentence it's a comment as meant (samples/shakshuka.cook).
  assert.deepEqual(found('Cook for ~{1%minute}. -- don’t let the spices burn'), [])
})

test('headings written as comments or steps become sections', () => {
  assert.deepEqual(found('-- Brioche Sponge\nIn a bowl, mix @flour{1%cup}.'), ['comment-heading:-- Brioche Sponge'])
  assert.equal(fixed('-- Brioche Sponge\nIn a bowl, mix @flour{1%cup}.'), '= Brioche Sponge\nIn a bowl, mix @flour{1%cup}.')
  assert.deepEqual(found('-- Adapted from a book my aunt had'), [])
  assert.deepEqual(found('-- Source: Serious Eats'), [])
  assert.equal(fixed('TO MAKE THE MILK CHOCOLATE GANACHE GLAZE:'), '= TO MAKE THE MILK CHOCOLATE GANACHE GLAZE')
  assert.equal(fixed('If Using Dried Chipotle Peppers:'), '= If Using Dried Chipotle Peppers')
  assert.deepEqual(found('Whisk together:\n@flour{1%cup}'), [], 'two lines: a step that introduces a list')
})

test('a tip written as a step becomes a note, when it has no markup', () => {
  const tip = 'Tip: Substitute an equal amount of all-purpose flour for a softer crust.'
  assert.deepEqual(found(tip), ['tip-step:Tip:'])
  assert.equal(fixed(tip), `> ${tip}`)
  assert.equal(fixed('Note: Oven should be off\nwhen the pot goes in.'), '> Note: Oven should be off\n> when the pot goes in.')
  // With markup a note would show the markup as written: flagged, not fixed.
  const marked = stepIssues('Variation: To make cheddar bread, add @cheddar{1%cup}.')
  assert.deepEqual(marked.map((i) => [i.kind, !!i.fix]), [['tip-step', false]])
})

test('HTML entities decode, unless they would become markup', () => {
  assert.equal(fixed('Measure the flour (spooned &amp; leveled).'), 'Measure the flour (spooned & leveled).')
  assert.equal(fixed('From America&#8217;s Test Kitchen.'), 'From America’s Test Kitchen.')
  assert.equal(fixed('Make the &quot;dough&quot;.'), 'Make the "dough".')
  const at = stepIssues('Email me &#64; home.')
  assert.deepEqual(at.map((i) => [i.kind, !!i.fix]), [['html-entity', false]])
  assert.deepEqual(found('Salt &c.'), [])
})

// ---------------------------------------------------------------- flags without a fix

test('what can’t be rewritten exactly is flagged without a fix', () => {
  const flagged = (text: string) => stepIssues(text).map((i) => [i.kind, !!i.fix])
  assert.deepEqual(flagged('Add @buttermilk{3/4%cup + 1%Tbsp}.'), [['compound-amount', false]])
  assert.deepEqual(flagged('Add @all-purpose flour{1+3/4%cup}.'), [['compound-amount', false]])
  assert.deepEqual(flagged('Add @butter, melted{1%Tbsp}.'), [['comma-name', false]])
  assert.deepEqual(flagged('Add @raisins (alternative){99%g}.'), [['note-in-name', false]])
  assert.deepEqual(flagged('@(283g) milk, lukewarm, divided{1.25%cups}'), [['amount-in-name', false]])
  assert.deepEqual(flagged('1 @/4 cup (50g) granulated sugar{1}'), [['amount-in-name', false]])
  assert.deepEqual(flagged('Heat @whole milk{l%gal}.'), [['amount-typo', false]])
  assert.deepEqual(flagged('Add @salt{1pinch}.'), [['amount-typo', false]])
  assert.deepEqual(flagged('Add @cocoa{1/4%}.'), [['amount-typo', false]])
  assert.deepEqual(flagged('Add @garlic{1%to 2 cloves}.'), [['range-in-unit', false]])
  assert.deepEqual(flagged('Add 1 to @milk{2%Tbsp}.'), [['amount-range', false]])
  assert.deepEqual(flagged('Preheat the #oven{375°F}.'), [['cookware-amount', false]])
  assert.deepEqual(flagged('Divide the dough into {10%pieces} (about {100%g} each).'), [['bare-braces', false], ['bare-braces', false]])
  assert.deepEqual(flagged('Fit the #paddle attachment}|'), [['stray-brace', false]])
  assert.deepEqual(flagged('Add @lukewarm water{0.75 to ~{0.875%cups}} (198 g).'), [['stray-brace', false], ['stray-brace', false]])
  assert.deepEqual(flagged('Mix the water and\u200byeast.'), [['zero-width', false]])
})

test('an ingredient list written as one step is flagged once', () => {
  const list = '@bread flour{4%cups}\n@salt{2%tsp}\n@yeast{1%tsp}\n@water{1.5%cups}'
  assert.deepEqual(found(list), ['ingredient-list-step:@bread flour{4%cups}'])
})

// ---------------------------------------------------------------- not problems

test('valid markup, style and half-typed markup are not problems', () => {
  for (const text of [
    'Warm the @olive oil{3%tbsp} gently.',
    'Bake for ~{55-65%minutes}.',
    'Add @?almond butter{1.5%tsp}.',
    'Add @dates{1%cup} (pitted).',
    'Grease a #9"x 5" loaf pan{}.',
    'Pour in 2 cups @milk{2%cups}.',
    'Season with @salt{to taste}.',
    'Grease two #8.5 x 4.5 inch loaf pans{}.',
    'Add @swede/rutabaga{1.5%cups}.',
    'Add @Mrs. Cubbison’s stuffing{1}.',
    'Make @./sauces/Hollandaise{150%g}.',
    'Add @dough{1/2%cup|250%ml}.',
    'Add @olive oil{3',
    'Add @flour{2%',
    'Bake for about ~{20%',
    'Cook @rice{1%cup}. -- Or quinoa',
    '[- an old note, kept for later -]'
  ]) {
    assert.deepEqual(found(text), [], text)
  }
})

// ---------------------------------------------------------------- the whole file

const recipe = `>> title: Pretzel Buns
>> total time: 5 to ~{6%weeks}
>> time required: None minutes
>> source: America&#8217;s Test Kitchen

-- Dough
Add @bread flour{4.5%cups (540 g)} to a bowl.

Bake for 15 to ~{18%minutes}, then 10 to ~{12%minutes} more.

> Serve warm &amp; fresh.

---
comments: true
---
`

test('a file’s problems cover its steps, comments, notes and metadata', () => {
  const issues = recipeIssues(recipe)
  assert.deepEqual(
    issues.map((i) => `${i.kind}:${recipe.slice(i.start, i.end)}`),
    [
      'meta-markup:5 to ~{6%weeks}',
      'meta-placeholder:None minutes',
      'html-entity:&#8217;',
      'comment-heading:-- Dough',
      'note-in-unit:{4.5%cups (540 g)}',
      'timer-range:15 to ~{18%minutes}',
      'timer-range:10 to ~{12%minutes}',
      'html-entity:&amp;',
      'stray-front-matter:---'
    ]
  )
})

test('fixing every problem of one kind is one edit, and only that kind changes', () => {
  const next = applyCooklangEdit(recipe, { kind: 'markup.fix', issue: 'timer-range' })
  assert.match(next, /Bake for ~\{15-18%minutes\}, then ~\{10-12%minutes\} more\./)
  assert.equal(next.replace('15 to ~{18', '~{15-18').length, next.length)
  assert.deepEqual(recipeIssues(next).filter((i) => i.kind === 'timer-range'), [])
  assert.equal(recipeIssues(next).length, recipeIssues(recipe).length - 2)
  // Everything else is as written.
  assert.equal(next.replace('~{15-18%minutes}, then ~{10-12%minutes}', '15 to ~{18%minutes}, then 10 to ~{12%minutes}'), recipe)
  const entities = applyCooklangEdit(recipe, { kind: 'markup.fix', issue: 'html-entity' })
  assert.match(entities, /America’s Test Kitchen/)
  assert.match(entities, /> Serve warm & fresh\./)
  assert.equal(parseCooklang(entities).recipes[0].source, 'America’s Test Kitchen')
  // A kind with no fix changes nothing.
  assert.equal(applyCooklangEdit(recipe, { kind: 'markup.fix', issue: 'meta-markup' }), recipe)
})

test('fixed sections and notes read as sections and notes', () => {
  const text = '-- Brioche Sponge\nMix @flour{1%cup}.\n\nTip: Chill it overnight.\n'
  const next = applyCooklangEdit(applyCooklangEdit(text, { kind: 'markup.fix', issue: 'comment-heading' }), { kind: 'markup.fix', issue: 'tip-step' })
  assert.equal(next, '= Brioche Sponge\nMix @flour{1%cup}.\n\n> Tip: Chill it overnight.\n')
  const r = parseCooklang(next).recipes[0]
  assert.deepEqual(r.stepSections.map((s) => [s.title, s.steps.length]), [['', 0], ['Brioche Sponge', 1]])
  assert.deepEqual(r.notes.map((n) => n.text), ['Tip: Chill it overnight.'])
})

test('overlapping fixes: the first wins, and the text is otherwise unchanged', () => {
  const text = 'abcdef'
  assert.equal(
    applyFixes(text, [
      { kind: 'doubled-markup', start: 1, end: 3, message: '', fix: { start: 1, end: 3, text: 'X' } },
      { kind: 'doubled-markup', start: 2, end: 4, message: '', fix: { start: 2, end: 4, text: 'Y' } },
      { kind: 'doubled-markup', start: 4, end: 5, message: '' }
    ]),
    'aXdef'
  )
})

test('CRLF files keep their line endings through a fix', () => {
  const text = '-- Pastry Cream\r\nWhisk @milk{2%cups} for 3 to ~{5%minutes}.\r\n'
  assert.equal(applyCooklangEdit(text, { kind: 'markup.fix', issue: 'timer-range' }), '-- Pastry Cream\r\nWhisk @milk{2%cups} for ~{3-5%minutes}.\r\n')
  assert.equal(applyCooklangEdit(text, { kind: 'markup.fix', issue: 'comment-heading' }), '= Pastry Cream\r\nWhisk @milk{2%cups} for 3 to ~{5%minutes}.\r\n')
})
