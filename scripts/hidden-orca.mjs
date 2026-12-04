// A second, hidden copy of Orca with this plugin loaded as a dev plugin, for capture-screenshots.mjs.
// Adapted from Armada for Orca's scripts/hidden-orca.mjs.
//
// That copy runs on a throwaway profile with its own home folder, so it shares nothing with the Orca
// you work in, and its window is never shown. The profile switch (ORCA_E2E_USER_DATA_DIR) is the
// one Orca's own end-to-end tests use. It is not a documented option, so an Orca update may break
// this; nothing in the plugin depends on it.
//
// How it keeps away from the Orca you work in:
// - Every `orca` command runs with an environment of its own: HOME is the profile's home and
//   ORCA_USER_DATA_PATH the profile, which is where the CLI reads the runtime it talks to (its
//   runtime/profile/metadata.js), and none of this process's ORCA_* variables (an Orca terminal
//   sets ORCA_ENVIRONMENT, ORCA_PAIRING_CODE and others that point at the Orca it runs in). Before
//   each command it checks that the profile's runtime file names the process this script started.
//   It never runs `orca open`, the one command that starts an Orca.
// - The debugging port must be free before the launch, and the process listening on it afterwards
//   must be the one this script started, so the DevTools connection can't reach another Orca.
// - It stops only processes whose command line has its debugging port or its profile's path.
//
// macOS only. Needs Orca installed, and git.
import { execFileSync, spawn } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { cp, mkdir, rm } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { connect, sleep } from './cdp.mjs'

export const repoDir = dirname(dirname(fileURLToPath(import.meta.url)))

const appDir = process.env.ORCA_APP ?? '/Applications/Orca.app'
const appBinary = join(appDir, 'Contents/MacOS/Orca')
const cliBinary = join(appDir, 'Contents/Resources/bin/orca')

export function checkPlatform() {
  if (process.platform !== 'darwin') throw new Error('This script drives the macOS build of Orca')
  if (!existsSync(appBinary)) throw new Error(`Orca is not at ${appDir}. Set ORCA_APP to its path.`)
}

/**
 * One hidden Orca. `workDir` holds its profile and the plugin copy it loads; `debugPort` is its
 * DevTools port.
 */
