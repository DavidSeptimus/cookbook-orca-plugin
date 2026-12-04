import { assert, test } from 'orca/testing'
import { alertText, Chime, DEFAULT_SETTINGS, listenForPresses, readSettings, RING_CYCLE, RING_FADE, RING_LEVEL, RING_PEAK, ringCycle, sendAlert, SILENT_AT, STOP_RAMP, type AlertChannels, type AlertSettings } from '../editor/alerts'
import { TimerBoard, type Timer } from '../editor/timers'

function board() {
  let now = 1_000_000
  const calls: string[] = []
  const finished: Timer[] = []
  let ticking = false
  const b = new TimerBoard({
    onChange: () => undefined,
    alerts: {
      arm: () => calls.push('arm'),
      finished: (t) => {
        calls.push(`finished ${t.id}`)
        finished.push(t)
      },
      silence: () => calls.push('silence'),
      idle: () => calls.push('idle')
    },
    now: () => now,
    every: () => {
      ticking = true
      return () => (ticking = false)
    }
  })
  return {
    b,
    calls,
    finished,
    ticking: () => ticking,
    advance(seconds: number) {
      now += seconds * 1000
      b.tick()
    }
  }
}

const simmer = { label: 'Step 3 · Simmer sauce · 10 minutes', what: 'Simmer sauce · 10 minutes', recipe: 'Shakshuka', step: 3, seconds: 600 }

test('a timer alerts once when it runs out, however many ticks follow', () => {
  const t = board()
  t.b.start(simmer)
  assert.deepEqual(t.calls, ['arm'])
  t.advance(599)
  assert.equal(t.finished.length, 0)
  t.advance(1)
  t.advance(1)
  t.advance(60)
  assert.deepEqual(t.calls, ['arm', 'finished 1'])
  assert.equal(t.finished[0].what, 'Simmer sauce · 10 minutes')
  assert.equal(t.finished[0].recipe, 'Shakshuka')
  assert.equal(t.finished[0].step, 3)
  assert.equal(t.ticking(), false, 'stops ticking once nothing runs')
})

test('timers that run out on the same tick each alert once', () => {
  const t = board()
  t.b.start(simmer)
  t.b.start({ label: 'Step 2 · 5 minutes', what: '5 minutes', recipe: 'Shakshuka', seconds: 300 })
  t.advance(700)
  t.advance(1)
  assert.deepEqual(t.calls.filter((c) => c.startsWith('finished')), ['finished 1', 'finished 2'])
})

test('a paused timer never alerts; resuming arms the audio again', () => {
  const t = board()
  t.b.start(simmer)
  t.advance(100)
  t.b.toggle(1)
  t.advance(1000)
  assert.equal(t.finished.length, 0)
  t.b.toggle(1)
  assert.deepEqual(t.calls, ['arm', 'arm'])
  t.advance(500)
  assert.deepEqual(t.calls, ['arm', 'arm', 'finished 1'])
})

test('+1 min on a finished timer stops the ring, runs it again, and it alerts again', () => {
  const t = board()
  t.b.start(simmer)
  t.advance(600)
  t.b.addMinute(1)
  t.advance(59)
  assert.equal(t.finished.length, 1)
  t.advance(1)
  t.advance(1)
  assert.deepEqual(t.calls, ['arm', 'finished 1', 'silence', 'arm', 'finished 1'])
})

test('dismissing a timer stops the ring; dismissing the last lets the audio rest', () => {
  const t = board()
  t.b.start(simmer)
  t.b.start({ ...simmer, seconds: 60 })
  t.b.remove(1)
  assert.deepEqual(t.calls.slice(2), ['silence'])
  t.b.remove(2)
  assert.deepEqual(t.calls.slice(2), ['silence', 'silence', 'idle'])
})

test('alert text: what ran out, the recipe, and the step in Cook mode', () => {
  assert.deepEqual(alertText({ what: 'Simmer sauce · 10 minutes', recipe: 'Shakshuka', step: 3 }), { title: 'Simmer sauce · 10 minutes is up', body: 'Shakshuka · Step 3' })
  assert.deepEqual(alertText({ what: '55–65 minutes', recipe: 'Banana bread' }), { title: '55–65 minutes is up', body: 'Banana bread' })
  assert.deepEqual(alertText({ what: '', recipe: '' }), { title: 'Timer is up', body: 'Untitled recipe' })
})

