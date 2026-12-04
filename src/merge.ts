/**
 * Three-way line merge for recipe text: keeps the outside change (an agent writing the file) and
 * the person's unsaved edit when they touch different lines. Where both changed the same lines,
 * the person's edit wins; where both only added lines at the same place, both are kept.
 */

function splitKeepingEol(text: string): string[] {
  return text.match(/[^\r\n]*(?:\r\n|\n|\r)|[^\r\n]+$/g) ?? []
}

/** Base line index -> other line index for a longest common subsequence. */
function match(base: string[], other: string[]): Map<number, number> {
  const pairs = new Map<number, number>()
  let start = 0
  while (start < base.length && start < other.length && base[start] === other[start]) {
    pairs.set(start, start)
    start++
  }
  let endBase = base.length
  let endOther = other.length
  while (endBase > start && endOther > start && base[endBase - 1] === other[endOther - 1]) {
    endBase--
    endOther--
    pairs.set(endBase, endOther)
  }
  const n = endBase - start
  const m = endOther - start
  if (n === 0 || m === 0 || n * m > 4_000_000) {
    return pairs
  }
  // lengths[i][j]: LCS of base[start+i..endBase) and other[start+j..endOther).
  const lengths: Uint32Array[] = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1))
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      lengths[i][j] =
        base[start + i] === other[start + j] ? lengths[i + 1][j + 1] + 1 : Math.max(lengths[i + 1][j], lengths[i][j + 1])
    }
  }
  let i = 0
  let j = 0
  while (i < n && j < m) {
    if (base[start + i] === other[start + j]) {
      pairs.set(start + i, start + j)
      i++
      j++
    } else if (lengths[i + 1][j] >= lengths[i][j + 1]) {
      i++
    } else {
      j++
    }
  }
  return pairs
}

function same(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((line, i) => line === b[i])
}

export type MergeResult = { text: string; conflicts: number }

const ENDS_WITH_EOL = /(\r\n|\n|\r)$/

export function merge3(baseText: string, outsideText: string, mineText: string): MergeResult {
  // A last line without a break would differ from the same line with one; compare with breaks.
  const keepOpenEnd = !ENDS_WITH_EOL.test(mineText) && !ENDS_WITH_EOL.test(outsideText)
  const close = (t: string) => (t && !ENDS_WITH_EOL.test(t) ? `${t}\n` : t)
  const base = splitKeepingEol(close(baseText))
  const outside = splitKeepingEol(close(outsideText))
  const mine = splitKeepingEol(close(mineText))
  const toOutside = match(base, outside)
  const toMine = match(base, mine)
  const out: string[] = []
  let conflicts = 0
  let i = 0
  let j = 0
  let k = 0
  for (;;) {
    let p = i
    while (p < base.length && !(toOutside.has(p) && toMine.has(p))) {
      p++
    }
    const jt = p < base.length ? (toOutside.get(p) as number) : outside.length
    const km = p < base.length ? (toMine.get(p) as number) : mine.length
    const chunkBase = base.slice(i, p)
    const chunkOutside = outside.slice(j, jt)
    const chunkMine = mine.slice(k, km)
    if (same(chunkOutside, chunkBase)) {
      out.push(...chunkMine)
    } else if (same(chunkMine, chunkBase) || same(chunkOutside, chunkMine)) {
      out.push(...chunkOutside)
    } else if (chunkBase.length === 0) {
      out.push(...chunkOutside, ...chunkMine)
    } else if (chunkBase.length === chunkOutside.length && chunkBase.length === chunkMine.length) {
      // Edits to neighbouring lines (prep time here, cook time there): settle each line alone.
      chunkBase.forEach((line, n) => {
        const theirs = chunkOutside[n]
        const ours = chunkMine[n]
        if (ours !== line && theirs !== line && ours !== theirs) {
          conflicts++
        }
        out.push(ours !== line ? ours : theirs)
      })
    } else {
      conflicts++
      out.push(...chunkMine)
    }
    if (p >= base.length) {
      break
    }
    out.push(base[p])
    i = p + 1
    j = jt + 1
    k = km + 1
  }
  const text = out.join('')
  return { text: keepOpenEnd ? text.replace(/\n$/, '') : text, conflicts }
}


/**
 * The merge an editor session runs. `isValid` rejects a merge the format cannot read (JSON whose
 * commas no longer line up); then the person's version wins, as it would on a conflict.
 */
export function mergeText(base: string, outside: string, mine: string, isValid: (text: string) => boolean): string {
  if (mine === base || outside === mine) {
    return outside
  }
  if (outside === base) {
    return mine
  }
  const merged = merge3(base, outside, mine).text
  return isValid(merged) ? merged : mine
}
