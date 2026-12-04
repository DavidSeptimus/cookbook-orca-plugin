// Retakes the README's screenshots (docs/screenshots/) from a second, hidden copy of Orca, then
// makes the plugin page's cover and screenshots (screenshots/) from them with
// compose-store-images.mjs. Adapted from Armada for Orca's scripts/capture-screenshots.mjs.
//
//   npm run screenshots [-- light|dark] [-- --plugin <folder>]
//
// The hidden Orca runs on a throwaway profile with its own home folder, so it shares nothing with
// the Orca you work in, and its window is never shown: see hidden-orca.mjs for how it keeps away
// from yours. It loads `develop` as committed (or the folder given with --plugin) as a dev plugin,
// and approves it in that profile through Orca's own approval flow. Each theme gets a hidden Orca
// of its own, started from an empty profile, in Orca's default light or dark theme.
//
// The recipes are copies made in a scratch folder inside the profile's home: `Recipes`, the
// workspace the Recipes panel shows (samples/ and docs/examples/), and `Shots`, one copy per shot.
// The editor frames keep each tab's view in a storage they all share, found again by the recipe's
// text (src/tab-memory.ts), and the last Units and Card | Cookbook choices with it. So each shot
// opens its own copy, and its storage is emptied before the next shot opens: nothing one shot set
// up reaches another, and nothing reaches the Orca you work in.
//
// Each shot is the editor frame alone, drawn at 1000 CSS px wide and the height below (the Recipes
// panel at 360), at scale 1, by the DevTools protocol on the frame itself. A long page is laid out
// at its full height and saved in one piece where the frame can paint it all, else in parts that
// are joined (shootInParts).
//
// macOS only. Needs Orca installed, git, and ImageMagick 7 (`magick`) for the store images.
// CAPTURE_KEEP=1 with one theme leaves that hidden Orca up afterwards, CAPTURE_DEBUG_PORT moves it
// off port 9335, and CAPTURE_ONLY=<shot>,<shot> takes only those shots (no store images then).
import { execFileSync } from 'node:child_process'
import { copyFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { basename, extname, join, resolve } from 'node:path'
import { connect, sleep, targets } from './cdp.mjs'
import { checkPlatform, defaultWorkDir, hiddenOrca, repoDir } from './hidden-orca.mjs'

const outDir = join(repoDir, 'docs/screenshots')
const WIDTH = 1000
const PANEL_WIDTH = 360
// The window the editor sits in; the frame is then resized for each shot
// 948 high makes the Recipes panel 888, the height of its shot
const WINDOW = { width: 1600, height: 948 }
const THEMES = ['light', 'dark']
// A frame paints only as many rows as its real size in Orca's window has device pixels, and the
// hidden window is no taller than the screen: about 1,700 rows on a 982-point display (Orca 1.4.287
// ignores --window-size). A taller page is saved in parts of this many rows (shootInParts).
const PAINTED = 1400

const args = process.argv.slice(2)
let pluginFolder = null
const themes = []
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--plugin') pluginFolder = resolve(args[++i] ?? '')
  else if (THEMES.includes(args[i])) themes.push(args[i])
  else throw new Error(`Unknown argument ${args[i]}. Name light or dark, and --plugin <folder>.`)
}
const variants = themes.length > 0 ? [...new Set(themes)] : THEMES
const only = process.env.CAPTURE_ONLY ? new Set(process.env.CAPTURE_ONLY.split(',')) : null
if (process.env.CAPTURE_KEEP && variants.length !== 1) throw new Error('CAPTURE_KEEP keeps one theme’s Orca up. Name light or dark.')

const debugPort = Number(process.env.CAPTURE_DEBUG_PORT ?? 9335)
const second = hiddenOrca({ workDir: defaultWorkDir, debugPort })
const recipesDir = join(second.home, 'Recipes')
const shotsDir = join(second.home, 'Shots')

// ---- In the editor frame ----

// A control by its text, or by its `data-key`
const byText = (text, selector = 'button') =>
  `[...document.querySelectorAll(${JSON.stringify(selector)})].find((e) => e.offsetParent !== null && e.innerText.trim() === ${JSON.stringify(text)})`
const byKey = (key) => `document.querySelector('[data-key=${JSON.stringify(key)}]')`

