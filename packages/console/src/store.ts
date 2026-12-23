import { createFileLibrary, hasNativeFileStorage } from '../../shared/romStorage'
import { cacheCatalog, readCatalogCache } from '../../shared/catalogCache'
import { openPlatformLibrary, requestResult, transactionDone } from '../../shared/platformLibrary'
import { createSaveLibrary } from '../../shared/saveLibrary'
import { catalogDownloadBase, catalogRequestUrl, catalogScreenshotUrl } from '../../shared/romUrl'
import { autoSlot, newSaveSlot, type SaveKind } from '../../shared/saveSlots'
import type { GameSystem } from '../../shared/playHistory'
import { getLocalCover, putLocalCover } from '../../shared/gameCovers'
import { DEFAULT_PS1_CATALOG_URL, romExtension, systems, type ConsoleSystem } from './systems'
import { cueTracks, ps1DependencyResolver, ps1DownloadUrl, ps1FileIdentity, ps1MaxDiscSize, ps1MaxFileSize, validDiscFileName, validatePs1Disc, type DiscDependency, type DiscFile } from './ps1Discs'

export type Game = { hash: string; name: string; fileName: string; file_size: number; download_url?: string; screenshot_url?: string; genre?: string; publisher?: string; tags?: string[]; dependencies?: DiscDependency[] }
export type SavedGame = Game & { file: Blob; files?: DiscFile[] }
export function hasGameFile(game: Game): game is SavedGame {
  return 'file' in game && game.file instanceof Blob && game.file.size > 0
}
export type Snapshot = { key: string; system: ConsoleSystem; hash: string; build: string; slot: string; kind: SaveKind; label: string; gameName?: string; savedAt: number; data: Uint8Array; preview?: Blob }
type StoredGame = SavedGame & { key: string }
type GameSummary = Game & { fileAvailable: boolean }
type GameMetadata = Game & { key: string; tracks?: Omit<DiscFile, 'file'>[] }
type Battery = { key: string; data: Blob }
type PspSavedata = { key: string; files: PspSaveFile[] }
type SaveRecord = Snapshot | Battery | PspSavedata
type PspStore = 'roms' | 'saver' | 'battery' | 'previews'
export type PspStorageRequest =
  | { operation: 'read'; store: PspStore; key: string; prefix?: true }
  | { operation: 'write'; store: Exclude<PspStore, 'previews'>; value: { key: string } }
  | { operation: 'write'; store: 'previews'; value: { key: string; image: Blob } }
  | { operation: 'remove'; store: PspStore; key: string }
  | { operation: 'rename'; key: string; label: string }
let pspStorage: ((request: PspStorageRequest) => Promise<unknown>) | undefined

export function registerPspStorage(access: NonNullable<typeof pspStorage>) {
  pspStorage = access
}

// The isolated desktop PSP player uses the lobby's ROM library and save storage.
export function accessPspStorage(request: PspStorageRequest): Promise<unknown> {
  const key = request.operation === 'write' ? request.value.key : request.key
  if (typeof key !== 'string' || !key.startsWith('psp:')) throw new Error('无效的 PSP 存储键')
  if (request.operation === 'rename') return renameState(key, request.label)
  if (!['roms', 'saver', 'battery', 'previews'].includes(request.store)) throw new Error('无效的 PSP 存储表')
  if (request.store === 'previews') {
    if (request.operation === 'write') return putLocalCover('psp', key, request.value.image)
    if (request.operation === 'read') return getLocalCover('psp', key)
    throw new Error('无效的 PSP 封面操作')
  }
  if (request.store === 'roms') {
    switch (request.operation) {
      case 'read': return request.prefix ? gameLibraries.psp.list() : gameLibraries.psp.get(key)
      case 'write': return gameLibraries.psp.put(request.value as StoredGame)
      case 'remove': return gameLibraries.psp.remove(key)
    }
  }
  const saveKey = request.store === 'battery' ? `battery:${key}` : key
  switch (request.operation) {
    case 'read': return request.prefix ? saves.psp.list(saveKey) : saves.psp.get(saveKey)
    case 'write': return saves.psp.put({ ...request.value, key: saveKey } as SaveRecord)
    case 'remove': return saves.psp.remove(saveKey)
  }
}

