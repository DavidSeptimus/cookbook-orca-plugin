import { assert, test } from 'orca/testing'
import { readFileSync } from 'node:fs'
import { parsePaprika } from '../src/formats/paprika'
import type { Recipe } from '../src/model'
import { categoriesOf, filterRecipes, withinEdits } from '../src/search'

const archive = async () => (await parsePaprika(new Uint8Array(readFileSync(new URL('../samples/weeknight.paprikarecipes', import.meta.url))))).recipes

test('an empty search lists every recipe in archive order', async () => {
  assert.deepEqual(filterRecipes(await archive(), '  ', null), [0, 1, 2])
})

test('search matches titles, ingredients and steps, title hits first', async () => {
  const recipes = await archive()
  assert.deepEqual(filterRecipes(recipes, 'dal', null), [1])
  assert.deepEqual(filterRecipes(recipes, 'coconut', null), [1], 'an ingredient')
  assert.deepEqual(filterRecipes(recipes, 'yoghurt', null), [2])
  assert.deepEqual(filterRecipes(recipes, 'LEMON', null), [0], 'ignores case')
  assert.deepEqual(filterRecipes(recipes, 'flour', null), [0, 2], 'Lemon Tart also says flour in its steps, so it ranks higher')
  assert.deepEqual(filterRecipes(recipes, 'flour yoghurt', null), [2], 'every word must match')
  assert.deepEqual(filterRecipes(recipes, 'nothing-like-this', null), [])
})

test('categories filter and are listed most used first', async () => {
  const recipes = await archive()
  assert.deepEqual(categoriesOf(recipes).map((c) => [c.name, c.count]), [['Baking', 1], ['Bread', 1], ['Dessert', 1], ['Dinner', 1], ['Quick', 1]])
  assert.deepEqual(filterRecipes(recipes, '', 'dinner'), [1])
  assert.deepEqual(filterRecipes(recipes, 'flour', 'Bread'), [2])
})

test('accents do not matter', () => {
  const recipe = { title: 'Crème brûlée', tags: [], ingredientSections: [], stepSections: [], notes: [], description: '', source: '' }
  assert.deepEqual(filterRecipes([recipe as never], 'creme brulee', null), [0])
})

const recipeBox = async () => parsePaprika(new Uint8Array(readFileSync(new URL('../samples/recipe-box.paprikarecipes', import.meta.url))))
const titles = (recipes: { title: string }[], hits: number[]) => hits.map((i) => recipes[i].title)

test('the recipe-box sample is big enough to show search and categories', async () => {
  const { recipes, warnings } = await recipeBox()
  assert.deepEqual(warnings, [])
  assert.equal(recipes.length, 15, 'more than five, so the archive list shows search and the category filter')
  assert.ok(recipes.some((r) => r.image) && recipes.some((r) => r.ingredientSections.some((s) => s.title === 'FILLING')))
  assert.deepEqual(categoriesOf(recipes).slice(0, 3).map((c) => [c.name, c.count]), [['Vegetarian', 10], ['Dinner', 7], ['Quick', 6]])
})

test('the recipe-box sample answers the demo searches and filters', async () => {
  const { recipes } = await recipeBox()
  assert.deepEqual(titles(recipes, filterRecipes(recipes, 'chickpeas', null)), [
    'Lemony Chickpea and Orzo Soup',
    'Crispy Chickpea Grain Bowls',
    'Chickpea and Spinach Curry',
    'Big Pot Minestrone',
    'Extra-Smooth Hummus'
  ])
  assert.deepEqual(titles(recipes, filterRecipes(recipes, 'coconut milk', null)), ['Spiced Carrot and Ginger Soup', 'Chickpea and Spinach Curry'])
  assert.deepEqual(titles(recipes, filterRecipes(recipes, 'lemon', null)).slice(0, 4), [
    'Lemony Chickpea and Orzo Soup',
    'Roast Chicken with Lemon and Thyme',
    'Lemon Poppy Seed Muffins',
    'Lemon Garlic Salmon Traybake'
  ], 'title matches first')
  assert.deepEqual(titles(recipes, filterRecipes(recipes, '', 'Soup')), ['Lemony Chickpea and Orzo Soup', 'Spiced Carrot and Ginger Soup', 'Big Pot Minestrone'])
  assert.deepEqual(titles(recipes, filterRecipes(recipes, '', 'Breakfast')), ['Lemon Poppy Seed Muffins', 'Buttermilk Pancakes', 'Overnight Oats with Berries'])
  assert.deepEqual(titles(recipes, filterRecipes(recipes, 'chickpeas', 'Soup')), ['Lemony Chickpea and Orzo Soup', 'Big Pot Minestrone'])
})

