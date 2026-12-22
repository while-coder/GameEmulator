export type GameSystem = 'nes' | 'arcade' | 'gba' | 'sfc' | 'psp' | 'ps1'
export type PlayRecord = { lastPlayedAt: number; totalPlayTimeMs: number }
// A null entry keeps a removed game out of My Games until its next play.
export type PlayHistory = Record<string, PlayRecord | null | undefined>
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