function channels(settings: AlertSettings | Error, overrides: Partial<AlertChannels> = {}) {
  const sent: string[] = []
  const c: AlertChannels = {
    settings: () => (settings instanceof Error ? Promise.reject(settings) : Promise.resolve(settings)),
    play: async (seconds) => {
      sent.push(`sound ${seconds} s`)
      return 'played'
    },
    notify: async (title, body) => {
      sent.push(`notify ${title} / ${body}`)
      return 'shown'
    },
    log: (line) => sent.push(`log ${line}`),
    ...overrides
  }
  return { c, sent }
}

const alert = { what: 'Simmer sauce · 10 minutes', recipe: 'Shakshuka', step: 3 }

test('an alert plays the sound and shows the notification', async () => {
  const { c, sent } = channels({ ...DEFAULT_SETTINGS })
  await sendAlert(alert, c)
  assert.deepEqual(sent, [
    'sound 30 s',
    'notify Simmer sauce · 10 minutes is up / Shakshuka · Step 3',
    'log Simmer sauce · 10 minutes is up (Shakshuka · Step 3): sound played, notification shown'
  ])
})

test('settings turn each channel off on its own', async () => {
  const quiet = channels({ ...DEFAULT_SETTINGS, sound: false })
  await sendAlert(alert, quiet.c)
  assert.deepEqual(quiet.sent.slice(0, 1), ['notify Simmer sauce · 10 minutes is up / Shakshuka · Step 3'])
  assert.match(quiet.sent.at(-1) ?? '', /sound off, notification shown$/)

  const silent = channels({ ...DEFAULT_SETTINGS, notification: false })
  await sendAlert(alert, silent.c)
  assert.deepEqual(silent.sent.slice(0, 1), ['sound 30 s'])
  assert.match(silent.sent.at(-1) ?? '', /sound played, notification off$/)

  const none = channels({ ...DEFAULT_SETTINGS, sound: false, notification: false })
  await sendAlert(alert, none.c)
  assert.deepEqual(none.sent, ['log Simmer sauce · 10 minutes is up (Shakshuka · Step 3): sound off, notification off'])
})

test('the ring length comes from the setting', async () => {
  const { c, sent } = channels({ ...DEFAULT_SETTINGS, ringSeconds: 5 })
  await sendAlert(alert, c)
  assert.equal(sent[0], 'sound 5 s')
})

test('settings as Orca returns them: missing or odd values take the defaults', () => {
  assert.deepEqual(readSettings({}), { sound: true, ringSeconds: 30, notification: true })
  assert.deepEqual(readSettings({ timerSound: false, timerRingSeconds: 60, timerNotification: false }), { sound: false, ringSeconds: 60, notification: false })
  assert.equal(readSettings({ timerRingSeconds: 'long' }).ringSeconds, 30)
  assert.equal(readSettings({ timerRingSeconds: 0 }).ringSeconds, 30)
})

test('unreadable settings mean both channels stay on, ringing 30 s', async () => {
  const { c, sent } = channels(Object.assign(new Error('no consent'), { code: 'consent_required' }))
  await sendAlert(alert, c)
  assert.equal(sent.filter((s) => !s.startsWith('log')).length, 2)
  assert.equal(sent[0], 'sound 30 s')
})

test('a refused notification still lets the sound play, and the log says why', async () => {
  const { c, sent } = channels({ ...DEFAULT_SETTINGS }, {
    notify: () => Promise.reject(Object.assign(new Error('not approved'), { code: 'consent_required' }))
  })
  await sendAlert(alert, c)
  assert.equal(sent[0], 'sound 30 s')
  assert.match(sent.at(-1) ?? '', /sound played, notification failed \(consent_required\)$/)
})

type ParamEvent = { kind: 'set' | 'ramp'; t: number; v: number }

/** An AudioParam that keeps its schedule and answers its value at any time, as Web Audio would. */
class FakeParam {
  events: ParamEvent[] = []
  constructor(public value: number) {}
  setValueAtTime(v: number, t: number) {
    this.add({ kind: 'set', t, v })
  }
  linearRampToValueAtTime(v: number, t: number) {
    this.add({ kind: 'ramp', t, v })
  }
  /** As the spec says: a ramp under way at `t` is cut to end there, at the value it had reached. */
  cancelAndHoldAtTime(t: number) {
    const held = this.at(t)
    const cut = this.events.find((e) => e.t >= t)
    this.events = this.events.filter((e) => e.t < t)
    this.add({ kind: cut?.kind === 'ramp' ? 'ramp' : 'set', t, v: held })
  }
  private add(e: ParamEvent) {
    this.events.push(e)
    this.events.sort((a, b) => a.t - b.t)
  }
  at(t: number): number {
    let v = this.value
    let since = 0
    for (const e of this.events) {
      if (e.t > t) {
        return e.kind === 'ramp' ? v + ((e.v - v) * (t - since)) / (e.t - since) : v
      }
      v = e.v
      since = e.t
    }
    return v
  }
}

