<script setup lang="ts">
import { GameLobby, openPlayerPage } from '@game-emulator/shell'

async function checkForUpdate(): Promise<string> {
  if (import.meta.env.DEV) return '调试模式使用本地代码，正式版由浏览器更新。'
  const registration = await navigator.serviceWorker?.getRegistration()
  if (!registration?.active) return '网页更新服务尚未就绪，请刷新后重试。'
  const activeWorker = registration.active
  await registration.update()
  return registration.installing || registration.waiting || registration.active !== activeWorker
    ? '发现新版。浏览器更新完成后，重新打开应用即可使用。'
    : '当前已是最新版本。'
}
</script>
<template>
  <GameLobby :launch="openPlayerPage" :check-for-update="checkForUpdate" show-release-notes-on-start />
</template>
