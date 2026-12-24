<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import DOMPurify from 'dompurify'
import { marked } from 'marked'
import changelog from '../../../CHANGELOG.md?raw'
import { releaseNotesForVersion } from './releaseNotes'
import './updater/updateDialog.css'

const props = defineProps<{ enabled: boolean; version: string }>()
const emit = defineEmits<{ modalChange: [visible: boolean] }>()
const storageKey = 'game-emulator.version'
const dismissed = ref(false)
const manual = ref(false)
const ready = ref(false)
const dialog = ref<HTMLDialogElement>()
const notes = computed(() => releaseNotesForVersion(changelog, props.version))
const html = computed(() => DOMPurify.sanitize(marked.parse(notes.value, { async: false })))
const visible = computed(() => ready.value && (manual.value || (props.enabled && !dismissed.value && Boolean(notes.value))))
let disposed = false

function readDisplayRecord() {
  try {
    dismissed.value = localStorage.getItem(storageKey) === props.version
  } catch (error) {
    dismissed.value = false
    console.warn('[updater] 无法读取版本内容展示记录', error)
  }
}
onMounted(() => {
  readDisplayRecord()
  ready.value = true
})
watch(() => props.version, readDisplayRecord)

watch(visible, async value => {
  emit('modalChange', value)
  await nextTick()
  if (disposed) return
  if (value && !dialog.value?.open) dialog.value?.showModal()
  else if (!value) dialog.value?.close()
})

function dismiss() {
  manual.value = false
  dismissed.value = true
  try {
    localStorage.setItem(storageKey, props.version)
  } catch (error) {
    console.warn('[updater] 无法保存版本内容展示记录', error)
  }
}

defineExpose({
  open: () => { manual.value = true },
  handleBack: () => {
    if (!visible.value) return false
    dismiss()
    return true
  },
})
onBeforeUnmount(() => {
  disposed = true
  dialog.value?.close()
})
</script>

<template>
  <Teleport to="body">
    <dialog ref="dialog" class="update-dialog current-release" aria-labelledby="current-release-title" @cancel.prevent="dismiss" @keydown.stop>
      <h2 id="current-release-title" class="update-dialog-title">本版本更新内容 <span class="update-dialog-version">v{{ version }}</span></h2>
      <div v-if="notes" class="update-dialog-notes release-notes" v-html="html" />
      <p v-else>此版本暂无更新说明。</p>
      <div class="update-dialog-actions"><button type="button" class="primary" autofocus @click="dismiss">知道了</button></div>
    </dialog>
  </Teleport>
</template>

<style scoped>
.current-release { width: min(560px, calc(100vw - 32px)); }
.release-notes { max-height: 55dvh; }
</style>
