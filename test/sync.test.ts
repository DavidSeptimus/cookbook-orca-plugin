import { assert, mockEditorHost, test } from 'orca/testing'
import { readFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { RecipeController } from '../editor/controller'
import { startBytes, startText } from '../editor/sync'
import { cooklang, paprika, schemaOrg } from '../src/formats'
import { merge3 } from '../src/merge'

const cook = readFileSync(new URL('../samples/shakshuka.cook', import.meta.url), 'utf8')
const json = readFileSync(new URL('../samples/banana-bread.recipe.json', import.meta.url), 'utf8')

async function open(adapter: typeof cooklang, text: string, options?: { readOnly?: boolean }) {
  const host = mockEditorHost({ text }, options)
  const session = await startText(adapter)
  const controller = new RecipeController(adapter, session)
  return {
    host,
    session,
    controller,
    close() {
      controller.dispose()
      session.dispose()
      host.dispose()
    }
  }
}

test('a card edit reaches the file on save', async () => {
  const t = await open(cooklang, cook)
  assert.ok(t.controller.apply({ kind: 'meta', field: 'servings', value: '6' }))
  await t.host.flush()
  assert.equal(t.host.text, cook.replace('servings: 4', 'servings: 6'))
  assert.equal(t.host.edits.filter((e) => !e.refused).length, 1)
  t.close()
})

test('an agent write that lands while an edit waits is merged, not dropped (Cooklang)', async () => {
  const t = await open(cooklang, cook)
  t.controller.apply({ kind: 'meta', field: 'title', value: 'Weekend shakshuka' })
  // The agent changes a step further down before the edit is sent.
  t.host.replace(cook.replace('@feta{100%g}', '@feta{150%g}'))
  await t.host.flush()
  assert.ok(t.host.text?.includes('title: Weekend shakshuka'))
  assert.ok(t.host.text?.includes('@feta{150%g}'))
  assert.equal(t.controller.source, t.host.text)
  t.close()
})

test('an agent write is merged into a pending JSON edit', async () => {
  const t = await open(schemaOrg, json)
  const bananas = t.controller.state.file?.recipes[0].ingredientSections[0].items[1]
  assert.ok(bananas)
  t.controller.apply({ kind: 'ingredient.update', id: bananas.id, value: { ...bananas, quantity: '4' } })
  t.host.replace(json.replace('"PT15M"', '"PT20M"'))
  await t.host.flush()
  const saved = JSON.parse(t.host.text ?? '')
  assert.equal(saved.prepTime, 'PT20M')
  assert.equal(saved.recipeIngredient[1], '4 very ripe bananas, mashed')
  t.close()
})

test('a refused edit (conflict) is merged and resent', async () => {
  const t = await open(cooklang, cook)
  t.host.conflictNext(cook.replace('cook time: 25 minutes', 'cook time: 30 minutes'))
  t.controller.apply({ kind: 'meta', field: 'prepTime', value: '15 minutes' })
  await t.host.flush()
  assert.ok(t.host.text?.includes('prep time: 15 minutes'))
  assert.ok(t.host.text?.includes('cook time: 30 minutes'))
  assert.ok(t.host.edits.some((e) => e.refused === 'conflict'))
  t.close()
})

test('when both change the same line, the person on the card wins', async () => {
  const t = await open(cooklang, cook)
  t.controller.apply({ kind: 'meta', field: 'title', value: 'Mine' })
  t.host.replace(cook.replace('title: Shakshuka', 'title: Theirs'))
  await t.host.flush()
  assert.ok(t.host.text?.includes('title: Mine'))
  t.close()
})

test('an outside change with nothing pending redraws the card and is one step undo takes back', async () => {
  const t = await open(cooklang, cook)
  const reasons: string[] = []
  t.controller.onUpdate((reason) => reasons.push(reason))
  t.controller.apply({ kind: 'meta', field: 'servings', value: '2' })
  await t.host.flush()
  const edited = t.host.text ?? ''
  t.host.replace(edited.replace('Shakshuka', 'Shakshouka'))
  await t.host.flush()
  assert.equal(t.controller.state.file?.recipes[0].title, 'Shakshouka')
  assert.deepEqual(reasons, ['edit', 'outside'])
  // Back across the outside change, then the card's own edit; redo puts both back.
  assert.equal(t.controller.undo()?.outside, true)
  assert.equal(t.controller.source, edited)
  assert.equal(t.controller.undo()?.outside, false)
  await t.host.flush()
  assert.equal(t.host.text, cook)
  assert.ok(t.controller.redo())
  assert.ok(t.controller.redo())
  await t.host.flush()
  assert.equal(t.host.text, edited.replace('Shakshuka', 'Shakshouka'))
  t.close()
})

test('undo and redo send the earlier text back', async () => {
  const t = await open(cooklang, cook)
  t.controller.apply({ kind: 'meta', field: 'servings', value: '2' })
  await t.host.flush()
  assert.ok(t.controller.undo())
  await t.host.flush()
  assert.equal(t.host.text, cook)
  assert.ok(t.controller.redo())
  await t.host.flush()
  assert.ok(t.host.text?.includes('servings: 2'))
  t.close()
})

test('a read-only file takes no edits', async () => {
  const t = await open(cooklang, cook, { readOnly: true })
  assert.equal(t.controller.editable, false)
  assert.equal(t.controller.apply({ kind: 'meta', field: 'title', value: 'x' }), false)
  await t.host.flush()
  assert.equal(t.host.text, cook)
  assert.equal(t.host.edits.length, 0)
  t.close()
})

test('a broken file shows its error and takes no edits until it reads again', async () => {
  const t = await open(schemaOrg, '{ "@type": "Recipe", ')
  assert.match(t.controller.state.error ?? '', /not valid JSON/)
  assert.equal(t.controller.editable, false)
  t.host.replace(json)
  await t.host.flush()
  assert.equal(t.controller.state.error, null)
  assert.equal(t.controller.editable, true)
  t.close()
})

test('a Paprika file opens as bytes and is never written', async () => {
  const bytes = new Uint8Array(gzipSync(JSON.stringify({ name: 'Toast', ingredients: '2 slices bread', directions: 'Toast.' })))
  const host = mockEditorHost({ bytes })
  const session = await startBytes(paprika)
  const file = await paprika.parse(session.value)
  assert.equal(file.recipes[0].title, 'Toast')
  await host.flush()
  assert.equal(host.edits.length, 0)
  session.dispose()
  host.dispose()
})

test('merge3 keeps both insertions at the same place and reports real conflicts', () => {
  const base = 'a\nb\n'
  assert.equal(merge3(base, 'a\nb\nc\n', 'a\nb\nd\n').text, 'a\nb\nc\nd\n')
  assert.deepEqual(merge3(base, 'x\nb\n', 'y\nb\n'), { text: 'y\nb\n', conflicts: 1 })
  assert.equal(merge3(base, 'x\nb\n', 'a\nb\nz\n').text, 'x\nb\nz\n')
  assert.equal(merge3('a\nb', 'a\nb\nc', 'a\nb\nd').text, 'a\nb\nc\nd')
})
