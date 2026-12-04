/**
 * How Orca colors a plugin grammar in its Source view, for the grammar tests. Read from Orca 1.4.x's
 * renderer (app.asar, out/renderer/assets): plugin-grammar.worker-*.js and plugin-monaco-theme-*.js.
 *
 * 1. Orca's grammar worker tokenizes with vscode-textmate, then gives each token ONE of the 24 Monaco
 *    token types below, sent to Monaco as semantic tokens. It walks the token's scopes from the
 *    innermost out, skips `punctuation.*` scopes, and takes the first that starts with a prefix in
 *    SCOPE_TYPES; a token with only punctuation is `delimiter`, and one with nothing listed is plain.
 *    So `markup.quote`, `entity.name.section` and `meta.*` color nothing, and a scope outside the
 *    table only counts through one further out.
 * 2. A plugin theme colors each token type through one TextMate scope with no language suffix
 *    (TYPE_SCOPES; `keyword.flow` tries `keyword.control`, then `keyword`). Of the theme's
 *    `tokenColors`, the most specific selector that equals or is a prefix of that scope wins, so
 *    `entity.name.tag.yaml` or `meta.embedded entity.name.tag` never apply. A color under 3:1 against
 *    the editor background is dropped.
 * 3. Orca's own light and dark themes are Monaco's `vs` and `vs-dark`, which have no rule for
 *    `identifier`, `function` or `operator`.
 *
 * This file has no bare imports, so it isn't a *.test.ts.
 */

export const TOKEN_TYPES = [
  'comment', 'string', 'regexp', 'number', 'constant', 'keyword', 'keyword.flow', 'type', 'variable.parameter',
  'variable.predefined', 'tag', 'attribute.name', 'attribute.value', 'delimiter', 'annotation', 'invalid',
  'emphasis', 'strong', 'function', 'identifier', 'operator', 'keyword.heading', 'string.link', 'string.raw'
] as const

export type TokenType = (typeof TOKEN_TYPES)[number]

const SCOPE_TYPES: [string, TokenType][] = [
  ['comment', 'comment'], ['string.regexp', 'regexp'], ['string', 'string'], ['constant.numeric', 'number'],
  ['constant.language', 'keyword'], ['constant.character.escape', 'string'], ['constant', 'constant'],
  ['support.constant', 'constant'], ['keyword.control', 'keyword.flow'], ['keyword.operator', 'operator'],
  ['keyword', 'keyword'], ['storage', 'keyword'], ['variable.language', 'keyword'],
  ['variable.parameter', 'variable.parameter'], ['support.variable', 'variable.predefined'], ['variable', 'identifier'],
  ['entity.name.function', 'function'], ['support.function', 'function'], ['entity.name.type', 'type'],
  ['entity.name.class', 'type'], ['entity.name.namespace', 'type'], ['entity.other.inherited-class', 'type'],
  ['support.type', 'type'], ['support.class', 'type'], ['entity.name.tag', 'tag'],
  ['entity.other.attribute-name', 'attribute.name'], ['meta.attribute-value', 'attribute.value'],
  ['entity.name.decorator', 'annotation'], ['meta.decorator', 'annotation'], ['markup.heading', 'keyword.heading'],
  ['markup.bold', 'strong'], ['markup.italic', 'emphasis'], ['markup.raw', 'string.raw'],
  ['markup.inline.raw', 'string.raw'], ['markup.underline.link', 'string.link'], ['invalid', 'invalid']
]

const TYPE_SCOPES: Record<string, string> = {
  comment: 'comment', string: 'string', 'string.link': 'markup.underline.link', 'string.raw': 'markup.inline.raw',
  'keyword.heading': 'markup.heading', regexp: 'string.regexp', number: 'constant.numeric', constant: 'constant',
  keyword: 'keyword', 'keyword.flow': 'keyword.control', operator: 'keyword.operator', delimiter: 'punctuation',
  type: 'entity.name.type', identifier: 'variable', variable: 'variable', 'variable.parameter': 'variable.parameter',
  'variable.predefined': 'support.variable', function: 'entity.name.function', tag: 'entity.name.tag',
  'attribute.name': 'entity.other.attribute-name', 'attribute.value': 'string', annotation: 'meta.decorator',
  invalid: 'invalid', emphasis: 'markup.italic', strong: 'markup.bold'
}

