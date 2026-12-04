import { copyFile, mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, assert, mockHost, mountWorker, test, type MockHost, type TestWorker } from 'orca/testing'
import * as main from '../library/worker'
import { placeFor, Uploads, writeConversion } from '../library/convert'
import { CONVERT_CHUNK, type ConvertPlace, type LibraryAnswer } from '../library/protocol'
import type { LibraryItem } from '../library/scan'
import { base64Pieces, convertInWorkspace, placeText, type Bridge } from '../editor/convert'
import { convertBase, convertForWorkspace, convertRecipe, fromBase64, photoOf, toBase64 } from '../src/convert'
import { paprika } from '../src/formats/paprika'
import type { Recipe } from '../src/model'

const sampleUrl = (name: string) => new URL(`../samples/${name}`, import.meta.url)
const sampleBytes = (name: string) => new Uint8Array(readFileSync(sampleUrl(name)))

const folders: string[] = []
let worker: TestWorker | undefined

// No real file watching: these tests look at what Convert writes, not at the watcher.
main.fileWatcher.watch = (() => {
  const handle = { close: () => undefined, on: () => handle }
  return handle
}) as unknown as typeof main.fileWatcher.watch

afterEach(async () => {
  await worker?.deactivate()
  worker = undefined
  for (const folder of folders.splice(0)) {
    await rm(folder, { recursive: true, force: true })
  }
})

async function tempFolder(): Promise<string> {
  const folder = await mkdtemp(join(tmpdir(), 'recipe-convert-'))
  folders.push(folder)
  return folder
}

async function put(root: string, relPath: string, sample: string): Promise<void> {
  const path = join(root, ...relPath.split('/'))
  await mkdir(join(path, '..'), { recursive: true })
  await copyFile(fileURLToPath(sampleUrl(sample)), path)
}

const WORKSPACE_ID = 'repo::kitchen'

function hostFor(path: string | null, hostId: string | null = 'local'): MockHost {
  return mockHost({
    results: {
      'workspace.readContext': path ? { workspaceId: WORKSPACE_ID, branch: 'main', displayName: 'Kitchen', terminals: [] } : null,
      'workspace.list': {
        workspaces: path ? [{ id: WORKSPACE_ID, kind: 'worktree', name: 'Kitchen', path, branch: 'main', hostId }] : [],
        truncated: false
      },
      'editor.open': { opened: true }
    }
  })
}

/** The frame's `orca.plugin`, answered by the mounted worker; it records every request. */
function bridgeTo(w: TestWorker, sent: { name: string; input: unknown }[] = []): Bridge {
  return {
    request: async (name, input) => {
      sent.push({ name, input })
      return w.request(name as 'convert.place', input as never)
    }
  }
}

async function paprikaFile(name: string): Promise<{ recipes: Recipe[]; size: number }> {
  const bytes = sampleBytes(name)
  const file = await paprika.parse(bytes)
  return { recipes: file.recipes, size: bytes.length }
}

const opened = (host: MockHost) => host.callsOf('editor.open')

test('a typed name loses the target’s extension and the characters a file name can’t hold', () => {
  assert.equal(convertBase('Lemon Tart', 'cooklang'), 'Lemon Tart')
  assert.equal(convertBase('  Lemon Tart.cook ', 'cooklang'), 'Lemon Tart')
  assert.equal(convertBase('Lemon Tart.COOK', 'cooklang'), 'Lemon Tart')
  assert.equal(convertBase('Lemon Tart.recipe.json', 'schema-org'), 'Lemon Tart')
  assert.equal(convertBase('Lemon Tart.json', 'schema-org'), 'Lemon Tart')
  assert.equal(convertBase('Lemon Tart.cook', 'schema-org'), 'Lemon Tart.cook', 'another format’s extension is part of the name')
  assert.equal(convertBase('Soup: the sequel', 'cooklang'), 'Soup the sequel')
  assert.equal(convertBase('../up/and away', 'cooklang'), 'up and away', 'no way out of the folder')
  for (const nothing of ['', '   ', '...', '.cook', ' . ']) {
    assert.equal(convertBase(nothing, 'cooklang'), '', JSON.stringify(nothing))
  }
})

