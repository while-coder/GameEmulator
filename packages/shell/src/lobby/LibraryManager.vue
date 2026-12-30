<script setup lang="ts">
import { computed, nextTick, ref, onMounted } from 'vue'
import { size } from '../fileSize'
import { createSaveLibrary } from '../../../shared/saveLibrary'
import type { PlatformFilter } from './lobbyPreferences'
import { platforms, type LobbyGame } from './useLobbyLibrary'
import { gameId, type Downloads } from './useDownloads'

const props = defineProps<{ view: 'downloads' | 'storage'; downloads: Downloads; games: LobbyGame[]; support: number; incomplete: boolean }>()
const { tasks, warning, change, clearCompleted } = props.downloads
const groups = computed(() => ['下载中', '等待中', '已暂停', '失败', '已完成']
  .map(status => ({ status, items: tasks.value.filter(task => task.status === status) }))
  .filter(group => group.items.length))
const oldest = ref(false)
const selected = ref(new Set<string>())
const confirm = ref(false)
const cleaning = ref(false)
const message = ref('')
const saveSizes = ref<Record<string, number>>({})
const saveError = ref(false)
const platform = ref<PlatformFilter>('all')
const local = computed(() => props.games.filter(game => game.local))
const rows = computed(() => local.value.filter(game => platform.value === 'all' || game.system === platform.value)
  .sort((a,b) => oldest.value ? a.lastPlayedAt - b.lastPlayedAt : b.bytes - a.bytes))
const usage = computed(() => platforms.map(({ value, label }) => {
  const roms = sum(local.value.filter(game => game.system === value)) + (value === 'arcade' ? props.support : 0)
  const saves = saveSizes.value[value] ?? 0
  return { value, label, saves, roms, total: saves + roms }
}))
const allUsage = computed(() => {
  const roms = usage.value.reduce((n, item) => n + item.roms, 0)
  const saves = usage.value.reduce((n, item) => n + item.saves, 0)
  return { value: 'all' as const, label: '全部', saves, roms, total: saves + roms }
})
const cache = computed(() => rows.value.filter(game => game.cache && game.removeCache))
const marked = computed(() => cache.value.filter(game => selected.value.has(gameId(game))))
const running = computed(() => tasks.value.some(t => t.status === '下载中' || t.status === '等待中'))
function sum(list: LobbyGame[]) { return list.reduce((n, game) => n + game.bytes, 0) }
onMounted(async () => {
  if (props.view !== 'storage') return
  for (const { value } of platforms) {
    try { saveSizes.value[value] = await createSaveLibrary(value).size() }
    catch { saveError.value = true }
  }
})
function toggle(id: string) {
  if (selected.value.has(id)) selected.value.delete(id)
  else selected.value.add(id)
  confirm.value = false
}
function selectAll() {
  selected.value = new Set(marked.value.length === cache.value.length ? [] : cache.value.map(gameId))
  confirm.value = false
}
function filter(value: PlatformFilter) {
  const next = platform.value === value ? 'all' : value
  if (platform.value === next) return
  platform.value = next
  selected.value.clear()
  confirm.value = false
}
const confirmButton = ref<HTMLButtonElement>()
async function clean() {
  if (cleaning.value || running.value || props.incomplete) return
  if (!confirm.value) {
    confirm.value = true
    await nextTick()
    confirmButton.value?.focus()
    return
  }
  const list = [...marked.value]
  cleaning.value = true
  confirm.value = false
  let removed = 0
  for (const game of list) {
    try {
      await game.removeCache!()
      const task = tasks.value.find(t => t.id === gameId(game))
      if (task) change(task)
      selected.value.delete(gameId(game))
      removed++
    } catch { /* Keep failed items selected for retry. */ }
  }
  cleaning.value = false
  message.value = '已清理 ' + removed + ' 款' + (removed < list.length ? '，其余清理失败，请重试' : '')
}
function back() {
  if (cleaning.value) return true
  if (confirm.value) { confirm.value = false; return true }
  return false
}
defineExpose({ back })
</script>

