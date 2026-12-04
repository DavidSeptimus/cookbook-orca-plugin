/**
 * What happens when a kitchen timer runs out, besides the strip flashing: an alarm that rings in
 * the tab and a desktop notification through Orca (`notifications:show`), each switched by a plugin
 * setting (`settings:own`), as is how long the alarm rings. Each finish logs one line, so
 * `orca plugin logs` shows what played.
 *
 * Sound: Orca's editor frame is a sandboxed webview with Electron's default autoplay policy, so Web
 * Audio needs no press. The tab keeps one AudioContext, made when a timer starts and woken again
 * whenever the system or Chromium suspends or interrupts it while timers run. The ring is
 * synthesized here (`ringCycle`), not a recording.
 */

export const SOUND_SETTING = 'timerSound'
export const RING_SETTING = 'timerRingSeconds'
export const NOTIFICATION_SETTING = 'timerNotification'
/** The choices Settings offers for how long the alarm rings. */
export const RING_CHOICES = [5, 15, 30, 60]
export const DEFAULT_RING_SECONDS = 30

export type AlertSettings = { sound: boolean; ringSeconds: number; notification: boolean }

export const DEFAULT_SETTINGS: AlertSettings = { sound: true, ringSeconds: DEFAULT_RING_SECONDS, notification: true }

/** Settings as Orca returns them, with anything missing or out of range at its default. */
export function readSettings(all: Record<string, unknown>): AlertSettings {
  const ring = all[RING_SETTING]
  return {
    sound: all[SOUND_SETTING] !== false,
    ringSeconds: typeof ring === 'number' && ring >= 1 && ring <= 300 ? ring : DEFAULT_RING_SECONDS,
    notification: all[NOTIFICATION_SETTING] !== false
  }
}

/** A finished timer, as the alert describes it. */
export type TimerAlert = {
  /** What ran out: the timer's name and time as written, `Simmer sauce · 10 minutes`. */
  what: string
  /** The recipe's title. */
  recipe: string
  /** The step it came from, for timers started in Cook mode. */
  step?: number
}

/** The notification: `Simmer sauce · 10 minutes is up`, then `Shakshuka · Step 3`. */
export function alertText(t: TimerAlert): { title: string; body: string } {
  return {
    title: `${t.what || 'Timer'} is up`,
    body: [t.recipe || 'Untitled recipe', t.step ? `Step ${t.step}` : ''].filter(Boolean).join(' · ')
  }
}

export type AlertChannels = {
  settings(): Promise<AlertSettings>
  /** Rings for up to `seconds`; resolves with what happened, for the log. */
  play(seconds: number): Promise<string>
  notify(title: string, body: string): Promise<string>
  log(line: string): void
}

function failure(error: unknown): string {
  const code = (error as { code?: unknown } | null)?.code
  return `failed (${typeof code === 'string' ? code : error instanceof Error ? error.message : String(error)})`
}

/** Sends one finished timer's alert on the channels its settings allow. */
export async function sendAlert(t: TimerAlert, channels: AlertChannels): Promise<void> {
  const settings = await channels.settings().catch(() => DEFAULT_SETTINGS)
  const { title, body } = alertText(t)
  const [sound, notification] = await Promise.all([
    settings.sound ? channels.play(settings.ringSeconds).catch(failure) : Promise.resolve('off'),
    settings.notification ? channels.notify(title, body).catch(failure) : Promise.resolve('off')
  ])
  channels.log(`${title} (${body}): sound ${sound}, notification ${notification}`)
}

/** Waits for `promise`, at most `ms`. */
async function within(promise: Promise<unknown>, ms: number) {
  let timer: ReturnType<typeof setTimeout> | undefined
  await Promise.race([promise, new Promise<void>((resolve) => (timer = setTimeout(resolve, ms)))])
  clearTimeout(timer)
}

/** One ring and its pause, in seconds; the alarm loops it. */
export const RING_CYCLE = 2
const STRIKES_PER_SECOND = 18
const RING_LENGTH = 1.1
/** Each strike swells in over this long (a raised cosine), so it starts with no step and no corner. */
const ATTACK = 0.004
/** The ring-out fades smoothly from here to exact silence at `SILENT_AT`, well before the loop. */
const QUIET_FROM = 1.45
export const SILENT_AT = 1.85
/** A small bell's partials: frequency, level, decay time constant in seconds. */
const BELL: [number, number, number][] = [
  [1318.5, 1, 0.38],
  [1318.5 * 2.76, 0.3, 0.14],
  [1318.5 * 5.4, 0.06, 0.05]
]
export const RING_PEAK = 0.8