test('Cooklang keeps the photo as a file beside the recipe; JSON does what Save as does', async () => {
  const { recipes } = await paprikaFile('lemon-tart.paprikarecipe')
  const recipe = recipes[0]
  const photo = photoOf(recipe)
  assert.ok(photo, 'the sample has a photo')
  const cook = convertForWorkspace(recipe, 'cooklang', 'Lemon Tart')
  assert.deepEqual(cook.photo?.bytes, photo.bytes)
  assert.equal(cook.photo?.extension, '.png', 'the sample’s photo is a PNG; Cooklang takes .jpg or .png')
  assert.ok(!cook.notices.some((n) => /Save as → Photo/.test(n)), 'no notice to save the photo by hand')
  assert.ok(convertRecipe(recipe, 'cooklang').notices.some((n) => /Save as → Photo/.test(n)), 'Save as still says so')
  const json = convertForWorkspace(recipe, 'schema-org', 'Lemon Tart')
  assert.equal(json.photo, null)
  assert.equal(json.text, convertRecipe(recipe, 'schema-org').text)
})

test('base64 pieces stay under Orca’s message limit and join back to the bytes', () => {
  const bytes = new Uint8Array(150001).map((_, i) => (i * 31) % 256)
  const pieces = base64Pieces(bytes)
  assert.equal(pieces.length, Math.ceil(bytes.length / ((CONVERT_CHUNK / 4) * 3)))
  assert.ok(pieces.every((p) => p.length <= CONVERT_CHUNK))
  const back = pieces.map(fromBase64)
  assert.deepEqual(new Uint8Array(back.flatMap((b) => [...b])), bytes)
  assert.deepEqual(base64Pieces(new Uint8Array()), [])
  assert.equal(toBase64(new TextEncoder().encode('Crème brûlée')), btoa(String.fromCharCode(...new TextEncoder().encode('Crème brûlée'))))
})

function item(relPath: string, index: number, title: string): LibraryItem {
  return { key: `${relPath}#${index}`, path: `/w/${relPath}`, relPath, format: 'paprika', formatLabel: 'Paprika', index, archive: relPath.split('/').pop() ?? null, recipe: { title } as Recipe }
}

test('the new file goes beside the Paprika file of the same size with the same title there', () => {
  const sizes: Record<string, number> = { 'exports/box.paprikarecipes': 1200, 'old/box.paprikarecipes': 1200, 'other.paprikarecipes': 999, 'tarts/tart.paprikarecipe': 50 }
  const sizeOf = (i: LibraryItem) => sizes[i.relPath]
  const items = [item('exports/box.paprikarecipes', 0, 'Dal'), item('exports/box.paprikarecipes', 1, 'Soup'), item('other.paprikarecipes', 1, 'Soup'), item('tarts/tart.paprikarecipe', 0, 'Tart')]
  const found = placeFor(items, sizeOf, { size: 1200, index: 1, title: 'Soup' }, null)
  assert.deepEqual(found, { folder: 'exports', beside: 'exports/box.paprikarecipes', reason: 'found' })
  assert.deepEqual(placeFor(items, sizeOf, { size: 50, index: 0, title: 'Tart' }, null), { folder: 'tarts', beside: 'tarts/tart.paprikarecipe', reason: 'found' })
  const missing: ConvertPlace = { folder: '', beside: null, reason: 'missing' }
  assert.deepEqual(placeFor(items, sizeOf, { size: 1201, index: 1, title: 'Soup' }, null), missing, 'another size')
  assert.deepEqual(placeFor(items, sizeOf, { size: 1200, index: 0, title: 'Soup' }, null), missing, 'the title is elsewhere in the file')
  assert.deepEqual(placeFor(items, sizeOf, { size: 1200, index: 1, title: 'Soups' }, null), missing, 'another title')
  // A copy in another folder: the panel's last pick decides, else the top level.
  const copies = [...items, item('old/box.paprikarecipes', 1, 'Soup')]
  assert.deepEqual(placeFor(copies, sizeOf, { size: 1200, index: 1, title: 'Soup' }, null), { folder: '', beside: null, reason: 'several' })
  assert.deepEqual(placeFor(copies, sizeOf, { size: 1200, index: 1, title: 'Soup' }, 'old/box.paprikarecipes'), { folder: 'old', beside: 'old/box.paprikarecipes', reason: 'picked' })
  assert.deepEqual(placeFor(copies, sizeOf, { size: 1200, index: 1, title: 'Soup' }, 'other.paprikarecipes'), { folder: '', beside: null, reason: 'several' }, 'a pick of another file')
})

