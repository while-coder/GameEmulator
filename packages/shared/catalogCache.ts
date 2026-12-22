import type { GameSystem } from './playHistory'
import { openPlatformLibrary, requestResult, transactionDone } from './platformLibrary'
import { createFileLibrary, hasNativeFileStorage } from './romStorage'

type Catalog = { url: string; value: unknown }
const nativeCatalog = (system: GameSystem) => createFileLibrary<Catalog, string, Pick<Catalog, 'url'>>(`${system}/catalog`, undefined, {
  key: catalog => catalog.url,
  split: ({ url, value }) => ({
    metadata: { url },
    files: [new Blob([JSON.stringify(value)], { type: 'application/json' })],
  }),
  join: async ({ url }, [file]) => ({ url, value: JSON.parse(await file.text()) as unknown }),
  summary: catalog => catalog.url,
})

export async function listCachedCatalogs<T>(system: GameSystem): Promise<T[]> {
  if (hasNativeFileStorage()) {
    const library = nativeCatalog(system)
    const catalogs: T[] = []
    for (const url of await library.list()) {
      const catalog = await library.get(url).catch(() => undefined)
      if (catalog) catalogs.push(catalog.value as T)
    }
    return catalogs
  }
  const database = await openPlatformLibrary(system)
  return requestResult(database.transaction('catalog').objectStore('catalog').getAll())
}

export async function readCatalogCache<T>(system: GameSystem, url: string, parse: (value: unknown) => T): Promise<Awaited<T> | undefined> {
  try {
    let value: unknown
    if (hasNativeFileStorage()) {
      value = (await nativeCatalog(system).get(url))?.value
    } else {
      const database = await openPlatformLibrary(system)
      value = await requestResult(database.transaction('catalog').objectStore('catalog').get(url))
    }
    if (value !== undefined) return await parse(value)
  } catch { /* Unavailable or invalid local data must not block a network refresh. */ }
}

export async function cacheCatalog(system: GameSystem, url: string, value: unknown, signal?: AbortSignal) {
  try {
    if (hasNativeFileStorage()) {
      await nativeCatalog(system).put({ url, value }, signal)
    } else {
      const database = await openPlatformLibrary(system)
      signal?.throwIfAborted()
      const transaction = database.transaction('catalog', 'readwrite')
      transaction.objectStore('catalog').put(value, url)
      await transactionDone(transaction)
    }
  } catch { /* The validated catalog remains usable in memory. */ }
}
