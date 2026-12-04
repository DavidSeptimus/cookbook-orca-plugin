import { assert, test } from 'orca/testing'
import { ANCHORS, assignRoles, CHIP_HOVER_TINT, CHIP_TINT, deriveHighlights, distinctAnchors, FIXED, freeHue, homeHues, huedAnchors, MIN_HUE_SEPARATION, ROLES, type Role, type Theme, type Token } from '../src/highlights'
import { AA, chroma, contrast, HUELESS_CHROMA, hueDistance, parseHex, tint, toHex, toOklch, type Rgb } from '../src/palette'
import { UI_THEMES } from './ui-themes'

const hex = (s: string): Rgb => {
  const c = parseHex(s)
  assert.ok(c, s)
  return c!
}

function theme(name: string): Theme {
  const t = UI_THEMES.find((x) => x.name === name)
  assert.ok(t, name)
  const tokens: Theme['tokens'] = {}
  for (const [k, v] of Object.entries(t!.tokens)) {
    tokens[k as Token] = hex(v)
  }
  return { dark: t!.dark, tokens }
}

function derive(name: string) {
  const out = deriveHighlights(theme(name))
  assert.ok(out, name)
  return out!
}

test("Orca's default themes have no hued token but --destructive, and keep the fixed colours exactly", () => {
  for (const [name, scheme] of [['Orca light', 'light'], ['Orca dark', 'dark']] as const) {
    const h = derive(name)
    for (const role of ROLES) {
      assert.equal(h[role].from, 'fixed', `${name} ${role}`)
      assert.equal(toHex(h[role].color), FIXED[scheme][role], `${name} ${role}`)
    }
  }
  // A theme that only sets its background (VS Code Dark+ and Light+) inherits Orca's greys too.
  for (const name of ['VS Code Dark+', 'VS Code Light+']) {
    assert.ok(ROLES.every((r) => derive(name)[r].from === 'fixed'), name)
  }
})

test('the light fixed timer passes AA in a hovered chip; #047857, the old one, did not', () => {
  const card = hex('#ffffff')
  const old = hex('#047857')
  assert.ok(contrast(old, tint(card, old, CHIP_HOVER_TINT)) < AA)
  const timer = hex(FIXED.light.timer)
  for (const share of [0, CHIP_TINT, CHIP_HOVER_TINT]) {
    assert.ok(contrast(timer, tint(card, timer, share)) >= AA, `${share}`)
  }
  assert.ok(hueDistance(toOklch(old).h, toOklch(timer).h) < 2, 'the same green')
})

test('neutral tokens and --destructive are never anchors', () => {
  const tokens = {
    primary: hex('#171717'),
    ring: hex('#18181b'), // zinc 900: a faint cast, still grey
    accent: hex('#1c1917'), // stone 900
    secondary: hex('#111827'), // Tailwind gray 900
    destructive: hex('#e40014'),
    card: hex('#ffffff'),
    'card-foreground': hex('#0a0a0a')
  } as Theme['tokens']
  assert.deepEqual(huedAnchors(tokens), [])
  for (const t of ['primary', 'ring', 'accent', 'secondary'] as const) {
    assert.ok(chroma(tokens[t]!) < HUELESS_CHROMA, t)
  }
  // The error red alone makes no palette: the fixed colours.
  const h = deriveHighlights({ dark: false, tokens })!
  assert.ok(ROLES.every((r) => h[r].from === 'fixed'))
  // Nor does it count beside a hued primary: the ingredients rotate from the primary instead.
  const blue = deriveHighlights({ dark: false, tokens: { ...tokens, primary: hex('#0870e4') } })!
  assert.deepEqual(ROLES.map((r) => h[r].from === 'fixed' && blue[r].from), ['primary', 'primary', 'primary'])
  assert.ok(blue.ingredient.rotated)
  // In every checked theme, no role takes its hue from a neutral token.
  for (const t of UI_THEMES) {
    const out = derive(t.name)
    for (const role of ROLES) {
      const from = out[role].from
      if (from !== 'fixed') {
        assert.ok(chroma(hex(t.tokens[from])) >= HUELESS_CHROMA, `${t.name} ${role} from ${from}`)
      }
    }
  }
})

test('an anchor in the hue of an earlier one is a repeat and is dropped', () => {
  // Armada's ring is its primary's blue; Catppuccin Latte's lavender ring is 22 degrees from its mauve.
  assert.deepEqual(distinctAnchors(huedAnchors(theme('Armada').tokens)).map((a) => a.token), ['primary'])
  assert.deepEqual(distinctAnchors(huedAnchors(theme('Catppuccin Latte').tokens)).map((a) => a.token), ['primary'])
  // GitHub's green primary and blue ring both stay.
  assert.deepEqual(distinctAnchors(huedAnchors(theme('GitHub Light Default').tokens)).map((a) => a.token), ['primary', 'ring'])
})

test('each anchor goes to the role whose home hue is nearest: blue cookware, orange ingredients, green timers', () => {
  const expect: Record<string, Partial<Record<Role, string>>> = {
    'GitHub Light Default': { ingredient: 'primary rotated', cookware: 'ring', timer: 'primary' },
    'GitHub Dark Dimmed': { ingredient: 'primary rotated', cookware: 'ring', timer: 'primary' },
    Armada: { ingredient: 'primary rotated', cookware: 'primary', timer: 'primary rotated' },
    'Tokyo Night': { ingredient: 'primary rotated', cookware: 'primary', timer: 'primary rotated' },
    'Catppuccin Mocha': { ingredient: 'primary rotated', cookware: 'primary', timer: 'primary rotated' },
    // An orange primary is the ingredients.
    'Claude Light': { ingredient: 'primary', cookware: 'primary rotated', timer: 'primary rotated' },
    Ember: { ingredient: 'primary', cookware: 'primary rotated', timer: 'primary rotated' }
  }
  for (const [name, roles] of Object.entries(expect)) {
    const h = derive(name)
    for (const [role, want] of Object.entries(roles)) {
      const got = h[role as Role]
      assert.equal(got.rotated ? `${got.from} rotated` : got.from, want, `${name} ${role}`)
    }
  }
})

