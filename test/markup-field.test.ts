// The Edit view's Cooklang step fields: the markup's colours (src/formats/cooklang/highlight.ts)
// and the completions after @, # and % (src/completion.ts). The DOM around them
// (editor/markup-field.ts) only draws what these return.
import { assert, test } from 'orca/testing'
import { applyInsertion, completionContext, completionKey, initialActive, insertion, isMarkupName, rankNames, rankUnits, recipeNames, type CompletionContext } from '../src/completion'
import { highlightPieces, highlightSpans, type HighlightKind } from '../src/formats/cooklang/highlight'
import { stepIssues } from '../src/formats/cooklang/issues'
import { scanStep } from '../src/formats/cooklang/syntax'
import { nameMatcher } from '../src/search'

/** Each coloured run as `kind:text`, in order. */
function runs(text: string): string[] {
  return highlightSpans(text).map((s) => `${s.kind}:${text.slice(s.start, s.end)}`)
}

// ---------------------------------------------------------------- colours

test('an ingredient colours its sigil, name, quantity and unit; braces, % and = are muted', () => {
  assert.deepEqual(runs('Warm the @olive oil{3%tbsp} gently.'), ['ingredient:@olive oil', 'punct:{', 'ingredient:3', 'punct:%', 'ingredient:tbsp', 'punct:}'])
  assert.deepEqual(runs('@salt{=1%tsp}'), ['ingredient:@salt', 'punct:{', 'punct:=', 'ingredient:1', 'punct:%', 'ingredient:tsp', 'punct:}'])
  assert.deepEqual(runs('@egg{6}'), ['ingredient:@egg', 'punct:{', 'ingredient:6', 'punct:}'])
  assert.deepEqual(runs('@bread for dipping'), ['ingredient:@bread'])
  assert.deepEqual(runs('@?chilli flakes{1/2%tsp}'), ['ingredient:@?chilli flakes', 'punct:{', 'ingredient:1/2', 'punct:%', 'ingredient:tsp', 'punct:}'])
})

test('a note after the amount is muted, parentheses and all', () => {
  assert.deepEqual(runs('@onion{1}(thinly sliced) and'), ['ingredient:@onion', 'punct:{', 'ingredient:1', 'punct:}', 'punct:(thinly sliced)'])
})

test('cookware and timers take their own colours', () => {
  assert.deepEqual(runs('in a #frying pan{} for ~{8%minutes}'), ['cookware:#frying pan', 'punct:{', 'punct:}', 'timer:~', 'punct:{', 'timer:8', 'punct:%', 'timer:minutes', 'punct:}'])
  assert.deepEqual(runs('~sauce{10-12%minutes}'), ['timer:~sauce', 'punct:{', 'timer:10-12', 'punct:%', 'timer:minutes', 'punct:}'])
  assert.deepEqual(runs('#pot'), ['cookware:#pot'])
})

test('comments are muted, to the line end or between [- and -]', () => {
  assert.deepEqual(runs('Cook for ~{1%minute}. -- don’t let the spices burn'), ['timer:~', 'punct:{', 'timer:1', 'punct:%', 'timer:minute', 'punct:}', 'comment:-- don’t let the spices burn'])
  assert.deepEqual(runs('Stir [- gently -] the @rice'), ['comment:[- gently -]', 'ingredient:@rice'])
  assert.deepEqual(runs('a @fake -- @not an ingredient\nnext @line'), ['ingredient:@fake', 'comment:-- @not an ingredient', 'ingredient:@line'])
})

test('markup still being typed looks as the card would read it, never as an error', () => {
  // Unclosed braces: the card reads `@olive` as a one-word ingredient and the rest as words.
  assert.deepEqual(runs('Warm the @olive oil{3%tb'), ['ingredient:@olive'])
  // A lone sigil, or one before a space, is plain text.
  assert.deepEqual(runs('@ and # and ~'), [])
  assert.deepEqual(runs('~{8%min'), [])
  // Braces on the next line don't close a mention on this one.
  assert.deepEqual(runs('@olive oil{\n}'), ['ingredient:@olive'])
  assert.deepEqual(highlightSpans('').length, 0)
})

