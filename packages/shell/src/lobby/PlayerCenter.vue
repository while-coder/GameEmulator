<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue'
import { onProfileChange, readStats, updateStats } from '../../../shared/profileStorage'
import {
  achievements,
  badges,
  monthlyBadge,
  challenges,
  dayKey,
  duration,
  emptyProgress,
  identity,
  labels,
  playerLevel,
  shift,
  streak,
  summarize,
  weekStart,
  type Identity,
} from '../../../shared/playerStats'
import { gameId } from './useDownloads'
import type { LobbyGame } from './useLobbyLibrary'
import RemoteSelect from '../../../player-ui/RemoteSelect.vue'
import AchievementIcon from '../../../player-ui/achievements/AchievementIcon.vue'
import PlayStatistics from './PlayStatistics.vue'
import YearReview from './YearReview.vue'

const props = defineProps<{ games: LobbyGame[]; initial?: LobbyGame }>()
defineEmits<{ play: [game: LobbyGame] }>()
const tabs = ['我的概览', '游玩统计', '成就殿堂', '挑战任务', '年度回顾']
const tab = ref(0)
const body = ref<HTMLElement>()
const today = ref(dayKey())
const data = shallowRef<Awaited<ReturnType<typeof readStats>>>({
  history: [],
  count: 0,
  rows: [],
  sessions: [],
  state: emptyProgress(),
})
const error = ref(''),
  message = ref(''),
  ready = ref(false),
  saving = ref(false),
  clearing = ref(false)
let request = 0
async function refresh() {
  const version = ++request
  try {
    const result = await readStats()
    if (version === request) data.value = result
  } catch {
    error.value = '无法读取本地统计，请重新打开玩家中心。'
  }
}
async function change(action?: Parameters<typeof updateStats>[0]) {
  if (saving.value) return
  saving.value = true
  error.value = message.value = ''
  try {
    const { awards } = await updateStats(action)
    await refresh()
    if (action) message.value = awards.length ? '已解锁 · ' + awards.map((a) => a.name).join('、') : '已保存'
  } catch {
    error.value = '无法保存玩家资料，请检查设备存储空间。'
  } finally {
    saving.value = false
  }
}
const unsubscribe = onProfileChange(refresh)
const timer = setInterval(() => {
  today.value = dayKey()
}, 15000)
onMounted(async () => {
  await change()
  ready.value = true
  if (props.initial) show({ system: props.initial.system, gameId: props.initial.key })
})
onBeforeUnmount(() => {
  unsubscribe()
  clearInterval(timer)
})

const library = computed(() => new Map(props.games.map((g) => [gameId(g), g])))
const records = computed(() => new Map(data.value.history.map((g) => [identity(g), g])))
function name(g: Identity) {
  const stored = records.value.get(identity(g))?.game as { name?: string; title?: string } | undefined
  return library.value.get(identity(g))?.name || stored?.name || stored?.title || g.gameId
}
const state = computed(() => data.value.state)
const awards = computed(() => Object.values(state.value.awards).sort((a, b) => b.at - a.at))
const trophies = computed(() => achievements(data.value.history, data.value.count, state.value))
const earned = computed(() => awards.value.filter((a) => !a.period))
const collection = computed(() => badges(awards.value))
const level = computed(() => playerLevel(awards.value))
const quests = computed(() => challenges(today.value, data.value.rows, state.value, data.value.history))
const played = computed(() => data.value.history.filter((g) => g.lastPlayedAt))
const recent = computed(() => [...played.value].sort((a, b) => b.lastPlayedAt - a.lastPlayedAt).slice(0, 4))
const week = computed(() =>
  summarize(data.value.rows.filter((r) => r.day >= weekStart(today.value) && r.day <= today.value)),
)
const runs = computed(() => streak(state.value.days, today.value))
const metrics = computed(() => [
  ['累计时长', duration(played.value.reduce((v, g) => v + g.totalPlayTimeMs, 0))],
  ['玩过游戏', played.value.length + ' 款'],
  ['平台成就', earned.value.length + ' / ' + trophies.value.length],
  ['连续游玩', runs.value.current + ' 天'],
])
const selected = ref<Identity>()
const current = computed(() => selected.value && records.value.get(identity(selected.value)))
const game = computed(() => selected.value && library.value.get(identity(selected.value)))
const gameRows = computed(() =>
  data.value.rows.filter((r) => selected.value && identity(r) === identity(selected.value)),
)
const gameAwards = computed(() => awards.value.filter((a) => selected.value && a.game === identity(selected.value)))
const statusOptions = ['未标记', '正在玩', '已通关', '暂时搁置'].map(value => ({ value, label: value }))
const ratingOptions = Array.from({ length: 6 }, (_, value) => ({
  value,
  label: value ? '★'.repeat(value) : '未评分',
}))
const rating = ref(0),
  status = ref('未标记'),
  note = ref('')