/** Picks the option with this text in the select with this `data-key`, as a person's choice does. */
async function choose(ed, key, label) {
  const ok = await ed.evaluate(`(() => {
    const select = ${byKey(key)}
    const option = select && [...select.options].find((o) => o.text.trim() === ${JSON.stringify(label)})
    if (!option) return false
    select.value = option.value
    select.dispatchEvent(new Event('input', { bubbles: true }))
    select.dispatchEvent(new Event('change', { bubbles: true }))
    return true
  })()`)
  if (!ok) throw new Error(`No option ${label} in ${key}`)
  await ed.sleep(400)
}

/** Clicks the control, and waits for the frame to redraw. */
async function press(ed, expression, what) {
  await ed.clickOn(expression, what)
  await ed.sleep(400)
}

// ---- The shots ----
//
// `file` is the recipe the shot opens a copy of; `height` is the picture's height, or 'full' for
// the whole page. `act` brings the state about in the frame, and `last` does what must happen just
// before the picture; `focus` keeps the caret where `act` left it.

const shakshuka = 'samples/shakshuka.cook'
const bananaBread = 'samples/banana-bread.recipe.json'
const lemonTart = 'samples/lemon-tart.paprikarecipe'

const SHOTS = [
  { name: 'cooklang', file: shakshuka, height: 1050 },
  {
    name: 'cooklang-cookbook',
    file: shakshuka,
    height: 1230,
    act: (ed) => press(ed, byText('Cookbook'), 'Cookbook')
  },
  {
    name: 'cooklang-cook',
    file: shakshuka,
    height: 610,
    act: async (ed) => {
      await press(ed, byText('Cookbook'), 'Cookbook')
      await press(ed, byText('Cook'), 'Cook')
      await press(ed, byText('3'), 'step 3')
    },
    // The timer starts last, just before the picture, so it still shows its full 10:00
    last: (ed) => ed.clickOn(`[...document.querySelectorAll('.rc-timer-chip')].find((e) => e.offsetParent !== null)`, 'the step’s timer')
  },
  {
    name: 'cooklang-edit',
    file: shakshuka,
    height: 'full',
    act: (ed) => press(ed, byText('Edit'), 'Edit')
  },
  {
    name: 'cooklang-edit-completion',
    file: shakshuka,
    height: 1200,
    focus: true,
    act: async (ed) => {
      await press(ed, byText('Edit'), 'Edit')
      // Step 3's field, the caret at its end, then an ingredient's start
      const field = `[...document.querySelectorAll('textarea, [contenteditable=true]')].find((e) => (e.value ?? e.innerText).startsWith('Add the @chopped tomatoes'))`
      await press(ed, field, 'step 3’s field')
      await ed.evaluate(`(() => {
        const field = ${field}
        if (field.setSelectionRange) field.setSelectionRange(field.value.length, field.value.length)
        else { const range = document.createRange(); range.selectNodeContents(field); range.collapse(false); const s = getSelection(); s.removeAllRanges(); s.addRange(range) }
      })()`)
      await ed.typeKeys(' @o')
      await ed.waitFor(`[...document.querySelectorAll('[role=option]')].some((e) => e.offsetParent !== null)`, 'the completion list', 5000)
    }
  },
  {
    name: 'cooklang-edit-problem',
    file: 'scripts/screenshot-samples/crispy-roast-potatoes.cook',
    height: 1000,
    focus: true,
    act: async (ed) => {
      await press(ed, byText('Edit'), 'Edit')
      // The caret in step 2's range written before its timer, so the line under the field shows its Fix
      const field = `[...document.querySelectorAll('textarea')].find((e) => e.value.startsWith('Peel the @floury potatoes'))`
      await press(ed, field, 'step 2’s field')
      await ed.evaluate(`(() => {
        const field = ${field}
        const at = field.value.indexOf('8 to ~{') + 2
        field.setSelectionRange(at, at)
        field.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }))
      })()`)
      await ed.waitFor(`[...document.querySelectorAll('button')].some((e) => e.offsetParent !== null && e.innerText.trim() === 'Fix')`, 'the Fix under the field', 5000)
    }
  },
  {
    name: 'cooklang-link',
    file: 'samples/eggs-benedict.cook',
    height: 960,
    // The worker finds which file the tab shows and where its reference leads (editor/recipe-links.ts)
    act: (ed) => ed.waitFor(`!!document.querySelector('.rc-ref')`, 'the link to the hollandaise', 20000)
  },
  {
    name: 'cooklang-metric',
    file: 'scripts/screenshot-samples/lemon-poppy-seed-muffins.cook',
    height: 1050,
    act: async (ed) => {
      await choose(ed, 'cook:scale', '2×')
      await choose(ed, 'cook:units', 'Metric')
    }
  },
  {
    name: 'cooklang-measures',
    file: 'scripts/screenshot-samples/bread-and-butter-pudding.cook',
    height: 900,
    act: (ed) => choose(ed, 'cook:units', 'Metric')
  },
  { name: 'cooklang-new', newRecipe: true, height: 880 },
  { name: 'schema-org', file: bananaBread, height: 820 },
  {
    name: 'schema-org-edit',
    file: bananaBread,
    height: 'full',
    act: (ed) => press(ed, byText('Edit'), 'Edit')
  },
  {
    name: 'schema-org-favorite',
    file: bananaBread,
    height: 820,
    act: async (ed) => {
      await press(ed, byKey('mark:favorite'), 'the heart')
      await press(ed, byKey('mark:rating:4'), 'four stars')
    }
  },
  { name: 'paprika', file: lemonTart, height: 1200 },
  {
    name: 'paprika-archive',
    file: 'samples/recipe-box.paprikarecipes',
    height: 1230,
    act: async (ed) => {
      const search = `document.querySelector('input[type=search]')`
      await press(ed, search, 'the archive’s search box')
      await ed.typeKeys('chickpeas')
      await ed.sleep(600)
      await press(ed, `document.querySelector('button[aria-current]')`, 'the first match')
    }
  },
  {
    name: 'paprika-save-as',
    file: lemonTart,
    height: 600,
    act: (ed) => press(ed, byText('Save as…'), 'Save as…')
  }
]

