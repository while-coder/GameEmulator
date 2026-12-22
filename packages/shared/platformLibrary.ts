import type { GameSystem } from './playHistory'

export type LibraryStore = 'roms' | 'saver' | 'catalog'

const connections = new Map<GameSystem, Promise<IDBDatabase>>()

export function openPlatformLibrary(system: GameSystem): Promise<IDBDatabase> {
  const current = connections.get(system)
  if (current) return current

  const connection = new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(`${system}-library`, system === 'arcade' ? 3 : 1)
    request.onupgradeneeded = () => {
      const db = request.result
      db.createObjectStore('roms', { keyPath: system === 'arcade' ? 'id' : 'key' })
      db.createObjectStore('saver', { keyPath: 'key' })
      db.createObjectStore('catalog')
    }
    request.onsuccess = () => {
      const db = request.result
      db.onclose = forget
      db.onversionchange = () => {
        db.close()
        forget()
      }
      resolve(db)
    }
    request.onerror = () => reject(request.error ?? new Error('无法打开游戏库'))
  }).catch(error => {
    forget()
    throw error
  })

  function forget() {
    if (connections.get(system) === connection) connections.delete(system)
  }

  connections.set(system, connection)
  return connection
}

export function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('读取游戏库失败'))
  })
}

export function transactionDone(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve()
    transaction.onabort = () => reject(transaction.error ?? new Error('游戏库操作已中止，请检查设备存储空间'))
  })
}
