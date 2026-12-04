import { assert, test } from 'orca/testing'
import { askPick, pickedIndex } from '../editor/library-link'

test('the archive editor selects the picked recipe only for the same archive and title', () => {
  const titles = ['Dal', 'Miso soup', 'Shakshuka']
  const pick = { size: 1200, index: 1, title: 'Miso soup' }
  assert.equal(pickedIndex(pick, 1200, titles), 1)
  assert.equal(pickedIndex(pick, 1300, titles), null, 'another archive')
  assert.equal(pickedIndex({ ...pick, title: 'Dal' }, 1200, titles), null, 'the archive changed since it was indexed')
  assert.equal(pickedIndex({ ...pick, index: 9 }, 1200, titles), null)
  assert.equal(pickedIndex(null, 1200, titles), null)
})

test('outside Orca there is no worker to ask', async () => {
  assert.equal(await askPick(1200), null)
})
