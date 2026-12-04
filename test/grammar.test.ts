/**
 * Tokenizes text with syntaxes/cooklang.tmLanguage.json the way Orca's Source view does: vscode-textmate
 * on oniguruma, with only this plugin's own grammars resolvable (Orca's grammar worker loads nothing
 * else, so `include: source.yaml` would resolve to nothing there and does here too).
 *
 * vscode-textmate and vscode-oniguruma are dev dependencies for the tests only. Orca allows bare
 * imports only in *.test.ts files, so the tokenizer lives here rather than in a helper module.
 */

import { assert, test } from 'orca/testing'
import { readFileSync, readdirSync } from 'node:fs'
import textmate from 'vscode-textmate'
import onig from 'vscode-oniguruma'
import { orcaForeground, orcaTokenType, type ThemeFixture, type TokenType } from './orca-colors'
import { convertRecipe } from '../src/convert'
import { parsePaprika } from '../src/formats/paprika'
import { emptyRecipe, textTokens, type Recipe } from '../src/model'

type Token = { start: number; end: number; scopes: string[] }

const GRAMMAR_URL = new URL('../syntaxes/cooklang.tmLanguage.json', import.meta.url)

function readDevDependency(path: string): Uint8Array {
  try {
    return readFileSync(new URL(`../node_modules/${path}`, import.meta.url))
  } catch {
    throw new Error(`The grammar tests need their dev dependencies: run npm install (missing node_modules/${path})`)
  }
}

let grammarPromise: Promise<textmate.IGrammar> | null = null

function grammar(): Promise<textmate.IGrammar> {
  grammarPromise ??= (async () => {
    const wasm = readDevDependency('vscode-oniguruma/release/onig.wasm')
    await onig.loadWASM(wasm.slice().buffer)
    const own = textmate.parseRawGrammar(readFileSync(GRAMMAR_URL, 'utf8'), 'cooklang.tmLanguage.json')
    const registry = new textmate.Registry({
      onigLib: Promise.resolve({
        createOnigScanner: (sources: string[]) => new onig.OnigScanner(sources),
        createOnigString: (text: string) => new onig.OnigString(text)
      }),
      loadGrammar: async (scopeName: string) => (scopeName === own.scopeName ? own : null)
    })
    const loaded = await registry.loadGrammar('source.cooklang')
    if (!loaded) {
      throw new Error('source.cooklang did not load')
    }
    return loaded
  })()
  return grammarPromise
}

/** Each line's tokens, carrying state from line to line as an editor does. */
async function tokenize(text: string): Promise<{ lines: string[]; tokens: Token[][] }> {
  const g = await grammar()
  const lines = text.split(/\r\n|\r|\n/)
  let state = textmate.INITIAL
  const tokens = lines.map((line) => {
    const r = g.tokenizeLine(line, state)
    state = r.ruleStack
    return r.tokens.map((t) => ({ start: t.startIndex, end: Math.min(t.endIndex, line.length), scopes: t.scopes }))
  })
  return { lines, tokens }
}

function scopesAt(tokens: Token[], column: number): string[] {
  return tokens.find((t) => t.start <= column && column < t.end)?.scopes ?? []
}

function scopeMatches(scope: string, name: string): boolean {
  return scope === name || scope.startsWith(`${name}.`)
}

/**
 * A Sublime-style selector: `a b` needs `a` and then `b` further in, each as a dotted prefix;
 * `- c` (alone or after the positive part) needs `c` to be absent.
 */
function selectorMatches(scopes: string[], selector: string): boolean {
  const [positive, ...negatives] = ` ${selector.trim()}`.split(/\s+-\s+/)
  let at = 0
  for (const name of positive.trim().split(/\s+/).filter(Boolean)) {
    while (at < scopes.length && !scopeMatches(scopes[at], name)) {
      at++
    }
    if (at === scopes.length) {
      return false
    }
    at++
  }
  return negatives.every((neg) => neg.trim().split(/\s+/).every((name) => !scopes.some((s) => scopeMatches(s, name))))
}

