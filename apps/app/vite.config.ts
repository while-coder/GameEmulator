import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { pspIsolation } from '../../scripts/psp-isolation'
import { fileURLToPath } from 'node:url'

// Tauri 移动端开发时会注入 TAURI_DEV_HOST（局域网 IP），
// 让 vite 绑定该地址，真机才能访问到 dev server。桌面开发时该变量为空，走 localhost。
const host = process.env.TAURI_DEV_HOST
const platform = process.env.TAURI_ENV_PLATFORM ?? process.platform

export default defineConfig({
  plugins: [vue(), pspIsolation()],
  define: {
    __TAURI_ANDROID__: JSON.stringify(process.env.TAURI_ENV_PLATFORM === 'android'),
    __TAURI_DESKTOP__: JSON.stringify(['windows', 'win32', 'linux', 'darwin'].includes(platform)),
    __TAURI_NATIVE_MENU__: JSON.stringify(['linux', 'darwin'].includes(platform)),
  },
  base: './',
  build: {
    rollupOptions: {
      input: {
        main: fileURLToPath(new URL('./index.html', import.meta.url)),
        nes: fileURLToPath(new URL('./nes.html', import.meta.url)),
        arcade: fileURLToPath(new URL('./arcade.html', import.meta.url)),
        gba: fileURLToPath(new URL('./gba.html', import.meta.url)),
        sfc: fileURLToPath(new URL('./sfc.html', import.meta.url)),
        psp: fileURLToPath(new URL('./psp.html', import.meta.url)),
        ps1: fileURLToPath(new URL('./ps1.html', import.meta.url)),
      },
    },
  },
  server: {
    host: host || false,
    port: 1801,
    strictPort: true,
    hmr: host
      ? {
          protocol: 'ws',
          host,
          port: 1802,
        }
      : undefined,
  },
})
