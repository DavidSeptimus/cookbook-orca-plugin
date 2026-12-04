/**
 * The printed recipe: the Cookbook page set for paper. One HTML string and one stylesheet serve
 * both ways out: the editor frame prints them with window.print() (editor/print.ts), and Save
 * printable page… writes them as a self-contained file to print from a browser.
 *
 * What prints is what the Recipe view shows: the same Scale and Units, the same words. Nothing on
 * the page is a control: no checkboxes, no dropdowns, timers as plain words. The colours ignore
 * the theme: black ink on white paper, rules in grey, and the page's accent darkened until it
 * reads as ink (7:1 on white). Pure functions, so the page is tested apart from the frame.
 */

import { bookHeading, credit, kicker, metaLine } from './book'
import { stepParts, type StepPart } from './cook'
import { capInitial } from './drop-cap'
import type { Ingredient, Recipe } from './model'
import { noteParts } from './notes'
import { fitLightness, hasHue, toHex, withLightness, type Rgb } from './palette'
import { scaleHint } from './kitchen'
import { formatNumber } from './quantity'
import { yieldText } from './servings'
import { ingredientView, weighedNames } from './ingredient-view'
import { SCALE_OPTIONS, UNIT_OPTIONS, prose, type UnitMode } from './units'
import { metricFootnote } from './density'
import { withMeasures, type Region } from './unit-table'

export type PrintView = {
  factor: number
  units: UnitMode
  /** Whose cups and pints the recipe means (src/region.ts); US when absent. */
  region?: Region
  /** The line saying so, printed under the ingredients when it matters. */
  measuresNote?: string
}

const WHITE: Rgb = { r: 1, g: 1, b: 1 }
const BLACK: Rgb = { r: 0, g: 0, b: 0 }
/** The printed ink: also the accent when the page's has no hue (a grey theme, or none). */
export const PRINT_INK = '#000000'
/** How dark the accent must be on paper: WCAG AAA, so headings and numbers read as ink, not tint. */
export const PRINT_ACCENT_CONTRAST = 7

/**
 * The accent for paper: the on-screen accent with its OKLCH lightness lowered until it reaches 7:1
 * on white. Hue and chroma stay, so a blue theme prints navy and Nord's frost blue a dark teal.
 * Already dark enough, it stays as it is. An accent with no hue (the page's ink, in a grey theme or
 * none) prints in the black of the text, as the page shows it in its ink.
 */
export function printAccent(accent: Rgb | null): string {
  if (!accent || !hasHue(accent)) {
    return PRINT_INK
  }
  const l = fitLightness(accent, BLACK, () => [WHITE], PRINT_ACCENT_CONTRAST)
  return toHex(l === null ? accent : withLightness(accent, l))
}

export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string)
}

/**
 * Whether the first step's two-line initial drops beside two lines or is raised on a one-line
 * step. The screen measures; paper can't be measured before it prints, so this counts letters.
 * At the page's 11.5pt the method column holds about 72 characters a line on Letter and 70 on
 * A4, and the line beside the initial about 64, so a step longer than that runs to a second line.
 */
export const CAP_DROP_CHARS = 64

export function printCapShape(parts: StepPart[], initial: string): 'drop' | 'raised' {
  const text = parts.map((p) => (p.kind === 'text' || p.kind === 'timer' ? p.text : p.name)).join('')
  return text.length - initial.length > CAP_DROP_CHARS ? 'drop' : 'raised'
}

function stepHtml(parts: StepPart[]): string {
  return parts
    .map((part) => {
      switch (part.kind) {
        case 'text':
          return escapeHtml(part.text)
        case 'ingredient':
        case 'cookware':
          // The page sets mentions as plain words, as the Cookbook view does.
          return escapeHtml(part.name)
        case 'timer':
          return `<span class="pr-timer">${escapeHtml(part.text)}</span>`
      }
    })
    .join('')
}

