<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import DOMPurify from 'dompurify'
import { marked } from 'marked'
import { useRemoteNav } from '../../../player-ui/useRemoteNav'
import { appName } from '../branding'
import type { AppUpdate, UpdateService } from './update'
import './updateDialog.css'

type Status = 'idle' | 'checking' | 'permission' | 'available' | 'downloading' | 'installing' | 'installer' | 'installed' | 'error'
const props = defineProps<{ service: UpdateService }>()
const emit = defineEmits<{ modalChange: [visible: boolean]; autoCheckFinished: [] }>()
const status = ref<Status>('idle')
const update = shallowRef<AppUpdate | null>(null)
const notes = computed(() => DOMPurify.sanitize(marked.parse(update.value?.notes ?? '', { async: false })))
const message = ref('')
const downloaded = ref(0)
const total = ref<number | null>(null)
const dialog = ref<HTMLDialogElement | null>(null)
const visible = computed(() => !['idle', 'checking'].includes(status.value))
const busy = computed(() => ['checking', 'downloading', 'installing'].includes(status.value))
const percent = computed(() => total.value ? Math.min(100, Math.floor(downloaded.value / total.value * 100)) : undefined)
const waitingForPermission = ref(false)
let disposed = false
let launchInstaller: (() => Promise<void>) | undefined

watch(visible, async (value) => {
  emit('modalChange', value)
  await nextTick()
  if (disposed) return
  if (value && !dialog.value?.open) dialog.value?.showModal()
  else if (!value) dialog.value?.close()
})

function releaseUpdate() {
  void update.value?.close?.().catch(error => console.warn('[updater]', error))
  update.value = null
  launchInstaller = undefined
}

async function check() {
  waitingForPermission.value = false
  status.value = 'checking'
  message.value = ''
  try {
    const result = await props.service.check()
    if (disposed) {
      if (result && typeof result !== 'string') await result.close?.()
      return
    }
    if (typeof result === 'string' || !result) {
      status.value = 'idle'
      return result || '当前已是最新版本。'
    }
    update.value = result
    status.value = 'available'
  } catch (error) {
    status.value = 'idle'
    return `检查更新失败：${error instanceof Error ? error.message : String(error)}`
  }
}

async function requestPermission() {
  if (!props.service.permission || waitingForPermission.value) return
  try {
    waitingForPermission.value = true
    await props.service.permission.request()
  } catch (error) {
    if (!waitingForPermission.value) return
    waitingForPermission.value = false
    message.value = String(error)
    status.value = 'error'
  }
}

async function resume() {
  if (!waitingForPermission.value) return
  waitingForPermission.value = false
  await install(false)
}

async function install(openSettings = true) {
  const release = update.value
  if (!release || busy.value) return
  if (release.kind === 'browser') return release.reload()
  if (release.kind !== 'package') return
  status.value = 'installing'
  message.value = ''
  try {
    if (props.service.permission && !await props.service.permission.granted()) {
      status.value = 'permission'
      if (openSettings) await requestPermission()
      return
    }
    if (!launchInstaller) {
      downloaded.value = 0
      total.value = release.size ?? null
      status.value = 'downloading'
      launchInstaller = await release.download(payload => {
        downloaded.value = payload.downloaded
        total.value = payload.total ?? release.size ?? null
      })
    }
    status.value = 'installing'
    await launchInstaller()
    status.value = release.restart ? 'installed' : 'installer'
  } catch (error) {
    message.value = String(error)
    status.value = 'error'
  }
}

async function restart() {
  const release = update.value
  if (release?.kind !== 'package' || !release.restart || busy.value) return
  message.value = ''
  status.value = 'installing'
  try {
    await release.restart()
  } catch (error) {
    message.value = String(error)
    status.value = 'installed'
  }
}

function dismiss() {
  if (busy.value) return
  waitingForPermission.value = false
  releaseUpdate()
  status.value = 'idle'
}
function handleBack() {
  if (!visible.value) return false
  dismiss()
  return true
}
function formatSize(bytes: number) { return `${(bytes / 1024 / 1024).toFixed(1)} MiB` }