/** A recipe with just the fields search reads. */
function recipe(title: string, o: { tags?: string[]; ingredients?: string[]; steps?: string[]; notes?: string[] } = {}): Recipe {
  return {
    title,
    tags: o.tags ?? [],
    ingredientSections: [{ id: 's', title: '', items: (o.ingredients ?? []).map((name, i) => ({ id: `i${i}`, quantity: '', unit: '', name, note: '', optional: false, fixed: false, line: name })) }],
    stepSections: [{ id: 'd', title: '', steps: (o.steps ?? []).map((text, i) => ({ id: `s${i}`, source: text, tokens: [{ kind: 'text' as const, text }] })) }],
    notes: (o.notes ?? []).map((text, i) => ({ id: `n${i}`, text })),
    description: '',
    source: ''
  } as unknown as Recipe
}
const search = (recipes: Recipe[], query: string) => titles(recipes, filterRecipes(recipes, query, null))

test('typos: one edit from 4 letters, two from 8, a swap counts as one', async () => {
  const { recipes } = await recipeBox()
  const chickpeas = titles(recipes, filterRecipes(recipes, 'chickpeas', null))
  assert.deepEqual(search(recipes, 'chikpeas'), chickpeas, 'one letter missing')
  assert.deepEqual(search(recipes, 'chikpaes'), chickpeas, 'eight letters: a missing letter and a swap')
  assert.deepEqual(search(recipes, 'parmesean'), ['Lemony Chickpea and Orzo Soup', 'Big Pot Minestrone'])
  assert.deepEqual(search(recipes, 'cinamon'), ['Apple and Blackberry Crumble'])
  assert.deepEqual(search(recipes, 'tomatos'), ['Chickpea and Spinach Curry', 'Big Pot Minestrone'])
  assert.deepEqual(search(recipes, 'muffnis'), ['Lemon Poppy Seed Muffins'], 'swapped letters are one edit')
  assert.deepEqual(search(recipes, 'mfufnis'), [], 'two edits in a seven-letter word are too many')
  assert.ok(withinEdits('lemno', 'lemon', 1) && !withinEdits('lmeno', 'lemon', 1) && withinEdits('chikpaes', 'chickpeas', 2))
})

test('short words and first letters take no typos', () => {
  const recipes = [recipe('Fog Cake'), recipe('Iced Tea', { ingredients: ['ice', 'black tea'] }), recipe('Dice Salad', { ingredients: ['diced cucumber'] })]
  assert.deepEqual(search(recipes, 'fig'), [], 'three letters must match as typed')
  assert.deepEqual(search(recipes, 'rice'), [], '`ice` and `dice` start with another letter')
})