// ---- In Orca's window ----

const isEditor = (target) => target.type === 'webview' && target.url.includes('/editor/')

const editorIds = async () => new Set((await targets(debugPort)).filter(isEditor).map((t) => t.id))

/**
 * Waits for an editor frame that wasn't there before (`before`, the ids then) and connects to it
 * once it has drawn a recipe. Orca keeps the frame of another workspace's tab alive but hidden,
 * and a hidden frame never draws.
 */
async function nextEditor(before) {
  const ed = await connect(debugPort, (t) => isEditor(t) && !before.has(t.id), { timeout: 20000, what: 'the editor frame' })
  await ed.waitFor(`!!document.querySelector('.rc-seg')`, 'the recipe in the editor frame')
  await ed.setViewport(WIDTH, 900, 1)
  await ed.sleep(800)
  return ed
}

/**
 * Empties the editor frames' storage, which they all share, so the next shot starts as a recipe
 * never opened before. Writes are turned off in this frame first: when Orca removes it, it would
 * otherwise write its tab's view back as it goes.
 */
async function emptyStorage(ed) {
  const left = await ed.evaluate(`(() => {
    Storage.prototype.setItem = () => {}
    localStorage.clear()
    return localStorage.length
  })()`)
  if (left !== 0) throw new Error('The editor frames’ storage did not empty')
}

// Takes out what follows the pointer and the caret: hover, the focus ring of a field
async function tidy(ed, keepFocus) {
  if (!keepFocus) await ed.evaluate('document.activeElement?.blur?.()')
  await ed.mouse('mouseMoved', WIDTH - 2, 2)
}

async function shoot(ed, shot, theme) {
  let height = shot.height
  if (height === 'full') {
    await ed.setViewport(WIDTH, 400, 1)
    await ed.sleep(300)
    height = await ed.evaluate('document.documentElement.scrollHeight')
  }
  await ed.setViewport(WIDTH, height, 1)
  await ed.evaluate('window.scrollTo(0, 0)')
  await tidy(ed, shot.focus)
  await ed.sleep(900)
  if (shot.last) {
    await shot.last(ed)
    await tidy(ed, shot.focus)
    await ed.sleep(250)
  }
  const path = join(outDir, `${shot.name}-${theme}.png`)
  if (height <= PAINTED) {
    await ed.screenshot(path)
  } else {
    await shootInParts(ed, path, height)
  }
  console.log(`  ${shot.name}-${theme}.png  ${WIDTH}x${height}`)
}

/**
 * A page taller than the frame can paint: still laid out at its full height (no scrolling, so
 * nothing moves), but saved in parts, the page shifted up by a transform for each, then joined.
 */
async function shootInParts(ed, path, height) {
  const parts = []
  try {
    for (let top = 0; top < height; top += PAINTED) {
      const part = `${path}.part${parts.length}.png`
      await ed.evaluate(`document.documentElement.style.transform = 'translateY(${-top}px)'`)
      await ed.sleep(400)
      await ed.screenshot(part, { x: 0, y: 0, width: WIDTH, height: Math.min(PAINTED, height - top) })
      parts.push(part)
    }
    execFileSync('magick', [...parts, '-append', path], { stdio: ['ignore', 'ignore', 'inherit'] })
  } finally {
    await ed.evaluate(`document.documentElement.style.transform = ''`)
    for (const part of parts) await rm(part, { force: true })
  }
}

