<script setup lang="ts">
import { computed, ref } from 'vue'
import RemoteSelect from './RemoteSelect.vue'

const props = defineProps<{ presets: { save(slot: number): void; load(slot: number): boolean }; controls: { id: string; label: string }[]; selected: string; scale: number; hidden: boolean }>()
const controlOptions = computed(() => props.controls.map(control => ({ value: control.id, label: control.label })))
const emit = defineEmits<{ select: [id: string]; resize: [scale: number]; toggle: [] }>()
const slot = ref(1)
const result = ref('')
function preset(save: boolean) {
  try {
    if (save) {
      props.presets.save(slot.value)
      result.value = '已存入本机'
    } else result.value = props.presets.load(slot.value) ? '已载入草稿' : '预设为空'
  } catch { result.value = '预设读写失败' }
}
</script>

<template>
  <Teleport to=".layout-edit-tools">
    <div class="touch-layout-editor" data-layout-editor @pointerdown.stop @click.stop>
      <label>控件
        <RemoteSelect class="layout-select" :model-value="selected" :options="controlOptions" aria-label="选择触屏控件" @update:model-value="value => { if (value != null) emit('select', value) }" />
      </label>
      <label><span class="scale-value">大小 {{ Math.round(scale * 100) }}%</span>
        <input type="range" min="0.75" max="1.75" step="0.05" :value="scale" @input="emit('resize', Number(($event.target as HTMLInputElement).value))" />
      </label>
      <button v-if="selected !== 'dpad'" class="layout-button" type="button" :aria-pressed="hidden" @click="emit('toggle')">{{ hidden ? '显示按钮' : '隐藏按钮' }}</button>
      <details class="presets">
        <summary>布局预设 · 红框表示重叠</summary>
        <p>仅写入当前屏幕方向，覆盖所选预设。载入后点保存生效。</p>
        <div>
          <select v-model.number="slot" aria-label="布局预设" @change="result = ''">
            <option v-for="n in 3" :key="n" :value="n">预设 {{ n }}</option>
          </select>
          <button class="layout-button" type="button" @click="preset(false)">载入</button>
          <button class="layout-button" type="button" @click="preset(true)">写入预设</button>
          <span role="status">{{ result }}</span>
        </div>
      </details>
    </div>
  </Teleport>
</template>

<style scoped>
.presets { grid-column: 1 / -1; }
summary { cursor: pointer; }
.presets div { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; padding-top: 8px; }
select { height: 44px; background: var(--retro-key); color: inherit; border-radius: 6px; }
.touch-layout-editor { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; gap: 12px; min-width: 0; padding-top: 12px; border-top: 1px solid var(--retro-rule); color: var(--retro-ink); font: inherit; pointer-events: auto; }
label { display: flex; align-items: center; gap: 8px; white-space: nowrap; }
label:nth-child(2) { flex: 1; min-width: 0; }
.scale-value { min-width: 72px; font-variant-numeric: tabular-nums; }
.layout-select { box-sizing: border-box; height: 44px; min-width: 68px; padding: 0 8px; border: 1px solid var(--retro-border); border-radius: 6px; background: var(--retro-key); color: var(--retro-ink); font: inherit; }
input { flex: 1; min-width: 0; width: 100%; height: 44px; margin: 0; accent-color: var(--retro-red); }
:focus-visible { outline: 2px solid var(--retro-red); outline-offset: 2px; }
@media (max-width: 480px) {
  .touch-layout-editor { display: grid; grid-template-columns: 1fr auto; gap: 8px; }
  label:nth-child(2) { grid-column: 1 / -1; grid-row: 2; }
}
</style>
