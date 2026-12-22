import { openPlatformLibrary, requestResult, transactionDone } from '../../../shared/platformLibrary'
import { createFileLibrary } from '../../../shared/romStorage'
import { romKey, type RomEntry } from './romCatalog'

export type CachedRom = {
  key: string
  name: string
  bytes: Uint8Array
  size: number
  sha256?: string
  genre?: string
  publisher?: string
  mapper?: number
  tags?: string[]
  screenshot_url?: string
  savedAt: number
  lastPlayedAt?: number
}

const STORE_NAME = 'roms'

async function listWebRoms(): Promise<Omit<CachedRom, 'bytes'>[]> {
  const db = await openPlatformLibrary('nes')
  const tx = db.transaction(STORE_NAME, 'readonly')
  const done = transactionDone(tx)
  const summaries: Omit<CachedRom, 'bytes'>[] = []
  const request = tx.objectStore(STORE_NAME).openCursor()
  request.onsuccess = () => {
    const cursor = request.result
    if (!cursor) return
    const { bytes: _, ...summary } = cursor.value as CachedRom
    summaries.push(summary)
    cursor.continue()
  }
  await done
  return summaries
}

async function getWebRom(key: string): Promise<CachedRom | undefined> {
  const db = await openPlatformLibrary('nes')
  const tx = db.transaction(STORE_NAME, 'readonly')
  const done = transactionDone(tx)
  const rom = await requestResult<CachedRom | undefined>(tx.objectStore(STORE_NAME).get(key))
  await done
  return rom
}

export async function saveCachedRom(entry: RomEntry, bytes: Uint8Array, signal?: AbortSignal): Promise<void> {
  await roms.put({
    key: romKey(entry),
    name: entry.name,
    bytes,
    size: bytes.byteLength,
    sha256: entry.sha256,
    genre: entry.genre,
    publisher: entry.publisher,
    mapper: entry.mapper,
    tags: entry.tags ? [...entry.tags] : undefined,
    screenshot_url: entry.screenshot_url,
    savedAt: Date.now(),
  }, signal)
}

async function putWebRom(record: CachedRom) {
  const db = await openPlatformLibrary('nes')
  const tx = db.transaction(STORE_NAME, 'readwrite')
  const done = transactionDone(tx)
  await requestResult(tx.objectStore(STORE_NAME).put(record))
  await done
}

async function removeWebRom(key: string): Promise<void> {
  const db = await openPlatformLibrary('nes')
  const tx = db.transaction(STORE_NAME, 'readwrite')
  const done = transactionDone(tx)
  await requestResult(tx.objectStore(STORE_NAME).delete(key))
  await done
}

const roms = createFileLibrary('nes/roms', {
  list: listWebRoms,
  get: getWebRom,
  put: putWebRom,
  remove: removeWebRom,
}, {
  key: rom => rom.key,
  split: ({ bytes, ...metadata }) => ({ metadata, files: [new Blob([bytes as Uint8Array<ArrayBuffer>])] }),
  join: async (metadata, [file]) => ({ ...metadata, bytes: new Uint8Array(await file.arrayBuffer()) }),
  summary: metadata => metadata,
})

export const listCachedRomSummaries = roms.list
export const getCachedRom = async (key: string) => await roms.get(key) ?? null
export const deleteCachedRom = roms.remove
