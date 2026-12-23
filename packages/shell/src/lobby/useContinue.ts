import { computed, onMounted, shallowRef, watch, type Ref } from 'vue'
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
    return available.value.get(gameId(game))?.key
  }
  const available = computed(() => {
    const entries = new Map<string, { game: LobbyGame; key: string; time: number; fullKey: string }>()
    for (const game of games.value) {
      if (!game.local && !game.download) continue
      const { system, key } = game
      const build = native() && system in nativeSaveBuilds ? nativeSaveBuilds[system as keyof typeof nativeSaveBuilds]
        : system === 'arcade' ? arcadeWasmSaveBuild(key) : wasmSaveBuilds[system]
      const prefix = autoPrefix(system, key, build)
      const fullKey = slots.value.get(prefix)
      if (fullKey) entries.set(gameId(game), {
        game, fullKey, key: system === 'nes' ? fullKey.slice(key.length + 1) : fullKey,
        time: parseInt(fullKey.slice(prefix.length), 10),
      })
    }
    return entries
  })
  const latest = computed(() => [...available.value.values()].filter(item => item.game.local && item.game.inMyGames).sort((a,b) => b.time - a.time)[0])
  const preview = shallowRef('')
  watch(() => latest.value?.fullKey, async (_, __, cleanup) => {
    preview.value = ''
    const item = latest.value
    if (!item) return
    let expired = false, url = ''
    cleanup(() => { expired = true; if (url) URL.revokeObjectURL(url) })
    const record = await createSaveLibrary<{ key: string; preview?: Blob }>(item.game.system).get(item.fullKey).catch(() => undefined)
    if (!expired && record?.preview) preview.value = url = URL.createObjectURL(record.preview)
  })
  return { refresh, saveFor, available, latest, preview }
}
