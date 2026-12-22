import type { GameSystem, PlayRecord } from './playHistory'
import { requestResult, transactionDone } from './platformLibrary'

type GameKey = { system: GameSystem; gameId: string }
export type HistoryEntry = GameKey & PlayRecord & { hidden?: true; game?: object }
export type FavoriteEntry = GameKey & { game: object }
export type Profile = { playHistory: HistoryEntry[]; favorites: FavoriteEntry[] }

export type ProfileChange =
  | { operation: 'play'; gameId: string; at: number; elapsed: number }
  | { operation: 'hide'; gameId: string }
  | { operation: 'remember' | 'toggleFavorite'; gameId: string; game: object }

export type ProfileRequest = { operation: 'list' } | ProfileChange
let pspProfileAccess: ((request: ProfileRequest) => Promise<Profile | undefined>) | undefined
let connection: Promise<IDBDatabase> | undefined
const databaseName = 'game-emulator-profile'

export function registerPspProfileAccess(access: NonNullable<typeof pspProfileAccess>) {
  pspProfileAccess = access
}

function openProfile() {
  return connection ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(databaseName, 1)
    request.onupgradeneeded = () => {
      for (const name of ['playHistory', 'favorites']) {
        const store = request.result.createObjectStore(name, { keyPath: ['system', 'gameId'] })
        store.createIndex('system', 'system')
      }
    }
    request.onsuccess = () => {
      const database = request.result
      database.onclose = () => { connection = undefined }
      database.onversionchange = () => { database.close(); connection = undefined }
      resolve(database)
    }
    request.onerror = () => reject(request.error)
  }).catch(error => { connection = undefined; throw error })
}

async function readLocalProfile(system?: GameSystem): Promise<Profile> {
  const database = await openProfile()
  const tx = database.transaction(['playHistory', 'favorites'])
  function read<T>(name: keyof Profile) {
    const store = tx.objectStore(name)
    return requestResult<T[]>(system ? store.index('system').getAll(system) : store.getAll())
  }
  const [playHistory, favorites] = await Promise.all([read<HistoryEntry>('playHistory'), read<FavoriteEntry>('favorites')])
  return { playHistory, favorites }
}

export async function readProfile(): Promise<Profile> {
  if (pspProfileAccess) return await pspProfileAccess({ operation: 'list' }) ?? { playHistory: [], favorites: [] }
  return readLocalProfile()
}

const channel = typeof window !== 'undefined' && typeof BroadcastChannel !== 'undefined'
  ? new BroadcastChannel(databaseName) : undefined
const listeners = new Set<() => void>()
channel?.addEventListener('message', notify)

function notify() {
  for (const listener of listeners) listener()
}

export function onProfileChange(listener: () => void) {
  listeners.add(listener)
}

async function applyProfileChange(system: GameSystem, change: ProfileChange): Promise<void> {
  const { gameId } = change
  if (typeof gameId !== 'string' || !gameId) throw new Error('无效的游戏标识')
  const operation = change.operation
  if (operation === 'play') {
    if (!Number.isFinite(change.at) || change.at <= 0 || !Number.isFinite(change.elapsed) || change.elapsed < 0) {
      throw new Error('无效的游玩记录')
    }
  } else if (operation === 'remember' || operation === 'toggleFavorite') {
    if (!change.game || typeof change.game !== 'object') throw new Error('无效的游戏资料')
  } else if (operation !== 'hide') {
    throw new Error('无效的游戏资料操作')
  }

  const database = await openProfile()
  const tx = database.transaction(operation === 'toggleFavorite' ? ['playHistory', 'favorites'] : 'playHistory', 'readwrite')
  const key = [system, gameId]
  const history = tx.objectStore('playHistory')
  const saved = history.get(key)
  saved.onsuccess = () => {
    const entry: HistoryEntry = saved.result ?? { system, gameId, lastPlayedAt: 0, totalPlayTimeMs: 0 }
    switch (change.operation) {
      case 'play': {
        const previous = entry.hidden ? 0 : entry.totalPlayTimeMs
        history.put({
          ...entry, hidden: undefined,
          lastPlayedAt: Math.max(entry.lastPlayedAt, change.at),
          totalPlayTimeMs: previous + change.elapsed,
        } satisfies HistoryEntry)
        break
      }
      case 'hide':
        history.put({ ...entry, lastPlayedAt: 0, totalPlayTimeMs: 0, hidden: true } satisfies HistoryEntry)
        break
      case 'remember':
      case 'toggleFavorite':
        history.put({ ...entry, game: change.game } satisfies HistoryEntry)
        break
    }
  }
  if (change.operation === 'toggleFavorite') {
    const favorites = tx.objectStore('favorites')
    const favorite = favorites.getKey(key)
    favorite.onsuccess = () => {
      if (favorite.result) favorites.delete(key)
      else favorites.put({ system, gameId, game: change.game } satisfies FavoriteEntry)
    }
  }
  await transactionDone(tx)
  notify()
  channel?.postMessage(null)
}

export async function changeProfile(system: GameSystem, change: ProfileChange): Promise<void> {
  if (system === 'psp' && pspProfileAccess) {
    await pspProfileAccess(change)
    notify()
  } else {
    await applyProfileChange(system, change)
  }
}

export async function accessPspProfile(request: ProfileRequest): Promise<Profile | undefined> {
  if (request.operation === 'list') return readLocalProfile('psp')
  await applyProfileChange('psp', request)
}
