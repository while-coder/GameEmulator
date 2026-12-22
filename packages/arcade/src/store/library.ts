import { createFileLibrary } from '../../../shared/romStorage'
import type { ArcadeCatalog } from './catalog'
import { openPlatformLibrary, requestResult, transactionDone as done, type LibraryStore } from '../../../shared/platformLibrary'
import { newSaveSlot, saveKindOf, type SaveKind } from '../../../shared/saveSlots'
import { wasmSaveBuilds } from '../../../shared/saveBuilds'
export { saveKindOf } from '../../../shared/saveSlots'

export const CORE_BUILD = wasmSaveBuilds.arcade
export type ArchiveKind = 'game' | 'support'
export interface Archive {
  id: string
  name: string
  displayName?: string
  hash: string
  file: Blob
  size: number
  kind: ArchiveKind
  importedAt: number
  dependencies: string[]
}
// Persist bytes instead of file-backed Blobs: WebKit can lose the backing file
// when a cached record is rewritten. Keep accepting Blobs from older versions.
type StoredArchive = Omit<Archive, 'file'> & { file: ArrayBuffer | Blob }
export interface Snapshot {
  key: string
  kind?: SaveKind
  label?: string
  bundleKey?: string
  gameName: string
  gameHash: string
  dependencies: {name:string;hash:string}[]
  coreBuild: string
  state: Blob
  preview?: Blob
  savedAt: number
}
const db = () => openPlatformLibrary('arcade')

async function read<T>(store: LibraryStore, key?: string): Promise<T> {
  const database = await db()
  const records = database.transaction(store).objectStore(store)
  return requestResult<T>(key === undefined ? records.getAll() : records.get(key))
}
async function write(store: LibraryStore, value: StoredArchive | Snapshot | string, remove=false) {
  const d=await db(),tx=d.transaction(store,'readwrite'), completion=done(tx)
  if(remove)tx.objectStore(store).delete(value as string)
  else tx.objectStore(store).put(value)
  await completion
}
async function archiveNames() {
  const catalogs=await read<ArcadeCatalog[]>('catalog')
  // Older downloads only stored the ZIP name. Recover their display names
  // from local catalogs without waiting for a network refresh.
  return new Map(catalogs.flatMap(catalog=>catalog.games.flatMap(game=>{
    const name=game.name?.trim()||game.name_en?.trim()
    return name?[[game.sha256.toLowerCase(),name] as const]:[]
  })))
}

export async function listArchiveSummaries(): Promise<Omit<Archive, 'file'>[]> {
  const [summaries, names] = await Promise.all([archives.list(), archiveNames()])
  return summaries.map(summary => ({ ...summary, displayName: names.get(summary.hash.toLowerCase()) || summary.displayName }))
}

async function listWebArchives(): Promise<Omit<Archive, 'file'>[]> {
  const database = await db()
  const tx = database.transaction('roms', 'readonly')
  const completion = done(tx)
  const summaries: Omit<Archive, 'file'>[] = []
  const request = tx.objectStore('roms').openCursor()
  // Read one archive at a time so the lobby never holds a library of ZIP data in memory.
  request.onsuccess = () => {
    const cursor = request.result
    if (!cursor) return
    const { file: _, ...summary } = cursor.value as StoredArchive
    summaries.push(summary)
    cursor.continue()
  }
  await completion
  return summaries
}
export async function listSnapshots(): Promise<Snapshot[]> {
  const snapshots = await read<Snapshot[]>('saver')
  const quickGroups = new Set<string>()
  return snapshots.sort((a,b)=>b.savedAt-a.savedAt).filter(snapshot=>{
    if(saveKindOf(snapshot)==='normal')return true
    const group=`${snapshot.coreBuild}:${snapshot.gameHash}`
    if(quickGroups.has(group))return false
    quickGroups.add(group)
    return true
  })
}
export function snapshotBundleKey(snapshot: Snapshot): string {
  return snapshot.bundleKey ?? snapshot.key
}
export async function createSnapshot(snapshot: Snapshot, label: string): Promise<Snapshot> {
  const record: Snapshot = { ...snapshot, key: `${snapshotBundleKey(snapshot)}:${newSaveSlot()}`, bundleKey: snapshotBundleKey(snapshot), kind: 'normal', label }
  await putSnapshot(record)
  return record
}
export async function renameSnapshot(key: string, label: string): Promise<void> {
  const d=await db(),tx=d.transaction('saver','readwrite'),completion=done(tx)
  const store=tx.objectStore('saver'),request=store.getAll()
  request.onsuccess=()=>{
    const selected=(request.result as Snapshot[]).find(snapshot=>snapshot.key===key)
    if(selected)store.put({...selected,label})
  }
  await completion
}
export const removeArchive = (id: string) => archives.remove(id)
export async function removeSnapshot(key: string): Promise<void> {
  const d=await db(),tx=d.transaction('saver','readwrite'),completion=done(tx)
  const store=tx.objectStore('saver'),request=store.getAll()
  request.onsuccess=()=>{
    const snapshots=request.result as Snapshot[]
    const selected=snapshots.find(snapshot=>snapshot.key===key)
    for(const snapshot of snapshots) {
      if(snapshot.key===key||selected&&saveKindOf(selected)==='quick'&&saveKindOf(snapshot)==='quick'&&snapshot.gameHash===selected.gameHash&&snapshot.coreBuild===selected.coreBuild)store.delete(snapshot.key)
    }
  }
  await completion
}
async function putWebArchive(archive: Archive): Promise<void> {
  // Read before opening the transaction; awaiting Blob IO inside it can let
  // IndexedDB auto-commit before put() runs.
  const file=await archive.file.arrayBuffer()
  await write('roms',{...archive,file})
}
const archives = createFileLibrary('arcade', {
  list: listWebArchives,
  async get(key) {
    const archive = await read<StoredArchive | undefined>('roms', key)
    if (!archive) return undefined
    return { ...archive, file: archive.file instanceof Blob ? archive.file : new Blob([archive.file], { type: 'application/zip' }) }
  },
  put: putWebArchive,
  remove: id => write('roms', id, true),
}, {
  key: archive => archive.id,
  split: ({ file, ...metadata }) => ({ metadata, files: [file] }),
  join: (metadata, [file]) => ({ ...metadata, file }),
  summary: metadata => metadata,
})