const saves = {
  gba: createSaveLibrary<SaveRecord>('gba'),
  sfc: createSaveLibrary<SaveRecord>('sfc'),
  ps1: createSaveLibrary<SaveRecord>('ps1'),
  psp: createSaveLibrary<SaveRecord>('psp'),
}

function systemForKey(key: string): ConsoleSystem {
  const system = key.split(':', 1)[0]
  if (!Object.hasOwn(systems, system)) throw new Error('无效的游戏存储键')
  return system as ConsoleSystem
}

async function readWebGame(system: ConsoleSystem, key: string): Promise<StoredGame | undefined> {
  const database = await openPlatformLibrary(system)
  return requestResult(database.transaction('roms').objectStore('roms').get(key))
}

async function writeWebGame(system: ConsoleSystem, value: StoredGame | string): Promise<void> {
  const database = await openPlatformLibrary(system)
  const tx = database.transaction('roms', 'readwrite')
  const records = tx.objectStore('roms')
  if (typeof value === 'string') records.delete(value)
  else records.put(value)
  await transactionDone(tx)
}

export async function sha256(bytes: ArrayBuffer): Promise<string> {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), byte => byte.toString(16).padStart(2, '0')).join('')
}
async function listWebGames(system: ConsoleSystem): Promise<GameSummary[]> {
  const database = await openPlatformLibrary(system)
  return new Promise((resolve, reject) => {
    const games: GameSummary[] = []
    const range = IDBKeyRange.bound(system + ':', system + ':\uffff')
    const request = database.transaction('roms').objectStore('roms').openCursor(range)
    request.onsuccess = () => {
      const cursor = request.result
      if (!cursor) { resolve(games); return }
      const record = cursor.value as StoredGame
      const { file: _, files: __, key: ___, ...game } = record
      games.push({ ...game, fileAvailable: hasGameFile(record) })
      cursor.continue()
    }
    request.onerror = () => reject(request.error)
  })
}

function gameLibrary(system: ConsoleSystem) {
  return createFileLibrary<StoredGame, GameSummary, GameMetadata>(`${system}/roms`, {
    list: () => listWebGames(system),
    get: key => readWebGame(system, key),
    put: record => writeWebGame(system, record),
    remove: key => writeWebGame(system, key),
  }, {
    key: record => record.key,
    split: ({ file, files, ...game }) => ({
      metadata: { ...game, tracks: files?.map(({ file: _, ...track }) => track) },
      files: [file, ...(files?.map(track => track.file) ?? [])],
    }),
    join: ({ tracks, ...game }, [file, ...data]) => ({
      ...game, file, files: tracks?.map((track, index) => ({ ...track, file: data[index] })),
    }),
    summary: ({ tracks: _, key: __, ...game }) => ({ ...game, fileAvailable: true }),
  })
}

const gameLibraries = {
  gba: gameLibrary('gba'), sfc: gameLibrary('sfc'), ps1: gameLibrary('ps1'), psp: gameLibrary('psp'),
}
export const listGames = async (system: ConsoleSystem): Promise<GameSummary[]> =>
  system === 'psp' && pspStorage
    ? await pspStorage({ operation: 'read', store: 'roms', key: 'psp:', prefix: true }) as GameSummary[]
    : gameLibraries[system].list()
export const getGame = async (system: ConsoleSystem, hash: string): Promise<SavedGame | undefined> => {
  const key = `${system}:${hash}`
  return system === 'psp' && pspStorage
    ? await pspStorage({ operation: 'read', store: 'roms', key }) as SavedGame | undefined
    : gameLibraries[system].get(key)
}
export const removeGame = async (system: ConsoleSystem, hash: string): Promise<void> => {
  const key = `${system}:${hash}`
  if (system === 'psp' && pspStorage) await pspStorage({ operation: 'remove', store: 'roms', key })
  else await gameLibraries[system].remove(key)
}
export function canSaveGamePreview() {
  return hasNativeFileStorage() || !!pspStorage
}

export async function putGamePreview(system: GameSystem, hash: string, image: Blob | undefined) {
  if (!image?.size) throw new Error('无法获取当前游戏画面')
  const key = `${system}:${hash}`
  if (system === 'psp' && pspStorage) await pspStorage({ operation: 'write', store: 'previews', value: { key, image } })
  else await putLocalCover(system, key, image)
}
export async function listStates(system: ConsoleSystem, hash?: string, build?: string) {
  const prefix = hash ? `${system}:${hash}:` : `${system}:`
  const records = system === 'psp' && pspStorage
    ? await pspStorage({ operation: 'read', store: 'saver', key: prefix, prefix: true }) as SaveRecord[]
    : await saves[system].list(prefix)
  return records.filter((state): state is Snapshot =>
    'system' in state && state.system === system && (!hash || state.hash === hash) && (!build || state.build === build))
    .sort((a, b) => b.savedAt - a.savedAt)
}

