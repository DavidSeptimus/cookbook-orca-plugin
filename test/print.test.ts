import { assert, test } from 'orca/testing'
import { readFileSync } from 'node:fs'
import { parseCooklang } from '../src/formats/cooklang'
import { parsePaprika } from '../src/formats/paprika'
import { parseSchemaOrg } from '../src/formats/schema-org'
import type { Recipe } from '../src/model'
import { noteParts } from '../src/notes'
import { contrast, lightness, parseHex, chroma, type Rgb } from '../src/palette'
import { CAP_DROP_CHARS, escapeHtml, FONT_FACES, printAccent, printBody, printableHtml, printCss, sourceLine, viewLine } from '../src/print'
import { readPrintFonts } from '../library/print-fonts'
import { savePrintable } from '../editor/print'
import { toBase64 } from '../src/convert'

const text = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')
const bytes = (path: string) => new Uint8Array(readFileSync(new URL(path, import.meta.url)))
const shakshuka = parseCooklang(text('../samples/shakshuka.cook')).recipes[0]
const bananaBread = parseSchemaOrg(text('../samples/banana-bread.recipe.json')).recipes[0]
const casserole = parseCooklang(text('./print/sunday-bean-casserole.cook')).recipes[0]
const asWritten = { factor: 1, units: 'orig' as const }
const lemonTart = () => parsePaprika(bytes('../samples/lemon-tart.paprikarecipe')).then((f) => f.recipes[0])

const hex = (s: string): Rgb => parseHex(s) as Rgb
/** The opposite of assert.match, which orca/testing doesn't have. */
const lacks = (value: string, pattern: RegExp, message?: string) => assert.ok(!pattern.test(value), message ?? `should not match ${pattern}`)
const WHITE = hex('#ffffff')

/** The page's text with tags dropped and entities read, to check words rather than markup. */
function words(html: string): string {
  return html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
}

test('the printed page has the header, both lists, notes and a source footer', () => {
  const html = printBody(casserole, asWritten)
  const w = words(html)
  assert.ok(html.startsWith('<article class="pr">') && html.endsWith('</article>'))
  assert.match(html, /<h1 class="pr-title">Sunday Bean and Sausage Casserole<\/h1>/)
  assert.match(html, /<p class="pr-kicker">Mains<\/p>/, 'the first tag above the title')
  assert.match(html, /<p class="pr-credit">By Cookbook tests<\/p>/, 'the header credits the author')
  assert.match(w, /Serves 6 Prep 45 min Cook 4 h Total 1 day/, 'the meta line')
  assert.match(w, /Ingredients .*1 lb dried white beans/)
  assert.match(w, /Directions The day before 1\. Put the dried white beans/)
  assert.match(w, /13\. Rest the casserole/, 'steps are numbered through every section')
  assert.match(w, /Cook’s notes Make it a day ahead/)
  assert.match(html, /<footer class="pr-footer"><p>Source: Written for the print tests · example\.com\/sunday-bean-casserole<\/p><\/footer>/)
})

test('a favorite and a rating print at the end of the meta line, as glyphs', () => {
  const rated = printBody({ ...casserole, rating: 4, favorite: true }, asWritten)
  assert.match(rated, /<span>Total 1 day<\/span><span class="pr-marks" role="img" aria-label="Favorite, rated 4 of 5"><span class="pr-heart">♥<\/span><span class="pr-stars">★★★★<span class="pr-unrated">☆<\/span><\/span><\/span><\/p>/)
  assert.match(printBody({ ...casserole, rating: 2, favorite: false }, asWritten), /aria-label="Rated 2 of 5"><span class="pr-stars">★★<span class="pr-unrated">☆☆☆<\/span>/)
  lacks(printBody({ ...casserole, rating: 0, favorite: false }, asWritten), /pr-marks/)
  const onlyMarks = printBody({ ...casserole, servings: '', prepTime: '', cookTime: '', totalTime: '', favorite: true, rating: 0 }, asWritten)
  assert.match(onlyMarks, /<p class="pr-meta"><span class="pr-marks" role="img" aria-label="Favorite"><span class="pr-heart">♥<\/span><\/span><\/p>/)
})

