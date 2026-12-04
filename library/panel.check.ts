// `orca plugin check` renders the Recipes panel once per scenario, with the real worker indexing a
// folder of this plugin: samples/ holds a recipe file of each format and one linking to another, assets/ none.
import { fileURLToPath } from 'node:url'
import { defineCheck } from 'orca/testing'

const folder = (name: string) => fileURLToPath(new URL(`../${name}`, import.meta.url))

function workspaceAt(path: string) {
  return {
    results: {
      'workspace.readContext': { workspaceId: 'check', branch: 'main', displayName: 'Recipes', terminals: [] },
      'workspace.list': { workspaces: [{ id: 'check', kind: 'folder', name: 'Recipes', path, branch: null, hostId: 'local' }], truncated: false }
    }
  }
}

export default defineCheck({
  library: workspaceAt(folder('samples')),
  empty: workspaceAt(folder('assets')),
  noWorkspace: { results: { 'workspace.readContext': null } }
})
