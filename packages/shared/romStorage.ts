import type { GameSystem } from './playHistory'
import type { LibraryStore } from './platformLibrary'

type FileCollection = `${GameSystem}/${LibraryStore | 'covers'}`
type Transport = (path: string, method: string, body?: Blob) => Promise<Response>
type RecordData<T> = { metadata: T; files: Blob[] }
type Header<T> = { metadata: T; files: { size: number; type: string }[] }
type FileLibrary<T, S> = {
  list(): Promise<S[]>
  get(key: string): Promise<T | undefined>
  put(record: T, signal?: AbortSignal): Promise<void>
  remove(key: string): Promise<void>
}

const chunkSize = 1024 * 1024
const prefixSize = 36 // 32-byte revision, followed by the big-endian JSON length
const root = '/native/roms'
let transport: Transport | undefined

export function registerNativeRomStorage(access: Transport) {
  transport = access
}

async function request(path: string, method = 'GET', body?: Blob) {
  const response = await transport!(root + path, method, body)
  if (!response.ok) throw new Error(`游戏文件存储操作失败（${response.status}）`)
  return response
}

function hex(bytes: Uint8Array) {
  return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
}

async function filePath(collection: FileCollection, key: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key))
  return `/${collection}/${hex(new Uint8Array(digest))}`
}

export function hasNativeFileStorage() {
  return !!transport
}

export function createFileLibrary<T, S, M>(
  collection: FileCollection,
  web: FileLibrary<T, S> | undefined,
  codec: {
    key(record: T): string
    split(record: T): RecordData<M>
    join(metadata: M, files: Blob[]): Promise<T> | T
    summary(metadata: M, files: Header<M>['files']): S
  },
): FileLibrary<T, S> {
  return {
    async list() {
      if (!transport) return web?.list() ?? []
      const headers = await (await request(`/${collection}`)).json() as Header<M>[]
      return headers.map(header => codec.summary(header.metadata, header.files))
    },
    async get(key) {
      if (!transport) return web?.get(key)
      const path = await filePath(collection, key)
      const response = await request(`${path}/header`)
      const header = await response.blob()
      if (!header.size) return undefined
      const revision = await header.slice(0, 32).text()
      const { metadata, files } = JSON.parse(await header.slice(prefixSize).text()) as Header<M>
      let offset = header.size
      const data: Blob[] = []
      for (const { size, type } of files) {
        const parts: Blob[] = []
        for (let remaining = size; remaining > 0;) {
          const length = Math.min(remaining, chunkSize)
          const part = await (await request(`${path}/read/${revision}/${offset}/${length}`)).blob()
          if (part.size !== length) throw new Error('游戏文件不完整，请重新下载或导入')
          parts.push(part)
          offset += length
          remaining -= length
        }
        data.push(new Blob(parts, { type }))
      }
      return codec.join(metadata, data)
    },
    async put(record, signal) {
      signal?.throwIfAborted()
      if (!transport) {
        if (!web) throw new Error('当前环境不支持保存本地封面')
        return web.put(record, signal)
      }
      const path = await filePath(collection, codec.key(record))
      const revision = hex(crypto.getRandomValues(new Uint8Array(16)))
      const { metadata, files } = codec.split(record)
      const header = new Blob([JSON.stringify({
        metadata, files: files.map(file => ({ size: file.size, type: file.type })),
      } satisfies Header<M>)])
      if (header.size > chunkSize - prefixSize) throw new Error('游戏文件元数据过大')
      const length = new DataView(new ArrayBuffer(4))
      length.setUint32(0, header.size)
      const data = new Blob([revision, length.buffer, header, ...files])
      const upload = `${path}/upload/${revision}`
      try {
        for (let offset = 0; offset < data.size; offset += chunkSize) {
          signal?.throwIfAborted()
          await request(`${upload}/${offset}`, 'POST', data.slice(offset, offset + chunkSize))
        }
        signal?.throwIfAborted()
        await request(`${path}/commit/${revision}/${data.size}`, 'POST')
      } catch (error) {
        await request(`${path}/discard/${revision}`, 'POST').catch(() => undefined)
        throw error
      }
    },
    async remove(key) {
      if (!transport) return web?.remove(key)
      await request(`${await filePath(collection, key)}/remove`, 'POST')
    },
  }
}
