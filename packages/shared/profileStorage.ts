import {
  achievements,
  challenges,
  dayKey,
  emptyProgress,
  identity,
  shift,
  slices,
  type Activity,
  type Award,
  type Progress,
  type Session,
} from './playerStats'
import type { GameSystem, PlayRecord } from './playHistory'
import { requestResult, transactionDone } from './platformLibrary'

type GameKey = { system: GameSystem; gameId: string }
export type HistoryEntry = GameKey &
  PlayRecord & {
    hidden?: true
    game?: object
    first?: number
    launches?: number
    rating?: number
    status?: string
    note?: string
  }
export type FavoriteEntry = GameKey & { game: object }
export type Profile = { playHistory: HistoryEntry[]; favorites: FavoriteEntry[]; awards?: Award[] }

export type ProfileChange =
  | { operation: 'play'; gameId: string; at: number; elapsed: number; sessionId?: string }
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
  return (connection ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(databaseName, 2)
    request.onupgradeneeded = () => {
      const db = request.result
      db.createObjectStore('daily', { keyPath: ['day', 'system', 'gameId'] })
      db.createObjectStore('sessions', { keyPath: 'id' })
      db.createObjectStore('progress')
      if (db.objectStoreNames.contains('playHistory')) return
      for (const name of ['playHistory', 'favorites']) {
        const store = request.result.createObjectStore(name, { keyPath: ['system', 'gameId'] })
        store.createIndex('system', 'system')
      }
    }
    request.onsuccess = () => {
      const database = request.result
      database.onclose = () => {
        connection = undefined
      }
      database.onversionchange = () => {
        database.close()
        connection = undefined
      }
      resolve(database)
    }
    request.onerror = () => reject(request.error)
  }).catch((error) => {
    connection = undefined
    throw error
  }))
}

async function readLocalProfile(system?: GameSystem): Promise<Profile> {
  const database = await openProfile()
  const tx = database.transaction(['playHistory', 'favorites'])
  function read<T>(name: keyof Profile) {
    const store = tx.objectStore(name)
    return requestResult<T[]>(system ? store.index('system').getAll(system) : store.getAll())
  }
  const [playHistory, favorites] = await Promise.all([
    read<HistoryEntry>('playHistory'),
    read<FavoriteEntry>('favorites'),
  ])
  return { playHistory, favorites }
}

export async function readProfile(): Promise<Profile> {
  if (pspProfileAccess) return (await pspProfileAccess({ operation: 'list' })) ?? { playHistory: [], favorites: [] }
  return readLocalProfile()
}

const channel =
  typeof window !== 'undefined' && typeof BroadcastChannel !== 'undefined'
    ? new BroadcastChannel(databaseName)
    : undefined
const listeners = new Set<() => void>()
channel?.addEventListener('message', notify)

function notify() {
  for (const listener of listeners) listener()
}

