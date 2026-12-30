import { readTouchControl, type TouchControlLayout } from './touchLayout'

export function layoutPresets<K extends string>(system: string, orientation: () => string,
  layout: () => Partial<Record<K, TouchControlLayout>>, root: () => HTMLElement | null) {
  const key = (slot: number) => `touch-layout:${system}:${orientation()}:${slot}`
  return {
    save(slot: number) {
      localStorage.setItem(key(slot), JSON.stringify(layout()))
    },
    load(slot: number) {
      const raw = localStorage.getItem(key(slot))
      if (!raw) return false
      const saved = JSON.parse(raw)
      const draft = layout()
      for (const el of root()?.querySelectorAll<HTMLElement>('[data-layout-group]') ?? []) {
        const id = el.dataset.layoutGroup as K
        const value = readTouchControl(saved[id])
        if (value) draft[id] = value
        else delete draft[id]
      }
      return true
    },
  }
}

export function layoutRects(root: HTMLElement) {
  return Array.from(root.querySelectorAll<HTMLElement>('[data-layout-group]'))
    .filter(el => el.style.opacity !== '0.3' && el.offsetWidth > 0)
    .map(el => {
      const rect = el.getBoundingClientRect()
      const radius = getComputedStyle(el).borderTopLeftRadius
      return { el, x: rect.left + rect.width / 2, y: rect.top + rect.height / 2,
        w: rect.width / 2, h: rect.height / 2, round: radius === '50%' }
    })
}

export function markOverlaps(root: HTMLElement) {
  const rects = layoutRects(root)
  const overlaps = new Set<HTMLElement>()
  for (const [i, a] of rects.entries()) {
    for (const b of rects.slice(i + 1)) {
      const dx = Math.abs(a.x - b.x), dy = Math.abs(a.y - b.y)
      if (dx >= a.w + b.w || dy >= a.h + b.h) continue
      const radius = (a.round ? a.w : 0) + (b.round ? b.w : 0)
      const cornerX = Math.max(0, dx - (a.w + b.w - radius))
      const cornerY = Math.max(0, dy - (a.h + b.h - radius))
      if (radius && Math.hypot(cornerX, cornerY) >= radius) continue
      overlaps.add(a.el)
      overlaps.add(b.el)
    }
  }
  for (const el of root.querySelectorAll<HTMLElement>('[data-layout-group]')) {
    el.toggleAttribute('data-touch-overlap', overlaps.has(el))
  }
}
