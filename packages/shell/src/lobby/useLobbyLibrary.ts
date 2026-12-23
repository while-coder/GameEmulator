import { computed, onBeforeUnmount, readonly, ref, shallowRef } from 'vue'
import { findCachedCatalogGame, findCatalogGame, loadCatalogs, readCachedArcadeCatalogs, type CatalogGame } from '../../../arcade/src/store/catalog'
import { prepareCatalogGame } from '../../../arcade/src/store/dependencies'
import { listArchiveSummaries, removeArchive } from '../../../arcade/src/store/library'
import { acquireGame, importGame, loadCatalog, readCachedConsoleCatalog, listGames, removeGame, type Game, type DownloadCheckpoint } from '../../../console/src/store'
import { systems, type ConsoleSystem } from '../../../console/src/systems'
import { loadRomCatalog, readCachedRomCatalog, romKey, type RomEntry } from '../../../nes/src/store/romCatalog'
import { deleteCachedRom, listCachedRomSummaries } from '../../../nes/src/store/romLibrary'
import { acquireRomByKey } from '../../../nes/src/store/romResolver'
import { useGameCollection } from '../../../player-ui/useGameCollection'
import { usePlayHistory } from '../../../player-ui/usePlayHistory'
import type { GameSystem } from '../../../shared/playHistory'

export const platforms = [
  { value: 'nes', label: '红白机', badge: 'NES / FC' },
  { value: 'arcade', label: '街机', badge: '街机' },
  { value: 'gba', label: 'GB / GBA', badge: 'GB / GBA' },
  { value: 'sfc', label: 'SFC', badge: 'SFC / SNES' },
  { value: 'psp', label: 'PSP', badge: 'PSP' },
  { value: 'ps1', label: 'PS1', badge: 'PS1' },
] as const
export const onlinePlatforms = platforms.filter(platform => platform.value !== 'psp')

export type LobbyGame = {
  system: GameSystem
  key: string
  name: string
  screenshot?: string
  badge: string
  terms: Array<string | undefined>
  bytes: number
  cache: boolean
  local: boolean
  localStatusUnknown: boolean
  fileName?: string
  online: boolean
  favorite: boolean
  inMyGames: boolean
  totalPlayTimeMs: number
  lastPlayedAt: number
  removeRecord: () => Promise<void>
  remember: () => Promise<void>
  toggleFavorite: () => Promise<void>
  download?: (signal: AbortSignal, report: (progress: LobbyDownloadProgress) => void, checkpoint: DownloadCheckpoint) => Promise<void>
  removeCache?: () => Promise<void>
}

export type LobbyDownloadProgress = { received: number; total: number | null; label?: string }

type Metadata = {
  name?: string
  screenshot_url?: string
  genre?: string
  publisher?: string
  tags?: string[]
  download_url?: string
  fileName?: string
}
type LocalGames<T> = { usage?: Map<string, { bytes: number; cache: boolean }>; supportBytes?: number; games: T[]; playedAt?: Map<string, number>; availableFiles?: Set<string> }
type Catalog<T> = { games: T[]; incomplete?: boolean }

