// The units tables (plugin test/units-tables.test.ts, test/units/tables.ts and
// test/units/scaled-error.ts), rendered through the card's logic and compared with the plugin's own
// golden files in test/units/ (run from the plugin repository). The ingredient-line table renders notes as `, note`, as
// the plugin does; the card itself keeps a note in parentheses when the author wrote it that way.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { RC, renderLine } from './rc.mjs'

const fixture = (name) => readFileSync(new URL(`../../../test/units/${name}`, import.meta.url), 'utf8')

function golden(name, actual) {
  const expected = fixture(name)
  if (actual === expected) return
  const a = actual.split('\n'), e = expected.split('\n')
  const diffs = a.flatMap((line, i) => (line === e[i] ? [] : [`line ${i + 1}\n  got      ${line}\n  expected ${e[i]}`])).slice(0, 12)
  assert.fail(`${name} differs from its golden file:\n${diffs.join('\n')}`)
}

const LINES = fixture('ingredient-lines.txt').split('\n').filter((l) => l.trim() && !l.startsWith('#'))

function ingredientTable() {
  return LINES.map((l) => {
    const p = RC.parseIngredientLine(l)
    const r = (f, m) => renderLine(l, f, m)
    return [
      `» ${l}`,
      `  parse  q=[${p.quantity}] u=[${p.unit}] n=[${p.name}] note=[${p.note}]`,
      `  US     ${r(1, 'us')}`,
      `  Metric ${r(1, 'metric')}`,
      `  ½×     ${r(0.5, 'orig')}`,
      `  ⅓×     ${r(1 / 3, 'orig')}`,
      `  2×     ${r(2, 'orig')}`,
      `  3×     ${r(3, 'orig')}`,
      `  2× Met ${r(2, 'metric')}`,
      `  ¼× US  ${r(0.25, 'us')}`
    ].join('\n')
  }).join('\n\n') + '\n'
}

const AMOUNTS = [
  ['1', 'T'], ['1', 't'], ['1', 'Tbsp'], ['1', 'TBSP'], ['1', 'tbl'], ['1', 'c'], ['1', 'C'], ['1', 'c.'], ['1', 'l'], ['1', 'L'],
  ['250', 'mL'], ['5', 'cl'], ['2', 'dl'], ['1', 'dessertspoon'], ['1', 'dsp'], ['1', 'UK pint'], ['1', 'imperial pint'], ['1', 'pint'],
  ['1', 'fl oz'], ['1', 'fl. oz.'], ['2', 'lbs'], ['1', 'lb.'], ['1', 'oz.'], ['1', 'gal'], ['1', 'qt'], ['1', 'pt'], ['1', 'stick'],
  ['1', 'kilo'], ['1', 'gr'], ['1', 'mg'], ['1', 'gm'], ['1,5', 'kg'], ['0,5', 'l'], ['½', 'tsp'], ['1/2', 'tsp'], ['2-3', 'cups'],
  ['1½-2', 'cups'], ['3', 'tsp'], ['1', '#'], ['1', 'in'], ['20', 'cm'], ['1', 'smidgen'], ['1', 'dash'], ['1', 'pinch'], ['1', 'can']
]
const amountTable = () => AMOUNTS.map(([q, u]) => {
  const a = (f, m) => RC.amountText(q, u, f, m)
  return `{${q}%${u}}  orig=${a(1, 'orig')} | US=${a(1, 'us')} | Met=${a(1, 'metric')} | 2×=${a(2, 'orig')} | ⅓×=${a(1 / 3, 'orig')} | 2× Met=${a(2, 'metric')} | 4× US=${a(4, 'us')}`
}).join('\n') + '\n'

const SENTENCES = [
  'Preheat the oven to 350°F.', 'Preheat oven to 350 degrees F.', 'Preheat oven to 350 F', 'Preheat oven to 350F.',
  'Preheat to 350 degrees.', 'Heat oven to 180C.', 'Heat oven to 180°C (160°C fan), gas mark 4.', '200°C/180°C fan/gas 6',
  'Bake at 425°F for 20 minutes.', 'Bake at 230°C.', 'Bake at 220 °C', 'Chill to 5°C', 'Freeze at -18°C', 'Heat oil to 375°F (190°C)',
  'Cook in a moderate oven', 'Grease a 9x13-inch pan.', 'Grease a 9 x 13 inch pan.', 'Grease a 9x13 in. pan', 'Line a 23cm springform tin.',
  'Use an 8-inch square pan.', 'Cut into 2-inch pieces.', 'Roll to 1/4 inch thick.', 'Roll to ¼-inch thickness.', 'Roll out to 3 mm thick.',
  'Pour in 2 cups of the stock.', 'Add 1 lb 2 oz of flour.', 'Reduce to 1 cup, about 10 minutes.', 'Simmer 1 hour 15 minutes.',
  'Rest 5-10 min.', 'Add 1.5 cm of water', 'Add 2 Tbsp oil', 'Whisk in 1 c. milk', 'Use a 2-quart saucepan', 'Use a 12-inch skillet',
  'Bake 30–35 minutes at 350°F', 'Add 100 g sugar and 1 kg flour', 'Add 12 oz beer', 'Leave 2-3 hours', 'Heat 1,5 l water',
  'Dissolve in 500ml warm water'
]
const sentenceTable = () => SENTENCES.map((p) => `${p}\n  US     ${RC.prose(p, 'us')}\n  Metric ${RC.prose(p, 'metric')}\n  converts=${RC.hasConvertible(p)}`).join('\n') + '\n'

