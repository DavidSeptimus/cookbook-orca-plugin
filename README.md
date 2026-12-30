# Cookbook for Orca: development

This branch, `develop`, is where the plugin is worked on. What it does, for people who use it, is
in [README.main.md](README.main.md), which becomes the README of each release.
[docs/reference.md](docs/reference.md) has the detailed behaviour and the reasons for it: every
format's rules, scaling and units, printing, saving, highlighting and the Recipes panel's indexing.
[docs/units.md](docs/units.md) is the background to scaling and units: the measures and standards
the card uses, how it decides a recipe's region, its rounding, and how other recipe tools do it.
[docs/inspections](docs/inspections/README.md) has a page for each Cooklang markup problem the
plugin flags, with examples and its quick fix; `test/inspections-docs.test.ts` runs the examples.

`main` holds only releases: each commit there has just the files the plugin ships, because Orca's
plugin directory reads every file at a release tag. `npm run release` writes it (see
[Publishing](#publishing)); never commit to `main` by hand.

## Run it in Orca

```sh
orca plugin dev watch . --check     # loads this folder as local.cookbook; approve the access it lists the first time
orca plugin open local.cookbook --panel recipes
orca plugin logs local.cookbook
```

There is no build step and no runtime dependency: Orca transpiles the TypeScript when it loads
it. `tsconfig.json` only type-checks (`noEmit`); `.js` files next to the sources are ignored and
never committed. `orca plugin types .` writes `.orca/types` if it's missing (`dev watch` does too).
Orca keys a dev plugin by its id, so only one folder can be loaded as `local.cookbook` at a time:
`orca plugin dev unload <folder>` the other first.

## Test

```sh
npm install                         # once: vscode-textmate and vscode-oniguruma, for the grammar tests
orca plugin test .                  # format round trips, editor sync (mockEditorHost), panel and worker, grammar, the skill's Node tests
orca plugin check .                 # each editor's files and imports, and the Recipes panel rendered (library/panel.check.ts)
orca plugin validate .
npx -p typescript tsc -p .          # type-check; Orca's transpile doesn't
python3 -I -m unittest discover -s skills/recipe-card/tests   # the skill's render.py
```

- The panel's tests (`test/library-*.test.ts*`) and Convert's (`test/convert-workspace.test.ts`,
  the card's side against the real worker) index temporary folders. The worker's tests deliver
  file-watcher events themselves (`fileWatcher` in `library/worker.ts`), since macOS can deliver
  real ones many seconds late on a busy machine.
- `library/panel.check.ts` renders the panel over `samples/`, over `assets/` (no recipes) and with
  no workspace.
- `test/grammar.test.ts` tokenizes `test/grammar/` with vscode-textmate, as the Source view does,
  and checks the scopes under each `-- ^^^ scope` line (Sublime's syntax-test format).
  `upstream-*.cook` are the Cooklang project's CookSublime tests with our scope names; a
  `-- Adapted:` line says where ours differ and why. `test/themes/` and `test/orca-colors.ts` hold
  the token rules of the themes whose colours it checks.
- `test/units-tables.test.ts` renders the unit test lines (ingredient lines, amounts, step
  sentences, yields) against golden files in `test/units/`; `UPDATE_UNIT_TABLES=1 orca plugin test .`
  rewrites them. [docs/units.md](docs/units.md) explains the rules they check.

## The recipe card skill

`skills/recipe-card/` is the chat skill. The logic block of its `template.html` (between
`// BEGIN LOGIC` and `// END LOGIC`) is generated from `src/card.ts` and the modules it imports, so
a fix to how recipes are read goes into `src/` once and reaches the editor and the chat card
together. After changing anything in `src/` that it uses, regenerate it and commit the result:

```sh
node scripts/make-card-logic.mjs           # bundles src/card.ts with esbuild (fetched by npx, never shipped)
node scripts/make-card-logic.mjs --check   # exit 1 if the committed block differs from a fresh build
```

`orca plugin test` fails while the block is stale or edited by hand
(`test/recipe-card-skill.test.ts` compares the hashes in its header). The rest of `template.html`
and `render.py` are the skill's own. To try the skill in a chat while working on it, link the
folder into an agent's skills folder: `ln -s "$PWD/skills/recipe-card" ~/.claude/skills/recipe-card`.

## Samples and benchmarks

`samples/` has a recipe in each format, and `recipe-box.paprikarecipes`, a fifteen-recipe archive
that shows the search box and category filter (try `chikpeas`, `garbanzo`, `plain flour`).
`eggs-benedict.cook` and `sauces/hollandaise.cook` show a recipe reference: the eggs use
`@./sauces/hollandaise{150%g}`, whose card link opens the sauce, and the panel lists the sauce as
used in one recipe.
`scripts/make-paprika-samples.py` and `scripts/make-sample-archive.py` regenerate the Paprika ones.

To time the panel's indexing, make large workspaces outside the repository and run the benchmark
with Orca's own Node. The last results are in
[docs/reference.md](docs/reference.md#recipes-panel).

```sh
python3 -I scripts/make-bench-data.py /tmp/recipe-bench   # needs Pillow
ELECTRON_RUN_AS_NODE=1 /Applications/Orca.app/Contents/MacOS/Orca scripts/bench-library.mjs /tmp/recipe-bench [<big repo> ...]
```

## Screenshots

```sh
npm run screenshots [-- light|dark] [-- --plugin <folder>]
```

This retakes every picture the readmes and the plugin's page show, without touching the Orca you
work in, which can stay open. For each theme it starts a second copy of Orca whose window is never
shown, on a throwaway profile with its own home folder (`~/.cache/cookbook-orca-capture`). It loads
`develop` as committed there as a dev plugin (`--plugin` loads a folder instead) and approves it in
that profile with Orca's own approval flow, then drives the editor frames over the Chrome DevTools
protocol and saves each frame on its own, at 1000 CSS px wide and scale 1. Edit pages are laid out
at their full height, without scrolling. A frame paints only as many rows as its real size has
device pixels, and the hidden window is no taller than the screen (Orca ignores `--window-size`), so
a page over 1,400 px is saved in parts, shifted up by a CSS transform for each, and joined. The
Recipes panel is captured with Orca's `plugin shot` in that same hidden Orca.
At the end it runs `node scripts/compose-store-images.mjs` (ImageMagick 7), which makes the cover
and the six screenshots in `screenshots/` and checks Orca's size limits. A whole run takes about
three minutes.

`docs/screenshots/` gets the editor and the panel in Orca's default light and dark themes,
`<name>-light.png` and `<name>-dark.png`, 1000 px wide (the panel 360): the Card for each format
(`cooklang`, `schema-org`, `paprika`, `paprika-archive` searched for "chickpeas"),
`cooklang-cookbook`, `cooklang-metric` (2× in Metric, with weights for cups),
`cooklang-measures` (a UK recipe in Metric), `cooklang-cook` (a timer running), `cooklang-edit`,
`schema-org-edit`, `cooklang-edit-completion` (the `@` list), `cooklang-edit-problem` (a markup
problem's Fix), `cooklang-link` (Eggs Benedict's link to the hollandaise), `schema-org-favorite`,
`cooklang-new` (from Orca's New tab menu), `paprika-save-as` and `recipes-panel`.
`screenshots/settings-light.png` and `settings-dark.png` are the plugin's settings in Orca's
Settings, for `README.main.md`. The shots are listed in `SHOTS` in `scripts/capture-screenshots.mjs`:
the recipe each opens, its height (or the full page), and the clicks and keys that bring its state
about.

The recipes come from `samples/`, `docs/examples/` and `scripts/screenshot-samples/` (a Cooklang
copy of the archive's muffins, made with the plugin's own Save as, a UK recipe, and roast potatoes
with markup problems). They are copied
into the hidden profile's home: `Recipes`, the workspace the panel lists, and `Shots`, where each
shot opens a copy of its own. The editor frames share one storage, where each tab's view is found
again by the recipe's text and the last Units and Card | Cookbook choices are kept, so the script
empties it after each shot: nothing one shot sets up reaches the next.

The hidden Orca stays away from yours: every `orca` command runs with only the hidden profile in
its environment (HOME, and `ORCA_USER_DATA_PATH`, where the CLI finds the Orca it talks to; none of
an Orca terminal's `ORCA_*` variables) and checks first that the profile's runtime is the process
the script started. The debugging port (9335, `CAPTURE_DEBUG_PORT`) must be free before the launch
and held by that process after. It never runs `orca open`, and stops only processes started with
its port or its profile. `CAPTURE_KEEP=1` with one theme leaves the hidden Orca up to look at over
the debugging port; `CAPTURE_ONLY=<shot>,<shot>` takes only those shots.

macOS only. The switch that gives Orca a separate profile (`ORCA_E2E_USER_DATA_DIR`) is the one its
own end-to-end tests use. It is not a documented option, so an Orca update can break the script
(it was written against Orca 1.4.287). Nothing in the plugin depends on it, and `scripts/` isn't
shipped. The approach comes from Armada for Orca's `scripts/hidden-orca.mjs`.

## TypeScript, not a bundle

The release serves the TypeScript as written; there is no minified or bundled build. Orca
transpiles each file with sucrase when it first loads it and keeps the result, Orca's plugin
review rejects code it can't read (generated code only with its source in the same repository),
and stack traces point at the real files.

Measured on an Apple M4 Pro (Node 24, sucrase 3.35.1 as Orca uses it, esbuild 0.24.2), each a
fresh process, best of three:

| Import graph | Files | Size | sucrase, file by file | esbuild, one bundle |
| --- | ---: | ---: | ---: | ---: |
| Editor (`editor/cooklang.ts`) | 59 | 622 KB | 48 ms, plus 11 ms to load sucrase | 17 ms, 457 KB (319 KB minified) |
| Recipes panel (`library/panel.tsx`) | 21 | 213 KB | 31 ms | 8 ms, 12 KB |
| Worker (`library/worker.ts`) | 29 | 296 KB | 38 ms | 14 ms, 178 KB |

The file counts include type-only imports, which sucrase removes, so the frames load fewer. A
bundle would save about 50 ms on the first editor tab after Orca starts, and some per-file module
loading, and nothing after that. That isn't worth a build step, a second copy of the code on
`main`, or unreadable stack traces.

## Adding a format

1. Write an adapter in `src/formats/` that implements `FormatAdapter` (`src/formats/types.ts`).
   `parse` reads the file into the recipe model (`src/model.ts`). Add `edit.apply` if the card
   should edit the format, and `serialize` if a recipe can be saved as it (Save as… lists the
   targets in `src/convert.ts`).
2. List it in `src/formats/index.ts`.
3. Add a two-line entry in `editor/` that calls `run(adapter)`, and a `customEditors` entry in
   `orca-plugin.json` with the same id and suffixes. `test/formats.test.ts` fails until the three
   agree.

## Publishing

On `develop`, with everything else committed:

1. Raise `version` in `orca-plugin.json`. Orca's directory keeps each listed version for good, so
   a fix to a published version needs a new one.
2. In `CHANGELOG.md`, put the notes under "Unreleased" under the new version and its date. The
   file ships with the release.
3. If the editor or panel looks different, run `npm run screenshots` and look at every picture it
   changed before committing them.
4. Run the tests above, then commit.
5. See what the release would hold, then cut it:

   ```sh
   npm run release -- --dry-run
   npm run release
   ```

   It commits the shipped files to `main`, with `README.main.md` as their `README.md`, checks that
   every import in them resolves, runs `orca plugin validate` and `orca plugin check` on that
   commit, and tags it `v<version>`. `--dry-run` builds the same tree in a scratch index and checks
   it without committing or tagging. Nothing is pushed. What ships is listed at the top of
   `scripts/release.mjs`.
6. Push the two branches and the tag. The script prints the command:

   ```sh
   git push origin develop main v<version>
   ```

The first time, before step 6: create the GitHub repository `DavidSeptimus/cookbook-orca-plugin`
(the URL `repository` and `homepage` in `orca-plugin.json` and the install commands in
`README.main.md` name), add it as `origin`, and give it the `orca-plugin` topic. Orca's directory
finds the repository by its topic and looks for new version tags every 30 minutes.

## License

MIT, see [LICENSE](LICENSE); third-party material is in
[THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md). The plugin icon is `assets/icon.svg`; editor
tabs and the New recipe menu entry use the simpler `assets/icon-small.svg`, drawn for 12–16 px.
Each is rendered with `rsvg-convert -w 256 -h 256 assets/icon.svg -o assets/icon.png` (likewise
`icon-small`).
