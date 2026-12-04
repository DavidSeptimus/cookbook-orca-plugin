/**
 * The plugin settings that shape the recipe card (orca-plugin.json `contributes.settings`): where
 * Units and Card | Cookbook start, whose measures a recipe that doesn't say is read in, and Cook
 * mode's text size. Each reads back to today's behaviour at its default: Last used, Last used, US
 * (assumed), Normal. The timer settings are editor/alerts.ts's.
 *
 * How a setting meets a tab's own memory (src/tab-memory.ts): a tab that has been shown before
 * comes back exactly as it was left, whatever any other tab chose since. Its Units or style moves
 * only when the reader never chose there and the Default units or Default style setting itself
 * changed since, to a fixed value; Last used never moves it. A recipe not opened before starts at
 * the setting, Last used being the last choice made in any tab (src/view-memory.ts, src/book.ts).
 */

import type { BookStyle } from './book'
import type { Region } from './unit-table'
import type { UnitMode } from './units'

export const UNITS_SETTING = 'defaultUnits'
export const STYLE_SETTING = 'defaultStyle'
export const MEASURES_SETTING = 'assumedMeasures'
export const COOK_TEXT_SETTING = 'cookTextSize'
export const VIEW_SETTING_KEYS = [UNITS_SETTING, STYLE_SETTING, MEASURES_SETTING, COOK_TEXT_SETTING]

export type CookTextSize = 'normal' | 'large' | 'xlarge'

export type ViewSettings = {
  units: UnitMode | 'last'
  style: BookStyle | 'last'
  /** Whose measures a recipe with no locale and no known source site is read in. */
  measures: Region
  cookText: CookTextSize
}

export const DEFAULT_VIEW_SETTINGS: ViewSettings = { units: 'last', style: 'last', measures: 'us', cookText: 'normal' }

/** How much larger Cook mode's step and its ingredients are than Normal. */
export const COOK_TEXT_SCALE: Record<CookTextSize, number> = { normal: 1, large: 1.25, xlarge: 1.5 }

function oneOf<T extends string>(value: unknown, values: readonly T[], fallback: T): T {
  return values.includes(value as T) ? (value as T) : fallback
}

/** Settings as Orca returns them, with anything missing or unknown at its default. */
export function readViewSettings(all: Record<string, unknown>): ViewSettings {
  return {
    units: oneOf(all[UNITS_SETTING], ['last', 'orig', 'us', 'metric'], 'last'),
    style: oneOf(all[STYLE_SETTING], ['last', 'card', 'book'], 'last'),
    measures: oneOf(all[MEASURES_SETTING], ['us', 'uk', 'au', 'nz'], 'us'),
    cookText: oneOf(all[COOK_TEXT_SETTING], ['normal', 'large', 'xlarge'], 'normal')
  }
}

/**
 * A tab's Units or style: whether the reader chose it in that tab, and the setting in effect when
 * the tab last showed it (`under`; null for an entry saved before it was recorded).
 */
export type Choice<T> = { value: T; chosen: boolean; under: T | 'last' | null }

/**
 * What a tab shows for one setting, now `setting`. A recipe not opened before (`current` null)
 * starts at the setting, Last used being `last`, the last choice made in any tab. A tab shown before
 * keeps its value unless the reader never chose there and the setting changed since, to a fixed
 * value. Used when a tab starts and again when the setting changes; the result records `setting`.
 */
export function settle<T extends string>(setting: T | 'last', last: T, current: Choice<T> | null): Choice<T> {
  if (!current) {
    return { value: setting === 'last' ? last : setting, chosen: false, under: setting }
  }
  const moves = !current.chosen && setting !== 'last' && current.under !== setting
  return { value: moves ? (setting as T) : current.value, chosen: current.chosen, under: setting }
}

/** The Units and style fields of a tab's view (src/tab-memory.ts). */
export type TabDefaults = {
  units: UnitMode
  unitsChosen: boolean
  unitsSetting: UnitMode | 'last' | null
  style: BookStyle
  styleChosen: boolean
  styleSetting: BookStyle | 'last' | null
}

/**
 * Both settings put into effect on a tab: `tab` is what it showed when it was left (null for a
 * recipe not opened before), `last` the last Units and style chosen in any tab.
 */
export function settleTab(tab: TabDefaults | null, settings: Pick<ViewSettings, 'units' | 'style'>, last: { units: UnitMode; style: BookStyle }): TabDefaults {
  const units = settle(settings.units, last.units, tab && { value: tab.units, chosen: tab.unitsChosen, under: tab.unitsSetting })
  const style = settle(settings.style, last.style, tab && { value: tab.style, chosen: tab.styleChosen, under: tab.styleSetting })
  return { units: units.value, unitsChosen: units.chosen, unitsSetting: units.under, style: style.value, styleChosen: style.chosen, styleSetting: style.under }
}
