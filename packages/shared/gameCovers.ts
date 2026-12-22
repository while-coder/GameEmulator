import type { GameSystem } from './playHistory'
import { createFileLibrary, hasNativeFileStorage } from './romStorage'

type Cover = { key: string; image: Blob; source?: string }
const coverLibrary = (system: GameSystem) => createFileLibrary<Cover, string, Omit<Cover, 'image'>>(`${system}/covers`, undefined, {
  key: cover => cover.key,
  split: ({ image, ...metadata }) => ({ metadata, files: [image] }),
  join: (metadata, [image]) => ({ ...metadata, image }),
  summary: metadata => metadata.key,
})

export const getLocalCover = async (system: GameSystem, key: string) => (await coverLibrary(system).get(key))?.image

export async function putLocalCover(system: GameSystem, key: string, image: Blob) {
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
  await coverLibrary(system).put({ key, image })
}

export async function getGameCover(system: GameSystem, hash: string, screenshot?: string): Promise<Blob | undefined> {
  if (!hasNativeFileStorage()) return undefined
  const key = `${system}:${hash}`
  const local = await getLocalCover(system, key)
  if (local || !screenshot) return local

  const covers = coverLibrary(system)
  const catalogKey = `catalog:${key}`
  const saved = await covers.get(catalogKey)
  if (saved?.source === screenshot) return saved.image
  const response = await fetch(screenshot, {
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    signal: AbortSignal.timeout(3000),
  }).catch(() => undefined)
  if (!response?.ok) return saved?.image
  const type = response.headers.get('content-type') ?? ''
  const maxSize = 2 * 1024 * 1024
  if (!type.startsWith('image/') || Number(response.headers.get('content-length')) > maxSize) return saved?.image
  const image = await response.blob().catch(() => undefined)
  if (!image?.size || image.size > maxSize) return saved?.image
  await covers.put({ key: catalogKey, image, source: screenshot }).catch(() => undefined)
  return image
}
