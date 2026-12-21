<script setup lang="ts">
import { computed } from 'vue'
import { getGamePreview } from '../../../console/src/store'
import GameCardActions from '../../../player-ui/GameCardActions.vue'
import GamePreview from '../../../player-ui/GamePreview.vue'
import type { LobbyGame } from './useLobbyLibrary'

const props = defineProps<{ game: LobbyGame; focusId: string; disabled: boolean; canDeleteRecord: boolean }>()
defineEmits<{ play: []; saves: []; download: []; remove: []; deleteRecord: [] }>()
const loadLocalScreenshot = computed(() => {
  const { system, key } = props.game
  return () => getGamePreview(system, key)
})
</script>

<template>
  <article class="game-card" data-nav-cell :data-lobby-focus="focusId">
    <GameCardActions :name="game.name" :detail="game.badge" :disabled="disabled" :busy="false"
      :can-play="game.system !== 'psp' || game.local" :remove-label="game.system === 'psp' ? '移除导入文件' : undefined"
      :can-remove="!!game.removeCache" :can-delete-record="canDeleteRecord" :can-download="!!game.download" :favorite="game.favorite"
      @play="$emit('play')" @saves="$emit('saves')" @favorite="game.toggleFavorite"
      @download="$emit('download')" @remove="$emit('remove')" @delete-record="$emit('deleteRecord')" />
    <div class="card-media">
      <GamePreview :game-key="game.key" :name="game.name" :screenshot="game.screenshot" :load-local-screenshot="loadLocalScreenshot" />
      <span v-if="game.system !== 'psp' || game.local" class="card-play" aria-hidden="true"></span>
    </div>
    <div class="card-caption">
      <h3>{{ game.name }}</h3>
      <div v-if="game.fileName" class="card-filename" :title="game.fileName">{{ game.fileName }}</div>
      <div class="card-meta">
        <span class="platform-mark">{{ game.badge }}</span>
      <span v-if="game.system === 'psp'" class="local-mark" :class="{ 'missing-file': !game.local && !game.localStatusUnknown }"
          :title="game.fileName">{{ game.local ? '文件存在' : game.localStatusUnknown ? '文件状态待确认' : '文件缺失' }}</span>
        <span v-else-if="game.local" class="local-mark">本地</span>
        <span v-if="game.favorite" class="favorite-mark" role="img" aria-label="已收藏">★</span>
      </div>
    </div>
  </article>
</template>

<style scoped>
.game-card {
  display: flex;
  flex-direction: column;
  min-width: 0;
  border: 1px solid var(--lobby-border);
  border-radius: 12px;
  background: var(--lobby-surface);
  transition: border-color .15s, background-color .15s;
}
.game-card:hover { border-color: var(--lobby-border-hover); }
.game-card:has(.game-launch:focus-visible) { border-color: var(--lobby-accent); background: var(--lobby-surface-hover); }
.card-media { position: relative; }
.game-card :deep(.game-preview) {
  aspect-ratio: var(--lobby-card-preview-ratio, 8 / 5);
  border-radius: 11px 11px 0 0;
  background: radial-gradient(ellipse at center, #292730, #15141a 78%);
}
.game-card :deep(.preview-placeholder) {
  gap: 6px;
  background: radial-gradient(ellipse at 50% 64%, #27252f, #1b1a21 80%);
  color: #8c829b;
}
.game-card :deep(.preview-placeholder svg) { width: 40px; height: 27px; }
.game-card :deep(.preview-placeholder > span) { color: var(--lobby-muted); font-size: 11px; }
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
  color: #231a10;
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
.card-caption { padding: 8px 10px 9px; border-top: 1px solid var(--lobby-border); }
.card-caption h3 {
  margin: 0;
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: var(--lobby-card-title-lines, 1);
  overflow: hidden;
  overflow-wrap: anywhere;
  font-size: var(--lobby-card-title, clamp(13px, 1.25vw, 17px));
  font-weight: 650;
  line-height: 1.35;
}
.card-meta { display: flex; align-items: center; gap: 7px; min-height: 17px; margin-top: 4px; font-size: .78em; }
.card-filename { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--lobby-muted); font-size: .78em; }
.platform-mark { overflow: hidden; color: var(--lobby-muted); text-overflow: ellipsis; white-space: nowrap; }
.favorite-mark { margin-left: auto; color: var(--lobby-accent); }
.local-mark { color: #a0dcc4; white-space: nowrap; }
.local-mark.missing-file { color: #ffb4a8; }
.local-mark::before {
  content: '';
  display: inline-block;
  width: 5px;
  height: 5px;
  margin: 0 4px 2px 0;
  border-radius: 50%;
  background: currentColor;
}
@media (prefers-reduced-motion: reduce) {
  .game-card, .card-play { transition: none; }
}
</style>
