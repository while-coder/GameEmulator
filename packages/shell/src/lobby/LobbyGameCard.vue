<script setup lang="ts">
import type { CollectionTab } from './lobbyPreferences'
import { duration } from '../../../shared/playerStats'
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import type { Task } from './useDownloads'
import { getGameCover } from '../../../shared/gameCovers'
import GameCardActions from '../../../player-ui/GameCardActions.vue'
import GamePreview from '../../../player-ui/GamePreview.vue'
import type { LobbyGame } from './useLobbyLibrary'

const props = defineProps<{ game: LobbyGame; shelf?: CollectionTab; task?: Task; canContinue: boolean; focusId: string; disabled: boolean; canDeleteRecord: boolean }>()
defineEmits<{ stats: []; start: []; play: []; saves: []; download: []; favorite: []; remove: []; deleteRecord: [] }>()
// Measure the unsized copy independently so shrinking the heading never feeds back into layout.
const titleBox = ref<HTMLElement>()
const titleMeasure = ref<HTMLElement>()
const titleScale = ref(1)
let titleObserver: ResizeObserver | undefined
onMounted(() => {
  if (!titleBox.value || !titleMeasure.value || typeof ResizeObserver === 'undefined') return
  const box = titleBox.value
  const measure = titleMeasure.value
  let available = 0
  let natural = 0
  titleObserver = new ResizeObserver(entries => {
    for (const { target, contentRect } of entries) {
      if (target === box) available = contentRect.width
      else natural = contentRect.width
    }
    titleScale.value = natural > available ? (available / natural) * 0.97 : 1
  })
  titleObserver.observe(box)
  titleObserver.observe(measure)
})
onBeforeUnmount(() => titleObserver?.disconnect())

const percent = computed(() => {
  const progress = props.task?.progress
  if (!progress?.total || progress.total <= 0) return null
  return Math.min(100, Math.floor(progress.received / progress.total * 100))
})
function loadLocalScreenshot() {
  const { system, key, screenshot } = props.game
  return getGameCover(system, key, screenshot)
}
</script>

<template>
  <article class="game-card" :class="{ crystal: shelf === 'mine', gold: shelf === 'favorites' }" :data-system="game.system" data-nav-cell :data-lobby-focus="focusId">
    <GameCardActions :name="game.name" :detail="game.badge" :disabled="disabled" :busy="false"
      can-stats @stats="$emit('stats')" :can-continue="canContinue" @start="$emit('start')" :can-play="game.system !== 'psp' || game.local" :remove-label="game.cache ? undefined : '移除本地文件'"
      :can-remove="!!game.removeCache" :can-delete-record="canDeleteRecord" :can-download="!!game.download" :favorite="game.favorite"
      @play="$emit('play')" @saves="$emit('saves')" @favorite="$emit('favorite')"
      @download="$emit('download')" @remove="$emit('remove')" @delete-record="$emit('deleteRecord')" />
    <div class="card-media">
      <GamePreview :name="game.name" :screenshot="game.screenshot" :load-local-screenshot="loadLocalScreenshot" />
      <div v-if="task" class="card-download" :class="{ failed: task.status === '失败' }">
        <span>{{ task.status === '失败' ? '下载失败' : task.status }}</span>
        <template v-if="task.status === '下载中' || task.status === '已暂停'">
          <span v-if="percent !== null">{{ percent }}%</span>
          <span v-else-if="task.progress">{{ (task.progress.received / 1048576).toFixed(1) }} MB</span>
          <span v-if="percent !== null" class="download-track" aria-hidden="true">
            <span :style="{ width: percent + '%' }"></span>
          </span>
        </template>
      </div>
      <span v-else-if="canContinue" class="card-continue">▶ 继续游戏</span>
      <span v-else-if="game.system !== 'psp' || game.local" class="card-play" aria-hidden="true"></span>
    </div>
    <div class="card-caption">
      <div class="card-title">
        <div ref="titleBox" class="title-box">
          <span ref="titleMeasure" class="title-measure" aria-hidden="true">{{ game.name }}</span>
          <h3 :title="game.name" :style="{ '--title-scale': titleScale }">{{ game.name }}</h3>
        </div>
        <span v-if="game.favorite" class="favorite-mark" role="img" aria-label="已收藏">★</span>
      </div>
      <div class="card-meta">
        <span class="platform-mark">{{ game.badge }}</span>
        <span v-if="game.system === 'psp'" class="local-mark" :class="{ 'missing-file': !game.local && !game.localStatusUnknown }"
          :title="game.fileName">{{ game.local ? '文件存在' : game.localStatusUnknown ? '文件状态待确认' : '文件缺失' }}</span>
        <span v-else-if="game.local" class="local-mark">本地</span>
        <span v-if="game.totalPlayTimeMs" class="play-time">{{ duration(game.totalPlayTimeMs) }}</span>
      </div>
      <div v-if="game.fileName" class="card-filename" :title="game.fileName">{{ game.fileName }}</div>
    </div>
  </article>
