import { cheatPresets } from './cheatPresets'

export type CheatSystem = 'nes' | 'gb' | 'gba' | 'sfc'
export type CheatEntry = { name: string; code: string; enabled: boolean }
export type GameCheats = { entries: CheatEntry[]; selections: Record<string, string> }

const formats: Record<CheatSystem, string> = {
  nes: 'Game Genie 或地址码，如 SXIOPO、0033:09',
  gb: 'Game Genie 或 GameShark，如 00A-17B-C49、0101CEC1',
  gba: 'GameShark、Action Replay 或 CodeBreaker，如 82000000 0001',
  sfc: 'Game Genie 或 Pro Action Replay，如 DD62-6DDD、7E0DBE:63',
}
export const cheatFormatHint = (system: CheatSystem) => formats[system]
export const MAX_CHEAT_CODES = 128

export function parseCheatCodes(system: CheatSystem, code: string): string[] {
  const lines = code.toUpperCase().split(/[\n+;,]+/).map(line => line.trim()).filter(Boolean)
  if (!lines.length) throw new Error('请输入金手指代码')
  if (lines.length > MAX_CHEAT_CODES) throw new Error(`每个游戏最多保存 ${MAX_CHEAT_CODES} 行代码`)
  return lines.map((line, index) => {
    if (system === 'gba') {
      const compact = line.replace(/\s/g, '')
      if (/^[0-9A-F]{12}(?:[0-9A-F]{4})?$/.test(compact)) return `${compact.slice(0, 8)} ${compact.slice(8)}`
    } else if (system === 'nes') {
      if (/^(?:[APZLGITYEOXUKSVN]{6}(?:[APZLGITYEOXUKSVN]{2})?|[0-9A-F]{4}(?:\?[0-9A-F]{2})?:[0-9A-F]{2})$/.test(line)) return line
    } else if (system === 'gb') {
      if (/^(?:[0-9A-F]{3}-[0-9A-F]{3}(?:-[0-9A-F]{3})?|[0-9A-F]{8})$/.test(line)) return line
    } else if (/^(?:[0-9A-F]{4}-[0-9A-F]{4}|[0-9A-F]{6}:?[0-9A-F]{2})$/.test(line)) {
      return line
    }
    throw new Error(`第 ${index + 1} 行代码格式不正确。支持 ${formats[system]}`)
  })
}

function presetCodes(system: CheatSystem, rom: string, selections: GameCheats['selections']) {
  return cheatPresets(system, rom).flatMap(preset => preset.choices.find(choice => choice.id === selections[preset.id])?.codes ?? [])
}

export function enabledCheatCodes(system: CheatSystem, rom: string, cheats: GameCheats) {
  const enabled = [...presetCodes(system, rom, cheats.selections)]
  let count = enabled.length
  for (const entry of cheats.entries) {
    const codes = parseCheatCodes(system, entry.code)
    count += codes.length
    if (count > MAX_CHEAT_CODES) throw new Error(`每个游戏最多保存 ${MAX_CHEAT_CODES} 行代码`)
    if (entry.enabled) enabled.push(...codes)
  }
  return enabled
}

function storageKey(system: CheatSystem, rom: string) { return `gameemulator:cheats:${system}:${rom.toLowerCase()}` }

export function readCheats(system: CheatSystem, rom: string): GameCheats {
  const entries: CheatEntry[] = []
  const selections: GameCheats['selections'] = {}
  try {
    const result = JSON.parse(localStorage.getItem(storageKey(system, rom)) ?? 'null')
    for (const preset of cheatPresets(system, rom)) {
      const value = result?.selections?.[preset.id]
      if (value && preset.choices.some(choice => choice.id === value)) selections[preset.id] = value
    }
    const savedEntries = Array.isArray(result) ? result : result?.entries
    let count = presetCodes(system, rom, selections).length
    for (const entry of Array.isArray(savedEntries) ? savedEntries : []) {
      if (typeof entry?.name !== 'string' || typeof entry.code !== 'string' || typeof entry.enabled !== 'boolean') continue
      try {
        const lines = parseCheatCodes(system, entry.code)
        if (count + lines.length > MAX_CHEAT_CODES) break
        entries.push({ name: entry.name, code: lines.join('\n'), enabled: entry.enabled })
        count += lines.length
      } catch { /* Skip malformed entries. */ }
    }
  } catch { /* Storage is unavailable or damaged. */ }
  return { entries, selections }
}

export function writeCheats(system: CheatSystem, rom: string, cheats: GameCheats) {
  const key = storageKey(system, rom)
  if (cheats.entries.length || Object.keys(cheats.selections).length) localStorage.setItem(key, JSON.stringify(cheats))
  else localStorage.removeItem(key)
}
