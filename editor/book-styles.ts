/**
 * Cookbook style for the Recipe view and Cook mode: a printed page rather than an app card, set
 * in EB Garamond (SIL OFL, bundled in assets/fonts), with small-caps headings, a drop cap,
 * hanging step numbers and an italic notes block. Controls on it keep Orca's styles from styles.ts.
 *
 * The page takes its colours from the theme, so it sits in a blue or purple theme as well as a
 * neutral one: paper is --background with a trace of --primary, ink is --foreground, soft text
 * --muted-foreground, rules --border and the accent --primary. All of it is color-mix and relative
 * colour in CSS, so it follows a theme change as Orca makes it. Where the theme's soft text or
 * accent would fall under WCAG AA on the paper (or in a timer chip), editor/palette-fit.ts sets
 * --bk-soft-l / --bk-accent-l, an OKLCH lightness nearer the ink's; hue and chroma stay the
 * theme's. A theme whose primary is a grey (Orca's own light and dark) has no colour to lend the
 * accent, and the page adds none of its own: palette-fit.ts sets data-bk-accent="ink" on the root
 * and the accent is the ink. Outside Orca, with no tokens, the page falls back to neutral greys
 * taken from Orca's default light and dark themes (the paper as those themes mix it), the accent
 * again the ink. In ink the accented parts keep their weight, small caps and ornament, and each
 * section heading gets a short rule under it, so they still read apart from the text.
 */

/** The bundled faces, resolved next to this module so no network is needed. */
export function fontFaces(moduleUrl: string): string {
  const url = (file: string) => {
    try {
      return new URL(`../assets/fonts/${file}`, moduleUrl).href
    } catch {
      return `../assets/fonts/${file}`
    }
  }
  const face = (file: string, weight: number, style: string) =>
    `@font-face { font-family: "RC Garamond"; src: url("${url(file)}") format("woff2"); font-weight: ${weight}; font-style: ${style}; font-display: swap; }`
  return [
    face('eb-garamond-latin-400-normal.woff2', 400, 'normal'),
    face('eb-garamond-latin-400-italic.woff2', 400, 'italic'),
    face('eb-garamond-latin-600-normal.woff2', 600, 'normal')
  ].join('\n')
}