test('runs never overlap and the pieces join back into the text', () => {
  const samples = [
    'Warm the @olive oil{3%tbsp} in a wide #frying pan{} over medium heat. Add the @onion{1}(thinly sliced) and cook for ~{8%minutes}, until soft.',
    'Make 6 wells with a #wooden spoon{} and crack an @egg{6} into each.\\\nCover and cook for ~{6%minutes}.',
    '@a{ 2 % cups }(note) -- c [- d -] @e @@f{} #&g{} me@example.com {}%',
    '\n\n@x\n'
  ]
  for (const text of samples) {
    const spans = highlightSpans(text)
    spans.forEach((s, i) => {
      assert.ok(s.end > s.start, 'not empty')
      assert.ok(i === 0 || s.start >= spans[i - 1].end, `ordered without overlap in ${JSON.stringify(text)}`)
    })
    assert.equal(highlightPieces(text).map((p) => p.text).join(''), text)
  }
})

test('markup problems cut the pieces at their edges, without changing the colours', () => {
  const text = 'Bake for 55 to ~{65%minutes}, until golden.'
  const problems = stepIssues(text)
  const pieces = highlightPieces(text, problems)
  assert.equal(pieces.map((p) => p.text).join(''), text)
  assert.deepEqual(
    pieces.map((p) => `${p.kind ?? 'plain'}${p.problem === null ? '' : '!'}:${p.text}`),
    ['plain:Bake for ', 'plain!:55 to ', 'timer!:~', 'punct!:{', 'timer!:65', 'punct!:%', 'timer!:minutes', 'punct!:}', 'plain:, until golden.']
  )
  // Without problems the pieces are the coloured runs and the text between them, as before.
  assert.deepEqual(highlightPieces(text).map((p) => p.problem), highlightPieces(text).map(() => null))
  assert.deepEqual(highlightPieces('@a{1}{=2}').map((p) => p.text), ['@a', '{', '1', '}', '{=2}'])
  // A problem inside plain text, and two problems side by side.
  const two = 'Rest {5%minutes}{10%minutes}'
  assert.deepEqual(highlightPieces(two, [{ start: 5, end: 16 }, { start: 16, end: 28 }]).map((p) => `${p.problem}:${p.text}`), ['null:Rest ', '0:{5%minutes}', '1:{10%minutes}'])
})

test('the colours follow the card’s reader: every ingredient, cookware and timer it finds is coloured from its start', () => {
  const text = 'Stir in the @garlic{3%cloves}(crushed), @ground cumin{1%tsp}, #pot and ~{1%minute}.'
  const starts = new Map(highlightSpans(text).map((s) => [s.start, s.kind] as [number, HighlightKind]))
  for (const m of scanStep(text, 0).mentions) {
    assert.equal(starts.get(m.start), m.kind)
  }
})

// ---------------------------------------------------------------- where a completion applies

/** `text` with `|` as the caret. */
function at(marked: string): CompletionContext | null {
  const caret = marked.indexOf('|')
  return completionContext(marked.replace('|', ''), caret)
}

test('after @ or # the name typed so far is the query', () => {
  assert.deepEqual(at('Warm the @ol|'), { kind: 'ingredient', query: 'ol', start: 10, end: 12, braced: false })
  assert.deepEqual(at('in a #fry|'), { kind: 'cookware', query: 'fry', start: 6, end: 9, braced: false })
  assert.deepEqual(at('@|'), { kind: 'ingredient', query: '', start: 1, end: 1, braced: false })
  assert.deepEqual(at('add @olive o|'), { kind: 'ingredient', query: 'olive o', start: 5, end: 12, braced: false })
  // Modifiers aren't part of the name.
  assert.equal(at('@?chil|')?.query, 'chil')
  assert.equal(at('#&pa|')?.query, 'pa')
})

test('the caret inside a name replaces the whole word, and notices braces already there', () => {
  assert.deepEqual(at('@ol|ive{2%tbsp}'), { kind: 'ingredient', query: 'ol', start: 1, end: 6, braced: true })
})

test('no completion for a lone sigil before a space, an email address, a closed mention, a comment or a long phrase', () => {
  assert.equal(at('@ |'), null)
  assert.equal(at('# |'), null)
  assert.equal(at('write to me@exam|'), null)
  assert.equal(at('@salt{1%tsp} and |'), null)
  assert.equal(at('@salt{1|'), null)
  assert.equal(at('-- note @sa|'), null)
  assert.equal(at('[- @sa|'), null)
  assert.equal(at('@salt and pepper to taste|'), null)
  assert.equal(at('@salt  two spaces|'), null)
  assert.equal(at('@salt.|'), null)
  assert.equal(at('~ti|'), null)
  assert.equal(at('#-pan|'), null, 'cookware takes no - modifier')
})