function useSystemLibrary<T extends Metadata>(platform: typeof platforms[number], options: {
  key: (game: T) => string
  title: (game: T) => string
  extraTerms?: (game: T) => Array<string | undefined>
  loadLocal: () => Promise<LocalGames<T>>
  download: (game: T, signal: AbortSignal, report: (progress: LobbyDownloadProgress) => void, checkpoint: DownloadCheckpoint) => Promise<void>
  removeCache: (game: T) => Promise<void>
  loadOnline?: (signal: AbortSignal, force: boolean) => Promise<Catalog<T>>
  readOnlineCache?: () => Promise<T[] | undefined>
}) {
  const system = platform.value
  const collection = useGameCollection<T>(system)
  const { history, remove } = usePlayHistory(system)
  const local = shallowRef<LocalGames<T>>({ games: [] })
  const online = shallowRef<T[]>([])
  const loading = ref(false)
  const localLoading = ref(false)
  const failed = ref(false)
  const localFailed = ref(false)
  let pending: AbortController | undefined
  let disposed = false

  async function refreshLocal() {
    localLoading.value = true
    try {
      const games = await options.loadLocal()
      if (!disposed) {
        local.value = games
        localFailed.value = false
      }
    } catch { if (!disposed) localFailed.value = true }
    finally { if (!disposed) localLoading.value = false }
  }

  async function load(force = false) {
    if (pending) return
    const controller = new AbortController()
    pending = controller
    loading.value = true
    failed.value = false
    const fail = () => { if (!disposed) failed.value = true }
    const localRequest = refreshLocal()
    const catalogRequest = (async () => {
      if (!options.loadOnline) return
      if (!force && options.readOnlineCache) {
        const cached = await options.readOnlineCache().catch(() => undefined)
        controller.signal.throwIfAborted()
        if (cached !== undefined) online.value = cached
      }
      const result = await options.loadOnline(controller.signal, force)
      if (disposed) return
      online.value = result.incomplete
        ? [...new Map([...online.value, ...result.games].map(game => [options.key(game), game])).values()]
        : result.games
      if (result.incomplete) fail()
    })().catch(fail)
    await Promise.all([localRequest, catalogRequest])
    if (!disposed) loading.value = false
    pending = undefined
  }
  onBeforeUnmount(() => { disposed = true; pending?.abort() })

  const games = computed<LobbyGame[]>(() => {
    const localGames = new Map(local.value.games.map(game => [options.key(game), game]))
    const onlineKeys = new Set(online.value.map(options.key))
    const known = new Map<string, T>()
    // Keep catalog positions stable when a game is downloaded or remembered.
    for (const game of [...online.value, ...collection.games.value, ...localGames.values()]) {
      const key = options.key(game)
      if (key && !known.has(key) && (system === 'psp' || localGames.has(key) || game.download_url)) known.set(key, game)
    }
    return [...known].map(([key, game]) => {
      const record = history.value[key]
      const lastPlayedAt = record === null ? 0 : record?.lastPlayedAt ?? local.value.playedAt?.get(key) ?? 0
      const localGame = localGames.get(key)
      const available = local.value.availableFiles?.has(key) ?? !!localGame
      return {
        key,
        system,
        name: options.title(game),
        screenshot: game.screenshot_url,
        badge: platform.badge,
        terms: [options.title(game), platform.label, platform.badge, game.genre, game.publisher, ...(game.tags ?? []), ...(options.extraTerms?.(game) ?? [])],
        bytes: available ? local.value.usage?.get(key)?.bytes ?? 0 : 0,
        cache: available && !!local.value.usage?.get(key)?.cache,
        local: available,
        localStatusUnknown: system === 'psp' && !available && (localFailed.value || localLoading.value),
        fileName: system === 'psp' ? localGame?.fileName ?? game.fileName : undefined,
        online: onlineKeys.has(key),
        favorite: collection.isFavorite(key),
        inMyGames: record !== null && (!!localGame || lastPlayedAt > 0),
        totalPlayTimeMs: record?.totalPlayTimeMs ?? 0,
        lastPlayedAt,
        removeRecord: () => remove(key),
        remember: () => collection.remember(key, game),
        toggleFavorite: () => collection.toggleFavorite(key, game),
        download: game.download_url && !localGame ? async (signal, report, checkpoint) => {
          await collection.remember(key, game)
          try { await options.download(game, signal, report, checkpoint) }
          finally { await refreshLocal() }
        } : undefined,
        removeCache: localGame && available ? async () => {
          if (system === 'psp') await collection.remember(key, localGame)
          await options.removeCache(localGame)
          await refreshLocal()
        } : undefined,
      }
    })
  })
  const hasOnlineCatalog = computed(() => online.value.length > 0)
  return { supportBytes: computed(() => local.value.supportBytes ?? 0), localFailed, games, load, refreshLocal, remember: collection.remember, loading: readonly(loading), localLoading: readonly(localLoading), failed: computed(() => options.loadOnline ? failed.value : localFailed.value), hasOnlineCatalog, platform, hasOnlineSource: !!options.loadOnline }
}

