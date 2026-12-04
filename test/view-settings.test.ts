import { assert, test } from 'orca/testing'
import { readFileSync } from 'node:fs'
import { bookCss } from '../editor/book-styles'
import { css } from '../editor/styles'
import { COOK_TEXT_SCALE, DEFAULT_VIEW_SETTINGS, readViewSettings, settle, settleTab, VIEW_SETTING_KEYS } from '../src/view-settings'

const manifest = JSON.parse(readFileSync(new URL('../orca-plugin.json', import.meta.url), 'utf8'))
type Setting = { key: string; title: string; type: string; default: unknown; enum?: unknown[]; enumLabels?: string[] }
const settings: Setting[] = manifest.contributes.settings

test('the four card settings come first, in order, with the labels and defaults proposed', () => {
  assert.deepEqual(settings.map((s) => s.key), [...VIEW_SETTING_KEYS, 'timerSound', 'timerRingSeconds', 'timerNotification'])
  const rows = settings.slice(0, 4).map((s) => [s.key, s.title, s.type, s.default, s.enum, s.enumLabels])
  assert.deepEqual(rows, [
    ['defaultUnits', 'Default units', 'string', 'last', ['last', 'orig', 'us', 'metric'], ['Last used', 'As written', 'US', 'Metric']],
    ['defaultStyle', 'Default style', 'string', 'last', ['last', 'card', 'book'], ['Last used', 'Card', 'Cookbook']],
    ['assumedMeasures', 'Measures when a recipe doesn\'t say', 'string', 'us', ['us', 'uk', 'au', 'nz'], ['US', 'UK', 'Australian', 'New Zealand']],
    ['cookTextSize', 'Cook mode text size', 'string', 'normal', ['normal', 'large', 'xlarge'], ['Normal', 'Large', 'Extra large']]
  ])
})

test('the settings read back to today’s behaviour at their defaults, and when Orca says nothing', () => {
  assert.deepEqual(DEFAULT_VIEW_SETTINGS, { units: 'last', style: 'last', measures: 'us', cookText: 'normal' })
  assert.deepEqual(readViewSettings({}), DEFAULT_VIEW_SETTINGS)
  const defaults = Object.fromEntries(settings.map((s) => [s.key, s.default]))
  assert.deepEqual(readViewSettings(defaults), DEFAULT_VIEW_SETTINGS, 'the manifest defaults')
  assert.deepEqual(readViewSettings({ defaultUnits: 'imperial', defaultStyle: 3, assumedMeasures: 'ca', cookTextSize: null }), DEFAULT_VIEW_SETTINGS, 'unknown values take the default')
})

test('every value of every setting reads as itself', () => {
  for (const s of settings.slice(0, 4)) {
    for (const value of s.enum ?? []) {
      const read = readViewSettings({ [s.key]: value })
      const field = { defaultUnits: 'units', defaultStyle: 'style', assumedMeasures: 'measures', cookTextSize: 'cookText' }[s.key] as keyof typeof read
      assert.equal(read[field], value, `${s.key} = ${value}`)
      assert.deepEqual({ ...read, [field]: DEFAULT_VIEW_SETTINGS[field] }, DEFAULT_VIEW_SETTINGS, 'and leaves the others at their defaults')
    }
  }
})

test('Units and style: a tab shown before keeps its value unless its setting changed to a fixed one and the reader never chose', () => {
  // A recipe not opened before: Last used starts at the last choice made in any tab, a fixed value at itself.
  assert.deepEqual(settle('last', 'metric', null), { value: 'metric', chosen: false, under: 'last' })
  for (const units of ['orig', 'us', 'metric'] as const) {
    assert.deepEqual(settle(units, 'metric', null), { value: units, chosen: false, under: units })
  }
  assert.deepEqual(settle('book', 'card', null), { value: 'book', chosen: false, under: 'book' })
  assert.deepEqual(settle('card', 'book', null), { value: 'card', chosen: false, under: 'card' })
  // A tab the reader chose in keeps its choice whatever the setting.
  for (const setting of ['last', 'orig', 'us', 'metric'] as const) {
    assert.deepEqual(settle(setting, 'us', { value: 'metric', chosen: true, under: 'orig' }), { value: 'metric', chosen: true, under: setting }, setting)
  }
  // A tab the reader never chose in: the last choice made in another tab never moves it…
  assert.deepEqual(settle('last', 'us', { value: 'metric', chosen: false, under: 'last' }), { value: 'metric', chosen: false, under: 'last' })
  assert.deepEqual(settle('last', 'us', { value: 'metric', chosen: false, under: 'us' }), { value: 'metric', chosen: false, under: 'last' }, 'nor does a change to Last used')
  // …nor does an unchanged fixed setting…
  assert.deepEqual(settle('us', 'metric', { value: 'orig', chosen: false, under: 'us' }), { value: 'orig', chosen: false, under: 'us' })
  // …but a fixed setting that changed does, and so does one an entry didn't record.
  assert.deepEqual(settle('us', 'metric', { value: 'metric', chosen: false, under: 'last' }), { value: 'us', chosen: false, under: 'us' })
  assert.deepEqual(settle('book', 'card', { value: 'card', chosen: false, under: 'card' }), { value: 'book', chosen: false, under: 'book' })
  assert.deepEqual(settle('book', 'card', { value: 'card', chosen: false, under: null }), { value: 'book', chosen: false, under: 'book' })
})

test('a frame whose settings answer late corrects a new recipe to the fixed setting when the answer comes', () => {
  // Orca didn't answer within a quarter second: the frame starts at Last used, another tab's last choice…
  const early = settleTab(null, DEFAULT_VIEW_SETTINGS, { units: 'metric', style: 'card' })
  assert.deepEqual(early, { units: 'metric', unitsChosen: false, unitsSetting: 'last', style: 'card', styleChosen: false, styleSetting: 'last' })
  // …and the settings, when they arrive, put the fixed one in effect; Last used units stay.
  assert.deepEqual(settleTab(early, { units: 'last', style: 'book' }, { units: 'metric', style: 'card' }), { ...early, style: 'book', styleSetting: 'book' })
})

test('Cook mode text size scales the step and its ingredients, Normal exactly as before', () => {
  assert.deepEqual(COOK_TEXT_SCALE, { normal: 1, large: 1.25, xlarge: 1.5 })
  assert.ok(css.includes('--rc-cook-scale: 1;'), 'the scale is 1 until the setting says otherwise')
  assert.ok(css.includes('.ck-text { margin: 0; font-size: calc(1.375rem * var(--rc-cook-scale));'))
  assert.ok(css.includes('font-size: calc(var(--rc-text-sm) * var(--rc-cook-scale));'), 'the For this step list, at the body size when Normal')
  assert.ok(bookCss.includes('.ck-book .ck-text { font-size: calc(1.75rem * var(--rc-cook-scale));'))
  assert.ok(bookCss.includes('.ck-book .ck-uses.rc-ing { font-size: calc(1.125rem * var(--rc-cook-scale)); }'))
  assert.ok(bookCss.includes('.ck-book .ck-text { font-size: calc(1.5rem * var(--rc-cook-scale)); }'), 'and the narrow Cookbook step')
})
