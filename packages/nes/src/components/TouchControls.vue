<script setup lang="ts">
import SButton from '@qingfeng346/ui-kit/components/button/SButton.vue'
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { PadButton, settings, type TouchLayout, type TouchLayoutGroup } from '../emulator/settings'

import TouchStick from '../../../player-ui/TouchStick.vue'
import TouchLayoutEditor from '../../../player-ui/TouchLayoutEditor.vue'
import { useTouchLayout } from '../../../player-ui/useTouchLayout'

const props = defineProps<{ disabled?: boolean; menuDisabled?: boolean; canSave?: boolean; editing?: boolean; layout?: TouchLayout }>()
const emit = defineEmits<{ press: [PadButton]; release: [PadButton]; menu: []; quickSave: [] }>()

const editableControls: { id: TouchLayoutGroup; label: string }[] = [{ id: 'dpad', label: '摇杆' }, { id: 'a', label: 'A' }, { id: 'b', label: 'B' }, { id: 'turboA', label: '连A' }, { id: 'turboB', label: '连B' }]
const { controlsRef, surfaceStyle, presets, detached, selected, selectedLayout, positionStyle, startLayoutDrag, moveLayoutDrag,
  endLayoutDrag, suppressEditClick, resizeSelected, toggleSelected } = useTouchLayout(settings, props, editableControls, releaseAll, () => settings.touchOptions, 'nes')

const directionButtons = { up: PadButton.Up, down: PadButton.Down, left: PadButton.Left, right: PadButton.Right }
const buttonPointers = new Map<number, { pad: PadButton; element: HTMLElement }>()
function releaseCapture(element: HTMLElement | null, pointerId: number) {
  if (element?.hasPointerCapture(pointerId)) element.releasePointerCapture(pointerId)
}

/** 按键热区外扩:补偿圆形按键命中的圆角缺口与手指落点偏差。 */
const BUTTON_HOTZONE = 6

/** 按下点是否落在任一实体按键(A/B/连发/Select/Start/菜单)的热区内。 */
function overButton(clientX: number, clientY: number): boolean {
  for (const el of controlsRef.value?.querySelectorAll<HTMLElement>('.akey, .fkey') ?? []) {
    if (getComputedStyle(el).visibility === 'hidden') continue
    const r = el.getBoundingClientRect()
    if (clientX >= r.left - BUTTON_HOTZONE && clientX <= r.right + BUTTON_HOTZONE
      && clientY >= r.top - BUTTON_HOTZONE && clientY <= r.bottom + BUTTON_HOTZONE) return true
  }
  return false
}

function onBtnDown(e: PointerEvent, pad: PadButton) {
  if (props.editing || props.disabled || settings.misc.touchPad === 'never' || e.button !== 0 || buttonPointers.has(e.pointerId)) return
  const element = e.currentTarget as HTMLElement
  e.preventDefault()
  element.setPointerCapture(e.pointerId)
  const alreadyPressed = Array.from(buttonPointers.values()).some(value => value.pad === pad)
  buttonPointers.set(e.pointerId, { pad, element })
  if (!alreadyPressed) emit('press', pad)
}
function onBtnUp(e: PointerEvent) {
  const pointer = buttonPointers.get(e.pointerId)
  if (!pointer) return
  buttonPointers.delete(e.pointerId)
  if (!Array.from(buttonPointers.values()).some(value => value.pad === pointer.pad)) emit('release', pointer.pad)
  releaseCapture(pointer.element, e.pointerId)
}
function onPointerEnd(e: PointerEvent) {
  endLayoutDrag(e)
  onBtnUp(e)
}
function releaseAll() {
  endLayoutDrag()
  const pointers = Array.from(buttonPointers.entries())
  buttonPointers.clear()
  for (const pad of new Set(pointers.map(([, value]) => value.pad))) emit('release', pad)
  for (const [pointerId, { element }] of pointers) releaseCapture(element, pointerId)
}
function onVisibilityChange() {
  if (document.hidden) releaseAll()
}
watch(() => [props.disabled, settings.misc.touchPad], releaseAll, { flush: 'sync' })
onMounted(() => {
  window.addEventListener('pointerup', onPointerEnd, true)
  window.addEventListener('pointercancel', onPointerEnd, true)
  window.addEventListener('blur', releaseAll)
  window.addEventListener('resize', releaseAll)
  document.addEventListener('visibilitychange', onVisibilityChange)
})
onBeforeUnmount(() => {
  releaseAll()
  window.removeEventListener('pointerup', onPointerEnd, true)
  window.removeEventListener('pointercancel', onPointerEnd, true)
  window.removeEventListener('blur', releaseAll)
  window.removeEventListener('resize', releaseAll)
  document.removeEventListener('visibilitychange', onVisibilityChange)
})
</script>