test('the helper text names the file, where it goes and why', () => {
  const beside: ConvertPlace = { folder: 'exports', beside: 'exports/box.paprikarecipes', reason: 'found' }
  assert.equal(placeText(beside, 'cooklang', 'Soup', null), 'Saved as exports/Soup.cook, beside box.paprikarecipes.')
  assert.equal(placeText(beside, 'cooklang', 'Soup.cook', '.jpg'), 'Saved as exports/Soup.cook, beside box.paprikarecipes. Its photo goes beside it as Soup.jpg.')
  assert.equal(placeText(beside, 'schema-org', 'Soup', null), 'Saved as exports/Soup.recipe.json, beside box.paprikarecipes.')
  assert.equal(placeText({ folder: '', beside: 'box.paprikarecipes', reason: 'found' }, 'cooklang', 'Soup', null), 'Saved as Soup.cook, beside box.paprikarecipes.')
  assert.equal(placeText({ folder: '', beside: null, reason: 'missing' }, 'cooklang', 'Soup', null), 'Saved as Soup.cook at the workspace’s top level.')
  assert.equal(placeText({ folder: '', beside: null, reason: 'several' }, 'cooklang', 'Soup', null), 'Saved as Soup.cook at the workspace’s top level: copies of this file sit in more than one folder.')
  assert.equal(placeText(beside, 'cooklang', '  ', null), 'Goes beside box.paprikarecipes.')
})

test('Convert to Cooklang writes the recipe and its photo beside the Paprika file and opens it', async () => {
  const root = await tempFolder()
  await put(root, 'baking/tarts/lemon-tart.paprikarecipe', 'lemon-tart.paprikarecipe')
  const host = hostFor(root)
  worker = await mountWorker(main, { host })
  const sent: { name: string; input: unknown }[] = []
  const via = bridgeTo(worker, sent)
  const { recipes, size } = await paprikaFile('lemon-tart.paprikarecipe')
  const recipe = recipes[0]
  const source = { size, index: 0, title: recipe.title }

  assert.deepEqual(await worker.request('convert.place', source), {
    place: { folder: 'baking/tarts', beside: 'baking/tarts/lemon-tart.paprikarecipe', reason: 'found' },
    workspace: 'Kitchen',
    message: ''
  })
  const result = await convertInWorkspace(recipe, 'cooklang', recipe.title, source, via)
  const expected = convertForWorkspace(recipe, 'cooklang', 'Lemon Tart')
  assert.deepEqual(result, { opened: true, path: 'baking/tarts/Lemon Tart.cook', photo: 'baking/tarts/Lemon Tart.png', message: '', notices: expected.notices })
  assert.equal(await readFile(join(root, 'baking/tarts/Lemon Tart.cook'), 'utf8'), expected.text)
  assert.deepEqual(new Uint8Array(await readFile(join(root, 'baking/tarts/Lemon Tart.png'))), photoOf(recipe)?.bytes)
  assert.deepEqual(opened(host), [{ workspaceId: WORKSPACE_ID, path: 'baking/tarts/Lemon Tart.cook' }])
  assert.deepEqual(sent.map((s) => s.name), ['convert.start', 'convert.part', 'convert.part', 'convert.finish'])
  assert.deepEqual(worker.refusals, [])

  // The Recipes panel lists it.
  const answer = (await worker.request('library.query', { query: '', category: null, limit: 50 })) as LibraryAnswer
  assert.deepEqual(answer.rows.map((r) => `${r.title} (${r.format}) ${r.path}`).sort(), [
    'Lemon Tart (Cooklang) baking/tarts/Lemon Tart.cook',
    'Lemon Tart (Paprika) baking/tarts/lemon-tart.paprikarecipe'
  ])
})