function ingredientHtml(item: Ingredient, view: PrintView): string {
  const { amount, name, note } = ingredientView(item, view.factor, view.units)
  return [
    amount.text ? `<span class="pr-qty">${escapeHtml(amount.text)}</span> ` : '',
    escapeHtml(name),
    note ? `<span class="pr-note">, ${escapeHtml(note)}</span>` : '',
    item.optional ? ' <span class="pr-opt">(optional)</span>' : ''
  ].join('')
}

function noteHtml(text: string): string {
  return noteParts(text)
    .map((part) => {
      switch (part.kind) {
        case 'strong':
          return `<strong>${escapeHtml(part.text)}</strong>`
        case 'em':
          return `<em>${escapeHtml(part.text)}</em>`
        default:
          // A link can't be followed on paper; its words print.
          return escapeHtml(part.text)
      }
    })
    .join('')
}

/** `https://www.example.com/lemon-tart/` as `example.com/lemon-tart`. */
function shortUrl(url: string): string {
  return url.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, '')
}

/** The source as the footer gives it: `Source: Paprika sample · example.com/lemon-tart`. */
export function sourceLine(r: Recipe): string {
  return [r.source.trim(), r.sourceUrl.trim() && shortUrl(r.sourceUrl.trim())].filter(Boolean).join(' · ')
}

/** `Scaled 2× · Metric`, when the printout differs from the recipe as written; else empty. */
export function viewLine(view: PrintView): string {
  const scale = SCALE_OPTIONS.find(([f]) => Math.abs(f - view.factor) < 1e-9)?.[1] ?? `${formatNumber(view.factor)}×`
  const units = UNIT_OPTIONS.find(([u]) => u === view.units)?.[1] ?? ''
  return [view.factor !== 1 && `Scaled ${scale}`, view.units !== 'orig' && `${units} units`].filter(Boolean).join(' · ')
}

/** The favorite mark and the rating, as the Cookbook page ends its meta line with them: glyphs, not controls. */
export function marksHtml(r: Recipe): string {
  const rating = Math.max(0, Math.min(5, Math.round(r.rating || 0)))
  if (!rating && !r.favorite) {
    return ''
  }
  const label = [r.favorite && 'Favorite', rating && `rated ${rating} of 5`].filter(Boolean).join(', ')
  const heart = r.favorite ? '<span class="pr-heart">♥</span>' : ''
  const stars = rating ? `<span class="pr-stars">${'★'.repeat(rating)}<span class="pr-unrated">${'☆'.repeat(5 - rating)}</span></span>` : ''
  return `<span class="pr-marks" role="img" aria-label="${label[0].toUpperCase()}${label.slice(1)}">${heart}${stars}</span>`
}

/** The printed recipe as an `<article class="pr">`; every value from the file is escaped. */
export function printBody(r: Recipe, view: PrintView): string {
  return withMeasures({ region: view.region ?? 'us' }, () => body(r, view))
}

