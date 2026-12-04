/**
 * Save as… for read-only recipes (Paprika): this recipe as Cooklang, schema.org JSON or its photo,
 * and for an archive every recipe as one zip. Orca's save dialog writes the file (`files.saveAs`
 * needs the click, so each save starts from a menu item's press and calls it before any await);
 * the plugin never learns the path, and the source file is never touched. The same menu's Convert
 * to Cooklang or JSON writes the copy in the workspace instead and opens it (editor/convert.ts).
 */

import { convertAll, convertRecipe, NOTES_FILE, photoOf, safeFileName, TARGETS, type Target } from '../src/convert'
import type { RecipeFile } from '../src/model'
import { h, ICONS } from './dom'
import { canConvert, CONVERT_LABELS, openConvert } from './convert'

export type SaveNotice = {
  error: boolean
  title: string
  lines: string[]
  /** A button under the text, for what to do next. */
  action?: { label: string; run: () => void }
}

/** `divided` draws a line above the item, starting a group. */
type MenuItem = { label: string; detail: string; run: () => void; divided?: boolean }

/** At most this many notices show in the card; a zip has them all in its notes file. */
const SHOWN = 5

let openMenu: string | null = null
let focusItem = -1
let listening = false

function closeMenu(redraw: () => void) {
  if (openMenu) {
    openMenu = null
    redraw()
  }
}

/** A button that opens a menu below it: Orca's dropdown menu, with arrow keys, Escape and click-away. */
function menuButton(id: string, label: string, items: MenuItem[], redraw: () => void): HTMLElement {
  if (!listening) {
    listening = true
    document.addEventListener('pointerdown', (e) => {
      if (openMenu && !(e.target as HTMLElement | null)?.closest?.('.rc-menu-wrap')) {
        closeMenu(redraw)
      }
    })
  }
  const expanded = openMenu === id
  const chevron = h('span', { class: 'rc-btn-icon', 'aria-hidden': 'true' })
  chevron.innerHTML = ICONS.down
  const button = h('button', {
    type: 'button',
    class: 'rc-btn',
    'aria-haspopup': 'menu',
    'aria-expanded': String(expanded),
    'aria-controls': expanded ? `${id}-menu` : undefined,
    onclick: () => {
      openMenu = expanded ? null : id
      focusItem = expanded ? -1 : 0
      redraw()
    },
    onkeydown: (e) => {
      const key = (e as KeyboardEvent).key
      if ((key === 'ArrowDown' || key === 'ArrowUp') && !expanded) {
        e.preventDefault()
        openMenu = id
        focusItem = key === 'ArrowDown' ? 0 : items.length - 1
        redraw()
      }
    }
  }, label, chevron)
  button.dataset.key = `menu:${id}`
  const wrap = h('div', { class: 'rc-menu-wrap' }, button)
  if (!expanded) {
    return wrap
  }
  const menu = h('div', { class: 'rc-menu', role: 'menu', id: `${id}-menu`, 'aria-label': label })
  const buttons = items.map((item) =>
    h('button', {
      type: 'button',
      role: 'menuitem',
      class: 'rc-menu-item',
      tabindex: '-1',
      onclick: () => {
        openMenu = null
        item.run()
        document.querySelector<HTMLButtonElement>(`[data-key="menu:${id}"]`)?.focus()
      }
    }, h('span', {}, item.label), h('span', { class: 'rc-menu-detail' }, item.detail))
  )
  buttons.forEach((b, i) => (b.dataset.key = `menu:${id}:${i}`))
  items.forEach((item, i) => menu.append(...(item.divided ? [h('div', { class: 'rc-menu-sep', role: 'separator' }), buttons[i]] : [buttons[i]])))
  menu.addEventListener('keydown', (e) => {
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement)
    const move = (to: number) => {
      e.preventDefault()
      buttons[(to + buttons.length) % buttons.length].focus()
    }
    if (e.key === 'ArrowDown') {
      move(at + 1)
    } else if (e.key === 'ArrowUp') {
      move(at - 1)
    } else if (e.key === 'Home') {
      move(0)
    } else if (e.key === 'End') {
      move(buttons.length - 1)
    } else if (e.key === 'Escape' || e.key === 'Tab') {
      if (e.key === 'Escape') {
        e.preventDefault()
      }
      openMenu = null
      redraw()
      document.querySelector<HTMLButtonElement>(`[data-key="menu:${id}"]`)?.focus()
    }
  })
  wrap.append(menu)
  // The card restores focus to the button after a redraw; the open menu takes it from there.
  if (focusItem >= 0) {
    const index = focusItem
    focusItem = -1
    requestAnimationFrame(() => buttons[Math.min(index, buttons.length - 1)]?.isConnected && buttons[Math.min(index, buttons.length - 1)].focus())
  }
  return wrap
}