const ASSERTION = /^[ \t]*--\s*(<-|\^+)\s+(.+?)\s*$/

/**
 * Runs a syntax test file in Sublime's format: each `-- ^^^ selector` line checks the columns under
 * its carets on the nearest line above that isn't an assertion, and `-- <- selector` checks column 0.
 * An assertion line may be indented, so it doesn't end a YAML block scalar it sits in. Returns the
 * number of assertions and one message per failing assertion.
 */
async function runSyntaxTest(text: string, file: string): Promise<{ assertions: number; failures: string[] }> {
  const { lines, tokens } = await tokenize(text)
  const failures: string[] = []
  let assertions = 0
  let target = -1
  lines.forEach((line, i) => {
    const m = line.match(ASSERTION)
    if (!m) {
      target = i
      return
    }
    assertions++
    if (target < 0) {
      failures.push(`${file}:${i + 1}: assertion before any line to test`)
      return
    }
    const first = m[1] === '<-' ? 0 : line.indexOf('^')
    const count = m[1] === '<-' ? 1 : m[1].length
    for (let col = first; col < first + count; col++) {
      if (col >= lines[target].length) {
        failures.push(`${file}:${i + 1}: column ${col} is past the end of line ${target + 1}`)
        break
      }
      const scopes = scopesAt(tokens[target], col)
      if (!selectorMatches(scopes, m[2])) {
        failures.push(
          `${file}:${i + 1}: line ${target + 1} col ${col} '${lines[target][col]}' wants ${m[2]}, has ${scopes.join(' ')}`
        )
        break
      }
    }
  })
  return { assertions, failures }
}

function syntaxTestFiles(): { name: string; text: string }[] {
  const dir = new URL('./grammar/', import.meta.url)
  return readdirSync(dir)
    .filter((name) => name.endsWith('.cook'))
    .sort()
    .map((name) => ({ name, text: readFileSync(new URL(name, dir), 'utf8') }))
}

// Syntax tests in test/grammar/: upstream-*.cook are ported from cooklang/CookSublime with our scope
// names; the rest are ours or derived from cooklang/CookVSCode's grammar and test recipes.
for (const { name, text } of syntaxTestFiles()) {
  test(`grammar: ${name}`, async () => {
    const { assertions, failures } = await runSyntaxTest(text, name)
    assert.ok(assertions > 0, `${name} has no assertions`)
    assert.deepEqual(failures, [])
  })
}

test('grammar: well-formed recipes show nothing as invalid', async () => {
  for (const path of ['../samples/shakshuka.cook', '../samples/eggs-benedict.cook', '../samples/sauces/hollandaise.cook', '../templates/new-recipe.cook']) {
    const { lines, tokens } = await tokenize(readFileSync(new URL(path, import.meta.url), 'utf8'))
    const invalid = tokens.flatMap((line, i) =>
      line.filter((t) => t.scopes.some((s) => s.startsWith('invalid'))).map((t) => `${path}:${i + 1} '${lines[i].slice(t.start, t.end)}'`)
    )
    assert.deepEqual(invalid, [])
  }
})

/** Each prefix of `target` as it's typed, with { and ( closed for you as Orca's editor does. */
function typedPrefixes(target: string): string[] {
  const closers: Record<string, string> = { '{': '}', '(': ')' }
  const out: string[] = []
  let text = ''
  let cursor = 0
  for (const ch of target) {
    if (text[cursor] === ch && (ch === '}' || ch === ')')) {
      cursor++
    } else {
      const close = closers[ch] && (cursor === text.length || /\s/.test(text[cursor])) ? closers[ch] : ''
      text = text.slice(0, cursor) + ch + close + text.slice(cursor)
      cursor++
    }
    out.push(text)
  }
  return out
}

