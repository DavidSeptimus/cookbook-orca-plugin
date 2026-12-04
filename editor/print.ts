/**
 * Print… in the Recipe view: the recipe as the Cookbook page set for paper (src/print.ts), in
 * the Scale and Units on screen, whichever style the view shows.
 *
 * Orca hosts a custom editor in an isolated frame, an Electron <webview> (sandboxed, context
 * isolated, dialogs off). window.print() there opens the system print dialog, with Save as PDF.
 * The page to print is drawn into its own root that only print media shows, so the card, its
 * controls and the timer strip never reach the paper. When Orca's isolated frames are turned off
 * it falls back to an iframe sandboxed without allow-modals, where Chromium ignores
 * window.print(); there the control saves the same page as a self-contained HTML file to print
 * from a browser instead, through Orca's save dialog. Printing here loads EB Garamond from
 * assets/fonts by URL (editor/book-styles.ts); the saved page embeds the same files, which the
 * plugin's worker reads when the page is saved (library/print-fonts.ts).
 */

import { safeFileName } from '../src/filename'
import type { Recipe } from '../src/model'
import { printAccent, printBody, printCss, printableHtml, type FontFile, type PrintView } from '../src/print'
import { h } from './dom'
import { bookAccent } from './palette-fit'
import type { SaveNotice } from './save-menu'

/**
 * Whether window.print() can open a dialog here: true at the top of Orca's webview, false in the
 * sandboxed iframe fallback (it has a parent and no allow-modals).
 */
export function framePrints(): boolean {
  try {
    return window.top === window.self
  } catch {
    return false
  }
}

/** On screen the print root is hidden; on paper it is all there is. */
const FRAME_CSS = `
@media screen { .rc-print { display: none !important; } }
@media print {
  html, body { background: #fff !important; color: #000 !important; margin: 0 !important; padding: 0 !important; }
  body > :not(.rc-print) { display: none !important; }
}
`

function installStyle(accent: string): void {
  let style = document.getElementById('rc-print-style')
  if (!style) {
    style = h('style', { id: 'rc-print-style' })
    document.head.append(style)
  }
  style.textContent = FRAME_CSS + printCss(accent)
}

/** The page's faces and photo, loaded before the print snapshot is taken (the Card style never loads the faces). */
async function ready(root: HTMLElement): Promise<void> {
  const faces = ['400 1em "RC Garamond"', 'italic 400 1em "RC Garamond"', '600 1em "RC Garamond"']
  const loading = [
    ...(document.fonts ? faces.map((face) => document.fonts.load(face).catch(() => [])) : []),
    ...Array.from(root.querySelectorAll('img')).map((img) => img.decode().catch(() => undefined))
  ]
  await Promise.race([Promise.all(loading), new Promise((resolve) => setTimeout(resolve, 2000))])
}

/**
 * Opens the print dialog for the recipe. Resolves false when the frame ignored the request: no
 * `beforeprint`, so no dialog. In Orca's webview window.print() returns once the dialog closes.
 */
export async function printRecipe(recipe: Recipe, view: PrintView): Promise<boolean> {
  installStyle(printAccent(bookAccent()))
  document.querySelector('.rc-print')?.remove()
  const root = h('div', { class: 'rc-print' })
  root.innerHTML = printBody(recipe, view)
  document.body.append(root)
  let started = false
  const mark = () => {
    started = true
  }
  const title = document.title
  window.addEventListener('beforeprint', mark)
  try {
    await ready(root)
    // The print dialog's Save as PDF names the file after the page.
    document.title = recipe.title || 'Untitled recipe'
    window.print()
  } finally {
    window.removeEventListener('beforeprint', mark)
    document.title = title
    root.remove()
  }
  return started
}

/** The bundled fonts as the worker reads them from assets/fonts, or null when it can't. */
export async function printFonts(): Promise<FontFile[] | null> {
  try {
    const answer = (await globalThis.orca?.plugin?.request('print.fonts', {}, { timeoutMs: 10000 })) as { fonts?: FontFile[] } | undefined
    return answer?.fonts?.length ? answer.fonts : null
  } catch {
    // No worker (not approved yet): the page still saves, set in the browser's serif.
    return null
  }
}

/** Writes the page as one HTML file, fonts and photo inside, through Orca's save dialog. Null when cancelled. */
export async function savePrintable(recipe: Recipe, view: PrintView): Promise<SaveNotice | null> {
  const files = globalThis.orca?.files
  if (!files) {
    throw new Error('Saving needs Orca’s desktop app.')
  }
  const fonts = await printFonts()
  const html = printableHtml(recipe, view, printAccent(bookAccent()), fonts ?? [])
  const result = await files.saveAs({ suggestedName: `${safeFileName(recipe.title)}.html`, mimeType: 'text/html', data: html })
  if (result.status !== 'saved') {
    return null
  }
  return {
    error: false,
    title: `Saved “${recipe.title || 'Untitled recipe'}” as a printable page.`,
    lines: [
      'Orca’s editor frame can’t print here, so open the page in your browser and print it from there, or choose Save as PDF in the print dialog.',
      ...(fonts ? [] : ['The plugin’s worker couldn’t read its fonts, so the page is set in another serif instead of EB Garamond.'])
    ]
  }
}

const CANT_PRINT = 'Orca’s editor frame can’t open the print dialog here, so this saves the page to print from your browser.'

/**
 * The bar's control: Print… where the frame prints, else Save printable page…. `show` gets the
 * notice to show (null to clear it).
 */
export function printControl(recipe: Recipe, view: PrintView, show: (notice: SaveNotice | null) => void): HTMLElement {
  const fail = (error: Error) => show({ error: true, title: 'Couldn’t save.', lines: [error.message] })
  const save = () => void savePrintable(recipe, view).then(show, fail)
  if (!framePrints()) {
    return h('button', { type: 'button', class: 'rc-btn', title: CANT_PRINT, onclick: save }, 'Save printable page…')
  }
  const print = () =>
    void printRecipe(recipe, view).then(
      (printed) =>
        show(
          printed
            ? null
            : {
                error: false,
                title: 'The print dialog didn’t open.',
                lines: ['Orca’s editor frame ignored the request. Save the page instead, then print it from your browser.'],
                action: { label: 'Save printable page…', run: save }
              }
        ),
      (error: Error) => show({ error: true, title: 'Couldn’t print.', lines: [error.message] })
    )
  return h('button', { type: 'button', class: 'rc-btn', title: 'Print this recipe as a Cookbook page, or save it as PDF from the print dialog', onclick: print }, 'Print…')
}
