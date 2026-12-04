/**
 * Where a caret at `at` in `before` belongs in `after`:
 * kept before the change, shifted after it, and at the change's end when it was inside it. The
 * change is the span between the longest common start and end of the two texts.
 */
export function caretAfterChange(before: string, after: string, at: number): number {
  let head = 0
  while (head < before.length && head < after.length && before[head] === after[head]) {
    head++
  }
  let tail = 0
  while (tail < before.length - head && tail < after.length - head && before[before.length - 1 - tail] === after[after.length - 1 - tail]) {
    tail++
  }
  if (at <= head) {
    return at
  }
  if (at >= before.length - tail) {
    return at + after.length - before.length
  }
  return after.length - tail
}
