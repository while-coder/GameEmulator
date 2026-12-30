<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import {
  dayKey,
  duration,
  labels,
  summarize,
  type Activity,
  type Award,
  type Identity,
} from '../../../shared/playerStats'
const props = defineProps<{ rows: Activity[]; awards: Award[]; name: (game: Identity) => string; today: string }>()
const year = ref(props.today.slice(0, 4))
const years = computed(() =>
  [
    ...new Set(
      [props.today, ...props.rows.map((r) => r.day), ...props.awards.map((a) => dayKey(a.at))].map((d) =>
        d.slice(0, 4),
      ),
    ),
  ]
    .sort()
    .reverse(),
)
const data = computed(() => {
  const stats = summarize(props.rows.filter((r) => r.day.startsWith(year.value)))
  const top = [...stats.games.values()].sort((a, b) => b.ms - a.ms)[0]
  const platform = [...stats.platforms].sort((a, b) => b[1] - a[1])[0]
  const awards = props.awards.filter((a) => dayKey(a.at).startsWith(year.value))
  const tasks = awards.filter((a) => a.period).length
  const title =
    stats.games.size >= 30
      ? '游戏探索家'
      : stats.dates.size >= 60
        ? '游戏厅常客'
        : platform
          ? labels[platform[0]] + ' 同好'
          : '初心玩家'
  return {
    stats,
    title,
    lines: [
      ['游戏足迹', stats.games.size + ' 款游戏 · ' + stats.dates.size + ' 个活跃日'],
      ['最常玩的游戏', top ? props.name(top) : '—'],
      ['相伴时光', duration(top?.ms ?? 0)],
      ['最爱平台', platform ? labels[platform[0]] + ' · ' + Math.round((platform[1] / stats.ms) * 100) + '%' : '—'],
      ['年度收获', awards.length - tasks + ' 个成就 · ' + tasks + ' 项挑战'],
    ],
  }
})
const png = ref('')
watch(year, () => (png.value = ''))
function poster() {
  const canvas = document.createElement('canvas')
  canvas.width = 1080
  canvas.height = 1500
  const ctx = canvas.getContext('2d')!
  const bg = ctx.createLinearGradient(0, 0, 1080, 1500)
  bg.addColorStop(0, '#fff8e9')
  bg.addColorStop(1, '#ecd6b6')
  ctx.fillStyle = bg
  ctx.fillRect(0, 0, 1080, 1500)
  function line(text: string, size: number, y: number, color = '#241f1b') {
    ctx.fillStyle = color
    ctx.font = 'bold ' + size + 'px system-ui,sans-serif'
    ctx.fillText(text, 84, y, 912)
  }
  const accent = '#bd1121'
  line('GAME EMULATOR    /    ' + year.value, 34, 110, accent)
  line('我的游戏时光', 72, 240)
  line(duration(data.value.stats.ms), 110, 398, accent)
  data.value.lines.forEach(([key, value], i) => {
    line(key, 33, 530 + i * 150, '#624f3d')
    line(value, 48, 596 + i * 150)
  })
  line('年度称号    ★    ' + data.value.title, 48, 1380, accent)
  png.value = canvas.toDataURL('image/png')
}
</script>
<template>
  <div class="tools" data-nav-row>
    <button v-for="y in years" :key="y" :aria-pressed="year === y" @click="year = y">{{ y }} 年</button>
  </div>
  <section class="hero review" tabindex="0">
    <small>GAME EMULATOR　/　{{ year }}</small>
    <h2>我的游戏时光</h2>
    <template v-if="data.stats.ms">
      <strong>{{ duration(data.stats.ms) }}</strong>
      <p v-for="[key, value] in data.lines" :key="key">
        {{ key }}　<b>{{ value }}</b>
      </p>
      <h2>★ 年度称号 · {{ data.title }}</h2>
    </template>
    <p v-else>这一年还没有按日记录的游玩时长。</p>
  </section>
  <div v-if="data.stats.ms" class="tools" data-nav-row>
    <button @click="poster">生成分享长图</button>
    <a v-if="png" :href="png" :download="'GameEmulator-' + year + '.png'">保存 PNG</a>
  </div>
  <img v-if="png" :src="png" alt="年度回顾分享长图，可长按保存" style="width: min(100%, 420px); border-radius: 16px" />
</template>
<style scoped>
.review {
  max-width: 740px;
  margin: auto;
  text-align: center;
  line-height: 1.8;
  overflow-wrap: anywhere;
}
.review strong {
  font-size: clamp(34px, 6vw, 72px);
  color: var(--retro-red);
}
.review b {
  color: var(--retro-ink);
}
</style>