test('a name in use is refused before anything is sent, the recipe’s or its photo’s', async () => {
  const root = await tempFolder()
  await put(root, 'lemon-tart.paprikarecipe', 'lemon-tart.paprikarecipe')
  await writeFile(join(root, 'Lemon Tart.cook'), 'mine')
  await writeFile(join(root, 'Tart.png'), 'my photo')
  const host = hostFor(root)
  worker = await mountWorker(main, { host })
  const sent: { name: string; input: unknown }[] = []
  const via = bridgeTo(worker, sent)
  const { recipes, size } = await paprikaFile('lemon-tart.paprikarecipe')
  const source = { size, index: 0, title: recipes[0].title }
  const none = { opened: false, notices: [] }
  assert.deepEqual(await convertInWorkspace(recipes[0], 'cooklang', 'Lemon Tart', source, via), {
    ...none,
    path: 'Lemon Tart.cook',
    photo: 'Lemon Tart.png',
    message: 'Lemon Tart.cook already exists. Pick another name.'
  })
  assert.deepEqual(await convertInWorkspace(recipes[0], 'cooklang', 'Tart', source, via), { ...none, path: 'Tart.cook', photo: 'Tart.png', message: 'Tart.png already exists. Pick another name.' })
  assert.deepEqual(await convertInWorkspace(recipes[0], 'cooklang', ' .cook ', source, via), { ...none, path: '', photo: null, message: 'Type a name for the file.' })
  assert.deepEqual(sent.map((s) => s.name), ['convert.start', 'convert.start'], 'no pieces sent, and no request for an empty name')
  assert.equal(await readFile(join(root, 'Lemon Tart.cook'), 'utf8'), 'mine')
  assert.equal(await readFile(join(root, 'Tart.png'), 'utf8'), 'my photo')
  assert.deepEqual(opened(host), [])
  if (await caseInsensitive(root)) {
    // macOS and Windows folders: another case is the same name.
    assert.deepEqual(await convertInWorkspace(recipes[0], 'cooklang', 'lemon tart', source, via), {
      ...none,
      path: 'lemon tart.cook',
      photo: 'lemon tart.png',
      message: 'lemon tart.cook already exists. Pick another name.'
    })
  }
  // JSON has no photo file, so only the recipe's name counts.
  const json = await convertInWorkspace(recipes[0], 'schema-org', 'Tart', source, via)
  assert.deepEqual([json.opened, json.path, json.photo], [true, 'Tart.recipe.json', null])
})

async function caseInsensitive(root: string): Promise<boolean> {
  await writeFile(join(root, 'Case-Probe'), '')
  return stat(join(root, 'case-probe')).then(() => true, () => false)
}

test('Convert to JSON from an archive goes beside the archive, with no photo file', async () => {
  const root = await tempFolder()
  await put(root, 'exports/recipe-box.paprikarecipes', 'recipe-box.paprikarecipes')
  const host = hostFor(root)
  worker = await mountWorker(main, { host })
  const { recipes, size } = await paprikaFile('recipe-box.paprikarecipes')
  const index = recipes.findIndex((r) => r.title === 'Chocolate Olive Oil Cake')
  assert.ok(index > 0)
  const recipe = recipes[index]
  assert.ok(photoOf(recipe), 'this one has a photo')
  const result = await convertInWorkspace(recipe, 'schema-org', 'Olive oil cake', { size, index, title: recipe.title }, bridgeTo(worker))
  assert.deepEqual([result.opened, result.path, result.photo], [true, 'exports/Olive oil cake.recipe.json', null])
  assert.equal(await readFile(join(root, 'exports/Olive oil cake.recipe.json'), 'utf8'), convertRecipe(recipe, 'schema-org').text)
  assert.deepEqual(opened(host), [{ workspaceId: WORKSPACE_ID, path: 'exports/Olive oil cake.recipe.json' }])
})

