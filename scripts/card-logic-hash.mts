/**
 * What the recipe card's generated logic block is made from, and the hashes its header records:
 * shared by scripts/make-card-logic.mjs, which writes the block, and test/recipe-card-skill.test.ts,
 * which checks it without running esbuild.
 */

import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'

export const TEMPLATE = 'skills/recipe-card/template.html'
export const ENTRY = 'src/card.ts'
export const BEGIN = '// BEGIN LOGIC\n'
export const END = '// END LOGIC'
/** Files whose change changes the block besides the sources: the generator and this file. */
const TOOLS = ['scripts/make-card-logic.mjs', 'scripts/card-logic-hash.mts']

export function sha256(text: string | Uint8Array): string {
  return createHash('sha256').update(text).digest('hex')
}

/** Every import or re-export's specifier, except type-only ones, which never reach the bundle. */
function valueImports(code: string): string[] {
  const out: string[] = []
  for (const m of code.matchAll(/^(?:import|export)\s+(type\s+)?(?:[^'"]*?\sfrom\s+)?'([^']+)'/gm)) {
    if (!m[1]) {
      out.push(m[2])
    }
  }
  return out
}

function resolve(root: URL, from: string, spec: string): string {
  const base = new URL(spec, new URL(from, root))
  for (const suffix of ['.ts', '.tsx', '/index.ts']) {
    const candidate = new URL(`${base.href}${suffix}`)
    try {
      readFileSync(candidate)
      return candidate.href.slice(root.href.length)
    } catch {
      // try the next
    }
  }
  throw new Error(`${from}: cannot resolve ${spec}`)
}

/** src/card.ts and every module it reaches through value imports, as repository paths, sorted. */
export function cardSources(root: URL): string[] {
  const seen = new Set<string>()
  const visit = (path: string) => {
    if (seen.has(path)) {
      return
    }
    seen.add(path)
    for (const spec of valueImports(readFileSync(new URL(path, root), 'utf8'))) {
      if (spec.startsWith('.')) {
        visit(resolve(root, path, spec))
      }
    }
  }
  visit(ENTRY)
  return [...seen].sort()
}

/** One hash over the sources and the tools, each path with its bytes, so any change to either shows. */
export function cardSourcesHash(root: URL): string {
  return sha256([...cardSources(root), ...TOOLS].map((p) => `${p}\n${sha256(readFileSync(new URL(p, root)))}\n`).join(''))
}

/** The text between `// BEGIN LOGIC` and `// END LOGIC`, or null. */
export function logicBlock(html: string): string | null {
  const start = html.indexOf(BEGIN)
  const end = start < 0 ? -1 : html.indexOf(END, start + BEGIN.length)
  return end < 0 ? null : html.slice(start + BEGIN.length, end)
}

/** The hashes a generated block's header records, and the bundle after the header. */
export function readBlock(block: string): { sources: string; bundle: string; code: string } | null {
  const m = block.match(/^(?:\/\/[^\n]*\n)*?\/\/ sources-sha256: ([0-9a-f]{64})\n\/\/ bundle-sha256: ([0-9a-f]{64})\n([\s\S]*)$/)
  return m ? { sources: m[1], bundle: m[2], code: m[3] } : null
}
