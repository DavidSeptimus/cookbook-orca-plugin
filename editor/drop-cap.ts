/**
 * The Cookbook page's initial on its first step, drawn by CSS `initial-letter` on ::first-letter
 * (book-styles.ts) so the step's text stays whole for selection and screen readers. The rules are
 * in src/drop-cap.ts; this measures the step as laid out: how many lines it has, to drop or raise
 * the initial, and how wide the initial is, to set it beside its word in the number column.
 * It measures again whenever the step's width or the fonts change.
 */

import { capShape, capShift, lineCount } from '../src/drop-cap'

export function markDropCap(txt: HTMLElement, initial: string): void {
  txt.classList.add('bk-cap')
  txt.dataset.cap = 'drop'
  if (typeof ResizeObserver === 'undefined') {
    return
  }
  const observer = new ResizeObserver(() => {
    if (!txt.isConnected) {
      observer.disconnect()
      return
    }
    measure(txt, initial)
  })
  observer.observe(txt)
  void document.fonts?.ready.then(() => txt.isConnected && measure(txt, initial))
}

function measure(txt: HTMLElement, initial: string): void {
  const start = firstText(txt)
  if (!start || (start.nodeValue ?? '').length < initial.length) {
    return
  }
  const cap = document.createRange()
  cap.setStart(start, 0)
  cap.setEnd(start, initial.length)
  const rest = document.createRange()
  rest.setStart(start, initial.length)
  rest.setEnd(txt, txt.childNodes.length)
  const shape = capShape(lineCount(Array.from(rest.getClientRects())))
  if (txt.dataset.cap !== shape) {
    txt.dataset.cap = shape
  }
  // The initial hangs in the step-number column, from the number's left edge to the words'.
  const num = txt.parentElement?.querySelector('.rc-num')
  const gutter = num ? txt.getBoundingClientRect().left - num.getBoundingClientRect().left : 0
  const gap = parseFloat(getComputedStyle(txt, '::first-letter').marginRight) || 0
  const shift = `${capShift(cap.getBoundingClientRect().width, gap, gutter).toFixed(2)}px`
  if (txt.style.getPropertyValue('--bk-cap-shift') !== shift) {
    txt.style.setProperty('--bk-cap-shift', shift)
  }
}

function firstText(el: HTMLElement): Text | null {
  return document.createTreeWalker(el, NodeFilter.SHOW_TEXT).nextNode() as Text | null
}
