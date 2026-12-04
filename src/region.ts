/**
 * Whose cups, tablespoons and pints a recipe means. A recipe says so with its locale
 * (Cooklang `locale: en_GB`, schema.org `inLanguage: "en-AU"`); failing that, its source site
 * may (`.co.uk`, `.com.au`, a few British sites on `.com`). Otherwise the card assumes US
 * measures and says so beside the Measures control, which the reader can change, unless the
 * "Measures when a recipe doesn't say" setting names another region (src/view-settings.ts). Never
 * guessed from the system's locale. Display only: nothing is written.
 */

import type { Recipe } from './model'
import type { Region } from './unit-table'

export type { Region } from './unit-table'

export type RegionHint = {
  region: Region
  /** Where it came from: the recipe's locale, its source site, the plugin's setting, or nothing (assumed US). */
  from: 'locale' | 'site' | 'setting' | 'assumed'
  /** The locale or host it came from, for the note: `en_GB`, `bbcgoodfood.com`. */
  detail: string
}

export const REGION_OPTIONS: [Region, string][] = [
  ['us', 'US'],
  ['uk', 'UK'],
  ['au', 'Australian'],
  ['nz', 'New Zealand']
]

/** What each region's measures are, for the note under the ingredients. */
export const REGION_MEASURES: Record<Region, string> = {
  us: 'US cups (237 ml), tablespoons (15 ml) and pints (473 ml)',
  uk: '250 ml cups, 15 ml tablespoons and imperial pints (568 ml)',
  au: '250 ml cups, 20 ml tablespoons and imperial pints (568 ml)',
  nz: '250 ml cups, 15 ml tablespoons and imperial pints (568 ml)'
}

/** A locale's country: `en_GB`, `en-gb`, `en-GB-oxendict` → `GB`. */
const COUNTRY = /^[a-z]{2,3}[-_]([a-z]{2})\b/i
const BY_COUNTRY: Record<string, Region> = { GB: 'uk', UK: 'uk', IE: 'uk', AU: 'au', NZ: 'nz', US: 'us', CA: 'us' }

/**
 * Recipe sites on a generic top-level domain whose recipes use their own country's measures:
 * British, Australian (RecipeTin Eats is Australian on `.com`) and New Zealand ones. A site's
 * subdomains count too (`realfood.tesco.com`).
 */
const SITES: Record<string, Region> = {
  'bbcgoodfood.com': 'uk',
  'jamieoliver.com': 'uk',
  'nigella.com': 'uk',
  'waitrose.com': 'uk',
  'olivemagazine.com': 'uk',
  'greatbritishchefs.com': 'uk',
  'deliaonline.com': 'uk',
  'realfood.tesco.com': 'uk',
  'bakingmad.com': 'uk',
  'recipetineats.com': 'au',
  'annabel-langbein.com': 'nz',
  'nadialim.com': 'nz'
}

/**
 * The region a recipe's own words or source point to. When they don't: `fallback`, the setting's
 * region, or US `assumed` when that is US (the setting's default, so the card reads as it did before
 * the setting).
 */
export function regionHint(recipe: Pick<Recipe, 'locale' | 'sourceUrl'>, fallback: Region = 'us'): RegionHint {
  const locale = recipe.locale.trim()
  const country = locale.match(COUNTRY)?.[1].toUpperCase()
  if (country && BY_COUNTRY[country]) {
    return { region: BY_COUNTRY[country], from: 'locale', detail: locale }
  }
  const host = hostOf(recipe.sourceUrl)
  const site = host ? siteRegion(host) : null
  if (site) {
    return { region: site, from: 'site', detail: host }
  }
  return fallback === 'us' ? { region: 'us', from: 'assumed', detail: '' } : { region: fallback, from: 'setting', detail: '' }
}

function hostOf(url: string): string {
  return url.trim().match(/^https?:\/\/(?:www\.)?([^/:?#]+)/i)?.[1].toLowerCase() ?? ''
}

function siteRegion(host: string): Region | null {
  const site = Object.keys(SITES).find((s) => host === s || host.endsWith(`.${s}`))
  if (site) {
    return SITES[site]
  }
  if (/\.uk$|\.ie$/.test(host)) {
    return 'uk'
  }
  if (/\.au$/.test(host)) {
    return 'au'
  }
  if (/\.nz$/.test(host)) {
    return 'nz'
  }
  return null
}

/** An amount in a unit whose size depends on the region: cups, tablespoons, pints, quarts, gallons, fluid ounces. */
const REGIONAL_AMOUNT = /\d[\d\s/.,½¼¾⅓⅔⅛⅜⅝⅞-]*\s*(?:cups?|c\.|C|tablespoons?|tbsps?|tbls?|tbs|T|pints?|pts?|quarts?|qts?|gallons?|gal|fl\.?\s*oz|fluid\s+ounces?)(?![\p{L}])/u

/** True when the recipe has an amount whose size depends on the region, so the Measures choice matters. */
export function usesRegionalUnits(text: string): boolean {
  return REGIONAL_AMOUNT.test(text)
}

/** The note under the ingredients: which measures the card reads and why. */
export function regionNote(region: Region, hint: RegionHint): string {
  const which = `Measures: ${REGION_OPTIONS.find(([r]) => r === region)?.[1]}, ${REGION_MEASURES[region]}`
  if (region !== hint.region) {
    return `${which}, as chosen.`
  }
  if (hint.from === 'locale') {
    return `${which}, from the recipe’s locale (${hint.detail}).`
  }
  if (hint.from === 'site') {
    return `${which}, from the source site (${hint.detail}).`
  }
  if (hint.from === 'setting') {
    return `${which}, from your settings: the recipe doesn’t say whose measures it uses.`
  }
  return `${which}, assumed: the recipe doesn’t say whose measures it uses.`
}