test('Convert in a folder workspace writes into the folder', async () => {
  const root = await tempFolder()
  await put(root, 'lemon-tart.paprikarecipe', 'lemon-tart.paprikarecipe')
  // A plain folder added to Orca, as Orca 1.4.287 names it to a worker
  const folderId = `f17b33e0-df09-4117-9583-de795389ce3b::${root}`
  const host = mockHost({
    results: {
      'workspace.readContext': { workspaceId: folderId, branch: '', displayName: 'Recipes', terminals: [] },
      'workspace.list': {
        workspaces: [{ id: folderId, kind: 'folder', name: 'Recipes', project: 'Recipes', projectId: 'f17b33e0-df09-4117-9583-de795389ce3b', path: root, branch: null, hostId: 'local' }],
        truncated: false
      },
      'editor.open': { opened: true }
    }
  })
  worker = await mountWorker(main, { host })
  const { recipes, size } = await paprikaFile('lemon-tart.paprikarecipe')
  const result = await convertInWorkspace(recipes[0], 'cooklang', 'Lemon Tart', { size, index: 0, title: recipes[0].title }, bridgeTo(worker))
  assert.deepEqual([result.opened, result.path, result.message], [true, 'Lemon Tart.cook', ''])
  assert.equal(await readFile(join(root, 'Lemon Tart.cook'), 'utf8'), convertForWorkspace(recipes[0], 'cooklang', 'Lemon Tart').text)
  assert.deepEqual(opened(host), [{ workspaceId: folderId, path: 'Lemon Tart.cook' }])
})

test('a file the index doesn’t have, or copies in several folders, go at the top level unless the panel opened one', async () => {
  const root = await tempFolder()
  await put(root, 'a/recipe-box.paprikarecipes', 'recipe-box.paprikarecipes')
  await put(root, 'b/recipe-box.paprikarecipes', 'recipe-box.paprikarecipes')
  const host = hostFor(root)
  worker = await mountWorker(main, { host })
  const { recipes, size } = await paprikaFile('recipe-box.paprikarecipes')
  const source = { size, index: 2, title: recipes[2].title }
  const place = async (s = source) => ((await worker!.request('convert.place', s)) as { place: ConvertPlace }).place
  assert.deepEqual(await place(), { folder: '', beside: null, reason: 'several' })
  assert.deepEqual(await place({ ...source, size: size + 1 }), { folder: '', beside: null, reason: 'missing' })
  // Opening one from the Recipes panel picks it.
  const rows = ((await worker.request('library.query', { query: recipes[2].title, category: null, limit: 50 })) as LibraryAnswer).rows
  const row = rows.find((r) => r.path === 'b/recipe-box.paprikarecipes' && r.title === recipes[2].title)
  assert.ok(row)
  await worker.request('library.open', { key: row.key })
  assert.deepEqual(await place(), { folder: 'b', beside: 'b/recipe-box.paprikarecipes', reason: 'picked' })
  const result = await convertInWorkspace(recipes[2], 'cooklang', 'Picked', source, bridgeTo(worker))
  assert.equal(result.path, 'b/Picked.cook')
  const missing = await convertInWorkspace(recipes[2], 'cooklang', 'Missing', { ...source, size: 7 }, bridgeTo(worker))
  assert.equal(missing.path, 'Missing.cook')
})

test('the worker indexes the workspace to place the file when the panel never has', async () => {
  const root = await tempFolder()
  await put(root, 'tarts/lemon-tart.paprikarecipe', 'lemon-tart.paprikarecipe')
  worker = await mountWorker(main, { host: hostFor(root) })
  const { recipes, size } = await paprikaFile('lemon-tart.paprikarecipe')
  assert.deepEqual(await worker.request('convert.place', { size, index: 0, title: recipes[0].title }), {
    place: { folder: 'tarts', beside: 'tarts/lemon-tart.paprikarecipe', reason: 'found' },
    workspace: 'Kitchen',
    message: ''
  })
})

test('without a workspace on this computer Convert says why and writes nothing', async () => {
  const source = { size: 1, index: 0, title: 'x' }
  const recipe = { ...(await paprikaFile('lemon-tart.paprikarecipe')).recipes[0] }
  worker = await mountWorker(main, { host: hostFor(null) })
  assert.match(((await worker.request('convert.place', source)) as { message: string }).message, /^Open a workspace first/)
  assert.match((await convertInWorkspace(recipe, 'cooklang', 'x', source, bridgeTo(worker))).message, /^Open a workspace first/)
  await worker.deactivate()
  const root = await tempFolder()
  worker = await mountWorker(main, { host: hostFor(root, 'ssh-box') })
  const answer = (await worker.request('convert.start', { ...source, target: 'cooklang', name: 'x', textBytes: 1, photo: null })) as { id: string | null; message: string }
  assert.equal(answer.id, null)
  assert.match(answer.message, /another machine/)
  assert.match(answer.message, /Save as…/)
  // Outside Orca's frame there's no worker to ask.
  assert.match((await convertInWorkspace(recipe, 'cooklang', 'x', source)).message, /desktop app/)
})