export async function getState(key: string): Promise<Snapshot | undefined> {
  const system = systemForKey(key)
  const record = system === 'psp' && pspStorage
    ? await pspStorage({ operation: 'read', store: 'saver', key }) as SaveRecord | undefined
    : await saves[system].get(key)
  if (record && 'system' in record) return record
}

export async function removeState(state: Snapshot): Promise<void> {
  if (state.system === 'psp' && pspStorage) {
    await pspStorage({ operation: 'remove', store: 'saver', key: state.key })
  } else {
    await saves[state.system].remove(state.key)
  }
}

export async function renameState(key: string, label: string): Promise<void> {
  const system = systemForKey(key)
  if (system === 'psp' && pspStorage) await pspStorage({ operation: 'rename', key, label })
  else await saves[system].rename(key, label)
}

export async function putState(system: ConsoleSystem, hash: string, build: string, kind: SaveKind, label: string, data: Uint8Array, gameName?: string, preview?: Blob) {
  if (!data.length) throw new Error('内核返回了空存档')
  const slot = kind === 'quick' ? 'quick' : kind === 'auto' ? 'auto:' + autoSlot() : newSaveSlot()
  const value: Snapshot = { key: `${system}:${hash}:${build}:${slot}`, system, hash, build, slot, kind, label, gameName, data, preview, savedAt: Date.now() }
  if (system === 'psp' && pspStorage) await pspStorage({ operation: 'write', store: 'saver', value })
  else await saves[system].put(value)
}

export async function getBattery(key: string) {
  const record = await saves[systemForKey(key)].get(`battery:${key}`)
  return record && 'data' in record && record.data instanceof Blob ? record.data : undefined
}

export const putBattery = (key: string, data: Blob) =>
  saves[systemForKey(key)].put({ key: `battery:${key}`, data })

export type PspSaveFile = { path: string; data: Uint8Array }
const pspSavedataKey = 'psp:memory-stick'

export async function getPspSavedata() {
  const record = pspStorage
    ? await pspStorage({ operation: 'read', store: 'battery', key: pspSavedataKey }) as SaveRecord | undefined
    : await saves.psp.get(`battery:${pspSavedataKey}`)
  return record && 'files' in record ? record.files : []
}

export async function putPspSavedata(files: PspSaveFile[]) {
  const value: PspSavedata = { key: pspSavedataKey, files }
  if (pspStorage) await pspStorage({ operation: 'write', store: 'battery', value })
  else await saves.psp.put({ ...value, key: `battery:${value.key}` })
}

const maxGameSize = (system: ConsoleSystem) => system === 'ps1' ? ps1MaxFileSize : (system === 'psp' ? 2048 : 64) * 1024 * 1024

async function discHash(fileId: string, dependencies: DiscDependency[]): Promise<string> {
  const tracks = dependencies.filter(file => file.kind !== 'bios').map(file => `${file.fileName}:${ps1FileIdentity(file)}`).sort()
  return tracks.length ? sha256(new TextEncoder().encode(JSON.stringify([fileId, ...tracks])).buffer) : fileId
}