function useConsoleLibrary(system: ConsoleSystem, platform: typeof platforms[number]) {
  const source = systems[system].catalogUrl
  return useSystemLibrary<Game>(platform, {
    key: game => game.hash,
    title: game => game.name,
    extraTerms: game => [game.fileName],
    readOnlineCache: source ? () => readCachedConsoleCatalog(system, source) : undefined,
    loadLocal: async () => {
      const saved = await listGames(system)
      const availableFiles = system === 'psp' ? new Set(saved.filter(game => game.fileAvailable).map(game => game.hash)) : undefined
      const usage = new Map(saved.map(game => [game.hash, {
        bytes: game.file_size + (game.dependencies ?? []).reduce((sum, file) => sum + file.file_size, 0),
        cache: system !== 'psp' && !!game.download_url,
      }]))
      return { usage, games: saved.map(({ fileAvailable: _, ...game }) => game), availableFiles }
    },
    download: async (game, signal, report, checkpoint) => {
      await acquireGame(system, game, signal, (received, total) => report({ received, total }), checkpoint)
    },
    removeCache: game => removeGame(system, game.hash),
    loadOnline: source ? async (signal, force) => ({ games: await loadCatalog(system, source, signal, force) }) : undefined,
  })
}

export function useLobbyLibrary() {
  const nes = useSystemLibrary<RomEntry>(platforms[0], {
    key: romKey,
    title: game => game.name,
    loadLocal: async () => {
      const roms = await listCachedRomSummaries()
      return {
        usage: new Map(roms.map(rom => [rom.key, { bytes: rom.size, cache: true }])),
        games: roms.map(({ key, name, screenshot_url, genre, publisher, tags, size }) => ({
          sha256: key, name, screenshot_url, genre, publisher, tags, download_url: '', file_size: size,
        })),
        playedAt: new Map(roms.map(rom => [rom.key, rom.lastPlayedAt ?? 0])),
      }
    },
    readOnlineCache: async () => (await readCachedRomCatalog())?.games,
    loadOnline: (signal, refresh) => loadRomCatalog(undefined, { signal, refresh }),
    download: async (game, signal, onProgress) => {
      if (!await acquireRomByKey(romKey(game), { signal, onProgress }, game)) throw new Error('找不到游戏文件')
    },
    removeCache: game => deleteCachedRom(romKey(game)),
  })
  const arcade = useSystemLibrary<CatalogGame>(platforms[1], {
    key: game => game.sha256?.toLowerCase(),
    title: game => game.name || game.name_en || game.file_name,
    extraTerms: game => [game.name_en, game.file_name, game.system],
    loadLocal: async () => {
      const archives = await listArchiveSummaries()
      const games = archives.filter(game => game.kind === 'game')
      const required = new Set(games.flatMap(game => game.dependencies))
      return {
        supportBytes: archives.filter(item => item.kind === 'support').reduce((sum, item) => sum + item.size, 0),
        usage: new Map(games.map(game => [game.hash, { bytes: game.size, cache: !!game.downloaded && !required.has(game.name) }])),
        games: games.map(game => ({
          name: game.displayName || game.name.replace(/\.zip$/i, ''),
          sha256: game.hash,
          file_name: game.name,
          file_size: game.size,
          rom_name: game.name.replace(/\.zip$/i, ''),
          download_url: '',
          dependencies: game.dependencies,
        })),
      }
    },
    readOnlineCache: async () => (await readCachedArcadeCatalogs()).flatMap(catalog => catalog.games),
    loadOnline: async (signal, force) => {
      const { catalogs, errors } = await loadCatalogs(signal, force)
      return { games: catalogs.flatMap(catalog => catalog.games), incomplete: !!errors.length }
    },
    download: async (game, signal, report) => {
      const key = game.sha256.toLowerCase()
      const match = await findCachedCatalogGame(key) ?? await findCatalogGame(key, signal)
      signal.throwIfAborted()
      if (!match) throw new Error('找不到游戏目录和依赖，请刷新游戏库后重试')
      await prepareCatalogGame(match.game, match.catalog, {
        signal,
        onProgress: ({ name, received, total }) => report({ label: name, received, total }),
      })
    },
    removeCache: async game => {
      const archive = (await listArchiveSummaries()).find(item => item.kind === 'game' && item.hash === game.sha256)
      if (archive) await removeArchive(archive.id)
    },
  })
  const psp = useConsoleLibrary('psp', platforms[4])
  const sources = [nes, arcade, useConsoleLibrary('gba', platforms[2]), useConsoleLibrary('sfc', platforms[3]), psp, useConsoleLibrary('ps1', platforms[5])]
  const games = computed(() => sources.flatMap(source => source.games.value))
  async function importPsp(file: File) {
    const game = await importGame('psp', file)
    await psp.remember(game.hash, game)
  }
  return { sources, games, importPsp, refreshPsp: psp.refreshLocal }
}
