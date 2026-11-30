<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { isTauri } from '@tauri-apps/api/core'
import { UpdaterDialog, useTauriUpdater } from '@while-coder/tauri-updater-vue'
import AndroidUpdater from './AndroidUpdater.vue'

const emit = defineEmits<{ modalChange: [visible: boolean]; autoCheckFinished: [] }>()
const native = isTauri()
const desktop = native && __TAURI_DESKTOP__
const android = native && __TAURI_ANDROID__
const androidUpdater = ref<InstanceType<typeof AndroidUpdater> | null>(null)
const androidModal = ref(false)
const updater = desktop ? useTauriUpdater({ isMobileRuntime: () => false, locale: 'zh-CN' }) : null
const updateVisible = computed(() => androidModal.value || Boolean(updater
  && ['available', 'downloading', 'installed', 'error'].includes(updater.updateStatus.value)))
onMounted(async () => {
  if (android) return
  try {
    await updater?.checkForUpdate({ silent: true })
  } finally {
    emit('autoCheckFinished')
  }
})

async function checkForUpdate() {
  if (android) return androidUpdater.value?.checkForUpdate()
  if (!updater) return
  const result = await updater.checkForUpdate()
  if (result === 'latest') return '当前已是最新版本。'
  if (result === 'error' && updater.updateStatus.value === 'idle') return '检查更新失败，请重试。'
}

watch(updateVisible, value => emit('modalChange', value), { immediate: true })
defineExpose({ handleBack: () => androidUpdater.value?.handleBack() ?? false, checkForUpdate })
</script>

<template>
  <UpdaterDialog v-if="desktop" :auto-check="false" locale="zh-CN" />
  <AndroidUpdater v-else-if="android" ref="androidUpdater"
    @modal-change="androidModal = $event" @auto-check-finished="emit('autoCheckFinished')" />
</template>
