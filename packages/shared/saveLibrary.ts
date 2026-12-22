import type { GameSystem } from './playHistory'
import { openPlatformLibrary, requestResult, transactionDone } from './platformLibrary'
import { createFileLibrary, hasNativeFileStorage } from './romStorage'

type SaveRecord = { key: string }
type BinaryReference = { saveFile: number; bytes: boolean }

export function createSaveLibrary<T extends SaveRecord>(system: GameSystem) {
  const native = createFileLibrary<T, string, SaveRecord>(`${system}/saver`, undefined, {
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
    summary: record => record.key,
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

  return {
    async list(prefix?: string): Promise<T[]> {
      if (hasNativeFileStorage()) {
        const records: T[] = []
        for (const key of await native.list()) {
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
      if (hasNativeFileStorage()) return writeNative(() => native.put(record))
      return writeWeb(records => { records.put(record) })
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
