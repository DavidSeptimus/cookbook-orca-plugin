/**
 * The Cookbook page's colours come from the theme (editor/book-styles.ts mixes them from Orca's
 * tokens in CSS). CSS can't measure contrast or branch on chroma, so this works out the lightness
 * the soft text and the accent need for WCAG AA on the page, moving toward the ink's and keeping
 * their hue and chroma, and whether the theme's primary has a hue to be the accent at all (a grey
 * one leaves the accent to the ink). The frame hands CSS the answers. Pure functions, so the rules
 * are tested apart from the page.
 */

/** sRGB, each channel 0 to 1, opaque. */
export type Rgb = { r: number; g: number; b: number }

/** WCAG AA for body text. */
export const AA = 4.5
/** What the fit aims for: AA with room for the rounding between this and the browser's mix. */
export const AA_TARGET = 4.6

/** `#rgb`, `#rrggbb`, `#rrggbbaa` (alpha ignored), or null. */
export function parseHex(text: string): Rgb | null {
  const m = text.trim().match(/^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i)
  if (!m) {
    return null
  }
  const hex = m[1].length === 3 ? [...m[1]].map((c) => c + c).join('') : m[1].slice(0, 6)
  const at = (i: number) => parseInt(hex.slice(i, i + 2), 16) / 255
  return { r: at(0), g: at(2), b: at(4) }
}

export function toHex(c: Rgb): string {
  const byte = (v: number) => Math.round(clamp01(v) * 255).toString(16).padStart(2, '0')
  return `#${byte(c.r)}${byte(c.g)}${byte(c.b)}`
}

function clamp01(v: number): number {
  return Math.min(1, Math.max(0, v))
}

function linear(v: number): number {
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
}

function gamma(v: number): number {
  return v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055
}

/** WCAG relative luminance. */
export function luminance(c: Rgb): number {
  return 0.2126 * linear(c.r) + 0.7152 * linear(c.g) + 0.0722 * linear(c.b)
}

/** WCAG contrast ratio, 1 to 21. */
export function contrast(a: Rgb, b: Rgb): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

type Lab = { l: number; a: number; b: number }

function toOklab(c: Rgb): Lab {
  const [r, g, b] = [linear(c.r), linear(c.g), linear(c.b)]
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  return {
    l: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    a: 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    b: 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
  }
}

/** Linear sRGB, unclipped: a channel outside 0 to 1 means the colour is out of gamut. */
function linearFromOklab(c: Lab): Rgb {
  const l = (c.l + 0.3963377774 * c.a + 0.2158037573 * c.b) ** 3
  const m = (c.l - 0.1055613458 * c.a - 0.0638541728 * c.b) ** 3
  const s = (c.l - 0.0894841775 * c.a - 1.291485548 * c.b) ** 3
  return {
    r: 4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    g: -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    b: -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s
  }
}

function fromOklab(c: Lab): Rgb {
  const lin = linearFromOklab(c)
  return { r: clamp01(gamma(lin.r)), g: clamp01(gamma(lin.g)), b: clamp01(gamma(lin.b)) }
}

/** `color-mix(in oklab, a, b <share>)`, share 0 to 1. */
export function mixOklab(a: Rgb, b: Rgb, share: number): Rgb {
  const [x, y] = [toOklab(a), toOklab(b)]
  const t = clamp01(share)
  return fromOklab({ l: x.l + (y.l - x.l) * t, a: x.a + (y.a - x.a) * t, b: x.b + (y.b - x.b) * t })
}

/** `color-mix(in srgb, b <share>, transparent)` laid over `a`: a tint of `b` on `a`. */
export function tint(a: Rgb, b: Rgb, share: number): Rgb {
  const t = clamp01(share)
  return { r: a.r + (b.r - a.r) * t, g: a.g + (b.g - a.g) * t, b: a.b + (b.b - a.b) * t }
}

/** OKLCH: lightness 0 to 1, chroma from 0, hue in degrees 0 to 360. */
export type Lch = { l: number; c: number; h: number }

export function toOklch(c: Rgb): Lch {
  const lab = toOklab(c)
  const h = (Math.atan2(lab.b, lab.a) * 180) / Math.PI
  return { l: lab.l, c: Math.hypot(lab.a, lab.b), h: h < 0 ? h + 360 : h }
}

function labOf(c: Lch): Lab {
  const h = (c.h * Math.PI) / 180
  return { l: clamp01(c.l), a: c.c * Math.cos(h), b: c.c * Math.sin(h) }
}

/**
 * An OKLCH colour in sRGB. Out of gamut, chroma comes down until it fits, so the hue and
 * lightness stay as asked (clipping each channel instead would shift the hue).
 */
export function fromOklch(c: Lch): Rgb {
  const fits = (chroma: number) => {
    const lin = linearFromOklab(labOf({ ...c, c: chroma }))
    return [lin.r, lin.g, lin.b].every((v) => v >= -1e-6 && v <= 1 + 1e-6)
  }
  if (fits(c.c)) {
    return fromOklab(labOf(c))
  }
  let [lo, hi] = [0, c.c]
  while (hi - lo > 1e-4) {
    const mid = (lo + hi) / 2
    if (fits(mid)) {
      lo = mid
    } else {
      hi = mid
    }
  }
  return fromOklab(labOf({ ...c, c: lo }))
}