test('a big photo goes in pieces under the limit, and a rate-limited piece is sent again', async () => {
  const root = await tempFolder()
  worker = await mountWorker(main, { host: hostFor(root) })
  const photo = new Uint8Array(300000).map((_, i) => (i * 7 + 3) % 256)
  const base = (await paprikaFile('lemon-tart.paprikarecipe')).recipes[0]
  const recipe: Recipe = { ...base, title: 'Big photo', image: `data:image/jpeg;base64,${toBase64(photo)}` }
  const sent: { name: string; input: unknown }[] = []
  const inner = bridgeTo(worker, sent)
  let refused = 0
  const via: Bridge = {
    request: async (name, input) => {
      if (name === 'convert.part' && refused < 2) {
        refused++
        throw Object.assign(new Error('too many panel requests'), { code: 'rate_limited' })
      }
      return inner.request(name, input)
    }
  }
  const result = await convertInWorkspace(recipe, 'cooklang', 'Big photo', { size: 3, index: 0, title: 'Big photo' }, via)
  assert.equal(result.opened, true)
  assert.deepEqual(new Uint8Array(await readFile(join(root, 'Big photo.jpg'))), photo)
  const parts = sent.filter((s) => s.name === 'convert.part')
  assert.ok(parts.length >= 8, `${parts.length} pieces`)
  assert.ok(sent.every((s) => JSON.stringify(s).length < 60 * 1024), 'every request under Orca’s 64 KiB')
  assert.equal(refused, 2)
})

test('uploads refuse more than announced, finish only when complete, and expire', () => {
  let now = 0
  const uploads = new Uploads<string>(() => now)
  const paths = { path: 'a.cook', photo: null }
  const piece = toBase64(new TextEncoder().encode('abc'))
  const id = uploads.start('w', paths, { textBytes: 3, photo: null })
  assert.throws(() => uploads.finish(id), /never arrived/)
  const id2 = uploads.start('w', paths, { textBytes: 2, photo: null })
  assert.throws(() => uploads.part(id2, 'recipe', piece), /longer than announced/)
  const id3 = uploads.start('w', paths, { textBytes: 3, photo: null })
  assert.equal(uploads.part(id3, 'recipe', piece), 3)
  assert.deepEqual(uploads.finish(id3), { to: 'w', paths, recipe: new TextEncoder().encode('abc'), photo: null })
  assert.throws(() => uploads.finish(id3), /dropped/)
  const id4 = uploads.start('w', paths, { textBytes: 3, photo: null })
  now += 6 * 60 * 1000
  assert.throws(() => uploads.part(id4, 'recipe', piece), /dropped/)
  assert.throws(() => uploads.start('w', paths, { textBytes: 65 * 1024 * 1024, photo: null }), /too large/)
  assert.throws(() => uploads.start('w', paths, { textBytes: 1, photo: { extension: '.exe', bytes: 1 } }), /can’t be saved/)
})

test('writing is both files or neither, never over an existing one', async () => {
  const root = await tempFolder()
  const recipe = new TextEncoder().encode('recipe')
  const photo = new Uint8Array([1, 2, 3])
  assert.equal(await writeConversion(root, { path: 'A.cook', photo: 'A.jpg' }, recipe, photo), null)
  assert.deepEqual(new Uint8Array(await readFile(join(root, 'A.jpg'))), photo)
  await writeFile(join(root, 'B.jpg'), 'taken')
  assert.equal(await writeConversion(root, { path: 'B.cook', photo: 'B.jpg' }, recipe, photo), 'B.jpg')
  assert.equal(await stat(join(root, 'B.cook')).then(() => true, () => false), false, 'the recipe written first is taken back')
  assert.equal(await writeConversion(root, { path: 'A.cook', photo: null }, recipe, null), 'A.cook')
  assert.equal(await readFile(join(root, 'A.cook'), 'utf8'), 'recipe')
})