test('the most roles go to anchors, then the least distance from home', () => {
  const home = homeHues(false)
  const at = (token: Token, h: number) => ({ token, lch: { l: 0.5, c: 0.15, h } })
  // A yellow primary is further from the timer's green than the ingredients' orange, but the
  // ingredients take the red accent, so yellow is the timer rather than going unused.
  const roles = assignRoles([at('primary', 100), at('accent', 25)], home)
  assert.equal(roles.ingredient?.token, 'accent')
  assert.equal(roles.timer?.token, 'primary')
  assert.equal(roles.cookware, undefined)
})

test('the three colours stay at least MIN_HUE_SEPARATION apart in every checked theme', () => {
  for (const t of UI_THEMES) {
    const h = derive(t.name)
    for (const [i, a] of ROLES.entries()) {
      for (const b of ROLES.slice(i + 1)) {
        const d = hueDistance(toOklch(h[a].color).h, toOklch(h[b].color).h)
        assert.ok(d >= MIN_HUE_SEPARATION - 1, `${t.name} ${a}/${b}: ${d.toFixed(1)}`)
      }
    }
  }
})

test('a role with no anchor rotates the hue of the first hued anchor, keeping its chroma', () => {
  // Nord: the frost-blue primary is the cookware; the timer is the primary turned to green, and the
  // ingredients the primary turned to orange, both at the primary's chroma.
  const nord = theme('Nord')
  const h = derive('Nord')
  assert.equal(h.timer.from, 'primary')
  assert.ok(h.timer.rotated)
  const timer = toOklch(h.timer.color)
  assert.ok(hueDistance(timer.h, homeHues(true).timer) < 2, `green: ${timer.h.toFixed(0)}`)
  assert.ok(Math.abs(timer.c - chroma(nord.tokens.primary!)) < 0.005, `chroma ${timer.c.toFixed(3)}`)
  const ingredient = toOklch(h.ingredient.color)
  assert.equal(h.ingredient.from, 'primary')
  assert.ok(hueDistance(ingredient.h, homeHues(true).ingredient) < 2, `orange: ${ingredient.h.toFixed(0)}`)
  assert.ok(Math.abs(ingredient.c - chroma(nord.tokens.primary!)) < 0.005, `chroma ${ingredient.c.toFixed(3)}`)
  // Claude Light has one hue, its orange: cookware and timer both rotate from it, at its chroma.
  const claude = derive('Claude Light')
  const orange = chroma(theme('Claude Light').tokens.primary!)
  assert.ok(Math.abs(toOklch(claude.cookware.color).c - orange) < 0.005)
  assert.ok(hueDistance(toOklch(claude.cookware.color).h, homeHues(false).cookware) < 2)
})

test('a rotated hue keeps clear of the roles already coloured', () => {
  assert.equal(freeHue(165, [20, 260]), 165, 'home is free')
  assert.equal(freeHue(165, [150]), 190, 'nearest clear hue to home')
  assert.equal(freeHue(40, [10]), 50)
  assert.equal(freeHue(320, [300]), 340)
})

test('every colour reaches AA on the card, and the timer in its chip at rest and hovered', () => {
  for (const t of UI_THEMES) {
    const h = derive(t.name)
    const card = hex(t.tokens.card)
    for (const role of ROLES) {
      const c = h[role].color
      assert.ok(contrast(c, card) >= AA, `${t.name} ${role}: ${h[role].contrast.card.toFixed(2)}`)
    }
    const timer = h.timer.color
    assert.ok(contrast(timer, tint(card, timer, CHIP_TINT)) >= AA, `${t.name} chip`)
    assert.ok(contrast(timer, tint(card, timer, CHIP_HOVER_TINT)) >= AA, `${t.name} hovered chip`)
  }
})

test('a theme colour under AA moves toward the ink and keeps its hue', () => {
  // Armada Light's #0870e4 is 4.4:1 on its #f8f8f9 card: a little darker.
  const primary = hex('#0870e4')
  const card = hex('#f8f8f9')
  assert.ok(contrast(primary, card) < AA)
  const cookware = derive('Armada Light').cookware
  assert.equal(cookware.from, 'primary')
  assert.ok(toOklch(cookware.color).l < toOklch(primary).l, 'darker')
  assert.ok(hueDistance(toOklch(cookware.color).h, toOklch(primary).h) < 2, 'same hue')
  // Armada's blue on its near-black card: lighter.
  const dark = derive('Armada').cookware
  assert.ok(toOklch(dark.color).l > toOklch(primary).l, 'lighter')
  // A colour that already passes stays exactly as the theme has it.
  assert.equal(toHex(derive('Catppuccin Mocha').cookware.color), '#cba6f7')
})

test('without a card or background token (outside Orca) there is nothing to derive', () => {
  assert.equal(deriveHighlights({ dark: false, tokens: { primary: hex('#0870e4') } }), null)
})

test('the anchor list covers every colour token Orca hands a frame but --destructive', () => {
  assert.ok(!(ANCHORS as readonly string[]).includes('destructive'))
  for (const t of UI_THEMES) {
    for (const k of Object.keys(t.tokens)) {
      assert.ok(k === 'destructive' || (ANCHORS as readonly string[]).includes(k), `${t.name} ${k}`)
    }
  }
})
