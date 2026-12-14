import { DEFAULT_KEYMAPS } from '../../player-ui/keyboard'

export type ConsoleSystem = 'gba' | 'sfc' | 'psp'
export type Action = 'up' | 'down' | 'left' | 'right' | 'a' | 'b' | 'x' | 'y' | 'l' | 'r' | 'start' | 'select'
export const RETRO: Record<Action, number> = { b: 0, y: 1, select: 2, start: 3, up: 4, down: 5, left: 6, right: 7, a: 8, x: 9, l: 10, r: 11 }
export const PADMAP: Record<Action, number> = { a: 1, b: 0, x: 3, y: 2, l: 4, r: 5, select: 8, start: 9, up: 12, down: 13, left: 14, right: 15 }
const PSP_STICK_KEYS = { stickUp: 'KeyT', stickDown: 'KeyG', stickLeft: 'KeyF', stickRight: 'KeyH' } as const
export type StickKey = keyof typeof PSP_STICK_KEYS
export type KeyboardAction = Action | StickKey
export function isStickKey(action: KeyboardAction): action is StickKey { return Object.hasOwn(PSP_STICK_KEYS, action) }
export const PSP_BUTTON_LABELS: Partial<Record<Action, string>> = { a: '○', b: '×', x: '△', y: '□' }
export const systems = {
  gba: { name: 'GBA / GB / GBC', catalogUrl: 'https://raw.githubusercontent.com/while-coder/gba-roms/main/catalog.json', core: 'mgba', extensions: ['gba', 'gb', 'gbc'], players: 1, aspect: 3 / 2, actions: ['up', 'down', 'left', 'right', 'a', 'b', 'l', 'r', 'start', 'select'] as Action[] },
  sfc: { name: 'SFC / SNES', catalogUrl: 'https://raw.githubusercontent.com/while-coder/sfc-roms/main/catalog.json', core: 'snes9x', extensions: ['sfc', 'smc'], players: 2, aspect: 4 / 3, actions: ['up', 'down', 'left', 'right', 'a', 'b', 'x', 'y', 'l', 'r', 'start', 'select'] as Action[] },
  psp: { name: 'PSP', catalogUrl: null, core: 'PPSSPP', extensions: ['iso', 'cso', 'pbp', 'chd', 'elf'], players: 1, aspect: 480 / 272, actions: ['up', 'down', 'left', 'right', 'a', 'b', 'x', 'y', 'l', 'r', 'start', 'select'] as Action[] },
} as const
export function keyboardActions(system: ConsoleSystem): KeyboardAction[] {
  const actions = systems[system].actions
  return system === 'psp' ? [...actions, ...Object.keys(PSP_STICK_KEYS) as StickKey[]] : actions
}

export function romExtension(system: ConsoleSystem, name: string): string {
  const extension = name.split('.').pop()?.toLowerCase() ?? ''
  if (!(systems[system].extensions as readonly string[]).includes(extension)) throw new Error(`请选择 ${systems[system].extensions.map(ext => '.' + ext).join(' / ')} 文件；压缩包请先解压`)
  return extension
}
export function gameAspect(system: ConsoleSystem, name: string): number {
  return system === 'gba' && /\.(gb|gbc)$/i.test(name) ? 10 / 9 : systems[system].aspect
}

type Keymap = Record<Action, string> & Partial<Record<StickKey, string>>

export function defaultKeymap(player: number, system: ConsoleSystem): Keymap {
  return system === 'psp' ? { ...DEFAULT_KEYMAPS[0], ...PSP_STICK_KEYS } : { ...DEFAULT_KEYMAPS[player] }
}

const legacyKeymap: Keymap = {
  up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight',
  a: 'KeyX', b: 'KeyZ', x: 'KeyS', y: 'KeyA',
  l: 'KeyQ', r: 'KeyW', start: 'Enter', select: 'ShiftRight',
}

export function previousKeymap(player: number, system: ConsoleSystem, saved?: Partial<Keymap>): Keymap | undefined {
  if (system === 'psp') return { ...legacyKeymap, stickUp: 'KeyI', stickDown: 'KeyK', stickLeft: 'KeyJ', stickRight: 'KeyL' }
  if (system === 'gba') return legacyKeymap

  const oldSfc = player === 0 ? legacyKeymap : {
    up: 'KeyI', down: 'KeyK', left: 'KeyJ', right: 'KeyL',
    a: 'KeyV', b: 'KeyC', x: 'KeyF', y: 'KeyD',
    l: 'KeyU', r: 'KeyO', start: 'KeyG', select: 'KeyT',
  }
  // Recognize the exact v0.0.8 SFC layout so custom arrow bindings still work.
  return systems.sfc.actions.every(action => saved?.[action] === oldSfc[action]) ? oldSfc : undefined
}
export type ConsoleSettings = {
  muted: boolean
  smoothing: boolean
  aspect: 'auto' | '4:3' | '3:2' | '10:9' | '1:1' | '16:9'
  touch: 'auto' | 'always' | 'never'
  keymaps: Keymap[]
  touchLayout: Record<'portrait' | 'landscape', Partial<Record<string, import('../../player-ui/touchLayout').TouchControlLayout>>>
}
