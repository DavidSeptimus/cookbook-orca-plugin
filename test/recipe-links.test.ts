// Links between recipes: Cooklang's recipe references (`@./sauces/Hollandaise{150%g}`), read by
// the reader, resolved by the worker against the open recipe's own file (src/recipe-links.ts,
// library/links.ts), and completed after `@./` in Edit (src/completion.ts).
import { readFileSync } from 'node:fs'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, assert, mockHost, mountWorker, test, type TestWorker } from 'orca/testing'
import * as main from '../library/worker'
import type { LibraryAnswer, LibraryNames, RecipeLinks } from '../library/protocol'
import { usedText } from '../library/panel'
import { applyInsertion, completionContext, insertion, rankReferences } from '../src/completion'
import { stepIngredients, stepParts } from '../src/cook'
import { applyCooklangEdit, parseCooklang } from '../src/formats/cooklang'
import { recipeIssues } from '../src/formats/cooklang/issues'
import { ingredientView } from '../src/ingredient-view'
import { allSteps, editableName, type Ingredient } from '../src/model'
import {
  identifyRecipe,
  LINK_REASONS,
  normalizePath,
  rankRecipes,
  referenceCandidates,
  relativeReference,
  resolveFromAll,
  resolveReference
} from '../src/recipe-links'
import { fingerprintText } from '../src/tab-memory'

// ---------------------------------------------------------------- the reader

const BENEDICT = `---
title: Eggs Benedict
servings: 2
---

Toast @../basics/English Muffins{2} and poach the @eggs{4}.

Spoon @./sauces/Hollandaise{150%g} over each, with @./sides/Slaw{1%bowl} on the side.

Finish with @./sauces/Missing Relish{} and @../../Outside{}.
`

test('a name that starts with ./ or ../ is a recipe reference: the card shows its last segment, and keeps the path', () => {
  const recipe = parseCooklang(BENEDICT).recipes[0]
  const items = recipe.ingredientSections.flatMap((s) => s.items)
  const hollandaise = items.find((i) => i.name === 'Hollandaise')
  assert.equal(hollandaise?.reference, './sauces/Hollandaise')
  assert.equal(hollandaise?.quantity, '150')
  assert.equal(hollandaise?.unit, 'g')
  assert.equal(items.find((i) => i.name === 'English Muffins')?.reference, '../basics/English Muffins')
  assert.equal(items.find((i) => i.name === 'eggs')?.reference, undefined)
  const part = stepParts(allSteps(recipe)[1].tokens, 'orig').find((p) => p.kind === 'ingredient')
  assert.deepEqual(part && part.kind === 'ingredient' ? [part.name, part.reference] : null, ['Hollandaise', './sauces/Hollandaise'])
  assert.deepEqual(stepIngredients(recipe, allSteps(recipe)[1]).map((u) => u.reference), ['./sauces/Hollandaise', './sides/Slaw'])
})

test('a slash inside a name is not a reference (survey: swede/rutabaga, and/or, 8 1/2" pans)', () => {
  // Real fragments from the survey of 1,301 recipes; none of them is a reference.
  const recipe = parseCooklang('Add @swede/rutabaga{1.5%cups} and @raisins and/or nuts{1%cup} to the #8 1/2" x 4 1/2" loaf pan{}.').recipes[0]
  const items = recipe.ingredientSections.flatMap((s) => s.items)
  assert.deepEqual(items.map((i) => [i.name, i.reference]), [['swede/rutabaga', undefined], ['raisins and/or nuts', undefined]])
})

test('a reference and an ingredient of the same name are two rows', () => {
  const recipe = parseCooklang('Stir @Hollandaise{1%tbsp} into @./sauces/Hollandaise{150%g}.').recipes[0]
  assert.deepEqual(recipe.ingredientSections[0].items.map((i) => [i.name, i.quantity, i.reference ?? '']), [['Hollandaise', '1', ''], ['Hollandaise', '150', './sauces/Hollandaise']])
})

test('a reference’s amount scales and converts like any ingredient’s; the referenced recipe itself is not scaled', () => {
  const item = parseCooklang(BENEDICT).recipes[0].ingredientSections[0].items.find((i) => i.name === 'Hollandaise')
  assert.ok(item)
  assert.equal(ingredientView(item, 2, 'orig').amount.text, '300 g')
  assert.equal(ingredientView(item, 0.5, 'orig').amount.text, '75 g')
})