const navigation = useRemoteNav({ container: dialog, active: visible, autoFocus: true, priority: 30, onBack: dismiss })
watch(status, () => {
  if (dialog.value?.open) navigation.focusFirst()
}, { flush: 'post' })

let checking: ReturnType<typeof check> | undefined
function checkForUpdate() {
  if (checking) return checking
  if (visible.value) return
  checking = check().finally(() => { checking = undefined })
  return checking
}

onMounted(async () => {
  if (props.service.permission) window.addEventListener('android-update-resume', resume)
  await checkForUpdate()
  emit('autoCheckFinished')
})
onBeforeUnmount(() => {
  disposed = true
  releaseUpdate()
  window.removeEventListener('android-update-resume', resume)
  dialog.value?.close()
})
defineExpose({
  handleBack,
  checkForUpdate,
})
</script>

<template>
  <Teleport to="body">
    <dialog ref="dialog" class="update-dialog app-update" aria-labelledby="app-update-title" @cancel.prevent="dismiss">
      <template v-if="status === 'permission'">
        <h2 id="app-update-title" class="update-dialog-title">允许应用内更新</h2>
        <p>请在系统设置中允许 {{ appName }} 安装未知应用，返回后将继续更新。</p>
        <div class="update-dialog-actions" data-nav-row>
          <button type="button" @click="dismiss">稍后</button>
          <button type="button" class="primary" :disabled="waitingForPermission" @click="requestPermission">前往授权</button>
        </div>
      </template>
      <template v-else-if="status === 'available'">
        <h2 id="app-update-title" class="update-dialog-title">发现新版本 <span v-if="update?.version" class="update-dialog-version">v{{ update?.version }}</span></h2>
        <div v-if="notes" class="update-dialog-notes" v-html="notes" />
        <p v-if="update?.size">安装包 {{ formatSize(update.size) }}</p>
        <p v-if="update?.kind === 'external'">{{ update.instructions }}</p>
        <div class="update-dialog-actions" data-nav-row>
          <button v-if="update?.kind === 'external'" type="button" class="primary" @click="dismiss">知道了</button>
          <template v-else>
            <button type="button" @click="dismiss">稍后</button>
            <button type="button" class="primary" @click="install()">{{ update?.kind === 'browser' ? '刷新更新' : '更新' }}</button>
          </template>
        </div>
      </template>
      <template v-else-if="status === 'downloading'">
        <h2 id="app-update-title" class="update-dialog-title">正在下载更新</h2>
        <progress aria-label="更新下载进度" :value="percent" max="100" />
        <p role="status">{{ formatSize(downloaded) }}<template v-if="total"> / {{ formatSize(total) }}（{{ percent }}%）</template></p>
      </template>
      <template v-else-if="status === 'installing'">
        <h2 id="app-update-title" class="update-dialog-title">正在准备安装</h2>
      </template>
      <template v-else-if="status === 'installed'">
        <h2 id="app-update-title" class="update-dialog-title">更新已安装</h2>
        <p>重启应用后即可使用新版本。</p>
        <p v-if="message" class="update-dialog-error" role="alert">{{ message }}</p>
        <div class="update-dialog-actions" data-nav-row>
          <button type="button" @click="dismiss">稍后</button>
          <button type="button" class="primary" @click="restart">立即重启</button>
        </div>
      </template>
      <template v-else-if="status === 'installer'">
        <h2 id="app-update-title" class="update-dialog-title">安装包已就绪</h2>
        <p>请在系统安装器中确认安装。如果取消了安装，可以再次打开安装器。</p>
        <div class="update-dialog-actions" data-nav-row><button type="button" @click="dismiss">关闭</button><button type="button" class="primary" @click="install()">再次安装</button></div>
      </template>
      <template v-else-if="status === 'error'">
        <h2 id="app-update-title" class="update-dialog-title">更新失败</h2>
        <p class="update-dialog-error" role="alert">{{ message }}</p>
        <div class="update-dialog-actions" data-nav-row><button type="button" @click="dismiss">关闭</button><button type="button" class="primary" @click="install()">重试</button></div>
      </template>
    </dialog>
  </Teleport>
</template>

<style scoped>
p { margin: 12px 0 0; overflow-wrap: anywhere; }
</style>
