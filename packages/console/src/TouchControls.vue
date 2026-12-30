<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { useTouchLayout } from '../../player-ui/useTouchLayout'
import type { TouchOptions } from '../../player-ui/touchStick'
import TouchStick from '../../player-ui/TouchStick.vue'
import TouchLayoutEditor from '../../player-ui/TouchLayoutEditor.vue'
import type { TouchControlLayout } from '../../player-ui/touchLayout'
import { PSP_BUTTON_LABELS, type Action } from './systems'

const props = defineProps<{ options: TouchOptions; system: string; actions: Action[]; psp?: boolean; ps1?: boolean; editing: boolean; layout: Record<'portrait' | 'landscape', Partial<Record<string, TouchControlLayout>>> }>()
const emit = defineEmits<{ input: [action: Action, down: boolean]; analog: [x: number, y: number] }>()
const label = (action: Action) => ((props.psp || props.ps1) && PSP_BUTTON_LABELS[action]) || action.toUpperCase()
const buttons = props.actions.filter(action => !['up', 'down', 'left', 'right'].includes(action))
const controls = [{ id: 'dpad', label: '八方向摇杆' }, ...(props.psp ? [{ id: 'analog', label: '模拟摇杆' }] : []), ...buttons.map(action => ({ id: action, label: label(action) }))]
const active = new Map<number, Action>()
const pressed = ref(new Set<Action>())
function releaseAll() {
  for (const action of pressed.value) emit('input', action, false)
  active.clear()
  pressed.value = new Set()
}
function down(event: PointerEvent, action: Action) {
  if (props.editing || event.button !== 0) return
  event.preventDefault()
  ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
  active.set(event.pointerId, action); pressed.value = new Set(active.values()); emit('input', action, true)
}
function up(event: PointerEvent) {
  const action = active.get(event.pointerId)
  active.delete(event.pointerId); pressed.value = new Set(active.values())
  if (action && !pressed.value.has(action)) emit('input', action, false)
}
const { controlsRef, surfaceStyle, presets, selected, selectedLayout, positionStyle, startLayoutDrag, moveLayoutDrag, endLayoutDrag, suppressEditClick, resizeSelected, toggleSelected } = useTouchLayout(
  { get touchLayout() { return props.layout } }, props, controls, releaseAll, () => props.options, props.system,
)
function visibilityChanged() { if (document.hidden) releaseAll() }
onMounted(() => {
  window.addEventListener('blur', releaseAll)
  window.addEventListener('resize', releaseAll)
  document.addEventListener('visibilitychange', visibilityChanged)
})
onBeforeUnmount(() => {
  releaseAll()
  window.removeEventListener('blur', releaseAll)
  window.removeEventListener('resize', releaseAll)
  document.removeEventListener('visibilitychange', visibilityChanged)
})
</script>

<template>
  <div ref="controlsRef" :style="surfaceStyle" class="console-touch" :class="{ editing, psp }" @pointerdown.capture="startLayoutDrag" @pointermove="moveLayoutDrag" @pointerup="endLayoutDrag" @pointercancel="endLayoutDrag" @click.capture="suppressEditClick" @contextmenu.prevent>
    <TouchStick class="console-dpad" data-layout-group="dpad" :style="positionStyle('dpad')" :options="options" :editing="editing"
      @input="(action, down) => emit('input', action, down)" />
    <TouchStick v-if="psp" class="console-analog" data-layout-group="analog" analog :style="positionStyle('analog')" :options="options" :editing="editing"
      @analog="(x, y) => emit('analog', x, y)" />
    <button v-for="action in buttons" :key="action" type="button" :data-layout-group="action" :class="['console-touch-button', action, { pressed: pressed.has(action) }]" :style="positionStyle(action)" @pointerdown="down($event, action)" @pointerup="up" @pointercancel="up" @lostpointercapture="up">{{ label(action) }}</button>
    <TouchLayoutEditor v-if="editing" :presets="presets" :controls="controls" :selected="selected" :scale="selectedLayout?.scale ?? 1" :hidden="!!selectedLayout?.hidden" @select="selected = $event" @resize="resizeSelected" @toggle="toggleSelected" />
  </div>
</template>
