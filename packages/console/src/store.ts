import { cacheCatalog, readCatalogCache } from '../../shared/catalogCache'
import { catalogDownloadBase, catalogRequestUrl } from '../../shared/romUrl'
import { newSaveSlot, type SaveKind } from '../../shared/saveSlots'
import type { GameSystem } from '../../shared/playHistory'
import { DEFAULT_PS1_CATALOG_URL, romExtension, systems, type ConsoleSystem } from './systems'
import { cueTracks, ps1DependencyResolver, ps1DownloadUrl, ps1FileIdentity, ps1MaxDiscSize, ps1MaxFileSize, validDiscFileName, validatePs1Disc, type DiscDependency, type DiscFile } from './ps1Discs'

export type Game = { hash: string; name: string; fileName: string; file_size: number; download_url?: string; screenshot_url?: string; genre?: string; publisher?: string; tags?: string[]; dependencies?: DiscDependency[] }
export type SavedGame = Game & { file: Blob; files?: DiscFile[] }
export function hasGameFile(game: Game): game is SavedGame {
  return 'file' in game && game.file instanceof Blob && game.file.size > 0
}
export type Snapshot = { key: string; system: ConsoleSystem; hash: string; build: string; slot: string; kind: SaveKind; label: string; gameName?: string; savedAt: number; data: Uint8Array; preview?: Blob }
type Battery = { key: string; data: Blob }
type PspStore = 'games' | 'states' | 'battery' | 'previews'
export type PspStorageRequest =
  | { operation: 'read'; store: PspStore; key: string; prefix?: true }
  | { operation: 'write'; store: PspStore; value: { key: string } }
  | { operation: 'remove'; store: PspStore; key: string }
  | { operation: 'rename'; key: string; label: string }
let pspStorage: ((request: PspStorageRequest) => Promise<unknown>) | undefined

export function registerPspStorage(access: NonNullable<typeof pspStorage>) {
  pspStorage = access
}

// The desktop PSP player may run at a different origin. Its library and saves
// still belong to the lobby's IndexedDB, including data from older releases.
export function accessPspStorage(request: PspStorageRequest): Promise<unknown> {
  const key = request.operation === 'write' ? request.value.key : request.key
  if (typeof key !== 'string' || !key.startsWith('psp:')) throw new Error('无效的 PSP 存储键')
  if (request.operation === 'rename') return renameState(key, request.label)
  if (!['games', 'states', 'battery', 'previews'].includes(request.store)) throw new Error('无效的 PSP 存储表')
  switch (request.operation) {
    case 'read': {
      const range = request.prefix ? IDBKeyRange.bound(key, key + '\uffff') : key
      if (request.store === 'games' && request.prefix) {
        return read<SavedGame[]>('games', range).then(games => games.map(({ file: _, files: __, ...game }) => game))
      }
      return read(request.store, range)
    }
    case 'write': return write(request.store, request.value)
    case 'remove': return write(request.store, key, true)
  }
}

