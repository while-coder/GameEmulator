import type { GameSystem } from '../shared/playHistory'
import { ref, watch } from 'vue'

export const settingsTabs = [
  { id: 'keys', label: '按键与手柄' },
  { id: 'general', label: '常规' },
] as const
export type SettingsTab = typeof settingsTabs[number]['id']

export function useSettingsTab(system: GameSystem) {
  const storageKey = `${system}:settingsTab`
  let initial: SettingsTab = 'keys'
  try {
    const saved = localStorage.getItem(storageKey)
    if (saved && ['display', 'audio', 'misc', 'general'].includes(saved)) initial = 'general'
  } catch {}

  const tab = ref<SettingsTab>(initial)
  watch(tab, value => {
    try { localStorage.setItem(storageKey, value) } catch {}
  }, { flush: 'sync' })
  return tab
}
