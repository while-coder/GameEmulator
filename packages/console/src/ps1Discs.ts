export const ps1MaxFileSize = 900 * 1024 * 1024
export const ps1MaxDiscSize = 1024 * 1024 * 1024
export type DiscDependency = {
  fileName: string
  hash?: string
  file_size: number
  download_url?: string
  kind?: 'bios'
}
export type DiscFile = { fileName: string; file: Blob; kind?: 'bios' }

export function ps1FileIdentity(file: DiscDependency): string {
  return file.hash ?? JSON.stringify([file.download_url, file.fileName, file.file_size])
}

export function validDiscFileName(name: string): boolean {
  return !!name.trim() && name.length <= 255 && !/[\\/:*?"<>|\p{Cc}]/u.test(name) && name !== '.' && name !== '..'
}

export function ps1DownloadUrl(value: string, base: string): string {
  const url = new URL(value, base)
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) throw new Error('无效的 PS1 下载地址')
  return url.href
}

function dependencyNames(value: unknown): string[] {
  if (value === undefined) return []
  if (!Array.isArray(value) || !value.every(name => typeof name === 'string' && validDiscFileName(name))) {
    throw new Error('PS1 目录的 dependencies 需使用文件名数组')
  }
  return value
}

export function ps1DependencyResolver(value: unknown, base: string) {
  const entries = new Map<string, DiscDependency & { dependencies: string[] }>()
  if (value !== undefined && !Array.isArray(value)) throw new Error('PS1 目录的 dependency_files 需为数组')
  for (const entry of (value ?? []) as Record<string, unknown>[]) {
    if (!entry || typeof entry.file_name !== 'string' || !validDiscFileName(entry.file_name) || !/\.bin$/i.test(entry.file_name) ||
        (entry.sha256 !== undefined && (typeof entry.sha256 !== 'string' || !/^[a-f0-9]{64}$/i.test(entry.sha256))) ||
        typeof entry.file_size !== 'number' || !Number.isSafeInteger(entry.file_size) || entry.file_size <= 0 || entry.file_size > ps1MaxFileSize ||
        typeof entry.download_url !== 'string' || !entry.download_url.trim() ||
        (entry.kind !== undefined && entry.kind !== 'bios')) throw new Error('PS1 目录的依赖文件信息无效')
    const fileName = entry.file_name
    if (entries.has(fileName)) throw new Error(`PS1 目录存在同名依赖：${fileName}`)
    entries.set(fileName, {
      fileName, hash: typeof entry.sha256 === 'string' ? entry.sha256.toLowerCase() : undefined, file_size: entry.file_size,
      download_url: ps1DownloadUrl(entry.download_url, base),
      kind: entry.kind, dependencies: dependencyNames(entry.dependencies),
    })
  }

  return (fileName: string, fileSize: number, value: unknown): DiscDependency[] => {
    const dependencies = new Map<string, DiscDependency>()
    const visiting = new Set([fileName])
    function visit(name: string) {
      if (visiting.has(name)) throw new Error(`PS1 目录存在循环依赖：${name}`)
      if (dependencies.has(name)) return
      const entry = entries.get(name)
      if (!entry) throw new Error(`PS1 目录缺少依赖信息：${name}`)
      visiting.add(name)
      for (const dependency of entry.dependencies) visit(dependency)
      visiting.delete(name)
      const { dependencies: _, ...file } = entry
      dependencies.set(name, file)
    }
    for (const name of dependencyNames(value)) visit(name)
    const files = [...dependencies.values()]
    if (files.reduce((total, file) => total + file.file_size, fileSize) > ps1MaxDiscSize) throw new Error('PS1 游戏及依赖的总大小超过 1 GiB')
    return files
  }
}

export async function cueTracks(cue: Blob): Promise<string[]> {
  if (cue.size > 64 * 1024) throw new Error('CUE 文件超过 64 KiB')
  const text = await cue.text()
  const names = new Set<string>()
  for (const line of text.split(/\r\n?|\n/)) {
    if (!/^\s*FILE\s/i.test(line)) continue
    const match = /^\s*FILE\s+(?:"([^"]+)"|(\S+))\s+BINARY\s*$/i.exec(line)
    const name = match?.[1] ?? match?.[2]
    if (!name || !validDiscFileName(name) || !/\.bin$/i.test(name)) throw new Error('CUE 必须引用同一目录中的 BIN 文件')
    names.add(name)
  }
  if (!names.size) throw new Error('CUE 文件没有声明 BIN 音轨或数据轨')
  return [...names]
}

export async function validatePs1Disc(fileName: string, file: Blob, dependencies: DiscFile[]): Promise<void> {
  if (/\.cue$/i.test(fileName)) {
    for (const track of await cueTracks(file)) {
      if (!dependencies.some(file => file.kind !== 'bios' && file.fileName === track)) {
        throw new Error(`CUE 缺少对应的 BIN 文件：${track}`)
      }
    }
  } else if (await file.slice(0, 8).text() !== 'MComprHD') {
    throw new Error('无效的 CHD 文件')
  }
}
