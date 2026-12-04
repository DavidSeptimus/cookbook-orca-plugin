// Times the Recipes panel's indexing (library/scan.ts) the way its worker runs it, one fresh Node
// process per workspace so memory figures don't mix.
//
//   python3 -I scripts/make-bench-data.py <data-dir>
//   node scripts/bench-library.mjs <data-dir> [<big-repo> ...]
//
// <data-dir> holds the generated workspaces (archive-1000, archive-3000, cook-3000, tree-100k); each
// <big-repo> is a real folder, only read. Writes go to copies under <data-dir> only. Needs Node 23.6+
// (type stripping, module.registerHooks).

import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const self = fileURLToPath(import.meta.url)

if (process.argv[2] === '--child') {
  await child(process.argv[3], process.argv[4], process.argv[5])
} else {
  parent(process.argv[2], process.argv.slice(3))
}

function parent(data, repos) {
  if (!data) {
    console.error('usage: node scripts/bench-library.mjs <data-dir> [<big-repo> ...]')
    process.exit(2)
  }
  const runs = [
    ['archive', join(data, 'archive-1000'), 'export.paprikarecipes'],
    ['archive', join(data, 'archive-3000'), 'export.paprikarecipes'],
    ['loose', join(data, 'cook-3000'), 'section-00/recipe-0000.cook'],
    ['tree', join(data, 'tree-100k'), 'pkg0/dinner.cook'],
    ...repos.map((repo) => ['repo', repo, ''])
  ].filter(([, root]) => existsSync(root))
  console.log(`node ${process.version}, ${process.platform} ${process.arch}`)
  const rows = []
  for (const [kind, root, touch] of runs) {
    // A change to loose files or a tree happens in a copy; archives are generated, so they're touched in place.
    const copy = touch && kind !== 'archive' ? `${root}.copy` : null
    if (copy) {
      spawnSync('rm', ['-rf', copy])
      spawnSync('cp', ['-R', root, copy])
    }
    const run = spawnSync(process.execPath, ['--expose-gc', '--max-old-space-size=4096', self, '--child', kind, copy ?? root, touch], { encoding: 'utf8', maxBuffer: 1 << 24 })
    if (copy) {
      spawnSync('rm', ['-rf', copy])
    }
    if (run.status !== 0) {
      console.error(run.stdout, run.stderr)
      continue
    }
    const r = JSON.parse(run.stdout.trim().split('\n').pop())
    rows.push(r)
    console.log(JSON.stringify(r))
  }
  const mb = (n) => (n / 1048576).toFixed(0)
  console.log('\n| Workspace | Folders read | Recipe files / recipes | First index (= restart) | Re-walk, nothing changed | Re-index after one change | Switch back, one changed while away | Peak RSS | Peak heap | Steady RSS | Steady heap | Problems |')
  console.log('| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |')
  for (const r of rows) {
    console.log(`| ${r.name} | ${r.folders} | ${r.files} / ${r.recipes} | ${r.firstMs} ms | ${r.rewalkMs} ms | ${r.changeMs} ms | ${r.backMs} ms | ${mb(r.peakRss)} MB | ${mb(r.peakHeap)} MB | ${mb(r.steadyRss)} MB | ${mb(r.steadyHeap)} MB | ${r.problems || '-'} |`)
  }
}

async function child(kind, root, touch) {
  const { registerHooks } = await import('node:module')
  // The plugin's imports leave out `.ts`, as Orca's loader allows.
  registerHooks({
    resolve(specifier, context, next) {
      if (specifier.startsWith('.') && !/\.[cm]?[jt]sx?$/.test(specifier)) {
        for (const suffix of ['.ts', '.tsx', '/index.ts']) {
          try {
            return next(specifier + suffix, context)
          } catch {}
        }
      }
      return next(specifier, context)
    }
  })
  const { utimes } = await import('node:fs/promises')
  const { RecipeIndex } = await import('../library/scan.ts')

  const baseRss = process.memoryUsage().rss
  let peakRss = 0
  let peakHeap = 0
  const sample = () => {
    const m = process.memoryUsage()
    peakRss = Math.max(peakRss, m.rss)
    peakHeap = Math.max(peakHeap, m.heapUsed + m.arrayBuffers)
  }
  const sampler = setInterval(sample, 2)

  const workRoot = root
  const index = new RecipeIndex(workRoot)
  const t0 = performance.now()
  await index.refresh()
  const firstMs = Math.round(performance.now() - t0)
  sample()
  const folders = index.lastScan.folders

  const t1 = performance.now()
  await index.refresh()
  const rewalkMs = Math.round(performance.now() - t1)

  // One recipe changes, and the worker re-indexes as its watcher tells it: with the changed path
  // where the index takes one (a real folder is only read, so it gets a path that isn't there).
  const later = new Date(Date.now() + 60000)
  if (touch) {
    await utimes(join(workRoot, touch), later, later)
  }
  const scoped = RecipeIndex.prototype.refresh.length > 0
  const t2 = performance.now()
  await (scoped ? index.refresh([touch || 'bench-probe/new.cook']) : index.refresh())
  const changeMs = Math.round(performance.now() - t2)

  // Switching back to a kept workspace walks its folder again in the background (library/worker.ts),
  // here with the same recipe changed again while nothing watched it; a real folder is only read.
  if (touch) {
    const later2 = new Date(Date.now() + 120000)
    await utimes(join(workRoot, touch), later2, later2)
  }
  const t3 = performance.now()
  await index.refresh()
  const backMs = Math.round(performance.now() - t3)
  sample()
  clearInterval(sampler)
  globalThis.gc()
  await new Promise((r) => setTimeout(r, 50))
  globalThis.gc()
  const steady = process.memoryUsage()
  const name = root.split('/').pop().replace(/\.copy$/, '')
  console.log(
    JSON.stringify({
      name,
      folders,
      files: index.fileCount,
      recipes: index.items.length,
      firstMs,
      rewalkMs,
      changeMs,
      backMs,
      baseRss,
      peakRss: Math.max(peakRss, process.resourceUsage().maxRSS * 1024),
      peakHeap,
      steadyRss: steady.rss,
      steadyHeap: steady.heapUsed + steady.arrayBuffers,
      problems: index.problems.map((p) => p.message).join('; ')
    })
  )
}
