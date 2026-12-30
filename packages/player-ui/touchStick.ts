const sectors = [
  ['right'], ['right', 'down'], ['down'], ['down', 'left'],
  ['left'], ['left', 'up'], ['up'], ['up', 'right'],
] as const
export type Direction = typeof sectors[number][number]

export function readTouchOptions(saved?: Partial<TouchOptions>, deadZone = 14): TouchOptions {
  const percent = (value: unknown, fallback: number, min: number, max = 100) =>
    typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback
  return {
    portrait: percent(saved?.portrait, 100, 20),
    landscape: percent(saved?.landscape, 100, 20),
    deadZone: percent(saved?.deadZone, deadZone, 5, 22),
    stabilize: saved?.stabilize !== false,
    floating: saved?.floating === true,
    vibrate: saved?.vibrate === true,
    fade: saved?.fade === true,
  }
}

export interface TouchOptions {
  portrait: number
  landscape: number
  deadZone: number
  stabilize: boolean
  floating: boolean
  vibrate: boolean
  fade: boolean
}

// Keep the previous sector for an extra 5° near its edge, without delaying fast turns.
export function readStick(dx: number, dy: number, width: number, options: TouchOptions, previous: number, analog: boolean) {
  const distance = Math.hypot(dx, dy)
  const radius = Math.max(1, width * (analog ? 0.36 : 0.28), distance)
  const x = dx / radius, y = dy / radius
  const margin = options.stabilize && previous >= 0 ? 0.02 : 0
  if (analog || distance <= width * (options.deadZone / 100 - margin)) return { x, y, sector: -1, directions: [] }
  const angle = Math.atan2(dy, dx) / (Math.PI / 4)
  const delta = (angle - previous + 12) % 8 - 4
  const sector = options.stabilize && previous >= 0 && Math.abs(delta) < 0.5 + 5 / 45
    ? previous : (Math.round(angle) + 8) % 8
  return { x, y, sector, directions: sectors[sector] }
}