let database: Promise<IDBDatabase> | undefined
let previewDatabase: Promise<IDBDatabase> | undefined
function openDatabase(name: string, stores: string[]) {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(name)
    request.onupgradeneeded = () => {
      for (const store of stores) request.result.createObjectStore(store, { keyPath: 'key' })
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}
function db() {
  return database ??= openDatabase('console-library', ['games', 'states', 'battery']).catch(error => { database = undefined; throw error })
}
function databaseFor(store: string) {
  if (store !== 'previews') return db()
  return previewDatabase ??= openDatabase('game-card-previews', ['previews']).catch(error => { previewDatabase = undefined; throw error })
}
async function read<T>(store: string, key?: string | IDBKeyRange): Promise<T> {
  const first = key instanceof IDBKeyRange ? key.lower : key
  if (pspStorage && first?.startsWith('psp:')) {
    return await pspStorage({ operation: 'read', store: store as PspStore, key: first, prefix: typeof key === 'string' ? undefined : true }) as T
  }
  const database = await databaseFor(store)
  return new Promise((resolve, reject) => {
    const tx = database.transaction(store), request = typeof key === 'string' ? tx.objectStore(store).get(key) : tx.objectStore(store).getAll(key)
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}
async function write(store: string, value: unknown, remove = false): Promise<void> {
  const record = value as { key: string }
  const key = remove ? value as string : record.key
  if (pspStorage && key.startsWith('psp:')) {
    await pspStorage(remove ? { operation: 'remove', store: store as PspStore, key } : { operation: 'write', store: store as PspStore, value: record })
    return
  }
  const database = await databaseFor(store)
  return new Promise((resolve, reject) => {
    const tx = database.transaction(store, 'readwrite')
    if (remove) tx.objectStore(store).delete(value as string)
    else tx.objectStore(store).put(value)
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
    tx.onabort = () => reject(tx.error ?? new Error('保存失败，请检查设备存储空间'))
  })
}
export async function sha256(bytes: ArrayBuffer): Promise<string> {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), byte => byte.toString(16).padStart(2, '0')).join('')
}
export const listGames = (system: ConsoleSystem) => read<(SavedGame & { key: string })[]>('games', IDBKeyRange.bound(system + ':', system + ':\uffff'))
export const getGame = (system: ConsoleSystem, hash: string) => read<SavedGame | undefined>('games', `${system}:${hash}`)
export const removeGame = (system: ConsoleSystem, hash: string) => write('games', `${system}:${hash}`, true)
type GamePreview = { key: string; image: Blob }
export const getGamePreview = async (system: GameSystem, hash: string) =>
  (await read<GamePreview | undefined>('previews', `${system}:${hash}`))?.image
export async function putGamePreview(system: GameSystem, hash: string, image: Blob | undefined) {
  if (!image?.size) throw new Error('无法获取当前游戏画面')
  if (image.size > 512 * 1024) {
    const frame = await createImageBitmap(image)
    try {
      const scale = Math.min(1, 512 / Math.max(frame.width, frame.height))
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(frame.width * scale))
      canvas.height = Math.max(1, Math.round(frame.height * scale))
      const context = canvas.getContext('2d')
      if (!context) throw new Error('无法生成游戏封面')
      context.drawImage(frame, 0, 0, canvas.width, canvas.height)
      const resized = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.85))
      if (!resized?.size) throw new Error('无法生成游戏封面')
      image = resized
    } finally { frame.close() }
  }
  await write('previews', { key: `${system}:${hash}`, image } satisfies GamePreview)
}
export async function listStates(system: ConsoleSystem, hash?: string, build?: string) {
  const prefix = hash ? `${system}:${hash}:` : `${system}:`
  const states = await read<Snapshot[]>('states', IDBKeyRange.bound(prefix, `${prefix}\uffff`))
  return states.filter(state => state.system === system && (!hash || state.hash === hash) && (!build || state.build === build))
    .sort((a, b) => b.savedAt - a.savedAt)
}
export const getState = (key: string) => read<Snapshot | undefined>('states', key)
export const removeState = (state: Snapshot) => write('states', state.key, true)
export async function renameState(key: string, label: string): Promise<void> {
  if (pspStorage && key.startsWith('psp:')) {
    await pspStorage({ operation: 'rename', key, label })
    return
  }
  const database = await db()
  return new Promise((resolve, reject) => {
    const tx = database.transaction('states', 'readwrite')
    const store = tx.objectStore('states')
    const request = store.get(key)
    request.onsuccess = () => {
      const current = request.result as Snapshot | undefined
      if (current) store.put({ ...current, label })
    }
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(tx.error ?? new Error('无法重命名存档'))
  })
}
export async function putState(system: ConsoleSystem, hash: string, build: string, kind: SaveKind, label: string, data: Uint8Array, gameName?: string, preview?: Blob) {
  if (!data.length) throw new Error('内核返回了空存档')
  const slot = kind === 'quick' ? 'quick' : newSaveSlot()
  await write('states', { key: `${system}:${hash}:${build}:${slot}`, system, hash, build, slot, kind, label, gameName, data, preview, savedAt: Date.now() } satisfies Snapshot)
}
export const getBattery = async (key: string) => (await read<Battery | undefined>('battery', key))?.data
export const putBattery = (key: string, data: Blob) => write('battery', { key, data })
export type PspSaveFile = { path: string; data: Uint8Array }
const pspSavedataKey = 'psp:memory-stick'
export const getPspSavedata = async () => (await read<{ files: PspSaveFile[] } | undefined>('battery', pspSavedataKey))?.files ?? []
export const putPspSavedata = (files: PspSaveFile[]) => write('battery', { key: pspSavedataKey, files })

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
export const cacheGame = (system: ConsoleSystem, game: Game, file: Blob, files?: DiscFile[]) => write('games', {
  ...game,
  // Catalog entries can contain Vue proxies. IndexedDB cannot clone a proxied
  // tags array, even after spreading the outer entry into a plain object.
  tags: game.tags ? [...game.tags] : undefined,
  dependencies: game.dependencies?.map(dependency => ({ ...dependency })),
  key: `${system}:${game.hash}`,
  file,
  files,
})
const catalogKey = (system: ConsoleSystem, source: string) => `${system}:${new URL(source).href}`