/** Makes the two workspaces: the panel's recipes, and the folder each shot's copy goes in. */
async function makeFolders() {
  await mkdir(recipesDir, { recursive: true })
  await mkdir(shotsDir, { recursive: true })
  for (const file of [
    'samples/shakshuka.cook',
    'samples/lemon-tart.paprikarecipe',
    'samples/recipe-box.paprikarecipes',
    'samples/weeknight.paprikarecipes',
    'docs/examples/lemon-tart.cook',
    'docs/examples/lemon-tart.recipe.json',
    'docs/examples/lemony-chickpea-orzo-soup.cook'
  ]) {
    await copyFile(join(repoDir, file), join(recipesDir, basename(file)))
  }
  // Eggs Benedict links to the hollandaise: in Recipes the panel says the sauce is used in one
  // recipe, and in Shots the cooklang-link shot's copy finds it beside itself
  for (const dir of [recipesDir, shotsDir]) {
    await mkdir(join(dir, 'sauces'), { recursive: true })
    await copyFile(join(repoDir, 'samples/sauces/hollandaise.cook'), join(dir, 'sauces/hollandaise.cook'))
  }
  await copyFile(join(repoDir, 'samples/eggs-benedict.cook'), join(recipesDir, 'eggs-benedict.cook'))
  // The banana bread is a favorite rated four stars there, as the schema-org-favorite shot marks it
  const bread = JSON.parse(await readFile(join(repoDir, bananaBread), 'utf8'))
  await writeFile(join(recipesDir, 'banana-bread.recipe.json'), JSON.stringify({ ...bread, rating: 4, favorite: true }, null, 2) + '\n')
}

async function captureTheme(theme) {
  console.log(`${theme}: starting a second, hidden Orca`)
  await second.stop()
  let page
  let ed
  try {
    page = await second.start({
      source: pluginFolder ? { folder: pluginFolder } : { ref: 'develop' },
      folders: [recipesDir, shotsDir],
      width: WINDOW.width,
      height: WINDOW.height,
      settings: { theme },
      prepare: makeFolders
    })

    if (!only || only.has('recipes-panel')) await shootPanel(page, theme)

    for (const shot of SHOTS) {
      if (only && !only.has(shot.name)) continue
      const before = await editorIds()
      if (shot.newRecipe) {
        await page.clickOn(`document.querySelector('button[aria-label="New tab"]')`, 'New tab')
        await page.sleep(600)
        // The menu's, not the Recipes panel's button of the same name
        await page.clickOn(`document.querySelector('[role=menu] button[aria-label="New recipe"]')`, 'New recipe in the New tab menu')
      } else {
        const copy = `${shot.name}-${theme}${shot.file.endsWith('.recipe.json') ? '.recipe.json' : extname(shot.file)}`
        await copyFile(join(repoDir, shot.file), join(shotsDir, copy))
        second.orca('file', 'open', copy, '--worktree', `path:${shotsDir}`, '--focus')
      }
      ed = await nextEditor(before)
      try {
        await shot.act?.(ed)
        await shoot(ed, shot, theme)
      } catch (error) {
        const controls = await ed.evaluate(`[...document.querySelectorAll('button, input, select, textarea, [role]')].filter((e) => e.offsetParent !== null).slice(0, 80).map((e) => e.tagName + ' ' + (e.getAttribute('aria-label') ?? e.innerText?.trim().slice(0, 30) ?? '') + ' ' + (e.className || '')).join('\\n')`).catch(() => '')
        throw new Error(`${shot.name}: ${error.message}\nVisible controls:\n${controls}`)
      }
      await emptyStorage(ed)
      await ed.send('Emulation.clearDeviceMetricsOverride')
      ed.close()
      ed = null
    }

    if (!only || only.has('settings')) await shootSettings(page, theme)
  } finally {
    ed?.close()
    page?.close()
    if (process.env.CAPTURE_KEEP) {
      console.log(`The hidden Orca is still up on debugging port ${debugPort}.`)
    } else {
      await second.tearDown()
    }
  }
}

