<script setup lang="ts">
import { onMounted, onUnmounted, ref, watch } from 'vue'

const props = defineProps<{ name: string; screenshot?: string; loadLocalScreenshot: () => Promise<Blob | undefined> }>()
const loaded = ref(false)
const failed = ref(false)
const preview = ref<HTMLElement>()
const nearViewport = ref(false)
const imageSource = ref('')
let observer: IntersectionObserver | undefined

onMounted(() => {
  if (typeof IntersectionObserver !== 'function' || !preview.value) {
    nearViewport.value = true
    return
  }
  observer = new IntersectionObserver(([entry]) => {
    if (!entry?.isIntersecting) return
    nearViewport.value = true
    observer?.disconnect()
  }, { rootMargin: '200px' })
  observer.observe(preview.value)
})
onUnmounted(() => observer?.disconnect())

watch([nearViewport, () => props.loadLocalScreenshot, () => props.screenshot], async ([visible, loadLocal, screenshot], _, onCleanup) => {
  loaded.value = false
  failed.value = false
  imageSource.value = ''
  if (!visible) return

  let cancelled = false
  let objectUrl: string | undefined
  onCleanup(() => {
    cancelled = true
    if (objectUrl) URL.revokeObjectURL(objectUrl)
  })
  const image = await loadLocal().catch(() => undefined)
  if (cancelled) return
  if (image?.size) objectUrl = URL.createObjectURL(image)
  imageSource.value = objectUrl ?? screenshot ?? ''
})

function imageFailed() {
  if (props.screenshot && imageSource.value !== props.screenshot) {
    loaded.value = false
    imageSource.value = props.screenshot
    return
  }
  failed.value = true
}
</script>

<template>
  <div ref="preview" class="game-preview">
    <div v-if="!loaded || failed" class="preview-placeholder" aria-hidden="true">
      <svg viewBox="0 0 80 52" fill="none"><path d="M24 10h32c6 0 10 5 12 12l5 17c2 8-6 12-11 6l-8-8H26l-8 8C13 51 5 47 7 39l5-17c2-7 6-12 12-12Z" stroke="currentColor" stroke-width="3"/><path d="M24 19v15m-7-7h14" stroke="currentColor" stroke-width="3" stroke-linecap="round"/><circle cx="53" cy="23" r="3" fill="currentColor"/><circle cx="61" cy="30" r="3" fill="currentColor"/></svg>
      <span>{{ imageSource && !failed ? '正在加载预览' : '暂无截图' }}</span>
    </div>
    <img v-if="imageSource && !failed" :key="imageSource" :src="imageSource" :alt="`${name} 游戏截图`" :class="{ loaded }" decoding="async" referrerpolicy="no-referrer" @load="loaded = true" @error="imageFailed" />
  </div>
</template>

<style scoped>
.game-preview { position: relative; flex: 0 0 auto; width: 100%; aspect-ratio: 4 / 3; overflow: hidden; background: #14181e; border-radius: 9px; }
.game-preview img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; image-rendering: pixelated; opacity: 0; }
.game-preview img.loaded { opacity: 1; }
.preview-placeholder { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 12px; color: #72839a; background: #202832; }
.preview-placeholder svg { width: 72px; height: 48px; }
.preview-placeholder > span { font-size: 12px; color: #929faf; }
</style>
