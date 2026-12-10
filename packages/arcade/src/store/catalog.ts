import { getCachedCatalog, putCachedCatalog } from './library'
import { catalogDownloadBase, catalogRequestUrl } from '../../../shared/romUrl'

export interface CatalogFile {
  file_name: string
  download_url: string
  file_size: number
  sha256: string
  dependencies?: string[]
}
export interface CatalogGame extends CatalogFile {
  name?: string
  name_en?: string
  screenshot_url?: string
  genre?: string
  publisher?: string
  tags?: string[]
  system?: string
  rom_name: string
  dependencies: string[]
}
export interface ArcadeCatalog {
  rom_url_base?: string
  games: CatalogGame[]
  dependency_files: CatalogFile[]
}

const defaultCatalogUrl = 'https://raw.githubusercontent.com/while-coder/arcade-roms-unified/main/catalog.json'
export const DEFAULT_CATALOG_URLS = [defaultCatalogUrl]
const previousCatalogCacheKeys = [
  'https://raw.githubusercontent.com/while-coder/arcade-roms/main/catalog.json',
  'https://raw.githubusercontent.com/while-coder/neogeo-roms/main/catalog.json',
]
const configuredUrls = String(import.meta.env.VITE_ARCADE_CATALOG_URLS ?? '').trim()
const catalogUrls = [...new Set(configuredUrls ? configuredUrls.split(/[\s,]+/).filter(Boolean) : DEFAULT_CATALOG_URLS)]
interface CatalogResult { catalog: ArcadeCatalog; stale: boolean; error?: string }
const loadedCatalogs = new Map<string, Promise<CatalogResult>>()
const downloadBase = import.meta.env.VITE_ARCADE_ROM_URL_BASE?.trim()
const archiveName = /^[a-z0-9_+\-]+\.zip$/i

function remoteUrl(value: string, base = window.location.href): string {
  const url = new URL(value, base)
  if (url.protocol !== 'https:' && url.origin !== window.location.origin) throw new Error('目录和下载地址必须使用 HTTPS')
  if (url.username || url.password) throw new Error('目录和下载地址不能包含登录信息')
  return url.href
}

function parseCatalog(value: unknown, source: string): ArcadeCatalog {
  if (!value || typeof value !== 'object' || !('games' in value) || !Array.isArray(value.games)) throw new Error('游戏目录格式无效')
  const romUrlBase = 'rom_url_base' in value ? value.rom_url_base : undefined
  const base = remoteUrl(catalogDownloadBase(source, romUrlBase))
  const readFile = (value: unknown): CatalogFile => {
    if (!value || typeof value !== 'object') throw new Error('游戏目录文件信息无效')
    const file = value as CatalogFile
    validateCatalogFile(file)
    if (typeof file.download_url !== 'string' || !file.download_url.trim() ||
        (file.dependencies !== undefined && (!Array.isArray(file.dependencies) || file.dependencies.some(name => typeof name !== 'string' || !archiveName.test(name))))) {
      throw new Error(`游戏目录下载地址或依赖信息无效：${file.file_name}`)
    }
    return { ...file, sha256: file.sha256.toLowerCase(), download_url: remoteUrl(file.download_url, base) }
  }
  const games = value.games.map(value => {
    const file = readFile(value) as CatalogGame
    if (typeof file.rom_name !== 'string' || file.file_name !== `${file.rom_name}.zip` || !Array.isArray(file.dependencies)) throw new Error(`游戏目录缺少驱动或依赖信息：${file.file_name}`)
    return file
  })
  const dependencies = 'dependency_files' in value ? value.dependency_files : []
  if (!Array.isArray(dependencies)) throw new Error('游戏目录依赖列表无效')
  const catalog: ArcadeCatalog = { games, dependency_files: dependencies.map(readFile) }
  if (romUrlBase !== undefined) catalog.rom_url_base = base
  const files = new Map<string, CatalogFile>()
  for (const file of [...catalog.dependency_files, ...games]) {
    const existing = files.get(file.file_name)
    if (existing && (existing.sha256 !== file.sha256 || existing.file_size !== file.file_size)) throw new Error(`游戏目录存在冲突文件：${file.file_name}`)
    files.set(file.file_name, file)
  }
  for (const game of games) dependencyPlan(game, catalog)
  return catalog
}

async function readCachedCatalogEntry(url: string): Promise<ArcadeCatalog | undefined> {
  try {
    const cached = await getCachedCatalog(url)
    if (cached) return parseCatalog(cached.catalog, url)
  } catch { /* A bad cache entry must not block a network refresh. */ }
}

async function readCachedCatalog(url: string): Promise<ArcadeCatalog | undefined> {
  const cached = await readCachedCatalogEntry(url)
  if (cached || url !== defaultCatalogUrl) return cached

  const previous = (await Promise.all(previousCatalogCacheKeys.map(readCachedCatalogEntry)))
    .filter(catalog => catalog !== undefined)
  if (!previous.length) return

  return {
    games: previous.flatMap(catalog => catalog.games),
    dependency_files: previous.flatMap(catalog => catalog.dependency_files),
  }
}

export async function readCachedArcadeCatalogs(): Promise<ArcadeCatalog[]> {
  const catalogs = await Promise.all(catalogUrls.map(source => readCachedCatalog(remoteUrl(source))))
  return catalogs.filter(catalog => catalog !== undefined)
}

