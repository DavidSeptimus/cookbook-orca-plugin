# Changelog

## Unreleased

- In Edit, a click from a field you've typed in lands where you clicked: in another field the
  cursor goes there, and a button is pressed. Both used to lose the click, leaving no field
  focused. Tab from such a field moves on to the next one, and Servings in the Recipe view does
  the same.
- One undo history in Edit: Cmd+Z in a field takes back its typing step by step, then carries on
  through the card's edits, and the cursor goes back to where the change was, switching fields when
  it has to. A Fix, Fix all, a rating and a favorite are one step each. A change made outside while
  the card is open (another tab, git, an agent) is a step too, instead of clearing the history, and
  a tab keeps its history when you switch away and back.
- Links between recipes: a Cooklang recipe reference (`@./sauces/Hollandaise{150%g}`) shows as
  a link in the card and Cook mode that opens that recipe; its amount scales like any
  ingredient's. A reference that leads nowhere is plain text, with a title saying why. In Edit,
  `@./` and `@../` offer the workspace's recipes, with their titles, as paths from this recipe.
  The Recipes panel says how many recipes link to each one ("Used in 3 recipes"). In Edit, a
  reference's name field holds its path and completes it the same way, and renaming it keeps the
  link (a bare name keeps the folder); a plain ingredient renamed to `./…` becomes a reference.
- Cooklang's common mistakes read as their authors meant (from a survey of 1,301 real recipes):
  names with punctuation keep their amounts (`@butter, melted{1%Tbsp}`), a slash is part of a
  name unless it starts `./` or `../`, `55 to ~{65%minutes}` is one 55–65 minute timer, timer
  markup without `~` is a timer, `{350%°F}` reads 350°F, a note, range or `+` in an amount's unit
  reads as such, container sizes (`{15%oz%can}`) scale by the can, `total time` is the total
  time, and HTML entities show as characters. The file is never changed.
- A container's size never scales: `1 can (15 oz)` at 2× is `2 cans (15 oz)` (in Metric
  `2 cans (425 g)`), for cans, jars, tubs, packages, packets, bottles, boxes, bags, cartons,
  pouches and the like. `container`, `pouch` and `pkg` take plurals.
- A note right after a one-word name, `@salt(to taste)`, is the ingredient's note, and cookware
  takes notes (`#pan(large)`, `#pan{}(s)`), as cooklang-rs reads them. A space before the
  parenthesis, a second unbraced word or a timer still leaves it as text.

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
