/**
 * Kitchen timers for cook mode. They live in the editor frame only: they keep running while you
 * move between steps or back to the card, and stop when the tab closes. A finished timer stays
 * highlighted until dismissed, and its alert (alerts.ts) goes out once each time it runs out.
 */

import { formatClock, formatDuration } from '../src/cook'
import type { TimerAlert } from './alerts'
import { h } from './dom'

/** What a timer button starts. */
export type TimerStart = TimerAlert & {
  /** Shown on the strip: `Step 4 · 55–65 minutes`. */
  label: string
  seconds: number
}

export type Timer = TimerAlert & {
  id: number
  label: string
  total: number
  /** When it ends, while running; null while paused or done. */
  endsAt: number | null
  /** Seconds left while paused. */
  remaining: number
  done: boolean
}

const TITLE = 'Recipe'

/** Where finished timers are announced. */
export type TimerAlerts = {
  /** A press started or changed a timer: the moment to wake audio. */
  arm(): void
  /** A timer ran out; called once each time it does. */
  finished(timer: Timer): void
  /** Dismiss or +1 min: stop the alarm ringing. */
  silence(): void
  /** No timers left. */
  idle(): void
}

export type TimerBoardOptions = {
  onChange: () => void
  alerts: TimerAlerts
  now?: () => number
  /** Calls `tick` every `ms`; returns what stops it. */
  every?: (tick: () => void, ms: number) => () => void
}

const everyInterval = (tick: () => void, ms: number) => {
  const id = setInterval(tick, ms)
  return () => clearInterval(id)
}

export class TimerBoard {
  timers: Timer[] = []
  private nextId = 1
  private stopTicking: (() => void) | null = null
  private readonly onChange: () => void
  private readonly alerts: TimerAlerts
  private readonly now: () => number
  private readonly every: (tick: () => void, ms: number) => () => void

  constructor(options: TimerBoardOptions) {
    this.onChange = options.onChange
    this.alerts = options.alerts
    this.now = options.now ?? Date.now
    this.every = options.every ?? everyInterval
  }

  get running(): boolean {
    return this.timers.some((t) => t.endsAt !== null)
  }

  start(spec: TimerStart) {
    this.alerts.arm()
    const { seconds, ...rest } = spec
    this.timers.push({ ...rest, id: this.nextId++, total: seconds, endsAt: this.now() + seconds * 1000, remaining: seconds, done: false })
    this.ensureTicking()
    this.onChange()
  }

  left(t: Timer): number {
    return t.endsAt !== null ? (t.endsAt - this.now()) / 1000 : t.remaining
  }

  toggle(id: number) {
    const t = this.timers.find((x) => x.id === id)
    if (!t || t.done) {
      return
    }
    if (t.endsAt !== null) {
      t.remaining = this.left(t)
      t.endsAt = null
    } else {
      this.alerts.arm()
      t.endsAt = this.now() + t.remaining * 1000
      this.ensureTicking()
    }
    this.onChange()
  }

  addMinute(id: number) {
    const t = this.timers.find((x) => x.id === id)
    if (!t) {
      return
    }
    this.alerts.silence()
    this.alerts.arm()
    if (t.done) {
      // Runs again, and alerts again when it runs out.
      t.done = false
      t.endsAt = this.now() + 60_000
    } else if (t.endsAt !== null) {
      t.endsAt += 60_000
    } else {
      t.remaining += 60
    }
    t.total += 60
    this.ensureTicking()
    this.onChange()
  }

  remove(id: number) {
    this.timers = this.timers.filter((t) => t.id !== id)
    this.alerts.silence()
    if (!this.timers.length) {
      this.alerts.idle()
    }
    this.updateTitle()
    this.onChange()
  }

  /** The strip of timers; their clocks update in place every second without redrawing the card. */
  render(): HTMLElement | null {
    if (!this.timers.length) {
      return null
    }
    const strip = h('div', { class: 'ck-timers', role: 'region', 'aria-label': 'Timers' })
    for (const t of this.timers) {
      const clock = h('span', { class: 'ck-clock', 'aria-live': t.done ? 'assertive' : 'off' }, t.done ? 'Done' : formatClock(this.left(t)))
      clock.dataset.timer = String(t.id)
      strip.append(
        h('div', { class: `ck-timer${t.done ? ' done' : t.endsAt === null ? ' paused' : ''}` },
          h('span', { class: 'ck-timer-label', title: `${t.label} (${formatDuration(t.total)})` }, t.label),
          clock,
          t.done ? null : h('button', { type: 'button', class: 'rc-btn ghost tiny', onclick: () => this.toggle(t.id) }, t.endsAt === null ? 'Resume' : 'Pause'),
          h('button', { type: 'button', class: 'rc-btn ghost tiny', onclick: () => this.addMinute(t.id) }, '+1 min'),
          h('button', { type: 'button', class: 'rc-btn ghost tiny', 'aria-label': `Dismiss ${t.label}`, onclick: () => this.remove(t.id) }, t.done ? 'Dismiss' : '✕'))
      )
    }
    return strip
  }

  private ensureTicking() {
    this.stopTicking ??= this.every(() => this.tick(), 250)
  }

  /** Marks timers that ran out as done, and alerts once for each. */
  tick() {
    const finished: Timer[] = []
    for (const t of this.timers) {
      if (t.endsAt !== null && this.left(t) <= 0) {
        t.endsAt = null
        t.remaining = 0
        t.done = true
        finished.push(t)
      }
    }
    for (const t of finished) {
      this.alerts.finished(t)
    }
    if (finished.length) {
      this.updateTitle()
      this.onChange()
    } else if (typeof document !== 'undefined') {
      for (const t of this.timers) {
        const el = document.querySelector(`[data-timer="${t.id}"]`)
        if (el && !t.done) {
          el.textContent = formatClock(this.left(t))
        }
      }
    }
    if (!this.running && this.stopTicking) {
      this.stopTicking()
      this.stopTicking = null
    }
  }

  private updateTitle() {
    if (typeof document !== 'undefined') {
      document.title = this.timers.some((t) => t.done) ? `⏰ ${TITLE}` : TITLE
    }
  }
}