// ---------------------------------------------------------------- editing a reference's row

const SAUCED = 'Spoon @./sauces/Hollandaise{150%g}(warm) over each, then more @&./sauces/Hollandaise{}.\n'

function row(text: string, name: string): Ingredient {
  const item = parseCooklang(text).recipes[0].ingredientSections.flatMap((s) => s.items).find((i) => i.name === name)
  assert.ok(item, name)
  return item
}

/** The step text after the Edit row of `name` is saved with `change`. */
function saveRow(text: string, name: string, change: Partial<Ingredient>): string {
  const item = row(text, name)
  const value = { quantity: item.quantity, unit: item.unit, name: editableName(item), note: item.note, ...change }
  return applyCooklangEdit(text, { kind: 'ingredient.update', id: item.id, value: { quantity: value.quantity, unit: value.unit, name: value.name, note: value.note } })
}

test('a reference’s name field holds its path, and saving it unchanged changes nothing', () => {
  assert.equal(editableName(row(SAUCED, 'Hollandaise')), './sauces/Hollandaise')
  assert.equal(saveRow(SAUCED, 'Hollandaise', {}), SAUCED)
  // A caller sending the name the card shows doesn't drop the link either.
  assert.equal(saveRow(SAUCED, 'Hollandaise', { name: 'Hollandaise' }), SAUCED)
  assert.equal(saveRow(SAUCED, 'Hollandaise', { name: '' }), SAUCED)
})

test('renaming a reference edits its path; amounts and notes stay, every mention follows', () => {
  assert.equal(saveRow(SAUCED, 'Hollandaise', { name: './sauces/Béarnaise' }), 'Spoon @./sauces/Béarnaise{150%g}(warm) over each, then more @&./sauces/Béarnaise{}.\n')
  assert.equal(saveRow(SAUCED, 'Hollandaise', { name: '../basics/Hollandaise' }), 'Spoon @../basics/Hollandaise{150%g}(warm) over each, then more @&../basics/Hollandaise{}.\n')
  // Only a name: the reference keeps its folder, never quietly turning into a plain ingredient.
  const bearnaise = saveRow(SAUCED, 'Hollandaise', { name: 'Béarnaise' })
  assert.equal(bearnaise, 'Spoon @./sauces/Béarnaise{150%g}(warm) over each, then more @&./sauces/Béarnaise{}.\n')
  const item = row(bearnaise, 'Béarnaise')
  assert.deepEqual([item.reference, item.quantity, item.unit, item.note], ['./sauces/Béarnaise', '150', 'g', 'warm'])
})

test('a reference’s amount and note change in its row, its path kept', () => {
  assert.equal(saveRow(SAUCED, 'Hollandaise', { quantity: '200' }), 'Spoon @./sauces/Hollandaise{200%g}(warm) over each, then more @&./sauces/Hollandaise{}.\n')
  assert.equal(saveRow(SAUCED, 'Hollandaise', { note: 'kept warm' }), 'Spoon @./sauces/Hollandaise{150%g}(kept warm) over each, then more @&./sauces/Hollandaise{}.\n')
})

test('a rename to a path that leads nowhere stays a reference, shown as plain text with its reason', () => {
  const text = saveRow(SAUCED, 'Hollandaise', { name: './sauces/Mornay' })
  assert.equal(row(text, 'Mornay').reference, './sauces/Mornay')
  const has = (p: string) => p === 'sauces/Hollandaise.cook'
  assert.deepEqual(resolveReference('Benedict.cook', './sauces/Mornay', has), { path: null, reason: LINK_REASONS.missing })
})

test('a plain ingredient renamed to start with ./ or ../ becomes a reference, amount and note kept', () => {
  const butter = 'Melt @butter{150%g}(soft) and add @salt.\n'
  const linked = saveRow(butter, 'butter', { name: './Brown Butter' })
  assert.equal(linked, 'Melt @./Brown Butter{150%g}(soft) and add @salt.\n')
  assert.deepEqual([row(linked, 'Brown Butter').reference, row(linked, 'Brown Butter').quantity, row(linked, 'Brown Butter').note], ['./Brown Butter', '150', 'soft'])
  // A bare word gets the braces a reference needs.
  assert.equal(saveRow(butter, 'salt', { name: '../pantry/Smoked Salt' }), 'Melt @butter{150%g}(soft) and add @../pantry/Smoked Salt{}.\n')
  // And back: a plain name typed over a plain one stays plain.
  assert.equal(saveRow(butter, 'butter', { name: 'ghee' }), 'Melt @ghee{150%g}(soft) and add @salt.\n')
  // Adding a new ingredient by its path makes a reference too.
  const added = applyCooklangEdit(butter, { kind: 'ingredient.add', sectionId: 'section:0', stepId: 'step:0', value: { quantity: '2', unit: 'tbsp', name: './sauces/Hollandaise', note: '' } })
  assert.equal(row(added, 'Hollandaise').reference, './sauces/Hollandaise')
})

