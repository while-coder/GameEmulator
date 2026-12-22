<script setup lang="ts">
import { ref } from 'vue'
defineProps<{ busy?: boolean; message?: string; cheats?: boolean; cover?: boolean }>()
defineEmits<{ resume: []; save: []; load: []; cover: []; cheats: []; settings: []; exit: [] }>()
const panel = ref<HTMLElement | null>(null)
defineExpose({ panel })
</script>

<template>
  <div ref="panel" class="pause-menu">
    <fieldset class="pause-menu-actions" :disabled="busy">
      <button type="button" class="s-button pause-resume" @click="$emit('resume')">继续游戏</button>
      <button type="button" class="s-button" @click="$emit('save')">保存进度</button>
      <button type="button" class="s-button pause-load" @click="$emit('load')">读取进度</button>
      <button type="button" class="s-button" @click="$emit('settings')">设置</button>
      <button v-if="cheats" type="button" class="s-button" @click="$emit('cheats')">金手指</button>
      <button v-if="cover" type="button" class="s-button pause-cover" @click="$emit('cover')">用当前画面作封面</button>
      <button type="button" class="s-button" @click="$emit('exit')">返回游戏库</button>
    </fieldset>
    <p v-if="message" role="status" class="pause-message">{{ message }}</p>
    <p class="pause-hint">按 Esc、手柄 Home 或返回键继续游戏</p>
  </div>
</template>

<style scoped>
.pause-menu { display: flex; flex-direction: column; gap: 12px; }
.pause-menu-actions {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
  min-width: 0;
  margin: 0;
  padding: 0;
  border: 0;
}
.pause-menu-actions .s-button {
  box-sizing: border-box;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  min-height: 46px;
  padding: 6px 8px;
  border: 1px solid #4c4158;
  border-radius: 9px;
  background: #26212e;
  color: #f4eff8;
  font: inherit;
  font-size: 14px;
  font-weight: 600;
  white-space: normal;
  cursor: pointer;
}
.pause-menu-actions .s-button:not(.pause-resume):is(:hover, :focus):not(:disabled) {
  --player-focus-shadow: inset 0 0 0 2px #ffe5b7;
  border-color: #8f795d;
  background: #362c3c;
}
.pause-menu-actions .pause-resume {
  grid-column: 1 / -1;
  gap: 9px;
  min-height: 50px;
  border-color: #e3b56c;
  background: #f5c77f;
  color: #2e2012;
  font-size: 15px;
  font-weight: 700;
}
.pause-resume::before {
  content: '';
  border-block: 6px solid transparent;
  border-left: 9px solid currentColor;
}
.pause-menu-actions .pause-resume:is(:hover, :focus):not(:disabled) { background: #ffd79a; }
.pause-menu-actions .pause-resume:focus { --player-focus-shadow: inset 0 0 0 2px #50371d; }
.pause-menu-actions .s-button:disabled { opacity: .58; cursor: default; }
.pause-message, .pause-hint { margin: 0; text-align: center; font-size: 12px; color: #b8afc3; overflow-wrap: anywhere; }
.pause-message { padding: 7px 10px; border: 1px solid #504257; border-radius: 8px; background: #282131; color: #e7dceb; }
@media (max-height: 500px) and (orientation: landscape) {
  .pause-menu { gap: 8px; }
  .pause-menu-actions .s-button { min-height: 40px; }
  .pause-menu-actions .pause-resume { min-height: 44px; }
}
</style>