export async function importPs1Games(files: File[]): Promise<Game[]> {
  const selected = new Map<string, File>()
  for (const file of files) {
    romExtension('ps1', file.name)
    if (!validDiscFileName(file.name) || selected.has(file.name)) throw new Error(`PS1 文件名无效或重复：${file.name}`)
    if (!file.size || file.size > ps1MaxFileSize) throw new Error(`PS1 文件需在 1 字节至 900 MiB 之间：${file.name}`)
    selected.set(file.name, file)
  }
  const usedTracks = new Set<string>()
  const discs: Array<{ file: File; tracks: File[] }> = []
  for (const file of files) {
    if (/\.bin$/i.test(file.name)) continue
    const tracks = /\.cue$/i.test(file.name) ? (await cueTracks(file)).map(name => {
      const track = selected.get(name)
      if (!track) throw new Error(`请选择 ${file.name} 以及它引用的 ${name}`)
      usedTracks.add(name)
      return track
    }) : []
    if (tracks.reduce((size, track) => size + track.size, file.size) > ps1MaxDiscSize) throw new Error('PS1 游戏及依赖的总大小超过 1 GiB')
    await validatePs1Disc(file.name, file, tracks.map(track => ({ fileName: track.name, file: track })))
    discs.push({ file, tracks })
  }
  const orphan = files.find(file => /\.bin$/i.test(file.name) && !usedTracks.has(file.name))
  if (orphan) throw new Error(`请同时选择 ${orphan.name} 对应的 CUE 文件`)
  const imported: Game[] = []
  for (const { file, tracks } of discs) {
    const dependencies: DiscDependency[] = []
    for (const track of tracks) dependencies.push({ fileName: track.name, hash: await sha256(await track.arrayBuffer()), file_size: track.size })
    const fileHash = await sha256(await file.arrayBuffer())
    const game: Game = { hash: await discHash(fileHash, dependencies), name: file.name.replace(/\.[^.]+$/, ''), fileName: file.name, file_size: file.size, dependencies }
    const existing = await getGame('ps1', game.hash)
    if (existing) {
      const { file: _, files: __, ...metadata } = existing
      imported.push(metadata)
    } else {
      await cacheGame('ps1', game, file, tracks.map(track => ({ fileName: track.name, file: track })))
      imported.push(game)
    }
  }
  return imported
}

export async function importGame(system: ConsoleSystem, file: File): Promise<Game> {
  romExtension(system, file.name)
  if (!file.size || file.size > maxGameSize(system)) throw new Error(`ROM 需在 1 字节至 ${system === 'psp' ? '2 GB' : '64 MB'} 之间`)
  const game: Game = { hash: await sha256(await file.arrayBuffer()), name: file.name.replace(/\.[^.]+$/, ''), fileName: file.name, file_size: file.size }
  await cacheGame(system, game, file)
  return game
}
export async function cacheGame(system: ConsoleSystem, game: Game, file: Blob, files?: DiscFile[], signal?: AbortSignal) {
  const record: StoredGame = {
    ...game,
    // Catalog entries can contain Vue proxies, which IndexedDB cannot clone.
    tags: game.tags ? [...game.tags] : undefined,
    dependencies: game.dependencies?.map(dependency => ({ ...dependency })),
    key: `${system}:${game.hash}`,
    file,
    files,
  }
  if (system === 'psp' && pspStorage) await pspStorage({ operation: 'write', store: 'roms', value: record })
  else await gameLibraries[system].put(record, signal)
}
export function readCachedConsoleCatalog(system: ConsoleSystem, source: string): Promise<Game[] | undefined> {
  return readCatalogCache(system, new URL(source).href, value => parseCatalog(system, value, source))
}

export async function loadCatalog(system: ConsoleSystem, source: string, signal?: AbortSignal, refresh = false): Promise<Game[]> {
  const url = new URL(source)
  if (!['https:', 'http:'].includes(url.protocol)) throw new Error('游戏源需使用 HTTP 或 HTTPS 地址')
  async function requestCatalog(endpoint: string) {
    const response = await fetch(catalogRequestUrl(endpoint, refresh), {
      cache: 'no-store',
      signal: AbortSignal.any([AbortSignal.timeout(10000), ...(signal ? [signal] : [])]),
    })
    if (!response.ok) throw new Error(`读取游戏目录失败 (${response.status})`)
    const value: unknown = await response.json()
    return { value, games: await parseCatalog(system, value, url.href) }
  }
  const { value, games } = await requestCatalog(url.href).catch(error => {
    signal?.throwIfAborted()
    if (system !== 'ps1' || url.href !== DEFAULT_PS1_CATALOG_URL) throw error
    return requestCatalog('https://cdn.jsdelivr.net/gh/while-coder/ps1-roms@main/catalog.json')
  })
  signal?.throwIfAborted()
  await cacheCatalog(system, url.href, value, signal)
  signal?.throwIfAborted()
  return games
}