let origin: HTMLElement | null,
  scroll = 0
function show(g: Identity) {
  selected.value = { system: g.system, gameId: g.gameId }
  rating.value = current.value?.rating ?? 0
  status.value = current.value?.status ?? '未标记'
  note.value = current.value?.note ?? ''
  scroll = body.value?.scrollTop ?? 0
  origin = document.activeElement as HTMLElement
  message.value = ''
  void nextTick(() => {
    body.value?.scrollTo(0, 0)
    body.value?.querySelector<HTMLElement>('.detail')?.focus()
  })
}
function back() {
  if (clearing.value) {
    clearing.value = false
    return true
  }
  if (!selected.value || props.initial) return false
  selected.value = undefined
  message.value = ''
  void nextTick(() => {
    body.value?.scrollTo(0, scroll)
    origin?.focus({ preventScroll: true })
  })
  return true
}
defineExpose({ back })
function clearPlayer() {
  clearing.value = false
  void change({ clear: true })
}
function switchTab(i: number) {
  tab.value = i
  clearing.value = false
  message.value = ''
  body.value?.scrollTo(0, 0)
}
function bars(map: Map<string, number>, start: string, n: number) {
  const max = Math.max(1, ...map.values())
  return Array.from({ length: n }, (_, i) => {
    const day = shift(start, i),
      ms = map.get(day) ?? 0
    return { day, ms, height: (ms / max) * 100 + '%' }
  })
}
const month = computed(() => summarize(gameRows.value.filter((r) => r.day >= shift(today.value, -29))))
const popups = ref(localStorage.getItem('player:popups') !== 'off')
const sound = ref(localStorage.getItem('player:sound') === 'on')
function preferences() {
  localStorage.setItem('player:popups', popups.value ? 'on' : 'off')
  localStorage.setItem('player:sound', sound.value ? 'on' : 'off')
}
const filter = ref('全部')
const visible = computed(() =>
  trophies.value.filter((t) => filter.value === '全部' || !!state.value.awards[t.id] === (filter.value === '已解锁')),
)
</script>