/** Monaco's `vs-dark` and `vs` rules for the token types above (Monaco 0.55, as bundled in Orca). */
const MONACO_BASE: Record<'dark' | 'light', Record<string, string>> = {
  dark: {
    '': '#d4d4d4', invalid: '#f44747', variable: '#74b0df', 'variable.predefined': '#4864aa',
    'variable.parameter': '#9cdcfe', constant: '#569cd6', comment: '#608b4e', number: '#b5cea8', regexp: '#b46695',
    annotation: '#cc6666', type: '#3dc9b0', delimiter: '#dcdcdc', tag: '#569cd6', 'attribute.name': '#9cdcfe',
    'attribute.value': '#ce9178', string: '#ce9178', keyword: '#569cd6', 'keyword.flow': '#c586c0'
  },
  light: {
    '': '#000000', invalid: '#cd3131', variable: '#001188', 'variable.predefined': '#4864aa', constant: '#dd0000',
    comment: '#008000', number: '#098658', regexp: '#800000', annotation: '#808080', type: '#008080',
    delimiter: '#000000', tag: '#800000', 'attribute.name': '#ff0000', 'attribute.value': '#0451a5',
    string: '#a31515', keyword: '#0000ff', 'keyword.flow': '#af00db'
  }
}

export type ThemeFixture = {
  base: 'dark' | 'light'
  editorBackground: string
  tokenColors: { scope: string | string[]; settings: { foreground?: string; fontStyle?: string } }[]
}

const startsWithScope = (scope: string, prefix: string) => scope === prefix || scope.startsWith(`${prefix}.`)

/** The Monaco token type Orca gives a token with these scopes (outermost first), or null for plain. */
export function orcaTokenType(scopes: string[]): TokenType | null {
  let punctuation = false
  for (let i = scopes.length - 1; i >= 0; i--) {
    if (scopes[i].startsWith('punctuation.')) {
      punctuation = true
      continue
    }
    const hit = SCOPE_TYPES.find(([prefix]) => startsWithScope(scopes[i], prefix))
    if (hit) {
      return hit[1]
    }
  }
  return punctuation ? 'delimiter' : null
}

function selectors(rule: ThemeFixture['tokenColors'][number]): string[] {
  return (typeof rule.scope === 'string' ? [rule.scope] : rule.scope)
    .flatMap((s) => s.split(','))
    .map((s) => s.trim())
    .filter((s) => s && !/\s/.test(s))
}

function themeForeground(theme: ThemeFixture, scope: string): string | undefined {
  let best: [number, string] | undefined
  for (const rule of theme.tokenColors) {
    for (const sel of selectors(rule)) {
      const fg = rule.settings.foreground
      const depth = sel.split('.').length
      if (fg !== undefined && startsWithScope(scope, sel) && depth >= (best?.[0] ?? 0)) {
        best = [depth, fg.toLowerCase()]
      }
    }
  }
  return best?.[1]
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
  const lin = (v: number) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

/** Most specific first: `keyword.heading`, then `keyword`, as Monaco's theme trie falls back. */
const prefixes = (type: string) => type.split('.').map((_, i, parts) => parts.slice(0, parts.length - i).join('.'))

/**
 * The foreground Orca draws a token type in: a plugin theme's color where it has one, else Monaco's
 * base rule. Null means the editor's default text color. Font styles aren't modeled.
 */
export function orcaForeground(type: TokenType | null, theme: ThemeFixture | 'dark' | 'light'): string | null {
  if (type === null) {
    return null
  }
  const base = MONACO_BASE[typeof theme === 'string' ? theme : theme.base]
  if (typeof theme !== 'string') {
    for (const name of prefixes(type)) {
      const scope = TYPE_SCOPES[name]
      const fg = scope === undefined ? undefined : themeForeground(theme, scope)
      if (fg !== undefined && contrast(fg.slice(0, 7), theme.editorBackground) >= 3) {
        return fg
      }
    }
  }
  for (const name of prefixes(type)) {
    if (base[name] !== undefined) {
      return base[name] === base[''] ? null : base[name]
    }
  }
  return null
}
