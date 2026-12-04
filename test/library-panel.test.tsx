import { copyFile, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, assert, mockHost, mount, mountWorker, test, type TestPanel, type TestWorker } from 'orca/testing'
import * as panelModule from '../library/panel'
import * as main from '../library/worker'

let panel: TestPanel | undefined
let worker: TestWorker | undefined
const folders: string[] = []

afterEach(async () => {
  await panel?.unmount()
  await worker?.deactivate()
  panel = undefined
  worker = undefined
  for (const folder of folders.splice(0)) {
    await rm(folder, { recursive: true, force: true })
  }
})

async function folderWith(...samples: string[]): Promise<string> {
  const folder = await mkdtemp(join(tmpdir(), 'recipe-panel-'))
  folders.push(folder)
  for (const name of samples) {
    await copyFile(fileURLToPath(new URL(`../samples/${name}`, import.meta.url)), join(folder, name))
  }
  return folder
}

/** The panel and the real worker on one host, the workspace at `path`. */
async function open(path: string) {
  const host = mockHost({
    results: {
      'workspace.readContext': { workspaceId: 'w1', branch: 'main', displayName: 'Kitchen', terminals: [] },
      'workspace.list': { workspaces: [{ id: 'w1', kind: 'folder', name: 'Kitchen', path, branch: null, hostId: 'local' }], truncated: false },
      'editor.open': { opened: true }
    }
  })
  worker = await mountWorker(main, { host })
  panel = await mount(panelModule, { host })
  return { host, view: panel }
}

const titles = (view: TestPanel) => view.findAll({ type: 'ListItem' }).map((item) => String(item.props.title))

test('lists every recipe in the workspace with counts', async () => {
  const { view } = await open(await folderWith('shakshuka.cook', 'banana-bread.recipe.json', 'recipe-box.paprikarecipes'))
  assert.ok(view.find({ text: '17 recipes in 3 files' }))
  assert.equal(titles(view).length, 17)
  assert.ok(titles(view).includes('Shakshuka'))
  assert.deepEqual(view.errors, [])
  assert.deepEqual(view.refusals, [])
})

test('search is the forgiving archive search, best match first', async () => {
  const { view } = await open(await folderWith('shakshuka.cook', 'recipe-box.paprikarecipes'))
  await view.type({ label: 'Search recipes' }, 'garbanzo')
  assert.deepEqual(titles(view).slice(0, 3), ['Chickpea and Spinach Curry', 'Crispy Chickpea Grain Bowls', 'Lemony Chickpea and Orzo Soup'])
  assert.ok(view.find({ text: /^\d+ of 16 recipes$/ }))
  await view.type({ label: 'Search recipes' }, 'shakshuka', { replace: true })
  assert.deepEqual(titles(view), ['Shakshuka'])
  await view.type({ label: 'Search recipes' }, 'zzzz nothing', { replace: true })
  assert.match(view.summary().join('\n'), /No recipes match/)
  await view.press({ text: 'Clear search' })
  assert.equal(titles(view).length, 16)
  assert.equal(view.valueOf({ label: 'Search recipes' }), '')
})

test('the category filter narrows the list and combines with search', async () => {
  const { view } = await open(await folderWith('recipe-box.paprikarecipes'))
  await view.select({ label: 'Category' }, 'Soup')
  const soups = titles(view)
  assert.ok(soups.length > 0 && soups.length < 15)
  assert.ok(soups.includes('Big Pot Minestrone'))
  await view.type({ label: 'Search recipes' }, 'chickpea')
  assert.deepEqual(titles(view), ['Lemony Chickpea and Orzo Soup', 'Big Pot Minestrone'], 'the title match first, then the soup with chickpeas in it')
  await view.select({ label: 'Category' }, '*')
  assert.ok(titles(view).length > 1)
})