test('nothing on paper is a control', () => {
  for (const recipe of [casserole, shakshuka, bananaBread]) {
    const html = printBody(recipe, asWritten)
    lacks(html, /<(input|button|select|textarea|a|script)\b/i)
    lacks(html, /\bon\w+=/i, 'no handlers')
  }
})

test('timers print as words, ingredients and cookware as plain text', () => {
  const html = printBody(casserole, asWritten)
  assert.match(html, /Simmer the beans for <span class="pr-timer">60–90 minutes<\/span>, until creamy/)
  assert.match(html, /tip them into a large pot and cover/, 'cookware is plain text')
  assert.match(html, /<span class="pr-timer">12 minutes<\/span> a batch/, 'a duration written in the text too')
})

test('print keeps the Scale and Units on screen', () => {
  const scaled = words(printBody(casserole, { factor: 2, units: 'metric' }))
  assert.match(scaled, /Serves 12/)
  assert.match(scaled, /905 g dried white beans|907 g dried white beans|900 g dried white beans/, 'pounds as grams, doubled')
  assert.match(scaled, /Heat the oven to 150°C/, 'temperatures in the steps')
  assert.match(scaled, /Metric keeps teaspoons/, 'the metric footnote')
  assert.match(scaled, /Scaled 2× · Metric units/, 'the footer says how it was printed')
  lacks(words(printBody(casserole, asWritten)), /Scaled|units/)
  assert.equal(viewLine({ factor: 0.5, units: 'us' }), 'Scaled ½× · US units')
  assert.equal(viewLine(asWritten), '')
})

test('the first step opens with an initial, dropped or raised by its length', () => {
  const long = printBody(casserole, asWritten)
  assert.match(long, /<li><span class="pr-num">1\.<\/span><p class="pr-txt pr-cap" data-cap="drop">Put the/)
  assert.equal((long.match(/pr-cap/g) ?? []).length, 1, 'only the first step')
  const short = parseCooklang('@eggs{2}, whisked well.\n\nFry them.\n').recipes[0]
  lacks(printBody(short, asWritten), /pr-cap/, 'a lower-case first word has none')
  const one = parseCooklang('Whisk the eggs well.\n\nFry them.\n').recipes[0]
  assert.match(printBody(one, asWritten), /data-cap="raised">Whisk/, 'a one-line step raises it')
  const two = parseCooklang(`Whisk ${'the eggs and '.repeat(Math.ceil(CAP_DROP_CHARS / 12))}sugar.\n`).recipes[0]
  assert.match(printBody(two, asWritten), /data-cap="drop">Whisk/)
})

test('section headings and notes print as on the Cookbook page', async () => {
  const html = printBody(casserole, asWritten)
  assert.match(html, /<h3>The day before<\/h3>/)
  assert.match(html, /The bean cooking liquid is <strong>the<\/strong> secret/)
  assert.match(html, /see the source for ideas/, 'a link prints its words')
  const paprika = printBody(await lemonTart(), asWritten)
  assert.match(paprika, /<h3>Pastry<\/h3>/, 'an upper-case group reads in sentence case')
})

test('every value from the file is escaped', () => {
  const hostile: Recipe = {
    ...casserole,
    title: '<script>alert(1)</script>',
    description: 'a "quote" & <b>tag</b>',
    tags: ['<img src=x onerror=alert(1)>'],
    source: '</footer><script>',
    image: 'data:image/png;base64,AAAA" onerror="alert(1)'
  }
  const html = printBody(hostile, asWritten)
  lacks(html, /<script|<img src=x|<b>tag/)
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/)
  assert.match(html, /src="data:image\/png;base64,AAAA&quot; onerror=&quot;alert\(1\)"/, 'the photo stays one attribute')
  assert.equal(escapeHtml(`<&>"'`), '&lt;&amp;&gt;&quot;&#39;')
  assert.match(printableHtml(hostile, asWritten, '#9c3f24', []), /<title>&lt;script&gt;/)
})

