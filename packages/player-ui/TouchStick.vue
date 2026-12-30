<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { readStick, type Direction, type TouchOptions } from './touchStick'

const props = defineProps<{ options: TouchOptions; analog?: boolean; disabled?: boolean; editing?: boolean; blocked?: (event: PointerEvent) => boolean }>()
const emit = defineEmits<{ input: [direction: Direction, down: boolean]; analog: [x: number, y: number] }>()
const offset = ref({ x: 0, y: 0 })
const shift = ref({ x: 0, y: 0 })
const sector = ref(-1)
let held: readonly Direction[] = []
let contact: { id: number; element: HTMLElement; x: number; y: number; width: number } | undefined

function update(next: readonly Direction[]) {
  for (const key of held) if (!next.includes(key)) emit('input', key, false)
  for (const key of next) if (!held.includes(key)) emit('input', key, true)
  held = next
}
function move(event: PointerEvent) {
  if (!contact || event.pointerId !== contact.id) return
  if (!event.buttons) return release()
  const sample = readStick(event.clientX - contact.x, event.clientY - contact.y, contact.width, props.options, sector.value, !!props.analog)
  offset.value = { x: sample.x, y: sample.y }
  if (props.analog) emit('analog', sample.x, sample.y)
  else if (sample.sector !== sector.value) {
    sector.value = sample.sector
    update(sample.directions)
  }
}
function start(event: PointerEvent) {
  if (props.editing || props.disabled || event.button !== 0 || props.blocked?.(event)) return
  if (contact && contact.id !== event.pointerId && contact.element.hasPointerCapture(contact.id)) return
  release()
  const element = event.currentTarget as HTMLElement
  const rect = element.getBoundingClientRect()
  const cx = rect.left + rect.width / 2, cy = rect.top + rect.height / 2
  const x = props.options.floating ? event.clientX : cx
  const y = props.options.floating ? event.clientY : cy
  event.preventDefault()
  element.setPointerCapture(event.pointerId)
  contact = { id: event.pointerId, element, x, y, width: rect.width }
  shift.value = { x: x - cx, y: y - cy }
  move(event)
}
function release() {
  if (!contact) return
  const { id, element } = contact
  contact = undefined
  if (element.hasPointerCapture(id)) element.releasePointerCapture(id)
  sector.value = -1
  offset.value = shift.value = { x: 0, y: 0 }
  if (props.analog) emit('analog', 0, 0)
  else update([])
}
function end(event: PointerEvent) { if (event.pointerId === contact?.id) release() }
function visibilityChanged() { if (document.hidden) release() }
watch(() => [props.disabled, props.editing], release, { flush: 'sync' })
onMounted(() => {
  window.addEventListener('blur', release)
  window.addEventListener('resize', release)
  window.addEventListener('pointerup', end, true)
  window.addEventListener('pointercancel', end, true)
  document.addEventListener('visibilitychange', visibilityChanged)
})
onBeforeUnmount(() => {
  release()
  window.removeEventListener('blur', release)
  window.removeEventListener('resize', release)
  window.removeEventListener('pointerup', end, true)
  window.removeEventListener('pointercancel', end, true)
  document.removeEventListener('visibilitychange', visibilityChanged)
})
</script>

<template>
  <div class="touch-stick" :class="{ active: analog ? !!(offset.x || offset.y) : sector >= 0, analog }"
    role="group" :aria-label="analog ? '模拟摇杆' : '八方向摇杆'" :aria-disabled="disabled"
    @pointerdown="start" @pointermove="move" @lostpointercapture="end" @contextmenu.prevent>
    <span class="stick-base" aria-hidden="true" :style="{ transform: `translate(${shift.x}px, ${shift.y}px)` }">
      <span class="stick-guide" />
      <template v-if="!analog">
        <i v-for="index in 8" :key="index" :class="{ lit: sector === index - 1 }" :style="{ transform: `rotate(${(index - 1) * 45}deg)` }" />
      </template>
      <span class="stick-knob" :style="{ transform: `translate(${offset.x * 64}%, ${offset.y * 64}%)` }" />
    </span>
  </div>
</template>

<style scoped>
.touch-stick { border-radius: 50%; pointer-events: auto; touch-action: none; }
.touch-stick::before { content: ''; position: absolute; inset: -5px; border-radius: 50%; }
.stick-base, .stick-guide, .stick-knob, i { position: absolute; border-radius: 50%; pointer-events: none; }
.stick-base {
  inset: 0;
  border: 2px solid #555;
  background: radial-gradient(circle, #343434 0 48%, #252525 49% 100%);
  box-shadow: inset 0 2px 10px #0008;
}
.stick-guide { inset: 12%; border: 1px dashed #737373; }
i { inset: 4%; }
i::after { content: ''; position: absolute; right: 0; top: calc(50% - 2px); width: 5%; height: 4px; border-radius: 4px; background: #888; }
i.lit::after { background: #aad0ff; box-shadow: 0 0 5px #80b8ff; }
.stick-knob {
  inset: 28%;
  border: 1px solid #999;
  background: radial-gradient(circle at 35% 30%, #858585, #454545);
  box-shadow: 0 4px 10px #0009;
}
.analog .stick-guide { border-style: solid; }
.analog .stick-knob::after { content: ''; position: absolute; inset: 22%; border-radius: 50%; border: 1px solid #ffffff55; }
.active .stick-knob { border-color: #aad0ff; background: radial-gradient(circle at 35% 30%, #8aa6c9, #455b78); }
</style>
