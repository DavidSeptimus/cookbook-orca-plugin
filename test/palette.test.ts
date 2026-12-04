import { assert, test } from 'orca/testing'
import { bookCss } from '../editor/book-styles'
import { AA, chroma, contrast, fitLightness, fitPage, hasHue, HUELESS_CHROMA, lightness, mixOklab, pageAccent, parseHex, tint, toHex, withLightness, type Rgb } from '../src/palette'

const hex = (s: string): Rgb => {
  const c = parseHex(s)
  assert.ok(c, s)
  return c!
}

/** The rust the page used to add for a grey primary and outside Orca; it adds no colour now. */
const OLD_RUST = ['#9c3f24', '#e59069']

/**
 * The page as book-styles.ts mixes it: paper is --background with 3% of --primary; the accent is
 * --primary, or the ink when the primary has no hue (palette-fit.ts sets data-bk-accent="ink").
 */
function page(t: { background: string; foreground: string; muted: string; primary: string; dark?: boolean }) {
  const primary = hex(t.primary)
  return {
    paper: mixOklab(hex(t.background), primary, 0.03),
    ink: hex(t.foreground),
    soft: hex(t.muted),
    accent: pageAccent(primary, hex(t.foreground)),
    chipTint: t.dark ? 0.14 : 0.1,
    chipHoverTint: t.dark ? 0.2 : 0.16
  }
}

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

/** The page's fallback, outside Orca, as book-styles.ts sets it: `--bk-fb-*` in light, then in html.dark. */
function fallback(scheme: 'light' | 'dark'): Record<'paper' | 'ink' | 'soft' | 'rule', Rgb> {
  const block = bookCss.match(scheme === 'light' ? /\n\.rc-book \{([\s\S]*?)\n\}/ : /\nhtml\.dark \.rc-book \{([\s\S]*?)\n\}/)
  assert.ok(block, `the ${scheme} .rc-book block`)
  const value = (name: string) => {
    const m = block![1].match(new RegExp(`--bk-fb-${name}: (#[0-9a-f]{6});`))
    assert.ok(m, `--bk-fb-${name} in ${scheme}`)
    return hex(m![1])
  }
  return { paper: value('paper'), ink: value('ink'), soft: value('soft'), rule: value('rule') }
}

test('the fallback, outside Orca, is Orca’s default theme as the page shows it: neutral greys, the accent the ink', () => {
  // No colour of the page's own: the accent falls back to the ink, and no rust is left anywhere.
  assert.match(bookCss, /--bk-theme-accent: var\(--orca-primary, var\(--bk-fb-ink\)\);/)
  assert.ok(!bookCss.includes('--bk-fb-accent'))
  for (const rust of OLD_RUST) {
    assert.ok(!bookCss.includes(rust), rust)
  }
  const orca = {
    light: { background: '#ffffff', foreground: '#0a0a0a', muted: '#696969', primary: '#171717', border: hex('#e5e5e5') },
    dark: { background: '#0a0a0a', foreground: '#f0f0f0', muted: '#acacac', primary: '#e5e5e5', border: null, dark: true }
  }
  for (const scheme of ['light', 'dark'] as const) {
    const fb = fallback(scheme)
    for (const [what, color] of Object.entries({ paper: fb.paper, ink: fb.ink, soft: fb.soft, rule: fb.rule })) {
      assert.ok(color.r === color.g && color.g === color.b, `${scheme} ${what} is a true grey: ${toHex(color)}`)
    }
    // The paper is Orca's background with 3% of its primary, as the page mixes it in that theme;
    // the dark border (#ffffff12) is laid over the paper it sits on.
    const t = orca[scheme]
    const inOrca = page(t)
    assert.equal(toHex(fb.paper), toHex(inOrca.paper))
    assert.equal(toHex(fb.ink), toHex(inOrca.ink))
    assert.equal(toHex(fb.soft), toHex(inOrca.soft))
    assert.equal(toHex(fb.rule), toHex(t.border ?? tint(fb.paper, hex('#ffffff'), 0x12 / 255)))
    // AA as it stands: nothing to fit, body, soft text, accent and timer chips at rest and hovered.
    assert.equal(toHex(inOrca.accent), toHex(fb.ink), 'a grey primary leaves the accent to the ink')
    const fit = fitPage({ ...fb, accent: fb.ink, chipTint: inOrca.chipTint, chipHoverTint: inOrca.chipHoverTint })
    assert.equal(fit.soft, null)
    assert.equal(fit.accent, null)
    for (const [what, ratio] of Object.entries(fit.contrast)) {
      assert.ok(ratio >= AA, `${scheme} ${what}: ${ratio.toFixed(2)}`)
    }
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
  const mauve = withLightness(latte.accent, light.accent!)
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
    'GitHub Dark Dimmed': { background: '#22272e', foreground: '#adbac7', muted: '#848f9b', primary: '#347d39', dark: true }
  }
  for (const [name, t] of Object.entries(themes)) {
    const c = fitPage(page(t)).contrast
    for (const [what, ratio] of Object.entries({ soft: c.soft, accent: c.accent, chip: c.chip, chipHover: c.chipHover })) {
      assert.ok(ratio >= AA, `${name} ${what}: ${ratio.toFixed(2)}`)
    }
  }
})