export async function readCachedConsoleCatalog(system: ConsoleSystem, source: string): Promise<Game[] | undefined> {
  const catalog = await readCatalogCache(catalogKey(system, source), value => parseCatalog(system, value, source).catch(() => undefined))
  if (catalog !== undefined || source !== systems[system].catalogUrl) return catalog
  try {
    // Older versions kept a normalized copy in localStorage.
    const cached: unknown = JSON.parse(localStorage.getItem(`console:${system}:catalog`) ?? 'null')
    if (Array.isArray(cached)) return cached.filter(game => typeof game?.hash === 'string' && typeof game.name === 'string')
  } catch { /* Continue with a network refresh. */ }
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
  await cacheCatalog(catalogKey(system, url.href), value, signal)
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
      screenshot_url: typeof entry.screenshot_url === 'string' ? new URL(entry.screenshot_url, base).href : undefined,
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
export async function acquireGame(system: ConsoleSystem, game: Game, signal: AbortSignal, progress: (received: number, total: number) => void): Promise<SavedGame> {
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
      })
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
  await cacheGame(system, game, file, system === 'ps1' ? files : undefined)
  return { ...game, file, files }
}

async function downloadFile(game: DiscDependency, signal: AbortSignal, progress: (received: number) => void, { timeout, checksum }: { timeout: number; checksum?: string }): Promise<Blob> {
  signal.throwIfAborted()
  if (!game.download_url) throw new Error('缺少下载地址')
  const controller = new AbortController()
  const abort = () => controller.abort(signal.reason)
  signal.addEventListener('abort', abort, { once: true })
  const timer = setTimeout(() => controller.abort(new DOMException('下载超时', 'TimeoutError')), timeout)
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined
  const chunks: Uint8Array[] = []; let received = 0
  try {
    const response = await waitForDownload(fetch(game.download_url, { signal: controller.signal }), controller.signal)
    if (!response.ok) throw new Error(`下载失败 (${response.status})`)
    reader = response.body?.getReader()
    if (!reader) throw new Error('浏览器不支持流式下载')
    while (true) {
      const { value, done } = await waitForDownload(reader.read(), controller.signal)
      if (done) break
      received += value.length
      if (received > game.file_size) throw new Error('下载大小与游戏目录不一致')
      chunks.push(value); progress(received)
    }
  } catch (error) {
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
  const file = new Blob(chunks as BlobPart[])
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
