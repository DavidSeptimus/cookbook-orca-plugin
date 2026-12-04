/**
 * The units test tables, rendered through the same
 * calls the card makes. `test/units-tables.test.ts` compares each rendering with its golden file
 * in this folder; run the tests with UPDATE_UNIT_TABLES=1 to rewrite the goldens, then read the diff.
 */

import { readFileSync } from 'node:fs'
import { parseIngredientLine } from '../../src/ingredient-line'
import { yieldText } from '../../src/servings'
import { ingredientView } from '../../src/ingredient-view'
import { amountText, prose, hasConvertible, type UnitMode } from '../../src/units'

/** One ingredient line as the card shows it: amount, name and note. */
export function renderLine(line: string, factor: number, mode: UnitMode): string {
  const i = parseIngredientLine(line)
  const { amount, name, note } = ingredientView({ ...i, fixed: false }, factor, mode)
  return [amount.text, name].filter(Boolean).join(' ') + (note ? `, ${note}` : '')
}

export const INGREDIENT_LINES = readFileSync(new URL('./ingredient-lines.txt', import.meta.url), 'utf8')
  .split('\n')
  .filter((l) => l.trim() && !l.startsWith('#'))

export function ingredientTable(): string {
  return INGREDIENT_LINES.map((l) => {
    const p = parseIngredientLine(l)
    const r = (f: number, m: UnitMode) => renderLine(l, f, m)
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

/** The 45 structured `{quantity%unit}` pairs (the Cooklang path). */
export const AMOUNTS: [string, string][] = [
  ['1', 'T'], ['1', 't'], ['1', 'Tbsp'], ['1', 'TBSP'], ['1', 'tbl'], ['1', 'c'], ['1', 'C'], ['1', 'c.'], ['1', 'l'], ['1', 'L'],
  ['250', 'mL'], ['5', 'cl'], ['2', 'dl'], ['1', 'dessertspoon'], ['1', 'dsp'], ['1', 'UK pint'], ['1', 'imperial pint'], ['1', 'pint'],
  ['1', 'fl oz'], ['1', 'fl. oz.'], ['2', 'lbs'], ['1', 'lb.'], ['1', 'oz.'], ['1', 'gal'], ['1', 'qt'], ['1', 'pt'], ['1', 'stick'],
  ['1', 'kilo'], ['1', 'gr'], ['1', 'mg'], ['1', 'gm'], ['1,5', 'kg'], ['0,5', 'l'], ['½', 'tsp'], ['1/2', 'tsp'], ['2-3', 'cups'],
  ['1½-2', 'cups'], ['3', 'tsp'], ['1', '#'], ['1', 'in'], ['20', 'cm'], ['1', 'smidgen'], ['1', 'dash'], ['1', 'pinch'], ['1', 'can']
]

export function amountTable(): string {
  return AMOUNTS.map(([q, u]) => {
    const a = (f: number, m: UnitMode) => amountText(q, u, f, m)
    return `{${q}%${u}}  orig=${a(1, 'orig')} | US=${a(1, 'us')} | Met=${a(1, 'metric')} | 2×=${a(2, 'orig')} | ⅓×=${a(1 / 3, 'orig')} | 2× Met=${a(2, 'metric')} | 4× US=${a(4, 'us')}`
  }).join('\n') + '\n'
}

/** The 40 step sentences: temperatures, pans, lengths, mixed units. */
export const SENTENCES = [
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

export function sentenceTable(): string {
  return SENTENCES.map((p) => `${p}\n  US     ${prose(p, 'us')}\n  Metric ${prose(p, 'metric')}\n  converts=${hasConvertible(p)}`).join('\n') + '\n'
}

/** The 17 yields. */
export const YIELDS = [
  'Serves 4', '4 servings', '4-6 servings', 'Makes 12 cookies', 'Makes 2 dozen', '1 loaf', '1 loaf (10 slices)', '1 9-inch pie',
  'One 9x13 cake', 'Makes about 3 cups', '24 (2-inch) cookies', '1 (9-inch) tart', '6', '2 x 1 lb loaves', 'Makes 1 quart',
  'serves four', 'Makes 1½ cups'
]

export function yieldTable(): string {
  return YIELDS.map((y) => `${y} → 2×: ${yieldText(y, 2, 'orig')} | ½×: ${yieldText(y, 0.5, 'orig')} | 2× Met: ${yieldText(y, 2, 'metric')} | ⅓×: ${yieldText(y, 1 / 3, 'orig')}`).join('\n') + '\n'
}
