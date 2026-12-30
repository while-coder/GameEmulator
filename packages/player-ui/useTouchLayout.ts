import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch, type CSSProperties } from 'vue'
import { layoutPresets, layoutRects, markOverlaps } from './touchEditor'
import type { TouchOptions } from './touchStick'
import type { TouchControlLayout } from './touchLayout'

export function useTouchLayout<K extends string>(
  settings: { touchLayout: Record<'portrait' | 'landscape', Partial<Record<K, TouchControlLayout>>> },
  props: { editing?: boolean; layout?: Record<'portrait' | 'landscape', Partial<Record<K, TouchControlLayout>>> },
  controls: { id: K; label: string }[],
  releaseAll: () => void,
  options: () => TouchOptions,
  system: string,
) {
  const controlsRef = ref<HTMLElement | null>(null)
  const orientation = ref<'portrait' | 'landscape'>('landscape')
  const layout = computed(() => (props.layout ?? settings.touchLayout)[orientation.value])
  const presets = layoutPresets(system, () => orientation.value, () => layout.value, () => controlsRef.value)
  const idle = ref(false)
  const contacts = new Set<number>()
  let timer: ReturnType<typeof setTimeout> | undefined
  const surfaceStyle = computed<CSSProperties>(() => ({
    opacity: props.editing ? 1 : options()[orientation.value] / 100 * (idle.value && options().fade ? 0.35 : 1),
    transition: idle.value ? 'opacity 400ms' : 'none',
  }))
  function scheduleFade() {
    clearTimeout(timer)
    idle.value = false
    if (!contacts.size && options().fade && !props.editing) timer = setTimeout(() => { idle.value = true }, 5000)
  }
  function touchStart(event: PointerEvent) {
    if (props.editing || event.button !== 0) return
    contacts.add(event.pointerId)
    scheduleFade()
    if (options().vibrate && event.pointerType === 'touch') navigator.vibrate?.(8)
  }
  function touchEnd(event: PointerEvent) {
    if (contacts.delete(event.pointerId)) scheduleFade()
  }
  function clearTouches() { contacts.clear(); scheduleFade() }
  watch([() => options().fade, () => props.editing], clearTouches)
  const selected = ref<string>('dpad')
  const selectedLayout = computed(() => layout.value[selected.value as K])
  const sizes = reactive<Record<string, { width: number; height: number }>>({})
  const detached = computed(() => controls.some(control => control.id !== 'dpad' && layout.value[control.id]))
  let observer: ResizeObserver | undefined
  let drag: { id: number; key: K; element: HTMLElement; dx: number; dy: number } | undefined

  function measure() {
    orientation.value = window.matchMedia('(orientation: portrait)').matches ? 'portrait' : 'landscape'
    for (const element of controlsRef.value?.querySelectorAll<HTMLElement>('[data-layout-group]') ?? []) {
      sizes[element.dataset.layoutGroup!] = { width: element.offsetWidth, height: element.offsetHeight }
    }
  }
  function center(element: HTMLElement) {
    const bounds = controlsRef.value!.getBoundingClientRect(), rect = element.getBoundingClientRect()
    return { x: (rect.left + rect.width / 2 - bounds.left) / bounds.width, y: (rect.top + rect.height / 2 - bounds.top) / bounds.height }
  }
  // Capture all default button centers together before detaching them from their row/column layout.
  async function initializeButtons() {
    if (!props.editing) return
    await nextTick()
    if (!props.editing) return
    const root = controlsRef.value
    if (!root || !root.clientWidth || !root.clientHeight) return
    const positions: [K, TouchControlLayout][] = []
    for (const element of root.querySelectorAll<HTMLElement>('[data-layout-button]')) {
      const key = element.dataset.layoutGroup as K
      if (!layout.value[key]) positions.push([key, center(element)])
    }
    for (const [key, position] of positions) layout.value[key] = position
  }
  function positionStyle(key: K): CSSProperties {
    const position = layout.value[key], size = sizes[key]
    const scalable = controls.some(control => control.id === key)
    const base = key === 'dpad' ? '--pad-size' : key === 'analog' ? '--analog-size' : '--action-size'
    const dimension = (axis: string) => {
      const length = position?.legacySize ? (key === 'dpad' ? '144px' : '52px') : `var(--control-${axis}, var(${base}))`
      return `max(${key === 'dpad' ? 96 : 44}px, calc(${length} * ${position?.scale ?? 1}))`
    }
    return {
      ...(props.editing && selected.value === key ? { outline: '3px solid #fff' } : {}),
      ...(scalable ? { width: dimension('width'), height: dimension('height') } : {}),
      ...(position && size ? {
        position: 'absolute', gridArea: 'auto', placeSelf: 'auto', margin: '0',
        left: `clamp(${size.width / 2}px, ${position.x * 100}%, calc(100% - ${size.width / 2}px))`,
        top: `clamp(${size.height / 2}px, ${position.y * 100}%, calc(100% - ${size.height / 2}px))`,
        right: 'auto', bottom: 'auto', transform: 'translate(-50%, -50%)',
      } : {}),
      ...(position?.hidden ? props.editing ? { opacity: '0.3' } : { visibility: 'hidden', pointerEvents: 'none' } : {}),
    }
  }
  let snapX: number[] = [], snapY: number[] = []
  function snap(value: number, targets: number[]) {
    const nearest = targets.reduce((a, b) => Math.abs(a - value) < Math.abs(b - value) ? a : b)
    return Math.abs(nearest - value) <= 5 ? nearest : value
  }
  function endLayoutDrag(event?: PointerEvent) {
    if (!drag || event && event.pointerId !== drag.id) return
    const previous = drag
    drag = undefined
    if (previous.element.hasPointerCapture(previous.id)) previous.element.releasePointerCapture(previous.id)
  }
  function startLayoutDrag(event: PointerEvent) {
    if (!props.editing || event.button !== 0 || (event.target as HTMLElement).closest('[data-layout-editor]')) return
    const element = (event.target as HTMLElement).closest<HTMLElement>('[data-layout-group]')
    if (!element || drag) return
    event.preventDefault(); event.stopPropagation(); releaseAll()
    const key = element.dataset.layoutGroup as K, rect = element.getBoundingClientRect()
    if (controls.some(control => control.id === key)) selected.value = key
    const root = controlsRef.value!
    const bounds = root.getBoundingClientRect()
    const others = layoutRects(root).filter(item => item.el !== element)
    snapX = [bounds.width / 2, ...others.map(item => item.x - bounds.left)]
    snapY = [bounds.height / 2, ...others.map(item => item.y - bounds.top)]
    drag = { id: event.pointerId, key, element, dx: event.clientX - rect.left - rect.width / 2, dy: event.clientY - rect.top - rect.height / 2 }
    element.setPointerCapture(event.pointerId)
  }
  function moveLayoutDrag(event: PointerEvent) {
    if (!drag || drag.id !== event.pointerId) return
    event.preventDefault(); event.stopPropagation()
    const bounds = controlsRef.value!.getBoundingClientRect(), rect = drag.element.getBoundingClientRect()
    if (!bounds.width || !bounds.height) return
    const x = Math.max(rect.width / 2, Math.min(bounds.width - rect.width / 2, snap(event.clientX - bounds.left - drag.dx, snapX)))
    const y = Math.max(rect.height / 2, Math.min(bounds.height - rect.height / 2, snap(event.clientY - bounds.top - drag.dy, snapY)))
    layout.value[drag.key] = { ...layout.value[drag.key], x: x / bounds.width, y: y / bounds.height }
  }
  function updateSelected(change: Partial<TouchControlLayout>) {
    const key = selected.value as K
    const element = controlsRef.value?.querySelector<HTMLElement>(`[data-layout-group="${key}"]`)
    if (!element) return
    layout.value[key] = { ...center(element), ...layout.value[key], ...change }
  }
  function resizeSelected(scale: number) { updateSelected({ scale }) }
  function toggleSelected() { updateSelected({ hidden: !selectedLayout.value?.hidden }) }
  function suppressEditClick(event: MouseEvent) {
    if (props.editing && !(event.target as HTMLElement).closest('[data-layout-editor]')) { event.preventDefault(); event.stopPropagation() }
  }
  function onResize() { endLayoutDrag(); clearTouches(); measure() }
  watch(() => props.editing, () => { endLayoutDrag(); releaseAll(); void initializeButtons() })
  watch([orientation, layout], () => { endLayoutDrag(); void initializeButtons() })
  watch([layout, sizes, () => props.editing], () => {
    if (props.editing && controlsRef.value) markOverlaps(controlsRef.value)
  }, { deep: true, flush: 'post' })
  const listeners = new AbortController()
  onMounted(() => {
    const config = { capture: true, signal: listeners.signal }
    controlsRef.value?.addEventListener('pointerdown', touchStart, config)
    window.addEventListener('pointerup', touchEnd, config)
    window.addEventListener('pointercancel', touchEnd, config)
    window.addEventListener('blur', clearTouches, config)
    controlsRef.value?.addEventListener('lostpointercapture', touchEnd, config)
    scheduleFade()
    measure(); void initializeButtons()
    observer = new ResizeObserver(measure)
    if (controlsRef.value) {
      observer.observe(controlsRef.value)
      for (const element of controlsRef.value.querySelectorAll('[data-layout-group]')) observer.observe(element)
    }
    window.addEventListener('resize', onResize)
  })
  onBeforeUnmount(() => { listeners.abort(); clearTimeout(timer); endLayoutDrag(); observer?.disconnect(); window.removeEventListener('resize', onResize) })
  return { controlsRef, surfaceStyle, presets, detached, selected, selectedLayout, positionStyle, startLayoutDrag, moveLayoutDrag, endLayoutDrag, suppressEditClick, resizeSelected, toggleSelected }
}
