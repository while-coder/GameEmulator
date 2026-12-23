import type { GameSystem } from './playHistory'
import { openPlatformLibrary, requestResult, transactionDone } from './platformLibrary'
import { createFileLibrary, hasNativeFileStorage } from './romStorage'

type SaveRecord = { key: string }
type BinaryReference = { saveFile: number; bytes: boolean }

export function createSaveLibrary<T extends SaveRecord>(system: GameSystem) {
  const native = createFileLibrary<T, { key: string; size: number }, SaveRecord>(`${system}/saver`, undefined, {
    key: record => record.key,
    split(record) {
      const files: Blob[] = []
      const json = JSON.stringify(record, (_, value: unknown) => {
        if (!(value instanceof Blob) && !(value instanceof Uint8Array)) return value
        files.push(value instanceof Blob ? value : new Blob([value as Uint8Array<ArrayBuffer>]))
        return { saveFile: files.length, bytes: value instanceof Uint8Array } satisfies BinaryReference
      })
      return { metadata: { key: record.key }, files: [new Blob([json], { type: 'application/json' }), ...files] }
    },
    async join(_, files) {
      const pending: Promise<void>[] = []
      const record = JSON.parse(await files[0].text(), function (key, value) {
        if (!Number.isInteger(value?.saveFile) || typeof value?.bytes !== 'boolean') return value
        const { saveFile, bytes } = value as BinaryReference
        const file = files[saveFile]
        if (!bytes) return file
        pending.push(file.arrayBuffer().then(buffer => { this[key] = new Uint8Array(buffer) }))
        return null
      }) as T
      await Promise.all(pending)
      return record
    },
    summary: (record, files) => ({ key: record.key, size: files.reduce((n, file) => n + file.size, 0) }),
  })

  // Serialize native read-modify-write operations with writes and deletes.
  let pendingWrite: Promise<void> = Promise.resolve()
  function writeNative(operation: () => Promise<void>) {
    const result = pendingWrite.then(operation)
    pendingWrite = result.catch(() => undefined)
    return result
  }

  async function writeWeb(operation: (records: IDBObjectStore) => void) {
    const db = await openPlatformLibrary(system)
    const transaction = db.transaction('saver', 'readwrite')
    operation(transaction.objectStore('saver'))
    await transactionDone(transaction)
  }

  async function keys(): Promise<string[]> {
    if (hasNativeFileStorage()) return (await native.list()).map(item => item.key)
    const db = await openPlatformLibrary(system)
    return (await requestResult(db.transaction('saver').objectStore('saver').getAllKeys())).map(String)
  }

  async function put(record: T) {
    const nativeStorage = hasNativeFileStorage()
    if (nativeStorage) await native.put(record)
    else await writeWeb(records => { records.put(record) })
    if (!('kind' in record) || record.kind !== 'auto') return
    // Trim only after committing the replacement, never a quick or manual slot.
    const prefix = record.key.slice(0, record.key.lastIndexOf(':') + 1)
    if (!prefix.includes(':auto:') && !prefix.startsWith('auto:')) return
    const previous = (await keys()).filter(key => key.startsWith(prefix) && key !== record.key).sort().reverse()
    for (const key of previous.slice(2)) {
      if (nativeStorage) await native.remove(key)
      else await writeWeb(records => { records.delete(key) })
    }
  }

  return {
    keys,
    async size() {
      if (hasNativeFileStorage()) return (await native.list()).reduce((sum, file) => sum + file.size, 0)
      const db = await openPlatformLibrary(system)
      const tx = db.transaction('saver')
      let bytes = 0
      const count = (value: unknown) => {
        if (value instanceof Blob) bytes += value.size
        else if (ArrayBuffer.isView(value) || value instanceof ArrayBuffer) bytes += value.byteLength
        else if (value && typeof value === 'object') Object.values(value).forEach(count)
      }
      const cursor = tx.objectStore('saver').openCursor()
      cursor.onsuccess = () => {
        if (!cursor.result) return
        count(cursor.result.value)
        cursor.result.continue()
      }
      await transactionDone(tx)
      return bytes
    },
    async list(prefix?: string): Promise<T[]> {
      if (hasNativeFileStorage()) {
        const records: T[] = []
        for (const { key } of await native.list()) {
          if (prefix !== undefined && !key.startsWith(prefix)) continue
          const record = await native.get(key)
          if (record) records.push(record)
        }
        return records
      }
      const range = prefix === undefined ? undefined : IDBKeyRange.bound(prefix, prefix + '\uffff')
      const db = await openPlatformLibrary(system)
      return requestResult(db.transaction('saver').objectStore('saver').getAll(range))
    },
    async get(key: string): Promise<T | undefined> {
      if (hasNativeFileStorage()) return native.get(key)
      const db = await openPlatformLibrary(system)
      return requestResult(db.transaction('saver').objectStore('saver').get(key))
    },
    put(record: T) {
      return hasNativeFileStorage() ? writeNative(() => put(record)) : put(record)
    },
    remove(key: string) {
      if (hasNativeFileStorage()) return writeNative(() => native.remove(key))
      return writeWeb(records => { records.delete(key) })
    },
    rename(key: string, label: string) {
      if (hasNativeFileStorage()) return writeNative(async () => {
        const record = await native.get(key)
        if (record) await native.put({ ...record, label })
      })
      return writeWeb(records => {
        const request = records.get(key)
        request.onsuccess = () => {
          if (request.result) records.put({ ...request.result, label })
        }
      })
    },
  }
}
