import { onBeforeUnmount, onMounted, watch, type Ref } from 'vue'

export const autoSavePreference = 'game:autoSaveMinutes'
export const autoSaveOptions = [
  { value: '5', label: '每 5 分钟及退出时' },
  { value: '10', label: '每 10 分钟及退出时' },
  { value: '15', label: '每 15 分钟及退出时' },
  { value: '0', label: '仅退出时' },
  { value: 'off', label: '关闭' },
]
export function autoSaveSetting() {
  try {
    const value = localStorage.getItem(autoSavePreference)
    return autoSaveOptions.find(option => option.value === value)?.value ?? '5'
  } catch { return '5' }
}

// Count only foreground play. Each player uses the same lock as manual saves.
export function useAutoSave(playing: Ref<boolean>, save: () => Promise<void>, report: (message: string) => void) {
  const setting = autoSaveSetting()
  const seconds = Number(setting) * 60
  let elapsed = 0
  let timer: number | undefined
  let skipNextExit = false
  watch(playing, running => { if (running) skipNextExit = false })
  async function capture(exiting = true) {
    if (setting === 'off' || (exiting && skipNextExit)) return true
    try { await save(); skipNextExit = false; return true }
    catch (error) {
      skipNextExit = exiting
      report('自动存档失败：' + (error instanceof Error ? error.message : String(error)) + (exiting ? '。再次退出将跳过保存' : ''))
      return false
    }
  }
  onMounted(() => {
    if (seconds > 0) timer = window.setInterval(() => {
      if (!document.hidden && playing.value && ++elapsed >= seconds) {
        elapsed = 0
        void capture(false)
      }
    }, 1000)
  })
  onBeforeUnmount(() => clearInterval(timer))
  return capture
}