async function parseCatalog(system: ConsoleSystem, value: unknown, source: string): Promise<Game[]> {
  const catalog = value as { games?: unknown[]; size_only_games?: unknown; rom_url_base?: string; dependency_files?: unknown } | null
  if (!Array.isArray(catalog?.games)) throw new Error('游戏目录缺少 games 数组')
  const base = catalogDownloadBase(source, catalog.rom_url_base)
  const resolveDependencies = system === 'ps1' ? ps1DependencyResolver(catalog.dependency_files, base) : undefined
  const sizeOnlyGames = system === 'ps1' ? catalog.size_only_games : undefined
  if (sizeOnlyGames !== undefined && !Array.isArray(sizeOnlyGames)) throw new Error('PS1 目录的 size_only_games 需为数组')
  // Older clients can still read the games array without rejecting the catalog.
  const entries = [...catalog.games, ...(sizeOnlyGames ?? [])]
  const games: Game[] = await Promise.all(entries.map(async value => {
    const entry = value as Record<string, unknown> | null
    if (!entry || typeof entry.name !== 'string' || typeof entry.download_url !== 'string' || !entry.download_url.trim() || typeof entry.file_size !== 'number' || !Number.isSafeInteger(entry.file_size) || entry.file_size <= 0 || entry.file_size > maxGameSize(system)) throw new Error('游戏目录条目需包含 name、download_url 和有效的 file_size')
    const fileHash = typeof entry.sha256 === 'string' && /^[a-f0-9]{64}$/i.test(entry.sha256) ? entry.sha256.toLowerCase() : undefined
    if (!fileHash && (system !== 'ps1' || entry.sha256 !== undefined)) throw new Error('游戏目录条目的 SHA-256 无效')
    const download = system === 'ps1' ? ps1DownloadUrl(entry.download_url, base) : new URL(entry.download_url, base).href
    if (system !== 'ps1' && !['https:', 'http:'].includes(new URL(download).protocol)) throw new Error('无效的 ROM 下载地址')
    const fileName = typeof entry.file_name === 'string' ? entry.file_name : decodeURIComponent(new URL(download).pathname.split('/').pop() ?? '')
    romExtension(system, fileName)
    const fileId = fileHash ?? await sha256(new TextEncoder().encode(ps1FileIdentity({ fileName, file_size: entry.file_size, download_url: download })).buffer)
    const metadata: Game = { hash: fileId, name: entry.name, fileName, file_size: entry.file_size, download_url: download,
      screenshot_url: catalogScreenshotUrl(entry.screenshot_url, base),
      genre: typeof entry.genre === 'string' ? entry.genre : undefined, publisher: typeof entry.publisher === 'string' ? entry.publisher : undefined,
      tags: Array.isArray(entry.tags) ? entry.tags.filter((tag): tag is string => typeof tag === 'string') : undefined }
    if (!resolveDependencies) return metadata
    if (!validDiscFileName(fileName) || !/\.(cue|chd)$/i.test(fileName)) throw new Error(`PS1 目录条目须使用 CUE 或 CHD：${fileName}`)
    const dependencies = resolveDependencies(fileName, entry.file_size, entry.dependencies)
    if (/\.cue$/i.test(fileName) && !dependencies.some(file => file.kind !== 'bios')) throw new Error(`PS1 目录缺少 CUE 的 BIN 依赖：${fileName}`)
    return { ...metadata, hash: await discHash(fileId, dependencies), dependencies }
  }))
  return [...new Map(games.map(game => [game.hash, game])).values()]
}
// A queue task owns its partial file. Dropping the task releases the blob.
export type DownloadCheckpoint = { partial?: { url: string; tag: string; data: Blob } }

export async function acquireGame(system: ConsoleSystem, game: Game, signal: AbortSignal, progress: (received: number, total: number) => void, checkpoint?: DownloadCheckpoint): Promise<SavedGame> {
  signal.throwIfAborted()
  const cached = await getGame(system, game.hash)
  if (cached && system !== 'ps1' && (system !== 'psp' || hasGameFile(cached))) return cached
  const dependencies = game.dependencies ?? []
  const includesDependencies = dependencies.every(entry => cached?.files?.some(file => file.fileName === entry.fileName && file.kind === entry.kind && file.file.size === entry.file_size)
    && cached.dependencies?.some(file => file.fileName === entry.fileName && ps1FileIdentity(file) === ps1FileIdentity(entry) && file.kind === entry.kind))
  if (system === 'ps1' && cached && cached.file.size === game.file_size && includesDependencies) return cached
  if (!game.download_url) throw new Error('本地 ROM 已移除，请重新导入')
  const total = dependencies.reduce((size, dependency) => size + dependency.file_size, game.file_size)
  let loaded = 0
  const download = async (entry: DiscDependency): Promise<Blob> => {
    try {
      const file = await downloadFile(entry, signal, received => progress(loaded + received, total), {
        timeout: system === 'ps1' ? 30 * 60_000 : 120_000,
        checksum: system === 'ps1' ? undefined : entry.hash,
      }, checkpoint)
      loaded += file.size
      return file
    } catch (error) {
      if (signal.aborted || system !== 'ps1') throw error
      throw new Error(`${entry.fileName}：${error instanceof Error ? error.message : String(error)}`)
    }
  }
  const file = await download(game)
  const files: DiscFile[] = []
  for (const dependency of dependencies) files.push({ fileName: dependency.fileName, file: await download(dependency), kind: dependency.kind })
  if (system === 'ps1') await validatePs1Disc(game.fileName, file, files)
  signal.throwIfAborted()
  await cacheGame(system, game, file, system === 'ps1' ? files : undefined, signal)
  return { ...game, file, files }
}