test('a grey primary has no hue to lend the accent; every hued theme primary does', () => {
  // Orca's own light and dark themes (client CSS: --primary #171717 and #e5e5e5).
  for (const grey of ['#171717', '#e5e5e5', '#ffffff', '#000000', '#737373']) {
    assert.equal(hasHue(hex(grey)), false, grey)
  }
  // Near-greys with a faint cast still read as ink: zinc and stone 900, Tailwind gray 900.
  for (const nearGrey of ['#18181b', '#1c1917', '#111827']) {
    assert.ok(chroma(hex(nearGrey)) < HUELESS_CHROMA, `${nearGrey}: ${chroma(hex(nearGrey)).toFixed(3)}`)
  }
  // Each installed theme's primary, light and dark variants; Nord's frost is the least colourful.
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
  // Light 18.5:1 on the paper (14.9 in a chip, 13.0 hovered); dark 18.4:1 (12.7, 10.3). No fit.
  const themes = {
    light: page({ background: '#ffffff', foreground: '#0a0a0a', muted: '#737373', primary: '#171717' }),
    dark: page({ background: '#0a0a0a', foreground: '#fafafa', muted: '#a1a1a1', primary: '#e5e5e5', dark: true })
  }
  for (const [scheme, colors] of Object.entries(themes)) {
    assert.equal(toHex(colors.accent), toHex(colors.ink), `${scheme}: the ink`)
    assert.ok(chroma(colors.accent) < HUELESS_CHROMA, `${scheme}: no colour added`)
    const fit = fitPage(colors)
    assert.equal(fit.accent, null, `${scheme}: the ink passes as it stands`)
    for (const [what, ratio] of Object.entries({ accent: fit.contrast.accent, chip: fit.contrast.chip, chipHover: fit.contrast.chipHover })) {
      assert.ok(ratio >= 7, `${scheme} ${what}: ${ratio.toFixed(2)}`)
    }
  }
})

test('the accent is a hued primary, or the ink for a grey primary or none', () => {
  const ink = hex('#0a0a0a')
  assert.equal(pageAccent(hex('#171717'), ink), ink)
  assert.equal(pageAccent(null, ink), ink)
  assert.equal(toHex(pageAccent(hex('#88c0d0'), ink)), '#88c0d0', 'Nord keeps its frost blue')
  // The CSS does the same: palette-fit.ts sets data-bk-accent="ink" and the base becomes the ink,
  // and in ink the section headings take a short rule to stand apart.
  assert.match(bookCss, /html\[data-bk-accent="ink"\] \.rc-book \{ --bk-accent-base: var\(--bk-ink\); \}/)
  assert.match(bookCss, /html\[data-bk-accent="ink"\] \.rc-book h2::after \{[^}]*border-top: 1px solid currentColor;/)
  assert.ok(!bookCss.includes('data-bk-accent="warm"'))
})

test('a colour no lightness can save goes all the way', () => {
  // 21:1 on mid grey can't be had at any lightness.
  const grey = hex('#808080')
  assert.equal(fitLightness(grey, hex('#000'), () => [grey], 21), 0)
  assert.equal(fitLightness(grey, hex('#fff'), () => [grey], 21), 1)
})
