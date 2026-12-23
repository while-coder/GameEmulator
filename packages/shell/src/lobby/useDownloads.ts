import { computed, onBeforeUnmount, ref, watch, type Ref } from 'vue'
import type { DownloadCheckpoint } from '../../../console/src/store'
import type { LobbyGame, LobbyDownloadProgress } from './useLobbyLibrary'

export const gameId = (game: LobbyGame) => game.system + ':' + game.key
type Status = '等待中' | '下载中' | '已暂停' | '失败' | '已完成'
export type Task = { id: string; name: string; badge: string; status: Status; error?: string; progress?: LobbyDownloadProgress; speed?: number }
const storageKey = 'game:downloads:v1'

function restore(): Task[] {
  try {
    const saved: Task[] = JSON.parse(localStorage.getItem(storageKey) ?? '[]')
    return saved.filter(task => typeof task.id === 'string').map(task =>
      task.status === '下载中' ? { ...task, status: '等待中' } : task)
  } catch { return [] }
}

export function useDownloads(games: Ref<LobbyGame[]>, loading: (id: string) => boolean) {
  const tasks = ref<Task[]>(restore())
  const pending = computed(() => new Map(tasks.value
    .filter(task => task.status !== '已完成')
    .map(task => [task.id, task])))
  const count = computed(() => pending.value.size)
  const index = computed(() => new Map(games.value.map(game => [gameId(game), game])))
  const checkpoints = new WeakMap<Task, DownloadCheckpoint>()
  let active: AbortController | undefined
  let disposed = false
  const warning = ref('')

  function persist() {
    try {
      localStorage.setItem(storageKey, JSON.stringify(tasks.value.map(({ id, name, badge, status, error }) =>
        ({ id, name, badge, status, error }))))
    } catch { warning.value = '无法保存队列，离开大厅后任务可能丢失' }
  }

  async function pump() {
    if (disposed || active) return
    const task = tasks.value.find(t => t.status === '等待中' && !loading(t.id))
    if (!task) return
    const controller = active = new AbortController()
    task.status = '下载中'
    task.error = undefined
    task.progress = undefined
    task.speed = 0
    persist()
    try {
      const game = index.value.get(task.id)
      if (!game?.local) {
        if (!game?.download) throw new Error('下载源不可用，请刷新目录后重试')
        const checkpoint = checkpoints.get(task) ?? {}
        checkpoints.set(task, checkpoint)
        let time = performance.now(), last = 0
        await game.download(controller.signal, progress => {
          if (controller.signal.aborted) return
          if (progress.received < last) last = 0
          const now = performance.now()
          if (now - time >= 500) {
            task.speed = (progress.received - last) * 1000 / (now - time)
            last = progress.received
            time = now
          }
          task.progress = progress
        }, checkpoint)
      }
      checkpoints.delete(task)
      task.status = '已完成'
    } catch (error) {
      if (!controller.signal.aborted) {
        task.status = '失败'
        task.error = error instanceof Error ? error.message : String(error)
      }
    } finally {
      active = undefined
      if (!disposed) { persist(); queueMicrotask(pump) }
    }
  }

  function add(game: LobbyGame) {
    if (!game.download) return
    const id = gameId(game)
    let task = tasks.value.find(item => item.id === id)
    if (!task) {
      tasks.value.push({ id, name: game.name, badge: game.badge, status: '等待中' })
      task = tasks.value[tasks.value.length - 1]
    } else if (task.status !== '下载中') {
      task.status = '等待中'
    }
    persist()
    void pump()
    return task
  }
  function change(task: Task, status?: '等待中' | '已暂停') {
    if (task.status === '下载中') active?.abort()
    if (!status) checkpoints.delete(task)
    if (status) task.status = status
    else tasks.value = tasks.value.filter(t => t.id !== task.id)
    persist()
    void pump()
  }
  function clearCompleted() {
    tasks.value = tasks.value.filter(t => t.status !== '已完成')
    persist()
  }
  // A post-render watcher runs after the lobby starts loading its inventory.
  watch(() => tasks.value.filter(t => t.status === '等待中' && !loading(t.id)).map(t => t.id),
    () => { void pump() }, { flush: 'post' })
  onBeforeUnmount(() => { disposed = true; active?.abort() })
  return { tasks, count, pending, add, change, clearCompleted, warning }
}
export type Downloads = ReturnType<typeof useDownloads>
