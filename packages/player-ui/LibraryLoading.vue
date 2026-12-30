<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { useRemoteNav } from './useRemoteNav'

const props = defineProps<{
  name: string
  action: 'play' | 'download'
  message?: string
  progress?: { received: number; total: number | null; label?: string } | null
  backgroundable?: boolean
  cancelling: boolean
}>()
const emit = defineEmits<{ cancel: []; background: [] }>()
const dialog = ref<HTMLDialogElement | null>(null)
const previousFocus = document.activeElement
const ratio = computed(() => props.progress?.total && props.progress.total > 0
  ? Math.min(1, props.progress.received / props.progress.total) : null)
const title = computed(() => props.cancelling ? '正在取消…' : props.message || (props.action === 'download' ? '正在下载游戏…' : '正在准备游戏…'))
function cancel() { if (!props.cancelling) emit('cancel') }
onMounted(() => dialog.value?.showModal())
onBeforeUnmount(() => {
  dialog.value?.close()
  void nextTick(() => {
    if (document.activeElement === document.body && previousFocus instanceof HTMLElement && previousFocus.isConnected) {
      previousFocus.focus({ preventScroll: true })
    }
  })
})
useRemoteNav({ container: dialog, active: computed(() => true), autoFocus: true, priority: 40, onBack: cancel })
</script>

<template>
  <Teleport to="body">
    <dialog ref="dialog" class="library-loading" aria-label="游戏加载" aria-describedby="library-loading-title" @cancel.prevent="cancel">
      <div class="loading-content">
        <span class="loading-spinner" aria-hidden="true"></span>
        <h2 id="library-loading-title" role="status">{{ title }}</h2>
        <p class="loading-game">{{ name }}</p>
        <div class="loading-progress">
          <progress :value="ratio ?? undefined" :max="1" aria-label="下载进度"></progress>
          <p v-if="progress" class="loading-detail">
            <span v-if="progress.label">{{ progress.label }} · </span>
            {{ ratio === null ? `${(progress.received / 1024 / 1024).toFixed(1)} MB` : `${Math.floor(ratio * 100)}%` }}
          </p>
        </div>
        <div class="loading-actions" data-nav-row>
          <button type="button" autofocus :aria-disabled="cancelling" @click="cancel">{{ cancelling ? '正在取消…' : '取消' }}</button>
          <button v-if="backgroundable" type="button" class="background-download" :disabled="cancelling"
            @click="emit('background')">后台下载</button>
        </div>
        <p v-if="backgroundable" class="loading-hint">转到后台后，下载完成不会自动启动游戏。</p>
      </div>
    </dialog>
  </Teleport>
</template>

<style scoped>
.library-loading { box-sizing: border-box; position: fixed; inset: 0; width: 100%; height: 100%; max-width: none; max-height: none; margin: 0; padding: max(24px, env(safe-area-inset-top)) max(24px, env(safe-area-inset-right)) max(24px, env(safe-area-inset-bottom)) max(24px, env(safe-area-inset-left)); border: 0; background: transparent; color: var(--retro-ink); color-scheme: light; }
.library-loading[open] { display: grid; place-items: center; }
.library-loading::backdrop { background: rgb(9 12 18 / .48); -webkit-backdrop-filter: blur(3px); backdrop-filter: blur(3px); }
.loading-content { box-sizing: border-box; width: min(100%, 360px); padding: 28px; border: 1px solid var(--retro-border); border-radius: 16px; background: var(--retro-panel); box-shadow: 0 16px 56px rgb(0 0 0 / .3), inset 0 1px 0 rgb(255 255 255 / .04); text-align: center; }
.loading-spinner { display: inline-block; width: 28px; height: 28px; border: 2px solid var(--retro-border); border-top-color: var(--retro-red); border-radius: 50%; animation: loading-spin 1s linear infinite; }
h2 { margin: 16px 0 8px; font-size: 18px; font-weight: 600; }
.loading-game { margin: 0; color: var(--retro-muted); font-size: 14px; line-height: 1.5; overflow-wrap: anywhere; }
.loading-progress { margin: 22px 0; }
progress { display: block; width: 100%; height: 10px; accent-color: var(--retro-red); }
.loading-detail { min-height: 1.5em; margin: 10px 0 0; font-size: 13px; color: var(--retro-muted); overflow-wrap: anywhere; font-variant-numeric: tabular-nums; }
.loading-actions { display: flex; justify-content: center; flex-wrap: wrap; gap: 10px; }
.background-download { color: var(--retro-red); border-color: var(--retro-border); padding-inline: 15px; }
.loading-hint { color: var(--retro-muted); font-size: 12px; line-height: 1.5; margin: 12px 0 0; }
button { min-width: 104px; min-height: 44px; padding: 10px 24px; border: 1px solid var(--retro-border); border-radius: 8px; background: var(--retro-key); color: var(--retro-ink); font: inherit; font-size: 14px; cursor: pointer; }
button:hover:not([aria-disabled="true"]) { background: var(--retro-hover); border-color: var(--retro-border); }
button:focus-visible { outline: 3px solid var(--retro-red); outline-offset: 4px; }
button[aria-disabled="true"] { opacity: .6; cursor: wait; }
@keyframes loading-spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .loading-spinner { animation: none; } }
@media (orientation: landscape) and (max-height: 420px) { .loading-content { padding: 18px 24px; } h2 { margin-top: 10px; } .loading-progress { margin-block: 14px; } .loading-spinner { width: 24px; height: 24px; } }
</style>
