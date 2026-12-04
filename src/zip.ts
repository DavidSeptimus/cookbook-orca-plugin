/**
 * A small zip writer for Save all as…: stored (uncompressed) entries, UTF-8 names, no
 * dependencies. Recipe text is small and photos are already compressed, so deflate would gain
 * little. Read back by `unzip` in `formats/paprika.ts` and any unzip tool.
 */

export type ZipFile = { name: string; data: Uint8Array }

let table: Uint32Array | null = null

export function crc32(data: Uint8Array): number {
  if (!table) {
    table = new Uint32Array(256)
    for (let n = 0; n < 256; n++) {
      let c = n
      for (let k = 0; k < 8; k++) {
        c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
      }
      table[n] = c >>> 0
    }
  }
  let crc = 0xffffffff
  for (let i = 0; i < data.length; i++) {
    crc = table[(crc ^ data[i]) & 0xff] ^ (crc >>> 8)
  }
  return (crc ^ 0xffffffff) >>> 0
}

/** MS-DOS date and time, as zip headers store them (local time, 2-second steps). */
function dosTime(date: Date): { time: number; date: number } {
  const year = Math.max(1980, date.getFullYear())
  return {
    time: (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1),
    date: ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate()
  }
}

/** Total size of the zip `zip(files)` would write, without writing it. */
export function zipSize(files: ZipFile[]): number {
  const encoder = new TextEncoder()
  return files.reduce((n, f) => n + 76 + 2 * encoder.encode(f.name).length + f.data.length, 22)
}

export function zip(files: ZipFile[], when = new Date()): Uint8Array {
  if (files.length > 0xffff) {
    throw new Error(`A zip holds at most 65,535 files; this one would have ${files.length}.`)
  }
  const encoder = new TextEncoder()
  const out = new Uint8Array(zipSize(files))
  const view = new DataView(out.buffer)
  const { time, date } = dosTime(when)
  const central: { name: Uint8Array; crc: number; size: number; offset: number }[] = []
  let p = 0
  for (const file of files) {
    const name = encoder.encode(file.name)
    const crc = crc32(file.data)
    central.push({ name, crc, size: file.data.length, offset: p })
    view.setUint32(p, 0x04034b50, true)
    view.setUint16(p + 4, 20, true) // version needed: 2.0
    view.setUint16(p + 6, 0x0800, true) // names are UTF-8
    view.setUint16(p + 8, 0, true) // stored
    view.setUint16(p + 10, time, true)
    view.setUint16(p + 12, date, true)
    view.setUint32(p + 14, crc, true)
    view.setUint32(p + 18, file.data.length, true)
    view.setUint32(p + 22, file.data.length, true)
    view.setUint16(p + 26, name.length, true)
    view.setUint16(p + 28, 0, true)
    out.set(name, p + 30)
    out.set(file.data, p + 30 + name.length)
    p += 30 + name.length + file.data.length
  }
  const directory = p
  for (const entry of central) {
    view.setUint32(p, 0x02014b50, true)
    view.setUint16(p + 4, 0x0314, true) // made by: Unix, 2.0
    view.setUint16(p + 6, 20, true)
    view.setUint16(p + 8, 0x0800, true)
    view.setUint16(p + 10, 0, true)
    view.setUint16(p + 12, time, true)
    view.setUint16(p + 14, date, true)
    view.setUint32(p + 16, entry.crc, true)
    view.setUint32(p + 20, entry.size, true)
    view.setUint32(p + 24, entry.size, true)
    view.setUint16(p + 28, entry.name.length, true)
    view.setUint32(p + 38, 0o100644 << 16, true) // a regular file, rw-r--r--
    view.setUint32(p + 42, entry.offset, true)
    out.set(entry.name, p + 46)
    p += 46 + entry.name.length
  }
  view.setUint32(p, 0x06054b50, true)
  view.setUint16(p + 8, files.length, true)
  view.setUint16(p + 10, files.length, true)
  view.setUint32(p + 12, p - directory, true)
  view.setUint32(p + 16, directory, true)
  return out
}
