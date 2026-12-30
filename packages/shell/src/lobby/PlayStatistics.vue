<script setup lang="ts">
import RemoteSelect from '../../../player-ui/RemoteSelect.vue'
import { computed, ref } from 'vue'
import {
  dayKey,
  duration,
  identity,
  labels,
  minute,
  shift,
  streak,
  summarize,
  weekStart,
  type Identity,
} from '../../../shared/playerStats'
import type { readStats } from '../../../shared/profileStorage'
const props = defineProps<{
  data: Awaited<ReturnType<typeof readStats>>
  name: (game: Identity) => string
  today: string
}>()
defineEmits<{ detail: [game: Identity] }>()
const range = ref('全部')
const sortOptions = [
  { value: 'ms', label: '游玩时长' },
  { value: 'launches', label: '启动次数' },
  { value: 'days', label: '活跃天数' },
  { value: 'last', label: '最近游玩' },
] as const
const sort = ref<(typeof sortOptions)[number]['value']>('ms')
const from = ref(shift(props.today, -29)),
  to = ref(props.today)
const selected = ref('')
function selectRange(value: string) {
  range.value = value
  selected.value = ''
}
const bounds = computed(() => {
  const d = props.today
  switch (range.value) {
    case '今天':
      return [d, d]
    case '本周':
      return [weekStart(d), d]
    case '本月':
      return [d.slice(0, 8) + '01', d]
    case '今年':
      return [d.slice(0, 5) + '01-01', d]
    case '自定义':
      return [from.value, to.value]
    default:
      return ['', d]
  }
})
const rows = computed(() => props.data.rows.filter((r) => r.day >= bounds.value[0] && r.day <= bounds.value[1]))
const stats = computed(() => {
  const s = summarize(rows.value)
  if (range.value === '全部') {
    for (const g of props.data.history) {
      if (!g.lastPlayedAt) continue
      const item = s.games.get(identity(g)) ?? {
        system: g.system,
        gameId: g.gameId,
        ms: 0,
        days: 0,
        launches: 0,
        last: 0,
      }
      const extra = g.totalPlayTimeMs - item.ms
      s.ms += extra
      s.platforms.set(g.system, (s.platforms.get(g.system) ?? 0) + extra)
      item.ms = g.totalPlayTimeMs
      item.last = g.lastPlayedAt
      s.games.set(identity(g), item)
    }
  }
  return s
})
const ranking = computed(() => [...stats.value.games.values()].sort((a, b) => b[sort.value] - a[sort.value]))
const genres = computed(() => {
  const totals = new Map<string, number>()
  for (const record of props.data.history) {
    const genre = (record.game as { genre?: string } | undefined)?.genre
    const ms = stats.value.games.get(identity(record))?.ms
    if (genre && ms) totals.set(genre, (totals.get(genre) ?? 0) + ms)
  }
  return [...totals].sort((a, b) => b[1] - a[1]).slice(0, 5)
})
const metrics = computed(() => {
  const s = stats.value
  const sessions = props.data.sessions.filter(
    (v) => dayKey(v.start) >= bounds.value[0] && dayKey(v.start) <= bounds.value[1],
  )
  const peak = Math.max(...s.hours)
  const runs = streak([...s.dates.keys()], props.today)
  return [
    ['游玩时长', duration(s.ms)],
    ['游戏数量', s.games.size],
    ['启动次数', s.launches],
    ['活跃天数', s.dates.size],
    ['最长连续', runs.best + ' 天'],
    ['单次最长', duration(sessions.reduce((v, r) => Math.max(v, r.ms), 0))],
    ['平均每次', duration(sessions.reduce((v, r) => v + r.ms, 0) / (sessions.length || 1))],
    ['最常游玩', peak ? s.hours.indexOf(peak) + ' 点' : '—'],
  ]
})
const calendar = computed(() => {
  const [start, end] = bounds.value
  if (!end || end < start || end > props.today || (start && start < '1970-01-01')) return []
  const first = weekStart(start || shift(end, -364))
  const days = []
  for (let day = first; day <= end && days.length < 22000; day = shift(day, 1)) {
    const ms = stats.value.dates.get(day) ?? 0
    days.push({ day, ms, shade: ms >= 120 * minute ? 4 : ms >= 60 * minute ? 3 : ms >= 15 * minute ? 2 : ms ? 1 : 0 })
  }
  return days
})
const dailyAwards = computed(() =>
  Object.values(props.data.state.awards).filter((a) => dayKey(a.at) === selected.value),
)
const daily = computed(() => rows.value.filter((r) => r.day === selected.value))
</script>
<template>
  <div class="tools" data-nav-row>
    <button
      v-for="r in ['今天', '本周', '本月', '今年', '全部', '自定义']"
      :key="r"
      :aria-pressed="range === r"
      @click="selectRange(r)"
    >
      {{ r }}
    </button>
  </div>
  <div v-if="range === '自定义'" class="tools" data-nav-row>
    <input v-model="from" type="date" aria-label="开始日期" min="1970-01-01" :max="to" />
    至 <input v-model="to" type="date" aria-label="结束日期" :min="from" :max="today" />
  </div>
  <template v-if="range !== '自定义' || (from && from <= to && to <= today && from >= '1970-01-01')">
    <div class="metrics" tabindex="0">
      <section v-for="[label, v] in metrics" :key="label">
        <small>{{ label }}</small
        ><b>{{ v }}</b>
      </section>
    </div>
    <p>单次统计按启动日归属。旧版记录仅计入全部时长、游戏数量、排行和平台占比。</p>
    <section tabindex="0">
      <h3>平台占比</h3>
      <div v-for="[system, ms] in [...stats.platforms].sort((a, b) => b[1] - a[1])" :key="system" class="platform">
        {{ labels[system] }} <progress :value="ms" :max="stats.ms || 1" />
        {{ Math.round((ms / (stats.ms || 1)) * 100) }}% · {{ duration(ms) }}
      </div>
      <p v-if="!stats.ms">暂无时长记录</p>
      <template v-if="genres.length">
        <h3>类型偏好 <small>仅统计已知分类</small></h3>
        <div v-for="[genre, ms] in genres" :key="genre" class="platform">
          {{ genre }} <progress :value="ms" :max="genres[0][1]" /> {{ duration(ms) }}
        </div>
      </template>
    </section>
    <section>
      <h3>
        游玩日历 <small>{{ range === '全部' ? '近一年' : '' }}　{{ calendar[0]?.day }} — {{ bounds[1] }}</small>
      </h3>
      <div class="calendar" tabindex="0" aria-label="游玩日历">
        <button
          v-for="c in calendar"
          :key="c.day"
          :disabled="!c.ms"
          :data-shade="c.shade"
          :aria-pressed="selected === c.day"
          :title="c.day + ' ' + duration(c.ms)"
          :aria-label="c.day + ' ' + duration(c.ms)"
          @click="selected = c.day"
        ></button>
      </div>
      <small>从周一到周日纵向排列，颜色越深代表游玩越久。选择亮起的日期查看明细。</small>
      <p v-if="daily.length && dailyAwards.length">当日解锁　{{ dailyAwards.map((a) => a.name).join(' · ') }}</p>
      <div v-for="r in daily" :key="identity(r)" data-nav-row>
        <button class="row" @click="$emit('detail', r)">
          {{ r.day }} · {{ name(r) }} <b>{{ duration(r.ms) }}</b>
        </button>
      </div>
    </section>
    <section>
      <div class="tools" data-nav-row>
        <h3>游戏排行</h3>
        <RemoteSelect v-model="sort" :options="sortOptions" aria-label="排行排序" />
      </div>
      <div v-for="(g, i) in ranking" :key="identity(g)" data-nav-row>
        <button class="row" @click="$emit('detail', g)">
          <span
            >{{ i + 1 }}　{{ name(g) }} <small>{{ labels[g.system] }}</small></span
          >
          <small
            >{{ dayKey(g.last) }} · {{ g.days }} 天 · {{ g.launches }} 次　<b>{{ duration(g.ms) }}</b></small
          >
        </button>
      </div>
      <p v-if="!ranking.length">这段时间还没有游玩记录。</p>
    </section>
  </template>
  <p v-else>请选择有效的起止日期。</p>
</template>
<style scoped>
.platform {
  display: grid;
  grid-template-columns: 90px 1fr 130px;
  gap: 8px;
  align-items: center;
  margin: 10px 0;
  font-size: 13px;
}
.calendar {
  display: grid;
  grid-auto-flow: column;
  grid-template-rows: repeat(7, 16px);
  grid-auto-columns: 16px;
  gap: 4px;
  overflow: auto;
  padding: 4px 2px 10px;
}
.calendar button {
  padding: 0;
  border: none;
  border-radius: 4px;
  background: #e3d8c8;
}
.calendar button[data-shade='1'] {
  background: #ffd7bd;
}
.calendar button[data-shade='2'] {
  background: #fbab7b;
}
.calendar button[data-shade='3'] {
  background: #e95e43;
}
.calendar button[data-shade='4'] {
  background: #a70f20;
}
.calendar button[aria-pressed='true'] {
  outline: 2px solid orange;
}
</style>
