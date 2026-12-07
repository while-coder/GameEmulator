export type CheatChoice = { id: string; label: string; codes: readonly string[] }
export type CheatPreset = { id: string; label: string; hint?: string; choices: readonly CheatChoice[] }

type CheatConfig = { roms: string[]; presets: CheatPreset[]; sources?: string[] }

const files = import.meta.glob<CheatConfig>('./cheat-presets/*/*.json', { eager: true, import: 'default' })
const games = new Map<string, CheatConfig>()
for (const [path, config] of Object.entries(files)) {
  const platform = path.split('/')[2]
  const system = platform === 'gbc' ? 'gb' : platform
  for (const hash of config.roms) games.set(`${system}:${hash.toLowerCase()}`, config)
}

function cheatConfig(system: string, rom: string) { return games.get(`${system}:${rom.toLowerCase()}`) }

export function cheatPresets(system: string, rom: string): readonly CheatPreset[] {
  return cheatConfig(system, rom)?.presets ?? []
}

export function hasLibretroCheats(system: string, rom: string) {
  return !!cheatConfig(system, rom)?.sources?.length
}