test('singular and plural match each other', async () => {
  const { recipes } = await recipeBox()
  assert.deepEqual(search(recipes, 'tomato'), ['Chickpea and Spinach Curry', 'Big Pot Minestrone'])
  assert.deepEqual(search(recipes, 'tomatoes'), ['Chickpea and Spinach Curry', 'Big Pot Minestrone'], '`2 tbsp tomato paste` and `crushed tomatoes`')
  assert.deepEqual(search(recipes, 'leaf'), ['Roast Chicken with Lemon and Thyme', 'No-Knead Seeded Loaf'], 'thyme leaves, then the typo `loaf`')
  assert.deepEqual(search(recipes, 'berry'), ['Overnight Oats with Berries', 'Apple and Blackberry Crumble'])
  assert.deepEqual(search(recipes, 'chillies'), ['Spiced Carrot and Ginger Soup'], '`chilli flakes`')
  const more = [recipe('Bay Leaves Broth'), recipe('Chilli Jam'), recipe('Mixed Berries')]
  assert.deepEqual(search(more, 'leaf'), ['Bay Leaves Broth'])
  assert.deepEqual(search(more, 'chillies'), ['Chilli Jam'])
  assert.deepEqual(search(more, 'berry'), ['Mixed Berries'])
})

test('synonyms match both ways, including names of several words', async () => {
  const { recipes } = await recipeBox()
  const chickpeas = titles(recipes, filterRecipes(recipes, 'chickpeas', null))
  assert.deepEqual(search(recipes, 'garbanzo'), chickpeas)
  assert.deepEqual(search(recipes, 'garbanzo beans'), chickpeas, 'both words name the synonym, so `beans` need not match')
  assert.deepEqual(search(recipes, 'cilantro'), ['Spiced Carrot and Ginger Soup'], '`fresh coriander`')
  for (const q of ['green onion', 'spring onions', 'scallion']) {
    assert.deepEqual(search(recipes, q), ['Weeknight Egg Fried Rice'], q)
  }
  assert.deepEqual(search(recipes, 'plain flour'), ['Lemon Poppy Seed Muffins', 'Buttermilk Pancakes', 'Apple and Blackberry Crumble'], 'all-purpose flour')
  assert.deepEqual(search(recipes, 'bicarbonate of soda'), ['Chocolate Olive Oil Cake', 'Lemon Poppy Seed Muffins', 'Buttermilk Pancakes', 'Extra-Smooth Hummus'], 'as written first, then `baking soda`')
  assert.deepEqual(search(recipes, 'baking soda'), ['Extra-Smooth Hummus', 'Lemon Poppy Seed Muffins', 'Buttermilk Pancakes', 'Chocolate Olive Oil Cake'], 'Hummus says it in its steps too; `baking powder` adds nothing')
  assert.deepEqual(search(recipes, 'icing sugar'), ['Chocolate Olive Oil Cake', 'Lemon Poppy Seed Muffins'], 'then `powdered sugar`')
  assert.deepEqual(search(recipes, "confectioners' sugar"), ['Lemon Poppy Seed Muffins', 'Chocolate Olive Oil Cake'])
  assert.deepEqual(search(recipes, 'yogurt'), ['Lemon Poppy Seed Muffins', 'Overnight Oats with Berries'], 'and `yoghurt`')

  const more = [
    recipe('Zucchini Fritters', { ingredients: ['2 zucchini, grated'] }),
    recipe('Baba Ganoush', { ingredients: ['2 large eggplants'] }),
    recipe('Garlic Prawns', { ingredients: ['400 g king prawns'] }),
    recipe('Cottage Pie', { ingredients: ['500 g beef mince'] }),
    recipe('Stuffed Peppers', { ingredients: ['4 red bell peppers'] }),
    recipe('Rocket Salad', { ingredients: ['2 handfuls rocket'] }),
    recipe('Gravy', { ingredients: ['1 tbsp cornflour'] }),
    recipe('Panna Cotta', { ingredients: ['300 ml double cream'] })
  ]
  assert.deepEqual(search(more, 'courgette'), ['Zucchini Fritters'])
  assert.deepEqual(search(more, 'aubergine'), ['Baba Ganoush'])
  assert.deepEqual(search(more, 'shrimp'), ['Garlic Prawns'])
  assert.deepEqual(search(more, 'ground beef'), ['Cottage Pie'])
  assert.deepEqual(search(more, 'capsicum'), ['Stuffed Peppers'])
  assert.deepEqual(search(more, 'arugula'), ['Rocket Salad'])
  assert.deepEqual(search(more, 'cornstarch'), ['Gravy'])
  assert.deepEqual(search(more, 'heavy cream'), ['Panna Cotta'])
})

