import { getCurrentWindow } from '@tauri-apps/api/window'
import { accessPspStorage, registerPspStorage, type PspStorageRequest } from '@game-emulator/console'
import { accessPspProfile, registerPspProfileAccess, type Profile, type ProfileRequest } from '../../../packages/shared/profileStorage'

type Preferences = Record<string, string>
type Request =
  | { kind: 'database'; request: PspStorageRequest }
  | { kind: 'profile'; request: ProfileRequest }
  | { kind: 'preferences'; values?: Preferences }
  | { kind: 'fullscreen'; value?: boolean }
type Reply = { result?: unknown; error?: string }

const preferenceKeys = ['player:popups', 'player:sound', 'game:autoSaveMinutes', 'console:psp:settings', 'psp:settingsTab',
  ...['portrait', 'landscape'].flatMap(orientation => [1, 2, 3].map(slot => `touch-layout:psp:${orientation}:${slot}`)),
]

function readPreferences(): Preferences {
  const values: Preferences = {}
  for (const key of preferenceKeys) {
    const value = localStorage.getItem(key)
    if (value !== null) values[key] = value
  }
  return values
}

// Keep large ROMs as blobs while relaying them between WebViews. The metadata
// describes the binary slices that follow it in the HTTP body.
function pack(value: Request | Reply): Blob {
  const parts: BlobPart[] = []
  let offset = 0
  const metadata = new Blob([JSON.stringify(value, (_, entry: unknown) => {
    if (!(entry instanceof Blob) && !(entry instanceof Uint8Array)) return entry
    const length = entry instanceof Blob ? entry.size : entry.byteLength
    const item = { pspBinary: true, offset, length, mime: entry instanceof Blob ? entry.type : undefined }
    parts.push(entry as BlobPart)
    offset += length
    return item
  })])
  const size = new DataView(new ArrayBuffer(4))
  size.setUint32(0, metadata.size)
  return new Blob([size.buffer, metadata, ...parts])
}

async function unpack<T>(response: Response): Promise<T> {
  if (!response.ok) throw new Error(`PSP 本地服务请求失败（${response.status}）`)
  const body = await response.blob()
  const start = 4 + new DataView(await body.slice(0, 4).arrayBuffer()).getUint32(0)
  const buffers: Promise<void>[] = []
  const value = JSON.parse(await body.slice(4, start).text(), function(key, entry) {
    if (entry?.pspBinary !== true) return entry
    const file = body.slice(start + entry.offset, start + entry.offset + entry.length, entry.mime)
    if (typeof entry.mime === 'string') return file
    buffers.push(file.arrayBuffer().then(bytes => { this[key] = new Uint8Array(bytes) }))
    return null
  }) as T
  await Promise.all(buffers)
  return value
}

export function enablePspStorageHost() {
  const host = window as Window & { __handlePspStorage?: (url: string) => void }
  host.__handlePspStorage = async url => {
    let reply: Reply
    try {
      const command = await unpack<Request>(await fetch(url))
      switch (command.kind) {
        case 'database':
          reply = { result: await accessPspStorage(command.request) }
          break
        case 'profile':
          reply = { result: await accessPspProfile(command.request) }
          break
        case 'preferences':
          if (command.values) {
            for (const [key, value] of Object.entries(command.values)) {
              if (preferenceKeys.includes(key)) localStorage.setItem(key, value)
            }
          }
          reply = { result: command.values ? undefined : readPreferences() }
          break
        case 'fullscreen': {
          const nativeWindow = getCurrentWindow()
          if (typeof command.value === 'boolean') await nativeWindow.setFullscreen(command.value)
          reply = { result: await nativeWindow.isFullscreen() }
          break
        }
        default: throw new Error('未知的 PSP 本地服务请求')
      }
    } catch (error) {
      reply = { error: error instanceof Error ? error.message : String(error) }
    }
    try {
      await fetch(url, { method: 'POST', body: pack(reply) })
    } catch (error) { console.warn('PSP 本地服务已断开', error) }
  }
}

async function call<T>(request: Request): Promise<T> {
  const signal = request.kind === 'database' ? undefined : AbortSignal.timeout(15_000)
  const response = await unpack<Reply>(await fetch(new URL('rpc', location.href), { method: 'POST', body: pack(request), signal }))
  if (response.error) throw new Error(response.error)
  return response.result as T
}

export function isLoopbackPspPlayer() {
  return __TAURI_DESKTOP__ && location.hostname === '127.0.0.1' && /^\/[0-9a-f]{48}\/psp\.html$/.test(location.pathname)
}

export async function closeLoopbackPspPlayer() {
  const response = await fetch(new URL('close', location.href), { method: 'POST' })
  if (!response.ok) throw new Error(`PSP 播放器关闭失败（${response.status}）`)
}

export async function connectPspStorage() {
  const preferences = await call<Preferences>({ kind: 'preferences' })
  for (const [key, value] of Object.entries(preferences)) localStorage.setItem(key, value)
  registerPspStorage(request => call({ kind: 'database', request }))
  registerPspProfileAccess(request => call<Profile | undefined>({ kind: 'profile', request }))
  let previous = JSON.stringify(preferences)
  let saving = Promise.resolve()
  function save() {
    saving = saving.catch(() => {}).then(async () => {
      const values = readPreferences()
      const current = JSON.stringify(values)
      if (current === previous) return
      await call({ kind: 'preferences', values })
      previous = current
    })
    return saving
  }
  const timer = setInterval(() => { void save().catch(console.warn) }, 5000)
  window.addEventListener('pagehide', () => clearInterval(timer), { once: true })
  return {
    fullscreen: (value?: boolean) => call<boolean>({ kind: 'fullscreen', value }),
    async leave() {
      await save()
      await closeLoopbackPspPlayer()
    },
  }
}