test('a sigil on an earlier line doesn’t reach the caret', () => {
  assert.equal(at('@salt\nand pe|'), null)
})

test('after % in an ingredient’s or a timer’s braces the unit typed so far is the query, with the name and quantity', () => {
  assert.deepEqual(at('@flour{2%c|'), { kind: 'unit', of: 'ingredient', name: 'flour', quantity: '2', query: 'c', start: 9, end: 10, braced: false })
  assert.deepEqual(at('@flour{=2 % |'), { kind: 'unit', of: 'ingredient', name: 'flour', quantity: '2', query: '', start: 12, end: 12, braced: false })
  assert.deepEqual(at('@?olive oil{1/2%|'), { kind: 'unit', of: 'ingredient', name: 'olive oil', quantity: '1/2', query: '', start: 16, end: 16, braced: false })
  assert.deepEqual(at('~{8%min|'), { kind: 'unit', of: 'timer', name: '', quantity: '8', query: 'min', start: 4, end: 7, braced: false })
  assert.deepEqual(at('~rest{1%|'), { kind: 'unit', of: 'timer', name: 'rest', quantity: '1', query: '', start: 8, end: 8, braced: false })
  assert.equal(at('@flour{2%cups}|'), null)
  assert.equal(at('@flour{2%cup |'), null)
})

test('nothing inside cookware’s braces, and nothing before the %', () => {
  assert.equal(at('#pot{2%l|'), null)
  assert.equal(at('#pot{|'), null)
  assert.equal(at('#pot{2|'), null)
  assert.equal(at('@flour{|'), null)
  assert.equal(at('@flour{2|'), null)
  assert.equal(at('@flour{=1 1/|'), null)
  assert.equal(at('~{8|'), null)
  assert.equal(at('~rest{|'), null)
})

// ---------------------------------------------------------------- ranking

const recipe = [
  { name: 'olive oil', count: 2 },
  { name: 'onion', count: 1 },
  { name: 'garlic', count: 1 }
]
const workspace = [
  { name: 'salt', count: 40 },
  { name: 'onion', count: 30 },
  { name: 'oregano', count: 12 },
  { name: 'extra virgin olive oil', count: 9 },
  { name: 'olives', count: 3 },
  { name: 'chickpeas', count: 5 },
  { name: 'spring onions', count: 4 },
  { name: 'St. Agur', count: 2 }
]
const names = (query: string) => rankNames(query, recipe, workspace).map((s) => `${s.source[0]}:${s.name}`)

test('this recipe’s names come first, then the workspace’s, each by match then use', () => {
  assert.deepEqual(names('o'), ['r:olive oil', 'r:onion', 'w:oregano', 'w:olives', 'w:extra virgin olive oil', 'w:spring onions'])
  assert.deepEqual(names(''), ['r:olive oil', 'r:garlic', 'r:onion', 'w:salt', 'w:oregano', 'w:extra virgin olive oil', 'w:chickpeas', 'w:spring onions', 'w:olives'])
})

test('the whole name starting with the query beats a later word, which beats the text anywhere', () => {
  assert.deepEqual(rankNames('oli', [], workspace).map((s) => [s.name, s.match]), [
    ['olives', 'prefix'],
    ['extra virgin olive oil', 'word']
  ])
  assert.deepEqual(rankNames('live', [], workspace).map((s) => [s.name, s.match]), [
    ['extra virgin olive oil', 'exact'],
    ['olives', 'exact']
  ], 'equally good matches: the more used first')
})

test('fuzzy by the search’s rules: the other number, synonyms, typos and half-typed typos', () => {
  assert.deepEqual(rankNames('olive', [], [{ name: 'olives', count: 1 }]).map((s) => s.match), ['prefix'])
  assert.deepEqual(rankNames('spring onion', [], workspace).map((s) => [s.name, s.match]), [['spring onions', 'prefix']])
  assert.deepEqual(rankNames('scallion', [], workspace).map((s) => [s.name, s.match]), [['spring onions', 'close']])
  assert.deepEqual(rankNames('garbanzo', [], workspace).map((s) => [s.name, s.match]), [['chickpeas', 'close']])
  assert.deepEqual(rankNames('oregamo', [], workspace).map((s) => [s.name, s.match]), [['oregano', 'typo']])
  assert.deepEqual(rankNames('chikp', [], workspace).map((s) => [s.name, s.match]), [['chickpeas', 'typo']])
  assert.deepEqual(rankNames('xyz', recipe, workspace), [])
})

