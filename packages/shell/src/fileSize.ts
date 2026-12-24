export function size(bytes: number) {
  if (!bytes) return '0 B'
  const i = Math.min(3, Math.floor(Math.log2(Math.max(1, bytes)) / 10))
  return (bytes / 1024 ** i).toFixed(i ? 1 : 0) + ' ' + ['B', 'KB', 'MB', 'GB'][i]
}
