import { computed, shallowRef } from 'vue'
import type { GameSystem } from '../shared/playHistory'
import { onProfileChange, readProfile, type Profile } from '../shared/profileStorage'

const empty: Profile = { playHistory: [], favorites: [] }
const profiles = shallowRef(new Map<GameSystem, Profile>())

function groupProfile(profile: Profile) {
  const bySystem = new Map<GameSystem, Profile>()
  function forSystem(system: GameSystem) {
    let group = bySystem.get(system)
    if (!group) {
      group = { playHistory: [], favorites: [] }
      bySystem.set(system, group)
    }
    return group
  }
  for (const entry of profile.playHistory) forSystem(entry.system).playHistory.push(entry)
  for (const entry of profile.favorites) forSystem(entry.system).favorites.push(entry)
  return bySystem
}
let pending: Promise<void> | undefined
let dirty = false

export function reloadProfile(): Promise<void> {
  dirty = true
  return pending ??= readPending()
}

async function readPending() {
  try {
    while (dirty) {
      dirty = false
      try { profiles.value = groupProfile(await readProfile()) }
      catch { /* Keep the last available view of the library. */ }
    }
  } finally {
    pending = undefined
  }
}

export function waitForProfile() {
  return pending ?? reloadProfile()
}

let initialized = false

export function useProfile(system: GameSystem) {
  if (!initialized && typeof window !== 'undefined') {
    initialized = true
    onProfileChange(() => { void reloadProfile() })
    window.addEventListener('pageshow', reloadProfile)
    window.addEventListener('focus', reloadProfile)
    void reloadProfile()
  }
  return computed(() => profiles.value.get(system) ?? empty)
}
