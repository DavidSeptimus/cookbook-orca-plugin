/**
 * Keeps the theme-driven colours at WCAG AA in whatever theme Orca has, at start and on each theme
 * change:
 * - The Cookbook page: reads the colours the page's CSS mixed from the theme (book-styles.ts), asks
 *   src/palette.ts for the lightness each needs, and sets it as --bk-soft-l / --bk-accent-l on the
 *   root. A theme primary with no hue (or no theme) sets data-bk-accent="ink" first, so the accent
 *   is the ink and adds no colour of its own. The hue still comes live from the CSS.
 * - The Card view's and Cook mode's Cooklang highlights: reads the --orca-* tokens, asks
 *   src/highlights.ts for the three colours, and sets --rc-ingredient, --rc-cookware and --rc-timer
 *   on the root. Outside Orca, with no tokens, they're removed and styles.ts's fallbacks show.
 */

import { ANCHORS, deriveHighlights, ROLES, type Token } from '../src/highlights'
import { fitPage, hasHue, parseHex, toHex, type Rgb } from '../src/palette'

let probe: HTMLElement | null = null
let ctx: CanvasRenderingContext2D | null = null

/** A hidden page that resolves the palette the way a shown one would, light or dark. */
function page(): HTMLElement {
  if (!probe || !probe.isConnected) {
    probe = document.createElement('div')
    probe.className = 'rc-book'
    probe.hidden = true
    probe.setAttribute('aria-hidden', 'true')
    document.body.append(probe)
  }
  return probe
}

/** Any CSS colour the browser resolved (oklch, color-mix, rgb) as sRGB, via a one-pixel canvas. */
function rgb(color: string): Rgb | null {
  ctx ??= document.createElement('canvas').getContext('2d', { willReadFrequently: true })
  if (!ctx) {
    return null
  }
  ctx.clearRect(0, 0, 1, 1)
  ctx.fillStyle = '#000'
  ctx.fillStyle = color
  ctx.fillRect(0, 0, 1, 1)
  const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data
  return a === 0 ? null : { r: r / 255, g: g / 255, b: b / 255 }
}

function resolve(el: HTMLElement, variable: string): Rgb | null {
  el.style.color = `var(${variable})`
  return rgb(getComputedStyle(el).color)
}

function share(el: HTMLElement, variable: string): number {
  return parseFloat(getComputedStyle(el).getPropertyValue(variable)) / 100 || 0
}

export function fitBookPalette(): void {
  try {
    const el = page()
    const html = document.documentElement
    const primary = resolve(el, '--bk-theme-accent')
    if (!primary || !hasHue(primary)) {
      html.dataset.bkAccent = 'ink'
    } else {
      delete html.dataset.bkAccent
    }
    const [paper, ink, soft, accent] = ['--bk-paper', '--bk-ink', '--bk-soft-base', '--bk-accent-base'].map((v) => resolve(el, v))
    const root = html.style
    if (!paper || !ink || !soft || !accent) {
      root.removeProperty('--bk-soft-l')
      root.removeProperty('--bk-accent-l')
      return
    }
    const fit = fitPage({ paper, ink, soft, accent, chipTint: share(el, '--bk-tint'), chipHoverTint: share(el, '--bk-tint-hover') })
    for (const [name, l] of [['--bk-soft-l', fit.soft], ['--bk-accent-l', fit.accent]] as const) {
      if (l === null) {
        root.removeProperty(name)
      } else {
        root.setProperty(name, String(l))
      }
    }
  } catch (error) {
    console.error(error)
  }
}

/** The page's accent as the theme shows it now, after the fit; null where it can't be read. */
export function bookAccent(): Rgb | null {
  try {
    return resolve(page(), '--bk-accent')
  } catch {
    return null
  }
}

/** The theme's colour tokens as Orca hands them to the frame; hex is read as is, alpha ignored. */
function themeTokens(): Partial<Record<Token, Rgb>> {
  const style = getComputedStyle(document.documentElement)
  const tokens: Partial<Record<Token, Rgb>> = {}
  for (const token of ANCHORS) {
    const value = style.getPropertyValue(`--orca-${token}`).trim()
    const color = value ? parseHex(value) ?? rgb(value) : null
    if (color) {
      tokens[token] = color
    }
  }
  return tokens
}

export function fitHighlights(): void {
  const root = document.documentElement.style
  try {
    const colors = deriveHighlights({ dark: document.documentElement.classList.contains('dark'), tokens: themeTokens() })
    for (const role of ROLES) {
      if (colors) {
        root.setProperty(`--rc-${role}`, toHex(colors[role].color))
      } else {
        root.removeProperty(`--rc-${role}`)
      }
    }
  } catch (error) {
    console.error(error)
  }
}

/** Fit the Cookbook page and the highlights to the theme in use. */
export function fitThemeColors(): void {
  fitBookPalette()
  fitHighlights()
}

/** Fit now and after each theme change. */
export function installThemeColors(): void {
  fitThemeColors()
  try {
    orca.on('theme', () => fitThemeColors())
  } catch {
    // Outside Orca: the fallback palettes are AA as they stand.
  }
}