test('a photo prints above the title; a linked one does not', async () => {
  const tart = await lemonTart()
  assert.match(printBody(tart, asWritten), /^<article class="pr"><img class="pr-photo" src="data:image\/(jpeg|png);base64,/)
  lacks(printBody({ ...tart, image: 'https://example.com/tart.jpg' }, asWritten), /<img/, 'no network')
})

test('a recipe inside a Paprika archive prints like any other', async () => {
  const file = await parsePaprika(bytes('../samples/weeknight.paprikarecipes'))
  const flatbreads = file.recipes.find((r) => r.title === 'Yoghurt Flatbreads') as Recipe
  const w = words(printBody(flatbreads, asWritten))
  assert.match(w, /Yoghurt Flatbreads/)
  assert.match(w, /Ingredients/)
  assert.match(w, /1\. /)
})

test('the source line', () => {
  assert.equal(sourceLine(shakshuka), 'Family notebook · example.com/shakshuka')
  assert.equal(sourceLine(bananaBread), 'example.com/brown-butter-banana-bread')
  assert.equal(sourceLine({ ...casserole, source: '', sourceUrl: '' }), '')
  lacks(printBody({ ...casserole, source: '', sourceUrl: '' }, asWritten), /pr-footer/, 'no footer without a source')
})

test('the accent darkens to 7:1 on white and keeps its hue', () => {
  for (const accent of ['#e59069', '#9c3f24', '#88c0d0', '#3b82f6', '#a78bfa']) {
    const printed = hex(printAccent(hex(accent)))
    assert.ok(contrast(printed, WHITE) >= 6.95, `${accent} prints as ${printAccent(hex(accent))}: ${contrast(printed, WHITE).toFixed(2)}:1`)
    assert.ok(lightness(printed) <= lightness(hex(accent)) + 1e-6, `${accent} only gets darker`)
  }
  assert.equal(printAccent(hex('#1e3a8a')), '#1e3a8a', 'a dark accent stays as it is')
  assert.ok(chroma(hex(printAccent(hex('#e59069')))) > 0.08, 'a light orange is still an orange')
  assert.ok(chroma(hex(printAccent(hex('#88c0d0')))) > 0.04, 'Nord’s frost blue prints a dark teal')
})

test('an accent with no hue (the ink, in a grey theme or none) prints in the black of the text', () => {
  for (const ink of ['#0a0a0a', '#f0f0f0', '#fafafa', '#ffffff', '#171717']) {
    assert.equal(printAccent(hex(ink)), '#000000', ink)
  }
  assert.equal(printAccent(null), '#000000', 'no accent to read')
})

test('the stylesheet is theme-free, scoped and keeps lists and steps whole', () => {
  const css = printCss('#7a2f1a')
  lacks(css, /var\(--(orca|rc|bk)-/, 'no theme or card tokens')
  assert.match(css, /--pr-accent: #7a2f1a/)
  assert.match(css, /@page \{ margin:/)
  assert.match(css, /\.pr-group, \.pr-method li, \.pr-notes p \{ break-inside: avoid; \}/)
  assert.match(css, /\.pr h2 \{[^}]*break-after: avoid/)
  for (const [, selectors] of css.replace(/@page[^}]*\}/, '').replace(/\/\*[^]*?\*\//g, '').matchAll(/([^{}]+)\{[^{}]*\}/g)) {
    for (const selector of selectors.split(/,(?![^(]*\))/)) {
      assert.match(selector.trim(), /^\.pr/, `scoped: ${selector.trim()}`)
    }
  }
})

test('the saved page stands alone: fonts embedded, no scripts', async () => {
  const tart = await lemonTart()
  const html = printableHtml(tart, asWritten, printAccent(null), await readPrintFonts())
  assert.match(html, /^<!doctype html>/)
  lacks(html, /<script|<link|src="https?:|url\("?https?:/i)
  assert.match(html, /Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:"/)
  assert.equal((html.match(/@font-face \{ font-family: "RC Garamond"; src: url\("data:font\/woff2;base64,/g) ?? []).length, 3)
  assert.match(html, /<title>Lemon Tart<\/title>/)
})

test('the worker reads the fonts from assets/fonts', async () => {
  const fonts = await readPrintFonts()
  assert.deepEqual(
    fonts.map(({ file, weight, style }) => ({ file, weight, style })),
    FONT_FACES.map(({ file, weight, style }) => ({ file, weight, style }))
  )
  for (const font of fonts) {
    assert.equal(font.base64, toBase64(bytes(`../assets/fonts/${font.file}`)), font.file)
  }
})

type Saved = { suggestedName: string; mimeType: string; data: string }

/** Runs Save printable page with a stand-in Orca whose worker answers `print.fonts` with `answer`. */
async function saveWith(answer: () => Promise<unknown>): Promise<{ saved: Saved; lines: string[] }> {
  const g = globalThis as { orca?: unknown }
  const before = g.orca
  let saved: Saved | null = null
  const asked: string[] = []
  g.orca = {
    plugin: {
      request: (name: string) => {
        asked.push(name)
        return answer()
      }
    },
    files: {
      saveAs: async (options: Saved) => {
        saved = options
        return { status: 'saved' }
      }
    }
  }
  try {
    const notice = await savePrintable(await lemonTart(), asWritten)
    assert.deepEqual(asked, ['print.fonts'])
    assert.ok(saved && notice)
    return { saved: saved as Saved, lines: notice.lines }
  } finally {
    g.orca = before
  }
}

test('Save printable page embeds the three font files the worker reads', async () => {
  const { saved, lines } = await saveWith(async () => ({ fonts: await readPrintFonts() }))
  assert.equal(saved.suggestedName, 'Lemon Tart.html')
  const embedded = [...saved.data.matchAll(/src: url\("data:font\/woff2;base64,([A-Za-z0-9+/=]+)"\) format\("woff2"\); font-weight: (\d+); font-style: (\w+);/g)]
  assert.deepEqual(
    embedded.map((m) => `${m[2]} ${m[3]}`),
    ['400 normal', '400 italic', '600 normal']
  )
  for (const [i, face] of FONT_FACES.entries()) {
    assert.equal(embedded[i][1], toBase64(bytes(`../assets/fonts/${face.file}`)), face.file)
  }
  assert.equal(lines.length, 1)
})

test('Save printable page still saves, in another serif, when the worker can’t read the fonts', async () => {
  const { saved, lines } = await saveWith(async () => {
    throw new Error('No handler')
  })
  lacks(saved.data, /@font-face/)
  assert.match(saved.data, /--pr-serif: "RC Garamond", "EB Garamond", "Iowan Old Style"/)
  assert.match(lines[1], /couldn’t read its fonts/)
})

test('note markup splits into the same runs the card draws', () => {
  assert.deepEqual(noteParts('Use **cold** butter, *really* cold; see [here](https://example.com) or [there](ftp://x).'), [
    { kind: 'text', text: 'Use ' },
    { kind: 'strong', text: 'cold' },
    { kind: 'text', text: ' butter, ' },
    { kind: 'em', text: 'really' },
    { kind: 'text', text: ' cold; see ' },
    { kind: 'link', text: 'here', href: 'https://example.com' },
    { kind: 'text', text: ' or ' },
    { kind: 'text', text: 'there' },
    { kind: 'text', text: '.' }
  ])
  assert.deepEqual(noteParts('snake_case_name stays'), [{ kind: 'text', text: 'snake_case_name stays' }])
})