export const bookCss = `
.rc-book {
  /* Outside Orca: Orca's default light theme as the page shows it (paper #fff with 3% of its
     #171717 primary, ink, muted text and border), the accent the ink, AA as it stands. */
  --bk-fb-paper: #f7f7f7;
  --bk-fb-ink: #0a0a0a;
  --bk-fb-soft: #696969;
  --bk-fb-rule: #e5e5e5;
  /* The theme's: a mix partner that falls back to the paper itself leaves the fallback as it is. */
  --bk-ink: var(--orca-foreground, var(--bk-fb-ink));
  --bk-paper: color-mix(in oklab, var(--orca-background, var(--bk-fb-paper)) 97%, var(--orca-primary, var(--bk-fb-paper)));
  --bk-rule: var(--orca-border, var(--bk-fb-rule));
  --bk-soft-base: var(--orca-muted-foreground, var(--bk-fb-soft));
  --bk-theme-accent: var(--orca-primary, var(--bk-fb-ink));
  --bk-accent-base: var(--bk-theme-accent);
  /* Lightness for AA, from palette-fit.ts; unset, the theme's own. */
  --bk-soft: oklch(from var(--bk-soft-base) var(--bk-soft-l, l) c h);
  --bk-accent: oklch(from var(--bk-accent-base) var(--bk-accent-l, l) c h);
  /* Timer chips: accent on an accent tint, AA at rest and on hover (palette-fit.ts checks both). */
  --bk-tint: 10%;
  --bk-tint-hover: 16%;
  --bk-serif: "RC Garamond", "EB Garamond", "Iowan Old Style", "Palatino Linotype", Palatino, Georgia, serif;
  background: var(--bk-paper); color: var(--bk-ink);
  border-color: var(--bk-rule);
  font-family: var(--bk-serif); font-size: 1.0625rem; line-height: 1.55;
  font-variant-numeric: oldstyle-nums proportional-nums;
}
html.dark .rc-book {
  /* Orca's default dark theme the same way: #0a0a0a with 3% of #e5e5e5, and its #ffffff12 border
     laid over that paper. */
  --bk-fb-paper: #0f0f0f;
  --bk-fb-ink: #f0f0f0;
  --bk-fb-soft: #acacac;
  --bk-fb-rule: #202020;
  --bk-tint: 14%;
  --bk-tint-hover: 20%;
}
/* A grey primary, or none: the accent is the ink, and headings take a short rule to stand apart. */
html[data-bk-accent="ink"] .rc-book { --bk-accent-base: var(--bk-ink); }
html[data-bk-accent="ink"] .rc-book h2::after {
  content: ""; display: block; width: 1.5em; margin-top: 3px; border-top: 1px solid currentColor;
}

/*
 * Centred in the editor at a reading width: 820px, growing to 900px on wide editors (the method
 * column then holds about 75 characters a line). The bar with the Card | Cookbook and mode
 * switches, banners and the timer strip take the page's width, so they line up with it. An
 * archive keeps its list beside the page.
 */
.rc-app.book { --bk-width: clamp(820px, 64vw, 900px); max-width: var(--bk-width); }
.rc-app.book.wide { max-width: calc(220px + 12px + var(--bk-width)); }
.rc-app.book .rc-bar, .rc-app.book .rc-notice, .rc-app.book .ck-timers, .rc-app.book .rc-book { max-width: none; }
.rc-book .rc-photo { max-height: 340px; }

.bk-head { padding: 36px 40px 26px; text-align: center; border-bottom: 1px solid var(--bk-rule); }
.bk-kicker {
  margin: 0 0 6px; color: var(--bk-accent); font-size: 0.95rem; letter-spacing: 0.14em;
  font-variant-caps: all-small-caps; text-transform: lowercase;
}
.bk-title { margin: 0; font-size: 2.5rem; line-height: 1.1; font-weight: 600; letter-spacing: -0.005em; overflow-wrap: anywhere; }
.bk-desc { margin: 12px auto 0; max-width: 34em; font-style: italic; font-size: 1.15rem; color: var(--bk-soft); }
.bk-credit { margin: 8px 0 0; font-size: 0.95rem; color: var(--bk-soft); }
.bk-credit a { color: inherit; text-decoration-color: var(--bk-rule); text-underline-offset: 3px; border-radius: var(--rc-radius-sm); }
.bk-rule { margin: 14px 0 10px; color: var(--bk-accent); font-size: 1.25rem; line-height: 1; }
/* Favorite and rating close the meta line, after a dot like the other items, in the page's colours. */
.bk-meta > .rc-marks { font-family: var(--rc-font-sans); font-variant-caps: normal; letter-spacing: 0; }
.bk-meta > span + .rc-marks::before { content: "·"; margin: 0 0.7em; color: var(--bk-accent); font-family: var(--bk-serif); font-size: 1.05rem; }
.rc-book .rc-mark, .rc-book .rc-star-icon, .rc-book .rc-fav-icon, .rc-book .rc-marks-note,
.rc-book .rc-stars.editable:hover .rc-star { color: var(--bk-soft); }
.rc-book .rc-fav[aria-pressed="true"], .rc-book .rc-star.on, .rc-book .rc-fav-icon.on, .rc-book .rc-star-icon.on,
.rc-book .rc-stars.editable .rc-star:hover, .rc-book .rc-stars.editable .rc-star:has(~ .rc-star:hover) { color: var(--bk-accent); }
.rc-book .rc-fav:hover { background: color-mix(in srgb, var(--bk-accent) var(--bk-tint), transparent); color: var(--bk-accent); }
.bk-meta {
  margin: 0; display: flex; flex-wrap: wrap; justify-content: center; gap: 2px 0;
  font-variant-caps: all-small-caps; letter-spacing: 0.08em; font-size: 1.05rem; color: var(--bk-ink);
}
.bk-meta > span + span::before { content: "·"; margin: 0 0.7em; color: var(--bk-accent); }
.rc-book .rc-controls { justify-content: center; margin-top: 18px; font-family: var(--rc-font-sans); }

.rc-book .rc-body { grid-template-columns: minmax(200px, 1fr) 2fr; }
.rc-book .rc-col { padding: 26px 32px 30px; }
.rc-book .rc-col + .rc-col { border-left-color: var(--bk-rule); }
.rc-book h2 {
  font-family: var(--bk-serif); font-size: 1.2rem; font-weight: 600; color: var(--bk-accent);
  text-transform: lowercase; font-variant-caps: all-small-caps; letter-spacing: 0.12em; margin-bottom: 10px;
}
.rc-book h3 {
  font-size: 0.98rem; font-weight: 400; font-style: italic; text-transform: none; letter-spacing: 0;
  color: var(--bk-soft); margin: 16px 0 4px;
}
.rc-book h2 + h3 { margin-top: 2px; }

/* Lists read as print: no boxes; a tick strikes the line through. */
.rc-book input[type="checkbox"] { position: absolute; opacity: 0; width: 1px; height: 1px; pointer-events: none; }
.rc-book li label:has(input:focus-visible) .rc-txt { box-shadow: var(--rc-focus); border-radius: var(--rc-radius-sm); }
.rc-book .rc-ing li label { padding: 3px 0; gap: 0; }
.rc-book .rc-qty { font-weight: 600; }
.rc-book .rc-ing-note, .rc-book .rc-opt { color: var(--bk-soft); font-style: italic; font-size: inherit; }
.rc-book li.done > label > .rc-txt { color: var(--bk-soft); text-decoration-color: var(--bk-accent); }
.rc-book .rc-cookware { margin-top: 22px; }
.rc-book .rc-foot { font-family: var(--rc-font-sans); color: var(--bk-soft); }

/* Method: hanging numbers, a drop cap on the first step. */
.rc-book { --bk-num-w: 1.84rem; --bk-num-gap: 14px; }
.rc-book .rc-steps li label { gap: var(--bk-num-gap); padding: 7px 0; }
.rc-book .rc-num {
  width: var(--bk-num-w); height: auto; border-radius: 0; background: none; justify-content: flex-end;
  font-size: 1.15rem; font-weight: 600; color: var(--bk-accent); line-height: 1.4;
  font-variant-numeric: oldstyle-nums;
}
.rc-book .rc-num::after { content: "."; }
.rc-book .rc-steps li.done .rc-num { background: none; color: var(--bk-soft); }
.rc-book .rc-steps .rc-txt { display: block; flex: 1; }
/*
 * The first step's initial (editor/drop-cap.ts decides whether it has one) takes the place of its
 * number: it hangs in the number column, right up to its word as the numbers are, and never past
 * the column's left edge (the section heading's), so the words that follow keep the other steps'
 * left edge. It is two lines tall: dropped two lines, or, on a one-line step, raised with its
 * baseline on the line's, set closer as it reads as part of the word. --bk-cap-shift is the
 * letter's width plus its gap, capped at the column's width, measured by drop-cap.ts.
 */
.rc-book .rc-steps .rc-txt.bk-cap::first-letter {
  initial-letter: 2; font-weight: 600; color: var(--bk-accent); margin-right: 8px;
  margin-left: calc(-1 * var(--bk-cap-shift, (var(--bk-num-w) + var(--bk-num-gap))));
}
.rc-book .rc-steps .rc-txt.bk-cap[data-cap="raised"]::first-letter { initial-letter: 2 1; margin-right: 3px; }
.rc-book .rc-steps label:has(.bk-cap) .rc-num { visibility: hidden; }
.rc-book .rc-m-ingredient, .rc-book .rc-m-cookware, .rc-book .rc-m-timer { color: inherit; font-weight: inherit; }

/* Timers in the text: a pill in the page's accent, still clearly a button. */
.rc-book .rc-timer-chip {
  color: var(--bk-accent); font-weight: 600;
  background: color-mix(in srgb, var(--bk-accent) var(--bk-tint), transparent);
  border-color: color-mix(in srgb, var(--bk-accent) 40%, transparent);
}
.rc-book .rc-timer-chip:hover { background: color-mix(in srgb, var(--bk-accent) var(--bk-tint-hover), transparent); }
.rc-book .rc-timer-chip:focus-visible { border-color: var(--rc-ring); }
.rc-book li.done .rc-timer-chip { color: inherit; background: transparent; border-color: var(--bk-rule); }

/* Notes: an italic aside with a rule. */
.rc-book .rc-notes { padding: 22px 40px 30px; border-top-color: var(--bk-rule); }
.rc-book .rc-notes p { font-style: italic; border-left: 2px solid var(--bk-accent); padding-left: 14px; color: var(--bk-ink); }

/*
 * Cook mode as a cookbook page: Cook mode's layout and controls, in the page's paper, ink, type
 * and rules. Step text stays large, with lining figures so times and temperatures read at a
 * glance; the controls (step dots, Back and Next, Scale and Units) keep Orca's styles.
 */
.ck-book .ck-head { border-bottom-color: var(--bk-rule); padding: 22px 28px 16px; }
.ck-book .ck-head .rc-title { font-family: var(--bk-serif); font-size: 2rem; line-height: 1.15; font-weight: 600; letter-spacing: -0.005em; }
.ck-book .ck-progress, .ck-book .ck-foot { font-family: var(--rc-font-sans); }
.ck-book .ck-panel { padding: 24px 28px 26px; }
.ck-book .ck-panel > h2 { margin-bottom: 2px; }
.ck-book .ck-lede { font-style: italic; color: var(--bk-soft); font-size: 1.1rem; }
.ck-book .ck-kicker {
  font-family: var(--bk-serif); color: var(--bk-accent); font-size: 1.05rem; font-weight: 400;
  text-transform: lowercase; font-variant-caps: all-small-caps; letter-spacing: 0.12em;
}
.ck-book .ck-text { font-size: calc(1.75rem * var(--rc-cook-scale)); line-height: 1.45; color: var(--bk-ink); font-variant-numeric: lining-nums proportional-nums; }
.ck-book .ck-text .rc-m-ingredient { font-weight: 600; }
.ck-book .ck-uses { border-left-color: var(--bk-rule); }
.ck-book .rc-ing { font-size: 1.125rem; font-variant-numeric: lining-nums proportional-nums; }
.ck-book .ck-uses.rc-ing { font-size: calc(1.125rem * var(--rc-cook-scale)); }
.ck-book .ck-foot { border-top-color: var(--bk-rule); }
.ck-book .ck-keys { color: var(--bk-soft); }
.ck-book.ck .rc-notes { padding: 16px 0 0; }

@media (max-width: 620px) {
  .ck-book .ck-head, .ck-book .ck-panel { padding-left: 18px; padding-right: 18px; }
  .ck-book .ck-text { font-size: calc(1.5rem * var(--rc-cook-scale)); }
  .ck-book .ck-uses { border-top-color: var(--bk-rule); }
  .bk-head { padding: 26px 18px 20px; }
  .bk-title { font-size: 2rem; }
  .rc-book .rc-body { grid-template-columns: 1fr; }
  .rc-book .rc-col { padding: 20px 18px; }
  .rc-book .rc-col + .rc-col { border-top-color: var(--bk-rule); }
  .rc-book .rc-notes { padding: 18px 18px 24px; }
}
`
