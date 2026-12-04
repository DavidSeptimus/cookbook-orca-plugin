// Cuts a release: commits the files the plugin ships to `main` and tags that commit.
// `main` holds only those files, because Orca's directory reads every file at the tag.
// Nothing is pushed.
//
//   npm run release               # on develop, with everything committed
//   npm run release -- --dry-run  # builds and checks the same tree from HEAD; commits and tags nothing

import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, posix } from 'node:path'

// What Orca loads (the manifest's entries and everything they import, the grammar, the template,
// the icon and fonts), the chat skill, the pictures the plugin page and the readme show, and the
// license, notices and changelog. src/card.ts is not loaded by Orca: it is the source of the
// skill's generated logic block, which the review policy wants beside it.
const SHIPPED = [
  'orca-plugin.json',
  'editor',
  'src',
  'library',
  'syntaxes',
  'templates',
  'assets',
  'skills/recipe-card',
  'screenshots',
  'LICENSE',
  'THIRD-PARTY-NOTICES.md',
  'CHANGELOG.md'
]
// Inside those, what only development uses: the panel's check scenarios, the worker's Node type
// declarations, and the skill's tests (they read the plugin's test tables, which stay here).
const NOT_SHIPPED = [/^library\/panel\.check\.ts$/, /^library\/node\.d\.ts$/, /^skills\/recipe-card\/tests\//]
// The readme of the release branch is for people who use the plugin. This branch's is about working on it.
const RELEASE_README = 'README.main.md'
const SOURCE_BRANCH = 'develop'
const RELEASE_BRANCH = 'main'
// Imports a shipped module may make without a file: Orca's own modules and Node's.
const BARE_IMPORTS = /^(?:orca(?:\/.*)?|node:.+)$/
// How Orca resolves a relative import without an extension
const RESOLVE = ['', '.ts', '.tsx', '.mts', '.js', '.mjs', '.jsx', '/index.ts', '/index.tsx', '/index.js', '/index.mjs']

const dryRun = process.argv.includes('--dry-run')

function git(args, options = {}) {
  return execFileSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, ...options }).trim()
}

function fail(message) {
  console.error(message)
  process.exit(1)
}

function warn(message) {
  console.error(`${dryRun ? 'Dry run, ignored: ' : ''}${message}`)
  if (!dryRun) process.exit(1)
}

const branch = git(['rev-parse', '--abbrev-ref', 'HEAD'])
if (branch !== SOURCE_BRANCH) warn(`Release from ${SOURCE_BRANCH}, not ${branch}.`)
// Untracked files can't reach the release, which is built from HEAD
if (git(['status', '--porcelain', '--untracked-files=no'])) warn('Commit or stash your changes first; the release is built from HEAD.')

const manifest = JSON.parse(git(['show', 'HEAD:orca-plugin.json']))
const { name, version } = manifest
const tag = `v${version}`
if (git(['tag', '--list', tag])) warn(`${tag} already exists. Raise the version in orca-plugin.json.`)
const changelog = git(['show', 'HEAD:CHANGELOG.md'])
if (!changelog.split('\n').some((line) => line.startsWith(`## ${version} (`))) {
  warn(`CHANGELOG.md has no "## ${version} (<date>)" section. Move the Unreleased notes under it.`)
}