function body(r: Recipe, view: PrintView): string {
  const out: string[] = ['<article class="pr">']
  if (r.image.startsWith('data:image/')) {
    out.push(`<img class="pr-photo" src="${escapeHtml(r.image)}" alt="">`)
  }
  out.push('<header class="pr-head">')
  const top = kicker(r)
  if (top) {
    out.push(`<p class="pr-kicker">${escapeHtml(top)}</p>`)
  }
  out.push(`<h1 class="pr-title">${escapeHtml(r.title || 'Untitled recipe')}</h1>`)
  if (r.description) {
    out.push(`<p class="pr-desc">${escapeHtml(r.description)}</p>`)
  }
  // The source goes in the footer; the header credits the author.
  const by = r.author ? credit({ ...r, source: '', sourceUrl: '' }) : ''
  if (by) {
    out.push(`<p class="pr-credit">${escapeHtml(by)}</p>`)
  }
  out.push('<div class="pr-rule" aria-hidden="true">❦</div>')
  const meta = metaLine(r, yieldText(r.servings, view.factor, view.units)).map((m) => `<span>${escapeHtml(m)}</span>`)
  const marks = marksHtml(r)
  if (marks) {
    meta.push(marks)
  }
  if (meta.length) {
    out.push(`<p class="pr-meta">${meta.join('')}</p>`)
  }
  out.push('</header>', '<div class="pr-body">')

  out.push('<section class="pr-ing"><h2>Ingredients</h2>')
  const groups = r.ingredientSections.filter((s) => s.items.length)
  if (!groups.length) {
    out.push('<p class="pr-empty">No ingredients listed.</p>')
  }
  for (const group of groups) {
    out.push('<div class="pr-group">')
    if (group.title) {
      out.push(`<h3>${escapeHtml(bookHeading(group.title))}</h3>`)
    }
    out.push(`<ul>${group.items.map((item) => `<li>${ingredientHtml(item, view)}</li>`).join('')}</ul>`, '</div>')
  }
  const hint = scaleHint(r, view.factor)
  if (hint) {
    out.push(`<p class="pr-small">${escapeHtml(hint)}</p>`)
  }
  if (view.units === 'metric') {
    out.push(`<p class="pr-small">${escapeHtml(metricFootnote(weighedNames(groups.flatMap((g) => g.items), view.factor)))}</p>`)
  }
  if (view.measuresNote) {
    out.push(`<p class="pr-small">${escapeHtml(view.measuresNote)}</p>`)
  }
  if (r.cookware.length) {
    out.push(`<div class="pr-group pr-cookware"><h2>Cookware</h2><ul>${r.cookware.map((c) => `<li>${escapeHtml(c)}</li>`).join('')}</ul></div>`)
  }
  out.push('</section>')

  out.push('<section class="pr-method"><h2>Directions</h2>')
  const sections = r.stepSections.filter((s) => s.steps.length)
  if (!sections.length) {
    out.push('<p class="pr-empty">No directions listed.</p>')
  }
  let n = 0
  for (const section of sections) {
    if (section.title) {
      out.push(`<h3>${escapeHtml(bookHeading(section.title))}</h3>`)
    }
    out.push('<ol>')
    for (const step of section.steps) {
      n += 1
      const parts = stepParts(step.tokens, view.units)
      // The first step opens with an initial in place of its number, as on the Cookbook page.
      const initial = n === 1 ? capInitial(parts) : null
      const cap = initial ? ` pr-cap" data-cap="${printCapShape(parts, initial)}` : ''
      out.push(`<li><span class="pr-num">${n}.</span><p class="pr-txt${cap}">${stepHtml(parts)}</p></li>`)
    }
    out.push('</ol>')
  }
  out.push('</section>', '</div>')

  if (r.notes.length) {
    out.push(`<section class="pr-notes"><h2>Cook’s notes</h2>${r.notes.map((note) => `<p>${noteHtml(prose(note.text, view.units))}</p>`).join('')}</section>`)
  }
  const source = sourceLine(r)
  const shown = viewLine(view)
  if (source || shown) {
    out.push('<footer class="pr-footer">')
    if (source) {
      out.push(`<p>Source: ${escapeHtml(source)}</p>`)
    }
    if (shown) {
      out.push(`<p>${escapeHtml(shown)}</p>`)
    }
    out.push('</footer>')
  }
  out.push('</article>')
  return out.join('')
}

/**
 * The page's stylesheet, scoped to `.pr` so it sits beside the card's own CSS in the editor frame
 * and stands alone in a saved file. `accent` is a colour from {@link printAccent}.
 */