export const getArchive = archives.get
export const putArchive = (archive: Archive, signal?: AbortSignal) => archives.put(archive, signal)

export async function putSnapshot(snapshot: Snapshot): Promise<void> {
  const d=await db(),tx=d.transaction('saver','readwrite'),completion=done(tx)
  const store=tx.objectStore('saver')
  const request=store.getAll()
  request.onsuccess=()=>{
    for(const previous of request.result as Snapshot[]) {
      if(saveKindOf(snapshot)==='quick'&&saveKindOf(previous)==='quick'&&previous.gameHash===snapshot.gameHash&&previous.coreBuild===snapshot.coreBuild)store.delete(previous.key)
    }
    store.put(snapshot)
  }
  await completion
}
export const getSnapshot=(key:string)=>read<Snapshot|undefined>('saver',key)
export async function hashBlob(file: Blob): Promise<string> {
  if(!crypto.subtle)throw new Error('当前环境不支持文件校验')
  const hash=await crypto.subtle.digest('SHA-256',await file.arrayBuffer())
  return Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('')
}
export async function validateZip(file: File): Promise<void> {
  if(!/^[a-z0-9_+\-]+\.zip$/i.test(file.name))throw new Error(`${file.name}：请选择原名 ZIP 游戏包，不要解压或重命名`)
  if(file.size>128*1024*1024)throw new Error(`${file.name} 超过 128 MB`)
  const tail=new DataView(await file.slice(Math.max(0,file.size-65557)).arrayBuffer())
  let end=-1
  for(let i=tail.byteLength-22;i>=0;i--)if(tail.getUint32(i,true)===0x06054b50 && i+22+tail.getUint16(i+20,true)===tail.byteLength){end=i;break}
  if(end<0 || tail.getUint16(end+4,true)!==0 || tail.getUint16(end+6,true)!==0 || tail.getUint16(end+10,true)===0)throw new Error(`${file.name}：ZIP 文件无效、为空或不受支持`)
  const centralEnd=tail.getUint32(end+16,true)+tail.getUint32(end+12,true)
  if(centralEnd>file.size-tail.byteLength+end)throw new Error(`${file.name}：ZIP 文件已损坏`)
}
export async function importArchive(file: File, kind: ArchiveKind, signal?: AbortSignal): Promise<Archive> {
  await validateZip(file)
  const name=file.name.toLowerCase(),id=`${kind}:${name}`
  const old=await archives.get(id)
  const hash=await hashBlob(file)
  const archive:Archive={id,name,kind,file,size:file.size,hash,displayName:old?.hash===hash?old.displayName:undefined,importedAt:Date.now(),dependencies:old?.dependencies??[]}
  await putArchive(archive, signal)
  return archive
}
export function bundleKey(game: Pick<Archive, 'hash'>, dependencies: Pick<Archive, 'name' | 'hash'>[], coreBuild: string = CORE_BUILD): string {
  return `${coreBuild}:${game.hash}:${dependencies.map(d=>`${d.name}=${d.hash}`).sort().join(',')}`
}
