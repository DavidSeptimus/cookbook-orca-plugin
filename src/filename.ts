/** File names from recipe titles, for Save as and the Recipes panel's New recipe. */

const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)$/i

/** A file name from a title, safe on macOS, Windows and Linux: no path or reserved characters, at most 100 characters. */
export function safeFileName(title: string): string {
  let s = title
    .normalize('NFC')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/[/\\:*?"<>|]/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[.\s]+|[.\s]+$/g, '')
  const chars = Array.from(s)
  if (chars.length > 100) {
    s = chars.slice(0, 100).join('').replace(/[.\s]+$/, '')
  }
  if (!s) {
    return 'Untitled recipe'
  }
  return RESERVED.test(s) ? `${s} recipe` : s
}