<template>
  <div class="player-center">
    <nav v-if="!selected" class="tools tabs" data-nav-row>
      <button v-for="(label, i) in tabs" :key="label" :aria-pressed="tab === i" @click="switchTab(i)">
        {{ label }}
      </button>
    </nav>
    <div v-if="error || message" role="status">{{ error || message }}</div>
    <div ref="body" class="body">
      <p v-if="!ready">读取玩家资料中…</p>
      <template v-else-if="selected">
        <section class="hero detail" tabindex="0">
          <small>{{ labels[selected.system] }}　/　游玩详情</small>
          <h2>{{ name(selected) }}</h2>
          <strong>{{ duration(current?.totalPlayTimeMs ?? 0) }}</strong>
          <p>
            首次游玩　{{ current?.first ? dayKey(current.first) : current?.lastPlayedAt ? '旧版未知' : '—' }}　
            ·　最近游玩　{{ current?.lastPlayedAt ? dayKey(current.lastPlayedAt) : '—' }}
          </p>
          <p>
            启动 {{ current?.launches ?? 0 }} 次{{
              current?.lastPlayedAt && !current.first ? '（仅统计升级后）' : ''
            }}　 ·　活跃 {{ gameRows.filter((r) => r.ms).length }} 天
          </p>
          <button v-if="game && (game.local || game.online)" @click="$emit('play', game)">进入游戏</button>
        </section>
        <section tabindex="0">
          <h3>近 30 天　{{ duration(month.ms) }}</h3>
          <div class="bars">
            <div
              v-for="d in bars(month.dates, shift(today, -29), 30)"
              :key="d.day"
              :title="d.day + ' ' + duration(d.ms)"
            >
              <i :style="{ height: d.height }" />
            </div>
          </div>
          <small>{{ shift(today, -29) }}　至　{{ today }}</small>
          <h3>游玩期间获得的平台成就</h3>
          <div class="tools">
            <span v-for="a in gameAwards" :key="a.id"><AchievementIcon :id="a.id" /> {{ a.name }}</span>
            <small v-if="!gameAwards.length">暂无</small>
          </div>
        </section>
        <section>
          <h3>我的记录</h3>
          <div class="tools" data-nav-row>
            <RemoteSelect v-model="status" :options="statusOptions" aria-label="游玩状态" />
            <RemoteSelect v-model="rating" :options="ratingOptions" aria-label="我的评分" />
          </div>
          <input v-model="note" maxlength="300" aria-label="游戏备注" placeholder="写下游玩心得…" class="note" />
          <button :disabled="saving" @click="change({ edit: { ...selected, status, rating, note } })">保存记录</button>
        </section>
      </template>
      <div v-if="ready && tab === 1" v-show="!selected" class="statistics">
        <PlayStatistics :data="data" :today="today" :name="name" @detail="show" />
      </div>
      <template v-if="ready && !selected">
        <template v-if="tab === 0">
          <section class="hero" tabindex="0">
            <svg class="cup" viewBox="0 0 20 20" shape-rendering="crispEdges" aria-hidden="true">
              <path fill="#dc884e" d="M1 3h18v5h-1v2h-2v1H4v-1H2V8H1z" />
              <path fill="#492d4d" d="M3 5h14v3h-2v1H5V8H3z" />
              <path fill="#ffcf80" d="M5 2h10v8h-1v2h-2v1h-1v3h3v2H6v-2h3v-3H8v-1H6v-2H5z" />
              <path fill="#ffefbd" d="M5 2h10v1H6v6H5zM6 16h8v1H6z" />
              <path fill="#af5439" d="M9 5h2v2h2v1h-1v2h-1V9H9v1H8V8H7V7h2z" />
              <path fill="#fff0bd" d="M1 13h3v1H1zM2 12h1v3H2zM16 1h3v1h-3zM17 0h1v3h-1z" />
            </svg>
            <small>PLAYER　 /　 本地玩家</small>
            <h2>Lv.{{ level.level }}　{{ level.title }}</h2>
            <progress :value="level.level === 100 ? 100 : level.xp % 100" max="100" />
            <p>
              {{ level.xp }} EXP　{{
                level.level === 100 ? '已满级' : '距下一级还差 ' + (100 - (level.xp % 100)) + ' EXP'
              }}
            </p>
          </section>
          <div class="metrics">
            <section v-for="[label, value] in metrics" :key="label">
              <small>{{ label }}</small
              ><b>{{ value }}</b>
            </section>
          </div>
          <div class="split">
            <section tabindex="0">
              <h3>本周游玩　{{ duration(week.ms) }}</h3>
              <div class="bars">
                <div
                  v-for="d in bars(week.dates, weekStart(today), 7)"
                  :key="d.day"
                  :title="d.day + ' ' + duration(d.ms)"
                >
                  <i :style="{ height: d.height }" />
                </div>
              </div>
              <div class="days">
                <small v-for="d in '一二三四五六日'" :key="d">{{ d }}</small>
              </div>
            </section>
            <section tabindex="0">
              <h3>最近获得</h3>
              <p v-for="a in awards.slice(0, 4)" :key="a.id">
                <AchievementIcon v-if="!a.period" :id="a.id" />
                <span v-else aria-hidden="true">✦</span>
                <b> {{ a.name }}</b
                >　+{{ a.xp }} EXP　{{ dayKey(a.at) }}
              </p>
              <p v-if="!awards.length">首次启动游戏，即可解锁「初次见面」。</p>
            </section>
          </div>
          <section v-if="collection.length" tabindex="0">
            <h3>月度徽章</h3>
            <div class="tools">
              <b v-for="badge in collection" :key="badge.month">✦ {{ badge.name }} · {{ badge.month }}</b>
            </div>
          </section>
          <section v-if="recent.length">
            <h3>最近游玩</h3>
            <div v-for="g in recent" :key="identity(g)" data-nav-row>
              <button class="row" @click="show(g)">
                {{ name(g) }} <small>{{ labels[g.system] }} · {{ duration(g.totalPlayTimeMs) }}　›</small>
              </button>
            </div>
          </section>
        </template>
        <template v-if="tab === 2">
          <div class="tools award-filters" data-nav-row>
            <h3>平台成就　{{ earned.length }} / {{ trophies.length }}</h3>
            <button v-for="f in ['全部', '已解锁', '未解锁']" :key="f" :aria-pressed="filter === f" @click="filter = f">
              {{ f }}
            </button>
          </div>
          <div class="grid">
            <section v-for="t in visible" :key="t.id" tabindex="0" :class="{ won: state.awards[t.id] }">
              <AchievementIcon :id="t.id" class="medal" :locked="!state.awards[t.id]" :data-tier="t.tier" />
              <small>{{ ['铜杯', '银杯', '金杯', '白金'][t.tier] }} · {{ t.xp }} EXP</small>
              <h3>{{ t.id === 'return1' && !state.awards[t.id] ? '隐藏成就' : t.name }}</h3>
              <p>{{ t.id === 'return1' && !state.awards[t.id] ? '再次遇见一位老朋友。' : t.text }}</p>
              <b v-if="state.awards[t.id]">{{ dayKey(state.awards[t.id].at) }} 解锁</b>
              <template v-else><progress :value="t.value" :max="t.goal" /> {{ t.value }} / {{ t.goal }}</template>
            </section>
          </div>
          <p v-if="!visible.length">当前筛选没有成就。</p>
        </template>
        <template v-for="group in quests" :key="group.key">
          <section v-if="tab === 3 || (tab === 0 && group.period === '每周')">
            <h3>
              {{ group.period }}挑战　<small>{{ group.key.slice(2) }} 起</small>
            </h3>
            <p v-if="group.period === '每月'">
              本月限定 · {{ monthlyBadge(today) }}　{{
                group.tasks.every((q) => q.done) ? '已获得徽章' : '完成本月三项挑战获得徽章'
              }}
            </p>
            <div class="grid">
              <article
                v-for="(q, i) in group.tasks"
                :key="q.id"
                data-nav-row
                :tabindex="q.done || tab === 0 ? 0 : undefined"
              >
                <b>{{ q.name }}</b>　<small>+{{ q.xp }} EXP</small>
                <p>{{ q.text }}</p>
                <progress :value="q.value" :max="q.goal" />
                <div class="tools">
                  {{ q.done ? '✓ 已完成' : q.value + ' / ' + q.goal }}
                  <button v-if="tab === 3 && !q.done" :disabled="saving" @click="change({ swap: group.key, slot: i })">
                    免费更换
                  </button>
                </div>
              </article>
            </div>
          </section>
        </template>
        <section v-if="tab === 3" tabindex="0">
          <h3>挑战记录</h3>
          <p>按本地时间于午夜、每周一、每月 1 日刷新。完成后自动发放经验。</p>
          <p v-for="a in awards.filter((a) => a.period).slice(0, 30)" :key="a.id">
            {{ dayKey(a.at) }}　{{ a.period }} · {{ a.name }}　+{{ a.xp }} EXP
          </p>
        </section>
        <YearReview v-if="tab === 4" :today="today" :rows="data.rows" :awards="awards" :name="name" />
        <section v-if="tab === 0">
          <div class="tools" data-nav-row>
            <label><input v-model="popups" type="checkbox" @change="preferences" />解锁弹窗</label>
            <label><input v-model="sound" type="checkbox" @change="preferences" />提示音</label>
            <button @click="clearing = !clearing">清除玩家数据</button>
          </div>
          <div v-if="clearing" data-nav-row>
            <p>
              将永久删除全部平台的游玩统计、评分、备注、成就和挑战进度。游戏、收藏和存档会保留。收藏成就可再次解锁。
            </p>
            <button @click="clearing = false">取消</button>
            <button
              :disabled="saving"
              @click="
                clearing = false;
                change({ clear: true })
              "
            >
              确认清除全部玩家数据
            </button>
          </div>
        </section>
      </template>
    </div>
  </div>