// ---------------------------------------------------------------- paths

test('a reference is relative to its recipe’s folder; .. climbs, and above the top is outside', () => {
  assert.deepEqual(referenceCandidates('dinners/Eggs Benedict.cook', './sauces/Hollandaise'), ['dinners/sauces/Hollandaise.cook', 'dinners/sauces/Hollandaise.recipe.json'])
  assert.deepEqual(referenceCandidates('dinners/Eggs Benedict.cook', '../basics/English Muffins'), ['basics/English Muffins.cook', 'basics/English Muffins.recipe.json'])
  assert.deepEqual(referenceCandidates('Top.cook', './Pesto'), ['Pesto.cook', 'Pesto.recipe.json'])
  assert.equal(referenceCandidates('dinners/Eggs Benedict.cook', '../../Outside'), null)
  assert.equal(referenceCandidates('Top.cook', '../Pesto'), null)
  assert.equal(normalizePath('a/./b/../c'), 'a/c')
})

test('a reference with an extension is tried only as written', () => {
  assert.deepEqual(referenceCandidates('a/b.cook', './c.cook'), ['a/c.cook'])
  assert.deepEqual(referenceCandidates('a/b.cook', './Slaw.recipe.json'), ['a/Slaw.recipe.json'])
  assert.deepEqual(referenceCandidates('a/b.cook', './notes.txt'), ['a/notes.txt.cook', 'a/notes.txt.recipe.json'])
})

test('resolving: .cook first, then .recipe.json, then one file differing only in case; else why not', () => {
  const files = new Set(['sauces/Hollandaise.cook', 'sauces/Hollandaise.recipe.json', 'sides/Slaw.recipe.json', 'basics/english muffins.cook'])
  const has = (p: string) => files.has(p)
  const caseless = (p: string) => [...files].filter((f) => f.toLowerCase() === p.toLowerCase())
  assert.deepEqual(resolveReference('Benedict.cook', './sauces/Hollandaise', has), { path: 'sauces/Hollandaise.cook' })
  assert.deepEqual(resolveReference('Benedict.cook', './sides/Slaw', has), { path: 'sides/Slaw.recipe.json' })
  assert.deepEqual(resolveReference('Benedict.cook', './basics/English Muffins', has, caseless), { path: 'basics/english muffins.cook' })
  assert.deepEqual(resolveReference('Benedict.cook', './basics/English Muffins', has), { path: null, reason: LINK_REASONS.missing })
  assert.deepEqual(resolveReference('Benedict.cook', '../Outside', has), { path: null, reason: LINK_REASONS.outside })
})

test('identical copies in several folders resolve when every copy agrees, else say so', () => {
  const has = (p: string) => ['a/Sauce.cook', 'b/Sauce.cook', 'Shared.cook'].includes(p)
  const resolve = (from: string, ref: string) => resolveReference(from, ref, has)
  assert.deepEqual(resolveFromAll(['a/Dish.cook', 'b/Dish.cook'], './Sauce', resolve), { path: null, reason: LINK_REASONS.ambiguous })
  assert.deepEqual(resolveFromAll(['a/Dish.cook', 'b/Dish.cook'], '../Shared', resolve), { path: 'Shared.cook' })
  assert.deepEqual(resolveFromAll([], './Sauce', resolve), { path: null, reason: LINK_REASONS.unknownSelf })
})

