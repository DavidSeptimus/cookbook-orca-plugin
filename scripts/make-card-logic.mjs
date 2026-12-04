#!/usr/bin/env node
/**
 * Writes the recipe card skill's logic block (skills/recipe-card/template.html, between
 * `// BEGIN LOGIC` and `// END LOGIC`) from the plugin's src/card.ts and the modules it imports,
 * bundled by esbuild into one `var RC = (() => { ... })()`. The card then reads amounts, units,
 * regions, yields, timers, colours and the drop cap exactly as the plugin does.
 *
 *   node scripts/make-card-logic.mjs          rewrite the block
 *   node scripts/make-card-logic.mjs --check  exit 1 if the committed block differs from a fresh build
 *
 * esbuild is a development tool only: npx fetches the pinned version once into its cache. Nothing
 * the plugin or the skill runs needs it. The block's header records a hash of the sources and of
 * the bundle; test/recipe-card-skill.test.ts recomputes both without esbuild, so `orca plugin test`
 * fails when src/ changed and the block wasn't regenerated, or the block was edited by hand.
 */

import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { cardSourcesHash, logicBlock, sha256, BEGIN, END, ENTRY, TEMPLATE } from './card-logic-hash.mts'

const ESBUILD = 'esbuild@0.25.12'
const rootUrl = new URL('../', import.meta.url)
const root = fileURLToPath(rootUrl)

function bundle() {
  const code = execFileSync(
    'npx',
    ['--yes', ESBUILD, ENTRY, '--bundle', '--format=iife', '--global-name=RC', '--target=es2022', '--charset=utf8', '--legal-comments=none', '--log-level=warning'],
    { cwd: root, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 }
  )
  // Strict inside the IIFE only: a file-level "use strict" would also bind the page's own script after END LOGIC.
  const head = '"use strict";\nvar RC = (() => {\n'
  if (!code.startsWith(head)) {
    throw new Error(`esbuild's output no longer starts with ${JSON.stringify(head)}`)
  }
  return `var RC = (() => {\n  "use strict";\n${code.slice(head.length)}`
}

function block(code) {
  // The bundle as it will sit in the file: a trailing newline before END LOGIC.
  code = code.endsWith('\n') ? code : `${code}\n`
  return [
    '// GENERATED: do not edit between BEGIN LOGIC and END LOGIC. This is the Cookbook for Orca plugin\'s',
    `// ${ENTRY} and the modules it imports, bundled by ${ESBUILD}. Change the plugin's src/ and run`,
    '//   node scripts/make-card-logic.mjs',
    '// from the plugin repository to regenerate it. Pure functions (no DOM), exposed as `RC`.',
    `// sources-sha256: ${cardSourcesHash(rootUrl)}`,
    `// bundle-sha256: ${sha256(code)}`,
    code
  ].join('\n')
}

const path = new URL(TEMPLATE, rootUrl)
const html = readFileSync(path, 'utf8')
const current = logicBlock(html)
if (current === null) {
  console.error(`${TEMPLATE} has no ${BEGIN.trim()} ... ${END} block`)
  process.exit(2)
}
const next = block(bundle())

if (process.argv.includes('--check')) {
  if (current !== next) {
    console.error(`${TEMPLATE}'s logic block is stale: run node scripts/make-card-logic.mjs`)
    process.exit(1)
  }
  console.log(`${TEMPLATE}'s logic block is up to date`)
} else {
  const start = html.indexOf(BEGIN) + BEGIN.length
  writeFileSync(path, html.slice(0, start) + next + html.slice(html.indexOf(END, start)))
  console.log(`wrote ${TEMPLATE} (${next.length.toLocaleString('en')} characters of logic)`)
}
