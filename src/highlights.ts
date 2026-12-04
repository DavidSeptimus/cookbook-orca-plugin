/**
 * The Card view's and Cook mode's Cooklang highlights (ingredient, cookware, timer) in the
 * theme's own colours. Plugin frames get Orca's UI tokens but no syntax colours, so the three
 * come from the tokens that carry a hue. Pure functions: editor/palette-fit.ts reads the tokens
 * and sets the results as --rc-ingredient, --rc-cookware and --rc-timer.
 *
 * 1. Anchors: every colour token but --destructive, in the order of ANCHORS. --destructive is the
 *    error red, and no installed theme sets it: each inherits Orca's, so it says nothing about the
 *    theme. A token whose OKLCH chroma is under HUELESS_CHROMA (src/palette.ts, the line the
 *    Cookbook page uses for primaries) is neutral and never used. An anchor within
 *    MIN_HUE_SEPARATION of an earlier one is a repeat (a ring in the primary's blue) and is
 *    dropped, so the anchors kept differ in hue.
 * 2. No hued anchor (Orca's default themes, VS Code Light+ and Dark+): today's fixed colours.
 * 3. Roles: each role has a home hue, its fixed colour's (ingredient orange, cookware blue, timer
 *    green), and the anchors go to the roles nearest their hue: as many roles as there are
 *    anchors, then the least hue distance from home in all. A blue primary is the cookware, a
 *    green one the timers, an orange one the ingredients.
 * 4. A role left without an anchor takes its home hue, or the nearest hue to it that keeps
 *    MIN_HUE_SEPARATION from the roles already coloured, at the chroma and lightness of the
 *    theme's first hued anchor (the primary, usually): a rotation in OKLCH.
 * 5. Each colour's lightness then moves toward the card's ink until it reaches AA on the card,
 *    and the timer's also inside its chip at rest and hovered. Hue stays; chroma stays unless the
 *    new lightness can't hold it in sRGB.
 */

import { AA_TARGET, contrast, fromOklch, HUELESS_CHROMA, hueDistance, parseHex, searchLightness, tint, toOklch, type Lch, type Rgb } from './palette'

export type Role = 'ingredient' | 'cookware' | 'timer'
export const ROLES: readonly Role[] = ['ingredient', 'cookware', 'timer']

/**
 * The colour tokens plugin frames get (as --orca-*), in the order they're tried as anchors: all
 * but --destructive (see the header).
 */
export const ANCHORS = [
  'primary',
  'ring',
  'accent',
  'secondary',
  'primary-foreground',
  'accent-foreground',
  'secondary-foreground',
  'destructive-foreground',
  'muted',
  'muted-foreground',
  'border',
  'input',
  'popover',
  'popover-foreground',
  'card',
  'card-foreground',
  'background',
  'foreground'
] as const
export type Token = (typeof ANCHORS)[number]

/**
 * The fixed colours (styles.ts), AA on Orca's default cards and in a timer chip: the fallback, and
 * each role's home hue. The light timer was #047857, 3.99:1 in a hovered chip; #006b4d is its fit.
 */
export const FIXED: Record<'light' | 'dark', Record<Role, string>> = {
  light: { ingredient: '#9a3412', cookware: '#1d4ed8', timer: '#006b4d' },
  dark: { ingredient: '#fdba74', cookware: '#93c5fd', timer: '#6ee7b7' }
}

/** The least hue difference, in OKLCH degrees, between two roles' colours. */
export const MIN_HUE_SEPARATION = 40

/** A timer chip's fill at rest and hovered: the timer's share over the card (styles.ts). */
export const CHIP_TINT = 0.12
export const CHIP_HOVER_TINT = 0.22

export type Theme = { dark: boolean; tokens: Partial<Record<Token, Rgb>> }

export type Highlight = {
  color: Rgb
  /** The token the hue came from, or 'fixed' for today's colour. */
  from: Token | 'fixed'
  /** Whether the hue was rotated from that token's, for a role no anchor suited. */
  rotated: boolean
  /** After the fit: on the card, and for the timer in its chip at rest and hovered. */
  contrast: { card: number; chip?: number; chipHover?: number }
}

type Anchor = { token: Token; lch: Lch }

function hex(s: string): Rgb {
  const c = parseHex(s)
  if (!c) {
    throw new Error(`not a colour: ${s}`)
  }
  return c
}

/** Each hued token in ANCHORS order, neutral ones left out. */
export function huedAnchors(tokens: Theme['tokens']): Anchor[] {
  const out: Anchor[] = []
  for (const token of ANCHORS) {
    const c = tokens[token]
    if (c) {
      const lch = toOklch(c)
      if (lch.c >= HUELESS_CHROMA) {
        out.push({ token, lch })
      }
    }
  }
  return out
}

/** The anchors left once each within MIN_HUE_SEPARATION of an earlier one is dropped. */
export function distinctAnchors(anchors: Anchor[]): Anchor[] {
  const kept: Anchor[] = []
  for (const a of anchors) {
    if (kept.every((k) => hueDistance(k.lch.h, a.lch.h) >= MIN_HUE_SEPARATION)) {
      kept.push(a)
    }
  }
  return kept
}