test('the open recipe is found by its text: the earlier answer, an exact match, the last opened of copies, or most lines after edits', () => {
  const benedict = fingerprintText(BENEDICT)
  const other = fingerprintText('title: Pancakes\n\nWhisk @flour{200%g} and @milk{300%ml}.\n')
  const files = [
    { relPath: 'dinners/Eggs Benedict.cook', hash: benedict.hash, lines: benedict.lines },
    { relPath: 'Pancakes.cook', hash: other.hash, lines: other.lines }
  ]
  assert.deepEqual(identifyRecipe(benedict, files), { paths: ['dinners/Eggs Benedict.cook'], how: 'exact' })
  assert.deepEqual(identifyRecipe(other, files, 'dinners/Eggs Benedict.cook'), { paths: ['dinners/Eggs Benedict.cook'], how: 'hint' })
  // A hint for a file no longer indexed (renamed) is ignored.
  assert.deepEqual(identifyRecipe(benedict, files, 'gone.cook'), { paths: ['dinners/Eggs Benedict.cook'], how: 'exact' })
  const copies = [...files, { relPath: 'old/Eggs Benedict.cook', hash: benedict.hash, lines: benedict.lines }]
  assert.deepEqual(identifyRecipe(benedict, copies).paths, ['dinners/Eggs Benedict.cook', 'old/Eggs Benedict.cook'])
  assert.deepEqual(identifyRecipe(benedict, copies, null, 'old/Eggs Benedict.cook').paths, ['old/Eggs Benedict.cook'])
  const edited = fingerprintText(BENEDICT.replace('poach the @eggs{4}', 'poach the @eggs{6}'))
  assert.deepEqual(identifyRecipe(edited, files), { paths: ['dinners/Eggs Benedict.cook'], how: 'similar' })
  assert.deepEqual(identifyRecipe(fingerprintText('Something else entirely.'), files), { paths: [], how: 'none' })
})

test('a recipe refers to another by ./ in its folder and below, ../ above, without .cook', () => {
  assert.equal(relativeReference('dinners/Eggs Benedict.cook', 'dinners/sauces/Hollandaise.cook'), './sauces/Hollandaise')
  assert.equal(relativeReference('dinners/Eggs Benedict.cook', 'basics/English Muffins.cook'), '../basics/English Muffins')
  assert.equal(relativeReference('a/b/c/Deep.cook', 'Top.cook'), '../../../Top')
  assert.equal(relativeReference('Top.cook', 'a/Pesto.cook'), './a/Pesto')
  assert.equal(relativeReference('Top.cook', 'sides/Slaw.recipe.json'), './sides/Slaw')
  // A .cook of the same name would win without the extension.
  assert.equal(relativeReference('Top.cook', 'sides/Slaw.recipe.json', (p) => p === 'sides/Slaw.cook'), './sides/Slaw.recipe.json')
})

// ---------------------------------------------------------------- completions

const WORKSPACE_RECIPES = [
  { path: 'basics/English Muffins.cook', title: 'English Muffins' },
  { path: 'dinners/Eggs Benedict.cook', title: 'Eggs Benedict' },
  { path: 'dinners/sauces/Hollandaise.cook', title: 'Hollandaise Sauce' },
  { path: 'dinners/sides/Slaw.recipe.json', title: 'Slaw' },
  { path: 'odd/Curly {braces}.cook', title: 'Odd' }
]

test('typing @./ or @../ is a recipe reference being typed; the path runs to the caret', () => {
  const at = (text: string) => completionContext(text, text.length)
  assert.deepEqual(at('Spoon @./'), { kind: 'recipe', query: './', start: 7, end: 9, braced: false })
  assert.deepEqual(at('Toast @../bas'), { kind: 'recipe', query: '../bas', start: 7, end: 13, braced: false })
  assert.equal(at('Spoon @./sauces/Hol')?.query, './sauces/Hol')
  assert.equal(at('Spoon @?./')?.kind, 'recipe')
  // Not a reference: a plain ingredient, an email, a comment.
  assert.equal(at('Spoon @sau')?.kind, 'ingredient')
  assert.equal(at('me@./x'), null)
  assert.equal(at('-- see @./'), null)
  const inside = 'Spoon @./sauces/Hol{150%g}'
  assert.deepEqual(completionContext(inside, 13), { kind: 'recipe', query: './sauc', start: 7, end: 19, braced: true })
})

