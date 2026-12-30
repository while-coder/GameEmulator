import { onBeforeUnmount, ref } from 'vue'
import { iconStyle } from './achievements/icons'
import type { Award } from '../shared/playerStats'

export const sessionMs = ref(0)
export const sessionAwards = ref<Award[]>([])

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
  toast.className = 'achievement-toast'
  function next() {
    toast.remove()
    const award = queue.shift()
    if (!award) {
      timer = undefined
      return
    }
    if (localStorage.getItem('player:sound') === 'on') ping()
    if (localStorage.getItem('player:popups') !== 'off') {
      const icon = document.createElement('span')
      icon.className = 'achievement-icon'
      icon.setAttribute('aria-hidden', 'true')
      if (award.period) icon.textContent = '✦'
      else {
        for (const [key, value] of Object.entries(iconStyle(award.id))) icon.style.setProperty(key, value)
      }
      const title = award.period ? '挑战完成' : '成就解锁'
      toast.replaceChildren(icon, title + '　+' + award.xp + ' EXP\n' + award.name)
      ;(document.fullscreenElement ?? document.body).append(toast)
    }
    timer = window.setTimeout(next, 3000)
  }
  function receive(event: Event) {
    const awards = (event as CustomEvent<Award[]>).detail
    if (inGame) sessionAwards.value.push(...awards)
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
