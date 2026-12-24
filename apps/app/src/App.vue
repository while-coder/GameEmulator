<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { getVersion } from '@tauri-apps/api/app'
import { invoke } from '@tauri-apps/api/core'
import { listen, type UnlistenFn } from '@tauri-apps/api/event'
import { exit } from '@tauri-apps/plugin-process'
import { createWebViewTransport, exitAndroidApp } from '@game-emulator/android-native/transport'
import { isAndroid } from '@game-emulator/nes'
import { appLocale, GameLobby, openPlayerPage, type EmulatorId, type PlayerEntry } from '@game-emulator/shell'
import BackConfirmDialog from '../../../packages/player-ui/BackConfirmDialog.vue'
import PlatformSettings from './PlatformSettings.vue'
import { updateService } from './features/updater/updateService'

const native = '__TAURI_INTERNALS__' in window
const nativeSaves = __TAURI_ANDROID__ || (native && isAndroid)
const lobby = ref<InstanceType<typeof GameLobby> | null>(null)
const active = ref(true)
const settingsPlatform = ref<EmulatorId>()
const updateModal = ref(false)
const currentVersion = ref<string>()
const exitConfirm = ref(false)
const exitError = ref('')
const lobbyActive = computed(() => active.value && !settingsPlatform.value && !updateModal.value && !exitConfirm.value)
const androidTransport = createWebViewTransport()
function handleBack(): 'handled' {
  if (exitConfirm.value) exitConfirm.value = false
  else if (lobby.value?.handleBack()) return 'handled'
  else if (active.value && !updateModal.value) {
    exitError.value = ''
    exitConfirm.value = true
  }
  return 'handled'
}
function onKey(event: KeyboardEvent) {
  if (!native || !__TAURI_DESKTOP__ || !active.value || settingsPlatform.value || updateModal.value || exitConfirm.value || event.defaultPrevented) return
  if (event.key !== 'Escape' || event.repeat) return
  event.preventDefault()
  handleBack()
}
async function confirmExit() {
  try {
    if (__TAURI_ANDROID__) await exitAndroidApp(androidTransport)
    else if (__TAURI_DESKTOP__) await exit(0)
  }
  catch (error) { exitError.value = `退出失败：${error instanceof Error ? error.message : String(error)}` }
}
let unlisten: UnlistenFn | undefined
let unlistenMenu: UnlistenFn | undefined
let disposed = false
if (native && __TAURI_NATIVE_MENU__) {
  const menuReady = ref(false)
  const canUseLobbyMenu = computed(() => lobbyActive.value && !!lobby.value?.canUseDesktopMenu)
  watch([menuReady, canUseLobbyMenu], ([ready, enabled]) => {
    if (ready) void invoke('set_lobby_menu_enabled', { enabled }).catch(error => console.warn('无法更新系统菜单', error))
  })
  onMounted(async () => {
    try {
      const off = await listen<string>('desktop-menu-action', ({ payload }) => {
        if (canUseLobbyMenu.value) lobby.value?.handleDesktopMenu(payload)
      })
      if (disposed) { off(); return }
      unlistenMenu = off
      await invoke('install_desktop_menu', { locale: appLocale.value })
      if (!disposed) menuReady.value = true
    } catch (error) {
      console.warn('无法安装系统菜单', error)
    }
  })
}
async function launch(id: EmulatorId, entry?: PlayerEntry) {
  if (native && __TAURI_DESKTOP__) {
    if (!entry) throw new Error('缺少模拟器启动参数')
    if (entry.kind === 'settings') {
      settingsPlatform.value = id
      return
    }
    active.value = false
    let timer: ReturnType<typeof setTimeout> | undefined
    let readyOff: UnlistenFn | undefined
    try {
      let signalReady!: () => void
      const ready = new Promise<void>((resolve, reject) => {
        signalReady = resolve
        timer = setTimeout(() => reject(new Error('模拟器页面加载超时，请重试')), 20000)
      })
      // Attach before creating the child: a cached page may become ready immediately.
      readyOff = await listen('emulator-ready', signalReady)
      // An older native process can ignore a new argument to its old command.
      await Promise.all([invoke('open_emulator_with_entry', { id, entry }), ready])
    } catch (err) {
      await invoke('close_emulator').catch(console.error)
      active.value = true
      if (String(err).includes('Command open_emulator_with_entry not found')) {
        throw new Error('桌面程序仍在运行旧版本，请退出并重新启动调试')
      }
      throw err
    } finally {
      clearTimeout(timer)
      readyOff?.()
    }
  } else {
    openPlayerPage(id, entry)
  }
}
function closePlatformSettings() {
  settingsPlatform.value = undefined
  void lobby.value?.resume()
}
onMounted(async () => {
  window.addEventListener('keydown', onKey)
  if (!__TAURI_DESKTOP__) {
    ;(window as Window & { __handleAndroidBack?: () => string }).__handleAndroidBack = handleBack
  }
  if (native) {
    void getVersion().then(version => { currentVersion.value = version }).catch(error => console.warn('[updater] 无法读取应用版本', error))
    const off = await listen('emulator-closed', () => {
      active.value = true
      void lobby.value?.resume()
    })
    if (disposed) off()
    else unlisten = off
  }
})
function onUpdateModal(visible: boolean) {
  updateModal.value = visible
  if (visible) exitConfirm.value = false
}
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKey)
  disposed = true
  unlisten?.()
  unlistenMenu?.()
  delete (window as Window & { __handleAndroidBack?: () => string }).__handleAndroidBack
})
</script>

<template>
  <GameLobby ref="lobby" :launch="launch" :native-saves="nativeSaves" :inert="!!settingsPlatform"
    :active="lobbyActive"
    :version="currentVersion" :show-release-notes-on-start="native && !settingsPlatform"
    :update-service="native ? updateService : undefined" @update-modal="onUpdateModal" @unhandled-back="handleBack">
    <template #footer>
      <p v-if="exitError" role="alert">{{ exitError }}</p>
    </template>
  </GameLobby>
  <PlatformSettings v-if="settingsPlatform" :key="settingsPlatform" :platform="settingsPlatform" @close="closePlatformSettings" />
  <BackConfirmDialog v-model:show="exitConfirm" action="exit" @confirm="confirmExit" />
</template>
