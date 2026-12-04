import { copyFile, mkdir, mkdtemp, readFile, rename, rm, stat, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, assert, mockHost, mountWorker, test, type MockHost, type TestWorker } from 'orca/testing'
import * as main from '../library/worker'
import { byPath, MAX_CHANGED_PATHS, MAX_FILE_BYTES, mattersForIndex, RecipeIndex } from '../library/scan'
import { zip } from '../src/zip'
import { toBase64 } from '../src/convert'
import { gzipSync } from 'node:zlib'
import type { LibraryAnswer, LibraryNames } from '../library/protocol'
import { isMarkupName } from '../src/completion'
import { emptyRecipe, type Recipe } from '../src/model'

const sample = (name: string) => fileURLToPath(new URL(`../samples/${name}`, import.meta.url))

const folders: string[] = []
let worker: TestWorker | undefined

type Watch = { root: string; options: object; listener: (event: string, filename: string | null) => void; closed: boolean }
/** The worker's watchers: the tests deliver changes themselves, since macOS can deliver real events seconds late under load. */
const watches: Watch[] = []
const realWatch = main.fileWatcher.watch
main.fileWatcher.watch = ((root, options, listener) => {
  const w: Watch = { root, options, listener, closed: false }
  watches.push(w)
  const handle = { close: () => void (w.closed = true), on: () => handle }
  return handle
}) as typeof realWatch

/** Delivers a change to the open watcher, as Node would. */
function emit(event: string, filename: string | null): void {
  const open = watches.filter((w) => !w.closed)
  assert.equal(open.length, 1, 'one folder watched')
  open[0].listener(event, filename)
}

afterEach(async () => {
  await worker?.deactivate()
  worker = undefined
  watches.length = 0
  for (const folder of folders.splice(0)) {
    await rm(folder, { recursive: true, force: true })
  }
})

async function tempFolder(): Promise<string> {
  const folder = await mkdtemp(join(tmpdir(), 'recipe-library-'))
  folders.push(folder)
  return folder
}

async function put(root: string, relPath: string, from: string | { text: string }): Promise<string> {
  const path = join(root, ...relPath.split('/'))
  await mkdir(join(path, '..'), { recursive: true })
  if (typeof from === 'string') {
    await copyFile(sample(from), path)
  } else {
    await writeFile(path, from.text)
  }
  return path
}

/** A workspace folder with each sample, some nested, and recipe files in places the library skips. */
async function kitchen(): Promise<string> {
  const root = await tempFolder()
  await put(root, 'shakshuka.cook', 'shakshuka.cook')
  await put(root, 'baking/banana-bread.recipe.json', 'banana-bread.recipe.json')
  await put(root, 'baking/tarts/lemon-tart.paprikarecipe', 'lemon-tart.paprikarecipe')
  await put(root, 'exports/recipe-box.paprikarecipes', 'recipe-box.paprikarecipes')
  await put(root, 'README.md', { text: '# Not a recipe' })
  for (const skipped of ['.git', 'node_modules/pkg', 'dist', 'build', 'out', 'target', '.hidden', 'coverage']) {
    await put(root, `${skipped}/skipped.cook`, { text: 'title: Skipped\n\nShould not be found.' })
  }
  await put(root, '.dotfile.cook', { text: 'Hidden file.' })
  return root
}

const WORKSPACE_ID = 'repo::kitchen'

function hostFor(path: string, hostId: string | null = 'local') {
  return mockHost({
    results: {
      'workspace.readContext': { workspaceId: WORKSPACE_ID, branch: 'main', displayName: 'Kitchen', terminals: [] },
      'workspace.list': {
        workspaces: [
          { id: 'other', kind: 'folder', name: 'Other', path: '/nowhere', branch: null, hostId: 'local' },
          { id: WORKSPACE_ID, kind: 'worktree', name: 'Kitchen', path, branch: 'main', hostId }
        ],
        truncated: false
      },
      'editor.open': { opened: true }
    }
  })
}

const opened = (host: MockHost) => host.callsOf('editor.open')

async function query(w: TestWorker, query = '', category: string | null = null, extra: object = {}): Promise<LibraryAnswer> {
  return (await w.request('library.query', { query, category, limit: 500, ...extra })) as LibraryAnswer
}

/** How many folders a full walk of `root` reads. */
async function walkedFolders(root: string): Promise<number> {
  const index = new RecipeIndex(root)
  await index.refresh()
  return index.lastScan?.folders ?? -1
}

/** Waits for the worker to post `library.changed` past `count` posts, after the change debounce. */
async function changed(w: TestWorker, count: number): Promise<void> {
  const until = Date.now() + 8000
  while (w.posts.filter((p) => p.event === 'library.changed').length <= count) {
    if (Date.now() > until) {
      throw new Error('the worker never posted library.changed')
    }
    await new Promise((resolve) => setTimeout(resolve, 25))
  }
}

