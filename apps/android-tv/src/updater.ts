import { findPublishedUpdate, type UpdateService, type UpdateProgress } from '@game-emulator/shell'
import { version as currentVersion } from '../../../package.json'

type UpdateStep = 'permission' | 'request-permission' | 'download' | 'install' | 'progress'

async function nativeUpdate(step: UpdateStep, version = '') {
  const timeout = step === 'download' ? 30 * 60_000 : step === 'progress' ? 3_000 : 15_000
  const response = await fetch(`/native/app/update/${step}`, {
    method: 'POST',
    headers: { 'X-GameEmulator-TV': '1' },
    body: version,
    signal: AbortSignal.timeout(timeout),
  })
  const result = await response.json().catch(() => null) as {
    granted?: boolean
    progress?: UpdateProgress
    error?: string
  } | null
  if (!response.ok || !result) throw new Error(result?.error || '原生更新服务不可用')
  return result
}

async function downloadUpdate(version: string, report: (progress: UpdateProgress) => void) {
  let downloading = true
  let polling = false
  const timer = window.setInterval(async () => {
    if (polling) return
    polling = true
    try {
      const { progress } = await nativeUpdate('progress', version)
      if (downloading && progress) report(progress)
    } catch {
      // The download request reports its own failure.
    } finally {
      polling = false
    }
  }, 500)
  try {
    await nativeUpdate('download', version)
  } finally {
    downloading = false
    window.clearInterval(timer)
  }
}

export const tvUpdateService: UpdateService = {
  async check() {
    const release = await findPublishedUpdate(currentVersion, 'android-tv')
    if (typeof release === 'string') return release
    const { version, size } = release
    return {
      kind: 'package',
      version,
      size,
      notes: release.notes,
      async download(report) {
        await downloadUpdate(version, report)
        return async () => { await nativeUpdate('install', version) }
      },
    }
  },
  permission: {
    async granted() {
      const { granted } = await nativeUpdate('permission')
      if (typeof granted !== 'boolean') throw new Error('无法读取安装权限')
      return granted
    },
    async request() {
      await nativeUpdate('request-permission')
    },
  },
}
