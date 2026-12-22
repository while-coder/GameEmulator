import type { GameSystem } from './playHistory'
import { openPlatformLibrary, requestResult, transactionDone } from './platformLibrary'

export async function readCatalogCache<T>(system: GameSystem, url: string, parse: (value: unknown) => T): Promise<Awaited<T> | undefined> {
  try {
    const database = await openPlatformLibrary(system)
    const value = await requestResult(database.transaction('catalog').objectStore('catalog').get(url))
    if (value !== undefined) return await parse(value)
  } catch { /* Unavailable or invalid local data must not block a network refresh. */ }
}

export async function cacheCatalog(system: GameSystem, url: string, value: unknown, signal?: AbortSignal) {
  try {
    const database = await openPlatformLibrary(system)
    signal?.throwIfAborted()
    const transaction = database.transaction('catalog', 'readwrite')
    transaction.objectStore('catalog').put(value, url)
    await transactionDone(transaction)
  } catch { /* The validated catalog remains usable in memory. */ }
}
