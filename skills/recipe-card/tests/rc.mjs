// Loads the card's pure logic (the `// BEGIN LOGIC` ... `// END LOGIC` block in template.html) for the Node tests.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const html = readFileSync(new URL('../template.html', import.meta.url), 'utf8')
const block = html.match(/\/\/ BEGIN LOGIC\n([\s\S]*?)\/\/ END LOGIC/)
assert.ok(block, 'template.html has a BEGIN LOGIC / END LOGIC block')
export const RC = new Function(`${block[1]}\nreturn RC;`)()

/** One Paprika line as the plugin's tests render it: amount, name, then `, note` (test/units/tables.ts renderLine). */
export function renderLine(text, factor, mode) {
  const { amount, name, note } = RC.ingredientView(RC.parseIngredientLine(text), factor, mode)
  return [amount.text, name].filter(Boolean).join(' ') + (note ? `, ${note}` : '')
}

/** One Paprika line as the card shows it: the amount, the name, and the note the way the author wrote it. */
export function cardLine(text, factor, mode = 'orig') {
  const p = RC.ingredientParts(text, factor, mode)
  return [p.lead, p.name].filter(Boolean).join(' ') + p.note
}
