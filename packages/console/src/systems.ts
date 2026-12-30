import { DEFAULT_KEYMAPS } from '../../player-ui/keyboard'

export type ConsoleSystem = 'gba' | 'sfc' | 'psp' | 'ps1'
export type NativeConsoleSystem = Extract<ConsoleSystem, 'gba' | 'sfc'>
export type Action = 'up' | 'down' | 'left' | 'right' | 'a' | 'b' | 'x' | 'y' | 'l' | 'r' | 'l2' | 'r2' | 'start' | 'select'
export const RETRO: Record<Action, number> = { b: 0, y: 1, select: 2, start: 3, up: 4, down: 5, left: 6, right: 7, a: 8, x: 9, l: 10, r: 11, l2: 12, r2: 13 }
export const PADMAP: Record<Action, number> = { a: 1, b: 0, x: 3, y: 2, l: 4, r: 5, l2: 6, r2: 7, select: 8, start: 9, up: 12, down: 13, left: 14, right: 15 }
export const PSP_KEYMAP_VERSION = 2
const PSP_DPAD_KEYS = { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight' } as const
const PSP_STICK_KEYS = { stickUp: 'KeyW', stickDown: 'KeyS', stickLeft: 'KeyA', stickRight: 'KeyD' } as const
export type StickKey = keyof typeof PSP_STICK_KEYS
export type KeyboardAction = Action | StickKey
export function isStickKey(action: KeyboardAction): action is StickKey { return Object.hasOwn(PSP_STICK_KEYS, action) }
export const PSP_BUTTON_LABELS: Partial<Record<Action, string>> = { a: '○', b: '×', x: '△', y: '□' }
export const DEFAULT_PS1_CATALOG_URL = 'https://raw.githubusercontent.com/while-coder/ps1-roms/main/catalog.json'
export const systems = {
  gba: { name: 'GBA / GB / GBC', catalogUrl: 'https://raw.githubusercontent.com/while-coder/gba-roms/main/catalog.json', core: 'mgba', extensions: ['gba', 'gb', 'gbc'], players: 1, aspect: 3 / 2, actions: ['up', 'down', 'left', 'right', 'a', 'b', 'l', 'r', 'start', 'select'] as Action[] },
  sfc: { name: 'SFC / SNES', catalogUrl: 'https://raw.githubusercontent.com/while-coder/sfc-roms/main/catalog.json', core: 'snes9x', extensions: ['sfc', 'smc'], players: 2, aspect: 4 / 3, actions: ['up', 'down', 'left', 'right', 'a', 'b', 'x', 'y', 'l', 'r', 'start', 'select'] as Action[] },
  ps1: { name: 'PS1', catalogUrl: import.meta.env.VITE_PS1_CATALOG_URL?.trim() || DEFAULT_PS1_CATALOG_URL, core: 'pcsx_rearmed', extensions: ['chd', 'cue', 'bin'], players: 2, aspect: 4 / 3, actions: ['up', 'down', 'left', 'right', 'a', 'b', 'x', 'y', 'l', 'r', 'l2', 'r2', 'start', 'select'] as Action[] },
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

type Keymap = Record<Exclude<Action, 'l2' | 'r2'>, string> & Partial<Record<StickKey | 'l2' | 'r2', string>>

export function defaultKeymap(player: number, system: ConsoleSystem): Keymap {
  if (system === 'ps1') return { ...DEFAULT_KEYMAPS[player], l2: player === 0 ? 'Digit1' : 'Numpad8', r2: player === 0 ? 'Digit3' : 'Numpad6' }
  return system === 'psp' ? { ...DEFAULT_KEYMAPS[0], ...PSP_DPAD_KEYS, ...PSP_STICK_KEYS } : { ...DEFAULT_KEYMAPS[player] }
}

const legacyKeymap: Keymap = {
  up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight',
  a: 'KeyX', b: 'KeyZ', x: 'KeyS', y: 'KeyA',
  l: 'KeyQ', r: 'KeyW', start: 'Enter', select: 'ShiftRight',
}

export function previousKeymap(player: number, system: ConsoleSystem, saved?: Partial<Keymap>, version?: number): Keymap | undefined {
  if (system === 'psp' && version === 1) return { ...DEFAULT_KEYMAPS[0], stickUp: 'KeyT', stickDown: 'KeyG', stickLeft: 'KeyF', stickRight: 'KeyH' }
  if (version !== undefined) return
  if (system === 'psp') return { ...legacyKeymap, stickUp: 'KeyI', stickDown: 'KeyK', stickLeft: 'KeyJ', stickRight: 'KeyL' }
  if (system === 'gba') return legacyKeymap
  if (system === 'ps1') return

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
  touchOptions: import('../../player-ui/touchStick').TouchOptions
  touchLayout: Record<'portrait' | 'landscape', Partial<Record<string, import('../../player-ui/touchLayout').TouchControlLayout>>>
}