const YIELDS = [
  'Serves 4', '4 servings', '4-6 servings', 'Makes 12 cookies', 'Makes 2 dozen', '1 loaf', '1 loaf (10 slices)', '1 9-inch pie',
  'One 9x13 cake', 'Makes about 3 cups', '24 (2-inch) cookies', '1 (9-inch) tart', '6', '2 x 1 lb loaves', 'Makes 1 quart',
  'serves four', 'Makes 1½ cups'
]
const yieldTable = () => YIELDS.map((y) => `${y} → 2×: ${RC.yieldText(y, 2, 'orig')} | ½×: ${RC.yieldText(y, 0.5, 'orig')} | 2× Met: ${RC.yieldText(y, 2, 'metric')} | ⅓×: ${RC.yieldText(y, 1 / 3, 'orig')}`).join('\n') + '\n'

test('the 127 ingredient lines render as the golden table', () => golden('ingredient-lines.golden.txt', ingredientTable()))
test('the 45 amounts render as the golden table', () => golden('amounts.golden.txt', amountTable()))
test('the 40 step sentences render as the golden table', () => golden('sentences.golden.txt', sentenceTable()))
test('the 17 yields render as the golden table', () => golden('yields.golden.txt', yieldTable()))

// ---------------------------------------------------------------- the 5% check (test/units/scaled-error.ts)

const SCALES = [0.25, 1 / 3, 0.5, 2 / 3, 0.75, 1.25, 1.5, 2, 2.5, 3, 4]
const SIZE = { tsp: 4.92892, tbsp: 14.7868, cup: 236.588, cups: 236.588, ml: 1, L: 1000, g: 1, kg: 1000, oz: 28.3495, lb: 453.592 }

/** A shown amount in ml or g, or null when unreadable: `a pinch` is 1/16 tsp, `a smidgen` 1/32, `scant` a tenth short. */
function shownSize(text) {
  let total = 0
  for (const part of text.split(/\s*\+\s*|(?<=[a-z])(?<!scant)\s+(?=\d)/)) {
    if (/^a (?:pinch|smidgen)$/.test(part)) {
      total += (part.endsWith('pinch') ? 1 / 16 : 1 / 32) * SIZE.tsp
      continue
    }
    if (part.startsWith('scant ')) {
      const inner = shownSize(part.slice(6))
      if (inner === null) return null
      total += inner * RC.SCANT
      continue
    }
    const m = part.match(/^(.+?)\s+(\S+)$/)
    const n = m && RC.parseNumber(m[1])
    if (!m || n === null || !SIZE[m[2]]) return null
    total += n * SIZE[m[2]]
  }
  return total
}

test('every scaled amount is within 5% of the exact value', () => {
  const QUANTITIES = ['1/8', '1/4', '1/3', '1/2', '2/3', '3/4', '1', '1 1/4', '1 1/3', '1 1/2', '1 2/3', '1 3/4', '2', '2 1/4', '2 1/2', '3', '4', '5', '6', '7', '8', '9', '10', '12', '16']
  const METRIC_QUANTITIES = ['1', '2', '5', '7', '15', '25', '100', '125', '150', '250', '400', '500', '750', '1', '1.5']
  const rows = []
  const check = (q, unit) => {
    for (const f of SCALES) {
      const out = RC.amountText(q, unit, f, 'orig')
      const truth = RC.parseNumber(q) * f * SIZE[unit]
      const label = `${q} ${unit} ×${+f.toFixed(3)} → ${out}`
      const band = RC.TINY_TSP[out]
      if (band) {
        const tsp = truth / SIZE.tsp
        rows.push({ label, error: tsp >= band[0] && tsp < band[1] ? 0 : 1 })
        continue
      }
      const shown = shownSize(out)
      rows.push({ label: `${label}${shown === null ? ' (unreadable)' : ''}`, error: shown === null ? 1 : Math.abs(shown - truth) / truth })
    }
  }
  for (const unit of ['tsp', 'tbsp', 'cup']) QUANTITIES.forEach((q) => check(q, unit))
  for (const unit of ['g', 'ml', 'kg', 'oz', 'lb']) METRIC_QUANTITIES.forEach((q) => check(q, unit))
  const bad = rows.filter((r) => r.error > 0.05).map((r) => `${(r.error * 100).toFixed(0)}%  ${r.label}`)
  assert.ok(rows.length >= 1650, `expected 1,650 cases, got ${rows.length}`)
  assert.deepEqual(bad, [], `${bad.length} of ${rows.length} scaled amounts are more than 5% off`)
})
