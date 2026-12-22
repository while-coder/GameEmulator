import { invoke, isTauri } from '@tauri-apps/api/core'
import { isAndroid } from '../../../packages/nes/src/emulator/platform'
import { createWebViewTransport } from '@game-emulator/android-native/transport'
import { registerNativeRomStorage } from '../../../packages/shared/romStorage'

if (isTauri()) {
  registerNativeRomStorage(__TAURI_ANDROID__ || isAndroid ? createWebViewTransport() : async (path, method, body) => {
    const bytes = await invoke<ArrayBuffer | number[]>('rom_storage_request', body ? await body.arrayBuffer() : new ArrayBuffer(0), {
      headers: { 'X-Rom-Path': path, 'X-Rom-Method': method },
    })
    return new Response(Array.isArray(bytes) ? Uint8Array.from(bytes) : bytes)
  })
}
