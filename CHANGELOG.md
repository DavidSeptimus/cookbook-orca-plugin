# Changelog

## 1.1.2 (2026-12-29)

- New icon: an orca curled into a C, with a fork for its tail. Tabs and the New recipe menu use a
  simpler drawing of it that stays readable at 12 to 16 px.

## 1.1.1 (2026-12-04)

- Printing loads its fonts from the plugin's files instead of embedding them in code. A page
  saved with Save printable page still has EB Garamond inside it.

## 1.1.0 (2026-12-04)

- Cooklang reads as cooklang-rs does, and as authors meant (from a survey of 1,301 real
  recipes): a braced name runs to its `{` (`@butter, melted{1%Tbsp}`), and a slash is part of a
  name unless it starts `./` or `../`. `55 to ~{65%minutes}` is one 55–65 minute timer, timer
  markup without its `~` is a timer, and a range, note or `+` in an amount's unit reads as such. `@salt(to taste)` is the ingredient's
  note, and cookware takes notes too. `total time` is the total time, `{350%°F}` reads 350°F, and
  HTML entities show as characters. The file is never changed.
- A container's size never scales: `1 can (15 oz)` at 2× is `2 cans (15 oz)`.
- Markup problems: Edit underlines markup the card had to guess at and says what it is; where the
  rewrite is certain, **Fix** and **Fix all** change it, only when you click them. The Recipe view
  counts them in one quiet line, the Source view marks them, and the Recipes panel lists the
  recipes that have them. [docs/inspections](https://github.com/DavidSeptimus/cookbook-orca-plugin/blob/develop/docs/inspections/README.md)
  has a page for each kind.
- Links between recipes: `@./sauces/hollandaise{150%g}` shows as a link that opens that recipe,
  from the card and Cook mode, and its amount scales. In Edit, `@./` offers the workspace's
  recipes, and renaming a reference keeps the link. The Recipes panel says "Used in 3 recipes".
- One undo history in Edit: Cmd+Z takes back a field's typing, then the card's edits, a Fix, a
  rating, and changes made outside while the recipe is open, and puts the cursor back where the
  change was. A tab keeps its history when you switch away and back.
- Fixed: in Edit, a click or Tab out of a field you've typed in was lost; it now lands where it
  was going, and a button is pressed. A Fix now applies at once, and Fix all is no longer undone
  by the field it was pressed from.

## 1.0.0 (2026-12-03)

- First release. Opens Cooklang (`.cook`), schema.org Recipe JSON (`.recipe.json`) and Paprika
  exports (`.paprikarecipe`, `.paprikarecipes`) as a recipe card in Orca's editor.
- Scale from ¼× to 4× or by servings, with cooking sense: pinches stay pinches, eggs go in halves,
  spoons and cups pick the handiest measure.
- Units: as written, US or Metric, with baking staples in grams, and Measures for US, UK,
  Australian and New Zealand cups and pints.
- Tick-off boxes, timer buttons in the steps, a favorite heart and a five-star rating saved in the
  file.
- The card in Orca's style or as a cookbook page, in the theme's colours. Each tab remembers its
  own view.
- Cook mode: one step at a time, several timers at once, with an alarm and a desktop
  notification when one runs out.
- Edit mode for Cooklang and JSON, written back to the file with everything else kept as it was,
  with coloured markup and completions in Cooklang steps. Unsaved edits merge with changes an
  agent writes to the file. New recipe starts an empty Cooklang recipe.
- Paprika recipes are read-only, and an archive can be searched and filtered by category. Save
  as… and Convert make a Cooklang or JSON copy; Save all as… writes an archive as a zip.
- Print, or save a printable page.
- The Recipes panel lists and searches every recipe in the focused workspace, a plain folder or a
  Git worktree, with a category filter, a Favorites switch and an order by rating.
- Cooklang highlighting in the Source view.
- The recipe card chat skill shows a recipe as the same card in Orca's chat.
- Settings for Default units, Default style, Measures when a recipe doesn't say, and Cook mode
  text size, beside the timer settings. A tab you've opened comes back as you left it.