test('pressing a recipe opens its file; one from an archive opens the archive at it', async () => {
  const { host, view } = await open(await folderWith('shakshuka.cook', 'recipe-box.paprikarecipes'))
  await view.press({ type: 'ListItem', text: /Shakshuka/ })
  await view.press({ type: 'ListItem', text: /Big Pot Minestrone/ })
  assert.deepEqual(host.callsOf('editor.open'), [
    { workspaceId: 'w1', path: 'shakshuka.cook' },
    { workspaceId: 'w1', path: 'recipe-box.paprikarecipes' }
  ])
  const pick = worker?.posts.find((p) => p.event === 'library.select')?.payload as { title: string }
  assert.equal(pick.title, 'Big Pot Minestrone')
  assert.deepEqual(view.refusals, [])
})

test('an empty workspace offers New recipe, which asks for a name and opens the file', async () => {
  const { host, view } = await open(await folderWith())
  assert.match(view.summary().join('\n'), /No recipe files in this workspace/)
  await view.press({ text: 'New recipe' })
  assert.deepEqual(host.callsOf('editor.open'), [], 'nothing is written before it has a name')
  assert.ok(view.find({ text: 'Saved as a .cook file at the workspace’s top level.' }))
  await view.type({ label: 'Recipe name' }, 'Weeknight dal')
  assert.ok(view.find({ text: 'Saved as Weeknight dal.cook at the workspace’s top level.' }))
  await view.press({ text: 'Create' })
  assert.deepEqual(host.callsOf('editor.open'), [{ workspaceId: 'w1', path: 'Weeknight dal.cook' }])
  assert.deepEqual(titles(view), ['Weeknight dal'])
  assert.equal(view.find({ label: 'Recipe name' }), null, 'the form closes')
  assert.deepEqual(view.errors, [])
})

test('New recipe from the list header: Enter creates; a name in use says so and keeps the form', async () => {
  const { host, view } = await open(await folderWith('shakshuka.cook'))
  await view.press({ label: 'New recipe' })
  await view.type({ label: 'Recipe name' }, 'shakshuka', { submit: true })
  assert.deepEqual(host.callsOf('editor.open'), [])
  assert.equal(view.find({ type: 'Field' })?.props.error, 'shakshuka.cook already exists. Pick another name.')
  await view.type({ label: 'Recipe name' }, 'Green shakshuka', { replace: true, submit: true })
  assert.deepEqual(host.callsOf('editor.open'), [{ workspaceId: 'w1', path: 'Green shakshuka.cook' }])
  assert.deepEqual(titles(view), ['Green shakshuka', 'Shakshuka'])
})

test('Cancel closes the New recipe form without writing anything', async () => {
  const { host, view } = await open(await folderWith('shakshuka.cook'))
  await view.press({ label: 'New recipe' })
  assert.ok(view.find({ label: 'Recipe name' }))
  await view.press({ text: 'Cancel' })
  assert.equal(view.find({ label: 'Recipe name' }), null)
  assert.deepEqual(host.callsOf('editor.open'), [])
})

test('no workspace, then one: the panel follows the focused workspace', async () => {
  const path = await folderWith('shakshuka.cook')
  const host = mockHost({
    results: {
      'workspace.readContext': null,
      'workspace.list': { workspaces: [{ id: 'w2', kind: 'folder', name: 'Two', path, branch: null, hostId: 'local' }], truncated: false }
    }
  })
  worker = await mountWorker(main, { host })
  panel = await mount(panelModule, { host })
  assert.match(panel.summary().join('\n'), /No workspace open/)
  await panel.emit('workspace.changed', { context: { workspaceId: 'w2', branch: 'main', displayName: 'Two', terminals: [] } })
  assert.deepEqual(titles(panel), ['Shakshuka'])
})

/**
 * A folder workspace (a plain folder added to Orca) and a Git worktree, as Orca 1.4.287 names them.
 * The worker hears the folder's id from `workspace.readContext`; the panel doesn't, in that call or
 * in its `workspace.changed` events, so the panel and the worker get hosts of their own here.
 */
