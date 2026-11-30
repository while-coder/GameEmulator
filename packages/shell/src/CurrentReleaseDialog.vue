<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import DOMPurify from 'dompurify'
import { marked } from 'marked'
import changelog from '../../../CHANGELOG.md?raw'
import { releaseNotesForVersion } from './releaseNotes'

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
    <dialog ref="dialog" class="current-release" aria-labelledby="current-release-title" @cancel.prevent="dismiss" @keydown.stop>
      <h2 id="current-release-title">本版本更新内容 <span>v{{ version }}</span></h2>
      <div v-if="notes" class="release-notes" v-html="html" />
      <p v-else>此版本暂无更新说明。</p>
      <div class="actions"><button type="button" autofocus @click="dismiss">知道了</button></div>
    </dialog>
  </Teleport>
</template>

<style scoped>
.current-release {
  --player-focus-shadow: inset 0 0 0 2px #50371d;
  box-sizing: border-box;
  width: min(560px, calc(100vw - 32px));
  max-height: calc(100dvh - 32px);
  padding: clamp(16px, 4vw, 24px);
  overflow: auto;
  border: 1px solid #4f435b;
  border-radius: 16px;
  background: #221f29;
  color: #f4eff8;
  box-shadow: 0 16px 48px #100d1699;
}
.current-release::backdrop { background: rgb(0 0 0 / .65); }
h2 { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; margin: 0 0 16px; font-size: 21px; }
h2 span { padding: 3px 8px; border-radius: 6px; background: #3d3026; color: #f5c77f; font-size: .62em; white-space: nowrap; }
.release-notes { max-height: 55dvh; padding: 14px 16px; overflow: auto; overscroll-behavior: contain; overflow-wrap: anywhere; border: 1px solid #383240; border-radius: 10px; background: #19171f; color: #ddd4e4; font-size: 14px; line-height: 1.7; }
.release-notes :deep(h3) { margin: 16px 0 8px; color: #f4eff8; font-size: 15px; }
.release-notes :deep(> :first-child) { margin-top: 0; }
.release-notes :deep(> :last-child) { margin-bottom: 0; }
.release-notes :deep(ul) { padding-left: 20px; }
.release-notes :deep(li + li) { margin-top: 6px; }
.release-notes :deep(a) { color: #f5c77f; }
.release-notes :deep(img) { max-width: 100%; }
.actions { display: flex; justify-content: flex-end; margin-top: 20px; }
button { min-height: 44px; padding: 10px 20px; border: 1px solid #e3b56c; border-radius: 8px; background: #f5c77f; color: #2e2012; font: inherit; font-weight: 650; cursor: pointer; }
button:hover { background: #ffd79a; }
button:focus-visible { outline: 2px solid #f5c77f; outline-offset: 2px; }
</style>
