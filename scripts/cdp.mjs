// A small Chrome DevTools protocol client for driving the hidden Orca of hidden-orca.mjs, over
// Node's built-in WebSocket. No dependencies. Adapted from Armada for Orca's scripts/cdp.mjs.
import { writeFile } from 'node:fs/promises'

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** The debugging targets on the port: Orca's window, and each editor frame (a `webview`). */
export async function targets(port) {
  return (await fetch(`http://127.0.0.1:${port}/json/list`)).json()
}

/** Orca's window. */
export const isWindow = (target) => target.type === 'page' && target.url.includes('renderer/index.html')

/** Connects to the first target `match` accepts, waiting up to `timeout` for one to appear. */
export async function connect(port, match = isWindow, { timeout = 0, what = 'the target' } = {}) {
  const deadline = Date.now() + timeout
  let target
  for (;;) {
    target = (await targets(port)).find(match)
    if (target || Date.now() >= deadline) break
    await sleep(200)
  }
  if (!target) throw new Error(`No ${what} on debugging port ${port}`)

  const socket = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true })
    socket.addEventListener('error', reject, { once: true })
  })

  let nextId = 0
  const pending = new Map()
  socket.addEventListener('message', (event) => {
    const message = JSON.parse(event.data)
    const waiter = pending.get(message.id)
    if (!waiter) return
    pending.delete(message.id)
    if (message.error) waiter.reject(new Error(message.error.message))
    else waiter.resolve(message.result)
  })
  socket.addEventListener('close', () => {
    for (const waiter of pending.values()) waiter.reject(new Error(`${what} closed`))
    pending.clear()
  })

  // A frame Orca doesn't show never draws, and a screenshot of it never answers: every call has a limit
  const send = (method, params = {}, timeout = 30000) =>
    new Promise((resolve, reject) => {
      const id = ++nextId
      const timer = setTimeout(() => {
        pending.delete(id)
        reject(new Error(`${method} on ${what} got no answer in ${timeout / 1000} s`))
      }, timeout)
      pending.set(id, {
        resolve: (value) => (clearTimeout(timer), resolve(value)),
        reject: (error) => (clearTimeout(timer), reject(error))
      })
      socket.send(JSON.stringify({ id, method, params }))
    })

  // Runs an expression in the page and returns its value. Promises are awaited.
  const evaluate = async (expression) => {
    const { result, exceptionDetails } = await send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
      userGesture: true
    })
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text)
    return result.value
  }

  const waitFor = async (expression, description = expression, ms = 20000) => {
    const end = Date.now() + ms
    let last
    while (Date.now() < end) {
      try {
        const value = await evaluate(expression)
        if (value) return value
      } catch (error) {
        last = error
      }
      await sleep(150)
    }
    throw new Error(`Timed out waiting for ${description}${last ? ` (${last.message})` : ''}`)
  }

  const mouse = (type, x, y, extra = {}) => send('Input.dispatchMouseEvent', { type, x, y, ...extra })

  const click = async (x, y) => {
    await mouse('mouseMoved', x, y)
    await mouse('mousePressed', x, y, { button: 'left', buttons: 1, clickCount: 1 })
    await mouse('mouseReleased', x, y, { button: 'left', buttons: 0, clickCount: 1 })
  }

  // The centre of the element the expression returns, scrolled into view, or null
  const centerOf = (expression) =>
    evaluate(`(() => {
      const element = ${expression}
      if (!element) return null
      element.scrollIntoView({ block: 'nearest', inline: 'nearest' })
      const box = element.getBoundingClientRect()
      return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
    })()`)

  const clickOn = async (expression, description = expression) => {
    const end = Date.now() + 20000
    while (Date.now() < end) {
      const center = await centerOf(expression).catch(() => null)
      if (center) return click(center.x, center.y)
      await sleep(150)
    }
    throw new Error(`Timed out waiting for ${description}`)
  }

  // A shortcut Orca's main process handles needs the key's macOS code (nativeKeyCode): it reads the
  // native event, which the page's key and code do not make
  const key = async (name, { modifiers = 0, code = name, text, nativeKeyCode, windowsKeyCode } = {}) => {
    const base = { key: name, code, modifiers, nativeVirtualKeyCode: nativeKeyCode, windowsVirtualKeyCode: windowsKeyCode }
    await send('Input.dispatchKeyEvent', { type: text ? 'keyDown' : 'rawKeyDown', ...base, text })
    await send('Input.dispatchKeyEvent', { type: 'keyUp', ...base })
  }

  // Types as a person does, one key at a time, so input and keydown handlers see each character
  const typeKeys = async (text) => {
    for (const char of text) {
      await send('Input.dispatchKeyEvent', { type: 'keyDown', key: char, text: char })
      await send('Input.dispatchKeyEvent', { type: 'keyUp', key: char })
      await sleep(30)
    }
  }

  const setViewport = (width, height, deviceScaleFactor = 1) =>
    send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor, mobile: false })

  const screenshot = async (path, clip) => {
    const params = { format: 'png', captureBeyondViewport: false }
    if (clip) params.clip = { ...clip, scale: 1 }
    const { data } = await send('Page.captureScreenshot', params)
    await writeFile(path, Buffer.from(data, 'base64'))
  }

  return {
    target,
    send,
    evaluate,
    sleep,
    waitFor,
    mouse,
    click,
    centerOf,
    clickOn,
    key,
    typeKeys,
    type: (text) => send('Input.insertText', { text }),
    setViewport,
    screenshot,
    close: () => socket.close()
  }
}
