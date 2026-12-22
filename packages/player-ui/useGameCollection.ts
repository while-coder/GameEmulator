import { computed } from 'vue'
import type { GameSystem } from '../shared/playHistory'
import { changeProfile } from '../shared/profileStorage'
import { useProfile, waitForProfile } from './useProfile'

export function useGameCollection<T extends object>(system: GameSystem) {
  const profile = useProfile(system)
  const favoriteKeys = computed(() => new Set(profile.value.favorites.map(entry => entry.gameId)))
  const games = computed(() => {
    const known = new Map(profile.value.favorites.map(entry => [entry.gameId, entry.game as T]))
    for (const entry of profile.value.playHistory) {
      if (entry.game) known.set(entry.gameId, entry.game as T)
    }
    return [...known.values()]
  })

  async function remember(gameId: string, game: T) {
    try {
      await changeProfile(system, { operation: 'remember', gameId, game: JSON.parse(JSON.stringify(game)) })
    } catch { /* Game launches and downloads can proceed when profile storage is unavailable. */ }
  }

  async function toggleFavorite(gameId: string, game: T) {
    await changeProfile(system, { operation: 'toggleFavorite', gameId, game: JSON.parse(JSON.stringify(game)) })
    await waitForProfile()
  }

  return { games, isFavorite: (key: string) => favoriteKeys.value.has(key), remember, toggleFavorite }
}
