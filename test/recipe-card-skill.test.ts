/**
 * The recipe card chat skill (skills/recipe-card/). It ships its own copy of the fonts, so its
 * folder works when linked or copied into an agent's skills folder by itself; the copy must stay
 * the plugin's, byte for byte, license included. Its template's logic block is generated from
 * src/card.ts (scripts/make-card-logic.mjs) and must match src/ as it is now.
 */

import { assert, test } from 'orca/testing'
import { readdirSync, readFileSync } from 'node:fs'
import { cardSourcesHash, END, logicBlock, readBlock, sha256, TEMPLATE } from '../scripts/card-logic-hash.mts'

const root = new URL('../', import.meta.url)
const fonts = (dir: string) => readdirSync(new URL(dir, root)).filter((f) => /\.(?:woff2|txt)$/.test(f)).sort()

test('the skill’s fonts and OFL.txt are the plugin’s, byte for byte', () => {
  assert.deepEqual(fonts('skills/recipe-card/fonts/'), fonts('assets/fonts/'))
  for (const file of fonts('assets/fonts/')) {
    const ours = readFileSync(new URL(`assets/fonts/${file}`, root))
    const skill = readFileSync(new URL(`skills/recipe-card/fonts/${file}`, root))
    assert.ok(ours.length === skill.length && ours.every((byte, i) => byte === skill[i]), file)
  }
})

const html = readFileSync(new URL(TEMPLATE, root), 'utf8')

test('the card’s logic block is the plugin’s src/ as it is now (node scripts/make-card-logic.mjs)', () => {
  const text = logicBlock(html)
  assert.ok(text !== null, `${TEMPLATE} has a BEGIN LOGIC / END LOGIC block`)
  const block = readBlock(text as string)
  assert.ok(block, 'the block has the generated header with its hashes')
  const { sources, bundle, code } = block as NonNullable<typeof block>
  assert.equal(sha256(code), bundle, 'the generated block was edited by hand: change src/ instead and run node scripts/make-card-logic.mjs')
  assert.equal(cardSourcesHash(root), sources, 'src/ changed since the block was generated: run node scripts/make-card-logic.mjs')
})

test('everything the card’s page script calls on RC is in the generated logic', () => {
  const RC = new Function(`${logicBlock(html)}\nreturn RC;`)() as Record<string, unknown>
  const page = html.slice(html.indexOf(END))
  const used = [...new Set([...page.matchAll(/\bRC\.([A-Za-z_]\w*)/g)].map((m) => m[1]))]
  assert.ok(used.length > 30, 'the page script uses RC')
  assert.deepEqual(used.filter((name) => RC[name] === undefined), [])
})