<template>
  <div ref="controlsRef" :style="surfaceStyle" class="touch-controls" :class="editing ? 'always editing' : settings.misc.touchPad"
    @pointerdown.capture="startLayoutDrag" @pointermove.capture="moveLayoutDrag"
    @lostpointercapture="endLayoutDrag" @click.capture="suppressEditClick">
    <TouchLayoutEditor v-if="editing" :presets="presets" :controls="editableControls" :selected="selected" :scale="selectedLayout?.scale ?? 1" :hidden="selectedLayout?.hidden ?? false"
      @select="selected = $event" @resize="resizeSelected" @toggle="toggleSelected" />
    <TouchStick class="dpad" data-game-control data-layout-group="dpad" :style="positionStyle('dpad')" :options="settings.touchOptions"
      :editing="editing" :disabled="disabled || settings.misc.touchPad === 'never'" :blocked="event => overButton(event.clientX, event.clientY)"
      @input="(direction, down) => down ? emit('press', directionButtons[direction]) : emit('release', directionButtons[direction])" />

    <!-- 横屏分列于摇杆和 A/B 上方，竖屏保持一行。 -->
    <div class="fn">
      <div class="fn-group fn-left" aria-label="菜单和快存" data-layout-group="functionsLeft" :style="positionStyle('functionsLeft')">
      <SButton class="fkey system-key" :disabled="!editing && menuDisabled" aria-label="打开设置菜单" @click="emit('menu')">菜单</SButton>
      <SButton class="fkey system-key" :disabled="!editing && !canSave" aria-label="快速存档" @click="emit('quickSave')">快存</SButton>

      </div>
      <div class="fn-group fn-right" aria-label="SELECT 和 START" data-game-control data-layout-group="functionsRight" :style="positionStyle('functionsRight')">
      <button
        :disabled="!editing && disabled"
        class="fkey"
        @pointerdown="onBtnDown($event, PadButton.Select)"
        @pointerup="onBtnUp"
        @pointercancel="onBtnUp"
        @lostpointercapture="onBtnUp"
        @contextmenu.prevent
      >
        SELECT
      </button>
      <button
        :disabled="!editing && disabled"
        class="fkey"
        @pointerdown="onBtnDown($event, PadButton.Start)"
        @pointerup="onBtnUp"
        @pointercancel="onBtnUp"
        @lostpointercapture="onBtnUp"
        @contextmenu.prevent
      >
        START
      </button>

      </div>
    </div>

    <!-- 右：A/B 平排，每列上方为对应的连发键 -->
    <div class="actions" data-game-control :class="{detached}" :style="positionStyle('actions')">
      <div class="col col-b">
        <button
          :disabled="!editing && disabled"
          class="akey turbo"
          data-layout-group="turboB" data-layout-button :style="positionStyle('turboB')"
          @pointerdown="onBtnDown($event, PadButton.TurboB)"
          @pointerup="onBtnUp"
          @pointercancel="onBtnUp"
          @lostpointercapture="onBtnUp"
          @contextmenu.prevent
        >
          连B
        </button>
        <button
          :disabled="!editing && disabled"
          class="akey ab b"
          data-layout-group="b" data-layout-button :style="positionStyle('b')"
          @pointerdown="onBtnDown($event, PadButton.B)"
          @pointerup="onBtnUp"
          @pointercancel="onBtnUp"
          @lostpointercapture="onBtnUp"
          @contextmenu.prevent
        >
          B
        </button>
      </div>
      <div class="col col-a">
        <button
          :disabled="!editing && disabled"
          class="akey turbo"
          data-layout-group="turboA" data-layout-button :style="positionStyle('turboA')"
          @pointerdown="onBtnDown($event, PadButton.TurboA)"
          @pointerup="onBtnUp"
          @pointercancel="onBtnUp"
          @lostpointercapture="onBtnUp"
          @contextmenu.prevent
        >
          连A
        </button>
        <button
          :disabled="!editing && disabled"
          class="akey ab a"
          data-layout-group="a" data-layout-button :style="positionStyle('a')"
          @pointerdown="onBtnDown($event, PadButton.A)"
          @pointerup="onBtnUp"
          @pointercancel="onBtnUp"
          @lostpointercapture="onBtnUp"
          @contextmenu.prevent
        >
          A
        </button>
      </div>
    </div>
  </div>
  <SButton
    v-if="!editing && settings.misc.touchPad === 'never'"
    class="fkey system-key menu-entry"
    :disabled="!editing && menuDisabled"
    aria-label="打开设置菜单"
    @click="emit('menu')"
  >
    菜单
  </SButton>
</template>

