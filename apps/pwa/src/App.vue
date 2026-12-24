<script setup lang="ts">
import { GameLobby, openPlayerPage, type UpdateService } from '@game-emulator/shell'

const initialWorker = navigator.serviceWorker?.controller
const updateService: UpdateService = {
  async check() {
    if (import.meta.env.DEV) return '调试模式使用本地代码，正式版由浏览器更新。'
    const registration = await navigator.serviceWorker?.getRegistration()
    if (!registration?.active) return '网页更新服务尚未就绪，请刷新后重试。'
    const previous = initialWorker ?? registration.active
    if (previous === registration.active) await registration.update()
    const worker = registration.installing ?? registration.waiting ?? registration.active
    if (!worker || worker === previous) return null
    if (worker.state !== 'activated') await waitForActivation(worker)
    return { kind: 'browser', reload: () => location.reload() }
  },
}

function waitForActivation(worker: ServiceWorker) {
  return new Promise<void>((resolve, reject) => {
    function finish() {
      clearTimeout(timer)
      worker.removeEventListener('statechange', onChange)
      if (worker.state === 'activated') resolve()
      else reject(new Error('浏览器未能完成更新，请稍后重试。'))
    }
    function onChange() {
      if (worker.state === 'activated' || worker.state === 'redundant') finish()
    }
    const timer = window.setTimeout(finish, 60000)
    worker.addEventListener('statechange', onChange)
    onChange()
  })
}
</script>
<template>
  <GameLobby :launch="openPlayerPage" :update-service="updateService" show-release-notes-on-start />
</template>
