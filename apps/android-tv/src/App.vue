<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { findPublishedUpdate, GameLobby, openPlayerPage, type UpdateNotice } from '@game-emulator/shell'
import { exitAndroidApp, httpNativeTransport } from '@game-emulator/android-native/transport'
import BackConfirmDialog from '../../../packages/player-ui/BackConfirmDialog.vue'

const lobby = ref<InstanceType<typeof GameLobby> | null>(null)
const exitConfirm = ref(false)
const exiting = ref(false)
const error = ref('')
const active = computed(() => !exitConfirm.value && !exiting.value)
const host = window as Window & { __handleAndroidBack?: () => string }

async function nativeUpdate(step: 'download' | 'install', version: string) {
  const response = await fetch(`/native/app/update/${step}`, {
    method: 'POST',
    headers: { 'X-GameEmulator-TV': '1' },
    body: version,
    signal: AbortSignal.timeout(step === 'download' ? 30 * 60_000 : 15_000),
  })
  const result = await response.json().catch(() => null) as { installerStarted?: boolean; error?: string } | null
  if (!response.ok || !result || (step === 'install' && typeof result.installerStarted !== 'boolean')) {
    throw new Error(result?.error || '原生更新服务不可用')
  }
  return result
}

async function installUpdate(version: string): Promise<UpdateNotice> {
  const result = await nativeUpdate('install', version)
  return {
    message: result.installerStarted
      ? '已打开系统安装器，请确认安装。'
      : '安装包已下载。允许安装未知应用后，返回并选择「安装更新」。',
    action: { label: '安装更新', pendingLabel: '正在打开安装器…', run: () => installUpdate(version) },
  }
}

async function checkForUpdate(current: string): Promise<string | UpdateNotice> {
  const release = await findPublishedUpdate(current, 'android-tv')
  if (typeof release === 'string') return release
  const { version, size } = release
  const packageSize = size ? `，安装包 ${(size / 1024 / 1024).toFixed(0)} MiB` : ''
  return {
    message: `发现新版本 ${version}${packageSize}。`,
    action: {
      label: '下载并安装',
      pendingLabel: '正在下载安装包…',
      async run() {
        await nativeUpdate('download', version)
        return installUpdate(version)
      },
    },
  }
}

function handleBack(): 'handled' {
  if (exitConfirm.value) exitConfirm.value = false
  else if (!exiting.value && !lobby.value?.handleBack()) { error.value = ''; exitConfirm.value = true }
  return 'handled'
}

async function confirmExit() {
  if (exiting.value) return
  exiting.value = true
  try { await exitAndroidApp(httpNativeTransport) }
  catch (reason) { error.value = `退出失败：${reason instanceof Error ? reason.message : reason}` }
  finally { exiting.value = false }
}

onMounted(() => { host.__handleAndroidBack = handleBack })
onBeforeUnmount(() => { delete host.__handleAndroidBack })
</script>

<template>
  <GameLobby ref="lobby" native-saves :active="active" :launch="openPlayerPage"
    :check-for-update="checkForUpdate" @unhandled-back="handleBack">
    <template #footer><p v-if="error" role="alert">{{ error }}</p></template>
  </GameLobby>
  <BackConfirmDialog v-model:show="exitConfirm" action="exit" @confirm="confirmExit" />
</template>