/** Each role's home hue: its fixed colour's, in the scheme. */
export function homeHues(dark: boolean): Record<Role, number> {
  const fixed = FIXED[dark ? 'dark' : 'light']
  return { ingredient: toOklch(hex(fixed.ingredient)).h, cookware: toOklch(hex(fixed.cookware)).h, timer: toOklch(hex(fixed.timer)).h }
}

/**
 * Anchors to roles: the most roles filled, then the least hue distance from home in all; on a
 * tie, the assignment met first, which favours earlier anchors.
 */
export function assignRoles(anchors: Anchor[], home: Record<Role, number>): Partial<Record<Role, Anchor>> {
  let best: { pick: (Anchor | null)[]; count: number; distance: number } | null = null
  const options: (Anchor | null)[] = [...anchors, null]
  for (const a of options) {
    for (const b of options) {
      for (const c of options) {
        const pick = [a, b, c]
        const used = pick.filter((x): x is Anchor => x !== null)
        if (new Set(used).size !== used.length) {
          continue
        }
        const distance = pick.reduce((sum, x, i) => sum + (x ? hueDistance(x.lch.h, home[ROLES[i]]) : 0), 0)
        if (!best || used.length > best.count || (used.length === best.count && distance < best.distance - 1e-9)) {
          best = { pick, count: used.length, distance }
        }
      }
    }
  }
  const out: Partial<Record<Role, Anchor>> = {}
  best?.pick.forEach((x, i) => {
    if (x) {
      out[ROLES[i]] = x
    }
  })
  return out
}

/** The hue nearest `home` at least MIN_HUE_SEPARATION from each of `taken`, whole degrees. */
export function freeHue(home: number, taken: number[]): number {
  let best: { hue: number; score: number } | null = null
  for (let i = 0; i < 360; i++) {
    const hue = (home + (i % 2 ? (i + 1) / 2 : -i / 2) + 360) % 360
    const gap = Math.min(...taken.map((t) => hueDistance(hue, t)), 180)
    if (gap >= MIN_HUE_SEPARATION) {
      return hue
    }
    if (!best || gap > best.score) {
      best = { hue, score: gap }
    }
  }
  return best!.hue
}

/** The card the highlights sit on and its ink. */
function surface(theme: Theme): { card: Rgb; ink: Rgb } | null {
  const card = theme.tokens.card ?? theme.tokens.background
  const ink = theme.tokens['card-foreground'] ?? theme.tokens.foreground
  return card && ink ? { card, ink } : null
}

/** The lightness search for one role, chips included for the timer. */
function fit(role: Role, lch: Lch, card: Rgb, ink: Rgb, target: number): Highlight['contrast'] & { color: Rgb } {
  const chips = (c: Rgb) => (role === 'timer' ? [tint(card, c, CHIP_TINT), tint(card, c, CHIP_HOVER_TINT)] : [])
  const at = (l: number) => fromOklch({ ...lch, l })
  const l = searchLightness(lch.l, toOklch(ink).l, at, (c) => [card, ...chips(c)], target)
  const color = at(l ?? lch.l)
  const result: Highlight['contrast'] & { color: Rgb } = { color, card: contrast(color, card) }
  if (role === 'timer') {
    const [chip, hover] = chips(color)
    result.chip = contrast(color, chip)
    result.chipHover = contrast(color, hover)
  }
  return result
}

/** The three highlight colours for a theme, or null without a card and ink to fit them to. */
export function deriveHighlights(theme: Theme, target = AA_TARGET): Record<Role, Highlight> | null {
  const where = surface(theme)
  if (!where) {
    return null
  }
  const home = homeHues(theme.dark)
  const hued = huedAnchors(theme.tokens)
  const source = hued[0]
  const picked: Partial<Record<Role, { lch: Lch; from: Token | 'fixed'; rotated: boolean }>> = {}
  if (!source) {
    const fixed = FIXED[theme.dark ? 'dark' : 'light']
    for (const role of ROLES) {
      picked[role] = { lch: toOklch(hex(fixed[role])), from: 'fixed', rotated: false }
    }
  } else {
    const assigned = assignRoles(distinctAnchors(hued), home)
    for (const role of ROLES) {
      const a = assigned[role]
      if (a) {
        picked[role] = { lch: a.lch, from: a.token, rotated: false }
      }
    }
    for (const role of ROLES) {
      if (!picked[role]) {
        const taken = ROLES.flatMap((r) => (picked[r] ? [picked[r]!.lch.h] : []))
        picked[role] = { lch: { ...source.lch, h: freeHue(home[role], taken) }, from: source.token, rotated: true }
      }
    }
  }
  const out = {} as Record<Role, Highlight>
  for (const role of ROLES) {
    const p = picked[role]!
    const { color, ...contrasts } = fit(role, p.lch, where.card, where.ink, target)
    out[role] = { color, from: p.from, rotated: p.rotated, contrast: contrasts }
  }
  return out
}