/**
 * One cycle of the alarm, like a wind-up kitchen timer's bell: a clapper strikes a small bell
 * 18 times a second for 1.1 s, then the bell rings out. Each strike adds the bell's decaying
 * partials behind a 4 ms raised-cosine swell, so no strike starts with a jump. From 1.45 s the
 * ring-out fades on a raised cosine to exact zero at 1.85 s and stays there, so the loop joins
 * silence to silence. Strikes vary a little in strength, as a clapper does. Normalized to a peak
 * of 0.8; partials above 45% of the sample rate are left out rather than aliased.
 */
export function ringCycle(sampleRate: number): Float32Array {
  const n = Math.round(RING_CYCLE * sampleRate)
  const end = Math.round(SILENT_AT * sampleRate)
  const out = new Float32Array(n)
  const strikes = Math.round(RING_LENGTH * STRIKES_PER_SECOND)
  const attack = ATTACK * sampleRate
  for (let s = 0; s < strikes; s++) {
    const start = Math.round((s / STRIKES_PER_SECOND) * sampleRate)
    const force = 0.8 + 0.2 * (((s * 7) % 5) / 4)
    for (const [frequency, level, decay] of BELL) {
      if (frequency > 0.45 * sampleRate) {
        continue
      }
      const w = (2 * Math.PI * frequency) / sampleRate
      const fall = Math.exp(-1 / (decay * sampleRate))
      let amp = force * level
      for (let i = 0; start + i < end; i++) {
        const swell = i < attack ? 0.5 - 0.5 * Math.cos((Math.PI * i) / attack) : 1
        out[start + i] += amp * swell * Math.sin(w * i)
        amp *= fall
      }
    }
  }
  const quiet = Math.round(QUIET_FROM * sampleRate)
  for (let i = quiet; i < end; i++) {
    out[i] *= 0.5 + 0.5 * Math.cos((Math.PI * (i - quiet)) / (end - quiet))
  }
  let peak = 0
  for (const v of out) {
    peak = Math.max(peak, Math.abs(v))
  }
  for (let i = 0; i < n; i++) {
    out[i] *= RING_PEAK / peak
  }
  return out
}

type Ringing = { ctx: AudioContext; source: AudioBufferSourceNode; gain: GainNode; until: number }

export const RING_LEVEL = 0.6
/** The last part of the ring length, faded to zero. */
export const RING_FADE = 0.4
/** How fast a press, Dismiss or +1 min silences it. */
export const STOP_RAMP = 0.05
/** How fast a fading ring comes back to full level when another timer runs out. */
const SWELL = 0.05

/** The tab's one AudioContext and the alarm it rings. */
export class Chime {
  private ctx: AudioContext | null = null
  /** True while timers run: a suspended or interrupted context is woken again. */
  private wanted = false
  private cycle: { ctx: AudioContext; buffer: AudioBuffer } | null = null
  private ringing: Ringing | null = null

  constructor(private readonly make: () => AudioContext = () => new AudioContext({ latencyHint: 'interactive' })) {}

  get isRinging(): boolean {
    return this.ringing !== null
  }

  /** Makes the context, or wakes it. Called on the press that starts a timer and on later presses. */
  arm() {
    this.wanted = true
    try {
      if (!this.ctx || this.ctx.state === 'closed') {
        const ctx = this.make()
        ctx.addEventListener('statechange', () => this.wake(ctx))
        this.ctx = ctx
      }
      this.wake(this.ctx)
    } catch {
      this.ctx = null
    }
  }

  /** No timers left: stop ringing and let the audio device sleep until the next one. */
  rest() {
    this.wanted = false
    this.silence()
    // Suspending cuts the output where it is, so wait for the stop ramp to reach zero first.
    setTimeout(() => {
      if (!this.wanted) {
        void this.ctx?.suspend().catch(() => undefined)
      }
    }, (STOP_RAMP + 0.1) * 1000)
  }

