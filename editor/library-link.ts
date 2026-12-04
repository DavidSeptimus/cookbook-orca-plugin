/**
 * The Recipes panel opens a Paprika archive at one of its recipes. Orca's `editor.open` takes only
 * a path, so the worker keeps which recipe it was; the archive's editor asks once it has read the
 * archive, and hears it when the archive is already open. The editor never learns its path, so the
 * worker matches by the archive's size in bytes, and the title confirms the recipe.
 */

import type { ArchivePick } from '../library/protocol'

function bridge() {
  return globalThis.orca?.plugin
}

/** The recipe the panel opened this archive at, or null; never throws. */
export async function askPick(size: number): Promise<ArchivePick | null> {
  const plugin = bridge()
  if (!plugin) {
    return null
  }
  try {
    return await plugin.request('library.selection', { size }, { timeoutMs: 5000 })
  } catch {
    // No worker (not approved yet), or Orca outside the desktop app: open at the first recipe.
    return null
  }
}

/** Calls `handler` each time the panel opens an archive at a recipe. */
export function onPick(handler: (pick: ArchivePick) => void): void {
  try {
    bridge()?.on('library.select', handler)
  } catch {
    // Older frames without posts: the archive still opens, at the recipe it shows.
  }
}

/** The index of the picked recipe in `titles`, when the pick is for this archive. */
export function pickedIndex(pick: ArchivePick | null, size: number, titles: string[]): number | null {
  if (!pick || pick.size !== size || titles[pick.index] !== pick.title) {
    return null
  }
  return pick.index
}