async function downloadFile(game: DiscDependency, signal: AbortSignal, progress: (received: number) => void, { timeout, checksum }: { timeout: number; checksum?: string }, checkpoint?: DownloadCheckpoint): Promise<Blob> {
  signal.throwIfAborted()
  if (!game.download_url) throw new Error('缺少下载地址')
  const controller = new AbortController()
  const abort = () => controller.abort(signal.reason)
  signal.addEventListener('abort', abort, { once: true })
  const timer = setTimeout(() => controller.abort(new DOMException('下载超时', 'TimeoutError')), timeout)
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined
  const chunks: BlobPart[] = []
  let received = 0, tag: string | null = null
  const url = game.download_url
  const request = (offset?: number) => waitForDownload(fetch(url, {
    signal: controller.signal,
    headers: offset ? { Range: 'bytes=' + offset + '-' } : undefined,
  }), controller.signal)
  try {
    const partial = checkpoint?.partial
    let response: Response | undefined
    if (checkpoint && partial?.url === url && partial.data.size < game.file_size) {
      const offset = partial.data.size
      // A single range avoids If-Range preflights on cross-origin sources.
      // Only append when both the strong ETag and exact byte interval match.
      response = await request(offset).catch(() => undefined)
      controller.signal.throwIfAborted()
      if (response?.status === 206 && response.headers.get('etag') === partial.tag &&
          response.headers.get('content-range') === 'bytes ' + offset + '-' + (game.file_size - 1) + '/' + game.file_size) {
        chunks.push(partial.data)
        received = offset
        progress(received)
      } else if (response?.status !== 200) {
        void response?.body?.cancel().catch(() => {})
        response = undefined
      }
      delete checkpoint.partial
    }
    response ??= await request()
    tag = response.headers.get('etag')
    if (!response.ok) throw new Error(`下载失败 (${response.status})`)
    reader = response.body?.getReader()
    if (!reader) throw new Error('浏览器不支持流式下载')
    while (true) {
      const { value, done } = await waitForDownload(reader.read(), controller.signal)
      if (done) break
      received += value.length
      if (received > game.file_size) throw new Error('下载大小与游戏目录不一致')
      chunks.push(value as BlobPart); progress(received)
    }
  } catch (error) {
    if (checkpoint && received > 0 && received < game.file_size && tag?.startsWith('"')) {
      checkpoint.partial = { url, tag, data: new Blob(chunks) }
    }
    controller.abort()
    throw error
  } finally {
    clearTimeout(timer)
    signal.removeEventListener('abort', abort)
    if (reader) {
      // Some WebViews leave the stream cleanup promise pending after aborting fetch.
      void reader.cancel().catch(() => {})
      reader.releaseLock()
    }
  }
  signal.throwIfAborted()
  const file = new Blob(chunks)
  if (received !== game.file_size) throw new Error('下载大小与游戏目录不一致')
  if (checksum && await sha256(await file.arrayBuffer()) !== checksum) throw new Error('ROM 校验失败，请刷新游戏目录后重试')
  signal.throwIfAborted()
  return file
}

function waitForDownload<T>(pending: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason)
    const cleanup = () => signal.removeEventListener('abort', abort)
    if (signal.aborted) abort()
    else signal.addEventListener('abort', abort, { once: true })
    void pending.then(value => {
      cleanup()
      resolve(value)
    }, error => {
      cleanup()
      reject(error)
    })
  })
}
