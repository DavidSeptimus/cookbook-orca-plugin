// Ported from the plugin's test/palette.test.ts: the Cookbook page's colours follow the
// theme, and the soft text, accent and timer chips are fitted for WCAG AA. Plus the card's bookColors,
// which wraps the plugin's palette-fit.ts choice of accent (the theme's primary, or the ink for a grey).
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { RC } from './rc.mjs'
import { bookCss } from '../../../editor/book-styles.ts'

const { AA, chroma, contrast, fitLightness, fitPage, hasHue, HUELESS_CHROMA, lightness, mixOklab, pageAccent, parseHex, tint, toHex, withLightness } = RC

const hex = (s) => {
  const c = parseHex(s)
  assert.ok(c, s)
  return c
}

/** The rust the page used to add for a grey primary and outside Orca; it adds no colour now. */
const OLD_RUST = ['#9c3f24', '#e59069']
const TEMPLATE = readFileSync(new URL('../template.html', import.meta.url), 'utf8')

/**
 * The page as the card's CSS mixes it: paper is --background with 3% of --primary; the accent is
 * --primary, or the ink when the primary has no hue.
 */
function page(t) {
  const primary = hex(t.primary)
  const [chipTint, chipHoverTint] = RC.BOOK_TINT[t.dark ? 'dark' : 'light']
  return {
    paper: mixOklab(hex(t.background), primary, 0.03),
    ink: hex(t.foreground),
    soft: hex(t.muted),
    accent: pageAccent(primary, hex(t.foreground)),
    chipTint,
    chipHoverTint
  }
}

test('the chip tints are the plugin’s', () => {
  assert.deepEqual(RC.BOOK_TINT, { light: [0.1, 0.16], dark: [0.14, 0.2] })
  assert.equal(RC.BOOK_RUST, undefined, 'no rust of its own')
})

test('hex colours parse, and contrast follows WCAG', () => {
  assert.deepEqual(parseHex('#fff'), { r: 1, g: 1, b: 1 })
  assert.equal(toHex(hex('#0870E4')), '#0870e4')
  assert.equal(toHex(hex('#0870e480')), '#0870e4', 'alpha is dropped')
  assert.equal(parseHex('oklch(0.5 0.1 200)'), null)
  assert.equal(contrast(hex('#000'), hex('#fff')).toFixed(1), '21.0')
  assert.equal(contrast(hex('#777'), hex('#fff')).toFixed(2), '4.48')
})

test('a lightness change keeps hue and chroma', () => {
  const blue = hex('#0870e4')
  const darker = withLightness(blue, lightness(blue) - 0.1)
  assert.ok(Math.abs(lightness(darker) - (lightness(blue) - 0.1)) < 0.01)
  assert.ok(darker.b > darker.g && darker.g > darker.r, 'still blue')
})

/** The card's fallback, outside Orca: the `--bk-fb-*` light-dark() pairs in template.html's CSS. */
function cardFallback(scheme) {
  const value = (name) => {
    const m = TEMPLATE.match(new RegExp(`--bk-fb-${name}: light-dark\\((#[0-9a-f]{6}), (#[0-9a-f]{6})\\);`))
    assert.ok(m, `--bk-fb-${name}`)
    return m[scheme === 'light' ? 1 : 2]
  }
  return Object.fromEntries(['paper', 'ink', 'soft', 'rule'].map((n) => [n, value(n)]))
}

/** The plugin's, from editor/book-styles.ts: `--bk-fb-*` in .rc-book, then in html.dark .rc-book. */
function pluginFallback(scheme) {
  const block = bookCss.match(scheme === 'light' ? /\n\.rc-book \{([\s\S]*?)\n\}/ : /\nhtml\.dark \.rc-book \{([\s\S]*?)\n\}/)
  assert.ok(block, scheme)
  return Object.fromEntries(['paper', 'ink', 'soft', 'rule'].map((n) => [n, block[1].match(new RegExp(`--bk-fb-${n}: (#[0-9a-f]{6});`))?.[1]]))
}

test('the fallback, outside Orca, is the plugin’s: neutral greys, the accent the ink, AA as it stands', () => {
  assert.match(TEMPLATE, /--bk-accent-base: var\(--primary, var\(--bk-fb-ink\)\);/)
  assert.doesNotMatch(TEMPLATE, /--bk-fb-accent/)
  for (const rust of OLD_RUST) assert.ok(!TEMPLATE.includes(rust), rust)
  for (const scheme of ['light', 'dark']) {
    const fb = cardFallback(scheme)
    assert.deepEqual(fb, pluginFallback(scheme), scheme)
    for (const what of ['paper', 'ink', 'soft', 'rule']) {
      const c = hex(fb[what])
      assert.ok(c.r === c.g && c.g === c.b, `${scheme} ${what} is a true grey: ${fb[what]}`)
    }
    const [chipTint, chipHoverTint] = RC.BOOK_TINT[scheme]
    const fit = fitPage({ paper: hex(fb.paper), ink: hex(fb.ink), soft: hex(fb.soft), accent: hex(fb.ink), chipTint, chipHoverTint })
    assert.equal(fit.soft, null)
    assert.equal(fit.accent, null)
    for (const [what, ratio] of Object.entries(fit.contrast)) assert.ok(ratio >= AA, `${scheme} ${what}: ${ratio.toFixed(2)}`)
  }
})