async function folderAndGit() {
  const folder = await folderWith('shakshuka.cook')
  const git = await folderWith('banana-bread.recipe.json')
  const folderId = `f17b33e0-df09-4117-9583-de795389ce3b::${folder}`
  const gitId = 'identity:wt2:local:cb8d7efd-2461-4730-b188-cab694aa01f1'
  const contexts = {
    folder: { workspaceId: folderId, branch: '', displayName: 'Recipes', terminals: [] },
    git: { workspaceId: gitId, branch: 'main', displayName: 'main', terminals: [] }
  }
  const workerHost = mockHost({
    results: {
      'workspace.readContext': contexts.folder,
      'workspace.list': {
        workspaces: [
          { id: folderId, kind: 'folder', name: 'Recipes', project: 'Recipes', projectId: 'f17b33e0-df09-4117-9583-de795389ce3b', path: folder, branch: null, hostId: 'local' },
          { id: gitId, kind: 'worktree', name: 'main', project: 'Kitchen', projectId: 'ddfbbf78-f4db-45e4-a231-f5d1276f6a43', path: git, branch: 'main', hostId: 'local' }
        ],
        truncated: false
      },
      'editor.open': { opened: true }
    }
  })
  worker = await mountWorker(main, { host: workerHost })
  const w = worker
  const forward = (name: string) => (input: unknown) => w.request(name as 'library.query', input as never)
  const { workspaceId: _, ...unnamed } = contexts.folder
  const panelHost = mockHost({
    results: { 'workspace.readContext': unnamed },
    requests: { 'library.query': forward('library.query'), 'library.create': forward('library.create') } as never
  })
  panel = await mount(panelModule, { host: panelHost })
  /** Orca focuses one of them: the worker is told which, the panel only for the Git worktree. */
  const focus = async (which: 'folder' | 'git') => {
    workerHost.respond('workspace.readContext', contexts[which])
    const { workspaceId, ...rest } = contexts[which]
    await panel!.emit('workspace.changed', { context: which === 'git' ? { workspaceId, ...rest } : rest })
  }
  return { folder, folderId, workerHost, view: panel, focus }
}

test('a folder workspace, which Orca doesn’t name to a panel, lists its recipes and follows focus to and from a Git worktree', async () => {
  const { view, focus } = await folderAndGit()
  assert.deepEqual(titles(view), ['Shakshuka'])
  await focus('folder')
  assert.deepEqual(titles(view), ['Shakshuka'], 'an event without an id is still a workspace')
  await focus('git')
  assert.deepEqual(titles(view), ['Brown Butter Banana Bread'])
  await focus('folder')
  assert.deepEqual(titles(view), ['Shakshuka'])
  assert.ok(!view.summary().join('\n').includes('No workspace open'))
  assert.deepEqual(view.errors, [])
})

test('New recipe in a folder workspace writes into the folder', async () => {
  const { folder, folderId, workerHost, view, focus } = await folderAndGit()
  await focus('git')
  await focus('folder')
  await view.press({ label: 'New recipe' })
  await view.type({ label: 'Recipe name' }, 'Weeknight dal', { submit: true })
  assert.deepEqual(workerHost.callsOf('editor.open'), [{ workspaceId: folderId, path: 'Weeknight dal.cook' }])
  assert.match(await readFile(join(folder, 'Weeknight dal.cook'), 'utf8'), /Weeknight dal/)
  assert.deepEqual(titles(view), ['Shakshuka', 'Weeknight dal'])
})

