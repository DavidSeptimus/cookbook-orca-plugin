---
name: recipe-card
description: Show a recipe as an inline recipe card in Orca chat instead of plain Markdown, with scaling, US and metric units, timers and a cookbook style. Use whenever you show a full recipe in an Orca chat, or show one again after changing it (from a recipe app, the web, or one you wrote). Part of the Cookbook for Orca plugin.
---

# Recipe cards in Orca chat

A full recipe shown in chat goes in a card, so every recipe looks the same. The card only
displays the recipe: keep storing recipes wherever they already live (a recipe app such as
Paprika, files, notes) and save changes there as usual, then show the result as a card.

The card renders only in Orca's chat: `render.py` writes it to the folder in
`$ORCA_CHAT_SCRATCH_DIR`, which Orca sets for its chat sessions, and the reply shows it with an
`::orca-visual` line. Anywhere else (another app, a terminal, Orca without that variable) show the
recipe as Markdown instead; see step 3.

This skill ships with the Cookbook for Orca plugin, which reads recipes the same way; its
README says how to install the skill.

## When to use it

- Showing a full recipe: one you found, adapted, wrote, or read from a recipe app or file.
- After changing a recipe, show the updated card so the user sees the whole result.
- Not for a single changed ingredient, a list of recipe names, or a quick answer. Keep those as text.

## How

1. Put the recipe in a JSON file in your scratchpad with these fields (Paprika's export names them
   the same way): `name` (required), `description`, `servings`, `prep_time`, `cook_time`,
   `total_time`, `difficulty`, `source`, `source_url`, `ingredients`, `directions`, `notes`. A recipe
   from a tool that already uses these names, such as a Paprika export or a Paprika MCP server,
   can be passed as it is (camelCase names like `prepTime` and `sourceUrl` work too, and so does an
   object with the recipe under `recipe`).
   - `ingredients` and `directions` are newline-separated text, one ingredient or step a line. A short
     line in ALL CAPS or ending in `:` starts a group (`RED PEPPER MAYO (optional)`, `For the sauce:`).
   - In `directions`, each non-empty line is one numbered step.
   - In `notes`, blank lines separate paragraphs.
   - Optional: `tags` (or `categories` as names, as Paprika has them; bare UIDs are skipped) and `author`. The
     Cookbook style shows the first tag above the title and "From {source}, by {author}".
   - Optional: `locale` (such as `en-GB`, `en-AU`) says whose cups, tablespoons and pints the recipe
     uses. Without it the card goes by the source site (`.uk`, `.au`, `.nz`, and well-known sites on
     `.com` such as BBC Good Food and Delia Online for the UK and RecipeTin Eats for Australia) and
     otherwise assumes US. Set it when you know better: an Australian, British or New Zealand cook
     on a `.com` site the card doesn't know reads as US.
2. Render it with `render.py` from this skill's folder (the folder this SKILL.md is in; the script
   finds `template.html` and `fonts/` next to itself, wherever the folder is):
   `python3 -I <skill folder>/render.py <recipe.json> [--photo <image file>] [--view style=card|book,scale=2,units=orig|us|metric]`
   It writes a new file to `$ORCA_CHAT_SCRATCH_DIR` and prints the file name.
   `--photo` is optional and takes a local image (download it first if needed); on macOS the script
   shrinks it to fit with `sips`. Elsewhere a PNG, JPEG or GIF goes in as it is when it's under
   200 KB, and a larger one is left out (the script says so).
   The card can't load images from the web. The script embeds the EB Garamond fonts (`fonts/`, SIL OFL)
   and the photo as `data:` URLs and keeps the file under about 450 KB: it shrinks the photo first,
   then drops the fonts (the Cookbook style falls back to the system serif), then the photo.
   `--view` is optional and sets how the card opens (style, a scale from the dropdown such as `1/3` or `2.5`,
   units); the reader can still change all three. Without it the card opens at 1×, in
   the last style and units used (as written at first).
3. Put this on its own line in the reply, outside any code block, using the printed name:
   `::orca-visual{file="<printed name>" title="<recipe name>"}`
   At most 8 per reply.

If the script exits with code 2 (`ORCA_CHAT_SCRATCH_DIR` unset or not writable) or fails,
show the recipe as Markdown instead: a title, a line of yield and times, an ingredient list
(with group headings), numbered steps, and notes.

Don't edit `template.html` for one recipe. Change it only when the user wants every card to
look different, and never between `// BEGIN LOGIC` and `// END LOGIC`: that block is generated
from the Cookbook for Orca plugin's source (see Tests).

## What the card does

Title, description, source link, yield, prep, cook and total time, and difficulty; ingredients
in groups; numbered steps; notes. A Scale dropdown (¼× to 4×) scales the
leading amount of each ingredient line (read the way the Cookbook for Orca plugin reads a free-text ingredient line),
counts in its note (`about 1 lemon` becomes `about 2 lemons`), and the yield. A Units dropdown (As
written / US / Metric) converts amounts, temperatures and pan sizes everywhere in the card (a bare
`oz` of a liquid is read as fl oz). The rules
are the plugin's, and everything is display-only:

- Rounding stays close: metric within 2.5% (to 5, 2.5, 2 or 1), kitchen measures within 5%. Grams and ml
  past 1000 become kg and L, and decimal commas (`1,5 kg`) are kept. US volumes pick the simplest close
  measure (`2 tbsp` at 2× is `¼ cup`, `250 ml` is `1 cup + 1 tbsp`, `scant ¼ tsp`, `pinch`), and US mass
  gives `1 lb 2 oz`. Teaspoons and tablespoons stay as they are in Metric.
- Units are read in any case (`T` and `t` stay tablespoon and teaspoon). A line with two measures
  (`1 cup (240 ml)`, `200g/7oz`) shows the one that fits the view. Cans and packages scale their size
  (`2 cans (29 oz)`). A pinch, dash or smidgen never shrinks below one, an amount `to taste` stays as
  written, and eggs and other counts go in halves, never to nothing, with the exact amount in a
  tooltip. A yield that counts people scales in whole people.
- Oven temperatures round the way ovens are set (350°F is 180°C). A gas mark or `moderate oven` gets
  its temperature in brackets. `9x13-inch pan`, `2-inch pieces` and `1/4 inch thick` convert.
- Regions: a UK, Australian or NZ recipe's cups, tablespoons and pints are read at their own size. When a
  line uses those measures and the card has converted or scaled it, a Measures note under the
  ingredients says whose measures it read and why.
- In Metric, cups of flour, sugar, butter and other dry staples also show grams, from King Arthur
  Baking's ingredient weight chart (`110 g (1 cup) cornflour`), unless the author gave a weight
  (`1 cup (200 g) sugar`). The note under the ingredients names exactly the ingredients shown in
  estimated grams and credits the chart; with none, it only says Metric keeps spoons and shows cups in ml.
- At 3× and above, a note warns that salt, leavening and spices may not need the full amount.
- The Units choice is remembered in the reader's browser (never guessed from the system locale), and
  `--view units=` still wins.
- The Units dropdown only appears when something would convert (spoons alone don't count).

Number ranges in steps and notes get an en dash (30–35 minutes), using the
Cookbook for Orca plugin's rule: dates, scores, seasons, clock times and text in backticks keep their hyphens.

Durations in steps (10 minutes, 3-4 minutes, an hour, a 30-minute rest) are timer buttons: press to
start a countdown, press again to stop. When one ends the card chimes and the button and page title
show ⏰. A Style switch (Card | Cookbook) changes the whole card to a cookbook page: EB Garamond,
small-caps headings, hanging step numbers, italic notes, and a two-line initial on the first step
(dropped, or raised on a one-line step; skipped, keeping "1.", when the step starts with a timer,
digit, quote, punctuation, a lower-case word or `I,`, and in browsers without CSS `initial-letter`).

Colours follow Orca's theme. The Cookbook page is the theme's background with a trace of its primary,
its foreground, muted text and border, with the primary as accent; with a grey primary (Orca's default
themes) the accent is the ink, so the page adds no colour of its own: headings, step numbers, the
initial and the ornament keep their weight and small caps, each section heading gets a short rule,
and the Cookbook's timer chips are tinted from the ink. Timer chips in the Card style take a hue from the
theme's coloured tokens (never `--destructive` or `--chart-*`), else a fixed green. A script fits the
lightness of the accent, soft text and timer colour for WCAG AA (chips at rest and hovered) and refits
when the theme changes. In a plain browser, with no Orca theme to read, the Cookbook page falls back to
neutral greys that match Orca's default light and dark themes (paper `#f7f7f7` / `#0f0f0f`, ink
`#0a0a0a` / `#f0f0f0`, soft text `#696969` / `#acacac`, rules `#e5e5e5` / `#202020`), the accent
again the ink, and Card timer chips keep the fixed green.

A photo wider than 600px runs across the top; a smaller one (such as Paprika's 280px thumbnail)
sits beside the title (centred above it in the Cookbook style). When a recipe tool gives a photo
URL (a Paprika MCP server's recipe has `photoUrl`, for example), download it to your scratchpad and
pass the file with `--photo`. Ingredients and steps can be ticked off while cooking. Controls use Orca's own select,
tabs and checkbox styles. The card follows Orca's light or dark theme as it changes (it reads Orca's
`color-scheme`), and in a plain browser it follows the system setting.

## Tests

The card's logic (amounts, units, regions, yields, timers, colours, the drop cap: the
`// BEGIN LOGIC` ... `// END LOGIC` block in `template.html`) is generated from the Cookbook for
Orca plugin's `src/card.ts` and the modules it imports, so the card and the plugin read a recipe the
same way. To change it, change the plugin's `src/` and run `node scripts/make-card-logic.mjs` in the
plugin repository; its tests fail while the block is stale.

The tests run from the plugin repository, where this folder is `skills/recipe-card/`:

- `node --test skills/recipe-card/tests/` runs the card's logic in Node, against the plugin's own
  golden tables and theme tokens (`test/units/`, `test/ui-themes.ts`), including the check that
  every scaled amount is within 5% of the exact value. `orca plugin test .` runs them too.
- `python3 -I -m unittest discover -s skills/recipe-card/tests` runs `render.py` (it renders into
  temporary folders, never into `ORCA_CHAT_SCRATCH_DIR`). This one also works from a copy of the
  skill folder on its own.