test('a name the recipe has isn’t listed again from the workspace, nor a name Cooklang can’t hold, nor exactly what’s typed', () => {
  assert.ok(!names('on').includes('w:onion'))
  assert.ok(!names('st').some((n) => n.includes('Agur')))
  assert.deepEqual(names('onion'), ['w:spring onions'])
  // A name that needs braces is still offered when typed in full: choosing it adds them.
  assert.deepEqual(names('olive oil'), ['r:olive oil', 'w:extra virgin olive oil'])
})

test('isMarkupName keeps names a mention can hold', () => {
  assert.deepEqual(['salt', 'olive oil', 'half-and-half', 'crème fraîche', 'St. Agur', 'salt, to taste', 'a (big) one', '', ' padded', 'two  spaces', 'x--y'].map(isMarkupName), [true, true, true, true, false, false, false, false, false, false, false])
})

test('nameMatcher matches a later word from its start, with earlier words as typed', () => {
  const match = nameMatcher('virgin ol')
  assert.equal(match('extra virgin olive oil'), 'word')
  assert.equal(match('olive oil'), null)
})

/** Unit suggestions at the caret `|`, as `source:name`, the first `n`. */
function units(marked: string, used: { recipe?: { name: string; count: number }[]; workspace?: { name: string; count: number }[] } = {}, n = 50): string[] {
  const ctx = at(marked)
  assert.ok(ctx?.kind === 'unit', `a unit completion at ${marked}`)
  return rankUnits(ctx, { recipe: used.recipe ?? [], workspace: used.workspace ?? [] })
    .slice(0, n)
    .map((s) => `${s.source}:${s.name}`)
}
const unitNames = (list: string[]) => list.map((u) => u.slice(u.indexOf(':') + 1))
const TIME = /^(seconds?|secs?|minutes?|mins?|hours?|hrs?|hr|h|days?)$/

test('a timer offers time units only, in the number that fits', () => {
  assert.deepEqual(unitNames(units('~{8%|')), ['minutes', 'hours', 'seconds', 'mins', 'hrs', 'h', 'secs', 'days'])
  assert.deepEqual(unitNames(units('~{1%|')), ['minute', 'hour', 'second', 'min', 'hr', 'h', 'sec', 'day'])
  assert.deepEqual(unitNames(units('~{10-12%m|')), ['minutes', 'mins'])
  assert.deepEqual(unitNames(units('~rest{1/2%h|')), ['hour', 'hr'])
  assert.deepEqual(unitNames(units('~{%|')), ['minutes', 'minute', 'hours', 'hour', 'seconds', 'second', 'mins', 'min', 'hrs', 'hr', 'h', 'secs', 'sec', 'days', 'day'], 'no number yet: both')
  assert.ok(unitNames(units('~{8%|')).every((u) => TIME.test(u)))
})

test('a timer ranks the units this recipe’s timers use first, in the fitting number; never cooking units', () => {
  assert.deepEqual(units('~{1%|', { recipe: [{ name: 'hours', count: 2 }, { name: 'cups', count: 9 }] }, 3), ['recipe:hour', 'unit:minute', 'unit:second'])
})

test('an ingredient never offers time units', () => {
  for (const marked of ['@flour{2%|', '@flour{2%m|', '@salt{1%h|', '@flour{2%s|']) {
    assert.ok(!unitNames(units(marked)).some((u) => TIME.test(u)), marked)
  }
  assert.ok(!unitNames(units('@flour{2%|', { recipe: [{ name: 'minutes', count: 3 }] })).some((u) => TIME.test(u)), 'not even one the ingredient has')
})

test('an ingredient’s own units come first: this recipe’s, then the workspace’s, most used first', () => {
  assert.deepEqual(units('@flour{2%|', { recipe: [{ name: 'g', count: 1 }], workspace: [{ name: 'cups', count: 12 }, { name: 'g', count: 5 }, { name: 'tbsp', count: 2 }] }, 3), ['recipe:g', 'workspace:cups', 'workspace:tbsp'])
})

