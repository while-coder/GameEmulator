import { getVersion } from '@tauri-apps/api/app'
import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { relaunch } from '@tauri-apps/plugin-process'
import { check } from '@tauri-apps/plugin-updater'
import { findPublishedUpdate, type UpdateService, type UpdateProgress } from '@game-emulator/shell'

const android: UpdateService = {
  async check() {
    const release = await invoke<{ version: string; notes: string; url: string } | null>('native_update_check')
    if (!release) return null
    const { version, notes, url } = release
    return {
      kind: 'package',
      version,
      notes,
      async download(report) {
        const unlisten = await listen<UpdateProgress>('game-emulator://update-progress', ({ payload }) => report(payload))
        try {
          const path = await invoke<string>('native_update_download', { url, version })
          return () => invoke<void>('native_update_install', { path })
        } finally {
          unlisten()
        }
      },
    }
  },
  permission: {
    granted: () => invoke<boolean>('native_update_permission_status'),
    request: () => invoke<void>('native_update_request_permission'),
  },
}

const desktop: UpdateService = {
  async check() {
    const release = await check()
    if (!release) return null
    return {
      kind: 'package',
      version: release.version,
      notes: release.body,
      async download(report) {
        let downloaded = 0
        let total: number | null = null
        await release.download(event => {
          if (event.event === 'Started') total = event.data.contentLength ?? null
          if (event.event === 'Progress') downloaded += event.data.chunkLength
          report({ downloaded, total })
        })
        return () => release.install()
      },
      restart: relaunch,
      close: () => release.close(),
    }
  },
}

const ios: UpdateService = {
  async check() {
    const release = await findPublishedUpdate(await getVersion(), 'ios')
    if (typeof release === 'string') return release
    return { ...release, kind: 'external', instructions: '请通过原安装渠道更新，例如 SideStore。' }
  },
}

export const updateService = __TAURI_ANDROID__ ? android : __TAURI_DESKTOP__ ? desktop : ios
