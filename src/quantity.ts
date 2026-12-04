/** Quantities as people write them: `2`, `1.5`, `1/2`, `1 1/2`, `1½`, `½`, ranges `2-3`. */

const VULGAR: Record<string, number> = {
  '½': 1 / 2,
  '⅓': 1 / 3,
  '⅔': 2 / 3,
  '¼': 1 / 4,
  '¾': 3 / 4,
  '⅕': 1 / 5,
  '⅖': 2 / 5,
  '⅗': 3 / 5,
  '⅘': 4 / 5,
  '⅙': 1 / 6,
  '⅚': 5 / 6,
  '⅛': 1 / 8,
  '⅜': 3 / 8,
  '⅝': 5 / 8,
  '⅞': 7 / 8
}
export const VULGAR_CHARS = Object.keys(VULGAR).join('')

/** One number as written, at the start of a string: also `1,5` (decimal comma) and `.5`. */
export const NUMBER_SOURCE = `(?:\\d+\\s+\\d+\\s*\\/\\s*\\d+|\\d+\\s*[${VULGAR_CHARS}]|\\d+\\s*\\/\\s*\\d+|\\d+(?:[.,]\\d+)?|\\.\\d+|[${VULGAR_CHARS}])`
const RANGE_SEPARATOR = '\\s*(?:-|–|—|to)\\s*'

const NUMBER_ONLY = new RegExp(`^${NUMBER_SOURCE}$`)
const RANGE_ONLY = new RegExp(`^(${NUMBER_SOURCE})${RANGE_SEPARATOR}(${NUMBER_SOURCE})$`)
/** A number or range at the start of an ingredient line. */
export const LEADING_AMOUNT = new RegExp(`^(${NUMBER_SOURCE})(?:${RANGE_SEPARATOR}(${NUMBER_SOURCE}))?`)

export type Amount =
  | { kind: 'number'; value: number }
  | { kind: 'range'; from: number; to: number }
  | { kind: 'text'; text: string }

export function parseNumber(text: string): number | null {
  const s = text.trim()
  if (!NUMBER_ONLY.test(s)) {
    return null
  }
  let m = s.match(/^(\d+)\s+(\d+)\s*\/\s*(\d+)$/)
  if (m) {
    return Number(m[3]) === 0 ? null : Number(m[1]) + Number(m[2]) / Number(m[3])
  }
  m = s.match(new RegExp(`^(\\d+)\\s*([${VULGAR_CHARS}])$`))
  if (m) {
    return Number(m[1]) + VULGAR[m[2]]
  }
  m = s.match(/^(\d+)\s*\/\s*(\d+)$/)
  if (m) {
    return Number(m[2]) === 0 ? null : Number(m[1]) / Number(m[2])
  }
  if (VULGAR[s] !== undefined) {
    return VULGAR[s]
  }
  // `1,500` is fifteen hundred; `1,5` and `0,250` are decimal commas.
  return Number(isThousands(s) ? s.replace(',', '') : s.replace(',', '.'))
}

/** `1,500`: a comma before exactly three digits, not after a lone zero, groups thousands. */
export function isThousands(text: string): boolean {
  return /^[1-9]\d{0,2},\d{3}$/.test(text.trim())
}

/** True when the number is written with a decimal comma (`1,5`), so output should keep it. */
export function usesDecimalComma(text: string): boolean {
  return /\d,\d/.test(text) && !text.split(/\s*(?:-|–|—|to)\s*/).some(isThousands)
}

export function parseAmount(text: string): Amount | null {
  const s = text.trim()
  if (!s) {
    return null
  }
  const single = parseNumber(s)
  if (single !== null) {
    return { kind: 'number', value: single }
  }
  const range = s.match(RANGE_ONLY)
  if (range) {
    const from = parseNumber(range[1])
    const to = parseNumber(range[2])
    if (from !== null && to !== null) {
      return { kind: 'range', from, to }
    }
  }
  return { kind: 'text', text: s }
}

const FRACTIONS: [number, string][] = [
  [0, ''],
  [1 / 8, '⅛'],
  [1 / 4, '¼'],
  [1 / 3, '⅓'],
  [3 / 8, '⅜'],
  [1 / 2, '½'],
  [5 / 8, '⅝'],
  [2 / 3, '⅔'],
  [3 / 4, '¾'],
  [7 / 8, '⅞'],
  [1, '']
]

/** A friendly number: kitchen fractions below 10, whole numbers or one decimal above. */
export function formatNumber(n: number): string {
  if (!Number.isFinite(n)) {
    return ''
  }
  if (n >= 10) {
    const rounded = Math.round(n * 10) / 10
    return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1)
  }
  let whole = Math.floor(n + 1e-9)
  const frac = n - whole
  let best = FRACTIONS[0]
  for (const option of FRACTIONS) {
    if (Math.abs(option[0] - frac) < Math.abs(best[0] - frac)) {
      best = option
    }
  }
  if (Math.abs(best[0] - frac) > 0.03) {
    return String(Math.round(n * 100) / 100)
  }
  if (best[0] === 1) {
    whole += 1
    best = FRACTIONS[0]
  }
  if (whole === 0 && !best[1]) {
    return n > 0 ? String(Math.round(n * 100) / 100) : '0'
  }
  return `${whole ? whole : ''}${best[1]}`
}

/** A quantity as the card shows it: `1/2` as `½`, `2-3` as `2–3`; text stays as written. */
export function displayQuantity(quantity: string): string {
  const amount = parseAmount(quantity)
  if (!amount || amount.kind === 'text') {
    return quantity
  }
  // `1/2` reads as `½`, but a fraction with no kitchen glyph (`1/16`) keeps its slash.
  const kitchen = (written: string, value: number) => {
    const shown = formatNumber(value)
    return /\//.test(written) && !/\./.test(shown) ? shown : written.trim().replace(/\s*\/\s*/, '/')
  }
  if (amount.kind === 'number') {
    return kitchen(quantity, amount.value)
  }
  const [from, to] = quantity.trim().split(/\s*(?:-|–|—|to)\s*/)
  return `${kitchen(from, amount.from)}–${kitchen(to ?? '', amount.to)}`
}
