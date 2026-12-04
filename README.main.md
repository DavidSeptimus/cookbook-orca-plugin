# Cookbook for Orca

Opens recipe files in Orca's editor as a recipe card: scale it, convert it between US and metric,
tick things off, cook from it one step at a time with kitchen timers, print it, and edit it in
place. A **Recipes** panel lists and searches every recipe in the workspace, and a chat skill lets
an Orca agent show any recipe as the same card.

![A recipe as a card in Orca's light theme, beside the same recipe as a cookbook page in the dark theme](screenshots/cover.webp)

## Install

```sh
orca plugin install DavidSeptimus/cookbook-orca-plugin
```

Orca asks you to approve the plugin first (see [What it asks Orca for](#what-it-asks-orca-for)).
`orca plugin uninstall davidseptimus.cookbook` removes it.

## Formats

| Format | Files | Edit in the card |
| --- | --- | --- |
| [Cooklang](https://cooklang.org/docs/spec/) | `.cook` | Yes |
| [schema.org Recipe](https://schema.org/Recipe) JSON-LD | `.recipe.json` | Yes |
| [Paprika](https://www.paprikaapp.com/) export | `.paprikarecipe`, `.paprikarecipes` | No: save a copy as Cooklang or JSON |

Edits change only what you edited: comments, key order, spacing, line endings and fields the card
doesn't show stay as they were. `.cook` files and `.menu` meal plans also get Cooklang highlighting
in Orca's Source view.

## The recipe card

![The Recipes panel beside a Cooklang recipe as a card, its hollandaise a link to another recipe](screenshots/card.png)

Three modes sit in the top right: **Recipe**, **Cook** and, for Cooklang and JSON, **Edit**.
Orca's **Source** view shows the file itself.

- **Scale** from ¼× to 4×, or type how many you're cooking for in **Servings**. Pinches stay
  pinches, eggs go in halves, and spoons and cups pick the handiest measure.
- **Units**: as written, US or Metric. Metric shows cups of flour, sugar, butter and other baking
  staples as estimated grams with the cups beside them. **Measures** picks whose cups and pints
  the recipe means (US, UK, Australian, New Zealand), from the recipe's locale or source site, else
  from your settings.
- Tick off ingredients, cookware and steps while you cook. Durations in the steps are timer
  buttons.
- A heart marks a favorite and five stars rate the recipe; both are saved in the file.
- **Card | Cookbook** switches between Orca's card and a page set like a printed cookbook, in your
  theme's colours.

Scale, Units, ticks and the style never change the file. Each tab remembers its own view.

![A muffin recipe at 2× in metric units](screenshots/metric.png)

## Cook mode

![Cook mode showing step 3 of 5 with a timer running](screenshots/cook.png)

One step at a time in large type, with the ingredients it uses beside it, scaled and converted.
Several timers can run at once. A finished timer flashes, puts ⏰ in the tab title, rings an alarm
and shows a desktop notification, also while Orca is in the background. Back and Next, or the ←
and → keys, move between steps. Timers live in the open tab: closing it stops them.

## Edit mode

![Edit mode for a Cooklang recipe, with a markup problem underlined and its Fix](screenshots/edit.png)

Change the title, description, times, tags, source, ingredients, steps, sections and notes. In a
Cooklang step the markup is coloured as you type, and `@`, `#` and `%` offer ingredients, cookware
and units from this recipe and the rest of the workspace. Markup the card had to guess at, such as
`@butter (optional){1%tbsp}` for `@?butter{1%tbsp}`, gets a dotted underline and, where the rewrite
is certain, a **Fix**; nothing changes until you click it, and the Recipe view counts them in one
quiet line. [Markup problems](https://github.com/DavidSeptimus/cookbook-orca-plugin/blob/develop/docs/inspections/README.md)
describes each kind. Press Cmd+S (Ctrl+S) to save; Orca's
auto save works too. If an agent or another editor changes the file while you have unsaved edits,
the two are merged.

Cmd+Z (Ctrl+Z) undoes, in a field and out of one: first what you've typed in the field, then the
card's edits, a Fix, a rating, and changes made outside the card while it's open; Shift+Cmd+Z or
Ctrl+Y redoes. The cursor goes back to where the change was. Each tab keeps its own history while
you switch between tabs.

**New recipe** in the tab bar's **+** menu, or in the Recipes panel, starts an empty Cooklang
recipe in Edit mode.

## Links between recipes

A Cooklang ingredient whose name starts with `./` or `../` is another recipe:
`@./sauces/Hollandaise{150%g}` names `sauces/Hollandaise.cook` beside this recipe. The card and
Cook mode show it as **Hollandaise**, underlined; click it (or press Enter on it) to open that
recipe. Its amount scales and converts like any ingredient's; the recipe it opens isn't scaled. A
link that leads nowhere, such as a misspelt path, shows as plain text, and the pointer over it says
why. In Edit, typing `@./` or `@../` offers the workspace's recipes, with their titles, as paths
from this recipe's folder.

Orca doesn't tell the card which file it shows, so the Recipes panel's worker finds it by its text
among the workspace's recipes. A recipe that isn't saved in the workspace can't follow its links
yet. In the Recipes panel, a recipe other recipes link to says "Used in 3 recipes".

## Paprika exports and Convert

![A Paprika archive searched for chickpeas](screenshots/paprika.png)

A `.paprikarecipe` opens as one recipe, with its photo. A `.paprikarecipes` archive lists its
recipes, with a search box and a category filter on longer ones. Search forgives typos, plurals and
US/UK names (`garbanzo` finds chickpeas, `plain flour` finds all-purpose flour).

Paprika recipes are read-only here. **Save as…** writes a copy as Cooklang, schema.org JSON or
the photo through Orca's save dialog, and **Save all as…** writes a whole archive as a zip.
**Convert to Cooklang** and **Convert to JSON** write the copy into the workspace, beside the
Paprika file, and open it ready to edit. Nothing is overwritten, and a notice lists anything that
didn't carry over.

## Printing

**Print…** opens the system print dialog with the recipe set as a cookbook page for paper, in the
scale and units on screen; its PDF menu saves a PDF. If the dialog doesn't open, a notice offers
**Save printable page…**, which saves the page as HTML to print from a browser.

## The Recipes panel

The book icon in the right sidebar opens **Recipes**: every recipe file in the focused workspace's
folder, each Paprika archive's recipes included, with search, a category filter, a Favorites
switch and an order by rating. Press a recipe to open it. The panel follows file changes as they
happen; **Re-index** reads the folder again. Under the list, "N recipes have markup problems" (closed
until you open it) names the Cooklang recipes with markup to tidy, and opens each in Edit. It skips hidden folders, `node_modules` and build
output, and works on folders on this computer only.

![A cookbook page in the dark theme](screenshots/cookbook.png)

## Settings

Under the plugin in Orca's Settings:

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="screenshots/settings-dark.png">
  <img src="screenshots/settings-light.png" width="860" alt="The plugin's settings in Orca's Settings: Default units, Default style, Measures when a recipe doesn't say, Cook mode text size, and the three timer settings">
</picture>

- **Default units** (Last used): the Units a recipe you haven't opened starts in: Last used, As
  written, US or Metric. Last used is your last choice in any tab.
- **Default style** (Last used): Card or Cookbook for a recipe you haven't opened, or Last used.
- **Measures when a recipe doesn't say** (US): whose cups, tablespoons and pints to read in a
  recipe with no locale and no known source site: US, UK, Australian or New Zealand. The note
  under the ingredients says when the measures come from this setting.
- **Cook mode text size** (Normal): Normal, Large or Extra large, for reading a step from across
  the kitchen. It changes open tabs at once.

A tab you've opened comes back as you left it. Changing Default units or Default style to a fixed
value also moves the tabs where you never picked Units or Card | Cookbook, open ones included;
Last used moves none. These settings apply to the editor; the `recipe-card` chat skill can't read
them.

- **Timer sound** (on): ring an alarm in the recipe tab when a timer runs out. A click or key
  press in the tab stops it.
- **Timer ring length** (30 seconds): 5, 15 or 30 seconds, or 1 minute.
- **Timer notification** (on): a desktop notification when a timer runs out.

## What it asks Orca for

The plugin runs code of its own, so Orca asks you to approve it once, with this text:

- *Runs its own code in a separate Node.js process on the Orca host, with your user account's
  access to that machine.* The Recipes panel's worker reads the workspace folder to find recipes,
  and writes the files that **New recipe** and **Convert** create. Edit mode's completions read
  the ingredient and cookware names from the panel's index. Nothing else is written, and nothing
  is fetched from the network.
- **workspace:read**, *Read your projects and workspaces…*: to know which workspace is focused,
  where its folder is, and when that changes.
- **workspace:write**, *Open and rename your workspaces…, open their files in Orca…*: only to open
  a recipe in a tab (from the panel, after New recipe and after Convert). Orca grants it as one
  capability; the plugin calls nothing else it covers.
- **notifications:show**, *Show desktop notifications labeled with the plugin name*: the timer
  notification.
- **settings:own**, *Read and change the plugin's own settings*: the seven settings above. The
  plugin only reads them.

## Recipe cards in chat

The plugin comes with an agent skill, `recipe-card`, that shows a recipe in Orca's chat as the same
card, with Scale, Units, tick-off boxes, timers and the Cookbook style. It renders only in Orca chat
and needs `python3`.

Orca doesn't install a plugin's skills yet, so copy the folder into your agent's skills folder. On
macOS the installed plugin is under Orca's application support folder:

```sh
plugin="$HOME/Library/Application Support/orca/plugins/davidseptimus.cookbook"
cp -R "$plugin/$(cat "$plugin/current")/skills/recipe-card" ~/.claude/skills/recipe-card
```

Use your agent's skills folder in place of `~/.claude/skills`: `~/.agents/skills` for agents that
share one, or `<bot home>/skills` for an Orca bot. Then start a new chat and ask for a recipe. Copy
it again after updating the plugin. [SKILL.md](skills/recipe-card/SKILL.md) is what the agent reads.

## License

MIT, see [LICENSE](LICENSE). The bundled EB Garamond font is under the SIL Open Font License, and
the Cooklang grammar adapts rules and tests from the Cooklang project (MIT); both are credited in
[THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md). Changes are listed in
[CHANGELOG.md](CHANGELOG.md).
