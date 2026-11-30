const STORE = 'screenshots'
const RECENTLY_USED = 'lastUsed'
const MAX_SCREENSHOTS = 256
export const MAX_SCREENSHOT_BYTES = 512 * 1024

type CachedScreenshot = { image: Blob; lastUsed: number }
let connection: Promise<IDBDatabase> | undefined

function openCache() {
  return connection ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('game-screenshot-cache', 1)
    request.onupgradeneeded = () => {
      request.result.createObjectStore(STORE).createIndex(RECENTLY_USED, RECENTLY_USED)
    }
    request.onsuccess = () => {
      const database = request.result
      database.onversionchange = () => { database.close(); connection = undefined }
      database.onclose = () => { connection = undefined }
      resolve(database)
    }
    request.onerror = () => reject(request.error)
  }).catch(error => { connection = undefined; throw error })
}

export async function readScreenshot(url: string): Promise<Blob | undefined> {
  try {
    const database = await openCache()
    return await new Promise((resolve, reject) => {
      const request = database.transaction(STORE).objectStore(STORE).get(url)
      request.onsuccess = () => resolve((request.result as CachedScreenshot | undefined)?.image)
      request.onerror = () => reject(request.error)
    })
  } catch { /* The remote image can still be loaded. */ }
}

export async function cacheScreenshot(url: string, image: Blob) {
  try {
    const database = await openCache()
    const store = database.transaction(STORE, 'readwrite').objectStore(STORE)
    store.put({ image, lastUsed: Date.now() } satisfies CachedScreenshot, url)
    const count = store.count()
    count.onsuccess = () => {
      let excess = count.result - MAX_SCREENSHOTS
      if (excess <= 0) return
      const oldest = store.index(RECENTLY_USED).openKeyCursor()
      oldest.onsuccess = () => {
        const cursor = oldest.result
        if (!cursor || excess <= 0) return
        store.delete(cursor.primaryKey)
        excess--
        if (excess > 0) cursor.continue()
      }
    }
  } catch { /* The displayed image is usable even if storage is unavailable. */ }
}
