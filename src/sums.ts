/**
 * An ingredient's total when the steps mention it more than once (Cooklang `@flour{1%cup}` …
 * `@flour{2%cups}`). Amounts of one dimension add up: the same unit keeps the author's unit
 * (`3 cups`), different units of one system become the handiest measure of it (`½ cup` and
 * `4 tbsp` are `¾ cup`), and in US or Metric everything of a dimension adds up in that system.
 * What can't be added (`100 g + ½ cup`, `100 g + 4 oz` as written, `a pinch`) stays a list of
 * parts, each scaled and converted on its own. Locked amounts (`{=1%tsp}`) never add to ones
 * that scale. Display only: the steps keep their own amounts.
 */

import type { Ingredient, MentionAmount } from './model'
import { isPlural, unitFor } from './plural'
import { formatNumber, parseAmount } from './quantity'
import { shownAmount, type Shown } from './kitchen'
import { toMetric, toUS, unitIndex, unitInfo, type Kind, type System, type UnitMode } from './units'

type Numbered = { vals: number[]; unit: string; fixed: boolean; info: ReturnType<typeof unitInfo>; key: string }

type Group =
  | { type: 'text'; part: MentionAmount }
  /** Every part in one unit (spellings aside): their sum in that unit. */
  | { type: 'same'; fixed: boolean; quantity: string; unit: string }
  /** One dimension in several units: the sum in ml, g or mm. */
  | { type: 'mixed'; fixed: boolean; kind: Kind; system: System; base: number[] }

function addVals(a: number[], b: number[]): number[] {
  const from = a[0] + b[0]
  const to = (a[1] ?? a[0]) + (b[1] ?? b[0])
  return a.length > 1 || b.length > 1 ? [from, to] : [from]
}

function formatVals(vals: number[]): string {
  return vals.map(formatNumber).join('–')
}

/** A count unit's key, so `clove` and `cloves` add up. */
function countKey(unit: string): string {
  return unitFor(unit.trim(), [1]).toLowerCase()
}

/** The parts grouped as they add up for `mode`, in the order each group first appears. */
export function groupAmounts(parts: MentionAmount[], mode: UnitMode): Group[] {
  const numbered: (Numbered | MentionAmount)[] = parts.map((part) => {
    const amount = parseAmount(part.quantity)
    if (!amount || amount.kind === 'text') {
      return part
    }
    const vals = amount.kind === 'number' ? [amount.value] : [amount.from, amount.to]
    const info = unitInfo(part.unit)
    return { vals, unit: part.unit.trim(), fixed: part.fixed, info, key: '' }
  })
  // As written, amounts of one dimension in two systems (100 g, 4 oz) stay apart; spoons join either.
  const systems = new Map<string, Set<System>>()
  for (const n of numbered) {
    if ('vals' in n && n.info && n.info.system !== 'spoon') {
      const k = `${n.fixed}|${n.info.kind}`
      systems.set(k, (systems.get(k) ?? new Set()).add(n.info.system))
    }
  }
  for (const n of numbered) {
    if (!('vals' in n)) {
      continue
    }
    if (!n.info) {
      n.key = `${n.fixed}|count|${countKey(n.unit)}`
      continue
    }
    const k = `${n.fixed}|${n.info.kind}`
    const present = systems.get(k)
    const split = mode === 'orig' && present && present.size > 1
    n.key = split ? `${k}|${n.info.system === 'spoon' ? 'us' : n.info.system}` : k
  }
  const byKey = new Map<string, Numbered[]>()
  const out: (Group | string)[] = []
  for (const n of numbered) {
    if (!('vals' in n)) {
      out.push({ type: 'text', part: n })
      continue
    }
    if (!byKey.has(n.key)) {
      byKey.set(n.key, [])
      out.push(n.key)
    }
    byKey.get(n.key)?.push(n)
  }
  return out.map((g) => (typeof g === 'string' ? toGroup(byKey.get(g) as Numbered[]) : g))
}

function toGroup(members: Numbered[]): Group {
  const fixed = members[0].fixed
  const first = members[0].info
  const sameUnit = first ? members.every((m) => unitIndex(m.unit) === unitIndex(members[0].unit)) : true
  if (sameUnit) {
    const vals = members.map((m) => m.vals).reduce(addVals)
    // The author's spelling, from a part whose number agrees with the sum's (`2 tablespoons`).
    const plural = isPlural(vals)
    const like = members.find((m) => isPlural(m.vals) === plural) ?? members[0]
    return { type: 'same', fixed, quantity: formatVals(vals), unit: unitFor(like.unit, vals) }
  }
  const info = first as NonNullable<Numbered['info']>
  const base = members.map((m) => m.vals.map((v) => v * (m.info?.size ?? 1))).reduce(addVals)
  const nonSpoon = members.find((m) => m.info?.system !== 'spoon')?.info?.system
  return { type: 'mixed', fixed, kind: info.kind, system: nonSpoon ?? 'spoon', base }
}

function groupShown(group: Group, factor: number, mode: UnitMode, note: string): Shown {
  if (group.type === 'text') {
    return shownAmount(group.part.quantity, group.part.unit, factor, mode, group.part.fixed, note)
  }
  if (group.type === 'same') {
    return shownAmount(group.quantity, group.unit, factor, mode, group.fixed, note)
  }
  const base = group.base.map((v) => v * (group.fixed ? 1 : factor))
  const target = mode === 'orig' ? group.system : mode === 'us' ? 'us' : 'met'
  // Metric keeps teaspoons and tablespoons, as it does for one amount.
  const spoons = group.system === 'spoon' && (target !== 'met' || Math.max(...base) < 59)
  return { text: target === 'met' && !spoons ? toMetric(group.kind, base) : toUS(group.kind, base, target === 'us'), count: [] }
}

/** Several amounts of one ingredient as the list shows them: summed where they can be, scaled and converted. */
export function amountsShown(parts: MentionAmount[], factor: number, mode: UnitMode, note = ''): Shown {
  const shown = groupAmounts(parts, mode).map((g) => groupShown(g, factor, mode, note)).filter((s) => s.text)
  const text = shown.map((s) => s.text).join(' + ')
  const exact = shown.some((s) => s.exact) ? shown.map((s) => s.exact ?? s.text).join(' + ') : undefined
  return { text, count: shown.length === 1 ? shown[0].count : [], ...(exact ? { exact } : {}) }
}

export function amountsText(parts: MentionAmount[], factor: number, mode: UnitMode): string {
  return amountsShown(parts, factor, mode).text
}

/** The ingredient list's amount for an ingredient: summed from its mentions when it has several, with the kitchen's rounding. */
export function ingredientAmount(item: Pick<Ingredient, 'quantity' | 'unit' | 'fixed' | 'note' | 'parts'>, factor: number, mode: UnitMode): Shown {
  return item.parts ? amountsShown(item.parts, factor, mode, item.note) : shownAmount(item.quantity, item.unit, factor, mode, item.fixed, item.note)
}

/**
 * The quantity and unit the model keeps for several mentions, as written at 1×: the sum in one
 * unit when they add up to one (`3`, `cups`), otherwise the parts as text with no unit.
 */
export function summedAmount(parts: MentionAmount[]): { quantity: string; unit: string; fixed: boolean } {
  const groups = groupAmounts(parts, 'orig')
  const only = groups.length === 1 ? groups[0] : null
  if (only?.type === 'same') {
    return { quantity: only.quantity, unit: only.unit, fixed: only.fixed }
  }
  return { quantity: amountsText(parts, 1, 'orig'), unit: '', fixed: parts.every((p) => p.fixed) }
}