test('grammar: typing markup with auto-closed brackets never shows anything as invalid', async () => {
  const red: string[] = []
  const targets = [
    'Add @olive oil{2%tbsp}(chopped), a #pan{} and wait ~{5%minutes}.',
    // Names that run past punctuation to their braces (cooklang-rs reads them so), and prose with braces after a mention.
    'Add @butter, melted{1%tbsp} and @almond butter (optional){1.5%tsp} to a #9" x 5" loaf pan{}.',
    'Season with @salt. Serve in a bowl {or a cup}.',
    // A note right after an unbraced name, as cooklang-rs reads it.
    'Season with @salt(to taste), heat a #pan(large) and a #pot{}(lidded).',
    // Markup problems are marked only where no typing passes through them.
    'Simmer 55 to ~{65%minutes} with @tomatoes{14.5%oz}(1 can) in a #pot{} {for now}.'
  ]
  for (const target of targets) {
    for (const text of typedPrefixes(target)) {
      const { tokens } = await tokenize(text)
      if (tokens[0].some((t) => t.scopes.some((s) => s.startsWith('invalid')))) {
        red.push(text)
      }
    }
  }
  assert.deepEqual(red, [])
})

/** Text a Paprika recipe can hold that Cooklang would read as markup. */
const awkward: Recipe = {
  ...emptyRecipe(),
  title: 'Awkward',
  ingredientSections: [{ id: 'i', title: '', items: [{ id: 'a', quantity: '100', unit: 'g', name: 'St. Agur', note: 'crumbled (not too small)', optional: false, fixed: false, quantityEditable: false }] }],
  stepSections: [{ id: 's', title: '', steps: ['Use a #2 tin -- or any. Mail me@example.com about ~{this} [- not -].', '= Not a section', 'Add the St. Agur(twice) for 5 min.'].map((t, i) => ({ id: `${i}`, source: t, tokens: textTokens(t) })) }],
  notes: [{ id: 'n', text: 'Keeps -- covered -- for a week.' }]
}