type FakeGain = { gain: FakeParam; connect: (n: unknown) => unknown; disconnect(): void }

/** Just enough of an AudioContext to follow its state and what rings when, and to render it. */
class FakeContext {
  state = 'running'
  currentTime = 0
  sampleRate = 48000
  resumes = 0
  destination = {}
  stuck = false
  buffers = 0
  sources: FakeSource[] = []
  private listeners: (() => void)[] = []
  addEventListener(_type: string, fn: () => void) {
    this.listeners.push(fn)
  }
  set(state: string) {
    this.state = state
    this.listeners.forEach((fn) => fn())
  }
  async resume() {
    this.resumes++
    if (!this.stuck) {
      this.set('running')
    }
  }
  async suspend() {
    this.set('suspended')
  }
  createGain(): FakeGain {
    return { gain: new FakeParam(1), connect: (n: unknown) => n, disconnect() {} }
  }
  createBuffer(_channels: number, length: number) {
    this.buffers++
    const data = new Float32Array(length)
    return { getChannelData: () => data }
  }
  createBufferSource() {
    const source = new FakeSource(this)
    this.sources.push(source)
    return source
  }
  /** What reaches the speakers from `from` for `seconds`, sample by sample. */
  render(from: number, seconds: number): Float32Array {
    const rate = this.sampleRate
    const out = new Float32Array(Math.round(seconds * rate))
    for (const source of this.sources) {
      const data = (source.buffer as { getChannelData(c: number): Float32Array }).getChannelData(0)
      for (let i = 0; i < out.length; i++) {
        const t = from + i / rate
        if (source.startedAt === null || t < source.startedAt || (source.stopAt !== null && t >= source.stopAt)) {
          continue
        }
        const k = Math.round((t - source.startedAt) * rate)
        out[i] += data[source.loop ? k % data.length : k] * (source.out?.gain.at(t) ?? 1)
      }
    }
    return out
  }
}

class FakeSource {
  buffer: unknown = null
  loop = false
  startedAt: number | null = null
  stopAt: number | null = null
  out: FakeGain | null = null
  onended: (() => void) | null = null
  constructor(private readonly ctx: FakeContext) {}
  connect(n: FakeGain) {
    this.out = n
    return n
  }
  start(at: number) {
    this.startedAt = at
  }
  stop(at: number) {
    if (this.startedAt === null) {
      throw new Error('InvalidStateError: stop before start')
    }
    this.stopAt = at
  }
  /** Whether it still sounds at the context's current time. */
  get sounding() {
    return this.startedAt !== null && (this.stopAt === null || this.stopAt > this.ctx.currentTime)
  }
}

function chime() {
  const made: FakeContext[] = []
  const c = new Chime(() => {
    const ctx = new FakeContext()
    made.push(ctx)
    return ctx as unknown as AudioContext
  })
  return { c, made }
}

/** The largest step between neighbouring samples. */
function maxJump(x: Float32Array, from = 1, to = x.length): number {
  let max = 0
  for (let i = Math.max(1, from); i < to; i++) {
    max = Math.max(max, Math.abs(x[i] - x[i - 1]))
  }
  return max
}

/**
 * A click is a step the sound itself would not make. Next to silence, anything above about
 * -54 dBFS in one sample is audible as a tick; this allows a tenth of that.
 */
const CLICK = 0.0002

test('the alarm loops one ring and stops after the ring length', async () => {
  for (const seconds of [5, 15, 30, 60]) {
    const { c, made } = chime()
    assert.equal(await c.play(seconds), `ringing (up to ${seconds} s)`)
    const [source] = made[0].sources
    assert.equal(source.loop, true)
    assert.equal(source.startedAt, 0.02)
    assert.ok(Math.abs((source.stopAt ?? 0) - (0.02 + seconds + 0.01)) < 1e-9)
    made[0].currentTime = seconds - 1
    assert.equal(source.sounding, true)
    made[0].currentTime = seconds + 0.1
    assert.equal(source.sounding, false)
  }
})