test('a worker post that the library changed redraws the list', async () => {
  let answers = 0
  const answer = (titles: string[]) => ({
    state: 'ready',
    workspace: { id: 'w1', name: 'Kitchen', path: '/k' },
    message: '',
    revision: ++answers,
    files: titles.length,
    recipes: titles.length,
    matched: titles.length,
    rows: titles.map((title) => ({ key: `${title}.cook`, title, format: 'Cooklang', path: `${title}.cook`, tags: [], archive: null })),
    categories: [],
    category: null,
    problems: [],
    problemCount: 0,
    truncated: false
  })
  let current = ['Dal']
  const host = mockHost({ requests: { 'library.query': () => answer(current) as never } })
  panel = await mount(panelModule, { host })
  assert.deepEqual(titles(panel), ['Dal'])
  current = ['Dal', 'Miso soup']
  await panel.post('library.changed', { workspaceId: 'w1', revision: 2 })
  assert.deepEqual(titles(panel), ['Dal', 'Miso soup'])
  await panel.post('library.changed', { workspaceId: 'another', revision: 3 })
  assert.equal(answers, 2, 'another workspace’s change is ignored')
})

test('a truncated list names the last file read; a catch-up shows a spinner until the worker posts', async () => {
  let updating = true
  const host = mockHost({
    requests: {
      'library.query': () =>
        ({
          state: 'ready',
          workspace: { id: 'w1', name: 'K', path: '/k' },
          message: '',
          revision: 1,
          files: 20000,
          recipes: 20000,
          matched: 1,
          rows: [{ key: 'a.cook', title: 'A', format: 'Cooklang', path: 'a.cook', tags: [], archive: null, rating: 0, favorite: false }],
          categories: [],
          category: null,
          problems: [],
          problemCount: 0,
          truncated: true,
          keptThrough: 'shelf-12/recipe-0410.cook',
          updating
        }) as never
    }
  })
  panel = await mount(panelModule, { host })
  assert.ok(
    panel.find({
      text: 'This workspace has more recipe files than the library reads. It reads the first 20,000 by path, folder by folder from A to Z, through shelf-12/recipe-0410.cook, and leaves out the rest.'
    })
  )
  assert.equal(panel.find({ type: 'Spinner' })?.props.label, 'Checking for changes')
  updating = false
  await panel.post('library.changed', { workspaceId: 'w1', revision: 1 })
  assert.equal(panel.findAll({ type: 'Spinner' }).length, 0)
})

test('a long list shows the first page and Show more', async () => {
  const rows = Array.from({ length: 120 }, (_, i) => ({ key: `r${i}.cook`, title: `Recipe ${i}`, format: 'Cooklang', path: `r${i}.cook`, tags: [], archive: null }))
  const host = mockHost({
    requests: {
      'library.query': (input) =>
        ({
          state: 'ready',
          workspace: { id: 'w1', name: 'K', path: '/k' },
          message: '',
          revision: 1,
          files: 120,
          recipes: 120,
          matched: 120,
          rows: rows.slice(0, (input as { limit: number }).limit),
          categories: [],
          category: null,
          problems: [],
          problemCount: 0,
          truncated: false
        }) as never
    }
  })
  panel = await mount(panelModule, { host })
  assert.equal(titles(panel).length, panelModule.PAGE)
  await panel.press({ text: /^Show more \(70 left\)$/ })
  assert.equal(titles(panel).length, 100)
})

const descriptions = (view: TestPanel) => view.findAll({ type: 'ListItem' }).map((item) => `${String(item.props.title)}: ${String(item.props.description)}`)

/** Shakshuka, two Cooklang favorites (one rated 2) and the fifteen-recipe Paprika archive (rated 3 to 5). */
async function markedFolder(): Promise<string> {
  const folder = await folderWith('shakshuka.cook', 'recipe-box.paprikarecipes')
  await writeFile(join(folder, 'dal.cook'), '---\ntitle: Weeknight dal\nrating: 2\nfavorite: true\n---\n\nSimmer @red lentils{200%g}.\n')
  await writeFile(join(folder, 'tea.cook'), '---\ntitle: Mint tea\nfavorite: true\n---\n\nSteep @mint{1%handful}.\n')
  return folder
}

