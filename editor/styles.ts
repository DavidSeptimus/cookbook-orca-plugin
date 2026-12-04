/**
 * The recipe card's look. Layout follows the recipe card chat skill (skills/recipe-card) so a
 * recipe reads the same in chat and in the editor; controls follow Orca's own (its shadcn
 * components as Orca ships them), so the editor sits in Orca like a built-in view.
 *
 * Every colour, radius and size comes from the `--rc-*` variables below. Each reads Orca's
 * `--orca-*` token first and falls back to Orca's light defaults, so the card also reads in a
 * plain browser. Orca's own tokens are never redefined.
 *
 * Orca's control recipes (Tailwind 4, 1rem = 16px), as measured from its renderer:
 * - radius: --radius 0.625rem; sm 0.6x, md 0.8x, lg 1x, xl 1.4x.
 * - button: rounded-md, 14px/500; h-9 px-4 (default), h-8 px-3 (sm), h-7 px-2.5 12px (xs).
 * - select and input: rounded-md, 1px --input border, transparent fill (dark: --input at 30%),
 *   shadow-xs; select h-8/h-9 px-3, input px-3 py-1.5; 14px.
 * - tabs (segmented): track --muted, rounded-lg, 3px padding; tab rounded-md 500 weight at
 *   60% foreground; the active tab is --background with shadow-sm (dark: --input border, 30% fill).
 * - checkbox: 16px, 4px radius, --input border on --background; checked --primary.
 * - dropdown menu: rounded-md, 1px --border, --popover, p-1, shadow-md; item rounded-sm px-2 py-1.5
 *   14px, focus/hover --accent.
 * - card: rounded-xl, --border at 50%, shadow-sm. Status/tag pills: rounded-full, 1px border,
 *   px-2 py-0.5, 11px/500.
 * - focus: border --ring and a 3px ring of --ring at 50%. Hover: --accent / --accent-foreground
 *   (ghost hover --accent at 50% in dark). Disabled: 50% opacity.
 */