const work = mkdtempSync(join(tmpdir(), 'cookbook-release-'))
let keep = false
// fail() exits the process, which skips `finally`
process.on('exit', () => {
  if (!keep) rmSync(work, { recursive: true, force: true })
})
try {
  const env = { ...process.env, GIT_INDEX_FILE: join(work, 'index') }
  const readme = git(['ls-tree', 'HEAD', '--', RELEASE_README]).replace(RELEASE_README, 'README.md')
  if (!readme) fail(`${RELEASE_README} is missing.`)
  // A line of ls-tree is `<mode> <type> <object>\t<path>`
  const pathOf = (line) => line.slice(line.indexOf('\t') + 1)
  const shippedLines = git(['ls-tree', '-r', 'HEAD', '--', ...SHIPPED])
    .split('\n')
    .filter((line) => line && !NOT_SHIPPED.some((pattern) => pattern.test(pathOf(line))))
  const shipped = new Set(shippedLines.map(pathOf))
  for (const path of SHIPPED) {
    if (![...shipped].some((file) => file === path || file.startsWith(`${path}/`))) fail(`${path} is missing.`)
  }

  // A picture the plugin's page or the release's readme shows must be in the release
  const releaseReadme = git(['show', `HEAD:${RELEASE_README}`])
  const shown = [
    manifest.icon,
    manifest.cover?.path,
    ...(manifest.screenshots ?? []).map((picture) => picture.path),
    ...[...releaseReadme.matchAll(/\]\(([^)\s#]+)\)|src="([^"]+)"/g)]
      .map((link) => link[1] ?? link[2])
      .filter((path) => !/^[a-z]+:/.test(path))
  ].filter(Boolean)
  const missing = shown.filter((path) => !shipped.has(path))
  if (missing.length > 0) fail(`The release would lack files that are shown or linked: ${missing.join(', ')}`)

  git(['update-index', '--add', '--index-info'], { env, input: `${[...shippedLines, readme].join('\n')}\n` })
  const tree = git(['write-tree'], { env })

  // The tree as a folder, to check it the way Orca's directory will see it
  const checkout = join(work, 'plugin')
  execFileSync('mkdir', ['-p', checkout])
  execFileSync('sh', ['-c', 'git archive --format=tar "$1" | tar -x -C "$2"', 'sh', tree, checkout])
  checkImports(checkout)
  execFileSync('orca', ['plugin', 'validate', checkout], { stdio: 'inherit' })
  const run = spawnSync('orca', ['plugin', 'check', checkout, '--json'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  let check
  try {
    check = JSON.parse(run.stdout)
  } catch {
    fail(`orca plugin check failed:\n${run.stdout}${run.stderr}`)
  }
  if (run.status !== 0 || !check.ok || !check.result?.valid || check.result.errors?.length) {
    fail(`orca plugin check failed: ${JSON.stringify(check.error ?? check.result?.errors)}`)
  }
  const drawn = (check.result.panels ?? []).map((panel) => `${panel.panel}: ${(panel.summary ?? []).join('; ')}`)
  const editors = (check.result.editors ?? []).map((editor) => editor.editor)
  console.log(`orca plugin check: ok (editors ${editors.join(', ')}; panel ${drawn.join(' | ')})`)

  const count = shipped.size + 1
  const bytes = Number(git(['ls-tree', '-r', '-l', tree]).split('\n').reduce((sum, line) => sum + Number(line.split(/\s+/)[3]), 0))
  const top = new Map()
  for (const file of [...shipped, 'README.md']) {
    const key = file.includes('/') ? `${file.split('/')[0]}/` : file
    top.set(key, (top.get(key) ?? 0) + 1)
  }
  console.log(`${count} files, ${Math.round(bytes / 1024)} KB: ${[...top].map(([key, n]) => (n > 1 ? `${key} (${n})` : key)).join(', ')}`)

  if (dryRun) {
    keep = true
    console.log(`Dry run: tree ${tree.slice(0, 7)} would be ${RELEASE_BRANCH}'s next commit, tagged ${tag}. Nothing was committed or tagged.`)
    console.log(`The tree is in ${checkout}`)
  } else {
    const parent = git(['rev-parse', '--verify', RELEASE_BRANCH])
    if (git(['rev-parse', `${parent}^{tree}`]) === tree) fail(`${RELEASE_BRANCH} already has these files.`)
    const commit = git(['commit-tree', tree, '-p', parent, '-m', `${name} ${version}`])
    git(['update-ref', `refs/heads/${RELEASE_BRANCH}`, commit, parent])
    git(['tag', '-a', tag, '-m', tag, commit])
    console.log(`${RELEASE_BRANCH} is at ${commit.slice(0, 7)}, tagged ${tag}. To publish:`)
    console.log(`  git push origin ${SOURCE_BRANCH} ${RELEASE_BRANCH} ${tag}`)
  }
} catch (error) {
  fail(error.message)
}

/** Fails unless every relative import of every module in the folder names a file in it, and every bare import is Orca's or Node's. */
function checkImports(root) {
  const problems = []
  const files = []
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name)
      if (entry.isDirectory()) walk(full)
      else if (/\.(?:m?[jt]sx?|mts)$/.test(entry.name) && !entry.name.endsWith('.d.ts')) files.push(full)
    }
  }
  walk(root)
  const specifiers = /(?:^|[\s;}])(?:import|export)\s(?:[^'"`;]*?\sfrom\s*)?['"]([^'"]+)['"]|\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)|new URL\(\s*[`'"]([^`'"$]+)/g
  for (const file of files) {
    const text = readFileSync(file, 'utf8')
    for (const match of text.matchAll(specifiers)) {
      const relative = posix.relative(root, file)
      if (match[3] !== undefined) {
        // new URL('../assets/fonts/', import.meta.url): the folder it points into must be there
        const folder = join(dirname(file), match[3].replace(/[^/]*$/, ''))
        if (!existsSync(folder)) problems.push(`${relative}: new URL("${match[3]}…") points outside the release`)
        continue
      }
      const specifier = match[1] ?? match[2]
      if (!specifier.startsWith('.')) {
        if (!BARE_IMPORTS.test(specifier)) problems.push(`${relative}: "${specifier}" is not a file in the release`)
        continue
      }
      const base = join(dirname(file), specifier)
      const found = RESOLVE.some((ending) => existsSync(base + ending) && statSync(base + ending).isFile())
      if (!found) problems.push(`${relative}: "${specifier}" is not in the release`)
    }
  }
  if (problems.length > 0) fail(`Imports that would break:\n  ${problems.join('\n  ')}`)
  console.log(`Imports: every import of ${files.length} modules resolves inside the release.`)
}