<style scoped>
.touch-controls {
  min-width: 0;
  display: none;
  pointer-events: none;
  user-select: none;
  -webkit-user-select: none;
  -webkit-touch-callout: none;
}
.menu-entry {
  display: none;
}
/* 默认按主要输入设备显示；always 在桌面也显示完整手柄。 */
.touch-controls {
  position: absolute;
  inset: 0;
  z-index: 5;
  --pad-size: clamp(132px, 20vw, 168px);
  --action-size: clamp(52px, 8vw, 68px);
}
.touch-controls.always { display: block; }
.dpad {
  position: absolute;
  left: 8px;
  top: 50%;
  transform: translateY(-50%);
}
.actions {
  position: absolute;
  right: 8px;
  top: 50%;
  transform: translateY(-50%);
}
.fn {
  position: absolute;
  bottom: 4px;
  left: 50%;
  transform: translateX(-50%);
}
.fn-group { display: flex; gap: 8px; width: clamp(112px, calc(50vw - 32px), 176px); }
.fn-group .fkey { flex: 1; min-width: 0; width: 0; }
.touch-controls.editing { pointer-events: auto; }
.editing [data-layout-group] { outline: 2px dashed #80b8ff; outline-offset: 4px; cursor: grab; touch-action: none; pointer-events: auto; }
.editing [data-layout-group]:active { cursor: grabbing; }
.editing .fn-group button { pointer-events: none; }
@media (orientation: landscape) {
  .dpad,
  .actions {
    top: auto;
    bottom: 56px;
    transform: none;
  }
  .fn { position: static; inset: auto; transform: none; }
  .fn-group {
    position: absolute;
    display: flex;
    gap: 8px;
  }
  .fn-left {
    left: 8px;
    bottom: calc(56px + var(--pad-size) + 32px);
    width: var(--pad-size);
  }
  .fn-right {
    right: 8px;
    bottom: calc(56px + var(--action-size) * 2 + clamp(8px, 2.2vw, 12px) + 32px);
    width: calc(var(--action-size) * 2 + clamp(8px, 2.5vw, 16px));
  }
  .fn-group .fkey { flex: 1; min-width: 0; width: 0; }
}
@media (pointer: coarse) {
  .menu-entry {
    display: block;
    position: absolute;
    top: 8px;
    right: 8px;
    z-index: 5;
  }
  .touch-controls:not(.never) { display: block; }
}
@media (orientation: portrait) {
  .touch-controls.always { display: grid; }
  .touch-controls {
    position: relative;
    inset: auto;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    /* 拖动后按键脱离文档流，仍保留原来的第二行高度。 */
    grid-template-rows: 44px max(var(--pad-size), calc(var(--action-size) * 2 + clamp(8px, 2.2vw, 12px)));
    align-content: center;
    gap: 16px clamp(16px, 5vw, 24px);
    width: 100%;
    padding: 12px clamp(16px, 5vw, 24px);
    height: 100%;
    min-height: 0;
    --pad-size: clamp(132px, 40vw, 180px);
    --action-size: clamp(56px, 17vw, 76px);
  }
  .dpad {
    position: relative;
    grid-column: 1;
    grid-row: 2;
    place-self: center start;
    left: auto;
    top: auto;
    bottom: auto;
    transform: none;
  }
  .actions {
    position: relative;
    grid-column: 2;
    grid-row: 2;
    place-self: center end;
    right: auto;
    top: auto;
    bottom: auto;
    transform: none;
  }
  .fn {
    position: static;
    grid-column: 1 / -1;
    grid-row: 1;
    transform: none;
    justify-content: space-around;
  }
  .fn-left { margin-right: auto; }
  .fn-right { margin-left: auto; }
}
@media (pointer: coarse) and (orientation: portrait) {
  .touch-controls:not(.never) { display: grid; }
}

/* ===== SELECT / START ===== */
.fn {
  display: flex;
  gap: clamp(10px, 3vw, 16px);
  pointer-events: none;
}
.fkey {
  pointer-events: auto;
  touch-action: none;
  border: none;
  width: clamp(52px, 16vw, 80px);
  flex-shrink: 0;
  height: 44px;
  border-radius: 15px;
  background: rgba(58, 58, 58, 0.85);
  color: #eee;
  font-size: 12px;
}
.fkey:disabled { opacity: 0.45; }
.system-key { background: rgba(47, 107, 216, 0.85); touch-action: manipulation; }
.fkey:focus-visible { outline: 2px solid #4ea1ff; outline-offset: 2px; }
.fkey:active {
  background: rgba(90, 90, 90, 0.95);
}

/* ===== A / B：等尺寸两行两列 ===== */
.actions {
  display: flex;
  align-items: flex-end;
  gap: clamp(8px, 2.5vw, 16px);
  flex: 0 0 auto;
  pointer-events: none;
}
.col {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: clamp(8px, 2.2vw, 12px);
  pointer-events: none;
}
.akey {
  width: var(--action-size);
  height: var(--action-size);
  border-radius: 50%;
  pointer-events: auto;
  touch-action: none;
  border: none;
  color: #fff;
}
.akey:active {
  filter: brightness(1.3);
}
.ab {
  background: #c0392b;
  font-size: clamp(18px, 5vw, 22px);
  font-weight: 700;
}
.turbo {
  background: #d98324;
  font-size: clamp(11px, 3vw, 13px);
}
</style>

<style scoped>
.detached, .detached .col { display: contents; }
.editing [data-layout-button] { pointer-events: auto; }
.editing [data-layout-button]:focus-visible { outline: 3px solid #fff; }
</style>