test('grammar: Paprika recipes saved as Cooklang highlight as the card reads them', async () => {
  const problems: string[] = []
  let mentions = 0
  for (const sample of ['lemon-tart.paprikarecipe', 'weeknight.paprikarecipes', 'recipe-box.paprikarecipes']) {
    const file = await parsePaprika(new Uint8Array(readFileSync(new URL(`../samples/${sample}`, import.meta.url))))
    for (const recipe of [...file.recipes, ...(sample.startsWith('lemon') ? [awkward] : [])]) {
      const { text } = convertRecipe(recipe, 'cooklang')
      const { lines, tokens } = await tokenize(text)
      const body = lines.indexOf('---', 1) + 1
      lines.forEach((line, i) => {
        const where = `${recipe.title}:${i + 1}`
        for (const t of tokens[i]) {
          if (t.scopes.some((s) => s.startsWith('invalid'))) {
            problems.push(`${where} invalid '${line.slice(t.start, t.end)}'`)
          }
        }
        if (i < body || /^\s*[>=]/.test(line)) {
          return
        }
        // Every mention the writer made is scoped as the card reads it: an ingredient's name, a timer's quantity.
        for (const m of line.matchAll(/@(?=\S)[^@{]*\{|~\{/g)) {
          const timer = m[0].startsWith('~')
          const col = (m.index ?? 0) + (timer ? 2 : 1)
          const want = timer ? 'constant.numeric.quantity' : 'variable.other.ingredient'
          mentions++
          if (!selectorMatches(scopesAt(tokens[i], col), want)) {
            problems.push(`${where} col ${col} wants ${want}, has ${scopesAt(tokens[i], col).join(' ')}`)
          }
        }
      })
    }
  }
  assert.ok(mentions > 100, `${mentions} mentions checked`)
  assert.deepEqual(problems, [])
})

// Colors in Orca's Source view. Orca gives each token one of 24 Monaco token types and colors the
// type through one TextMate scope (test/orca-colors.ts), so the grammar picks scopes whose types
// themes color, and keeps its own Cooklang scopes under them. The themes in test/themes/ are copies
// of the token rules of Armada, Catppuccin and Nord for Orca, each under the MIT License.

/** Each part of samples/shakshuka.cook: its line, text to find there, and the type Orca should give it. */
const SHAKSHUKA_PARTS: [string, number, string, TokenType | null][] = [
  ['front matter key', 2, 'title', 'type'],
  ['front matter value', 2, 'Shakshuka', 'string'],
  ['front matter number', 4, '4', 'number'],
  ['front matter link', 9, 'https', 'string.link'],
  ['list item', 11, 'breakfast', 'string'],
  ['note', 16, 'Use the', 'string'],
  ['section', 18, 'Sauce', 'keyword.heading'],
  ['section marker', 18, '=', 'keyword.heading'],
  ['step text', 20, 'Warm', null],
  ['ingredient sigil', 20, '@', 'keyword'],
  ['ingredient', 20, 'olive oil', 'string'],
  ['amount brace', 20, '{3', 'keyword'],
  ['quantity', 20, '3%', 'number'],
  ['unit separator', 20, '%tbsp', 'keyword'],
  ['unit', 20, 'tbsp', 'keyword'],
  ['cookware sigil', 20, '#', 'keyword'],
  ['cookware', 20, 'frying pan', 'type'],
  ['preparation note', 20, 'thinly', 'comment'],
  ['timer sigil', 20, '~', 'keyword'],
  ['optional modifier', 22, '?', 'keyword'],
  ['comment', 22, "don't", 'comment'],
  ['fixed amount', 24, '=1', 'keyword'],
  ['named timer', 24, 'sauce{', 'function'],
  ['range', 24, '10-12', 'number']
]

const THEMES = ['armada', 'armada-light', 'catppuccin-mocha', 'catppuccin-latte', 'nord'].map((name) => ({
  name,
  theme: JSON.parse(readFileSync(new URL(`./themes/${name}.json`, import.meta.url), 'utf8')) as ThemeFixture
}))

async function shakshukaTypes(): Promise<Map<string, TokenType | null>> {
  const { lines, tokens } = await tokenize(readFileSync(new URL('../samples/shakshuka.cook', import.meta.url), 'utf8'))
  return new Map(
    SHAKSHUKA_PARTS.map(([part, line, needle]) => {
      const column = lines[line - 1].indexOf(needle)
      assert.ok(column >= 0, `${part}: '${needle}' isn't on line ${line}`)
      return [part, orcaTokenType(scopesAt(tokens[line - 1], column))]
    })
  )
}

test('grammar: Orca gives each part of a recipe the intended token type', async () => {
  const types = await shakshukaTypes()
  assert.deepEqual(
    SHAKSHUKA_PARTS.map(([part]) => [part, types.get(part)]),
    SHAKSHUKA_PARTS.map(([part, , , type]) => [part, type])
  )
})

test('grammar: ingredients, cookware, timers, quantities and units differ in color in every theme', async () => {
  const types = await shakshukaTypes()
  const all = [...THEMES, { name: 'Orca dark', theme: 'dark' as const }, { name: 'Orca light', theme: 'light' as const }]
  const problems: string[] = []
  for (const { name, theme } of all) {
    const color = (part: string) => orcaForeground(types.get(part) ?? null, theme)
    const distinct = ['ingredient', 'cookware', 'quantity', 'unit']
    // Orca's own themes are Monaco's, which color no function names: a named timer is plain there.
    // Elsewhere it may share the quantity's color (Armada colors functions and numbers alike), with
    // the brace between them.
    const named = typeof theme === 'string' ? [] : ['named timer']
    for (const part of [...distinct, ...named, 'note', 'preparation note', 'comment', 'front matter key', 'front matter value']) {
      if (color(part) === null) {
        problems.push(`${name}: ${part} is plain`)
      }
    }
    const pairs = [
      ...distinct.flatMap((a, i) => distinct.slice(i + 1).map((b) => [a, b])),
      ...named.flatMap((a) => ['ingredient', 'cookware', 'unit'].map((b) => [a, b])),
      ['front matter key', 'front matter value'],
      ['front matter key', 'front matter number'],
      ['front matter value', 'front matter number']
    ]
    for (const [a, b] of pairs) {
      if (color(a) === color(b)) {
        problems.push(`${name}: ${a} and ${b} are both ${color(a)}`)
      }
    }
  }
  assert.deepEqual(problems, [])
})