export function printCss(accent: string): string {
  return `
@page { margin: 16mm 17mm 17mm; }
.pr {
  --pr-ink: #000; --pr-soft: #4d4d4d; --pr-rule: #b5b5b5; --pr-accent: ${accent};
  --pr-serif: "RC Garamond", "EB Garamond", "Iowan Old Style", "Palatino Linotype", Palatino, Georgia, serif;
  --pr-num-w: 1.35em; --pr-gap: 0.55em;
  display: block; color: var(--pr-ink); background: none;
  font-family: var(--pr-serif); font-size: 11.5pt; line-height: 1.42; font-weight: 400;
  font-variant-numeric: oldstyle-nums proportional-nums; font-kerning: normal;
  text-align: left; letter-spacing: normal;
}
/* Resets without weight (:where), so each part's own margins below win over them. */
.pr *, .pr *::before, .pr *::after { box-sizing: border-box; }
.pr :where(h1, h2, h3, p, ul, ol, li) { margin: 0; padding: 0; }
.pr :where(ul, ol) { list-style: none; }
.pr strong { font-weight: 600; }

.pr-photo { display: block; width: 100%; height: 52mm; object-fit: cover; margin: 0 0 6mm; break-after: avoid; }
.pr-head { text-align: center; padding: 0 0 4.5mm; border-bottom: 0.6pt solid var(--pr-rule); break-inside: avoid; break-after: avoid; }
.pr-kicker {
  margin: 0 0 1.5mm; color: var(--pr-accent); font-size: 10.5pt; letter-spacing: 0.14em;
  font-variant-caps: all-small-caps; text-transform: lowercase;
}
.pr-title { font-size: 25pt; line-height: 1.12; font-weight: 600; letter-spacing: -0.005em; color: var(--pr-ink); overflow-wrap: anywhere; }
.pr-desc { margin: 2.5mm auto 0; max-width: 34em; font-style: italic; font-size: 12.5pt; line-height: 1.35; color: var(--pr-soft); }
.pr-credit { margin: 1.5mm 0 0; font-size: 10.5pt; color: var(--pr-soft); }
.pr-rule { margin: 3mm 0 2mm; color: var(--pr-accent); font-size: 13pt; line-height: 1; }
.pr-meta {
  display: flex; flex-wrap: wrap; justify-content: center; gap: 0;
  font-variant-caps: all-small-caps; letter-spacing: 0.08em; font-size: 12pt; color: var(--pr-ink);
}
.pr-meta > span + span::before { content: "·"; margin: 0 0.7em; color: var(--pr-accent); }
.pr-marks { color: var(--pr-accent); font-size: 0.78em; letter-spacing: 0.06em; font-variant-caps: normal; }
/* The separator before the marks keeps the line's size. */
.pr-meta > .pr-marks::before { font-size: calc(1em / 0.78); }
.pr-heart + .pr-stars { margin-left: 0.4em; }
.pr-unrated { color: var(--pr-rule); }

.pr-body { display: grid; grid-template-columns: minmax(0, 33%) minmax(0, 1fr); }
.pr-ing { padding: 5mm 6mm 0 0; min-width: 0; }
.pr-method { padding: 5mm 0 0 6mm; border-left: 0.6pt solid var(--pr-rule); min-width: 0; }
.pr h2 {
  margin: 0 0 1.5mm; color: var(--pr-accent); font-family: var(--pr-serif); font-size: 13pt; font-weight: 600;
  text-transform: lowercase; font-variant-caps: all-small-caps; letter-spacing: 0.12em; break-after: avoid;
}
.pr h3 {
  margin: 3.5mm 0 0.8mm; color: var(--pr-soft); font-family: var(--pr-serif); font-size: 11.5pt; font-weight: 400;
  font-style: italic; text-transform: none; letter-spacing: 0; break-after: avoid;
}
.pr h2 + h3, .pr h2 + .pr-group > h3:first-child { margin-top: 0; }
/* An ingredient group, a step and a note each stay on one page where they can. */
.pr-group, .pr-method li, .pr-notes p { break-inside: avoid; }
.pr-ing li { padding: 0.55mm 0 0.55mm 1em; text-indent: -1em; overflow-wrap: anywhere; }
.pr-qty { font-weight: 600; }
.pr-note, .pr-opt { color: var(--pr-soft); font-style: italic; }
.pr-cookware { margin-top: 5mm; }
.pr-small { margin: 3mm 0 0; font-size: 8.5pt; line-height: 1.35; color: var(--pr-soft); font-style: italic; }
.pr-empty { color: var(--pr-soft); font-style: italic; }

.pr-method li { display: flex; gap: var(--pr-gap); padding: 1.1mm 0; }
.pr-num {
  flex: none; width: var(--pr-num-w); text-align: right; font-weight: 600; color: var(--pr-accent);
  font-variant-numeric: oldstyle-nums;
}
.pr-txt { flex: 1; min-width: 0; white-space: pre-line; overflow-wrap: anywhere; }
/* The first step's initial hangs in the number column in place of its number. */
.pr-txt.pr-cap::first-letter {
  initial-letter: 2; font-weight: 600; color: var(--pr-accent); margin-right: 0.12em;
  margin-left: calc(-1 * (var(--pr-num-w) + var(--pr-gap)));
}
.pr-txt.pr-cap[data-cap="raised"]::first-letter { initial-letter: 2 1; margin-right: 0.06em; }
.pr-method li:has(.pr-cap) .pr-num { visibility: hidden; }
.pr-timer { white-space: nowrap; }

.pr-notes { margin-top: 5mm; padding-top: 4mm; border-top: 0.6pt solid var(--pr-rule); }
.pr-notes p { margin: 0 0 2mm; padding-left: 3.5mm; border-left: 1.2pt solid var(--pr-accent); font-style: italic; white-space: pre-wrap; overflow-wrap: anywhere; }
.pr-notes p:last-child { margin-bottom: 0; }
.pr-notes em { font-style: normal; }
/* The source never sits alone on a last page: it takes the last note or step with it. */
.pr-footer {
  margin-top: 6mm; padding-top: 2mm; border-top: 0.6pt solid var(--pr-rule); break-inside: avoid; break-before: avoid;
  text-align: center; font-size: 9pt; line-height: 1.4; color: var(--pr-soft); font-variant-numeric: lining-nums;
}
`
}

