/**
 * The inline markup notes may carry, as Cooklang notes allow: `**strong**`, `*emphasis*` (or
 * `__`/`_`) and `[links](https://…)`. The card draws the parts as DOM, the print page as HTML.
 */

export type NotePart =
  | { kind: 'text' | 'strong' | 'em'; text: string }
  | { kind: 'link'; text: string; href: string }

const MARKUP = /\*\*([^*]+)\*\*|__([^_]+)__|\*([^*\s][^*]*)\*|(?<![\p{L}\p{N}])_([^_\s][^_]*)_(?![\p{L}\p{N}])|\[([^\]]+)\]\(<?([^)\s>]+)>?\)/gu

/** A note's text split into plain, strong, emphasised and linked runs. Links other than http(s) and mailto stay text. */
export function noteParts(text: string): NotePart[] {
  const out: NotePart[] = []
  const plain = (t: string) => {
    if (t) {
      out.push({ kind: 'text', text: t })
    }
  }
  let last = 0
  for (const m of text.matchAll(MARKUP)) {
    plain(text.slice(last, m.index))
    if (m[1] || m[2]) {
      out.push({ kind: 'strong', text: m[1] ?? m[2] })
    } else if (m[3] || m[4]) {
      out.push({ kind: 'em', text: m[3] ?? m[4] })
    } else if (/^(https?:|mailto:)/i.test(m[6])) {
      out.push({ kind: 'link', text: m[5], href: m[6] })
    } else {
      plain(m[5])
    }
    last = (m.index ?? 0) + m[0].length
  }
  plain(text.slice(last))
  return out
}
