<script setup lang="ts">
import { getCurrentWindow } from '@tauri-apps/api/window'
import { PlayerShell, reloadNesSettings } from '@game-emulator/nes'
import { ArcadeView, reloadArcadeSettings } from '@game-emulator/arcade'
import { ConsoleView } from '@game-emulator/console'
import type { EmulatorId, PlayerEntry } from '@game-emulator/shell'
import { provideDesktopFullscreen } from './useDesktopFullscreen'

const props = defineProps<{ platform: EmulatorId }>()
const emit = defineEmits<{ close: [] }>()
const entry: PlayerEntry = { kind: 'settings' }

provideDesktopFullscreen()
if (props.platform === 'nes') reloadNesSettings()
if (props.platform === 'arcade') reloadArcadeSettings()

function close() {
  emit('close')
  if (props.platform === 'nes') {
    const window = getCurrentWindow()
    void window.isFullscreen().then(value => {
      if (value) return window.setFullscreen(false)
    }).catch(console.warn)
  }
}
</script>

<template>
  <div class="platform-settings-host">
    <PlayerShell v-if="platform === 'nes'" :entry="entry" :on-exit="close" />
    <ArcadeView v-else-if="platform === 'arcade'" :entry="entry" :on-leave="close" />
    <ConsoleView v-else :system="platform" :entry="entry" :on-leave="close" />
  </div>
</template>

<style scoped>
.platform-settings-host { position: fixed; inset: 0; }
.platform-settings-host :deep(.console-player:not(.game-playing)),
.platform-settings-host :deep(.arcade-app:not(.game-playing)) { background: transparent; }
.platform-settings-host :deep(.app.game-playing) { background: #1a1a1a; }
</style>