test('an ingredient’s own units take the number that fits; abbreviations stay', () => {
  assert.deepEqual(units('@flour{1%|', { workspace: [{ name: 'cups', count: 12 }, { name: 'tbsp', count: 2 }] }, 2), ['workspace:cup', 'workspace:tbsp'])
  assert.deepEqual(units('@garlic{3%|', { recipe: [{ name: 'clove', count: 1 }] }, 1), ['recipe:cloves'])
  assert.deepEqual(units('@tins{2%|', { recipe: [{ name: 'x 400 g tins', count: 1 }] }, 1), ['recipe:x 400 g tins'], 'a unit the table doesn’t know stays as written')
})

test('then the kinds the ingredient’s units are, its system first; count units last unless it is counted', () => {
  // Grams in the workspace: mass first, metric before US, then volume, then counts.
  const flour = unitNames(units('@flour{200%|', { workspace: [{ name: 'g', count: 5 }] }))
  assert.equal(flour[0], 'g')
  const firstVolume = flour.findIndex((u) => ['tsp', 'cups', 'ml'].includes(u))
  const lastMass = Math.max(...['kg', 'oz', 'lb', 'kilograms'].map((u) => flour.indexOf(u)))
  assert.ok(lastMass >= 0 && lastMass < firstVolume, 'mass before volume')
  assert.ok(flour.indexOf('kg') < flour.indexOf('oz'), 'metric before US within mass')
  assert.ok(flour.indexOf('cloves') > firstVolume, 'counts last')
  // Cups in the workspace: US volume and spoons first, then metric volume, then mass.
  const sugar = unitNames(units('@sugar{2%|', { workspace: [{ name: 'cups', count: 3 }] }))
  assert.deepEqual(sugar.slice(0, 4), ['cups', 'tsp', 'teaspoons', 'tbsp'])
  assert.ok(sugar.indexOf('gallons') < sugar.indexOf('ml') && sugar.indexOf('L') < sugar.indexOf('g'), 'US volume, metric volume, then mass')
  // Counted in cloves: count units right after its own.
  const garlic = unitNames(units('@garlic{3%|', { recipe: [{ name: 'cloves', count: 2 }] }))
  assert.equal(garlic[0], 'cloves')
  assert.ok(garlic.indexOf('pinches') < garlic.indexOf('tsp'), 'counts before measures')
})

test('with no history: volume first for a liquid, else the table’s order: volume, mass, counts', () => {
  const milk = unitNames(units('@milk{2%|'))
  assert.ok(milk.indexOf('cups') < milk.indexOf('g') && milk.indexOf('ml') < milk.indexOf('g'), 'milk: volume before mass')
  const plain = unitNames(units('@zucchini{2%|'))
  assert.ok(plain.indexOf('tsp') < plain.indexOf('g') && plain.indexOf('g') < plain.indexOf('cloves'), 'table order')
})

test('ingredient units start with what’s typed, fit the number, and leave out exactly what’s typed', () => {
  assert.deepEqual(unitNames(units('@milk{1%c|')), ['cup', 'cl', 'centilitre', 'centiliter', 'clove', 'can', 'carton', 'cube', 'container'])
  assert.deepEqual(unitNames(units('@milk{2%c|')), ['cups', 'cl', 'centilitres', 'centiliters', 'cloves', 'cans', 'cartons', 'cubes', 'containers'])
  assert.deepEqual(unitNames(units('@milk{%p|')), ['pints', 'pint', 'pounds', 'pound', 'pinches', 'pinch', 'packages', 'package', 'packets', 'packet', 'packs', 'pack', 'pieces', 'piece', 'pods', 'pod', 'pouches', 'pouch', 'pkgs', 'pkg'])
  assert.deepEqual(unitNames(units('@salt{1%tsp|')), [], 'nothing else starting with tsp; the rare tspn is left out')
  assert.ok(!unitNames(units('@salt{%|')).includes('tblspn'), 'rare abbreviations left out')
  assert.ok(unitNames(units('@salt{%|')).includes('teaspoon') && unitNames(units('@salt{%|')).includes('teaspoons'), 'no number yet: both')
})

test('this recipe’s names, cookware and units are counted from its steps, units by ingredient', () => {
  const steps = ['Warm the @olive oil{3%tbsp} in a #frying pan{}.', 'Add more @Olive Oil{1%tbsp} and @salt, then ~{2%minutes} in the #frying pan{}. @olive oil{1%cup}']
  const found = recipeNames(steps)
  assert.deepEqual(found.ingredients, [{ name: 'olive oil', count: 3 }, { name: 'salt', count: 1 }])
  assert.deepEqual(found.cookware, [{ name: 'frying pan', count: 2 }])
  assert.deepEqual(found.ingredientUnits.get('olive oil'), [{ name: 'tbsp', count: 2 }, { name: 'cup', count: 1 }])
  assert.equal(found.ingredientUnits.get('salt'), undefined)
  assert.deepEqual(found.timerUnits, [{ name: 'minutes', count: 1 }])
})