  /**
   * Rings for `seconds`. While it already rings (several timers ending together) there is still
   * one ring, kept going until `seconds` from now.
   */
  async play(seconds: number): Promise<string> {
    this.arm()
    const ctx = this.ctx
    if (!ctx) {
      return 'unavailable (no AudioContext)'
    }
    if (ctx.state !== 'running') {
      await within(ctx.resume().catch(() => undefined), 1500)
    }
    // `interrupted` is newer than the DOM typings.
    const state: string = ctx.state
    if (state !== 'running') {
      return `not played (AudioContext ${state})`
    }
    const now = ctx.currentTime
    const ringing = this.ringing
    if (ringing && ringing.ctx === ctx && ringing.until > now) {
      ringing.until = Math.max(ringing.until, now + seconds)
      // It may be fading out: hold the level where it is and swell back, never jump.
      ringing.gain.gain.cancelAndHoldAtTime(now)
      ringing.gain.gain.linearRampToValueAtTime(RING_LEVEL, now + SWELL)
      this.fadeOut(ringing, now + SWELL)
      return `ringing (already ringing, now for ${Math.round(ringing.until - now)} s)`
    }
    this.silence()
    const gain = ctx.createGain()
    gain.gain.setValueAtTime(RING_LEVEL, now)
    gain.connect(ctx.destination)
    const source = ctx.createBufferSource()
    source.buffer = this.cycleFor(ctx)
    source.loop = true
    source.connect(gain)
    const start = now + 0.02
    const next: Ringing = { ctx, source, gain, until: start + seconds }
    source.onended = () => {
      gain.disconnect()
      if (this.ringing === next) {
        this.ringing = null
      }
    }
    source.start(start)
    this.fadeOut(next, now)
    this.ringing = next
    return `ringing (up to ${seconds} s)`
  }

  /** Stops the ring at once, on a short ramp to zero: a press in the editor, Dismiss or +1 min. */
  silence() {
    const ringing = this.ringing
    if (!ringing) {
      return
    }
    this.ringing = null
    const now = ringing.ctx.currentTime
    ringing.gain.gain.cancelAndHoldAtTime(now)
    ringing.gain.gain.linearRampToValueAtTime(0, now + STOP_RAMP)
    ringing.source.stop(now + STOP_RAMP + 0.01)
  }

  /** Full level from `from` until shortly before `until`, then a fade to zero, then the stop. */
  private fadeOut(ringing: Ringing, from: number) {
    const g = ringing.gain.gain
    g.setValueAtTime(RING_LEVEL, Math.max(from, ringing.until - RING_FADE))
    g.linearRampToValueAtTime(0, ringing.until)
    ringing.source.stop(ringing.until + 0.01)
  }

  private cycleFor(ctx: AudioContext): AudioBuffer {
    if (this.cycle?.ctx !== ctx) {
      const samples = ringCycle(ctx.sampleRate)
      const buffer = ctx.createBuffer(1, samples.length, ctx.sampleRate)
      buffer.getChannelData(0).set(samples)
      this.cycle = { ctx, buffer }
    }
    return this.cycle.buffer
  }

  private wake(ctx: AudioContext) {
    const state: string = ctx.state
    if (this.wanted && ctx === this.ctx && state !== 'running' && state !== 'closed') {
      void ctx.resume().catch(() => undefined)
    }
  }
}

/** Any key press or click in the editor stops the ring; while timers run it also wakes the audio. */
export function listenForPresses(target: Pick<EventTarget, 'addEventListener'>, chime: Chime, timersRunning: () => boolean) {
  for (const type of ['pointerdown', 'keydown']) {
    target.addEventListener(type, () => {
      chime.silence()
      if (timersRunning()) {
        chime.arm()
      }
    }, true)
  }
}

/** The channels in Orca's editor frame. */
export function frameChannels(chime: Chime): AlertChannels {
  return {
    settings: async () => readSettings(await orca.settings.get()),
    play: (seconds) => chime.play(seconds),
    async notify(title, body) {
      if (!orca.host.has('notifications.show')) {
        return 'unavailable (this Orca has no notifications.show)'
      }
      const { delivered } = await orca.host.call('notifications.show', { title, body })
      return delivered ? 'shown' : 'not shown (the system has no notifications)'
    },
    log: (line) => console.info(`[timers] ${line}`)
  }
}