test('synonyms stay out of names that mean something else', () => {
  const herbs = [
    recipe('Tacos', { ingredients: ['a handful of cilantro'] }),
    recipe('Dal', { ingredients: ['1 tsp ground coriander', '1 tsp ground cumin'] }),
    recipe('Pickle', { ingredients: ['2 tbsp coriander seeds'] }),
    recipe('Chaat', { ingredients: ['1 tsp coriander powder'] }),
    recipe('Green Curry', { ingredients: ['30 g coriander, roots and leaves'] }),
    recipe('Salsa', { ingredients: ['coriander leaves, chopped'] }),
    recipe('Spiced Lentils', { ingredients: ['2 tsp ground coriander', 'fresh coriander, to serve'] })
  ]
  assert.deepEqual(search(herbs, 'cilantro'), ['Tacos', 'Green Curry', 'Salsa', 'Spiced Lentils'], 'the leaves, not ground coriander, seeds or powder')
  assert.deepEqual(search(herbs, 'fresh coriander'), ['Spiced Lentils', 'Tacos', 'Green Curry', 'Salsa'])
  assert.deepEqual(search(herbs, 'coriander leaves'), ['Salsa', 'Tacos', 'Green Curry', 'Spiced Lentils'])
  assert.deepEqual(search(herbs, 'ground coriander'), ['Dal', 'Spiced Lentils'], 'not cilantro with ground cumin')
  assert.deepEqual(search(herbs, 'coriander seed'), ['Pickle'])

  const others = [
    recipe('Steak', { ingredients: ['1 tsp ground black pepper', '1/4 tsp cayenne pepper'] }),
    recipe('Spring Greens Soup', { ingredients: ['1 onion', '1 red onion'] }),
    recipe('Fool', { ingredients: ['300 ml single cream'], steps: ['Leave to double in size.'] }),
    recipe('Flapjacks', { ingredients: ['100 g light brown sugar', '150 ml double cream'] }),
    recipe('Scones', { ingredients: ['plain yogurt', '200 g bread flour'] }),
    recipe('Cornbread', { ingredients: ['150 g corn flour'] }),
    recipe('Sambal', { ingredients: ['1 tsp shrimp paste'] }),
    recipe('Party Plate', { ingredients: ['a bag of prawn crackers'] }),
    recipe('Soda Bread', { ingredients: ['1 tsp baking powder', 'soda water'] })
  ]
  for (const q of ['bell pepper', 'capsicum', 'sweet pepper']) {
    assert.deepEqual(search(others, q), [], `${q}: not black or cayenne pepper`)
  }
  for (const q of ['scallion', 'spring onion', 'green onion']) {
    assert.deepEqual(search(others, q), [], `${q}: not an onion, nor \`spring\` and \`onion\` apart`)
  }
  assert.deepEqual(search(others, 'double cream'), ['Flapjacks'], 'not single cream with `double` in a step')
  assert.deepEqual(search(others, 'heavy cream'), ['Flapjacks'])
  assert.deepEqual(search(others, 'light cream'), ['Fool'], 'single cream, not light brown sugar with double cream')
  assert.deepEqual(search(others, 'single cream'), ['Fool'])
  assert.deepEqual(search(others, 'plain flour'), [], 'not plain yogurt with bread flour')
  assert.deepEqual(search(others, 'cornstarch'), [], 'US corn flour is cornmeal, not cornflour')
  assert.deepEqual(search(others, 'prawns'), [], 'not shrimp paste or prawn crackers')
  assert.deepEqual(search(others, 'shrimp'), ['Sambal'], 'as typed')
  assert.deepEqual(search(others, 'baking soda'), [], 'not baking powder with soda water')
  assert.deepEqual(search(others, 'arugula'), [])
})