// ---------------------------------------------------------------- what choosing writes

/** The field after choosing `name` at the caret `|`, with `|` where the caret ends up. */
function choose(marked: string, name: string): string {
  const ctx = at(marked)
  assert.ok(ctx, `a completion at ${marked}`)
  const text = marked.replace('|', '')
  const ins = insertion(ctx, name)
  const after = applyInsertion(text, ins)
  return `${after.slice(0, ins.caret)}|${after.slice(ins.caret)}`
}

test('a one-word name goes in bare, the caret after it', () => {
  assert.equal(choose('Add the @sa|', 'salt'), 'Add the @salt|')
  assert.equal(choose('Add the @sa| and stir', 'salt'), 'Add the @salt| and stir')
  assert.equal(choose('in a #w|', 'wok'), 'in a #wok|')
})

test('a name of more words (or a hyphen) gets braces, the caret inside them for an amount', () => {
  assert.equal(choose('Warm the @ol|', 'olive oil'), 'Warm the @olive oil{|}')
  assert.equal(choose('in a #fr|', 'frying pan'), 'in a #frying pan{|}')
  assert.equal(choose('@ha|', 'half-and-half'), '@half-and-half{|}')
  assert.equal(choose('@?chil|', 'chilli flakes'), '@?chilli flakes{|}')
})

test('the whole word at the caret is replaced, and braces already there are kept', () => {
  assert.equal(choose('@ol|ve{2%tbsp}', 'olive oil'), '@olive oil{|2%tbsp}')
  assert.equal(choose('@sa|lt and', 'sage'), '@sage| and')
})

test('a unit replaces what’s typed of it', () => {
  assert.equal(choose('@flour{2%c|', 'cups'), '@flour{2%cups|')
  assert.equal(choose('~{8%mi|}', 'minutes'), '~{8%minutes|}')
})

// ---------------------------------------------------------------- keys

test('Up and Down move and wrap; Enter and Tab accept; Escape closes', () => {
  assert.deepEqual(completionKey('ArrowDown', {}, 3, 0), { kind: 'move', active: 1 })
  assert.deepEqual(completionKey('ArrowDown', {}, 3, 2), { kind: 'move', active: 0 })
  assert.deepEqual(completionKey('ArrowUp', {}, 3, 0), { kind: 'move', active: 2 })
  assert.deepEqual(completionKey('Enter', {}, 3, 1), { kind: 'accept' })
  assert.deepEqual(completionKey('Tab', {}, 3, 1), { kind: 'accept' })
  assert.deepEqual(completionKey('Escape', {}, 3, 1), { kind: 'close' })
})

test('other keys, modified keys, Shift+Tab and keys during an IME composition stay the field’s', () => {
  assert.equal(completionKey('a', {}, 3, 0), null)
  assert.equal(completionKey('ArrowLeft', {}, 3, 0), null)
  assert.equal(completionKey('Enter', { meta: true }, 3, 0), null, 'Cmd+Enter still commits the step')
  assert.equal(completionKey('Enter', { ctrl: true }, 3, 0), null)
  assert.equal(completionKey('Tab', { shift: true }, 3, 0), null)
  assert.equal(completionKey('Enter', { shift: true }, 3, 0), null)
  assert.equal(completionKey('Enter', { composing: true }, 3, 0), null)
  assert.equal(completionKey('ArrowDown', {}, 0, -1), null, 'nothing listed')
})

test('with nothing highlighted, Enter and Tab are the field’s, and the arrows pick from the ends', () => {
  assert.equal(completionKey('Enter', {}, 3, -1), null)
  assert.equal(completionKey('Tab', {}, 3, -1), null)
  assert.deepEqual(completionKey('ArrowDown', {}, 3, -1), { kind: 'move', active: 0 })
  assert.deepEqual(completionKey('ArrowUp', {}, 3, -1), { kind: 'move', active: 2 })
})

test('the first suggestion starts highlighted, unless what’s typed ends in a space', () => {
  assert.equal(initialActive(at('@ol|') as CompletionContext), 0)
  assert.equal(initialActive(at('@salt |') as CompletionContext), -1)
})
