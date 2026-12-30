import { onBeforeUnmount, ref } from 'vue'
import type { Award } from '../shared/playerStats'

export const sessionMs = ref(0)
export const sessionAwards = ref<string[]>([])

function ping() {
  try {
    const audio = new AudioContext()
    const oscillator = audio.createOscillator()
    const gain = audio.createGain()
    oscillator.frequency.value = 880
    gain.gain.value = 0.06
    gain.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + 0.18)
    oscillator.connect(gain).connect(audio.destination)
    oscillator.start()
    oscillator.stop(audio.currentTime + 0.2)
    setTimeout(() => void audio.close(), 500)
  } catch {
    /* Some WebViews require a user gesture. */
  }
}

export function usePlayerAwards(inGame = false) {
  const queue: Award[] = []
  let timer: number | undefined
  const toast = document.createElement('div')
  toast.setAttribute('role', 'status')
  toast.style.cssText =
    'position:fixed;top:calc(12px + env(safe-area-inset-top));right:calc(12px + env(safe-area-inset-right));z-index:2147483647;pointer-events:none;white-space:pre-line;border:1px solid #e1ae76;border-radius:12px;padding:12px 20px;background:#261e30f5;color:#ffd69d;font:bold 15px/1.65 system-ui;box-shadow:0 6px 28px #0006'
  function next() {
    toast.remove()
    const award = queue.shift()
    if (!award) {
      timer = undefined
      return
    }
    if (localStorage.getItem('player:sound') === 'on') ping()
    if (localStorage.getItem('player:popups') !== 'off') {
      toast.textContent = '✦ ' + (award.period ? '挑战完成' : '成就解锁') + '　+' + award.xp + ' EXP\n' + award.name
      ;(document.fullscreenElement ?? document.body).append(toast)
    }
    timer = window.setTimeout(next, 3000)
  }
  function receive(event: Event) {
    const awards = (event as CustomEvent<Award[]>).detail
    if (inGame) sessionAwards.value.push(...awards.map((a) => a.name))
    queue.push(...awards)
    if (!timer) next()
  }
  window.addEventListener('player-awards', receive)
  onBeforeUnmount(() => {
    window.removeEventListener('player-awards', receive)
    toast.remove()
    clearTimeout(timer)
  })
}