async function readCatalog(url: string, signal?: AbortSignal, refresh = false): Promise<CatalogResult> {
  signal?.throwIfAborted()
  const cached = await readCachedCatalog(url)
  const abort = new AbortController()
  const cancel = () => abort.abort()
  signal?.addEventListener('abort', cancel, { once: true })
  const timer = setTimeout(cancel, 8_000)
  try {
    signal?.throwIfAborted()
    if (navigator.onLine === false) throw new Error('当前处于离线状态')
    const response = await fetch(catalogRequestUrl(url, refresh), { cache: 'no-store', signal: abort.signal })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    const catalog = parseCatalog(await response.json(), url)
    signal?.throwIfAborted()
    // Cache only a fully validated manifest. A failed refresh must not replace
    // the last usable catalog or clear previously imported ROMs and snapshots.
    try { await putCachedCatalog({ url, catalog }) } catch { /* Use the fresh catalog in memory. */ }
    signal?.throwIfAborted()
    return { catalog, stale: false }
  } catch (error) {
    if (signal?.aborted) throw error
    const detail = abort.signal.aborted ? '连接超时' : error instanceof Error ? error.message : String(error)
    if (cached) return { catalog: cached, stale: true, error: detail }
    throw new Error(`读取游戏目录失败：${url}（${detail}）。首次使用需联网读取目录，请确认目录已发布。`)
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', cancel)
  }
}

function loadCatalog(source: string, signal?: AbortSignal, refresh = false): Promise<CatalogResult> {
  const url = remoteUrl(source)
  let loading = loadedCatalogs.get(url)
  if (!loading || refresh) {
    loading = readCatalog(url, signal, refresh).catch(error => {
      if (loadedCatalogs.get(url) === loading) loadedCatalogs.delete(url)
      throw error
    })
    loadedCatalogs.set(url, loading)
  }
  return loading
}

export async function loadCatalogs(signal?: AbortSignal, refresh = false): Promise<{ catalogs: ArcadeCatalog[]; errors: string[]; fresh: number; bySource: Record<string, ArcadeCatalog> }> {
  const results = await Promise.allSettled(catalogUrls.map(url => loadCatalog(url, signal, refresh)))
  signal?.throwIfAborted()
  return {
    catalogs: results.flatMap(result => result.status === 'fulfilled' ? [result.value.catalog] : []),
    errors: results.flatMap(result => result.status === 'rejected' ? [result.reason instanceof Error ? result.reason.message : String(result.reason)] : result.value.error ? [result.value.error] : []),
    fresh: results.filter(result => result.status === 'fulfilled' && !result.value.stale).length,
    bySource: Object.fromEntries(results.flatMap((result, index) => result.status === 'fulfilled' ? [[remoteUrl(catalogUrls[index]), result.value.catalog]] : [])),
  }
}

export async function findCatalogGame(hash: string, signal?: AbortSignal): Promise<{ game: CatalogGame; catalog: ArcadeCatalog } | undefined> {
  const results = await Promise.allSettled(catalogUrls.map(async url => loadCatalog(url, signal)))
  signal?.throwIfAborted()
  for (const result of results) {
    if (result.status !== 'fulfilled') continue
    const catalog = result.value.catalog
    const game = catalog.games.find(item => item.sha256.toLowerCase() === hash.toLowerCase())
    if (game) return { game, catalog }
  }
  const failure = results.find(result => result.status === 'rejected')
  if (failure?.status === 'rejected') throw failure.reason
}

export async function findCachedCatalogGame(hash: string) {
  for (const source of catalogUrls) {
    const catalog = await readCachedCatalog(remoteUrl(source))
    const game = catalog?.games.find(item => item.sha256.toLowerCase() === hash.toLowerCase())
    if (catalog && game) return { game, catalog }
  }
}

export function dependencyPlan(game: CatalogGame, catalog: ArcadeCatalog): CatalogFile[] {
  // A parent may itself be a game with dependencies. Preserve those edges even
  // when dependency_files also supplies the same archive's download metadata.
  const files = new Map<string, CatalogFile>()
  for (const file of [...catalog.dependency_files, ...catalog.games]) files.set(file.file_name, file)
  const result: CatalogFile[] = []
  const visited = new Set<string>(), visiting = new Set([game.file_name])
  function visit(name: string) {
    if (visiting.has(name)) throw new Error(`游戏目录存在循环依赖：${name}`)
    if (visited.has(name)) return
    const file = files.get(name)
    if (!file) throw new Error(`游戏目录缺少依赖信息：${name}`)
    validateCatalogFile(file)
    visiting.add(name)
    for (const dependency of file.dependencies ?? []) visit(dependency)
    visiting.delete(name); visited.add(name); result.push(file)
  }
  validateCatalogFile(game)
  for (const name of game.dependencies) visit(name)
  return result
}

export function validateCatalogFile(file: CatalogFile) {
  if (typeof file.file_name !== 'string' || !archiveName.test(file.file_name) || typeof file.sha256 !== 'string' || !/^[a-f0-9]{64}$/i.test(file.sha256) ||
      !Number.isSafeInteger(file.file_size) || file.file_size <= 0 || file.file_size > 128 * 1024 * 1024) {
    throw new Error(`游戏目录文件信息无效：${file.file_name}`)
  }
}

export function downloadUrl(file: CatalogFile): string {
  return remoteUrl(downloadBase ? `${downloadBase.replace(/\/+$/, '')}/${encodeURIComponent(file.file_name)}` : file.download_url)
}
