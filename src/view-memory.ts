/**
 * The last Units choice made in any tab, in the editor frame's own storage (localStorage) like the
 * Card | Cookbook choice in book.ts: where a recipe not opened before starts. A tab keeps its own
 * choice after that (src/tab-memory.ts). As written when the frame can't remember; never guessed
 * from the system's locale.
 */

import type { UnitMode } from './units'

const KEY = 'cookbook.units'

export function loadUnits(storage: Pick<Storage, 'getItem'> | undefined, key = KEY): UnitMode {
  try {
    const value = storage?.getItem(key)
    return value === 'us' || value === 'metric' ? value : 'orig'
  } catch {
    return 'orig'
  }
}

export function saveUnits(storage: Pick<Storage, 'setItem'> | undefined, units: UnitMode, key = KEY): void {
  try {
    storage?.setItem(key, units)
  } catch {
    // Not remembered; the dropdown still works for this tab.
  }
}