test('timers ending together ring once, for the ring length from the last', async () => {
  const { c, made } = chime()
  await c.play(30)
  await c.play(30)
  made[0].currentTime = 10
  assert.equal(await c.play(30), 'ringing (already ringing, now for 30 s)')
  assert.equal(made[0].sources.length, 1, 'no second ring on top')
  assert.ok(Math.abs((made[0].sources[0].stopAt ?? 0) - 40.01) < 1e-9)
  assert.equal(made[0].buffers, 1, 'the ring is made once')
})

test('silence stops the ring at once, and the next alert rings afresh', async () => {
  const { c, made } = chime()
  await c.play(30)
  made[0].currentTime = 3
  c.silence()
  assert.equal(c.isRinging, false)
  made[0].currentTime = 3 + STOP_RAMP + 0.02
  assert.equal(made[0].sources[0].sounding, false)
  await c.play(30)
  assert.equal(made[0].sources.length, 2)
  assert.equal(made[0].sources[1].sounding, true)
  c.silence()
  c.silence()
})

test('any click or key press in the editor stops the ring', async () => {
  for (const type of ['pointerdown', 'keydown']) {
    const { c, made } = chime()
    const target = new EventTarget()
    let running = true
    listenForPresses(target, c, () => running)
    await c.play(30)
    made[0].currentTime = 1
    target.dispatchEvent(new Event(type))
    assert.equal(c.isRinging, false, type)
    made[0].currentTime = 1.1
    assert.equal(made[0].sources[0].sounding, false, type)
    running = false
    target.dispatchEvent(new Event(type))
  }
})

test('resting stops the ring, then suspends the context once the ramp is done', async () => {
  const { c, made } = chime()
  await c.play(30)
  c.rest()
  assert.equal(c.isRinging, false)
  assert.equal(made[0].state, 'running', 'not cut off mid-ramp')
  await new Promise((resolve) => setTimeout(resolve, (STOP_RAMP + 0.15) * 1000))
  assert.equal(made[0].state, 'suspended')
  assert.equal(made[0].resumes, 0)
  c.arm()
  assert.equal(made[0].state, 'running')
})

test('a context the system suspended or interrupted is woken while timers run', () => {
  const { c, made } = chime()
  c.arm()
  const ctx = made[0]
  ctx.set('interrupted')
  assert.equal(ctx.state, 'running')
  assert.equal(ctx.resumes, 1)
  ctx.set('suspended')
  assert.equal(ctx.state, 'running')
})

test('playing wakes a sleeping context, and says so when it cannot', async () => {
  const { c, made } = chime()
  c.arm()
  made[0].set('suspended')
  made[0].stuck = false
  assert.equal(await c.play(30), 'ringing (up to 30 s)')
  const stuck = chime()
  stuck.c.arm()
  stuck.made[0].stuck = true
  stuck.made[0].set('interrupted')
  assert.equal(await stuck.c.play(30), 'not played (AudioContext interrupted)')
  assert.equal(made.length, 1)
})

test('a closed context is replaced', async () => {
  const { c, made } = chime()
  c.arm()
  made[0].set('closed')
  assert.equal(await c.play(30), 'ringing (up to 30 s)')
  assert.equal(made.length, 2)
})

const RATE = 48000
const ring = ringCycle(RATE)

test('the ring: a bell struck for 1.1 s that rings out to exact silence, no clipping or DC', () => {
  assert.equal(ring.length, RING_CYCLE * RATE)
  const peak = ring.reduce((m, v) => Math.max(m, Math.abs(v)), 0)
  assert.ok(Math.abs(peak - RING_PEAK) < 1e-6, `peak ${peak}`)
  assert.ok(peak * RING_LEVEL < 1, 'never clips')
  const mean = ring.reduce((sum, v) => sum + v, 0) / ring.length
  assert.ok(Math.abs(mean) < 1e-3, `DC ${mean}`)
  const rms = (from: number, to: number) => Math.sqrt(ring.slice(from * RATE, to * RATE).reduce((sum, v) => sum + v * v, 0) / ((to - from) * RATE))
  assert.ok(rms(0.2, 1.0) > 0.2, 'loud while struck')
  assert.ok(rms(1.2, 1.4) > 0.01, 'then rings out')
  assert.ok(ring.slice(SILENT_AT * RATE).every((v) => v === 0), 'exact silence from 1.85 s to the loop')
})