test('a theme colour under AA moves toward the ink: lighter on dark paper, darker on light', () => {
  // Armada: #0870e4 is 4.2:1 on its near-black paper.
  const armada = page({ background: '#090909', foreground: '#e0e1e4', muted: '#9ea3a8', primary: '#0870e4', dark: true })
  const dark = fitPage(armada)
  assert.ok(dark.accent !== null && dark.accent > lightness(armada.accent), `lighter: ${dark.accent}`)
  assert.equal(dark.soft, null, 'its soft text already passes')
  // Catppuccin Latte: mauve on a pale lavender paper.
  const latte = page({ background: '#eff1f5', foreground: '#4c4f69', muted: '#5c5f77', primary: '#8839ef' })
  const light = fitPage(latte)
  assert.ok(light.accent !== null && light.accent < lightness(latte.accent), `darker: ${light.accent}`)
  const mauve = withLightness(latte.accent, light.accent)
  assert.ok(mauve.b > mauve.g && mauve.r > mauve.g, `still mauve: ${toHex(mauve)}`)
})

test('the accent has to pass in a hovered timer chip too, not only on the paper', () => {
  // Ember: its rust passes on the paper but not on the 16% rust tint behind a hovered chip.
  const ember = page({ background: '#fff6ec', foreground: '#3b1d0a', muted: '#6b3c1c', primary: '#b4410f' })
  assert.ok(contrast(ember.accent, ember.paper) >= AA)
  assert.ok(contrast(ember.accent, tint(ember.paper, ember.accent, 0.16)) < AA)
  const fit = fitPage(ember)
  assert.ok(fit.accent !== null)
  assert.ok(fit.contrast.chipHover >= AA, `hover ${fit.contrast.chipHover}`)
})

test('every checked theme reaches AA for soft text, accent and timer chips', () => {
  const themes = {
    'Orca light': { background: '#ffffff', foreground: '#0a0a0a', muted: '#737373', primary: '#171717' },
    'Orca dark': { background: '#0a0a0a', foreground: '#fafafa', muted: '#a1a1a1', primary: '#e5e5e5', dark: true },
    'Armada Light': { background: '#ffffff', foreground: '#090909', muted: '#646b71', primary: '#0870e4' },
    Armada: { background: '#090909', foreground: '#e0e1e4', muted: '#9ea3a8', primary: '#0870e4', dark: true },
    'Catppuccin Mocha': { background: '#1e1e2e', foreground: '#cdd6f4', muted: '#a6adc8', primary: '#cba6f7', dark: true },
    'Tokyo Night': { background: '#1a1b26', foreground: '#a9b1d6', muted: '#808497', primary: '#385191', dark: true },
    'Tokyo Night Light': { background: '#e6e7ed', foreground: '#343b59', muted: '#656773', primary: '#426cb3' },
    'Solarized Light': { background: '#fdf6e3', foreground: '#586e75', muted: '#435b63', primary: '#2073ae' },
    'GitHub Dark Dimmed': { background: '#22272e', foreground: '#adbac7', muted: '#848f9b', primary: '#347d39', dark: true },
    // The card's visual check: a blue primary light, a purple primary dark.
    'Blue light': { background: '#ffffff', foreground: '#0a0a0a', muted: '#737373', primary: '#2563eb' },
    'Purple dark': { background: '#0f0d17', foreground: '#ede9fe', muted: '#a1a1aa', primary: '#a78bfa', dark: true }
  }
  for (const [name, t] of Object.entries(themes)) {
    const c = fitPage(page(t)).contrast
    for (const [what, ratio] of Object.entries({ soft: c.soft, accent: c.accent, chip: c.chip, chipHover: c.chipHover })) {
      assert.ok(ratio >= AA, `${name} ${what}: ${ratio.toFixed(2)}`)
    }
  }
})