test('steps, notes and the rest match only as typed, from the start of a word', async () => {
  const { recipes } = await recipeBox()
  assert.deepEqual(search(recipes, 'rice'), ['Weeknight Egg Fried Rice', 'Chickpea and Spinach Curry'])
  const prose = [
    recipe('Toast', { steps: ['Slice the bread, whatever the price.'], notes: ['Licorice on the side.'] }),
    recipe('Stew', { steps: ['Add the courgettes and the chickpeas.'], notes: ['Strip the leaves from the thyme.'] })
  ]
  assert.deepEqual(search(prose, 'rice'), [], 'not `slice`, `price` or `licorice`')
  assert.deepEqual(search(prose, 'zucchini'), [], 'no synonyms in steps')
  assert.deepEqual(search(prose, 'chikpeas'), [], 'no typos in steps')
  assert.deepEqual(search(prose, 'leaf'), [], 'no plurals in notes')
  assert.deepEqual(search(prose, 'chickpea'), ['Stew'], 'the start of a word still matches')
  assert.deepEqual(search(prose, 'cour'), ['Stew'], 'partly typed')
})

test('as typed ranks above plural or synonym, above typo, within the field weights', () => {
  const recipes = [
    recipe('Minestrone', { ingredients: ['400 g tomatoes'] }),
    recipe('Tomato Soup'),
    recipe('Tomatoes on Toast'),
    recipe('Tamatoes Salad'),
    recipe('Sauce', { tags: ['Tomatoes'] })
  ]
  assert.deepEqual(search(recipes, 'tomatoes'), ['Tomatoes on Toast', 'Tomato Soup', 'Sauce', 'Minestrone', 'Tamatoes Salad'],
    'title as typed, then title plural, then category, then ingredient, then the typo')
  assert.deepEqual(search([recipe('Lemno Bars'), recipe('Lemon Bars')], 'lemon'), ['Lemon Bars', 'Lemno Bars'])
  assert.deepEqual(search([recipe('A', { ingredients: ['chickpeas'] }), recipe('B', { ingredients: ['chickpeas'] })], 'chickpea'), ['A', 'B'], 'ties keep archive order')
})

test('search stays instant on a 3,000-recipe archive', async () => {
  const { recipes: box } = await recipeBox()
  const syllables = 'ba ko ri sem tal vu ne pho gar lin dos mek ra zu tin pal or fen'.split(' ')
  const made = (n: number) => syllables[n % 18] + syllables[(n * 7) % 18] + syllables[(n * 13) % 18]
  const archive: Recipe[] = Array.from({ length: 3000 }, (_, n) => {
    const base = box[n % box.length]
    return {
      ...base,
      title: `${base.title} ${made(n)}`,
      tags: [...base.tags, made(n + 1)],
      ingredientSections: base.ingredientSections.map((s) => ({ ...s, items: [...s.items, { ...s.items[0], name: `${made(n + 2)} ${made(n + 3)}` }] }))
    }
  })
  let start = performance.now()
  filterRecipes(archive, 'c', null)
  const opening = performance.now() - start
  const queries = ['c', 'ch', 'chi', 'chik', 'chikp', 'chikpe', 'chikpea', 'chikpeas', 'chikpeas l', 'chikpeas lem', 'chikpeas lemno', 'garbanzo', 'spring onions', 'tomatos', 'plain flour', 'bicarbonate of soda']
  start = performance.now()
  for (const q of queries) {
    filterRecipes(archive, q, null)
  }
  const perKey = (performance.now() - start) / queries.length
  assert.equal(filterRecipes(archive, 'chikpeas', null).length, 1000)
  assert.ok(opening < 1000, `building the index took ${opening.toFixed(0)} ms`)
  assert.ok(perKey < 30, `a keystroke took ${perKey.toFixed(1)} ms`)
})