/** The saved page on screen: a sheet of paper on grey, so it reads as what will print. */
const SCREEN_CSS = `
html { background: #fff; }
body { margin: 0; }
@media screen {
  html { background: #e9e9e7; }
  body { padding: 24px 16px; }
  .pr { max-width: 210mm; margin: 0 auto; padding: 16mm 17mm 17mm; background: #fff; box-shadow: 0 1px 3px rgb(0 0 0 / 0.15), 0 8px 24px rgb(0 0 0 / 0.08); }
}
@media screen and (max-width: 640px) { .pr-body { grid-template-columns: minmax(0, 1fr); } .pr-method { border-left: 0; padding-left: 0; } }
`

/** A face of the bundled EB Garamond, a file in assets/fonts. */
export type FontFace = { file: string; weight: number; style: 'normal' | 'italic' }

/** The faces the Cookbook page and the printed page use (SIL OFL, see assets/fonts/OFL.txt). */
export const FONT_FACES: readonly FontFace[] = [
  { file: 'eb-garamond-latin-400-normal.woff2', weight: 400, style: 'normal' },
  { file: 'eb-garamond-latin-400-italic.woff2', weight: 400, style: 'italic' },
  { file: 'eb-garamond-latin-600-normal.woff2', weight: 600, style: 'normal' }
]

/** A face with its file's bytes as base64, read when a page is saved (library/print-fonts.ts). */
export type FontFile = FontFace & { base64: string }

/** `@font-face` rules for the bundled EB Garamond, as `data:` URLs, so a saved page needs no other file. */
export function embeddedFontFaces(fonts: FontFile[]): string {
  return fonts
    .map((f) => `@font-face { font-family: "RC Garamond"; src: url("data:font/woff2;base64,${f.base64}") format("woff2"); font-weight: ${f.weight}; font-style: ${f.style}; font-display: block; }`)
    .join('\n')
}

/**
 * The printed recipe as a page of its own: fonts embedded, the photo inline, no scripts (and a
 * policy that forbids any), to open in a browser and print or save as PDF.
 */
export function printableHtml(r: Recipe, view: PrintView, accent: string, fonts: FontFile[]): string {
  const policy = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:"
  return [
    '<!doctype html>',
    '<html lang="en">',
    '<head>',
    '<meta charset="utf-8">',
    `<meta http-equiv="Content-Security-Policy" content="${policy}">`,
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    '<meta name="color-scheme" content="light">',
    `<title>${escapeHtml(r.title || 'Untitled recipe')}</title>`,
    `<style>\n${embeddedFontFaces(fonts)}\n${printCss(accent)}${SCREEN_CSS}</style>`,
    '</head>',
    '<body>',
    printBody(r, view),
    '</body>',
    '</html>',
    ''
  ].join('\n')
}
