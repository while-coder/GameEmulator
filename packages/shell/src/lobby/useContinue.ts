import { computed, onMounted, shallowRef, type Ref } from 'vue'
import { createSaveLibrary } from '../../../shared/saveLibrary'
import { autoPrefix } from '../../../shared/saveSlots'
import { arcadeWasmSaveBuild, nativeSaveBuilds, wasmSaveBuilds } from '../../../shared/saveBuilds'
import { platforms, type LobbyGame } from './useLobbyLibrary'
import { gameId } from './useDownloads'

export function useContinue(games: Ref<LobbyGame[]>, native: () => boolean) {
  const slots = shallowRef(new Map<string, string>())
  let pending: Promise<void> | undefined
  function refresh() {
    const next = new Map<string, string>()
    const request = Promise.all(platforms.map(async ({ value }) => {
      const keys = await createSaveLibrary(value).keys().catch(() => [])
      for (const key of keys) {
        if (!key.includes(':auto:') && !key.startsWith('auto:')) continue
        const prefix = key.slice(0, key.lastIndexOf(':') + 1)
        if ((next.get(prefix) ?? '') < key) next.set(prefix, key)
      }
    })).then(() => {
      if (pending === request) slots.value = next
    })
    pending = request
    return request
  }
  onMounted(refresh)
  // A card can be clicked before the save index has loaded after returning from a player.
  async function saveFor(game: LobbyGame) {
    let request
    do {
      request = pending
      await request
    } while (request !== pending)
    return available.value.get(gameId(game))
  }
  const available = computed(() => {
    const entries = new Map<string, string>()
    for (const game of games.value) {
      if (!game.local && !game.download) continue
      const { system, key } = game
      const build = native() && system in nativeSaveBuilds ? nativeSaveBuilds[system as keyof typeof nativeSaveBuilds]
        : system === 'arcade' ? arcadeWasmSaveBuild(key) : wasmSaveBuilds[system]
      const prefix = autoPrefix(system, key, build)
      const fullKey = slots.value.get(prefix)
      if (fullKey) entries.set(gameId(game), system === 'nes' ? fullKey.slice(key.length + 1) : fullKey)
    }
    return entries
  })
  return { refresh, saveFor, available }
}
