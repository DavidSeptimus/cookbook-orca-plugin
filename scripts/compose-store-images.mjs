// Makes the plugin page's cover and screenshots (screenshots/) from the editor shots in
// docs/screenshots, without taking new ones. Orca asks for 16:10: a screenshot at least 1280×800
// and at most 1536 KB, the cover at least 800×500 and at most 1024 KB. The editor shots are
// 1000 px wide, so each screenshot shows one view at its own size, cropped, in a window on a
// plain backdrop in the view's theme. The cover is smaller and shows two views side by side.
//
//   node scripts/compose-store-images.mjs
//
// Needs ImageMagick 7 (`magick`). Run it again after retaking the shots it uses.
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, renameSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const shots = join(root, 'docs/screenshots')
const out = join(root, 'screenshots')

const WIDTH = 1600
const HEIGHT = 1000
const SCREENSHOT_MAX_BYTES = 1536 * 1024
const COVER_MAX_BYTES = 1024 * 1024
const GAP = 40
const RADIUS = 12

// Backdrop, window border: Orca's default themes' greys, a step away from the page
const THEMES = {
  light: { backdrop: '#ebebeb', border: '#d4d4d4', shadow: '#00000030' },
  dark: { backdrop: '#1c1c1c', border: '#333333', shadow: '#00000080' }
}

// Each picture: its views, left to right, top-aligned and centred. `crop` is x, y, width, height
// in the shot: the shots are the editor area, so the crop drops the empty part right of the card
// and the bottom of long pages.
const SCREENSHOTS = [
  {
    file: 'card.png',
    theme: 'light',
    views: [
      { shot: 'recipes-panel-light.png', crop: [0, 0, 360, 888] },
      { shot: 'cooklang-link-light.png', crop: [0, 0, 884, 944] }
    ]
  },
  { file: 'cookbook.png', theme: 'dark', views: [{ shot: 'cooklang-cookbook-dark.png', crop: [80, 0, 840, 936] }] },
  { file: 'cook.png', theme: 'light', views: [{ shot: 'cooklang-cook-light.png', crop: [80, 0, 840, 570] }] },
  { file: 'edit.png', theme: 'dark', views: [{ shot: 'cooklang-edit-problem-dark.png', crop: [0, 0, 884, 936] }] },
  { file: 'paprika.png', theme: 'light', views: [{ shot: 'paprika-archive-light.png', crop: [0, 0, 1000, 936] }] },
  { file: 'metric.png', theme: 'dark', views: [{ shot: 'cooklang-metric-dark.png', crop: [0, 0, 884, 936] }] }
]

const work = mkdtempSync(join(tmpdir(), 'cookbook-store-'))
const magick = (...args) => execFileSync('magick', args, { stdio: ['ignore', 'ignore', 'inherit'] })

/** The view cropped (and scaled), with round corners, a border and a shadow; returns its file and size with the shadow. */
function windowOf(view, theme, scale, index) {
  const [x, y, w, h] = view.crop
  const file = join(work, `window-${index}.png`)
  const width = Math.round(w * scale)
  const height = Math.round(h * scale)
  magick(
    join(shots, view.shot),
    '-crop', `${w}x${h}+${x}+${y}`, '+repage',
    '-resize', `${width}x${height}!`,
    '(', '-size', `${width}x${height}`, 'xc:none', '-fill', 'white',
    '-draw', `roundrectangle 0,0,${width - 1},${height - 1},${RADIUS},${RADIUS}`, ')',
    '-alpha', 'set', '-compose', 'DstIn', '-composite', '-compose', 'Over',
    '-fill', 'none', '-stroke', THEMES[theme].border, '-strokewidth', '1',
    '-draw', `roundrectangle 0,0,${width - 1},${height - 1},${RADIUS},${RADIUS}`,
    '(', '+clone', '-background', THEMES[theme].shadow, '-shadow', '60x12+0+6', ')',
    '+swap', '-background', 'none', '-layers', 'merge', '+repage',
    file
  )
  return { file, width, height }
}

/** Lays the views side by side, centred, at `scale`, on the backdrop of each view's own theme. */
function compose(views, scale, target) {
  const windows = views.map((view, i) => ({ view, ...windowOf(view, view.theme, scale, i) }))
  const used = views.reduce((sum, v) => sum + Math.round(v.crop[2] * scale), 0) + GAP * (views.length - 1)
  const tallest = Math.max(...views.map((v) => Math.round(v.crop[3] * scale)))
  let x = Math.round((WIDTH - used) / 2)
  const top = Math.round((HEIGHT - tallest) / 2)
  // Each view's backdrop runs from halfway into the gap before it to halfway into the gap after
  const args = ['-size', `${WIDTH}x${HEIGHT}`, `xc:${THEMES[views[0].theme].backdrop}`]
  const placed = []
  for (const [i, v] of windows.entries()) {
    const width = Math.round(v.view.crop[2] * scale)
    if (i > 0) {
      const from = x - GAP / 2
      args.push('-fill', THEMES[v.view.theme].backdrop, '-draw', `rectangle ${from},0,${WIDTH},${HEIGHT}`)
    }
    // The shadow (sigma 12, 6 down) puts the window 24 in from the left and 18 down
    placed.push(['(', v.file, ')', '-geometry', `+${x - 24}+${top - 18}`, '-composite'])
    x += width + GAP
  }
  for (const p of placed) args.push(...p)
  magick(...args, target)
}

mkdirSync(out, { recursive: true })
try {
  for (const picture of SCREENSHOTS) {
    const target = join(work, picture.file)
    compose(picture.views.map((v) => ({ ...v, theme: picture.theme })), 1, target)
    const bytes = statSync(target).size
    if (bytes > SCREENSHOT_MAX_BYTES) throw new Error(`${picture.file} is ${bytes} bytes, over Orca's ${SCREENSHOT_MAX_BYTES}`)
    renameSync(target, join(out, picture.file))
    console.log(`screenshots/${picture.file}  ${Math.round(bytes / 1024)} KB`)
  }

  // The cover: the Card in the light theme beside the Cookbook page in the dark one
  const cover = join(work, 'cover.webp')
  const png = join(work, 'cover.png')
  compose(
    [
      { shot: 'cooklang-light.png', crop: [0, 0, 884, 1000], theme: 'light' },
      { shot: 'cooklang-cookbook-dark.png', crop: [80, 0, 840, 1000], theme: 'dark' }
    ],
    0.84,
    png
  )
  magick(png, '-quality', '90', cover)
  const bytes = statSync(cover).size
  if (bytes > COVER_MAX_BYTES) throw new Error(`cover.webp is ${bytes} bytes, over Orca's ${COVER_MAX_BYTES}`)
  renameSync(cover, join(out, 'cover.webp'))
  console.log(`screenshots/cover.webp  ${Math.round(bytes / 1024)} KB`)
} finally {
  rmSync(work, { recursive: true, force: true })
}