/** Shortest distance between two hues, 0 to 180 degrees. */
export function hueDistance(a: number, b: number): number {
  const d = Math.abs(a - b) % 360
  return d > 180 ? 360 - d : d
}

/** OKLCH chroma: 0 for a grey, about 0.06 for Nord's frost blue, 0.25 for a vivid violet. */
export function chroma(c: Rgb): number {
  return toOklch(c).c
}

/**
 * Below this OKLCH chroma a theme's primary has no hue to give the page an accent. Orca's own light
 * and dark themes have a grey primary (#171717, #e5e5e5: 0); the least colourful hued primary
 * among the themes checked, Nord's #88c0d0, is 0.062, so the line sits well clear of both.
 */
export const HUELESS_CHROMA = 0.04

/** Whether the theme's primary can be the page's accent, or is a grey that would read as ink. */
export function hasHue(primary: Rgb): boolean {
  return chroma(primary) >= HUELESS_CHROMA
}

/**
 * The page's accent before any fit: the theme's primary when it has a hue, otherwise the ink. A
 * grey primary (Orca's default themes) or none at all (outside Orca) adds no colour of its own: the
 * accented parts are set in the ink and stand out by weight, small caps and rules instead.
 */
export function pageAccent(primary: Rgb | null, ink: Rgb): Rgb {
  return primary && hasHue(primary) ? primary : ink
}

/** OKLCH lightness, 0 to 1: what CSS's `oklch(from <color> l c h)` reads as `l`. */
export function lightness(c: Rgb): number {
  return toOklab(c).l
}

/** `oklch(from <c> <l> c h)`: the same hue and chroma at another lightness, clipped to sRGB. */
export function withLightness(c: Rgb, l: number): Rgb {
  return fromOklab(labOf({ ...toOklch(c), l }))
}

/**
 * The OKLCH lightness, nearest the colour's own, at which `text` reaches `target` on every
 * background `on` gives for it, moving toward the ink's lightness and on past it if the ink's
 * own isn't enough. Null when the colour already passes, so it stays exactly as the theme has it.
 */
export function fitLightness(text: Rgb, ink: Rgb, on: (color: Rgb) => Rgb[], target = AA_TARGET): number | null {
  return searchLightness(lightness(text), lightness(ink), (l) => withLightness(text, l), on, target)
}

/**
 * The lightness, from `from` toward `toward` in steps of 0.005 and on past it to 0 or 1, at which
 * `at(l)` first reaches `target` on every background `on` gives for it; null when `from` passes.
 */
export function searchLightness(from: number, toward: number, at: (l: number) => Rgb, on: (color: Rgb) => Rgb[], target = AA_TARGET): number | null {
  const passes = (color: Rgb) => on(color).every((bg) => contrast(color, bg) >= target)
  if (passes(at(from))) {
    return null
  }
  const step = toward < from ? -0.005 : 0.005
  for (let l = from + step; l > 0 && l < 1; l += step) {
    if (passes(at(l))) {
      return round3(l)
    }
  }
  return step < 0 ? 0 : 1
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000
}

export type PageColors = {
  paper: Rgb
  ink: Rgb
  /** Soft text (descriptions, credits, notes in brackets) before any fit. */
  soft: Rgb
  /** The accent (headings, step numbers, the drop cap, timer chips) before any fit. */
  accent: Rgb
  /** Timer chip fill at rest and on hover: the accent's share over the paper, 0 to 1. */
  chipTint: number
  chipHoverTint: number
}

export type PageFit = {
  /** OKLCH lightness for the soft text and the accent, or null to keep the theme's. */
  soft: number | null
  accent: number | null
  /** Contrast after the fit. */
  contrast: { ink: number; soft: number; accent: number; chip: number; chipHover: number }
}

/** The lightness the soft text and the accent need for AA on the page and in the timer chips. */
export function fitPage(colors: PageColors, target = AA_TARGET): PageFit {
  const { paper, ink, chipTint, chipHoverTint } = colors
  const chips = (accent: Rgb) => [tint(paper, accent, chipTint), tint(paper, accent, chipHoverTint)]
  const soft = fitLightness(colors.soft, ink, () => [paper], target)
  const accent = fitLightness(colors.accent, ink, (c) => [paper, ...chips(c)], target)
  const softColor = soft === null ? colors.soft : withLightness(colors.soft, soft)
  const accentColor = accent === null ? colors.accent : withLightness(colors.accent, accent)
  const [chip, chipHover] = chips(accentColor)
  return {
    soft,
    accent,
    contrast: {
      ink: contrast(ink, paper),
      soft: contrast(softColor, paper),
      accent: contrast(accentColor, paper),
      chip: contrast(accentColor, chip),
      chipHover: contrast(accentColor, chipHover)
    }
  }
}
