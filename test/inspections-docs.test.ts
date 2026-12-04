// docs/inspections has one page per markup problem kind, named by its id. These tests keep the pages
// and the kinds in step, and run each page's examples: what it says is flagged is, what it says
// isn't flagged isn't, and its quick fix rewrites "before" into exactly "after".
import { readdirSync, readFileSync } from 'node:fs'
import { assert, test } from 'orca/testing'
import { applyFixes, ISSUE_TITLES, recipeIssues, type IssueKind } from '../src/formats/cooklang/issues'

const DIR = new URL('../docs/inspections/', import.meta.url)
const KINDS = Object.keys(ISSUE_TITLES) as IssueKind[]
const pages = readdirSync(DIR).filter((f) => f.endsWith('.md') && f !== 'README.md').map((f) => f.slice(0, -3))

function page(kind: string): string {
  return readFileSync(new URL(`${kind}.md`, DIR), 'utf8')
}

/** The cooklang code blocks under `## heading`. */
function examples(text: string, heading: string): string[] {
  const section = text.split(/^## /m).find((s) => s.startsWith(`${heading}\n`)) ?? ''
  return [...section.matchAll(/```cooklang\n([\s\S]*?)\n```/g)].map((m) => m[1])
}

test('every markup problem kind has a page in docs/inspections, and every page names a kind', () => {
  assert.deepEqual(KINDS.filter((k) => !pages.includes(k)), [], 'kinds without a page')
  assert.deepEqual(pages.filter((p) => !(KINDS as string[]).includes(p)), [], 'pages that name no kind')
  const index = readFileSync(new URL('README.md', DIR), 'utf8')
  assert.deepEqual(KINDS.filter((k) => !index.includes(`](${k}.md)`)), [], 'kinds the index doesn’t link')
  for (const kind of KINDS) {
    const text = page(kind)
    assert.equal(text.split('\n')[0], `# ${ISSUE_TITLES[kind]}`, `${kind}: the title is the one Edit shows`)
    assert.ok(text.includes(`\n\`${kind}\`\n`), `${kind}: the page gives its id`)
  }
})

test('each page’s examples are flagged, or not, as it says, and its quick fix is exact', () => {
  for (const kind of KINDS) {
    const text = page(kind)
    const of = (source: string) => recipeIssues(source).filter((i) => i.kind === kind)
    const flagged = examples(text, 'Flagged')
    assert.ok(flagged.length > 0, `${kind}: a flagged example`)
    for (const source of flagged) {
      assert.ok(of(source).length > 0, `${kind}: flags ${JSON.stringify(source)}`)
    }
    for (const source of examples(text, 'Not flagged')) {
      assert.deepEqual(of(source), [], `${kind}: doesn’t flag ${JSON.stringify(source)}`)
    }
    const fix = examples(text, 'Quick fix')
    if (fix.length) {
      assert.equal(fix.length, 2, `${kind}: a before and an after`)
      const [before, after] = fix
      assert.ok(of(before).every((i) => i.fix), `${kind}: every problem in the before has a fix`)
      assert.equal(applyFixes(before, of(before)), after, `${kind}: the fix`)
    } else {
      assert.match(text, /## Quick fix\n\nNo quick fix\. /, `${kind}: says why there is no quick fix`)
      assert.ok(flagged.every((source) => of(source).every((i) => !i.fix)), `${kind}: has no fix, as the page says`)
    }
  }
})
