export const DEFAULT_KEYMAPS = [
  {
    up: 'KeyW', down: 'KeyS', left: 'KeyA', right: 'KeyD',
    b: 'KeyJ', a: 'KeyK', y: 'KeyU', x: 'KeyI',
    l: 'KeyQ', r: 'KeyE', start: 'Enter', select: 'Space',
  },
  {
    up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight',
    b: 'Numpad1', a: 'Numpad2', y: 'Numpad4', x: 'Numpad5',
    l: 'Numpad7', r: 'Numpad9', start: 'NumpadEnter', select: 'Numpad0',
  },
] as const

export const KEYMAP_VERSION = 1

export function loadKeymap<Action extends string>(
  actions: readonly Action[],
  defaults: Partial<Record<Action, string>>,
  saved: unknown,
  previous?: Partial<Record<Action, string>>,
): Record<Action, string> {
  const stored = saved && typeof saved === 'object' ? saved as Record<string, unknown> : {}
  const bindings = {} as Record<Action, string>
  const customCodes = new Set<string>()
  for (const action of actions) {
    const code = stored[action]
    if (typeof code !== 'string' || code.length >= 40 || code === previous?.[action]) continue
    bindings[action] = code
    customCodes.add(code)
  }
  for (const action of actions) {
    const code = defaults[action] ?? ''
    // Keep explicit bindings (including unbound actions) when a new default uses the same key.
    bindings[action] ??= customCodes.has(code) ? '' : code
  }
  return bindings
}
