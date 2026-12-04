/**
 * The scaling error check: every Scale option (except 1×) over common amounts in tsp, tbsp,
 * cup, g, ml, kg, oz and lb, 1,650 cases, each shown amount compared with the exact value.
 * Compound amounts (`½ cup + 1 tbsp`, `1 lb 2 oz`) are added up. Below ⅛ tsp no spoon measures,
 * so `scant ⅛ tsp`, `pinch` and `smidgen` are named sizes: they count as right when the exact
 * amount is in the band the name stands for, and are listed apart.
 */

import { parseNumber } from '../../src/quantity'
import { amountText, SCALE_OPTIONS, SCANT, TINY_TSP } from '../../src/units'

const SIZE: Record<string, number> = {
  tsp: 4.92892, tbsp: 14.7868, cup: 236.588, cups: 236.588, ml: 1, L: 1000, g: 1, kg: 1000, oz: 28.3495, lb: 453.592
}

/** The shown amount in ml or g, or null when it can't be read. `a pinch` is 1/16 tsp, `a smidgen` 1/32, `scant` a tenth short. */
export function shownSize(text: string): number | null {
  let total = 0
  for (const part of text.split(/\s*\+\s*|(?<=[a-z])(?<!scant)\s+(?=\d)/)) {
    if (/^a (?:pinch|smidgen)$/.test(part)) {
      total += (part.endsWith('pinch') ? 1 / 16 : 1 / 32) * SIZE.tsp
      continue
    }
    if (part.startsWith('scant ')) {
      const inner = shownSize(part.slice(6))
      if (inner === null) {
        return null
      }
      total += inner * SCANT
      continue
    }
    const m = part.match(/^(.+?)\s+(\S+)$/)
    const n = m && parseNumber(m[1])
    if (!m || n === null || !SIZE[m[2]]) {
      return null
    }
    total += n * SIZE[m[2]]
  }
  return total
}

const QUANTITIES = ['1/8', '1/4', '1/3', '1/2', '2/3', '3/4', '1', '1 1/4', '1 1/3', '1 1/2', '1 2/3', '1 3/4', '2', '2 1/4', '2 1/2', '3', '4', '5', '6', '7', '8', '9', '10', '12', '16']
const METRIC_QUANTITIES = ['1', '2', '5', '7', '15', '25', '100', '125', '150', '250', '400', '500', '750', '1', '1.5']

export interface ScaledCase {
  text: string
  error: number
}

export function scaledErrors(limit = 0.05): { cases: number; bad: string[]; tiny: string[] } {
  const rows: ScaledCase[] = []
  const tiny: string[] = []
  const check = (q: string, unit: string) => {
    for (const [f] of SCALE_OPTIONS) {
      if (f === 1) {
        continue
      }
      const out = amountText(q, unit, f, 'orig')
      const truth = (parseNumber(q) ?? 0) * f * SIZE[unit]
      const label = `${q} ${unit} ×${+f.toFixed(3)} → ${out}`
      const band = TINY_TSP[out]
      if (band) {
        const tsp = truth / SIZE.tsp
        tiny.push(label)
        rows.push({ text: label, error: tsp >= band[0] && tsp < band[1] ? 0 : 1 })
        continue
      }
      const shown = shownSize(out)
      rows.push({ text: `${label}${shown === null ? ' (unreadable)' : ''}`, error: shown === null ? 1 : Math.abs(shown - truth) / truth })
    }
  }
  for (const unit of ['tsp', 'tbsp', 'cup']) {
    QUANTITIES.forEach((q) => check(q, unit))
  }
  for (const unit of ['g', 'ml', 'kg', 'oz', 'lb']) {
    METRIC_QUANTITIES.forEach((q) => check(q, unit))
  }
  const bad = rows
    .filter((r) => r.error > limit)
    .sort((a, b) => b.error - a.error)
    .map((r) => `${(r.error * 100).toFixed(0)}%  ${r.text}`)
  return { cases: rows.length, bad, tiny }
}
