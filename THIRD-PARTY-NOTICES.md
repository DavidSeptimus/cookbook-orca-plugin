# Third-party notices

The Cookbook for Orca plugin, and the recipe card chat skill in `skills/recipe-card/` that ships with it, are under the MIT License in [LICENSE](LICENSE). That license does not cover the EB Garamond fonts, which stay under the SIL Open Font License, or the Cooklang material below, which keeps its own MIT notice. This file lists everything the plugin and the skill ship that came from someone else, then the reference data they cite, the material that is original, and what is used in development only.

## EB Garamond

The Cookbook page, Cook mode in the Cookbook style, the printed and saved pages, and the recipe card skill's Cookbook style set text in EB Garamond.

- Font: EB Garamond, designed by Georg Duffner and Octavio Pardo
- Upstream: [octaviopardo/EBGaramond12](https://github.com/octaviopardo/EBGaramond12), released through Google Fonts ([google/fonts `ofl/ebgaramond`](https://github.com/google/fonts/tree/main/ofl/ebgaramond)), font version 1.001
- Files taken from: [Fontsource](https://fontsource.org/fonts/eb-garamond), npm package `@fontsource/eb-garamond` 5.2.6 (byte-identical copies of its `files/` entries)
- Copyright: `Copyright 2017 The EB Garamond Project Authors (https://github.com/octaviopardo/EBGaramond12)`, as written in each file's name table and in `assets/fonts/OFL.txt`
- License: SIL Open Font License, Version 1.1, full text in [`assets/fonts/OFL.txt`](assets/fonts/OFL.txt)
- Reserved Font Name: none. The copyright statement names no Reserved Font Name, so a Modified Version may keep the name EB Garamond.

What the plugin ships:

- `assets/fonts/eb-garamond-latin-400-normal.woff2`, `eb-garamond-latin-400-italic.woff2`, `eb-garamond-latin-600-normal.woff2`: Regular, Italic and SemiBold as static WOFF2 instances, subset to Google Fonts' `latin` range (U+0000–00FF, U+0131, U+0152–0153, U+02BB–02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000–206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD). Under the OFL's definitions the subsetting, instancing and change of format make these a Modified Version. Google Fonts and Fontsource made those changes; the plugin changes nothing more. With no Reserved Font Name, no renaming is needed.
- `editor/print-fonts.ts`: the same three files, unchanged, as base64, so Save printable page can embed them when the editor frame cannot read `assets/fonts`. `scripts/make-print-fonts.py` writes it from `assets/fonts`, and its header comment points to `assets/fonts/OFL.txt`.
- `skills/recipe-card/fonts/`: the same three files and the same `OFL.txt`, byte for byte, so the skill works when its folder is linked or copied into an agent's skills folder on its own. `test/recipe-card-skill.test.ts` fails if they ever differ from `assets/fonts`. The skill's `render.py` embeds them as base64 `data:` URLs in each card it writes.
- The plugin's CSS, and the card's, load the faces under the local family name `RC Garamond`. That name exists only inside the plugin's own style sheets; the fonts' internal names are unchanged.

The OFL's conditions:

1. No font is sold by itself. The fonts ship bundled with the plugin, which is free.
2. Every copy carries the copyright notice and the license: `assets/fonts/OFL.txt` ships next to the WOFF2 files, and `skills/recipe-card/fonts/OFL.txt` next to the skill's copies; the base64 copies say where it is, and each font keeps its copyright and license URL in its own metadata. Fontsource 5.2.6's `LICENSE` file, copied here as `OFL.txt`, began with the line `Google Inc.` in place of the copyright statement. That line matched neither the fonts nor the upstream license, so `OFL.txt` now opens with the copyright statement from the fonts' metadata, the same line the Google Fonts and upstream `OFL.txt` files give. The upstream repository's current `OFL.txt` also names `Copyright 2025 Deborah Khodanovich (RCS citation glyphs)` for glyphs added after this release. The bundled files' metadata names only the 2017 statement.
3. No Reserved Font Name applies.
4. The authors' names are not used to promote the plugin. This notice only credits them.
5. The fonts stay under the OFL. The plugin's MIT License does not apply to them. Pages the plugin prints or saves, and the cards the skill writes, with the fonts embedded are documents created using the fonts, and the OFL says its terms do not apply to such documents. The fonts inside them still carry their copyright and license URL in their own metadata. The same applies to the example PDFs in `docs/examples/`.

## Cooklang editor grammars

`syntaxes/cooklang.tmLanguage.json` is our own grammar, with rules adapted from the Cooklang project's editor grammars: block comment punctuation, the `--` comment punctuation, `|` in quantities, the parts of a `(note)`, marking an unclosed amount or note as invalid, YAML in the front matter, and the `.menu` extension. The syntax tests in `test/grammar/upstream-*.cook` are ported from CookSublime's syntax tests, and `test/grammar/markup.cook` and `test/grammar/frontmatter.cook` include cases derived from CookVSCode's grammar and test recipes. `syntaxes/cooklang.language-configuration.json` is our own, written from the Cooklang spec; it shares the `--` line comment with CookVSCode's but copies none of it.

- [cooklang/CookVSCode](https://github.com/cooklang/CookVSCode): `syntaxes/cooklang.tmLanguage.json`, `test/*.cook`
- [cooklang/CookSublime](https://github.com/cooklang/CookSublime): `CookLang/Cooklang.sublime-syntax`, `CookLang/syntax_test_*.cook`

Both are under this license:

```
MIT License

Copyright (c) 2021 cooklang

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Theme token rules for the grammar tests

These are test fixtures only. Orca never loads them, but they are in the repository, so they are credited here.

`test/themes/*.json` copy the code colors (`tokenColors`, base and editor background) of three Orca theme plugins, so `test/grammar.test.ts` can check how the Source view colors a recipe in each. `test/orca-colors.ts` lists the rules of Monaco's `vs` and `vs-dark` themes (Monaco Editor, MIT, Copyright (c) Microsoft Corporation) that Orca's own themes use.

- `armada.json`, `armada-light.json`: Armada for Orca 1.3.1 (`davidseptimus.armada-theme`), MIT, Copyright (c) 2025 David Septimus
- `catppuccin-mocha.json`, `catppuccin-latte.json`: Catppuccin for Orca 1.0.0 (`stablyai.orca-catppuccin-theme`), MIT, Copyright (c) 2021 Catppuccin and (c) 2026 Lovecast Inc.
- `nord.json`: Nord for Orca 2.1.0 (`stablyai.orca-nord-theme`), MIT, Copyright (c) 2026 Lovecast Inc.

Each is under the MIT License, with the text above and its own copyright line.

## Reference data and formulas

These are facts, standard values or public-domain code. They need no license text, but the sources are named here and in the code.

- OKLab and OKLCH (`src/palette.ts`, used by `src/highlights.ts`): the conversion matrices are Björn Ottosson's, from [A perceptual color space for image processing](https://bottosson.github.io/posts/oklab/). He placed that code in the public domain, with an MIT option. The plugin uses only the published constants; the functions around them, including the chroma search for out-of-gamut colours, are our own.
- Relative luminance and contrast ratio (`src/palette.ts`): the formulas from WCAG 2.
- Unit sizes (`src/unit-table.ts`): exact US customary values from NIST Handbook 44, a US government publication, and SI values. The UK dessertspoon is 10 ml.
- Dash, pinch and smidgen as ⅛, 1/16 and 1/32 teaspoon (`src/units.ts`): the US measuring-spoon convention.
- Regional measures (`src/unit-table.ts`, `src/region.ts`): the imperial gallon (4.54609 L), pint and fluid ounce from the UK Weights and Measures Act 1985, Schedule 1, a UK statute; the 250 ml metric cup and the 20 ml Australian tablespoon as given in Wikipedia's "Cup" and "Tablespoon" articles. Only the numbers are used.
- Grams per cup for baking staples (`src/density.ts`, and the same table in the recipe card skill's `skills/recipe-card/template.html`): figures from King Arthur Baking's [ingredient weight chart](https://www.kingarthurbaking.com/learn/ingredient-weight-chart), read 2026-12-03, used as the weights they state (some scaled from ½ cup or 1 tablespoon to a cup). Each row in the code names the chart row it comes from. No text or layout from the chart is copied, and the card calls the weights estimates. The chat card's Metric note names the chart (`The weights are from King Arthur Baking’s ingredient weight chart.`) whenever it shows a weight.
- Gas marks (`src/units.ts`): the UK table as given in Wikipedia's "Gas mark" article. Each mark from 1 adds 25°F. Only the numbers are used; no article text is copied. The old oven words ("moderate oven" and so on) use the same table's ranges.
- Formats the plugin reads and writes: the [Cooklang spec and conventions](https://cooklang.org/docs/spec/), [schema.org Recipe](https://schema.org/Recipe), Paprika's export format (gzipped JSON, zipped for archives) and the ZIP file format. The readers and writers are our own.
- Fallback colours and radii (`editor/styles.ts`): used outside Orca, when the frame has no `--orca-*` tokens. They repeat Orca's default token values and the way Orca scales its radius.
- The Cookbook page's fallback colours (`editor/book-styles.ts`, and the same values in `skills/recipe-card/template.html`): Orca's default light and dark `--background` (mixed 3% toward `--primary`, as the page mixes it), `--foreground`, `--muted-foreground` and `--border` values. With a grey primary or no theme the page's accent is that foreground (its ink); it adds no colour of its own.

## Original material

- Scale and Units (`src/units.ts`, `src/unit-table.ts`, parts of `editor/styles.ts`): ported from the recipe card chat skill (`skills/recipe-card`), which is the plugin author's own earlier work, not third-party code. The conversion rules have been extended here since then.
- The recipe card chat skill (`skills/recipe-card/`: `SKILL.md`, `template.html`, `render.py` and its tests): the plugin author's own work, moved into this repository. Apart from the fonts above, it ships nothing from anyone else. Its logic block is generated from this plugin's `src/` (`src/card.ts`), so it carries the same reference data credited above.
- Unit names and spellings, count units, oven words, plural and mass-noun lists (`src/plural.ts`) and ingredient synonyms (`src/synonyms.ts`): written for this plugin from common usage.
- Zip writer and CRC-32 (`src/zip.ts`) and the zip reader in `src/formats/paprika.ts`: written for this plugin from the ZIP format, using the standard reflected CRC-32 (polynomial 0xEDB88320). Decompression uses the platform's `DecompressionStream`; no compression library is bundled.
- Timer alarm (`editor/alerts.ts`): synthesised at runtime with the Web Audio API. The plugin ships no sound file.
- Icon (`assets/icon.svg`, rendered to `assets/icon.png`): drawn for this plugin.
- Sample and example recipes (`samples/`, `docs/examples/`): written for this plugin. Their photos are small PNGs generated by `scripts/make-paprika-samples.py` and `scripts/make-sample-archive.py`, so they contain no third-party image.
- Screenshots (`docs/screenshots/`): of the plugin running in Orca. They show Orca's own interface around the plugin.

## Development only

None of these ship with the plugin or are loaded by Orca.

- `vscode-textmate` and `vscode-oniguruma` (MIT, Microsoft; `vscode-oniguruma` includes Oniguruma, BSD 2-Clause) run the grammar tests. They are `devDependencies` in `package.json`, installed into `node_modules` only for testing.
- esbuild (MIT, Evan Wallace) bundles `src/card.ts` into the recipe card skill's `template.html` when `scripts/make-card-logic.mjs` runs. npx fetches it into its own cache; it is not in `package.json` and nothing of esbuild's own ships, only the plugin's code it bundled (plus its few-line module helpers).
- `test/` and `scripts/` are tests, benchmarks and generators. The test fixtures from other projects are credited above.
