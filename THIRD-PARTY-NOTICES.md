# Third-party notices

The Cookbook for Orca plugin and its recipe card chat skill (`skills/recipe-card/`) are under the MIT License in [LICENSE](LICENSE). Two things they ship come from others and keep their own licenses: the EB Garamond fonts and rules in the Cooklang grammar.

## EB Garamond

- Font: EB Garamond, by Georg Duffner and Octavio Pardo, font version 1.001
- Source: [octaviopardo/EBGaramond12](https://github.com/octaviopardo/EBGaramond12) via Google Fonts; files from the npm package `@fontsource/eb-garamond` 5.2.6, unchanged
- Copyright: `Copyright 2017 The EB Garamond Project Authors (https://github.com/octaviopardo/EBGaramond12)`
- License: SIL Open Font License 1.1, full text in [`assets/fonts/OFL.txt`](assets/fonts/OFL.txt). No Reserved Font Name.

Copies shipped:

- `assets/fonts/`: Regular, Italic and SemiBold as Latin-subset WOFF2, with `OFL.txt`.
- `editor/print-fonts.ts`: the same three files as base64, for printed and saved pages. Its header points to `assets/fonts/OFL.txt`.
- `skills/recipe-card/fonts/`: the same three files and `OFL.txt`, byte for byte. The skill embeds them in the cards it writes.

How the OFL's conditions are met: the fonts are not sold on their own; every copy has the copyright and license beside it or points to them, and each font keeps both in its metadata; the authors' names are not used to promote the plugin; and the fonts stay under the OFL, not the plugin's MIT License. Pages and cards with the fonts embedded are documents made with the fonts, which the OFL does not cover.

## Cooklang grammar

`syntaxes/cooklang.tmLanguage.json` adapts rules from the Cooklang project's editor grammars, [cooklang/CookVSCode](https://github.com/cooklang/CookVSCode) and [cooklang/CookSublime](https://github.com/cooklang/CookSublime): comment punctuation, `|` in quantities, the parts of a `(note)`, marking an unclosed amount or note as invalid, YAML in the front matter, and the `.menu` extension. The grammar tests in `test/grammar/` are ported from the same projects. Both are under this license:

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
