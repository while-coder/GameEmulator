<script setup lang="ts">
import { useCardActionMenu } from './useCardActionMenu'

const props = withDefaults(defineProps<{ name: string; detail: string; disabled: boolean; busy: boolean; canStats?: boolean; canContinue?: boolean; canPlay?: boolean; canRemove: boolean; canDeleteRecord?: boolean; canDownload: boolean; favorite: boolean; removeLabel?: string }>(), { canPlay: true })
const emit = defineEmits<{ stats: []; start: []; play: []; remove: []; deleteRecord: []; download: []; favorite: []; saves: [] }>()
const { trigger, dialog, shown, position, openMenu, contextMenu, closeMenu, closed, click, pointerDown, pointerMove, pointerUp,
  cancelPointer, cancelPress, keyDown, keyUp, padDown, padUp } = useCardActionMenu(() => props.disabled, () => {
  if (props.canPlay === false) void openMenu()
  else emit('play')
})

function choose(action: 'stats' | 'start' | 'play' | 'remove' | 'deleteRecord' | 'download' | 'favorite' | 'saves') {
  closeMenu()
  if (!props.disabled) {
    trigger.value?.focus({ preventScroll: true })
    if (action === 'stats') emit('stats')
    else if (action === 'start') emit('start')
    else if (action === 'play') emit('play')
    else if (action === 'remove' && props.canRemove) emit('remove')
    else if (action === 'deleteRecord' && props.canDeleteRecord) emit('deleteRecord')
    else if (action === 'download' && props.canDownload) emit('download')
    else if (action === 'favorite') emit('favorite')
    else if (action === 'saves') emit('saves')
  }
}
</script>

<template>
  <button ref="trigger" class="game-launch" data-nav-primary data-nav-hold
    :disabled="disabled" :aria-label="canPlay === false ? `${name}：文件缺失，打开操作菜单` : `${canContinue ? '继续' : '开始'} ${name}；长按或右键打开操作菜单`"
    :title="`${name} · ${detail}\n右键 / 长按 / 菜单键：游戏操作`" :aria-busy="busy"
    aria-haspopup="dialog" :aria-expanded="shown"
    @click="click" @contextmenu.prevent.stop="contextMenu"
    @pointerdown="pointerDown" @pointermove="pointerMove" @pointerup="pointerUp"
    @pointercancel="cancelPointer" @pointerleave="cancelPointer" @blur="cancelPress"
    @keydown="keyDown" @keyup="keyUp" @nav-confirm-start="padDown" @nav-confirm-end="padUp" @nav-confirm-cancel="cancelPress" />
  <Teleport to="body">
    <dialog ref="dialog" class="game-card-menu" :style="position" aria-label="游戏操作"
      @cancel.prevent="closeMenu" @close="closed" @click="event => { if (event.target === dialog) closeMenu() }">
      <h2>{{ name }}</h2>
      <button v-if="canPlay !== false" type="button" @click="choose('play')">{{ canContinue ? '继续游戏' : '开始游戏' }}</button>
      <button v-if="canContinue" type="button" @click="choose('start')">从头开始</button>
      <button v-if="canDownload" type="button" @click="choose('download')">下载游戏</button>
      <button v-if="canStats" type="button" @click="choose('stats')">游玩详情</button>
      <button type="button" @click="choose('saves')">查看存档</button>
      <button type="button" :aria-pressed="favorite" @click="choose('favorite')">{{ favorite ? '取消收藏' : '收藏游戏' }}</button>
      <button v-if="canDeleteRecord" type="button" class="danger-action" @click="choose('deleteRecord')">从我的游戏移除</button>
      <button v-if="canRemove" type="button" class="danger-action" @click="choose('remove')">{{ removeLabel ?? '移除下载缓存' }}</button>
      <button type="button" class="cancel-menu" @click="closeMenu">取消</button>
    </dialog>
  </Teleport>
</template>

<style scoped>
.game-card-menu { width: min(300px, calc(100vw - 32px)); max-height: calc(100dvh - 32px); padding: 8px; border: 1px solid var(--retro-border); border-radius: 10px; background: var(--retro-panel); color: var(--retro-ink); box-shadow: 0 12px 36px #0008; }
.game-card-menu::backdrop { background: #0005; }
h2 { margin: 0; padding: 8px; font-size: 14px; line-height: 1.4; overflow-wrap: anywhere; }
.game-card-menu button { display: block; width: 100%; min-height: 44px; padding: 10px; border: 0; border-radius: 6px; background: transparent; color: inherit; font: inherit; font-size: 14px; text-align: left; cursor: pointer; }
.game-card-menu button:hover { background: var(--retro-hover); }
.game-card-menu .danger-action { color: var(--retro-danger); }
.game-card-menu .cancel-menu { border-top: 1px solid var(--retro-rule); border-radius: 0 0 6px 6px; color: var(--retro-muted); }
</style>
