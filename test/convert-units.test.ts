/**
 * Convert keeps every amount: each ingredient's quantity and unit read back exactly through the
 * plugin's own readers, in Cooklang and schema.org JSON, for every sample and for the units test
 * ingredient lines (test/units/ingredient-lines.txt), and no unit is a fragment of a word
 * (`3/4 cup sugar` is `@sugar{3/4%cup}`, never `{3/4up}`).
 */

import { assert, test } from 'orca/testing'
import { readFileSync } from 'node:fs'
import { convertRecipe, type Target } from '../src/convert'
import { parseCooklang } from '../src/formats/cooklang'
import { parsePaprika, paprikaToRecipe } from '../src/formats/paprika'
import { parseSchemaOrg } from '../src/formats/schema-org'
import type { Ingredient, Recipe } from '../src/model'
import { countPattern, measurePattern, modifierPattern } from '../src/unit-table'

const TARGETS: Target[] = ['cooklang', 'schema-org']

const sampleUrl = (name: string) => new URL(`../samples/${name}`, import.meta.url)

async function samples(): Promise<Recipe[]> {
  const paprika = await Promise.all(
    ['recipe-box.paprikarecipes', 'weeknight.paprikarecipes', 'lemon-tart.paprikarecipe'].map(async (name) => (await parsePaprika(readFileSync(sampleUrl(name)))).recipes)
  )
  return [...paprika.flat(), ...parseCooklang(readFileSync(sampleUrl('shakshuka.cook'), 'utf8')).recipes, ...parseSchemaOrg(readFileSync(sampleUrl('banana-bread.recipe.json'), 'utf8')).recipes]
}

const items = (r: Recipe) => r.ingredientSections.flatMap((s) => s.items)

function readBack(text: string, target: Target): Recipe {
  return (target === 'cooklang' ? parseCooklang(text) : parseSchemaOrg(text)).recipes[0]
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** A whole unit: a measure or count unit, maybe with a size (`(15 oz) can`, `x 400 g tins`, `400g tin`) or a modifier (`level tsp`) in front. */
const SIZE = `(?:\\([^)]*\\)|[x×]\\s*\\d+(?:[.,]\\d+)?\\s*(?:g|kg|ml|l|oz|lb)?\\.?|\\d+(?:[.,]\\d+)?(?:-|\\s*)${measurePattern(false)})`
const WHOLE_UNIT = new RegExp(`^(?:${SIZE}\\s+)?(?:${modifierPattern()}\\s+)?(?:${measurePattern(false)}|${countPattern()})$`)

/** The unit is a known unit and, in a free-text line, whole words right after the quantity. */
function assertWholeUnit(item: Ingredient, label: string): void {
  if (!item.unit) {
    return
  }
  assert.match(item.unit, WHOLE_UNIT, `${label}: “${item.unit}” is a unit`)
  if (item.raw) {
    const at = new RegExp(`^${escape(item.quantity)}\\s*${escape(item.unit)}(?![\\p{L}\\p{N}])`, 'u')
    assert.match(item.raw, at, `${label}: “${item.unit}” is read whole from “${item.raw}”`)
  }
}

/** Name, quantity and unit, which conversion must keep; a name read as `of garlic` after a unit is `garlic`. */
const amountKey = (i: Ingredient) => JSON.stringify([i.unit ? i.name.replace(/^of /, '') : i.name, i.quantity, i.unit])

test('Convert keeps every sample ingredient’s quantity and unit exactly, in Cooklang and JSON', async () => {
  const recipes = await samples()
  assert.ok(recipes.length >= 10, `${recipes.length} sample recipes`)
  for (const source of recipes) {
    for (const item of items(source)) {
      assertWholeUnit(item, source.title)
    }
    for (const target of TARGETS) {
      const label = `${source.title} → ${target}`
      const { text } = convertRecipe(source, target)
      const back = items(readBack(text, target))
      assert.deepEqual(back.map(amountKey).sort(), items(source).map(amountKey).sort(), label)
      for (const item of back) {
        assertWholeUnit(item, label)
      }
      for (const item of items(source).filter((i) => i.unit && !i.parts)) {
        const written = target === 'cooklang' ? `{${item.quantity}%${item.unit}}` : `${item.quantity} ${item.unit} `
        assert.ok(text.includes(written), `${label}: ${written} is in the file`)
      }
    }
  }
})

test('Convert writes Paprika’s “3/4 cup sugar” as @sugar{3/4%cup} and back as 3/4 cup', async () => {
  const muffins = (await samples()).find((r) => r.title === 'Lemon Poppy Seed Muffins')
  assert.ok(muffins, 'the muffins are in recipe-box')
  const cook = convertRecipe(muffins, 'cooklang').text
  assert.match(cook, /@sugar\{3\/4%cup\}/)
  assert.ok(!/\{[^}%]*\d(?:up|ups)\}/.test(cook), cook)
  const json = JSON.parse(convertRecipe(muffins, 'schema-org').text)
  assert.ok(json.recipeIngredient.includes('3/4 cup sugar'), json.recipeIngredient.join('\n'))
  for (const target of TARGETS) {
    const sugar: Ingredient | undefined = items(readBack(convertRecipe(muffins, target).text, target)).find((i) => i.name === 'sugar')
    assert.deepEqual([sugar?.quantity, sugar?.unit], ['3/4', 'cup'], target)
  }
})

test('the test ingredient lines keep their amounts through Convert, each unit whole', () => {
  const lines = readFileSync(new URL('./units/ingredient-lines.txt', import.meta.url), 'utf8')
    .split('\n')
    .filter((l) => l.trim() && !l.startsWith('#'))
  assert.ok(lines.length >= 127, `${lines.length} lines`)
  for (const line of lines) {
    // One recipe per line: Cooklang adds up ingredients of the same name.
    const source = paprikaToRecipe({ name: 'Line', ingredients: line, directions: 'Mix.' })
    const [item] = items(source)
    assertWholeUnit(item, line)
    for (const target of TARGETS) {
      const { text, notices } = convertRecipe(source, target)
      const back = items(readBack(text, target))
      assert.equal(back.length, 1, `${line} → ${target}`)
      assert.deepEqual([back[0].quantity, back[0].unit, back[0].note], [item.quantity, item.unit, item.note], `${line} → ${target}`)
      // A name Cooklang can't hold as written (`(4 lb) whole chicken`) is changed, and the notes say so.
      const name = item.unit ? item.name.replace(/^of /, '') : item.name
      assert.ok(back[0].name === name || notices.some((n) => n.includes(`“${item.name}”`)), `${line} → ${target}: name ${back[0].name}`)
    }
  }
})