test('each row shows its favorite mark and rating before the format', async () => {
  const { view } = await open(await markedFolder())
  const rows = descriptions(view)
  assert.ok(rows.includes('Weeknight dal: ♥ ★★☆☆☆ · Cooklang'), rows.join('\n'))
  assert.ok(rows.includes('Mint tea: ♥ · Cooklang'), rows.join('\n'))
  assert.ok(rows.some((r) => r.startsWith('Overnight Oats with Berries: ★★★☆☆ · Paprika · in recipe-box.paprikarecipes')), rows.join('\n'))
  assert.ok(rows.some((r) => r.startsWith('Shakshuka: Cooklang')), 'an unmarked recipe shows no marks')
})

test('the Favorites switch lists only favorites and combines with search', async () => {
  const { view } = await open(await markedFolder())
  await view.toggle({ label: 'Favorites' })
  assert.deepEqual(titles(view), ['Mint tea', 'Weeknight dal'])
  assert.ok(view.find({ text: '2 of 18 recipes' }))
  await view.type({ label: 'Search recipes' }, 'lentils')
  assert.deepEqual(titles(view), ['Weeknight dal'])
  await view.toggle({ label: 'Favorites' })
  assert.deepEqual(titles(view), ['Weeknight dal'])
})

test('with no favorites the switch says how to mark one, and Show all recipes turns it off', async () => {
  const { view } = await open(await folderWith('shakshuka.cook', 'recipe-box.paprikarecipes'))
  await view.toggle({ label: 'Favorites' })
  assert.match(view.summary().join('\n'), /No favorites yet/)
  await view.press({ text: 'Show all recipes' })
  assert.equal(titles(view).length, 16)
  assert.equal(view.find({ label: 'Favorites' })?.props.checked, false)
})

test('Highest rated first sorts by rating, unrated last, ties in the order before', async () => {
  const { view } = await open(await markedFolder())
  const byTitle = titles(view)
  await view.select({ label: 'Order' }, 'rating')
  const sorted = titles(view)
  const fives = byTitle.filter((t) => ['Apple and Blackberry Crumble', 'Buttermilk Pancakes', 'Chickpea and Spinach Curry', 'Chocolate Olive Oil Cake', 'Extra-Smooth Hummus', 'Lemony Chickpea and Orzo Soup', 'No-Knead Seeded Loaf', 'Roast Chicken with Lemon and Thyme'].includes(t))
  assert.deepEqual(sorted.slice(0, 8), fives, 'the fives first, still by title')
  assert.deepEqual(sorted.slice(-4), ['Overnight Oats with Berries', 'Weeknight dal', 'Mint tea', 'Shakshuka'], '3, then 2, then the unrated by title')
  // While searching, equal ratings keep best match first.
  await view.select({ label: 'Order' }, 'match')
  await view.type({ label: 'Search recipes' }, 'chickpea')
  const best = titles(view)
  await view.select({ label: 'Order' }, 'rating')
  const rated = titles(view)
  assert.equal(rated.length, best.length)
  const stars = (t: string) => Number(descriptions(view).find((d) => d.startsWith(`${t}:`))?.match(/★+/)?.[0].length ?? 0)
  assert.deepEqual(rated, [...best].sort((a, b) => stars(b) - stars(a)))
  assert.notDeepEqual(rated, best, 'the search order and the rating order differ here')
})

test('arrange filters favorites and sorts by rating without touching the search order otherwise', () => {
  const recipes = [
    { rating: 0, favorite: true },
    { rating: 5, favorite: false },
    { rating: 3, favorite: true },
    { rating: 5, favorite: true }
  ] as never
  assert.deepEqual(main.arrange([0, 1, 2, 3], recipes, {}), [0, 1, 2, 3])
  assert.deepEqual(main.arrange([2, 0, 3], recipes, { favorites: true }), [2, 0, 3])
  assert.deepEqual(main.arrange([0, 1, 2, 3], recipes, { sort: 'rating' }), [1, 3, 2, 0])
  assert.deepEqual(main.arrange([3, 2, 1, 0], recipes, { favorites: true, sort: 'rating' }), [3, 2, 0])
})