test('completions offer the workspace’s recipes relative to this one, with titles, never itself; none until the file is known', () => {
  const self = 'dinners/Eggs Benedict.cook'
  assert.deepEqual(rankRecipes('./', self, WORKSPACE_RECIPES).map((r) => r.path), ['./sauces/Hollandaise', './sides/Slaw', '../basics/English Muffins'])
  assert.deepEqual(rankRecipes('./sau', self, WORKSPACE_RECIPES), [{ path: './sauces/Hollandaise', title: 'Hollandaise Sauce' }])
  assert.deepEqual(rankRecipes('../', self, WORKSPACE_RECIPES).map((r) => r.path), ['../basics/English Muffins', './sauces/Hollandaise', './sides/Slaw'])
  // Words typed after ./ find a path or title anywhere.
  assert.deepEqual(rankRecipes('./muffin', self, WORKSPACE_RECIPES).map((r) => r.path), ['../basics/English Muffins'])
  assert.deepEqual(rankReferences('./', null, WORKSPACE_RECIPES), [])
  const [first] = rankReferences('./sau', self, WORKSPACE_RECIPES)
  assert.deepEqual([first.name, first.detail, first.source], ['./sauces/Hollandaise', 'Hollandaise Sauce', 'link'])
})

test('accepting a recipe inserts its path without the extension and {} with the caret inside', () => {
  const text = 'Spoon @./sau over each.'
  const ctx = completionContext(text, 12)
  assert.ok(ctx)
  const ins = insertion(ctx, './sauces/Hollandaise')
  assert.equal(applyInsertion(text, ins), 'Spoon @./sauces/Hollandaise{} over each.')
  assert.equal(ins.caret, 'Spoon @./sauces/Hollandaise{'.length)
  const braced = 'Spoon @./sau{150%g}'
  const inBraces = completionContext(braced, 12)
  assert.ok(inBraces)
  assert.equal(applyInsertion(braced, insertion(inBraces, './sauces/Hollandaise')), 'Spoon @./sauces/Hollandaise{150%g}')
})

// ---------------------------------------------------------------- the worker

const folders: string[] = []
let worker: TestWorker | undefined

afterEach(async () => {
  await worker?.deactivate()
  worker = undefined
  for (const folder of folders.splice(0)) {
    await rm(folder, { recursive: true, force: true })
  }
})

async function put(root: string, relPath: string, text: string): Promise<void> {
  const path = join(root, ...relPath.split('/'))
  await mkdir(join(path, '..'), { recursive: true })
  await writeFile(path, text)
}

const json = (name: string) => JSON.stringify({ '@context': 'https://schema.org', '@type': 'Recipe', name, recipeIngredient: ['1 cabbage'], recipeInstructions: 'Shred.' })

/** A workspace of recipes in nested folders, linking to each other, with a hidden folder the library skips. */
async function linked(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'recipe-links-'))
  folders.push(root)
  await put(root, 'dinners/Eggs Benedict.cook', BENEDICT)
  await put(root, 'dinners/sauces/Hollandaise.cook', '---\ntitle: Hollandaise Sauce\n---\n\nWhisk @egg yolks{3} with @butter{150%g}.\n')
  await put(root, 'dinners/sides/Slaw.recipe.json', json('Slaw'))
  await put(root, 'basics/English Muffins.cook', '---\ntitle: English Muffins\n---\n\nMix @flour{500%g}.\n')
  await put(root, 'Pesto Pasta.cook', 'Toss @pasta{200%g} with @./.drafts/Pesto{3%tbsp} and @./Pesto Pasta{}.\n')
  await put(root, '.drafts/Pesto.cook', 'Blend @basil{1%bunch}.\n')
  return root
}

function hostFor(path: string) {
  return mockHost({
    results: {
      'workspace.readContext': { workspaceId: 'repo::kitchen', branch: 'main', displayName: 'Kitchen', terminals: [] },
      'workspace.list': { workspaces: [{ id: 'repo::kitchen', kind: 'folder', name: 'Kitchen', path, branch: null, hostId: 'local' }], truncated: false },
      'editor.open': { opened: true }
    }
  })
}