export function onProfileChange(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

async function applyProfileChange(system: GameSystem, change: ProfileChange): Promise<Award[]> {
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

  const { awards } = await updateStats({ system, change })
  notify()
  channel?.postMessage(null)
  return awards
}

export async function changeProfile(system: GameSystem, change: ProfileChange): Promise<void> {
  let awards: Award[]
  if (system === 'psp' && pspProfileAccess) {
    awards = (await pspProfileAccess(change))?.awards ?? []
    notify()
  } else {
    awards = await applyProfileChange(system, change)
  }
  if (awards.length) window.dispatchEvent(new CustomEvent('player-awards', { detail: awards }))
}

export async function accessPspProfile(request: ProfileRequest): Promise<Profile | undefined> {
  if (request.operation === 'list') return readLocalProfile('psp')
  const awards = await applyProfileChange('psp', request)
  if (awards.length) return { playHistory: [], favorites: [], awards }
}

type Action =
  | { system: GameSystem; change: ProfileChange }
  | { edit: GameKey & { rating: number; status: string; note: string } }
  | { swap: string; slot: number }
  | { clear: true }
const tables = ['playHistory', 'favorites', 'daily', 'sessions', 'progress']
async function getProgress(tx: IDBTransaction): Promise<Progress> {
  return (await requestResult(tx.objectStore('progress').get('local'))) ?? emptyProgress()
}

async function recordTime(
  tx: IDBTransaction,
  entry: HistoryEntry,
  change: Extract<ProfileChange, { operation: 'play' }>,
  state: Progress,
) {
  const { system, gameId } = entry
  const { at, elapsed, sessionId: id } = change
  // Older clients can send elapsed time without a session identifier.
  if (id) {
    const store = tx.objectStore('sessions')
    const existing: Session | undefined = await requestResult(store.get(id))
    const launch = existing ? 0 : 1
    if (launch && entry.lastPlayedAt && dayKey(at) >= shift(dayKey(entry.lastPlayedAt), 30)) state.reunion = true
    if (!entry.lastPlayedAt) entry.first = at - elapsed
    entry.launches = (entry.launches ?? 0) + launch
    store.put({
      id,
      system,
      gameId,
      start: existing?.start ?? at - elapsed,
      end: at,
      ms: (existing?.ms ?? 0) + elapsed,
    } satisfies Session)
    const daily = tx.objectStore('daily')
    let starts = launch
    for (const { day, hour, ms, end } of slices(at, elapsed)) {
      const row: Activity = (await requestResult(daily.get([day, system, gameId]))) ?? {
        day,
        system,
        gameId,
        ms: 0,
        launches: 0,
        last: 0,
        hours: Array(24).fill(0),
      }
      row.ms += ms
      row.hours[hour] += ms
      row.launches += starts
      starts = 0
      row.last = Math.max(row.last, end)
      daily.put(row)
      if (ms && !state.days.includes(day)) state.days.push(day)
    }
  }
  delete entry.hidden
  entry.totalPlayTimeMs += elapsed
  entry.lastPlayedAt = Math.max(entry.lastPlayedAt, at)
}

async function applyAction(tx: IDBTransaction, state: Progress, action: Action) {
  const history = tx.objectStore('playHistory')
  if ('clear' in action) {
    for (const name of ['daily', 'sessions', 'progress']) tx.objectStore(name).clear()
    for (const e of await requestResult<HistoryEntry[]>(history.getAll())) {
      history.put({
        system: e.system,
        gameId: e.gameId,
        game: e.game,
        hidden: e.hidden,
        lastPlayedAt: 0,
        totalPlayTimeMs: 0,
      })
    }
    return
  }
  if ('swap' in action) return
  const { system, gameId } = 'edit' in action ? action.edit : { system: action.system, gameId: action.change.gameId }
  const key = [system, gameId]
  const entry: HistoryEntry = (await requestResult(history.get(key))) ?? {
    system,
    gameId,
    lastPlayedAt: 0,
    totalPlayTimeMs: 0,
  }
  if ('edit' in action) Object.assign(entry, action.edit)
  else {
    const change = action.change
    switch (change.operation) {
      case 'play':
        await recordTime(tx, entry, change, state)
        break
      case 'hide':
        entry.hidden = true
        break
      case 'toggleFavorite': {
        const favorites = tx.objectStore('favorites')
        if (await requestResult(favorites.getKey(key))) favorites.delete(key)
        else favorites.put({ system, gameId, game: change.game })
        entry.game = change.game
        break
      }
      case 'remember':
        entry.game = change.game
    }
  }
  history.put(entry)
}

async function evaluateRewards(tx: IDBTransaction, state: Progress, action?: Action) {
  const awards: Award[] = []
  const play = action && 'change' in action && action.change.operation === 'play' ? action.change : undefined
  const at = play?.at ?? Date.now()
  const today = dayKey(at)
  const [history, count, rows] = await Promise.all([
    requestResult<HistoryEntry[]>(tx.objectStore('playHistory').getAll()),
    requestResult(tx.objectStore('favorites').count()),
    requestResult<Activity[]>(tx.objectStore('daily').getAll(IDBKeyRange.lowerBound([shift(today, -32)]))),
  ])
  function grant(award: Award) {
    if (state.awards[award.id]) return
    state.awards[award.id] = award
    awards.push(award)
  }
  for (const key of Object.keys(state.choices)) {
    if (key.slice(2) < shift(today, -32)) delete state.choices[key]
  }
  const dates = play ? [...new Set([...slices(at, play.elapsed).map((s) => s.day), today])] : [today]
  for (const date of dates) {
    if (action && 'swap' in action) {
      const group = challenges(date, rows, state, history).find((g) => g.key === action.swap)
      const slot = action.slot
      if (group && group.tasks[slot] && !group.tasks[slot].done) {
        let index = group.choices[slot]
        do {
          index = (index + 1) % group.size
        } while (group.choices.includes(index))
        group.choices[slot] = index
        state.choices[group.key] = group.choices
      }
    }
    for (const group of challenges(date, rows, state, history)) {
      state.choices[group.key] ??= group.choices
      for (const { id, name, value, goal, xp } of group.tasks) {
        if (value >= goal)
          grant({
            id,
            name,
            xp,
            period: group.period,
            at: date === today ? at : new Date(date + 'T23:59:59').getTime(),
          })
      }
    }
  }
  const game =
    play && action && 'change' in action ? identity({ system: action.system, gameId: play.gameId }) : undefined
  for (const { id, name, xp, value, goal } of achievements(history, count, state)) {
    if (value >= goal) grant({ id, name, xp, at, game })
  }
  tx.objectStore('progress').put(state, 'local')
  return awards
}

export async function updateStats(action?: Action) {
  const db = await openProfile()
  const tx = db.transaction(tables, 'readwrite')
  const done = transactionDone(tx)
  try {
    const state = await getProgress(tx)
    if (action) await applyAction(tx, state, action)
    const skip =
      action && ('clear' in action || ('change' in action && ['hide', 'remember'].includes(action.change.operation)))
    const awards = skip ? [] : await evaluateRewards(tx, state, action)
    await done
    if (action && !('change' in action)) {
      notify()
      channel?.postMessage(null)
    }
    return { awards }
  } catch (error) {
    try {
      tx.abort()
    } catch {
      /* already closed */
    }
    await done.catch(() => {})
    throw error
  }
}

export async function readStats() {
  const db = await openProfile()
  const tx = db.transaction(tables)
  const [history, count, rows, sessions, state] = await Promise.all([
    requestResult<HistoryEntry[]>(tx.objectStore('playHistory').getAll()),
    requestResult(tx.objectStore('favorites').count()),
    requestResult<Activity[]>(tx.objectStore('daily').getAll()),
    requestResult<Session[]>(tx.objectStore('sessions').getAll()),
    getProgress(tx),
  ])
  return { history, count, rows, sessions, state }
}
