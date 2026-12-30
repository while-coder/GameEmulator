<script setup lang="ts">
import type { TouchOptions } from './touchStick'
defineProps<{ options: TouchOptions }>()
const sliders = [
  ['landscape', '横屏不透明度', 20, 100, 5],
  ['portrait', '竖屏不透明度', 20, 100, 5],
  ['deadZone', '方向死区', 5, 22, 0.5],
] as const
const switches = [['stabilize', '方向防抖'], ['floating', '浮动摇杆'], ['fade', '空闲时淡化'], ['vibrate', '触摸振动']] as const
const canVibrate = typeof navigator.vibrate === 'function'
</script>

<template>
  <details class="touch-options">
    <summary>摇杆手感与透明度</summary>
    <label v-for="[key, name, min, max, step] in sliders" :key="key">
      {{ name }}<input v-model.number="options[key]" type="range" :min="min" :max="max" :step="step" /><output>{{ options[key] }}%</output>
    </label>
    <div class="switches">
      <template v-for="[key, name] in switches" :key="key">
        <label v-if="key !== 'vibrate' || canVibrate"><input v-model="options[key]" type="checkbox" />{{ name }}</label>
      </template>
    </div>
    <p>方向死区越小，轻推越灵敏。开启浮动后，在摇杆区域按下的位置就是中心。</p>
  </details>
</template>

<style scoped>
.touch-options { box-sizing: border-box; width: 100%; padding: 0 clamp(12px, 2vw, 18px); font-size: 14px; }
summary { cursor: pointer; padding: 12px 0; }
label { display: flex; align-items: center; gap: 10px; min-height: 44px; }
input { accent-color: var(--retro-red); }
input[type=range] { min-width: 50px; flex: 1; height: 40px; touch-action: pan-y; }
output { width: 4em; text-align: right; }
.switches { display: grid; grid-template-columns: repeat(auto-fit,minmax(126px,1fr)); }
p { margin: 4px 0; opacity: .8; font-size: 13px; }
</style>
