import { assert, mockEditorHost, test } from 'orca/testing'
import { readFileSync } from 'node:fs'
import { RecipeController } from '../editor/controller'
import { commitBeforeSave, startText } from '../editor/sync'
import { cooklang } from '../src/formats'

const cook = readFileSync(new URL('../samples/shakshuka.cook', import.meta.url), 'utf8')

async function open(text: string, options?: { readOnly?: boolean }) {
  const host = mockEditorHost({ text }, options)
  const session = await startText(cooklang)
  const controller = new RecipeController(cooklang, session)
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

test('a save commits the field still being typed in, then sends it (Cmd+S inside a field)', async () => {
  const t = await open(cook)
  // The title field holds typed text that hasn't committed: no blur, no Enter.
  let typed: string | null = 'Weekend shakshuka'
  const hook = commitBeforeSave(t.session, () => {
    if (typed !== null) {
      t.controller.apply({ kind: 'meta', field: 'title', value: typed })
      typed = null
    }
  })
  await t.host.flush()
  assert.equal(t.host.text, cook.replace('title: Shakshuka', 'title: Weekend shakshuka'))
  hook.dispose()
  t.close()
})

test('without the hook, a save before the field commits sends nothing (the bug)', async () => {
  const t = await open(cook)
  await t.host.flush()
  assert.equal(t.host.text, cook)
  assert.equal(t.host.edits.length, 0)
  t.close()
})

test('a save with nothing typed sends nothing more', async () => {
  const t = await open(cook)
  let commits = 0
  const hook = commitBeforeSave(t.session, () => {
    commits += 1
  })
  t.controller.apply({ kind: 'meta', field: 'servings', value: '6' })
  await t.host.flush()
  assert.equal(commits, 1)
  assert.equal(t.host.text, cook.replace('servings: 4', 'servings: 6'))
  assert.equal(t.host.edits.filter((e) => !e.refused).length, 1)
  hook.dispose()
  t.close()
})

test('a read-only file never commits on save', async () => {
  const t = await open(cook, { readOnly: true })
  let commits = 0
  const hook = commitBeforeSave(t.session, () => {
    commits += 1
  })
  await t.host.flush()
  assert.equal(commits, 0)
  hook.dispose()
  t.close()
})