<template>
  <section class="manager">
    <div v-if="view === 'downloads'" class="scroll">
      <div v-if="tasks.some(t => t.status === '已完成')" class="tools" data-nav-row>
        <button @click="clearCompleted">清除已完成记录</button>
      </div>
      <p>长按或右键游戏卡片即可加入队列。支持断点续传的主机游戏可在本页暂停后续传，其他文件会从头下载。离开大厅页面后，未完成的任务会在返回时重新排队。</p>
      <p v-if="warning" role="alert">{{ warning }}</p>
      <p v-if="!tasks.length" class="empty">暂无下载任务</p>
      <section v-for="group in groups" :key="group.status">
        <h3>{{ group.status }} · {{ group.items.length }}</h3>
        <article v-for="task in group.items" :key="task.id" data-nav-row>
          <div class="info">
            <strong>{{ task.name }}</strong>
            <small>{{ task.badge }} · {{ task.status }}
              <template v-if="task.progress && task.status !== '已完成'">
                {{ task.progress.label }} {{ size(task.progress.received) }} / {{ task.progress.total ? size(task.progress.total) : '未知大小' }}
                <template v-if="task.speed && task.status === '下载中'"> · {{ size(task.speed) }}/s</template>
              </template>
            </small>
            <progress v-if="task.status === '下载中'" :value="task.progress?.total ? task.progress.received : undefined" :max="task.progress?.total || 1" />
            <small v-if="task.error" role="alert">{{ task.error }}</small>
          </div>
          <button v-if="task.status === '下载中' || task.status === '等待中'" @click="change(task, '已暂停')">暂停</button>
          <button v-else-if="task.status !== '已完成'" @click="change(task, '等待中')">{{ task.status === '失败' ? '重试' : '继续' }}</button>
          <button @click="change(task)">{{ task.status === '已完成' ? '移除记录' : '取消' }}</button>
        </article>
      </section>
    </div>
    <div v-else class="scroll">
      <div class="usage" data-nav-row>
        <button v-for="item in [allUsage, ...usage]" :key="item.value" :disabled="cleaning" :aria-pressed="platform === item.value" @click="filter(item.value)">
          {{ item.label }} · {{ size(item.total) }}
          <progress :value="item.total" :max="allUsage.total || 1" />
          <small>游戏 {{ size(item.roms) }} · 存档 {{ size(item.saves) }}</small>
        </button>
      </div>
      <p>选择平台筛选，点「全部」查看所有平台。仅清理下载缓存，保留导入文件、共享依赖、存档、收藏和记录。街机依赖占 {{ size(support) }}。</p>
      <p v-if="incomplete || saveError" role="alert">部分数据尚未读取，统计可能不完整。</p>
      <p v-if="running">请先暂停下载或等待队列完成后再清理。</p>
      <div class="tools" data-nav-row>
        <button :disabled="cleaning" @click="oldest = !oldest">{{ oldest ? '最早游玩优先' : '占用最大优先' }} ↕</button>
        <button :disabled="cleaning || !cache.length" @click="selectAll">{{ marked.length && marked.length === cache.length ? '取消全选' : '全选缓存' }}</button>
        <button v-if="confirm" ref="confirmButton" @click="confirm = false">取消</button>
        <button class="remove" :disabled="!marked.length || cleaning || running || incomplete" @click="clean">
          {{ cleaning ? '清理中' : confirm ? '确认删除' : '清理' }} {{ marked.length }} 款 · {{ size(sum(marked)) }}
        </button>
      </div>
      <p v-if="message" role="status">{{ message }}</p>
      <p v-if="!rows.length" class="empty">暂无本地游戏</p>
      <article v-for="game in rows" :key="gameId(game)" data-nav-row>
        <div class="info"><strong>{{ game.name }}</strong><small>{{ game.badge }} · {{ game.lastPlayedAt ? new Date(game.lastPlayedAt).toLocaleDateString() : '未游玩' }}</small></div>
        <span>{{ size(game.bytes) }}</span>
        <button v-if="game.cache" :disabled="cleaning" :aria-pressed="selected.has(gameId(game))" @click="toggle(gameId(game))">{{ selected.has(gameId(game)) ? '已选' : '选择' }}</button>
        <small v-else>{{ game.system === 'arcade' ? '受保护' : '本地导入' }}</small>
      </article>
    </div>
  </section>
</template>

<style scoped>
.manager { display:flex; flex-direction:column; min-height:0; margin:0 auto; width:min(100%,var(--settings-page-width)); gap:14px; }
.scroll { overflow:auto; padding:3px; }
.tools,article { display:flex; align-items:center; gap:8px; }
.tools { flex-wrap:wrap; position:sticky; top:0; background:var(--retro-panel); padding:8px 0; z-index:1; }
button,article { border:1px solid var(--lobby-border); border-radius:10px; background:var(--lobby-surface); color:inherit; padding:10px 13px; font:inherit; }
button { cursor:pointer; background: var(--retro-key); box-shadow: var(--retro-bevel); }
button:hover:not(:disabled), button:focus-visible { border-color:var(--lobby-accent); }
button[aria-pressed=true] { color:white; background:var(--retro-primary); border-color:var(--lobby-accent); }
button:disabled { opacity:.45; cursor:default; }
article { margin:8px 0; flex-wrap:wrap; }
.info { flex:1; min-width:100px; overflow-wrap:anywhere; }
small,p { display:block; color:var(--lobby-muted); line-height:1.6; }
.remove,[role=alert] { color:var(--retro-danger); }
.usage { display:grid; grid-template-columns:repeat(auto-fit,minmax(min(150px,45%),1fr)); gap:8px; }
.usage button[aria-pressed=true] small { color: inherit; }
.usage button { text-align:left; padding:9px; }
progress { display:block; height:7px; width:100%; margin:7px 0; accent-color:var(--lobby-accent); }
.empty { text-align:center; padding:10vh 0; }
h3 { font-size:1em; color:var(--lobby-accent); margin:18px 0 5px; }
</style>