export const css = `
:root {
  --rc-bg: var(--orca-background, #ffffff);
  --rc-fg: var(--orca-foreground, #0a0a0a);
  --rc-card: var(--orca-card, #ffffff);
  --rc-card-fg: var(--orca-card-foreground, #0a0a0a);
  --rc-popover: var(--orca-popover, #ffffff);
  --rc-popover-fg: var(--orca-popover-foreground, #0a0a0a);
  --rc-primary: var(--orca-primary, #171717);
  --rc-primary-fg: var(--orca-primary-foreground, #fafafa);
  --rc-secondary: var(--orca-secondary, #f5f5f5);
  --rc-secondary-fg: var(--orca-secondary-foreground, #171717);
  --rc-muted: var(--orca-muted, #f5f5f5);
  --rc-muted-fg: var(--orca-muted-foreground, #737373);
  --rc-accent: var(--orca-accent, #f5f5f5);
  --rc-accent-fg: var(--orca-accent-foreground, #171717);
  --rc-destructive: var(--orca-destructive, #e7000b);
  --rc-border: var(--orca-border, #e5e5e5);
  --rc-input: var(--orca-input, #e5e5e5);
  --rc-ring: var(--orca-ring, #a1a1a1);
  --rc-font-sans: var(--orca-font-sans, ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif);
  --rc-font-mono: var(--orca-font-mono, ui-monospace, "SF Mono", Menlo, monospace);

  /* Radii, derived from Orca's --radius the way Orca derives its own. */
  --rc-radius: var(--orca-radius, 0.625rem);
  --rc-radius-sm: calc(var(--rc-radius) * 0.6);
  --rc-radius-md: calc(var(--rc-radius) * 0.8);
  --rc-radius-lg: var(--rc-radius);
  --rc-radius-xl: calc(var(--rc-radius) * 1.4);
  --rc-radius-full: 9999px;

  /* Control heights and type. */
  --rc-h-xs: 1.75rem;
  --rc-h-sm: 2rem;
  --rc-h-md: 2.25rem;
  --rc-text-xs: 0.75rem;
  --rc-text-sm: 0.875rem;
  --rc-text-2xs: 0.6875rem;
  /* Cook mode's step and its ingredients: the Cook mode text size setting (src/view-settings.ts). */
  --rc-cook-scale: 1;

  /* States. */
  --rc-focus: 0 0 0 3px color-mix(in srgb, var(--rc-ring) 50%, transparent);
  --rc-shadow-xs: 0 1px 2px 0 rgb(0 0 0 / 0.05);
  --rc-shadow-sm: 0 1px 3px 0 rgb(0 0 0 / 0.1), 0 1px 2px -1px rgb(0 0 0 / 0.1);
  --rc-shadow-md: 0 4px 6px -1px rgb(0 0 0 / 0.1), 0 2px 4px -2px rgb(0 0 0 / 0.1);
  --rc-field-bg: transparent;
  --rc-field-hover: transparent;
  --rc-ghost-hover: var(--rc-accent);
  --rc-tab-active: var(--rc-bg);
  --rc-tab-active-border: transparent;

  /* Cooklang highlights: ingredient, cookware, timer. In Orca, editor/palette-fit.ts sets these on
     the root from the theme's hued tokens (src/highlights.ts); these fixed pairs are the fallback,
     AA on the card and, for the timer, in its chip at rest and hovered. */
  --rc-ingredient: #9a3412;
  --rc-cookware: #1d4ed8;
  --rc-timer: #006b4d;
}
html.dark {
  --rc-field-bg: color-mix(in srgb, var(--rc-input) 30%, transparent);
  --rc-field-hover: color-mix(in srgb, var(--rc-input) 50%, transparent);
  --rc-ghost-hover: color-mix(in srgb, var(--rc-accent) 50%, transparent);
  --rc-tab-active: color-mix(in srgb, var(--rc-input) 30%, transparent);
  --rc-tab-active-border: var(--rc-input);
  --rc-ingredient: #fdba74;
  --rc-cookware: #93c5fd;
  --rc-timer: #6ee7b7;
}

* { box-sizing: border-box; }
html, body { margin: 0; }
body {
  background: var(--rc-bg);
  color: var(--rc-fg);
  font-family: var(--rc-font-sans);
  font-size: var(--rc-text-sm);
  line-height: 1.5;
  padding: 12px;
}
button, input, textarea, select { font: inherit; color: inherit; }
:focus-visible { outline: none; box-shadow: var(--rc-focus); }
.rc-app { max-width: 1100px; margin: 0 auto; }
.rc-app.wide .rc-bar, .rc-app.wide .rc-notice, .rc-app.wide .ck-timers { max-width: none; }
.rc-shell { display: grid; grid-template-columns: 220px minmax(0, 1fr); gap: 12px; align-items: start; }
@media (max-width: 760px) { .rc-shell { grid-template-columns: minmax(0, 1fr); } }

/* ------------------------------------------------------------ controls */

/* Button: outline, xs (h-7) unless sized. */
.rc-btn {
  display: inline-flex; align-items: center; justify-content: center; gap: 6px; white-space: nowrap; cursor: pointer;
  height: var(--rc-h-xs); padding: 0 10px; border-radius: var(--rc-radius-md);
  font-size: var(--rc-text-xs); font-weight: 500; line-height: 1;
  border: 1px solid var(--rc-border); background: var(--rc-bg); color: var(--rc-fg); box-shadow: var(--rc-shadow-xs);
  transition: background-color 0.15s, color 0.15s, box-shadow 0.15s;
}
html.dark .rc-btn { border-color: var(--rc-input); background: var(--rc-field-bg); }
.rc-btn:hover { background: var(--rc-accent); color: var(--rc-accent-fg); }
html.dark .rc-btn:hover { background: var(--rc-field-hover); color: var(--rc-fg); }
.rc-btn:focus-visible { border-color: var(--rc-ring); }
.rc-btn:disabled { opacity: 0.5; pointer-events: none; }
.rc-btn.primary, html.dark .rc-btn.primary { background: var(--rc-primary); color: var(--rc-primary-fg); border-color: transparent; }
.rc-btn.primary:hover { background: color-mix(in srgb, var(--rc-primary) 90%, transparent); color: var(--rc-primary-fg); }
.rc-btn.ghost, html.dark .rc-btn.ghost { border-color: transparent; background: transparent; box-shadow: none; }
.rc-btn.ghost:hover { background: var(--rc-ghost-hover); color: var(--rc-accent-fg); }
.rc-btn.md { height: var(--rc-h-md); padding: 0 16px; font-size: var(--rc-text-sm); }
.rc-btn.sm { height: var(--rc-h-sm); padding: 0 12px; font-size: var(--rc-text-sm); }
.rc-btn.tiny { height: 1.5rem; padding: 0 8px; }

/* Button with a trailing chevron. */
.rc-btn-icon { display: inline-flex; margin-right: -2px; color: var(--rc-muted-fg); }
.rc-btn-icon svg { width: 14px; height: 14px; }

/* Dropdown menu: Orca's DropdownMenu, opening below its button. */
.rc-menu-wrap { position: relative; display: inline-flex; }
.rc-menu {
  position: absolute; top: calc(100% + 4px); left: 0; z-index: 30; min-width: 14rem; padding: 4px;
  display: flex; flex-direction: column;
  background: var(--rc-popover); color: var(--rc-popover-fg);
  border: 1px solid var(--rc-border); border-radius: var(--rc-radius-md); box-shadow: var(--rc-shadow-md);
}
.rc-menu-item {
  display: flex; align-items: center; justify-content: space-between; gap: 16px; width: 100%;
  padding: 6px 8px; border: 0; border-radius: var(--rc-radius-sm); background: transparent; color: inherit;
  font-size: var(--rc-text-sm); text-align: left; cursor: pointer; white-space: nowrap;
}
.rc-menu-item:hover, .rc-menu-item:focus-visible { background: var(--rc-accent); color: var(--rc-accent-fg); box-shadow: none; }
.rc-menu-detail { font-size: var(--rc-text-xs); color: var(--rc-muted-fg); }
.rc-menu-sep { height: 1px; margin: 4px -4px; background: var(--rc-border); }

/* Icon button: ghost, size-6. */
.rc-icon {
  border: 0; background: transparent; color: var(--rc-muted-fg); cursor: pointer; padding: 0;
  width: 1.5rem; height: 1.5rem; border-radius: var(--rc-radius-md);
  display: inline-flex; align-items: center; justify-content: center; transition: background-color 0.15s, color 0.15s;
}
.rc-icon:hover:not(:disabled) { background: var(--rc-ghost-hover); color: var(--rc-accent-fg); }
.rc-icon.danger:hover:not(:disabled) { color: var(--rc-destructive); }
.rc-icon:disabled { opacity: 0.3; cursor: default; }
.rc-icon svg { width: 14px; height: 14px; }

/* Segmented control: Orca's tabs (sm). */
.rc-seg {
  display: inline-flex; align-items: center; height: var(--rc-h-xs); padding: 3px; gap: 2px;
  border-radius: var(--rc-radius-lg); background: var(--rc-muted);
}
.rc-seg button {
  height: 100%; padding: 0 10px; border: 1px solid transparent; border-radius: var(--rc-radius-md); background: transparent;
  font-size: var(--rc-text-xs); font-weight: 500; cursor: pointer; white-space: nowrap;
  color: color-mix(in srgb, var(--rc-fg) 60%, transparent); transition: color 0.15s, background-color 0.15s;
}
.rc-seg button:hover { color: var(--rc-fg); }
.rc-seg button[aria-pressed="true"] {
  background: var(--rc-tab-active); color: var(--rc-fg); border-color: var(--rc-tab-active-border); box-shadow: var(--rc-shadow-sm);
}
.rc-seg button:focus-visible { border-color: var(--rc-ring); }

/* Select: Orca's select trigger (sm), with its chevron at half opacity. */
.rc-select {
  height: var(--rc-h-sm); padding: 0 30px 0 12px; cursor: pointer;
  font-size: var(--rc-text-sm); font-weight: 400; color: var(--rc-fg);
  border: 1px solid var(--rc-input); border-radius: var(--rc-radius-md); box-shadow: var(--rc-shadow-xs);
  -webkit-appearance: none; appearance: none; background-color: var(--rc-field-bg);
  background-image:
    linear-gradient(45deg, transparent 50%, color-mix(in srgb, var(--rc-fg) 50%, transparent) 50%),
    linear-gradient(135deg, color-mix(in srgb, var(--rc-fg) 50%, transparent) 50%, transparent 50%);
  background-position: calc(100% - 15px) 52%, calc(100% - 11px) 52%;
  background-size: 4px 4px; background-repeat: no-repeat;
  transition: box-shadow 0.15s, border-color 0.15s, background-color 0.15s;
}
.rc-select:hover { background-color: var(--rc-field-hover); }
.rc-select:focus-visible { border-color: var(--rc-ring); box-shadow: var(--rc-focus); }
.rc-select option { background: var(--rc-popover); color: var(--rc-popover-fg); }
.rc-group { display: flex; align-items: center; gap: 8px; font-size: var(--rc-text-xs); color: var(--rc-muted-fg); }

/* Input: Orca's input. .rc-input is bordered; .rc-field (Edit) is borderless until hovered. */
.rc-input, .rc-field {
  width: 100%; min-width: 0; border: 1px solid var(--rc-input); border-radius: var(--rc-radius-md);
  background: var(--rc-field-bg); color: var(--rc-fg); padding: 6px 10px; font-size: var(--rc-text-sm);
  box-shadow: var(--rc-shadow-xs); outline: none; transition: border-color 0.15s, box-shadow 0.15s;
}
.rc-input::placeholder, .rc-field::placeholder { color: var(--rc-muted-fg); opacity: 1; }
/* A placeholder is a prompt, never a value: regular weight and the UI face, even in bold or mono fields. */
.rc-field::placeholder { font-weight: 400; font-family: var(--rc-font-sans); }
.rc-input:focus-visible, .rc-field:focus, .rc-field:focus-visible { border-color: var(--rc-ring); box-shadow: var(--rc-focus); }
.rc-field.bare { border-color: transparent; background: transparent; box-shadow: none; padding: 2px 6px; margin: 0 -7px; width: calc(100% + 14px); }
.rc-field.bare:hover { border-color: var(--rc-input); }
.rc-field.bare:focus { background: var(--rc-field-bg); }
.rc-field:disabled { opacity: 0.5; cursor: not-allowed; }
textarea.rc-field, textarea.rc-input { resize: vertical; display: block; min-height: 2.25rem; field-sizing: content; line-height: 1.45; }

/* Checkbox: Orca's checkbox. */
input[type="checkbox"] {
  -webkit-appearance: none; appearance: none; flex: none; position: relative; cursor: pointer;
  width: 1rem; height: 1rem; margin: 2px 0 0; border-radius: 4px;
  border: 1px solid var(--rc-input); background: var(--rc-bg); box-shadow: var(--rc-shadow-xs);
  transition: background-color 0.15s, border-color 0.15s, box-shadow 0.15s;
}
html.dark input[type="checkbox"] { background: var(--rc-field-bg); }
input[type="checkbox"]:checked, html.dark input[type="checkbox"]:checked { background: var(--rc-primary); border-color: var(--rc-primary); }
input[type="checkbox"]:checked::after {
  content: ""; position: absolute; left: 4.5px; top: 1.5px; width: 4px; height: 8px;
  border: solid var(--rc-primary-fg); border-width: 0 1.75px 1.75px 0; transform: rotate(45deg);
}
input[type="checkbox"]:focus-visible { border-color: var(--rc-ring); box-shadow: var(--rc-focus); }

/* Pill: Orca's status/tag badge. */
.rc-tag {
  display: inline-flex; align-items: center; padding: 2px 8px; border-radius: var(--rc-radius-full);
  border: 1px solid var(--rc-border); font-size: var(--rc-text-2xs); font-weight: 500; color: var(--rc-muted-fg); white-space: nowrap;
}

/* Number badge (step numbers, Cook mode dots). */
.rc-num {
  flex: none; width: 22px; height: 22px; border-radius: var(--rc-radius-full); display: inline-flex; align-items: center; justify-content: center;
  font-size: var(--rc-text-xs); font-weight: 600; font-variant-numeric: tabular-nums; background: var(--rc-muted); color: var(--rc-fg);
}

/* Banner: Orca's alert. */
.rc-notice {
  max-width: 860px; margin: 0 0 12px; padding: 10px 14px; font-size: var(--rc-text-sm);
  border: 1px solid var(--rc-border); border-radius: var(--rc-radius-lg); background: var(--rc-card); color: var(--rc-card-fg);
}
.rc-notice b { font-weight: 600; }
.rc-notice.error { color: var(--rc-destructive); }
.rc-notice.error b { color: inherit; }
.rc-save-notice { display: flex; align-items: flex-start; gap: 8px; }
.rc-save-notice > div { flex: 1; min-width: 0; }
.rc-notice-close { flex: none; margin: -2px -6px 0 0; }
.rc-notice-list { margin: 4px 0 0; padding-left: 18px; list-style: disc; }
.rc-notice-list li + li { margin-top: 2px; }
.rc-notice-actions { margin-top: 8px; }
/* Convert to Cooklang or JSON: the file name, its extension, where it goes. */
.rc-convert { display: flex; flex-direction: column; gap: 8px; }
.rc-convert-row { display: flex; align-items: center; gap: 8px 12px; flex-wrap: wrap; }
.rc-convert-name { display: flex; align-items: center; gap: 6px; flex: 1 1 16rem; max-width: 28rem; min-width: 0; }
.rc-convert-ext { flex: none; color: var(--rc-muted-fg); }
.rc-convert-help, .rc-convert-error { margin: 0; font-size: var(--rc-text-xs); color: var(--rc-muted-fg); overflow-wrap: anywhere; }
.rc-convert-error { color: var(--rc-destructive); }
.rc-input[aria-invalid="true"] { border-color: var(--rc-destructive); }
.rc-convert-actions { display: flex; gap: 8px; }

/* ------------------------------------------------------------ layout */

/* Bar above the card: format and the mode switch. */
.rc-bar { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin: 0 0 12px; max-width: 860px; min-height: var(--rc-h-xs); }
.rc-format { font-size: var(--rc-text-xs); color: var(--rc-muted-fg); }
.rc-spacer { flex: 1; }

/* Recipe list for a multi-recipe archive. */
.rc-list {
  border: 1px solid color-mix(in srgb, var(--rc-border) 50%, transparent); border-radius: var(--rc-radius-xl);
  background: var(--rc-card); box-shadow: var(--rc-shadow-sm); overflow: hidden;
  position: sticky; top: 0; max-height: calc(100vh - 24px); display: flex; flex-direction: column;
}
.rc-list h2 { padding: 12px 12px 8px; margin: 0; }
.rc-list .rc-input, .rc-list .rc-select { margin: 0 10px 8px; width: calc(100% - 20px); }
.rc-list ul { overflow: auto; padding: 0 6px 6px; }
.rc-list li button {
  display: block; width: 100%; text-align: left; border: 0; background: transparent; padding: 6px 8px; cursor: pointer;
  border-radius: var(--rc-radius-md); color: var(--rc-card-fg); font-size: var(--rc-text-sm);
}
.rc-list li button:hover { background: var(--rc-ghost-hover); color: var(--rc-accent-fg); }
.rc-list li button[aria-current="true"] { background: var(--rc-accent); color: var(--rc-accent-fg); font-weight: 500; }
.rc-list-tags { display: block; font-size: var(--rc-text-2xs); color: var(--rc-muted-fg); font-weight: 400; }
.rc-list-empty { padding: 6px 8px; font-size: var(--rc-text-xs); }
@media (max-width: 760px) { .rc-list { position: static; max-height: 260px; } }

/* The card, laid out as in the chat skill's template, framed as Orca's card. */
.rc-card {
  background: var(--rc-card); color: var(--rc-card-fg);
  border: 1px solid color-mix(in srgb, var(--rc-border) 50%, transparent); border-radius: var(--rc-radius-xl);
  box-shadow: var(--rc-shadow-sm); overflow: hidden; max-width: 860px; min-width: 0;
}
.rc-photo { display: block; width: 100%; max-height: 280px; object-fit: cover; }
.rc-head { padding: 18px 20px 16px; border-bottom: 1px solid var(--rc-border); }
.rc-title { margin: 0; font-size: 1.375rem; line-height: 1.25; font-weight: 600; letter-spacing: -0.01em; overflow-wrap: anywhere; }
.rc-desc { margin: 6px 0 0; color: var(--rc-muted-fg); white-space: pre-wrap; overflow-wrap: anywhere; }
.rc-source { margin: 6px 0 0; font-size: var(--rc-text-xs); color: var(--rc-muted-fg); overflow-wrap: anywhere; }
.rc-source a { color: inherit; text-underline-offset: 2px; border-radius: var(--rc-radius-sm); }
.rc-tags { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 10px; }
.rc-meta { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 14px; }

/* Favorite and rating: inline after the title (beside the title field in Edit), about the size of
   the meta text, so they take no row of their own. Ghost icon buttons, filled in --primary when on. */
.rc-title-line .rc-title { display: inline; }
.rc-title-line > .rc-marks { margin-left: 10px; vertical-align: 3px; }
.rc-title-line.editing { display: flex; flex-wrap: wrap; align-items: center; column-gap: 10px; }
.rc-title-line.editing .rc-title.rc-field { flex: 1 1 8rem; width: auto; margin-right: 0; }
.rc-title-line.editing > .rc-marks { margin-left: 0; vertical-align: baseline; }
.rc-marks { display: inline-flex; align-items: center; white-space: nowrap; line-height: 1; }
.rc-mark {
  display: inline-flex; align-items: center; justify-content: center; width: 1.25rem; height: 1.25rem; padding: 0;
  border: 0; border-radius: var(--rc-radius-sm); background: transparent; color: var(--rc-muted-fg); cursor: pointer;
  transition: background-color 0.15s, color 0.15s, box-shadow 0.15s, opacity 0.15s;
}
.rc-mark svg { width: 0.8125rem; height: 0.8125rem; }
.rc-fav { margin-right: 4px; }
.rc-fav:hover, .rc-mark-clear:hover { background: var(--rc-ghost-hover); color: var(--rc-accent-fg); }
.rc-fav[aria-pressed="true"], .rc-star.on, .rc-fav-icon.on, .rc-star-icon.on { color: var(--rc-primary); }
.rc-fav[aria-pressed="true"] svg, .rc-star.on svg, .rc-fav-icon.on svg, .rc-star-icon.on svg { fill: currentColor; }
.rc-stars { display: inline-flex; align-items: center; }
/* Hovering a star previews the rating it would set. */
.rc-stars.editable:hover .rc-star { color: var(--rc-muted-fg); }
.rc-stars.editable:hover .rc-star svg { fill: none; }
.rc-stars.editable .rc-star:hover, .rc-stars.editable .rc-star:has(~ .rc-star:hover) { color: var(--rc-primary); }
.rc-stars.editable .rc-star:hover svg, .rc-stars.editable .rc-star:has(~ .rc-star:hover) svg { fill: currentColor; }
/* Clear (x) shows while the pointer or keyboard focus is on the marks; it keeps its place so nothing shifts. */
.rc-mark-clear { margin-left: 2px; opacity: 0; }
.rc-marks:hover .rc-mark-clear, .rc-marks:focus-within .rc-mark-clear { opacity: 1; }
.rc-mark-clear svg { width: 0.75rem; height: 0.75rem; }
/* Read-only: the same marks, not pressable. */
.rc-marks:not(:has(.rc-mark)) { gap: 6px; }
.rc-star-icon, .rc-fav-icon { display: inline-flex; color: var(--rc-muted-fg); }
.rc-star-icon svg, .rc-fav-icon svg { width: 0.75rem; height: 0.75rem; }
.rc-stars[role="img"] { gap: 1px; }
.rc-marks-note { font-size: var(--rc-text-2xs); font-weight: 400; letter-spacing: 0; color: var(--rc-muted-fg); }
.rc-chip {
  display: inline-flex; flex-direction: column; gap: 1px; padding: 6px 10px; min-width: 76px; max-width: 100%;
  background: var(--rc-muted); border-radius: var(--rc-radius-md);
}
.rc-chip b { font-size: var(--rc-text-2xs); font-weight: 500; text-transform: uppercase; letter-spacing: 0.05em; color: var(--rc-muted-fg); }
.rc-chip span { font-weight: 600; overflow-wrap: anywhere; }
.rc-controls { display: flex; flex-wrap: wrap; gap: 8px 20px; margin-top: 14px; }
.rc-input.rc-servings { width: 64px; height: var(--rc-h-sm); padding: 0 6px 0 10px; font-variant-numeric: tabular-nums; }
.rc-foot { margin: 12px 0 0; font-size: var(--rc-text-2xs); color: var(--rc-muted-fg); }
.rc-body { display: grid; grid-template-columns: minmax(220px, 2fr) 3fr; }
.rc-col { padding: 16px 20px 20px; min-width: 0; }
.rc-col + .rc-col { border-left: 1px solid var(--rc-border); }
@media (max-width: 620px) {
  body { padding: 8px; }
  .rc-body { grid-template-columns: 1fr; }
  .rc-col + .rc-col { border-left: 0; border-top: 1px solid var(--rc-border); }
  .rc-head, .rc-col { padding-left: 16px; padding-right: 16px; }
}
h2 { margin: 0 0 8px; font-size: var(--rc-text-xs); font-weight: 600; text-transform: uppercase; letter-spacing: 0.06em; color: var(--rc-muted-fg); }
h3 { margin: 16px 0 4px; font-size: var(--rc-text-xs); font-weight: 600; text-transform: uppercase; letter-spacing: 0.04em; }
h2 + h3 { margin-top: 4px; }
ul, ol { list-style: none; margin: 0; padding: 0; }
.rc-ing li label { display: flex; gap: 10px; align-items: flex-start; padding: 4px 0; cursor: pointer; }
.rc-steps li label { display: flex; gap: 10px; align-items: flex-start; padding: 6px 0; cursor: pointer; }
.rc-steps li label .rc-num { margin-top: 0; }
.rc-steps input[type="checkbox"] { position: absolute; opacity: 0; pointer-events: none; width: 1px; height: 1px; }
.rc-steps li label:has(input:focus-visible) .rc-num { box-shadow: var(--rc-focus); }
li.done > label > .rc-txt { text-decoration: line-through; color: var(--rc-muted-fg); }
.rc-steps li.done .rc-num { background: var(--rc-primary); color: var(--rc-primary-fg); }
.rc-txt { white-space: pre-line; overflow-wrap: anywhere; min-width: 0; }
.rc-qty { font-weight: 600; }
.rc-opt { color: var(--rc-muted-fg); font-size: var(--rc-text-xs); }
.rc-ing-note { color: var(--rc-muted-fg); }
.rc-notes { padding: 14px 20px 18px; border-top: 1px solid var(--rc-border); }
.rc-notes p { margin: 0 0 8px; white-space: pre-wrap; overflow-wrap: anywhere; }
.rc-notes p:last-child { margin-bottom: 0; }
.rc-empty { color: var(--rc-muted-fg); font-style: italic; margin: 0; }
/* A recipe with no ingredients or steps yet, in the Recipe view and Cook mode. */
.rc-blank { display: flex; flex-direction: column; align-items: center; gap: 12px; padding: 32px 20px; text-align: center; }
.rc-cookware { margin-top: 18px; }

/* A recipe reference (@./sauces/Hollandaise{150%g}): a link to that recipe, underlined like the source link. */
.rc-ref { font: inherit; color: inherit; background: none; border: 0; padding: 0; margin: 0; text-align: inherit; cursor: pointer; text-decoration: underline; text-decoration-color: color-mix(in srgb, currentColor 40%, transparent); text-underline-offset: 2px; border-radius: var(--rc-radius-sm); }
.rc-ref:hover { text-decoration-color: currentColor; }

/* Cooklang highlights in steps. */
.rc-m-ingredient { color: var(--rc-ingredient); font-weight: 600; }
.rc-m-cookware { color: var(--rc-cookware); font-weight: 600; }
.rc-m-timer { color: var(--rc-timer); font-weight: 600; white-space: nowrap; }
li.done .rc-m-ingredient, li.done .rc-m-cookware, li.done .rc-m-timer { color: inherit; }

/* ------------------------------------------------------------ Edit mode */

.rc-title.rc-field { font-size: 1.375rem; font-weight: 600; }
.rc-head .rc-desc.rc-field { margin-top: 6px; color: var(--rc-fg); }
.rc-chip .rc-field.bare { margin: 0 -6px; width: calc(100% + 12px); min-width: 70px; font-weight: 600; padding: 0 5px; }
.rc-chip:focus-within { box-shadow: var(--rc-focus); }
.rc-meta.editing { display: grid; grid-template-columns: repeat(auto-fill, minmax(118px, 1fr)); }
.rc-meta.editing .rc-chip { min-width: 0; }
.rc-meta.editing .rc-chip .rc-field.bare { min-width: 0; }
.rc-details { display: grid; grid-template-columns: max-content minmax(0, 1fr); gap: 4px 12px; margin-top: 14px; align-items: center; }
.rc-details label { color: var(--rc-muted-fg); font-size: var(--rc-text-xs); }
.rc-tools { display: inline-flex; gap: 2px; }
.rc-step-edit { display: flex; gap: 8px; align-items: flex-start; padding: 5px 0; }
.rc-step-edit .rc-num { margin-top: 7px; }
.rc-step-edit textarea { flex: 1; }
.rc-step-edit .rc-tools { flex-direction: column; gap: 0; }
.rc-mono { font-family: var(--rc-font-mono); font-size: 0.8125rem; }
.rc-section-title.rc-field.bare { font-size: var(--rc-text-xs); font-weight: 600; text-transform: uppercase; letter-spacing: 0.04em; margin-top: 14px; margin-bottom: 4px; }
.rc-add { margin-top: 8px; padding: 8px; border: 1px dashed var(--rc-border); border-radius: var(--rc-radius-md); }
.rc-edit-row { display: grid; grid-template-columns: 3.6em 4.4em minmax(0, 1fr); gap: 4px; align-items: center; }
.rc-edit-row .rc-field, .rc-ing-row .rc-field { padding: 4px 8px; }
.rc-add-inline { display: flex; gap: 6px; align-items: flex-start; }
.rc-add-inline textarea { flex: 1; }
.rc-add-inline .rc-btn { margin-top: 4px; }
/* One ingredient in Edit: name and tools on top, amount and note below. */
.rc-ing-row {
  display: grid; grid-template-columns: 3.6em 4.4em minmax(0, 1fr) auto; gap: 4px; align-items: center;
  grid-template-areas: "name name name tools" "qty unit note note";
  padding: 8px 0; border-bottom: 1px solid color-mix(in srgb, var(--rc-border) 60%, transparent);
}
.rc-ing-row .rc-part-name { grid-area: name; font-weight: 500; }
.rc-ing-row .rc-part-qty { grid-area: qty; }
.rc-ing-row .rc-part-unit { grid-area: unit; }
.rc-ing-row .rc-part-note { grid-area: note; font-size: var(--rc-text-xs); }
.rc-ing-row .rc-tools { grid-area: tools; }
.rc-ing-row .rc-field:disabled { border-style: dashed; }
/* The add form's note shows once the form is in use, and stays while focus is on Used in or the
   button: hiding it as a click moves focus to Add ingredient would pull the button from under the pointer. */
.rc-add:not(:focus-within) .rc-note-field:placeholder-shown { display: none; }
.rc-add .rc-note-field { grid-column: 3 / 4; font-size: var(--rc-text-xs); }
.rc-add-foot { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; margin-top: 6px; font-size: var(--rc-text-xs); color: var(--rc-muted-fg); }
.rc-add-foot .rc-select { height: var(--rc-h-xs); font-size: var(--rc-text-xs); max-width: 230px; }
.rc-hint { font-size: var(--rc-text-2xs); color: var(--rc-muted-fg); margin: 10px 0 0; }
/* Helper text under a field: format notes that would otherwise end up in a placeholder. */
.rc-hint.rc-field-hint { margin: 6px 0 0; }
.rc-details .rc-hint.rc-field-hint { margin: 0 0 0 1px; }
/* Directions heading with the Cooklang syntax hint beside it. */
.rc-col-head { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 2px 12px; margin-bottom: 8px; }
.rc-col-head h2 { margin: 0; }
.rc-syntax { margin: 0; font-size: var(--rc-text-2xs); color: var(--rc-muted-fg); }
.rc-syntax code { font-family: var(--rc-font-mono); font-size: var(--rc-text-2xs); }
/* Edit: a Cooklang step field. A mirror over the textarea draws its text with the markup coloured
   (editor/markup-field.ts); the textarea's own text is transparent, its caret and selection show. */
.rc-hl { position: relative; flex: 1; min-width: 0; }
.rc-hl > .rc-hl-input { -webkit-text-fill-color: transparent; caret-color: var(--rc-fg); }
.rc-hl > .rc-hl-input::placeholder { -webkit-text-fill-color: var(--rc-muted-fg); }
.rc-hl-mirror {
  position: absolute; inset: 0; pointer-events: none; overflow: hidden;
  border: 1px solid transparent; color: var(--rc-fg);
  white-space: pre-wrap; overflow-wrap: break-word; word-break: normal;
}
.rc-hl-ingredient { color: var(--rc-ingredient); }
.rc-hl-cookware { color: var(--rc-cookware); }
.rc-hl-timer { color: var(--rc-timer); }
.rc-hl-punct, .rc-hl-comment { color: var(--rc-muted-fg); }
/* Markup problems (src/formats/cooklang/issues.ts): a quiet dotted underline, and with the caret in
   one, a muted line under the field with what it is and Fix. */
.rc-hl-field { flex: 1; min-width: 0; }
.rc-hl-problem { text-decoration: underline dotted var(--rc-muted-fg); text-decoration-thickness: 1px; text-underline-offset: 3px; }
.rc-problem { display: flex; flex-wrap: wrap; align-items: center; gap: 2px 6px; margin-top: 4px; font-size: var(--rc-text-xs); color: var(--rc-muted-fg); }
.rc-problem[hidden] { display: none; }
.rc-problem-text { overflow-wrap: anywhere; }
.rc-problem-actions { display: inline-flex; gap: 2px; white-space: nowrap; }
.rc-problem .rc-btn { color: var(--rc-fg); }
/* Edit: the file's problems by kind, under the steps, closed until opened. */
.rc-problems { margin-top: 12px; font-size: var(--rc-text-xs); color: var(--rc-muted-fg); }
.rc-problems summary { cursor: pointer; width: max-content; }
.rc-problems ul { list-style: none; margin: 6px 0 0; padding: 0; display: grid; grid-template-columns: minmax(0, max-content) max-content max-content; gap: 2px 12px; align-items: center; }
.rc-problems-row { display: contents; }
.rc-problems-n { font-variant-numeric: tabular-nums; }
.rc-problems .rc-btn { color: var(--rc-fg); justify-self: start; }
/* Recipe view: one muted line under the steps when the file has problems. */
.rc-text-btn { border: 0; padding: 0; background: none; font: inherit; color: inherit; cursor: pointer; text-decoration: underline; text-underline-offset: 2px; }
.rc-text-btn:hover { color: var(--rc-fg); }
/* Its completions: Orca's popover list, below the name being typed. */
.rc-complete {
  position: fixed; z-index: 40; min-width: 12rem; max-width: min(22rem, calc(100vw - 8px)); max-height: 15rem; overflow-y: auto; padding: 4px;
  background: var(--rc-popover); color: var(--rc-popover-fg);
  border: 1px solid var(--rc-border); border-radius: var(--rc-radius-md); box-shadow: var(--rc-shadow-md);
  font-family: var(--rc-font-sans); font-size: var(--rc-text-sm);
}
.rc-complete[hidden] { display: none; }
.rc-complete-item { display: flex; align-items: baseline; justify-content: space-between; gap: 16px; padding: 6px 8px; border-radius: var(--rc-radius-sm); cursor: pointer; white-space: nowrap; }
.rc-complete-item:hover { background: var(--rc-ghost-hover); }
.rc-complete-item[aria-selected="true"] { background: var(--rc-accent); color: var(--rc-accent-fg); }
.rc-complete-name { overflow: hidden; text-overflow: ellipsis; }
.rc-complete-detail { flex: none; font-size: var(--rc-text-xs); color: var(--rc-muted-fg); }
.rc-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
.rc-note-edit { display: flex; gap: 6px; align-items: flex-start; margin-bottom: 6px; }
.rc-note-edit textarea { flex: 1; }
.rc-section-add { margin-top: 16px; align-items: center; }
.rc-section-add .rc-field { flex: 1; }
.rc-add-inline.rc-section-add .rc-btn { margin-top: 0; }

/* ------------------------------------------------------------ timers and Cook mode */

/* Timers: a strip that stays at the top while you cook. */
.ck-timers {
  position: sticky; top: 0; z-index: 5; display: flex; flex-wrap: wrap; gap: 6px; max-width: 860px; margin: 0 0 12px;
  padding: 6px; background: var(--rc-card); border: 1px solid var(--rc-border); border-radius: var(--rc-radius-lg); box-shadow: var(--rc-shadow-sm);
}
.ck-timer { display: flex; align-items: center; gap: 6px; height: var(--rc-h-sm); padding: 0 4px 0 10px; border-radius: var(--rc-radius-md); background: var(--rc-muted); font-size: var(--rc-text-xs); max-width: 100%; }
.ck-timer-label { max-width: 220px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--rc-muted-fg); }
.ck-clock { font-family: var(--rc-font-mono); font-variant-numeric: tabular-nums; font-weight: 600; font-size: var(--rc-text-sm); min-width: 3.5em; text-align: right; }
.ck-timer.paused .ck-clock { opacity: 0.6; }
.ck-timer.done { background: var(--rc-primary); color: var(--rc-primary-fg); animation: ck-pulse 1s ease-in-out infinite alternate; }
.ck-timer.done .ck-timer-label { color: inherit; }
.ck-timer.done .rc-btn.ghost { color: inherit; }
@keyframes ck-pulse { from { opacity: 1; } to { opacity: 0.7; } }
@media (prefers-reduced-motion: reduce) { .ck-timer.done { animation: none; } }

.ck-head { padding: 18px 20px 14px; border-bottom: 1px solid var(--rc-border); }
.ck-head .rc-title { font-size: 1.125rem; }
.ck-progress { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 14px; }
.ck-dot {
  min-width: 1.75rem; height: 1.75rem; padding: 0 6px; border-radius: var(--rc-radius-full); cursor: pointer;
  font-size: var(--rc-text-xs); font-weight: 600; font-variant-numeric: tabular-nums;
  border: 1px solid var(--rc-border); background: var(--rc-bg); color: var(--rc-fg); box-shadow: var(--rc-shadow-xs);
}
html.dark .ck-dot { border-color: var(--rc-input); background: var(--rc-field-bg); }
.ck-dot:hover { background: var(--rc-accent); color: var(--rc-accent-fg); }
.ck-dot.past, html.dark .ck-dot.past { background: var(--rc-muted); color: var(--rc-muted-fg); border-color: transparent; box-shadow: none; }
.ck-dot.current, html.dark .ck-dot.current { background: var(--rc-primary); color: var(--rc-primary-fg); border-color: transparent; }
.ck-panel { padding: 20px; }
.ck-panel h2 { margin-bottom: 4px; }
.ck-lede { margin: 0 0 16px; color: var(--rc-muted-fg); }
.ck-ready { display: grid; grid-template-columns: minmax(0, 2fr) minmax(0, 1fr); gap: 8px 24px; }
.ck-ready h3:first-child { margin-top: 0; }
.ck-split { display: grid; grid-template-columns: minmax(0, 3fr) minmax(200px, 2fr); gap: 24px; align-items: start; }
@media (max-width: 620px) { .ck-split, .ck-ready { grid-template-columns: 1fr; } .ck-panel { padding: 16px; } }
.ck-kicker { margin: 0 0 8px; font-size: var(--rc-text-xs); font-weight: 600; text-transform: uppercase; letter-spacing: 0.06em; color: var(--rc-muted-fg); }
.ck-text { margin: 0; font-size: calc(1.375rem * var(--rc-cook-scale)); line-height: 1.55; white-space: pre-line; overflow-wrap: anywhere; }
.ck-uses { border-left: 1px solid var(--rc-border); padding-left: 20px; font-size: calc(var(--rc-text-sm) * var(--rc-cook-scale)); }
.ck-uses h3 { margin-top: 0; }
@media (max-width: 620px) { .ck-uses { border-left: 0; padding-left: 0; border-top: 1px solid var(--rc-border); padding-top: 12px; } }
/* A duration in a step, in the Recipe view and Cook mode: Orca's pill in the timer colour; a press starts a timer.
   The 12% and 22% fills are CHIP_TINT and CHIP_HOVER_TINT in src/highlights.ts, which fits the timer to both. */
.rc-timer-chip {
  font: inherit; font-weight: 600; white-space: nowrap; cursor: pointer; padding: 0 0.45em; margin: 0 1px; border-radius: var(--rc-radius-full);
  border: 1px solid color-mix(in srgb, var(--rc-timer) 45%, transparent);
  background: color-mix(in srgb, var(--rc-timer) 12%, transparent); color: var(--rc-timer);
  transition: background-color 0.15s, border-color 0.15s;
}
.rc-timer-chip:hover { background: color-mix(in srgb, var(--rc-timer) 22%, transparent); }
.rc-timer-chip:focus-visible { border-color: var(--rc-ring); }
.rc-timer-icon { display: inline-block; width: 0.9em; height: 0.9em; margin-right: 0.25em; vertical-align: -0.1em; }
.rc-timer-icon svg { display: block; width: 100%; height: 100%; }
li.done .rc-timer-chip { color: inherit; background: transparent; border-color: color-mix(in srgb, currentColor 30%, transparent); }
.ck-foot { display: flex; align-items: center; gap: 10px; padding: 14px 20px; border-top: 1px solid var(--rc-border); }
.ck-keys { flex: 1; text-align: center; font-size: var(--rc-text-2xs); color: var(--rc-muted-fg); }
@media (max-width: 480px) { .ck-keys { display: none; } .ck-foot { justify-content: space-between; } }
.ck-done .rc-notes { padding: 16px 0 0; border-top: 0; }
`