async function save(data: string | Uint8Array, suggestedName: string, mimeType: string): Promise<boolean> {
  const files = globalThis.orca?.files
  if (!files) {
    throw new Error('Saving needs Orca’s desktop app.')
  }
  // Bytes go as an ArrayBuffer of exactly their length, the form every Orca version takes.
  const result = await files.saveAs({ suggestedName, mimeType, data: typeof data === 'string' ? data : data.slice().buffer })
  return result.status === 'saved'
}

function shortList(notices: string[], more: string): string[] {
  if (notices.length <= SHOWN) {
    return notices
  }
  return [...notices.slice(0, SHOWN), `…and ${notices.length - SHOWN} more${more}.`]
}

/**
 * The Save as… menu for the recipe showing, and Save all as… for an archive. `size` is the Paprika
 * file's size in bytes, for Convert to find it. `done` gets the notice to show after a save (null
 * when the dialog was cancelled).
 */
export function saveControls(file: RecipeFile, index: number, size: number, done: (notice: SaveNotice | null) => void, redraw: () => void): HTMLElement[] {
  const recipe = file.recipes[index]
  const run = (work: () => Promise<SaveNotice | null>) => {
    redraw()
    work().then(done, (error: Error) => done({ error: true, title: 'Couldn’t save.', lines: [error.message] }))
  }
  const one = (target: Target): MenuItem => ({
    label: TARGETS[target].label,
    detail: TARGETS[target].extension,
    run: () =>
      run(async () => {
        const converted = convertRecipe(recipe, target)
        if (!(await save(converted.text, converted.name, TARGETS[target].mime))) {
          return null
        }
        return {
          error: false,
          title: `Saved “${recipe.title || 'Untitled recipe'}” as ${TARGETS[target].label}.`,
          lines: converted.notices.length ? converted.notices : ['Everything carried over.']
        }
      })
  })
  const items = [one('cooklang'), one('schema-org')]
  const photo = photoOf(recipe)
  if (photo) {
    items.push({
      label: 'Photo',
      detail: photo.extension,
      run: () =>
        run(async () => {
          const saved = await save(photo.bytes, safeFileName(recipe.title) + photo.extension, photo.mime)
          return saved
            ? { error: false, title: 'Saved the photo.', lines: ['Keep it beside the recipe with the same name, and Cooklang apps show it with the recipe.'] }
            : null
        })
    })
  }
  if (canConvert()) {
    for (const target of ['cooklang', 'schema-org'] as const) {
      items.push({
        label: `Convert to ${CONVERT_LABELS[target]}`,
        detail: 'in workspace',
        divided: target === 'cooklang',
        run: () => openConvert(target, recipe, index, size, redraw)
      })
    }
  }
  const controls = [menuButton('save-one', 'Save as…', items, redraw)]
  if (file.recipes.length > 1) {
    const all = (target: Target): MenuItem => ({
      label: TARGETS[target].label,
      detail: `${file.recipes.length} × ${TARGETS[target].extension}, .zip`,
      run: () =>
        run(async () => {
          const archive = convertAll(file.recipes, target)
          const name = `Paprika recipes (${TARGETS[target].short}).zip`
          if (!(await save(archive.bytes, name, 'application/zip'))) {
            return null
          }
          const photos = archive.photos ? `, with ${archive.photos} photo${archive.photos === 1 ? '' : 's'}` : ''
          const unread = file.warnings.length
            ? [`${file.warnings.length} recipe${file.warnings.length === 1 ? '' : 's'} in this archive couldn’t be read, so ${file.warnings.length === 1 ? 'it isn’t' : 'they aren’t'} in the zip.`]
            : []
          const notices = archive.notices.length ? shortList(archive.notices, ` in ${NOTES_FILE} in the zip`) : ['Everything carried over.']
          return {
            error: false,
            title: `Saved ${archive.recipes} recipes as ${TARGETS[target].label}${photos}.`,
            lines: [...unread, ...notices]
          }
        })
    })
    controls.push(menuButton('save-all', 'Save all as…', [all('cooklang'), all('schema-org')], redraw))
  }
  return controls
}

/** The notice after a save, with a button to dismiss it. */
export function saveNoticeView(notice: SaveNotice, dismiss: () => void): HTMLElement {
  const close = h('button', { type: 'button', class: 'rc-icon rc-notice-close', title: 'Dismiss', 'aria-label': 'Dismiss', onclick: dismiss })
  close.innerHTML = ICONS.remove
  const body = h('div', {}, h('b', {}, notice.title))
  if (notice.lines.length === 1) {
    body.append(' ', notice.lines[0])
  } else if (notice.lines.length) {
    body.append(h('ul', { class: 'rc-notice-list' }, ...notice.lines.map((line) => h('li', {}, line))))
  }
  if (notice.action) {
    body.append(h('div', { class: 'rc-notice-actions' }, h('button', { type: 'button', class: 'rc-btn', onclick: notice.action.run }, notice.action.label)))
  }
  return h('div', { class: notice.error ? 'rc-notice rc-save-notice error' : 'rc-notice rc-save-notice', role: notice.error ? 'alert' : 'status' }, body, close)
}