</template>

<style>
.game-lobby .player-center {
  width: min(100%, 1150px);
  margin: auto;
  display: flex;
  flex: 1;
  min-height: 0;
  flex-direction: column;
  gap: 12px;
  color: var(--retro-ink);
}
.player-center .body {
  flex: 1;
  min-height: 0;
  overflow: auto;
  padding: 4px;
  overscroll-behavior: contain;
  scrollbar-width: thin;
  scrollbar-color: var(--retro-border) transparent;
}
.player-center .statistics > *,
.player-center .body > * {
  margin-bottom: 14px;
}
.player-center .tools {
  display: flex;
  gap: 9px;
  align-items: center;
  flex-wrap: wrap;
}
.player-center .tabs {
  flex: none;
  flex-wrap: nowrap;
  overflow: auto;
  padding: 3px;
}
.player-center .tools .remote-select { min-width: min(8.5em, 100%); height: 42px; padding-block: 0; }
.player-center :is(button, a, input:not([type='checkbox'])) {
  border: 1px solid var(--retro-border);
  border-radius: 10px;
  padding: 10px 14px;
  background: var(--retro-key);
  box-shadow: var(--retro-bevel);
  color: inherit;
  font: inherit;
  cursor: pointer;
  white-space: nowrap;
  color-scheme: light;
  box-sizing: border-box;
}
.player-center button:hover:not(:disabled),
.player-center a:hover {
  border-color: var(--retro-red);
}
.player-center button[aria-pressed='true'] {
  background: var(--retro-primary);
  color: white;
  font-weight: 700;
}
.player-center :focus-visible {
  outline: 2px solid var(--retro-red);
  outline-offset: 1px;
}
.player-center section,
.player-center article {
  background: var(--retro-panel);
  box-shadow: var(--retro-bevel);
  border: 1px solid var(--retro-border);
  padding: clamp(13px, 2vw, 24px);
  border-radius: 16px;
  min-width: 0;
}
.player-center .hero {
  padding: clamp(20px, 3vw, 42px);
  background: linear-gradient(120deg, #fff9ef, #f4dfbb);
  border-color: var(--retro-border);
  overflow-wrap: anywhere;
}
.player-center .cup {
  float: right;
  width: clamp(76px, 12vw, 136px);
  margin: 0 3%;
  filter: drop-shadow(0 5px 0 #282133);
}
.player-center .medal {
  float: right;
  font-size: clamp(48px, 5vw, 66px);
  padding: 6px;
  margin: 0 0 8px 8px;
  border-radius: 14px;
  border: 2px solid var(--retro-border);
  background: var(--retro-well);
  box-shadow: inset 0 2px 4px #56331125;
}
.player-center .won .medal {
  border-color: var(--rim, #b26b37);
  background: radial-gradient(white, #fff3d3);
  box-shadow: var(--retro-bevel);
}
.player-center .medal[data-tier="1"] { --rim: #8a9299; }
.player-center .medal[data-tier="2"] { --rim: #cd900b; }
.player-center .medal[data-tier="3"] { --rim: #34958e; }
.player-center .grid progress { clear: both; }
.player-center .hero progress {
  max-width: min(55%, 400px);
  accent-color: var(--retro-red);
}
.player-center h2 {
  font-size: clamp(24px, 3vw, 38px);
  margin: 10px 0;
}
.player-center h3 {
  font-size: 17px;
  margin: 6px 0 12px;
}
.player-center small,
.player-center p {
  font-size: 14px;
  color: var(--retro-muted);
  line-height: 1.6;
  margin: 8px 0;
}
.player-center b,
.player-center strong,
.player-center .won h3 {
  color: var(--retro-red);
}
.player-center .won {
  background: linear-gradient(120deg, #ffefc4, #fffaf0);
  border-color: #8e674f;
}
.player-center progress {
  display: block;
  width: 100%;
  height: 12px;
  accent-color: var(--retro-red);
  margin: 6px 0;
}
.player-center .grid,
.player-center .metrics,
.player-center .split {
  display: grid;
  gap: 12px;
  grid-template-columns: repeat(3, minmax(0, 1fr));
}
.player-center .metrics {
  grid-template-columns: repeat(4, 1fr);
}
.player-center .metrics b {
  display: block;
  font-size: clamp(17px, 2vw, 25px);
  margin-top: 4px;
}
.player-center .split {
  grid-template-columns: 1fr 1fr;
}
.player-center .bars,
.player-center .days {
  display: flex;
  gap: 4px;
  text-align: center;
}
.player-center .bars {
  height: 100px;
  margin: 14px 0 5px;
}
.player-center .bars div,
.player-center .days small {
  flex: 1;
}
.player-center .bars div {
  display: flex;
  align-items: flex-end;
}
.player-center .bars i {
  width: 100%;
  min-height: 3px;
  border-radius: 5px;
  background: var(--retro-primary);
}
.player-center .row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  width: 100%;
  margin-top: 7px;
  text-align: left;
  white-space: normal;
  overflow-wrap: anywhere;
  flex-wrap: wrap;
  gap: 4px;
}
.player-center .row small {
  margin: 0;
}
.player-center .note {
  width: 100%;
  margin: 12px 0;
}
@media (max-width: 500px) {
  .player-center .award-filters h3 { flex-basis: 100%; margin: 0; }
  .player-center .award-filters button { flex: 1; padding-inline: 6px; }
}
@media (max-width: 760px) {
  .player-center .grid,
  .player-center .split {
    grid-template-columns: 1fr;
  }
  .player-center .metrics {
    grid-template-columns: repeat(2, 1fr);
  }
  .player-center .tabs button {
    font-size: clamp(11px, 3.3vw, 13px);
    padding: 10px 2px;
    flex: 1;
  }
  .player-center .tabs {
    gap: 4px;
  }
}
</style>
