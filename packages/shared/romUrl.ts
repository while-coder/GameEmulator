export function catalogRequestUrl(source: string, refresh = false): string {
  if (!refresh) return source
  const url = new URL(source)
  url.searchParams.set('_refresh', String(Date.now()))
  return url.href
}

/** Resolve relative ROM paths once, when loading a catalog. */
export function catalogDownloadBase(source: string, romUrlBase?: unknown): string {
  const catalogUrl = new URL(source, typeof window === 'undefined' ? undefined : window.location.href)
  if (romUrlBase === undefined) return catalogUrl.href
  if (typeof romUrlBase !== 'string' || !romUrlBase.trim()) throw new Error('ROM 基础地址格式无效')
  const base = new URL(romUrlBase, catalogUrl)
  // rom_url_base always denotes a directory, including when its trailing slash is omitted.
  base.pathname = `${base.pathname.replace(/\/+$/, '')}/`
  return base.href
}

export function catalogScreenshotUrl(value: unknown, base: string): string | undefined {
  if (typeof value !== 'string' || !value.trim()) return
  try {
    const url = new URL(value, base)
    if (['https:', 'http:'].includes(url.protocol) && !url.username && !url.password) return url.href
  } catch { /* A missing or invalid screenshot must not prevent loading the catalog. */ }
}