test('indexes every recipe file under the workspace, skipping hidden, dependency and build folders', async () => {
  const root = await kitchen()
  worker = await mountWorker(main, { host: hostFor(root) })
  const answer = await query(worker)
  assert.equal(answer.state, 'ready')
  assert.deepEqual(answer.workspace, { id: WORKSPACE_ID, name: 'Kitchen', path: root })
  assert.equal(answer.files, 4)
  assert.equal(answer.recipes, 18, 'one each from three files and 15 from the archive')
  assert.ok(!answer.rows.some((r) => r.title === 'Skipped' || r.path.includes('skipped')))
  const paths = new Set(answer.rows.map((r) => r.path))
  assert.deepEqual([...paths].sort(), ['baking/banana-bread.recipe.json', 'baking/tarts/lemon-tart.paprikarecipe', 'exports/recipe-box.paprikarecipes', 'shakshuka.cook'])
  const titles = answer.rows.map((r) => r.title)
  assert.deepEqual(titles, [...titles].sort((a, b) => a.localeCompare(b)), 'sorted by title')
  assert.deepEqual(worker.refusals, [])
})

test('each recipe of an archive is its own row, marked with the archive', async () => {
  const root = await kitchen()
  worker = await mountWorker(main, { host: hostFor(root) })
  const answer = await query(worker)
  const fromArchive = answer.rows.filter((r) => r.archive)
  assert.equal(fromArchive.length, 15)
  assert.ok(fromArchive.every((r) => r.archive === 'recipe-box.paprikarecipes' && r.format === 'Paprika' && /#\d+$/.test(r.key)))
  const single = answer.rows.find((r) => r.path.endsWith('lemon-tart.paprikarecipe'))
  assert.equal(single?.archive, null, 'a single .paprikarecipe is not an archive')
  assert.deepEqual(single?.tags.length, Math.min(2, single?.tags.length ?? 0), 'at most two categories')
  assert.equal(answer.rows.find((r) => r.key === 'shakshuka.cook')?.format, 'Cooklang')
})

test('searches with the archive search: forgiving words, categories', async () => {
  const root = await kitchen()
  worker = await mountWorker(main, { host: hostFor(root) })
  const garbanzo = await query(worker, 'garbanzo')
  const titles = garbanzo.rows.map((r) => r.title)
  assert.deepEqual(titles.slice(0, 3), ['Chickpea and Spinach Curry', 'Crispy Chickpea Grain Bowls', 'Lemony Chickpea and Orzo Soup'], 'title matches first')
  assert.ok(titles.includes('Extra-Smooth Hummus'), 'then ingredients')
  assert.ok((await query(worker, 'chikpeas')).matched >= 2, 'a typo')
  const soup = await query(worker, '', 'Soup')
  assert.equal(soup.category, 'Soup')
  assert.ok(soup.matched > 0 && soup.matched < soup.recipes)
  assert.equal(soup.matched, soup.categories.find((c) => c.name === 'Soup')?.count)
  const gone = await query(worker, '', 'No such category')
  assert.equal(gone.category, null, 'a category that no longer exists is dropped')
  assert.equal(gone.matched, gone.recipes)
  const limited = (await worker.request('library.query', { query: '', category: null, limit: 5 })) as LibraryAnswer
  assert.equal(limited.rows.length, 5)
  assert.equal(limited.matched, 18)
})

test('caches by path, modification time and size: a refresh parses only what changed', async () => {
  const root = await kitchen()
  const index = new RecipeIndex(root)
  assert.equal(await index.refresh(), true)
  assert.deepEqual([index.lastScan?.files, index.lastScan?.parsed], [4, 4])
  const first = index.items.find((i) => i.relPath === 'shakshuka.cook')?.recipe

  assert.equal(await index.refresh(), false, 'nothing changed')
  assert.equal(index.lastScan?.parsed, 0)
  assert.equal(index.revision, 1)

  const tart = join(root, 'baking', 'tarts', 'lemon-tart.paprikarecipe')
  await utimes(tart, new Date(), new Date(Date.now() + 5000))
  assert.equal(await index.refresh(), true)
  assert.equal(index.lastScan?.parsed, 1, 'only the touched file')
  assert.equal(index.items.find((i) => i.relPath === 'shakshuka.cook')?.recipe, first, 'unchanged files keep their parse')

  await put(root, 'new/dal.cook', { text: '---\ntitle: Red lentil dal\ntags: [Dinner]\n---\n\nSimmer @red lentils{200%g}.' })
  await rm(join(root, 'shakshuka.cook'))
  assert.equal(await index.refresh(), true)
  assert.deepEqual([index.lastScan?.parsed, index.lastScan?.removed], [1, 1])
  assert.ok(index.items.some((i) => i.recipe.title === 'Red lentil dal'))
  assert.ok(!index.items.some((i) => i.relPath === 'shakshuka.cook'))
  assert.equal(index.revision, 3)
})

test('overlapping refreshes share one walk', async () => {
  const root = await kitchen()
  const index = new RecipeIndex(root)
  const [a, b, c] = await Promise.all([index.refresh(), index.refresh(), index.refresh()])
  assert.ok(a && b && c)
  assert.equal(index.revision, 1)
  assert.equal(index.items.length, 18)
})

test('a text file over the limit is a problem; an archive over it is read an entry at a time', async () => {
  const root = await tempFolder()
  await put(root, 'huge.cook', { text: 'Stir. '.repeat(Math.ceil((MAX_FILE_BYTES + 1) / 6)) })
  // Three recipes with 8 MB photos of noise, which gzip shrinks only to 6 MB: the archive is past the limit.
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
  let seed = 7
  const chars = new Uint8Array(8 * 1024 * 1024).map(() => alphabet.charCodeAt((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) >>> 26))
  const base64 = new TextDecoder().decode(chars)
  const entries = ['Bread', 'Butter', 'Jam'].map((name) => ({
    name: `${name}.paprikarecipe`,
    data: new Uint8Array(gzipSync(JSON.stringify({ name, ingredients: `1 ${name}`, photo_data: base64 })))
  }))
  await writeFile(join(root, 'big.paprikarecipes'), zip(entries))
  assert.ok((await stat(join(root, 'big.paprikarecipes'))).size > MAX_FILE_BYTES)
  const index = new RecipeIndex(root)
  await index.refresh()
  assert.deepEqual(index.items.map((i) => [i.recipe.title, i.recipe.image]), [['Bread', ''], ['Butter', ''], ['Jam', '']])
  assert.deepEqual(index.problems, [{ path: 'huge.cook', message: 'too large to index' }])
})

test('files that do not parse are listed as problems; the rest still index', async () => {
  const root = await kitchen()
  await put(root, 'broken.recipe.json', { text: '{ "@type": "Recipe", ' })
  worker = await mountWorker(main, { host: hostFor(root) })
  const answer = await query(worker)
  assert.equal(answer.recipes, 18)
  assert.equal(answer.problemCount, 1)
  assert.equal(answer.problems[0].path, 'broken.recipe.json')
  assert.ok(answer.problems[0].message)
})

test('only changes outside skipped places count; a name can’t tell a folder from a file', () => {
  assert.ok(mattersForIndex('soups/minestrone.cook'))
  assert.ok(mattersForIndex('Bread.Recipe.JSON'))
  assert.ok(mattersForIndex('new-folder'), 'may be a folder')
  assert.ok(mattersForIndex('recipes.old'), 'may be a folder too')
  assert.ok(mattersForIndex('README.md'), 'looked at on disk')
  assert.ok(!mattersForIndex('.git/index'))
  assert.ok(!mattersForIndex('node_modules/x/y.cook'))
  assert.ok(!mattersForIndex('dist\\menu.cook'))
  assert.ok(!mattersForIndex('.DS_Store'))
})

test('re-indexes when recipe files change on disk and tells the panel', async () => {
  const root = await kitchen()
  worker = await mountWorker(main, { host: hostFor(root) })
  const before = await query(worker)
  assert.deepEqual(
    watches.map((w) => [w.root, w.options]),
    [[root, { recursive: true, persistent: false }]],
    'watches the whole workspace folder'
  )
  await put(root, 'soups/miso.cook', { text: '---\ntitle: Miso soup\ntags: [Soup]\n---\n\nWhisk @white miso{2%tbsp} into @dashi{500%ml}.' })
  // What macOS reports for a new folder and the file in it.
  emit('rename', 'soups')
  emit('rename', 'soups/miso.cook')
  emit('change', 'soups/miso.cook')
  emit('change', 'README.md')
  await changed(worker, 0)
  const post = worker.posts.filter((p) => p.event === 'library.changed').at(-1)
  assert.deepEqual(post?.payload, { workspaceId: WORKSPACE_ID, revision: before.revision + 1 })
  const after = await query(worker, 'miso')
  assert.deepEqual(after.rows.map((r) => r.title), ['Miso soup'])
  assert.equal(after.recipes, before.recipes + 1)

  await rm(join(root, 'soups', 'miso.cook'))
  emit('rename', 'soups/miso.cook')
  await changed(worker, 1)
  assert.equal((await query(worker, 'miso')).matched, 0)
  assert.equal(worker.posts.filter((p) => p.event === 'library.changed').length, 2, 'one pass per settled burst')
})

test('a change the watcher cannot name walks the whole folder', async () => {
  const root = await kitchen()
  worker = await mountWorker(main, { host: hostFor(root) })
  const before = await query(worker)
  await put(root, 'baking/scones.cook', { text: '---\ntitle: Scones\n---\n\nRub @butter{50%g} into @flour{225%g}.' })
  emit('rename', null)
  await changed(worker, 0)
  assert.equal((await query(worker)).recipes, before.recipes + 1)
})

test('a refresh given changed paths looks only there', async () => {
  const root = await kitchen()
  for (let i = 0; i < 5; i++) {
    await put(root, `elsewhere/deep/${i}/x.txt`, { text: 'not a recipe' })
  }
  const index = new RecipeIndex(root)
  await index.refresh()
  const walked = index.lastScan?.folders ?? 0
  const first = index.items.find((i) => i.relPath === 'shakshuka.cook')?.recipe

  await put(root, 'soups/miso.cook', { text: '---\ntitle: Miso soup\n---\n\nWhisk @miso{2%tbsp}.' })
  await put(root, 'soups/winter/borscht.cook', { text: '---\ntitle: Borscht\n---\n\nGrate @beetroot{3}.' })
  assert.equal(await index.refresh(['soups', 'soups/miso.cook', 'soups\\winter']), true)
  assert.deepEqual([index.lastScan?.parsed, index.lastScan?.removed, index.lastScan?.folders], [2, 0, 2], 'walks the new folder only')
  assert.ok(walked > 8)
  assert.equal(index.fileCount, 6)
  assert.equal(index.items.find((i) => i.relPath === 'shakshuka.cook')?.recipe, first, 'the rest untouched')

  await utimes(join(root, 'shakshuka.cook'), new Date(), new Date(Date.now() + 5000))
  assert.equal(await index.refresh(['shakshuka.cook']), true)
  assert.deepEqual([index.lastScan?.parsed, index.lastScan?.folders], [1, 0])

  assert.equal(await index.refresh(['shakshuka.cook', 'README.md']), false, 'nothing new')

  await rm(join(root, 'soups'), { recursive: true })
  assert.equal(await index.refresh(['soups']), true)
  assert.deepEqual([index.lastScan?.removed, index.fileCount], [2, 4], 'a folder that went takes its recipes')
  assert.ok(!index.items.some((i) => i.relPath.startsWith('soups/')))

  await put(root, 'node_modules/pkg/hidden.cook', { text: 'Stir.' })
  await put(root, 'lunch/.secret.cook', { text: 'Stir.' })
  assert.equal(await index.refresh(['node_modules/pkg', 'lunch/.secret.cook']), false, 'skipped places stay skipped')
  assert.equal(index.fileCount, 4)
  assert.equal(index.revision, 4)
})

test('too many changed folders walk the whole folder; many changed files don’t', async () => {
  const root = await kitchen()
  const index = new RecipeIndex(root)
  await index.refresh()
  const files = Array.from({ length: MAX_CHANGED_PATHS * 2 }, (_, i) => `src/File${i}.java`)
  await Promise.all(files.map((f) => put(root, f, { text: 'class X {}' })))
  assert.equal(await index.refresh(['README.md', ...files, ...files.map((_, i) => `gone-${i}.cook`)]), false, 'no recipe among them')
  assert.equal(index.lastScan?.folders, 0, 'nothing walked')
  const folders = Array.from({ length: MAX_CHANGED_PATHS + 1 }, (_, i) => `shelf-${i}`)
  await Promise.all(folders.map((f) => put(root, `${f}/x.cook`, { text: 'Stir.' })))
  await index.refresh(folders)
  assert.equal(index.lastScan?.folders, await walkedFolders(root))
  assert.equal(index.fileCount, 4 + folders.length)
})

test('a folder with a dot in its name, moved in and out whole, is walked and dropped', async () => {
  const root = await kitchen()
  const away = await tempFolder()
  await put(away, 'recipes.old/stews/beef.cook', { text: '---\ntitle: Beef stew\n---\n\nBrown @beef{1%kg}.' })
  await put(away, 'recipes.old/notes.txt', { text: 'not a recipe' })
  const index = new RecipeIndex(root)
  await index.refresh()
  await rename(join(away, 'recipes.old'), join(root, 'recipes.old'))
  // A folder moved in is one event, for the folder.
  assert.equal(await index.refresh(['recipes.old']), true)
  assert.deepEqual([index.lastScan?.parsed, index.lastScan?.folders], [1, 2])
  assert.ok(index.items.some((i) => i.relPath === 'recipes.old/stews/beef.cook'))

  await rename(join(root, 'recipes.old'), join(away, 'recipes.old'))
  assert.equal(await index.refresh(['recipes.old']), true)
  assert.equal(index.lastScan?.removed, 1)
  assert.ok(!index.items.some((i) => i.recipe.title === 'Beef stew'))

  // A recipe folder replaced by a file of the same name.
  await put(root, 'menu.d/lunch.cook', { text: 'Stir.' })
  await index.refresh(['menu.d'])
  assert.equal(index.fileCount, 5)
  await rm(join(root, 'menu.d'), { recursive: true })
  await put(root, 'menu.d', { text: 'now a file' })
  assert.equal(await index.refresh(['menu.d']), true)
  assert.equal(index.fileCount, 4)

  // Hidden and skipped folders stay skipped, dotted or not.
  await put(root, '.cache.d/hidden.cook', { text: 'Stir.' })
  await put(root, 'node_modules/pkg.v2/hidden.cook', { text: 'Stir.' })
  assert.equal(await index.refresh(['.cache.d', 'node_modules/pkg.v2']), false)
  assert.equal(index.fileCount, 4)
})

test('the watcher reports a dotted folder moved in and out, and the panel hears of it', async () => {
  const root = await kitchen()
  const away = await tempFolder()
  await put(away, 'recipes.old/beef.cook', { text: '---\ntitle: Beef stew\n---\n\nBrown @beef{1%kg}.' })
  worker = await mountWorker(main, { host: hostFor(root) })
  const before = await query(worker)
  await rename(join(away, 'recipes.old'), join(root, 'recipes.old'))
  emit('rename', 'recipes.old')
  await changed(worker, 0)
  assert.deepEqual((await query(worker, 'beef')).rows.map((r) => r.path), ['recipes.old/beef.cook'])
  await rename(join(root, 'recipes.old'), join(away, 'recipes.old'))
  emit('rename', 'recipes.old')
  await changed(worker, 1)
  assert.equal((await query(worker)).recipes, before.recipes)
})

test('past the file limit the first files in path order are kept, whatever the read order', async () => {
  const root = await tempFolder()
  const all: string[] = []
  for (let f = 0; f < 12; f++) {
    for (let i = 0; i < 5; i++) {
      // Mixed case and a dash, which sort differently by plain code order.
      const rel = `${['shelf', 'Shelf', 'shelf-x'][f % 3]}${f}/sub/${i}.cook`
      all.push(rel)
    }
  }
  all.push('top.cook', 'a/b/c/deep.cook')
  await Promise.all(all.map((rel) => put(root, rel, { text: 'Stir.' })))
  const expected = [...all].sort(byPath).slice(0, 25)
  for (let run = 0; run < 5; run++) {
    const index = new RecipeIndex(root, { maxFiles: 25 })
    await index.refresh()
    assert.equal(index.truncated, true)
    assert.deepEqual(index.items.map((i) => i.relPath).sort(byPath), expected, `run ${run}`)
    assert.equal(index.keptThrough, expected.at(-1))
  }
  assert.deepEqual(['a-b/x.cook', 'A/z.cook', 'a/Z.cook', 'a/b/y.cook'].sort(byPath), ['a/b/y.cook', 'A/z.cook', 'a/Z.cook', 'a-b/x.cook'], 'folder by folder, A to Z ignoring case')
})

test('a truncated index tells the panel which file it read last', async () => {
  const root = await tempFolder()
  await Promise.all(['e.cook', 'b.cook', 'a.cook', 'c/d.cook'].map((rel) => put(root, rel, { text: 'Stir.' })))
  const index = new RecipeIndex(root, { maxFiles: 2 })
  await index.refresh()
  assert.deepEqual([index.truncated, index.keptThrough, index.fileCount], [true, 'b.cook', 2])
  await rm(join(root, 'a.cook'))
  assert.equal(await index.refresh(['a.cook']), true, 'a truncated index walks it all')
  assert.deepEqual([index.truncated, index.keptThrough], [true, 'c/d.cook'])
  await rm(join(root, 'b.cook'))
  assert.equal(await index.refresh(['b.cook']), true)
  assert.deepEqual([index.truncated, index.keptThrough, index.fileCount], [false, null, 2])
})

test('switching workspace indexes the new folder', async () => {
  const kitchenRoot = await kitchen()
  const bare = await tempFolder()
  await put(bare, 'only.cook', { text: '---\ntitle: Only one\n---\n\nStir.' })
  const host = mockHost({
    results: {
      'workspace.readContext': { workspaceId: 'a', branch: 'main', displayName: 'A', terminals: [] },
      'workspace.list': {
        workspaces: [
          { id: 'a', kind: 'folder', name: 'A', path: kitchenRoot, branch: null, hostId: null },
          { id: 'b', kind: 'folder', name: 'B', path: bare, branch: null, hostId: 'local' }
        ],
        truncated: false
      }
    }
  })
  worker = await mountWorker(main, { host })
  assert.equal((await query(worker)).recipes, 18)
  const b = await query(worker, '', null, { workspaceId: 'b' })
  assert.deepEqual([b.workspace?.id, b.recipes, b.rows[0].title], ['b', 1, 'Only one'])
  const none = await query(worker, '', null, { workspaceId: null })
  assert.equal(none.state, 'no-workspace')
})

test('switching back answers from the kept index at once, then catches up with changes made meanwhile', async () => {
  const kitchenRoot = await kitchen()
  const bare = await tempFolder()
  await put(bare, 'only.cook', { text: '---\ntitle: Only one\n---\n\nStir.' })
  const host = mockHost({
    results: {
      'workspace.readContext': { workspaceId: 'a', branch: 'main', displayName: 'A', terminals: [] },
      'workspace.list': {
        workspaces: [
          { id: 'a', kind: 'folder', name: 'A', path: kitchenRoot, branch: null, hostId: null },
          { id: 'b', kind: 'folder', name: 'B', path: bare, branch: null, hostId: 'local' }
        ],
        truncated: false
      }
    }
  })
  worker = await mountWorker(main, { host })
  const first = await query(worker, '', null, { workspaceId: 'a' })
  assert.deepEqual([first.recipes, first.updating], [18, false])
  await query(worker, '', null, { workspaceId: 'b' })
  assert.deepEqual(watches.filter((w) => !w.closed).map((w) => w.root), [bare])

  // Changed while B was focused: nothing watches A's folder.
  await put(kitchenRoot, 'soups/miso.cook', { text: '---\ntitle: Miso soup\n---\n\nWhisk @miso{2%tbsp}.' })
  await rm(join(kitchenRoot, 'shakshuka.cook'))
  const back = await query(worker, '', null, { workspaceId: 'a' })
  assert.deepEqual([back.recipes, back.revision, back.updating], [18, first.revision, true], 'the kept index, while it catches up')
  assert.deepEqual(watches.filter((w) => !w.closed).map((w) => w.root), [kitchenRoot])
  await changed(worker, 0)
  const caught = await query(worker, '', null, { workspaceId: 'a' })
  assert.deepEqual([caught.recipes, caught.updating], [18, false])
  assert.ok(caught.rows.some((r) => r.title === 'Miso soup'))
  assert.ok(!caught.rows.some((r) => r.path === 'shakshuka.cook'))
  assert.equal((await query(worker, '', null, { workspaceId: 'a' })).updating, false, 'staying put walks nothing')

  // Nothing changed while away: the catch-up still says it's done, and changes nothing.
  await query(worker, '', null, { workspaceId: 'b' })
  const again = await query(worker, '', null, { workspaceId: 'a' })
  assert.equal(again.updating, true)
  await changed(worker, 1)
  const after = await query(worker, '', null, { workspaceId: 'a' })
  assert.deepEqual([after.revision, after.updating], [caught.revision, false])
})

test('a folder workspace the panel can’t name is the focused one Orca tells the worker; asking again reads no list', async () => {
  const root = await kitchen()
  // A plain folder added to Orca, as Orca 1.4.287 names it to a worker; a panel hears no id for it
  const folderId = `f17b33e0-df09-4117-9583-de795389ce3b::${root}`
  const host = mockHost({
    results: {
      'workspace.readContext': { workspaceId: folderId, branch: '', displayName: 'Kitchen', terminals: [] },
      'workspace.list': {
        workspaces: [
          { id: 'identity:wt2:local:cb8d7efd-2461-4730-b188-cab694aa01f1', kind: 'worktree', name: 'main', project: 'Other', projectId: 'ddfbbf78', path: '/nowhere', branch: 'main', hostId: 'local' },
          { id: folderId, kind: 'folder', name: 'Kitchen', project: 'Kitchen', projectId: 'f17b33e0-df09-4117-9583-de795389ce3b', path: root, branch: null, hostId: 'local' }
        ],
        truncated: false
      }
    }
  })
  worker = await mountWorker(main, { host })
  const first = await query(worker)
  assert.deepEqual([first.state, first.workspace?.id, first.recipes], ['ready', folderId, 18])
  assert.equal(host.callsOf('workspace.list').length, 1)
  assert.equal((await query(worker, 'shakshuka')).rows[0].title, 'Shakshuka')
  assert.equal(host.callsOf('workspace.list').length, 1, 'the same focused workspace: no list read')
})

test('says why when there is no workspace, or it is on another machine', async () => {
  worker = await mountWorker(main, { host: mockHost({ results: { 'workspace.readContext': null } }) })
  assert.equal((await query(worker)).state, 'no-workspace')
  await worker.deactivate()
  worker = await mountWorker(main, { host: hostFor('/home/someone/recipes', 'ssh:box') })
  const remote = await query(worker)
  assert.equal(remote.state, 'remote')
  assert.match(remote.message, /another machine/)
})

test('an empty folder answers ready with no recipes', async () => {
  const root = await tempFolder()
  worker = await mountWorker(main, { host: hostFor(root) })
  const answer = await query(worker)
  assert.deepEqual([answer.state, answer.files, answer.recipes, answer.rows.length], ['ready', 0, 0, 0])
})

test('opens a recipe file in the editor', async () => {
  const root = await kitchen()
  const host = hostFor(root)
  worker = await mountWorker(main, { host })
  await query(worker)
  assert.deepEqual(await worker.request('library.open', { key: 'baking/banana-bread.recipe.json' }), { opened: true, message: '' })
  assert.deepEqual(opened(host), [{ workspaceId: WORKSPACE_ID, path: 'baking/banana-bread.recipe.json' }])
  assert.equal(worker.posts.filter((p) => p.event === 'library.select').length, 0)
  const gone = (await worker.request('library.open', { key: 'nope.cook' })) as { opened: boolean; message: string }
  assert.equal(gone.opened, false)
  assert.match(gone.message, /no longer/)
  assert.deepEqual(worker.refusals, [])
})

test('opens an archive at the recipe: the editor asks which, once', async () => {
  const root = await kitchen()
  const host = hostFor(root)
  worker = await mountWorker(main, { host })
  const answer = await query(worker, 'minestrone')
  const row = answer.rows[0]
  assert.equal(row.archive, 'recipe-box.paprikarecipes')
  await worker.request('library.open', { key: row.key })
  const archive = join(root, 'exports', 'recipe-box.paprikarecipes')
  assert.deepEqual(opened(host), [{ workspaceId: WORKSPACE_ID, path: 'exports/recipe-box.paprikarecipes' }])
  const pick = { size: (await stat(archive)).size, index: Number(row.key.split('#')[1]), title: row.title }
  assert.deepEqual(worker.posts.find((p) => p.event === 'library.select')?.payload, pick)
  assert.equal(await worker.request('library.selection', { size: pick.size + 1 }), null, 'another archive')
  assert.deepEqual(await worker.request('library.selection', { size: pick.size }), pick)
  assert.equal(await worker.request('library.selection', { size: pick.size }), null, 'used once')
})

test('answers print.fonts with the three bundled faces as base64, read from assets/fonts', async () => {
  worker = await mountWorker(main, { host: hostFor(await tempFolder()) })
  const { fonts } = (await worker.request('print.fonts', {})) as { fonts: { file: string; weight: number; style: string; base64: string }[] }
  assert.deepEqual(
    fonts.map((f) => `${f.file} ${f.weight} ${f.style}`),
    ['eb-garamond-latin-400-normal.woff2 400 normal', 'eb-garamond-latin-400-italic.woff2 400 italic', 'eb-garamond-latin-600-normal.woff2 600 normal']
  )
  for (const font of fonts) {
    const file = await readFile(fileURLToPath(new URL(`../assets/fonts/${font.file}`, import.meta.url)))
    assert.equal(font.base64, toBase64(file), font.file)
  }
  assert.ok(JSON.stringify(fonts).length < 1024 * 1024, 'fits a worker answer')
})

test('lists recipes with markup problems apart from unreadable files, filters to them, and opens one in Edit', async () => {
  const root = await kitchen()
  const text = '---\ntitle: Pretzel Buns\n---\n\nBake for 15 to ~{18%minutes}.\n\nAdd @almond butter (optional){1.5%tsp}.\n'
  const pretzel = await put(root, 'breads/pretzel.cook', { text })
  await put(root, 'broken.recipe.json', { text: '{ not json' })
  const host = hostFor(root)
  worker = await mountWorker(main, { host })
  const answer = await query(worker)
  assert.equal(answer.problemCount, 1, 'the unreadable file stays its own list')
  assert.equal(answer.markupProblemCount, 1, 'shakshuka.cook has none')
  assert.deepEqual(answer.markupProblems, [{ key: 'breads/pretzel.cook', path: 'breads/pretzel.cook', message: 'Range outside the timer: did you mean ~{15-18%minutes}?' }])
  const only = await query(worker, '', null, { problems: true })
  assert.deepEqual(only.rows.map((r) => r.path), ['breads/pretzel.cook'])
  assert.equal(only.matched, 1)
  assert.equal((await query(worker, 'shakshuka', null, { problems: true })).matched, 0, 'the filter combines with search')
  await worker.request('library.open', { key: 'breads/pretzel.cook', edit: true })
  assert.deepEqual(opened(host), [{ workspaceId: WORKSPACE_ID, path: 'breads/pretzel.cook' }])
  const pick = { size: (await stat(pretzel)).size, index: 0, title: 'Pretzel Buns', edit: true }
  assert.deepEqual(worker.posts.find((p) => p.event === 'library.select')?.payload, pick, 'an open tab hears it')
  assert.deepEqual(await worker.request('library.selection', { size: pick.size }), pick, 'an opening tab asks')
  // Fixed on disk, the recipe leaves the list.
  await writeFile(pretzel, '---\ntitle: Pretzel Buns\n---\n\nBake for ~{15-18%minutes}.\n\nAdd @?almond butter{1.5%tsp}.\n')
  assert.equal((await query(worker, '', null, { rescan: true })).markupProblemCount, 0)
  assert.deepEqual(worker.refusals, [])
})

test('New recipe writes <name>.cook titled with the name at the top and opens it, never overwriting', async () => {
  const root = await tempFolder()
  const host = hostFor(root)
  worker = await mountWorker(main, { host })
  assert.equal((await query(worker)).recipes, 0)
  assert.deepEqual(await worker.request('library.create', { name: '  Weeknight dal ' }), { opened: true, path: 'Weeknight dal.cook', message: '' })
  // Only the title: the card opens it in Edit mode to fill in the rest.
  assert.equal(await readFile(join(root, 'Weeknight dal.cook'), 'utf8'), '---\ntitle: Weeknight dal\n---\n')
  assert.deepEqual(await worker.request('library.create', { name: 'Weeknight dal' }), {
    opened: false,
    path: 'Weeknight dal.cook',
    message: 'Weeknight dal.cook already exists. Pick another name.'
  })
  // Characters a file name can't hold leave the name; the title keeps them.
  assert.deepEqual(await worker.request('library.create', { name: 'Soup: the sequel' }), { opened: true, path: 'Soup the sequel.cook', message: '' })
  assert.deepEqual(await worker.request('library.create', { name: '   ' }), { opened: false, path: '', message: 'Type a name for the recipe.' })
  assert.deepEqual(opened(host), [
    { workspaceId: WORKSPACE_ID, path: 'Weeknight dal.cook' },
    { workspaceId: WORKSPACE_ID, path: 'Soup the sequel.cook' }
  ])
  const answer = await query(worker)
  assert.equal(answer.recipes, 2)
  assert.deepEqual(answer.rows.map((r) => r.title), ['Soup: the sequel', 'Weeknight dal'])
})

test('a folder of 3,000 recipe files indexes in a few seconds and re-walks without parsing', async () => {
  const root = await tempFolder()
  const writes: Promise<string>[] = []
  for (let i = 0; i < 3000; i++) {
    const text = `---\ntitle: Recipe ${i}\ntags: [Batch ${i % 7}]\n---\n\nMix @flour{${i % 500}%g} with @water{200%ml} and bake for ~{${20 + (i % 30)}%minutes}.\n`
    writes.push(put(root, `shelf-${i % 40}/recipe-${i}.cook`, { text }))
  }
  await Promise.all(writes)
  const index = new RecipeIndex(root)
  let started = Date.now()
  await index.refresh()
  const first = Date.now() - started
  assert.equal(index.items.length, 3000)
  started = Date.now()
  await index.refresh()
  const again = Date.now() - started
  assert.equal(index.lastScan?.parsed, 0)
  assert.ok(first < 10000, `first index took ${first} ms`)
  assert.ok(again < 2000, `a re-walk took ${again} ms`)
})

// ---------------------------------------------------------------- names for the Edit view's completions

test('lists the workspace’s ingredient and cookware names with how many recipes use each, without a panel query first', async () => {
  const root = await kitchen()
  worker = await mountWorker(main, { host: hostFor(root) })
  const names = (await worker.request('library.names', {})) as LibraryNames
  assert.equal(names.state, 'ready')
  assert.ok(names.revision > 0)
  assert.deepEqual(names.cookware, [{ name: 'frying pan', count: 1 }, { name: 'wooden spoon', count: 1 }])
  const ingredients = new Map(names.ingredients.map((n) => [n.name, n.count]))
  for (const name of ['olive oil', 'chopped tomatoes', 'feta', 'bread']) {
    assert.ok(ingredients.has(name), `${name} from shakshuka.cook`)
  }
  assert.ok(names.ingredients.length > 20, 'and the JSON and Paprika recipes’ ingredients')
  assert.ok(names.ingredients.every((n) => isMarkupName(n.name)), 'only names a mention can hold')
  const counts = names.ingredients.map((n) => n.count)
  assert.deepEqual(counts, [...counts].sort((a, b) => b - a), 'most used first')
  assert.deepEqual(worker.refusals, [])
})

test('names: says why there are none when there is no workspace, or it is on another machine', async () => {
  worker = await mountWorker(main, { host: mockHost({ results: { 'workspace.readContext': null } }) })
  assert.deepEqual(await worker.request('library.names', {}), { state: 'no-workspace', revision: 0, ingredients: [], cookware: [], recipes: [] })
  await worker.deactivate()
  worker = await mountWorker(main, { host: hostFor('/home/someone/recipes', 'ssh:box') })
  assert.equal(((await worker.request('library.names', {})) as LibraryNames).state, 'remote')
})

test('names count recipes, not mentions; spellings differing in case or accents are one name, written as most recipes write it', () => {
  const recipe = (ingredients: string[], cookware: string[] = []): Recipe => ({
    ...emptyRecipe(),
    ingredientSections: [{ id: 's', title: '', items: ingredients.map((name, i) => ({ id: `${i}`, quantity: '', unit: '', name, note: '', optional: false, fixed: false, quantityEditable: true })) }],
    cookware
  })
  const names = main.namesOf([recipe(['Salt', 'salt', 'crème fraîche'], ['Pot']), recipe(['salt', 'creme fraiche', 'St. Agur'], ['pot']), recipe(['salt', '  olive   oil '], ['Pot', 'POT'])])
  assert.deepEqual(names, {
    ingredients: [{ name: 'salt', count: 3, units: [] }, { name: 'creme fraiche', count: 2, units: [] }, { name: 'olive oil', count: 1, units: [] }],
    cookware: [{ name: 'Pot', count: 3 }]
  })
})

test('names list the units each ingredient is given, counted per recipe, a summed amount’s mentions each counted', () => {
  const item = (name: string, unit: string, parts?: string[]) => ({ id: name, quantity: '1', unit, name, note: '', optional: false, fixed: false, quantityEditable: true, ...(parts ? { parts: parts.map((u) => ({ quantity: '1', unit: u, fixed: false })) } : {}) })
  const recipe = (...items: ReturnType<typeof item>[]): Recipe => ({ ...emptyRecipe(), ingredientSections: [{ id: 's', title: '', items }] })
  const names = main.namesOf([
    recipe(item('flour', 'cups'), item('Flour', 'cups')),
    recipe(item('flour', 'g')),
    recipe(item('flour', 'cups', ['cups', 'tbsp'])),
    recipe(item('flour', 'Cups'), item('salt', ''))
  ])
  assert.deepEqual(names.ingredients, [
    { name: 'flour', count: 4, units: [{ name: 'cups', count: 3 }, { name: 'g', count: 1 }, { name: 'tbsp', count: 1 }] },
    { name: 'salt', count: 1, units: [] }
  ])
})

test('the names answer lists units per ingredient from the workspace’s files', async () => {
  const root = await kitchen()
  worker = await mountWorker(main, { host: hostFor(root) })
  const names = (await worker.request('library.names', {})) as LibraryNames
  const units = (name: string) => names.ingredients.find((n) => n.name === name)?.units.map((u) => u.name)
  assert.deepEqual(units('olive oil'), ['tbsp'])
  assert.deepEqual(units('chopped tomatoes'), ['g'])
  assert.ok(names.ingredients.every((n) => n.units.length <= main.MAX_UNITS))
})