test('a grey primary has no hue to lend the accent; every hued theme primary does', () => {
  // Orca's own light and dark themes (--primary #171717 and #e5e5e5).
  for (const grey of ['#171717', '#e5e5e5', '#ffffff', '#000000', '#737373']) {
    assert.equal(hasHue(hex(grey)), false, grey)
  }
  // Near-greys with a faint cast still read as ink: zinc and stone 900, Tailwind gray 900.
  for (const nearGrey of ['#18181b', '#1c1917', '#111827']) {
    assert.ok(chroma(hex(nearGrey)) < HUELESS_CHROMA, `${nearGrey}: ${chroma(hex(nearGrey)).toFixed(3)}`)
  }
  const hued = {
    'Armada and Armada Light': '#0870e4',
    'Catppuccin Mocha': '#cba6f7',
    'Catppuccin Latte': '#8839ef',
    'Tokyo Night': '#385191',
    'Tokyo Night Storm': '#3a5293',
    'Tokyo Night Light': '#426cb3',
    Nord: '#88c0d0',
    'Solarized Light': '#2073ae',
    'GitHub Light': '#1f883d',
    'GitHub Light High Contrast': '#055d20',
    'GitHub Dark High Contrast': '#09b43a',
    'GitHub Dark': '#238636',
    'GitHub Dark Dimmed': '#347d39',
    'VS Code Dark Modern': '#0078d4',
    'VS Code Light Modern': '#005fb8',
    'Dusk Ember (dark)': '#c38bff',
    'Dusk Ember (light)': '#b4410f'
  }
  for (const [name, primary] of Object.entries(hued)) {
    assert.ok(hasHue(hex(primary)), `${name} ${primary}: ${chroma(hex(primary)).toFixed(3)}`)
  }
  assert.ok(chroma(hex('#88c0d0')) - HUELESS_CHROMA > 0.02, 'Nord clears the line with room')
})

test("Orca's default themes take the ink as the accent, AA on their paper and in the ink-tinted timer chips", () => {
  const themes = {
    light: page({ background: '#ffffff', foreground: '#0a0a0a', muted: '#737373', primary: '#171717' }),
    dark: page({ background: '#0a0a0a', foreground: '#fafafa', muted: '#a1a1a1', primary: '#e5e5e5', dark: true })
  }
  for (const [scheme, colors] of Object.entries(themes)) {
    assert.equal(toHex(colors.accent), toHex(colors.ink), `${scheme}: the ink`)
    const fit = fitPage(colors)
    assert.equal(fit.accent, null, `${scheme}: the ink passes as it stands`)
    for (const [what, ratio] of Object.entries({ accent: fit.contrast.accent, chip: fit.contrast.chip, chipHover: fit.contrast.chipHover })) {
      assert.ok(ratio >= 7, `${scheme} ${what}: ${ratio.toFixed(2)}`)
    }
  }
})

test('a colour no lightness can save goes all the way', () => {
  const grey = hex('#808080')
  assert.equal(fitLightness(grey, hex('#000'), () => [grey], 21), 0)
  assert.equal(fitLightness(grey, hex('#fff'), () => [grey], 21), 1)
})

test('bookColors: a grey or missing primary leaves the accent to the ink; a hued one is the accent, fitted (card addition)', () => {
  const white = hex('#ffffff'), black = hex('#0a0a0a')
  const grey = RC.bookColors({ dark: false, paper: white, ink: black, soft: hex('#737373'), primary: hex('#171717') })
  assert.equal(grey.neutral, true)
  assert.equal(toHex(grey.accent), '#0a0a0a', 'the ink passes as it stands')
  assert.equal(grey.soft, null)
  const none = RC.bookColors({ dark: true, paper: hex('#0f0f0f'), ink: hex('#f0f0f0'), soft: hex('#acacac'), primary: null })
  assert.equal(none.neutral, true)
  assert.equal(toHex(none.accent), '#f0f0f0')
  // Orca's default dark paper is #0a0a0a mixed 3% toward #e5e5e5.
  const dark = RC.bookColors({ dark: true, paper: mixOklab(black, hex('#e5e5e5'), 0.03), ink: hex('#fafafa'), soft: hex('#a3a3a3'), primary: hex('#e5e5e5') })
  assert.equal(dark.neutral, true)
  assert.equal(toHex(dark.accent), '#fafafa')
  for (const r of [dark.contrast.accent, dark.contrast.chip, dark.contrast.chipHover, dark.contrast.soft]) assert.ok(r >= AA, r)
  // A blue primary that's under AA in a hovered chip is darkened, keeping its hue.
  const blue = hex('#2563eb')
  const paper = mixOklab(white, blue, 0.03)
  const b = RC.bookColors({ dark: false, paper, ink: black, soft: hex('#737373'), primary: blue })
  assert.equal(b.neutral, false)
  assert.ok(contrast(blue, tint(paper, blue, 0.16)) < 4.6, 'the theme’s blue needs a fit in a hovered chip')
  assert.ok(lightness(b.accent) < lightness(blue), toHex(b.accent))
  assert.ok(RC.hueDistance(RC.toOklch(b.accent).h, RC.toOklch(blue).h) < 2)
  for (const r of [b.contrast.accent, b.contrast.chip, b.contrast.chipHover, b.contrast.soft]) assert.ok(r >= AA, r)
})

test('the card marks an ink accent on the root, and its headings take a short rule then', () => {
  assert.match(TEMPLATE, /:root\[data-bk-accent="ink"\] \.rc-book h2::after \{[^}]*border-top: 1px solid currentColor;/)
  assert.match(TEMPLATE, /if \(book\.neutral\) html\.dataset\.bkAccent = 'ink'; else delete html\.dataset\.bkAccent;/)
})
