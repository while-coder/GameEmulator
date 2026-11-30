const releaseEndpoint = 'https://api.github.com/repos/while-coder/GameEmulator/releases/latest'
const stableVersion = /^v?(\d+)\.(\d+)\.(\d+)$/
const channels = {
  'android-tv': { suffix: '_android-tv.apk', install: '请从 GitHub Releases 下载 Android TV 安装包。' },
  ios: { suffix: '_ios_unsigned.ipa', install: '请通过原安装渠道更新，例如 SideStore。' },
}

export async function checkPublishedUpdate(current: string, platform: keyof typeof channels): Promise<string> {
  const response = await fetch(releaseEndpoint, { cache: 'no-cache', signal: AbortSignal.timeout(10000) })
  if (!response.ok) throw new Error(`无法读取发布版本（HTTP ${response.status}）`)
  const release = await response.json() as { tag_name?: string; assets?: { name?: string }[] }
  const latest = release.tag_name?.match(stableVersion)
  const installed = current.match(stableVersion)
  if (!latest || !installed || !Array.isArray(release.assets)) throw new Error('无法识别发布版本')

  const versionOrder = latest.slice(1).map((part, index) => Number(part) - Number(installed[index + 1]))
  if ((versionOrder.find(difference => difference !== 0) ?? 0) <= 0) return '当前已是最新版本。'

  const { suffix, install } = channels[platform]
  const version = latest.slice(1).join('.')
  if (!release.assets.some(asset => asset.name?.endsWith(suffix))) return `发现版本 ${version}，当前平台的安装包尚未发布。`
  return `发现新版本 ${version}。${install}`
}