</template>

<style scoped>
.game-card {
  --ink: #bb2430;
  --shell: #c6c3bd;
  display: flex;
  flex-direction: column;
  min-width: 0;
  padding: 18px 10px 15px;
  border: 1px solid #817970;
  border-radius: 13px 13px 17px 17px;
  background:
    linear-gradient(90deg, #fff6, transparent 5%, transparent 94%, #0002),
    linear-gradient(#fff5, transparent 22%, #0001 90%, #0003), var(--shell);
  box-shadow: inset 0 2px 1px #fffc, inset 0 -4px 1px #0003, inset 0 0 0 3px #fff3, 0 3px 4px #4b310c40;
  transition: transform .14s;
}
.game-card[data-system="arcade"] { --ink: #df730c; }
.game-card[data-system="gba"] { --ink: #286fc9; }
.game-card[data-system="sfc"] { --ink: #098451; }
.game-card[data-system="psp"] { --ink: #783eba; }
.game-card[data-system="ps1"] { --ink: #126d82; }
.game-card::before {
  content: "";
  position: absolute;
  inset: 22% 1px auto;
  height: 30%;
  background: repeating-linear-gradient(#0003 0 2px, #fff6 2px 3px, transparent 3px 6px);
  z-index: -1;
}
.game-card::after {
  content: "";
  position: absolute;
  bottom: 0;
  left: 34%;
  width: 32%;
  height: 9px;
  background: linear-gradient(#0004, #fff4);
  clip-path: polygon(12% 0,88% 0,100% 100%,0 100%);
}
.game-card.gold {
  border-color: #946522;
  background:
    repeating-linear-gradient(0deg, #fff2 0 1px, #78440712 1px 2px, transparent 2px 4px),
    linear-gradient(115deg, #ba8536, #ffedac 22%, #dfae57 41%, #fff1be 66%, #b77a27 91%, #edca76);
}
.gold .favorite-mark { color: #c31928; -webkit-text-stroke-color: #841424; }
.game-card.crystal {
  --shell: var(--ink);
  border-color: #0005;
  background:
    radial-gradient(circle at 9px 9px,#533a20 1px,#f6d688 2px,#532d12 3px,transparent 4px),
    radial-gradient(circle at calc(100% - 9px) 9px,#533a20 1px,#f6d688 2px,#532d12 3px,transparent 4px),
    linear-gradient(110deg,#fffa,transparent 25%,#fff3 60%,transparent 75%),
    repeating-linear-gradient(90deg,#0003 0 3px, transparent 3px 7px) center 6px / 68% 11px no-repeat,
    var(--shell);
}
.crystal::after {
  left: 16%;
  width: 68%;
  height: 11px;
  clip-path: none;
  background: repeating-linear-gradient(90deg,#523814 0 2px,#e4a739 2px,#ffe390 7px);
  box-shadow: inset 0 2px 4px #321b08;
}
.card-media { position: relative; }
.game-card :deep(.game-preview) {
  aspect-ratio: var(--lobby-card-preview-ratio, 8 / 5);
  border-radius: 7px 7px 0 0;
  background: #201d1b;
}
.game-card :deep(.preview-placeholder) {
  gap: 4px;
  background: repeating-linear-gradient(#ffffff06 0 1px, transparent 1px 4px), #34312f;
  color: #eadcc4;
}
.game-card :deep(.preview-placeholder svg) { width: 40px; height: 27px; }
.game-card :deep(.preview-placeholder > span) { color: inherit; font-size: 11px; }
.game-card:focus-within { outline: 3px solid #cd1425; outline-offset: 1px; }
.game-card :deep(.game-launch:focus-visible) { outline: 2px solid #fff; outline-offset: -2px; }
@media (hover:hover) {
  .game-card:hover { transform: translateY(-2px); outline: 2px solid #a51823; }
}
.card-download {
  position: absolute;
  inset: auto 0 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 11px 7px 7px;
  background: linear-gradient(transparent, #101016eb 32%);
  color: #fff;
  font-size: clamp(11px, 1vw, 15px);
  font-weight: 650;
  font-variant-numeric: tabular-nums;
  pointer-events: none;
}
.card-download.failed { color: #ffb8ab; }
.download-track { position: absolute; inset: auto 0 0; height: 3px; background: #ffffff35; }
.download-track > span { display: block; height: 100%; background: var(--lobby-accent); }
.card-continue {
  position: absolute;
  bottom: 6px;
  left: 6px;
  border-radius: 6px;
  padding: 4px 7px;
  color: white;
  background: #bc1020;
  font-size: clamp(10px, .94vw, 14px);
  font-weight: 650;
  pointer-events: none;
}
.card-play {
  position: absolute;
  right: 8px;
  bottom: 8px;
  display: grid;
  width: 29px;
  height: 29px;
  place-items: center;
  border-radius: 50%;
  background: var(--lobby-accent);
  color: white;
  opacity: 0;
  pointer-events: none;
  transition: opacity .15s;
}
.card-play::after {
  content: '';
  margin-left: 2px;
  border-block: 5px solid transparent;
  border-left: 8px solid currentColor;
}
.game-card:has(.game-launch:focus-visible) .card-play { opacity: 1; }
@media (hover: hover) { .game-card:has(.game-launch:not(:disabled):hover) .card-play { opacity: 1; } }
.card-caption {
  flex: 1;
  min-width: 0;
  padding: 6px 7px;
  background: #fff5e2;
  border-radius: 0 0 6px 6px;
  box-shadow: 0 1px 2px #0005;
}
.card-meta::before {
  content: "";
  position: absolute;
  inset: 0 0 auto;
  height: 5px;
  background: linear-gradient(115deg, var(--ink) 80%, transparent 80%),
    repeating-linear-gradient(115deg,var(--ink) 0 5px, transparent 5px 7px);
  border-bottom: 1px solid var(--ink);
}
.card-title { display: flex; gap: 3px; align-items: center; min-width: 0; }
.title-box {
  position: relative;
  flex: 1;
  min-width: 0;
  overflow: hidden;
  white-space: nowrap;
  font-size: var(--lobby-card-title, clamp(13px, 1.25vw, 17px));
  font-weight: 850;
  font-optical-sizing: none;
  line-height: 1.35em;
}
.title-measure { position: absolute; visibility: hidden; width: max-content; }
.title-box h3 {
  margin: 0;
  font: inherit;
  font-size: max(12px, calc(1em * var(--title-scale)));
  overflow: hidden;
  text-overflow: ellipsis;
}
.card-meta { position: relative; padding-top: 9px; flex-wrap: wrap; display: flex; align-items: center; gap: 2px 6px; min-height: 17px; margin-top: 4px; font-size: .78em; }
.card-filename { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--lobby-muted); font-size: .78em; }
.platform-mark { overflow: hidden; color: var(--lobby-muted); text-overflow: ellipsis; white-space: nowrap; }
.favorite-mark { margin-left: auto; color: #ffc624; -webkit-text-stroke: 1px #55370d; font-size: 16px; line-height: 1; }
.local-mark { color: #12654c; white-space: nowrap; }
.local-mark.missing-file { color: #ad1821; }
.local-mark::before {
  content: '';
  display: inline-block;
  width: 5px;
  height: 5px;
  margin: 0 4px 2px 0;
  border-radius: 50%;
  background: currentColor;
}
.play-time { font-variant-numeric: tabular-nums; }
@media (prefers-reduced-motion: reduce) {
  .game-card, .card-play { transition: none; }
}
</style>