export function hiddenOrca({ workDir, debugPort }) {
  const profileDir = join(workDir, 'profile')
  const home = join(profileDir, 'home')
  const pluginCopy = join(workDir, 'plugin')
  let childPid = null

  // Nothing of the caller's environment reaches the second Orca or its CLI
  const cleanEnv = {
    PATH: '/usr/bin:/bin:/usr/sbin:/sbin:/opt/homebrew/bin:/usr/local/bin',
    HOME: home,
    USER: process.env.USER ?? '',
    LANG: 'en_US.UTF-8',
    TMPDIR: process.env.TMPDIR ?? '/tmp'
  }

  // The runtime file the CLI reads to find the Orca it talks to: runtime/profile/metadata.js reads
  // <ORCA_USER_DATA_PATH>/orca-runtime.json (shared/remote-runtime/bootstrap)
  function runtimePid() {
    try {
      return JSON.parse(readFileSync(join(profileDir, 'orca-runtime.json'), 'utf8')).pid ?? null
    } catch {
      return null
    }
  }

  function orca(...args) {
    if (args[0] === 'open') throw new Error('`orca open` starts an Orca; this script never runs it')
    const pid = runtimePid()
    if (childPid === null || pid !== childPid) {
      throw new Error(`The hidden profile's runtime is process ${pid}, not the Orca this script started (${childPid}); refusing to run orca ${args[0]}`)
    }
    let out
    try {
      out = execFileSync(cliBinary, [...args, '--json'], {
        env: { ...cleanEnv, ORCA_USER_DATA_PATH: profileDir },
        encoding: 'utf8',
        timeout: 90000,
        stdio: ['ignore', 'pipe', 'pipe']
      })
    } catch (error) {
      out = error.stdout
      if (!out) throw error
    }
    const reply = JSON.parse(out)
    if (!reply.ok) {
      const failure = new Error(`orca ${args.join(' ')}: ${reply.error?.message}`)
      failure.reply = reply
      throw failure
    }
    return reply.result
  }

  // The second Orca's main process is told apart by its debugging port, and every process it
  // started by the profile's path in the command line
  const processPatterns = [`--remote-debugging-port=${debugPort}`, profileDir]

  function matchingProcesses(pattern) {
    try {
      return execFileSync('pgrep', ['-f', '--', pattern], { encoding: 'utf8' }).trim().split('\n').filter(Boolean)
    } catch {
      return [] // pgrep exits 1 when nothing matched
    }
  }

  async function stop() {
    for (const signal of ['TERM', 'KILL']) {
      for (const pattern of processPatterns) {
        for (const pid of matchingProcesses(pattern)) {
          try {
            process.kill(Number(pid), `SIG${signal}`)
          } catch {
            // Already gone
          }
        }
      }
      const deadline = Date.now() + 8000
      while (Date.now() < deadline) {
        if (processPatterns.every((pattern) => matchingProcesses(pattern).length === 0)) return
        await sleep(250)
      }
    }
  }

  async function portAnswers() {
    try {
      await fetch(`http://127.0.0.1:${debugPort}/json/version`, { signal: AbortSignal.timeout(1000) })
      return true
    } catch {
      return false
    }
  }

  function portOwner() {
    try {
      return Number(execFileSync('lsof', ['-nP', `-iTCP:${debugPort}`, '-sTCP:LISTEN', '-t'], { encoding: 'utf8' }).trim().split('\n')[0])
    } catch {
      return null
    }
  }

  /** Copies the plugin: `develop`'s committed tree by default, or the folder given. */
  async function stagePlugin(source) {
    await rm(pluginCopy, { recursive: true, force: true })
    await mkdir(pluginCopy, { recursive: true })
    if (source.folder) {
      const skip = new Set(['.git', 'node_modules', '.orca', '.idea'])
      await cp(source.folder, pluginCopy, {
        recursive: true,
        filter: (path) => !skip.has(path.slice(source.folder.length + 1).split('/')[0])
      })
    } else {
      const archive = execFileSync('git', ['-C', repoDir, 'archive', '--format=tar', source.ref], { maxBuffer: 256 * 1024 * 1024 })
      execFileSync('tar', ['-x', '-C', pluginCopy], { input: archive })
    }
    return pluginCopy
  }

  async function launch(width, height) {
    await stop()
    if (await portAnswers()) throw new Error(`Something else answers on debugging port ${debugPort}. Set CAPTURE_DEBUG_PORT to a free one.`)
    await rm(profileDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 400 })
    await mkdir(home, { recursive: true })

    const child = spawn(
      appBinary,
      // The mock keychain: the throwaway home has no keychain, and macOS would ask about that on screen
      [`--remote-debugging-port=${debugPort}`, '--use-mock-keychain', `--window-size=${width},${height}`],
      {
        env: {
          ...cleanEnv,
          ORCA_E2E_USER_DATA_DIR: profileDir,
          ORCA_E2E_HEADLESS: '1',
          // Without it this launch would hand over to the Orca already running and exit
          ORCA_BYPASS_SINGLE_INSTANCE_LOCK: '1'
        },
        cwd: workDir,
        detached: true,
        stdio: 'ignore'
      }
    )
    child.unref()
    childPid = child.pid

    const deadline = Date.now() + 60000
    while (Date.now() < deadline) {
      await sleep(500)
      if (portOwner() === null) continue
      if (portOwner() !== childPid) throw new Error(`Debugging port ${debugPort} is held by process ${portOwner()}, not the Orca this script started (${childPid})`)
      if (runtimePid() !== childPid) continue
      try {
        const page = await connect(debugPort)
        await page.waitFor('!!window.api?.settings', "Orca's window")
        orca('status')
        return page
      } catch {
        // Not up yet
      }
    }
    throw new Error('The second Orca did not start within a minute')
  }

  /**
   * Starts a new Orca on an empty profile, runs `prepare`, loads the plugin copy as a dev plugin
   * and approves it there, adds each of `folders` as a folder workspace, and returns the window.
   */
  async function start({ source, folders, width, height, settings = {}, prepare }) {
    await mkdir(workDir, { recursive: true })
    const plugin = await stagePlugin(source)
    let page = await launch(width, height)
    // What goes in the new home before Orca looks at it: the workspaces' folders
    await prepare?.()

    orca('plugin', 'system', 'on')
    // Orca's own approval flow, in the throwaway profile: the load is refused with the access the
    // plugin asks for and a fingerprint, and loading again with that fingerprint approves it there
    try {
      orca('plugin', 'dev', 'load', plugin)
    } catch (error) {
      const fingerprint = error.reply?.error?.data?.approvalFingerprint
      if (!fingerprint) throw error
      orca('plugin', 'dev', 'load', plugin, '--approve', fingerprint)
    }
    // Plain folders, as most people keep their recipes
    for (const folder of folders) orca('repo', 'add', '--path', folder, '--kind', 'folder')

    await page.evaluate(`window.api.settings.set(${JSON.stringify(settings)})`)
    // The welcome flow, which a new profile opens over the window
    await page.evaluate(`window.api.onboarding.update({ closedAt: Date.now(), outcome: 'dismissed', checklist: { dismissed: true } })`)
    // A new profile lists the home folder as a project
    for (const repo of orca('repo', 'list').repos) {
      if (!folders.includes(repo.path)) orca('repo', 'hide', '--repo', `id:${repo.id}`)
    }
    // The window reads the onboarding state once, at load
    await page.send('Page.reload')
    page.close()
    await sleep(3000)
    page = await connect(debugPort, undefined, { timeout: 20000, what: "Orca's window" })
    await page.waitFor('!!window.api?.settings', "Orca's window after the reload")
    await page.setViewport(width, height, 1)
    await sleep(2500)
    // What a new profile advertises: a promotion dialog, the onboarding checklist, the bots card
    await page.key('Escape')
    // Orca's notification cards (an update ready to install, for one) stand over the bottom right
    // of the window, where the Recipes panel and the settings are shot, and may come at any time
    await page.evaluate(`document.head.append(Object.assign(document.createElement('style'), { textContent: '.notification-card-stack { display: none !important }' }))`)
    return page
  }

  /** For working on the capture: takes over a hidden Orca a run left up (CAPTURE_KEEP). */
  async function attach() {
    const pid = runtimePid()
    if (pid === null || portOwner() !== pid) throw new Error(`No hidden Orca of this profile on debugging port ${debugPort}`)
    childPid = pid
    return connect(debugPort)
  }

  /** Stops the second Orca and removes its profile and the plugin copy. */
  async function tearDown() {
    await stop()
    await rm(profileDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 400 })
    await rm(pluginCopy, { recursive: true, force: true })
  }

  return { orca, start, attach, tearDown, stop, home, profileDir, debugPort, pluginCopy }
}

// Kept outside the repository: Orca reads every file of a dev plugin's folder
export const defaultWorkDir = join(homedir(), '.cache/cookbook-orca-capture')
