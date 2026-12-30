import { readTouchOptions, type TouchOptions } from '../../../player-ui/touchStick'
import { readTouchControl, type TouchControlLayout } from '../../../player-ui/touchLayout'
import { DEFAULT_KEYMAPS, KEYMAP_VERSION, loadKeymap } from '../../../player-ui/keyboard'
import { reactive, watch } from 'vue'
export { GAMEPAD_AXIS_THRESHOLD } from '../../../player-ui/gamepad'
export const ACTIONS = [
  { id: 'up', label: '上', pad: 12 }, { id: 'down', label: '下', pad: 13 },
  { id: 'left', label: '左', pad: 14 }, { id: 'right', label: '右', pad: 15 },
  { id: 'y', label: 'Y', pad: 3 }, { id: 'x', label: 'X', pad: 2 },
  { id: 'l', label: 'L', pad: 4 }, { id: 'b', label: 'B', pad: 0 },
  { id: 'a', label: 'A', pad: 1 }, { id: 'r', label: 'R', pad: 5 },
  { id: 'select', label: '投币', pad: 8 }, { id: 'start', label: '开始', pad: 9 },
] as const
export type Action = typeof ACTIONS[number]['id']
export type Keymap = Record<Action, string>
export const ACTION_BUTTONS = [ACTIONS[4], ACTIONS[5], ACTIONS[6], ACTIONS[7], ACTIONS[8], ACTIONS[9]] as const
export type TouchLayoutGroup = 'dpad' | 'actions' | 'functionsLeft' | 'functionsRight' | 'y' | 'x' | 'l' | 'b' | 'a' | 'r'
export type TouchLayout = Record<'portrait' | 'landscape', Partial<Record<TouchLayoutGroup, TouchControlLayout>>>
const actionIds = ACTIONS.map(action => action.id)
const legacyKeymaps: Keymap[] = [
  { ...DEFAULT_KEYMAPS[0], l: 'KeyO', r: 'KeyL', select: 'Digit2', start: 'Digit1' },
  { ...DEFAULT_KEYMAPS[1], l: 'Numpad6', r: 'Numpad3', select: 'NumpadDecimal', start: 'Numpad0' },
]
export function defaultKeymap(player: number): Keymap {
  return { ...DEFAULT_KEYMAPS[player] }
}
interface Settings {
  players: Keymap[]
  smoothing: boolean
  aspect: 'auto' | '4:3' | '3:4'
  touch: 'auto' | 'always' | 'never'
  muted: boolean
  touchOptions: TouchOptions
  touchLayout: TouchLayout
}
function load(): Settings {
  const defaults: Settings = { touchOptions:readTouchOptions(undefined,12.5), players:[defaultKeymap(0),defaultKeymap(1)], smoothing:false, aspect:'auto', touch:'auto', muted:false, touchLayout:{portrait:{},landscape:{}} }
  try {
    const value = JSON.parse(localStorage.getItem('arcade.settings') ?? 'null')
    if (!value || typeof value !== 'object') return defaults
    const touchLayout: TouchLayout = { portrait: {}, landscape: {} }
    for (const orientation of ['portrait', 'landscape'] as const) {
      for (const group of ['dpad', 'actions', 'functionsLeft', 'functionsRight', 'y', 'x', 'l', 'b', 'a', 'r'] as const) {
        const position = readTouchControl(value.touchLayout?.[orientation]?.[group])
        if (position) touchLayout[orientation][group] = position
      }
    }
    return {
      touchOptions: readTouchOptions(value.touchOptions,12.5),
      touchLayout,
      players: defaults.players.map((base, player) => loadKeymap(
        actionIds, base, value.players?.[player],
        value.keymapVersion === undefined ? legacyKeymaps[player] : undefined,
      )),
      smoothing:value.smoothing===true,
      aspect:['auto','4:3','3:4'].includes(value.aspect)?value.aspect:'auto',
      touch:['auto','always','never'].includes(value.touch)?value.touch:'auto',
      muted:value.muted===true,
    }
  } catch { return defaults }
}
export const settings = reactive(load())
export function reloadArcadeSettings() {
  Object.assign(settings, load())
}
watch(settings, value=>{try {localStorage.setItem('arcade.settings',JSON.stringify({ ...value, keymapVersion: KEYMAP_VERSION }))} catch {}},{deep:true})
export function bindKey(player: number, action: Action, code: string) {
  for(const a of ACTIONS) if(settings.players[player][a.id]===code)settings.players[player][a.id]=''
  settings.players[player][action]=code
}
export function keyLabel(code: string) {
  if (code === 'Space') return '空格'
  if (/^Digit\d$/.test(code)) return `上方数字 ${code.slice(5)}`
  if (code === 'NumpadDecimal') return '小键盘 .'
  return code ? code.replace(/^Key/,'').replace(/^Numpad/,'小键盘 ').replace('ArrowUp','↑').replace('ArrowDown','↓').replace('ArrowLeft','←').replace('ArrowRight','→') : '未绑定'
}