async function links(w: TestWorker, text: string, self?: string | null): Promise<RecipeLinks> {
  const doc = fingerprintText(text)
  const references = [...text.matchAll(/@[&?+-]*(\.{1,2}\/[^{@#~]*)\{/g)].map((m) => m[1].trim())
  return (await w.request('recipe.links', { doc: { hash: doc.hash, lines: doc.lines }, self, references })) as RecipeLinks
}

test('the worker finds the open recipe’s file and where each reference leads, or why not', async () => {
  const root = await linked()
  worker = await mountWorker(main, { host: hostFor(root) })
  const answer = await links(worker, BENEDICT)
  assert.equal(answer.self, 'dinners/Eggs Benedict.cook')
  assert.equal(answer.how, 'exact')
  assert.deepEqual(answer.links.map((l) => [l.reference, l.path, l.title, l.reason]), [
    ['../basics/English Muffins', 'basics/English Muffins.cook', 'English Muffins', ''],
    ['./sauces/Hollandaise', 'dinners/sauces/Hollandaise.cook', 'Hollandaise Sauce', ''],
    ['./sides/Slaw', 'dinners/sides/Slaw.recipe.json', 'Slaw', ''],
    ['./sauces/Missing Relish', null, '', LINK_REASONS.missing],
    ['../../Outside', null, '', LINK_REASONS.outside]
  ])
})

test('a link to a recipe the library skips (a hidden folder) is found on disk; a recipe may link to itself', async () => {
  const root = await linked()
  worker = await mountWorker(main, { host: hostFor(root) })
  const answer = await links(worker, 'Toss @pasta{200%g} with @./.drafts/Pesto{3%tbsp} and @./Pesto Pasta{}.\n')
  assert.equal(answer.self, 'Pesto Pasta.cook')
  assert.deepEqual(answer.links.map((l) => l.path), ['.drafts/Pesto.cook', 'Pesto Pasta.cook'])
})

test('after unsaved edits the earlier answer’s file is kept; a document the workspace doesn’t have can’t follow links', async () => {
  const root = await linked()
  worker = await mountWorker(main, { host: hostFor(root) })
  const edited = BENEDICT.replace('Toast', 'Lightly toast').replace('@eggs{4}', '@eggs{6}')
  assert.equal((await links(worker, edited)).self, 'dinners/Eggs Benedict.cook', 'most lines match')
  const rewritten = 'Something else: @./sauces/Hollandaise{1%cup}.\n'
  assert.equal((await links(worker, rewritten, 'dinners/Eggs Benedict.cook')).links[0].path, 'dinners/sauces/Hollandaise.cook')
  const stranger = await links(worker, rewritten)
  assert.equal(stranger.self, null)
  assert.deepEqual(stranger.links.map((l) => [l.path, l.reason]), [[null, LINK_REASONS.unknownSelf]])
})

test('following a link opens the recipe in Orca’s editor; a path that left, or isn’t a recipe, doesn’t', async () => {
  const root = await linked()
  const host = hostFor(root)
  worker = await mountWorker(main, { host })
  assert.deepEqual(await worker.request('recipe.follow', { path: 'dinners/sauces/Hollandaise.cook' }), { opened: true, message: '' })
  assert.deepEqual(host.callsOf('editor.open'), [{ workspaceId: 'repo::kitchen', path: 'dinners/sauces/Hollandaise.cook' }])
  assert.equal(((await worker.request('recipe.follow', { path: 'dinners/sauces/Gone.cook' })) as { opened: boolean }).opened, false)
  assert.equal(((await worker.request('recipe.follow', { path: '../etc/passwd' })) as { opened: boolean }).opened, false)
  assert.equal(((await worker.request('recipe.follow', { path: 'README.md' })) as { opened: boolean }).opened, false)
  assert.equal(host.callsOf('editor.open').length, 1)
})

test('copies of a recipe in two folders: the one Orca last opened for the plugin settles which file it is', async () => {
  const root = await linked()
  await put(root, 'old/Eggs Benedict.cook', BENEDICT)
  await put(root, 'old/sauces/Hollandaise.cook', 'An older hollandaise.\n')
  worker = await mountWorker(main, { host: hostFor(root) })
  const before = await links(worker, BENEDICT)
  assert.equal(before.self, null)
  assert.deepEqual(before.links.find((l) => l.reference === './sauces/Hollandaise'), { reference: './sauces/Hollandaise', path: null, title: '', reason: LINK_REASONS.ambiguous })
  // Both copies lead to the same muffins.
  assert.equal(before.links.find((l) => l.reference === '../basics/English Muffins')?.path, 'basics/English Muffins.cook')
  await worker.request('recipe.follow', { path: 'old/Eggs Benedict.cook' })
  const after = await links(worker, BENEDICT)
  assert.equal(after.self, 'old/Eggs Benedict.cook')
  assert.equal(after.links.find((l) => l.reference === './sauces/Hollandaise')?.path, 'old/sauces/Hollandaise.cook')
})

test('library.names lists the Cooklang and JSON recipes for completions, by path, with titles, empty when it has none', async () => {
  const root = await linked()
  worker = await mountWorker(main, { host: hostFor(root) })
  const names = (await worker.request('library.names', {})) as LibraryNames
  assert.deepEqual(names.recipes, [
    { path: 'basics/English Muffins.cook', title: 'English Muffins' },
    { path: 'dinners/Eggs Benedict.cook', title: 'Eggs Benedict' },
    { path: 'dinners/sauces/Hollandaise.cook', title: 'Hollandaise Sauce' },
    { path: 'dinners/sides/Slaw.recipe.json', title: 'Slaw' },
    { path: 'Pesto Pasta.cook', title: '' }
  ])
})

test('the Recipes panel’s rows say how many other recipes link to each one', async () => {
  const root = await linked()
  await put(root, 'brunch/Eggs Florentine.cook', 'Spoon @../dinners/sauces/Hollandaise{100%g} over the @spinach{200%g}.\n')
  worker = await mountWorker(main, { host: hostFor(root) })
  const answer = (await worker.request('library.query', { query: '', category: null, limit: 500 })) as LibraryAnswer
  const used = Object.fromEntries(answer.rows.map((r) => [r.path, r.usedIn ?? 0]))
  assert.equal(used['dinners/sauces/Hollandaise.cook'], 2)
  assert.equal(used['basics/English Muffins.cook'], 1)
  assert.equal(used['dinners/sides/Slaw.recipe.json'], 1)
  // Itself, and a file the index skips, don't count.
  assert.equal(used['Pesto Pasta.cook'], 0)
  assert.equal(used['dinners/Eggs Benedict.cook'], 0)
  assert.equal(usedText({ usedIn: 2 }), 'Used in 2 recipes')
  assert.equal(usedText({ usedIn: 1 }), 'Used in 1 recipe')
  assert.equal(usedText({}), '')
})

// ---------------------------------------------------------------- the samples

const SAMPLES = fileURLToPath(new URL('../samples/', import.meta.url))
const sampleText = (relPath: string) => readFileSync(new URL(`../samples/${relPath}`, import.meta.url), 'utf8')

test('samples: eggs-benedict.cook links to sauces/hollandaise.cook, and neither has a markup problem', async () => {
  const benedict = sampleText('eggs-benedict.cook')
  for (const path of ['eggs-benedict.cook', 'sauces/hollandaise.cook']) {
    assert.deepEqual(recipeIssues(sampleText(path)), [], path)
    assert.deepEqual(parseCooklang(sampleText(path)).warnings, [], path)
  }
  // One row for the sauce, though the last step uses it again.
  const references = parseCooklang(benedict).recipes[0].ingredientSections.flatMap((s) => s.items).filter((i) => i.reference)
  assert.deepEqual(references.map((i) => [i.name, i.reference, i.quantity, i.unit]), [['hollandaise', './sauces/hollandaise', '150', 'g']])
  worker = await mountWorker(main, { host: hostFor(SAMPLES) })
  const answer = await links(worker, benedict)
  assert.equal(answer.self, 'eggs-benedict.cook')
  assert.deepEqual(answer.links.map((l) => [l.reference, l.path, l.title, l.reason]), [['./sauces/hollandaise', 'sauces/hollandaise.cook', 'Hollandaise', '']])
  assert.deepEqual(await worker.request('recipe.follow', { path: 'sauces/hollandaise.cook' }), { opened: true, message: '' })
  const names = (await worker.request('library.names', {})) as LibraryNames
  assert.ok(rankRecipes('./', 'eggs-benedict.cook', names.recipes).some((r) => r.path === './sauces/hollandaise' && r.title === 'Hollandaise'))
  assert.deepEqual(rankRecipes('./sau', 'eggs-benedict.cook', names.recipes), [{ path: './sauces/hollandaise', title: 'Hollandaise' }])
  const rows = ((await worker.request('library.query', { query: '', category: null, limit: 500 })) as LibraryAnswer).rows
  assert.equal(usedText(rows.find((r) => r.path === 'sauces/hollandaise.cook') ?? {}), 'Used in 1 recipe')
})
