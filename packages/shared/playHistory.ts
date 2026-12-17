export type GameSystem = 'nes' | 'arcade' | 'gba' | 'sfc' | 'psp' | 'ps1'
export type PlayRecord = { lastPlayedAt: number; totalPlayTimeMs: number }
// A null entry keeps a removed game out of My Games until its next play.
export type PlayHistory = Record<string, PlayRecord | null | undefined>
const prefix = (system: GameSystem) => `game-emulator:play-history:${system}:`
const removedRecord = 'null'

function parseRecord(value: string | null): PlayRecord | undefined {
  try {
    const record = JSON.parse(value ?? 'null')
    if (record && Number.isFinite(record.lastPlayedAt) && record.lastPlayedAt > 0 && Number.isFinite(record.totalPlayTimeMs) && record.totalPlayTimeMs >= 0) return record
  } catch { /* Ignore an invalid history entry without affecting the game library. */ }
}
export function loadPlayHistory(storage: Storage | undefined, system: GameSystem): PlayHistory {
  const history: PlayHistory = {}
  if (!storage) return history
  try {
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i)
      if (!key?.startsWith(prefix(system))) continue
      const value = storage.getItem(key)
      const record = value === removedRecord ? null : parseRecord(value)
      if (record !== undefined) history[key.slice(prefix(system).length)] = record
    }
  } catch { /* Storage may be unavailable in private or restricted contexts. */ }
  return history
}
export function removePlayRecord(storage: Storage, system: GameSystem, key: string): void {
  storage.setItem(prefix(system) + key, removedRecord)
}

export function recordPlay(storage: Storage | undefined, system: GameSystem, key: string, lastPlayedAt: number, elapsedMs: number, fallback?: PlayRecord | null): PlayRecord {
  let previous = fallback
  try {
    const value = storage?.getItem(prefix(system) + key) ?? null
    previous = value === removedRecord ? undefined : parseRecord(value) ?? previous
  } catch { /* Retain the in-memory record. */ }
  const record = {
    lastPlayedAt: Math.max(previous?.lastPlayedAt ?? 0, lastPlayedAt),
    totalPlayTimeMs: (previous?.totalPlayTimeMs ?? 0) + Math.max(0, elapsedMs),
  }
  try { storage?.setItem(prefix(system) + key, JSON.stringify(record)) } catch { /* Keep gameplay available when storage is full. */ }
  return record
}
/** Clock reads are monotonic; only successful launches are passed to start(). */
export function createPlaySession(write: (key: string, at: number, elapsedMs: number) => void, clock = () => performance.now(), wallClock = () => Date.now()) {
  let key: string | null = null
  let runningSince: number | null = null
  function flush() {
    if (!key || runningSince === null) return
    const now = clock(), elapsed = Math.max(0, now - runningSince)
    runningSince = now
    if (elapsed > 0) write(key, wallClock(), elapsed)
  }
  function stop() { flush(); key = null; runningSince = null }
  return {
    start(nextKey: string) { stop(); key = nextKey; write(nextKey, wallClock(), 0) },
    setRunning(running: boolean) {
      if (!key) return
      if (running && runningSince === null) runningSince = clock()
      else if (!running && runningSince !== null) { flush(); runningSince = null }
    },
    flush,
    stop,
  }
}
