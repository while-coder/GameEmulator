import { sessionMs, sessionAwards, usePlayerAwards } from './playerAwards'
import { computed, onBeforeUnmount, onMounted, ref, watch, type Ref } from 'vue'
import { createPlaySession, type GameSystem, type PlayHistory } from '../shared/playHistory'
import { changeProfile } from '../shared/profileStorage'
import { useProfile, waitForProfile } from './useProfile'

export function usePlayHistory(system: GameSystem) {
  const profile = useProfile(system)
  const history = computed<PlayHistory>(() => Object.fromEntries(profile.value.playHistory.map(entry => [
    entry.gameId, entry.hidden ? null : entry.lastPlayedAt > 0 ? entry : undefined,
  ])))
  async function remove(gameId: string) {
    await changeProfile(system, { operation: 'hide', gameId })
    await waitForProfile()
  }
  return { history, remove }
}

export function usePlaySession(system: GameSystem, gameKey: Ref<string | null>, playing: Ref<boolean>) {
  let pending: Promise<void> = Promise.resolve()
  usePlayerAwards(true)
  let id = ''
  const session = createPlaySession((gameId, at, elapsed) => {
    if (!elapsed) {
      id = at + '-' + Math.random().toString(36).slice(2)
      sessionMs.value = 0
      sessionAwards.value = []
    }
    sessionMs.value += elapsed
    const sessionId = id
    pending = pending.then(() => changeProfile(system, { operation: 'play', gameId, at, elapsed, sessionId }))
      .catch(error => { console.warn('无法保存游玩记录', error) })
  })
  const visible = ref(typeof document !== 'undefined' && !document.hidden)
  let trackedKey: string | null = null
  let closed = false
  function sync() {
    if (closed) return
    if (gameKey.value !== trackedKey) {
      trackedKey = gameKey.value
      if (trackedKey) session.start(trackedKey)
      else session.stop()
    }
    session.setRunning(playing.value && visible.value)
  }
  watch([gameKey, playing, visible], sync, { immediate: true, flush: 'sync' })
  const visibilityChange = () => { visible.value = !document.hidden }
  const pageHide = () => { closed = true; session.stop() }
  const pageShow = () => { if (!closed) return; closed = false; trackedKey = null; sync() }
  let interval: ReturnType<typeof setInterval> | undefined
  onMounted(() => {
    document.addEventListener('visibilitychange', visibilityChange)
    window.addEventListener('pagehide', pageHide)
    window.addEventListener('pageshow', pageShow)
    interval = setInterval(() => session.flush(), 15_000)
  })
  onBeforeUnmount(() => {
    closed = true
    session.stop()
    clearInterval(interval)
    document.removeEventListener('visibilitychange', visibilityChange)
    window.removeEventListener('pagehide', pageHide)
    window.removeEventListener('pageshow', pageShow)
  })
  return async function flushPlayHistory() {
    session.setRunning(false)
    await pending
  }
}
