import { assert, test } from 'orca/testing'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { amountTable, ingredientTable, sentenceTable, yieldTable } from './units/tables'
import { scaledErrors } from './units/scaled-error'

/** Compares a rendered table with its golden file; UPDATE_UNIT_TABLES=1 rewrites the file instead. */
function golden(name: string, actual: string): void {
  const file = new URL(`./units/${name}`, import.meta.url)
  if (process.env.UPDATE_UNIT_TABLES || !existsSync(file)) {
    writeFileSync(file, actual)
    return
  }
  const expected = readFileSync(file, 'utf8')
  if (actual === expected) {
    return
  }
  const a = actual.split('\n')
  const e = expected.split('\n')
  const diffs = a.flatMap((line, i) => (line === e[i] ? [] : [`line ${i + 1}\n  got      ${line}\n  expected ${e[i]}`])).slice(0, 12)
  assert.fail(`${name} differs from its golden file:\n${diffs.join('\n')}`)
}

test('the 127 ingredient lines render as the golden table', () => golden('ingredient-lines.golden.txt', ingredientTable()))
test('the 45 structured amounts render as the golden table', () => golden('amounts.golden.txt', amountTable()))
test('the 40 step sentences render as the golden table', () => golden('sentences.golden.txt', sentenceTable()))
test('the 17 yields render as the golden table', () => golden('yields.golden.txt', yieldTable()))

test('every scaled amount is within 5% of the exact value', () => {
  const { cases, bad } = scaledErrors()
  assert.ok(cases >= 1650, `expected 1,650 cases, got ${cases}`)
  assert.deepEqual(bad, [], `${bad.length} of ${cases} scaled amounts are more than 5% off`)
})