test('no click at the loop seam: silence to silence, a strike that swells in', () => {
  const seam = new Float32Array([...ring.slice(-RATE / 10), ...ring.slice(0, RATE / 10)])
  const at = RATE / 10
  assert.ok(Math.abs(seam[at] - seam[at - 1]) < CLICK, `jump at the seam ${seam[at] - seam[at - 1]}`)
  assert.ok(maxJump(seam, at - RATE / 100, at + 1) < CLICK, `largest jump before the seam ${maxJump(seam, at - RATE / 100, at + 1)}`)
  // The first strike starts from silence and swells in: its first samples move by far less than a
  // click, where an instant strike (the old ring) jumped about 0.18 in one sample.
  assert.ok(maxJump(ring, 1, 4) < CLICK, `first strike ${maxJump(ring, 1, 4)}`)
  assert.ok(maxJump(ring, 1, RATE / 1000) < 0.02, `first millisecond ${maxJump(ring, 1, RATE / 1000)}`)
})

test('no strike is sharper than the ring itself: every strike swells in, also onto a ringing bell', () => {
  const n = ring.length
  const curve = (i: number) => Math.abs(ring[i] - 2 * ring[(i - 1 + n) % n] + ring[(i - 2 + n) % n])
  const sorted = Array.from({ length: n }, (_, i) => curve(i)).sort((a, b) => a - b)
  const typical = sorted[Math.floor(n * 0.99)]
  for (let s = 0; s < 20; s++) {
    const onset = Math.round((s / 18) * RATE)
    for (let k = 0; k < 4; k++) {
      assert.ok(curve(onset + k) <= typical, `strike ${s} bends ${curve(onset + k)}, the ring ${typical}`)
    }
  }
})

test('no click at the end of the ring length: the fade reaches zero before the stop', async () => {
  const { c, made } = chime()
  await c.play(5)
  const ctx = made[0]
  const out = ctx.render(5.02 - RING_FADE - 0.1, RING_FADE + 0.3)
  const stop = Math.round((RING_FADE + 0.1 + 0.01) * RATE)
  assert.ok(out.slice(stop - 10).every((v) => Math.abs(v) < 1e-9), 'silent at and after the stop')
  assert.ok(Math.abs(out[stop] - out[stop - 1]) < CLICK, 'no jump at the stop')
  const end = Math.round((RING_FADE + 0.1) * RATE)
  assert.ok(maxJump(out, end - 2, end + RATE / 100) < CLICK, `end of the fade ${maxJump(out, end - 2, end + RATE / 100)}`)
  // Into the fade the level only falls: no step beyond what the ring itself makes.
  assert.ok(maxJump(out, 1, end) <= maxJump(ring) * RING_LEVEL + 1e-6)
})

test('no click when a press stops it mid-ring: the level ramps to zero, then it stops', async () => {
  for (const at of [0.3, 0.75, 7.04]) {
    const { c, made } = chime()
    await c.play(30)
    const ctx = made[0]
    ctx.currentTime = at
    c.silence()
    const out = ctx.render(at - 0.02, 0.2)
    const gain = ctx.sources[0].out!.gain
    let step = 0
    for (let i = 1; i < 0.2 * RATE; i++) {
      step = Math.max(step, Math.abs(gain.at(at - 0.02 + i / RATE) - gain.at(at - 0.02 + (i - 1) / RATE)))
    }
    assert.ok(step <= RING_LEVEL / (STOP_RAMP * RATE) + 1e-9, `gain moves ${step} a sample at ${at} s`)
    const stop = Math.round((0.02 + STOP_RAMP + 0.01) * RATE)
    assert.ok(Math.abs(out[stop] - out[stop - 1]) < CLICK, `jump at the stop ${out[stop] - out[stop - 1]}`)
    assert.ok(out.slice(Math.round((0.02 + STOP_RAMP) * RATE)).every((v) => Math.abs(v) < 1e-9), 'silent from the end of the ramp')
    assert.ok(maxJump(out) <= maxJump(ring) * RING_LEVEL + 1e-6, 'no step beyond the ring\'s own')
  }
})

test('no click when another timer runs out during the fade: the level swells back', async () => {
  const { c, made } = chime()
  await c.play(5)
  const ctx = made[0]
  ctx.currentTime = 4.8
  await c.play(5)
  const gain = ctx.sources[0].out!.gain
  let step = 0
  for (let t = 4.7; t < 5.1; t += 1 / RATE) {
    step = Math.max(step, Math.abs(gain.at(t + 1 / RATE) - gain.at(t)))
  }
  assert.ok(step <= RING_LEVEL / (0.05 * RATE) + 1e-6, `gain moves ${step} a sample`)
  assert.ok(Math.abs(gain.at(5.5) - RING_LEVEL) < 1e-9, 'back at full level')
})