async function shootPanel(page, theme) {
  // The panel shows the workspace Orca has open
  second.orca('file', 'open', 'shakshuka.cook', '--worktree', `path:${recipesDir}`, '--focus')
  await page.sleep(1500)
  // The panel draws in Orca's window, not in a frame of its own: Orca's own panel shot captures it
  const out = join(outDir, `recipes-panel-${theme}.png`)
  // The shot settles when the panel has drawn, which can be while the worker is still indexing:
  // the panel then says "Finding recipes". The first shot opens the panel; the one that counts is
  // taken once the panel, drawn in Orca's window, already lists the recipes.
  const listed = `/\\d+ recipes? in \\d+ files?/.test(document.body.textContent)`
  let shot
  let ready = false
  for (let attempt = 0; attempt < 8 && !ready; attempt++) {
    if (attempt > 0) await page.sleep(2000)
    ready = await page.evaluate(listed)
    shot = second.orca('plugin', 'shot', 'local.cookbook', '--panel', 'recipes', '--width', String(PANEL_WIDTH), '--out', out)
    if (!shot.settled || shot.errors.length > 0) throw new Error(`recipes-panel: ${JSON.stringify(shot)}`)
  }
  if (!ready) throw new Error('recipes-panel: the panel never listed the recipes')
  console.log(`  recipes-panel-${theme}.png  ${shot.width}x${shot.height}`)
}

// Cmd in the modifiers of a key sent over the DevTools protocol, and macOS's code for the comma key
const CDP_META = 4
const MAC_KEY_COMMA = 43
const hostButton = (test) => `[...document.querySelectorAll('button, [role=tab], [role=button]')].find((e) => { const t = e.innerText.trim(); return ${test} })`

/**
 * The plugin's settings as Orca's Settings shows them: the Settings section of its page under
 * Plugins. For README.main.md, so it goes to screenshots/, which the release ships.
 */
async function shootSettings(page, theme) {
  // Orca's Open Settings shortcut, which Orca reads before the page does
  await page.key(',', { modifiers: CDP_META, code: 'Comma', nativeKeyCode: MAC_KEY_COMMA })
  await page.waitFor(`[...document.querySelectorAll('nav')].some((nav) => /^Settings\\s*\\//.test(nav.innerText.trim()))`, 'Settings')
  await page.clickOn(hostButton(`t.startsWith('Plugins')`), 'Plugins in Settings')
  // The Plugins page draws its tabs before it answers them, so Installed is pressed until the list shows
  const listed = hostButton(`t === 'Cookbook for Orca'`)
  for (let attempt = 0; attempt < 10 && !(await page.evaluate(`!!(${listed})`)); attempt++) {
    await page.sleep(1000)
    // Pressed with a plain click, not clickOn, which fails when the tab hasn't drawn yet either
    await page.evaluate(`(${hostButton(`t.startsWith('Installed')`)})?.click()`)
    await page.sleep(500)
  }
  await page.clickOn(listed, 'the plugin in the Installed list')
  const section = `[...document.querySelectorAll('section')].reverse().find((e) => e.innerText.trim().startsWith('SETTINGS') && e.innerText.includes('Default units'))`
  await page.waitFor(`!!(${section})`, 'the plugin’s settings')
  await page.evaluate(`(${section}).scrollIntoView({ block: 'center' })`)
  await page.evaluate('document.activeElement?.blur?.()')
  await page.mouse('mouseMoved', 2, WINDOW.height - 2)
  // The page fades in over the list it replaced: too soon, the list shows through the cards
  await page.sleep(2500)
  // Less than the 24 px above the section, where the card before it ends
  const pad = 16
  const box = await page.evaluate(`(() => { const b = (${section}).getBoundingClientRect(); return { x: b.x, y: b.y, width: b.width, height: b.height } })()`)
  const clip = { x: Math.round(box.x - pad), y: Math.round(box.y - pad), width: Math.round(box.width + 2 * pad), height: Math.round(box.height + 2 * pad) }
  await page.screenshot(join(repoDir, 'screenshots', `settings-${theme}.png`), clip)
  console.log(`  screenshots/settings-${theme}.png  ${clip.width}x${clip.height}`)
}

checkPlatform()
const started = Date.now()
await mkdir(outDir, { recursive: true })
for (const theme of variants) await captureTheme(theme)
console.log(`Captured in ${Math.round((Date.now() - started) / 1000)} s`)

if (variants.length === THEMES.length && !only) {
  execFileSync(process.execPath, [join(repoDir, 'scripts/compose-store-images.mjs')], { stdio: 'inherit' })
} else {
  console.log('Not every shot was taken: run node scripts/compose-store-images.mjs to remake the store images.')
}
