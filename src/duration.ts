/** ISO 8601 durations (`PT1H30M`, schema.org) to and from what people type (`1 h 30 min`). */

const ISO = /^P(?:(\d+(?:\.\d+)?)D)?(?:T(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)S)?)?$/i

export function isoToMinutes(iso: string): number | null {
  const m = iso.trim().match(ISO)
  if (!m || iso.trim().toUpperCase() === 'P' || iso.trim().toUpperCase() === 'PT') {
    return null
  }
  const [, d, h, min, s] = m
  return Number(d ?? 0) * 1440 + Number(h ?? 0) * 60 + Number(min ?? 0) + Number(s ?? 0) / 60
}

export function formatMinutes(total: number): string {
  const minutes = Math.round(total)
  if (minutes < 60) {
    return `${minutes} min`
  }
  const days = Math.floor(minutes / 1440)
  const hours = Math.floor((minutes % 1440) / 60)
  const mins = minutes % 60
  return [days ? `${days} d` : '', hours ? `${hours} h` : '', mins ? `${mins} min` : ''].filter(Boolean).join(' ')
}

/** `PT1H30M` as `1 h 30 min`; anything that is not ISO comes back as written. */
export function humanDuration(value: string): string {
  const minutes = isoToMinutes(value)
  return minutes === null ? value.trim() : formatMinutes(minutes)
}

/** Reads `90`, `90 min`, `1h30m`, `1 hour 30 minutes`, `1:30` or ISO; null when unclear. */
export function parseHumanDuration(text: string): number | null {
  const s = text.trim().toLowerCase()
  if (!s) {
    return null
  }
  const iso = isoToMinutes(s.toUpperCase())
  if (iso !== null) {
    return iso
  }
  if (/^\d+(?:\.\d+)?$/.test(s)) {
    return Number(s)
  }
  const clock = s.match(/^(\d+):(\d{2})$/)
  if (clock) {
    return Number(clock[1]) * 60 + Number(clock[2])
  }
  const re = /(\d+(?:\.\d+)?)\s*(days?|d|hours?|hrs?|h|minutes?|mins?|m|seconds?|secs?|s)(?![a-z])/g
  let total = 0
  let matched = ''
  for (const m of s.matchAll(re)) {
    const n = Number(m[1])
    const u = m[2]
    total += u.startsWith('d') ? n * 1440 : u.startsWith('h') ? n * 60 : u.startsWith('s') ? n / 60 : n
    matched += m[0]
  }
  const leftover = s.replace(re, '').replace(/\b(and)\b|[,\s]/g, '')
  return matched && !leftover ? total : null
}

export function minutesToIso(total: number): string {
  const minutes = Math.round(total)
  const hours = Math.floor(minutes / 60)
  const mins = minutes % 60
  if (!hours && !mins) {
    return 'PT0M'
  }
  return `PT${hours ? `${hours}H` : ''}${mins ? `${mins}M` : ''}`
}
