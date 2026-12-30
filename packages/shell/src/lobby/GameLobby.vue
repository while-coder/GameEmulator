<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, shallowRef, watch } from 'vue'
import type { PlayerEntry } from '../../../player-ui/playerEntry'
import LobbySearchKeyboard from './LobbySearchKeyboard.vue'
import RemoteSelect from '../../../player-ui/RemoteSelect.vue'
import PlayerSaveList from '../../../player-ui/PlayerSaveList.vue'
import { loadLobbySaves } from './lobbySaveList'
import { size } from '../fileSize'
import { usePlayerAwards } from '../../../player-ui/playerAwards'
import PlayerCenter from './PlayerCenter.vue'
import LibraryManager from './LibraryManager.vue'
import LibraryLoading from '../../../player-ui/LibraryLoading.vue'
import { useDownloads, gameId, type Task } from './useDownloads'
import { useContinue } from './useContinue'
import { autoSaveSetting, autoSaveOptions, autoSavePreference } from '../../../player-ui/useAutoSave'
import { useRemoteNav } from '../../../player-ui/useRemoteNav'
import { focusNavigationElement } from '../../../player-ui/remoteNavigation'
import { compareGameNames, createGameSearch } from '../../../shared/gameText'
import type { GameSystem } from '../../../shared/playHistory'
import { reloadProfile } from '../../../player-ui/useProfile'
import { systems } from '../../../console/src/systems'
import { onlinePlatforms, platforms, useLobbyLibrary, type LobbyGame } from './useLobbyLibrary'
import { densityOptions, loadPreferences, readLobbyReturn, saveLobbyReturn, savePreferences, type LobbyState, type LobbyTab, type PlatformFilter } from './lobbyPreferences'
import LobbyGameCard from './LobbyGameCard.vue'
import UpdateDialog from '../updater/UpdateDialog.vue'
import type { UpdateService } from '../updater/update'
import CurrentReleaseDialog from '../CurrentReleaseDialog.vue'
import { appName } from '../branding'
import { version as buildVersion } from '../../../../package.json'
import lobbyIcon from '../../../../apps/app/public/favicon.png?url'
import '../../../player-ui/library.css'
import '../../../player-ui/settingsPage.css'

usePlayerAwards()
const TARGET_PAGE_SIZE = 36
const props = withDefaults(defineProps<{
  active?: boolean
  nativeSaves?: boolean
  launch: (system: GameSystem, entry?: PlayerEntry) => Promise<void> | void
  version?: string
  showReleaseNotesOnStart?: boolean
  updateService?: UpdateService
}>(), { active: true, version: buildVersion })
const emit = defineEmits<{ unhandledBack: []; updateModal: [visible: boolean] }>()
const root = ref<HTMLElement | null>(null)
const scrollArea = ref<HTMLElement | null>(null)
const settingsArea = ref<HTMLElement | null>(null)
const launchError = ref('')
const navigating = ref(false)
const saveGame = shallowRef<LobbyGame | null>(null)
const savePanel = ref<InstanceType<typeof PlayerSaveList> | null>(null)
const removing = ref(false)
const pspInput = ref<HTMLInputElement | null>(null)
const importingPsp = ref(false)
const importStatus = ref('')
const pspAccept = systems.psp.extensions.map(extension => '.' + extension).join(',')
const manager = ref<InstanceType<typeof LibraryManager> | null>(null)
const center = ref<InstanceType<typeof PlayerCenter>>()
const initialGame = shallowRef<LobbyGame>()
function openCenter(game?:LobbyGame) {
  initialGame.value = game
  openManager('player')
  managerOrigin = game ? focusId(game) : 'player'
}
function playFromCenter(game:LobbyGame) {
  managing.value = undefined
  settingsOpen.value = false
  void nextTick(() => continueGame(game))
}
const managerTitles = { player:'玩家中心', downloads: '下载管理中心', storage: '存储空间管理' }
const managementLinks = { downloads:managerTitles.downloads, storage:managerTitles.storage }
const managing = ref<keyof typeof managerTitles>()
let managerScroll = 0
let managerOrigin = ''
const interval = ref(autoSaveSetting())
watch(interval, value => {
  try { localStorage.setItem(autoSavePreference, value) }
  catch { launchError.value = '无法保存自动存档设置' }
})
function openManager(view: keyof typeof managerTitles = 'downloads') {
  if (busy.value) return
  managerScroll = scrollArea.value?.scrollTop ?? 0
  managerOrigin = settingsOpen.value ? 'settings:' + view : 'download-shortcut'
  managing.value = view
  void nextTick(focusDefault)
}
function closeManager() {
  if (center.value?.back() || manager.value?.back()) return
  managing.value = undefined
  void nextTick(() => {
    if (scrollArea.value) scrollArea.value.scrollTop = managerScroll
    if (!focusById(managerOrigin, true) && !focusById('settings')) focusDefault()
  })
}
// Only this in-memory intent may launch a game. The persisted queue never launches players.
const foreground = shallowRef<{ task: Task; game: LobbyGame; focus: string; saveKey?: string }>()
const busy = computed(() => !!foreground.value || navigating.value || removing.value || importingPsp.value)
const preferences = reactive(loadPreferences())
watch(preferences, savePreferences)

const saved = readLobbyReturn()
const selectedTab = ref<LobbyTab>(saved?.tab ?? preferences.tab)
const platformFilters = reactive<LobbyState['platformFilters']>(saved?.platformFilters ?? { mine: 'all', favorites: 'all' })
const page = ref(saved?.page ?? 1)
const searchOpen = ref(saved?.searchOpen ?? false)
const searchQuery = ref(saved?.searchQuery ?? '')
const searchPage = ref(saved?.searchPage ?? 1)
const settingsOpen = ref(saved?.settingsOpen ?? false)
const releaseDialog = ref<InstanceType<typeof CurrentReleaseDialog> | null>(null)
const releaseModal = ref(false)
const updater = ref<InstanceType<typeof UpdateDialog> | null>(null)
const updateModal = ref(false)
const autoCheckFinished = ref(false)
watch(updateModal, visible => emit('updateModal', visible))
const checkingUpdate = ref(false)
const updateStatus = ref('')
const canUseDesktopMenu = computed(() => props.active && !busy.value && !managing.value && !saveGame.value && !releaseModal.value && !updateModal.value)
let browseScroll = saved?.browseScroll ?? 0
let browseBeforeSettings = saved?.browseBeforeSettings ?? 0
const pendingReturn = ref(saved)
let launchState: LobbyState | undefined

const tabs = [{ value: 'mine', label: '我的游戏' }, { value: 'favorites', label: '收藏' }, ...platforms] as const
const onlineTab = computed(() => onlinePlatforms.find(platform => platform.value === selectedTab.value))
const pspTab = computed(() => !searchOpen.value && selectedTab.value === 'psp')
const sortOptions = [
  { value: 'default', label: '默认排序' },
  { value: 'name', label: '按名称' },
  { value: 'recent', label: '最近游玩优先' },
] as const
const { sources, games, importPsp, refreshPsp } = useLobbyLibrary()
const collectionTab = computed(() => {
  const tab = selectedTab.value
  if (!searchOpen.value && (tab === 'mine' || tab === 'favorites')) return tab
})
const collectionGames = computed(() => {
  if (collectionTab.value === 'mine') return games.value.filter(game => game.inMyGames)
  if (collectionTab.value === 'favorites') return games.value.filter(game => game.favorite)
  return []
})
const collectionPlatforms = computed(() => {
  const present = new Set(collectionGames.value.map(game => game.system))
  return platforms.filter(platform => present.has(platform.value))
})
const activePlatform = computed<PlatformFilter>(() => {
  const tab = collectionTab.value
  const value = tab ? platformFilters[tab] : 'all'
  return collectionPlatforms.value.some(platform => platform.value === value) ? value : 'all'
})
const downloads = useDownloads(games, id => sources.some(source =>
  id.startsWith(source.platform.value + ':') && (source.loading.value || source.localLoading.value)))
const { count, pending } = downloads
const platformRows = computed(() => sources.map(source => {
  const { label, value } = source.platform
  const count = source.games.value.filter(game => game.local).length
  const detail = source.localFailed.value ? '读取失败' : source.localLoading.value ? '读取中…' : count ? '本地 ' + count + ' 款' : ''
  return { value, label, detail }
}))
const supportBytes = computed(() => sources.reduce((sum, source) => sum + source.supportBytes.value, 0))
const incomplete = computed(() => sources.some(source => source.localFailed.value || source.localLoading.value))
const gameBytes = computed(() => games.value.reduce((sum, game) => sum + game.bytes, supportBytes.value))
watch(count, value => {
  if (!value && document.activeElement === root.value?.querySelector('[data-lobby-focus="download-shortcut"]')) {
    void nextTick(() => focusById('settings'))
  }
})
const { available, saveFor, refresh: refreshSaves } = useContinue(games, () => !!props.nativeSaves)
async function continueGame(game: LobbyGame) {
  if (busy.value || !props.active) return
  const saveKey = await saveFor(game)
  await goToPlayer(game.system, focusId(game), game, saveKey).catch(() => refreshSaves())
}
const currentPage = computed({
  get: () => searchOpen.value ? searchPage.value : page.value,
  set: value => { if (searchOpen.value) searchPage.value = value; else page.value = value },
})
const relevantSources = computed(() => searchOpen.value ? sources : sources.filter(source => source.platform.value === selectedTab.value))
const loading = computed(() => searchOpen.value || onlineTab.value || pspTab.value
  ? relevantSources.value.some(source => source.loading.value || source.localLoading.value)
  : selectedTab.value === 'mine' && sources.some(source => source.localLoading.value))
const failures = computed(() => relevantSources.value.filter(source => source.failed.value))
const refreshSources = computed(() => sources.filter(source =>
  pspTab.value ? source.platform.value === 'psp'
    : source.hasOnlineSource && (!onlineTab.value || source.platform.value === onlineTab.value.value),
))
const refreshing = ref(false)
const refreshDisabled = computed(() => busy.value || refreshing.value || refreshSources.value.some(source => source.loading.value))
const refreshStatus = ref('')
watch(selectedTab, () => { refreshStatus.value = '' })
const hasQuery = computed(() => searchQuery.value.trim().length > 0)
const filtered = computed(() => {
  let list: LobbyGame[]
  if (searchOpen.value) {
    if (!hasQuery.value) return []
    const matches = createGameSearch(searchQuery.value)
    list = games.value.filter(game => matches(game.terms))
  } else if (collectionTab.value) {
    const platform = activePlatform.value
    list = collectionGames.value.filter(game => platform === 'all' || game.system === platform)
  } else if (pspTab.value) list = games.value.filter(game => game.system === 'psp')
  else list = games.value.filter(game => game.system === selectedTab.value && game.online)
  if (preferences.sort === 'name') list.sort((a, b) => compareGameNames(a.name, b.name))
  if (preferences.sort === 'recent' || (preferences.sort === 'default' && !searchOpen.value && selectedTab.value === 'mine')) {
    list.sort((a, b) => b.lastPlayedAt - a.lastPlayedAt)
  }
  return list
})
const cardGrid = ref<HTMLElement | null>(null)
const browseSize = ref(TARGET_PAGE_SIZE)
const searchSize = ref(TARGET_PAGE_SIZE)
const pageSize = computed(() => searchOpen.value ? searchSize.value : browseSize.value)
const totalPages = computed(() => Math.max(1, Math.ceil(filtered.value.length / pageSize.value)))
const visibleGames = computed(() => {
  const start = (currentPage.value - 1) * pageSize.value
  return filtered.value.slice(start, start + pageSize.value)
})

function cardShelf(game: LobbyGame) {
  if (!searchOpen.value) return collectionTab.value
  if (game.favorite) return 'favorites'
  return game.inMyGames ? 'mine' : undefined
}

// Read the actual auto-fill tracks, including the narrower search layout and mobile overrides.
function measurePage() {
  const grid = cardGrid.value
  if (!grid?.clientWidth) return
  const tracks = getComputedStyle(grid).gridTemplateColumns
  if (!tracks || tracks === 'none') return
  const columns = tracks.trim().split(/\s+/).length
  const size = columns * Math.max(1, Math.round(TARGET_PAGE_SIZE / columns))
  if (size === pageSize.value) return

  const focused = document.activeElement?.closest<HTMLElement>('[data-lobby-focus]')
  const anchor = focused && grid.contains(focused) ? focused.dataset.lobbyFocus : undefined
  const index = anchor ? filtered.value.findIndex(game => focusId(game) === anchor) : -1
  const first = (currentPage.value - 1) * pageSize.value
  const target = searchOpen.value ? searchSize : browseSize
  target.value = size
  if (pendingReturn.value) return
  currentPage.value = Math.floor((index >= 0 ? index : first) / size) + 1
  if (anchor) void nextTick(() => focusById(anchor, true))
}

watch(cardGrid, (grid, _, cleanup) => {
  if (!grid) return
  measurePage()
  const observer = new ResizeObserver(measurePage)
  observer.observe(grid)
  cleanup(() => observer.disconnect())
}, { flush: 'post' })
watch([searchOpen, () => preferences.density], measurePage, { flush: 'post' })
const emptyMessage = computed(() => {
  if (searchOpen.value && !hasQuery.value) return '输入游戏名或拼音搜索'
  if (loading.value) return '正在读取游戏…'
  if (searchOpen.value) return '没有找到匹配的游戏'
  if (selectedTab.value === 'mine') return '玩过或下载的游戏会显示在这里，也可以从平台设置导入'
  if (selectedTab.value === 'favorites') return '长按或右键点击游戏卡片即可收藏'
  if (pspTab.value) return '还没有导入 PSP 游戏。支持 ISO、CSO、PBP、CHD 和 ELF。'
  return '当前没有可显示的在线游戏'
})
const showBrowseAction = computed(() => !searchOpen.value && !loading.value && (selectedTab.value === 'mine' || selectedTab.value === 'favorites'))
const emptyTitle = computed(() => selectedTab.value === 'mine' ? '还没有游戏' : '还没有收藏')
const focusId = (game: LobbyGame) => `game:${gameId(game)}`

function focusById(id: string, reveal = false): boolean {
  for (const item of root.value?.querySelectorAll<HTMLElement>('[data-lobby-focus]') ?? []) {
    if (item.dataset.lobbyFocus !== id || !item.getClientRects().length) continue
    const target = item.matches('button') ? item : item.querySelector<HTMLElement>('[data-nav-primary], button')
    if (!target?.getClientRects().length) continue
    if (reveal) focusNavigationElement(target)
    else target.focus({ preventScroll: true })
    return true
  }
  return false
}

watch([loading, totalPages], () => {
  if (!loading.value && !pendingReturn.value && currentPage.value > totalPages.value) currentPage.value = totalPages.value
})
watch([loading, settingsOpen, visibleGames], restoreLobby, { flush: 'post' })

async function restoreLobby() {
  const state = pendingReturn.value
  if (!state) return
  if (!settingsOpen.value && loading.value) return
  measurePage()
  pendingReturn.value = undefined
  if (!settingsOpen.value) {
    const selected = filtered.value.findIndex(game => focusId(game) === state.focus)
    currentPage.value = selected >= 0 ? Math.floor(selected / pageSize.value) + 1 : Math.min(currentPage.value, totalPages.value)
  }
  await nextTick()
  const area = settingsOpen.value ? settingsArea.value : scrollArea.value
  if (area) area.scrollTop = state.scroll
  if (!focusById(state.focus, true)) focusDefault()
}

function focusDefault() {
  if (managing.value) focusById('close-manager')
  else if (settingsOpen.value) focusById('close-settings')
  else if (searchOpen.value) focusById('search-keyboard')
  else focusById(`tab:${selectedTab.value}`)
}

function resetScroll() { if (scrollArea.value) scrollArea.value.scrollTop = 0 }
function selectTab(value: LobbyTab) {
  if (busy.value || value === selectedTab.value) return
  pendingReturn.value = undefined
  selectedTab.value = value
  page.value = 1
  resetScroll()
  if (value === 'psp') void refreshPsp()
}
function selectPlatform(value: PlatformFilter) {
  const tab = collectionTab.value
  if (!tab || busy.value || value === activePlatform.value) return
  pendingReturn.value = undefined
  platformFilters[tab] = value
  page.value = 1
  resetScroll()
}
function browseGames() {
  const platform = onlinePlatforms[0].value
  selectTab(platform)
  void nextTick(() => focusById(`tab:${platform}`))
}
function changePage(delta: number) {
  currentPage.value += delta
  resetScroll()
  void nextTick(() => {
    const game = visibleGames.value[0]
    if (game) focusById(focusId(game))
  })
}
function openSearch() {
  pendingReturn.value = undefined
  browseScroll = scrollArea.value?.scrollTop ?? 0
  searchQuery.value = ''
  searchPage.value = 1
  searchOpen.value = true
  void nextTick(() => { resetScroll(); focusDefault() })
}
function closeSearch() {
  pendingReturn.value = undefined
  searchOpen.value = false
  void nextTick(() => {
    if (scrollArea.value) scrollArea.value.scrollTop = browseScroll
    focusById('search')
  })
}
watch(searchQuery, () => {
  if (!searchOpen.value) return
  searchPage.value = 1
  resetScroll()
})

function openSettings() {
  if (settingsOpen.value) return
  pendingReturn.value = undefined
  browseBeforeSettings = scrollArea.value?.scrollTop ?? 0
  settingsOpen.value = true
  void nextTick(focusDefault)
}
function closeSettings() {
  settingsOpen.value = false
  void nextTick(() => {
    if (scrollArea.value) scrollArea.value.scrollTop = browseBeforeSettings
    focusById('settings')
  })
}

async function checkUpdate() {
  if (!updater.value || checkingUpdate.value) return
  checkingUpdate.value = true
  updateStatus.value = ''
  try {
    updateStatus.value = await updater.value.checkForUpdate() ?? ''
  } catch (error) {
    updateStatus.value = `检查更新失败：${error instanceof Error ? error.message : String(error)}`
  } finally {
    checkingUpdate.value = false
  }
}

function handleDesktopMenu(action: string) {
  if (!canUseDesktopMenu.value || document.querySelector('dialog[open]')) return
  switch (action) {
    case 'settings':
      openSettings()
      break
    case 'check-update':
      openSettings()
      void nextTick(() => focusById('check-update', true))
      void checkUpdate()
      break
    case 'release-notes':
      releaseDialog.value?.open()
      break
  }
}

function closeSaves() {
  void refreshSaves()
  const game = saveGame.value
  saveGame.value = null
  if (game) void nextTick(() => {
    if (!focusById(focusId(game), true)) focusDefault()
  })
}

function loadSaves() {
  const game = saveGame.value
  if (!game) return Promise.resolve([])
  return loadLobbySaves(game.system, game.key, !!props.nativeSaves, async saveKey => {
    await goToPlayer(game.system, focusId(game), game, saveKey)
    saveGame.value = null
  })
}

async function goToPlayer(system: GameSystem, focus: string, game?: LobbyGame, saveKey?: string) {
  if (!props.active || busy.value) return
  if (game?.download) {
    launchError.value = ''
    const task = downloads.add(game)
    if (task) foreground.value = { task, game, focus, saveKey }
    return
  }
  await launchPlayer(system, focus, game, saveKey)
}

function dismissDownload(cancel: boolean) {
  const request = foreground.value
  if (!request) return
  foreground.value = undefined
  if (cancel) downloads.change(request.task)
  void nextTick(() => {
    if (!focusById(request.focus, true)) focusDefault()
  })
}

watch(() => foreground.value?.task.status, status => {
  const request = foreground.value
  if (!request) return
  if (status === '失败') {
    launchError.value = request.task.error || '下载失败，请重试'
    dismissDownload(false)
  } else if (status === '已完成') {
    foreground.value = undefined
    if (props.active) {
      void launchPlayer(request.game.system, request.focus, request.game, request.saveKey)
        .catch(() => refreshSaves())
    }
  }
})

async function launchPlayer(system: GameSystem, focus: string, game?: LobbyGame, saveKey?: string) {
  if (game?.system === 'psp' && !game.local) {
    const message = game.localStatusUnknown ? '暂时无法确认 PSP 文件状态，请重试读取。' : 'PSP 游戏文件缺失，请重新导入。'
    if (saveKey) throw new Error(message)
    launchError.value = message
    return
  }
  const entry: PlayerEntry = game ? { kind: 'play', key: game.key, name: game.name.slice(0, 180), saveKey } : { kind: 'settings' }
  launchState = {
    tab: selectedTab.value, page: page.value, platformFilters: { ...platformFilters },
    searchOpen: searchOpen.value, searchQuery: searchQuery.value,
    searchPage: searchPage.value, browseScroll, browseBeforeSettings, settingsOpen: settingsOpen.value,
    focus, scroll: (settingsOpen.value ? settingsArea.value : scrollArea.value)?.scrollTop ?? 0,
  }
  saveLobbyReturn(launchState)
  navigating.value = true
  launchError.value = ''
  try {
    await game?.remember()
    await props.launch(system, entry)
  } catch (reason) {
    launchError.value = `无法打开模拟器：${reason instanceof Error ? reason.message : String(reason)}`
    await resume()
    if (saveKey) throw reason
  }
}

async function importPspFiles(event: Event) {
  const input = event.target as HTMLInputElement
  const files = Array.from(input.files ?? [])
  input.value = ''
  if (busy.value || !files.length) return
  importingPsp.value = true
  launchError.value = ''
  importStatus.value = ''
  const errors: string[] = []
  let imported = 0
  try {
    for (const file of files) {
      try {
        await importPsp(file)
        imported++
      } catch (reason) {
        errors.push(`${file.name}：${reason instanceof Error ? reason.message : String(reason)}`)
      }
    }
    await refreshPsp()
    if (imported) importStatus.value = `已导入 ${imported} 个游戏文件`
    if (errors.length) launchError.value = errors.join('；')
  } finally {
    importingPsp.value = false
    void nextTick(() => focusById('import-psp'))
  }
}

async function deleteRecord(game: LobbyGame) {
  if (busy.value || searchOpen.value || selectedTab.value !== 'mine') return
  const index = visibleGames.value.findIndex(item => gameId(item) === gameId(game))
  if (index < 0) return
  launchError.value = ''
  try {
    await game.removeRecord()
  } catch (reason) {
    launchError.value = `无法从我的游戏移除：${reason instanceof Error ? reason.message : String(reason)}`
    return
  }
  await nextTick()
  const next = visibleGames.value[Math.min(index, visibleGames.value.length - 1)]
  if (!next || !focusById(focusId(next), true)) focusDefault()
}

async function toggleFavorite(game: LobbyGame) {
  launchError.value = ''
  try { await game.toggleFavorite() }
  catch (reason) { launchError.value = `无法更新收藏：${reason instanceof Error ? reason.message : String(reason)}` }
}

async function changeCache(game: LobbyGame, action: 'download' | 'remove') {
  if (busy.value) return
  launchError.value = ''
  if (action === 'download' && game.download) {
    downloads.add(game)
    return
  }
  try {
    if (action === 'remove' && game.removeCache) {
      removing.value = true
      await game.removeCache()
      const completed = downloads.tasks.value.find(t => t.id === gameId(game) && t.status === '已完成')
      if (completed) downloads.change(completed)
    }
  } catch (reason) {
    launchError.value = reason instanceof Error ? reason.message : String(reason)
  } finally {
    removing.value = false
    await nextTick()
    if (!focusById(focusId(game), true)) focusDefault()
  }
}

async function resume() {
  const state = launchState
  launchState = undefined
  if (!state) return
  readLobbyReturn()
  navigating.value = false
  const refreshed = Promise.all([refreshSaves(), reloadProfile(), ...sources.map(source => source.refreshLocal())])
  if (!state.settingsOpen) await refreshed
  pendingReturn.value = state
  await restoreLobby()
  await refreshed
}

function handleBack(): boolean {
  if (updater.value?.handleBack()) return true
  if (foreground.value) { dismissDownload(true); return true }
  if (releaseDialog.value?.handleBack()) return true
  if (managing.value) { closeManager(); return true }
  if (saveGame.value) { savePanel.value?.back(); return true }
  const menu = document.querySelector<HTMLDialogElement>('dialog.game-card-menu[open]')
  if (menu) { menu.close(); return true }
  const filter = document.querySelector<HTMLElement>('.rs-backdrop')
  if (filter) { filter.click(); return true }
  if (settingsOpen.value) closeSettings()
  else if (searchOpen.value) closeSearch()
  else return false
  return true
}

function retry() {
  for (const source of failures.value) void source.load(true)
}

async function refreshCatalogs() {
  if (refreshDisabled.value) return
  const tab = selectedTab.value
  const targets = refreshSources.value
  refreshing.value = true
  refreshStatus.value = ''
  try {
    await Promise.all(targets.map(source => source.load(true)))
    if (selectedTab.value !== tab) return
    const failed = targets.filter(source => source.failed.value)
    if (!failed.length) refreshStatus.value = pspTab.value ? 'PSP 文件状态已刷新' : '游戏目录已刷新'
    else if (!onlineTab.value) refreshStatus.value = `${failed.map(source => source.platform.label).join('、')}目录刷新失败`
  } finally {
    refreshing.value = false
  }
}

useRemoteNav({
  container: root,
  active: computed(() => props.active && !busy.value && !saveGame.value && !releaseModal.value && !updateModal.value),
  autoFocus: true,
  onBack: () => { if (!handleBack()) emit('unhandledBack') },
})
defineExpose({ handleBack, resume, focusDefault, canUseDesktopMenu, handleDesktopMenu })
onMounted(() => {
  document.documentElement.classList.add('game-lobby-page')
  window.addEventListener('resize', measurePage)
  for (const source of sources) void source.load()
  if (pendingReturn.value) void restoreLobby()
  else void nextTick(focusDefault)
})
onBeforeUnmount(() => {
  window.removeEventListener('resize', measurePage)
  document.documentElement.classList.remove('game-lobby-page')
})
</script>

<template>
  <main ref="root" class="game-lobby settings-page-layout console" :data-density="preferences.density">
    <header :class="settingsOpen || managing ? 'settings-page-header' : 'lobby-header'" data-nav-row>
      <button v-if="managing" type="button" class="settings-back" data-lobby-focus="close-manager" @click="closeManager">‹ 返回</button>
      <button v-else-if="settingsOpen" type="button" class="settings-back" data-lobby-focus="close-settings" @click="closeSettings">‹ 返回</button>
      <button v-else-if="searchOpen" type="button" @click="closeSearch">‹ 返回</button>
      <svg v-else class="lobby-logo" viewBox="0 0 70 38" aria-hidden="true">
        <rect x="1.5" y="2" width="67" height="34" rx="7" stroke="#9a1821" stroke-width="3" fill="#fff3de"/>
        <path d="M14 8h8v7h7v8h-7v7h-8v-7H7v-8h7z" fill="#201c19"/>
        <g fill="#d71927" stroke="#7c1019"><circle cx="43" cy="21" r="5"/><circle cx="57" cy="17" r="5"/></g>
      </svg>
      <h1>{{ managing ? managerTitles[managing] : settingsOpen ? '设置' : searchOpen ? '搜索游戏' : '游戏大厅' }}</h1>
      <div v-if="!settingsOpen && !searchOpen && !managing" class="lobby-header-actions">
        <button type="button" data-lobby-focus="search" @click="openSearch"><span class="search-icon" aria-hidden="true"></span>搜索</button>
        <button type="button" data-lobby-focus="refresh" :aria-label="pspTab ? '刷新 PSP 文件状态' : '刷新游戏目录'" :aria-disabled="refreshDisabled" :aria-busy="refreshing"
          @click="refreshCatalogs">{{ refreshing ? '刷新中' : '刷新' }}</button>
        <button v-if="count" type="button" class="download-shortcut" data-lobby-focus="download-shortcut"
          :aria-label="`下载管理中心，${count} 个未完成任务`" title="下载管理中心" @click="openManager()">
          <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4" />
          </svg>{{ count }}
        </button>
        <button type="button" data-lobby-focus="player" aria-label="玩家中心" title="玩家中心" @click="openCenter()">
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M6 3h12v6a6 6 0 0 1-12 0zM6 5H2q0 7 5 7m11-7h4q0 7-5 7m-5 3v6m-5 0h10"/></svg>
          <span class="player-label">玩家中心</span>
        </button>
        <button type="button" data-lobby-focus="settings" @click="openSettings">设置</button>
      </div>
    </header>

    <div v-if="settingsOpen" v-show="!managing" ref="settingsArea" class="lobby-settings">
      <div class="settings-layout">
        <section class="settings-group settings-preferences" aria-labelledby="lobby-settings-title">
          <h2 id="lobby-settings-title">大厅偏好</h2>
          <div class="settings-surface">
            <div class="settings-row">
              <span>默认标签页</span>
              <RemoteSelect v-model="preferences.tab" :options="[...tabs]" aria-label="默认标签页" popup-class="lobby-settings-options" />
            </div>
            <div class="settings-row">
              <span>游戏排序</span>
              <RemoteSelect v-model="preferences.sort" :options="[...sortOptions]" aria-label="游戏排序" popup-class="lobby-settings-options" />
            </div>
            <div class="settings-row">
              <span>卡片密度</span>
              <RemoteSelect v-model="preferences.density" :options="[...densityOptions]" aria-label="卡片密度" popup-class="lobby-settings-options" />
            </div>
          </div>
        </section>
        <section class="settings-group settings-management" aria-labelledby="management-title">
          <h2 id="management-title">游戏管理</h2>
          <div class="settings-surface">
            <div class="settings-row">
              <span>自动存档</span>
              <RemoteSelect v-model="interval" :options="autoSaveOptions" aria-label="自动存档" popup-class="lobby-settings-options" />
            </div>
            <button v-for="(title, view) in managementLinks" :key="view" type="button" class="settings-row settings-link"
              :data-lobby-focus="`settings:${view}`" @click="openManager(view)">
              <span class="settings-link-label">{{ title }}</span>
              <span v-if="view === 'downloads'" class="settings-detail">{{ count ? count + ' 个任务' : '队列为空' }}</span>
              <span v-else class="settings-detail">{{ incomplete ? '统计不完整' : '游戏文件 ' + size(gameBytes) }}</span>
              <span class="settings-chevron" aria-hidden="true"></span>
            </button>
          </div>
        </section>
        <section class="settings-group settings-platforms" aria-labelledby="platform-settings-title">
          <h2 id="platform-settings-title">模拟器设置</h2>
          <div class="settings-surface">
            <button v-for="item in platformRows" :key="item.value" type="button" class="settings-row settings-link platform-link"
              :data-platform="item.value" :data-lobby-focus="`settings:${item.value}`" :aria-label="`${item.label}设置`"
              @click="goToPlayer(item.value, `settings:${item.value}`)">
              <span class="platform-marker" aria-hidden="true"></span>
              <span class="settings-link-label">{{ item.label }}</span>
              <span v-if="item.detail" class="settings-detail">{{ item.detail }}</span>
              <span class="settings-chevron" aria-hidden="true"></span>
            </button>
          </div>
        </section>
        <section class="settings-app settings-surface" aria-labelledby="about-app-name">
          <div class="about-brand">
            <img :src="lobbyIcon" alt="" width="40" height="40" />
            <div>
              <h2 id="about-app-name">{{ appName }}</h2>
              <span class="settings-detail">版本 {{ version }}</span>
            </div>
          </div>
          <div class="about-actions" data-nav-row>
            <button v-if="updateService" type="button" class="about-check" data-lobby-focus="check-update"
              :aria-disabled="checkingUpdate" @click="checkUpdate">
              {{ checkingUpdate ? '正在检查更新…' : '检查更新' }}
            </button>
            <button type="button" @click="releaseDialog?.open()">查看本次更新</button>
          </div>
          <p v-if="!updateService" class="about-status">请通过安装来源更新应用。</p>
          <p v-else-if="updateStatus" class="about-status" role="status">{{ updateStatus }}</p>
        </section>
      </div>
    </div>

    <PlayerCenter v-if="managing === 'player'" ref="center" :games="games" :initial="initialGame" @play="playFromCenter" />
    <LibraryManager v-else-if="managing" ref="manager" :view="managing" :games="games"
      :downloads="downloads" :support="supportBytes" :incomplete="incomplete" />
    <template v-else-if="!settingsOpen">
      <nav v-if="!searchOpen" class="lobby-platforms" role="tablist" aria-label="游戏库" data-nav-row>
        <button v-for="tab in tabs" :id="`lobby-tab-${tab.value}`" :key="tab.value" type="button" role="tab"
          :aria-selected="selectedTab === tab.value" aria-controls="lobby-tab-content"
          :data-lobby-focus="`tab:${tab.value}`" @click="selectTab(tab.value)">{{ tab.label }}</button>
      </nav>

      <div class="lobby-content" :class="{ 'search-layout': searchOpen }">
        <LobbySearchKeyboard v-if="searchOpen" v-model="searchQuery" />
        <section class="lobby-tab-content" :id="searchOpen ? undefined : 'lobby-tab-content'"
          :role="searchOpen ? 'region' : 'tabpanel'" :aria-labelledby="searchOpen ? 'lobby-results-title' : `lobby-tab-${selectedTab}`">
          <h2 v-if="searchOpen" id="lobby-results-title">搜索结果</h2>
          <div v-if="collectionPlatforms.length" class="lobby-platform-filter" role="group" aria-label="按平台筛选" data-nav-row>
            <button type="button" :aria-pressed="activePlatform === 'all'" @click="selectPlatform('all')">全部</button>
            <button v-for="platform in collectionPlatforms" :key="platform.value" type="button"
              :aria-pressed="activePlatform === platform.value" @click="selectPlatform(platform.value)">{{ platform.label }}</button>
          </div>
          <div v-if="pspTab" class="psp-import" data-nav-row>
            <button type="button" data-lobby-focus="import-psp" :disabled="busy" :aria-busy="importingPsp" @click="pspInput?.click()">
              {{ importingPsp ? '正在导入…' : '导入 PSP 游戏' }}
            </button>
            <input ref="pspInput" type="file" :accept="pspAccept" multiple hidden @change="importPspFiles">
            <span v-if="importStatus" role="status">{{ importStatus }}</span>
          </div>
          <p v-if="refreshStatus && !searchOpen && !failures.length" class="lobby-refresh-status" role="status">{{ refreshStatus }}</p>
          <div v-if="(!searchOpen || hasQuery) && failures.length" class="lobby-status">
            <span v-if="pspTab">无法读取 PSP 文件状态</span>
            <span v-else>{{ failures.map(source => source.platform.label).join('、') }}目录刷新失败{{ failures.every(source => source.hasOnlineCatalog.value) ? '，正在显示上次的目录' : '' }}</span>
            <button type="button" @click="retry">重试</button>
          </div>
          <div ref="scrollArea" class="lobby-scroll player-library">
            <div ref="cardGrid" :id="searchOpen ? 'lobby-search-results' : undefined" class="lobby-grid" data-nav-grid
              :data-nav-exit-left="searchOpen ? '#lobby-search-keyboard [data-search-key]' : undefined">
              <LobbyGameCard v-for="game in visibleGames" :shelf="cardShelf(game)"
                :key="gameId(game)" :game="game" :focus-id="focusId(game)" :disabled="busy"
                :task="pending.get(gameId(game))" :can-continue="available.has(gameId(game))" @start="goToPlayer(game.system, focusId(game), game)"
                :can-delete-record="!searchOpen && selectedTab === 'mine'" @delete-record="deleteRecord(game)"
                @stats="openCenter(game)" @play="continueGame(game)" @saves="saveGame = game"
                @favorite="toggleFavorite(game)" @download="changeCache(game, 'download')" @remove="changeCache(game, 'remove')" />
            </div>
            <div v-if="!visibleGames.length" class="lobby-empty">
              <div class="lobby-empty-content">
                <svg v-if="showBrowseAction" class="empty-cartridge" aria-hidden="true" viewBox="0 0 96 76" fill="none" stroke="currentColor" stroke-width="3">
                  <path d="M10 3h76l7 7v57l-6 6H9l-6-6V10Z" fill="#e3d3bb"/>
                  <rect x="14" y="10" width="68" height="47" rx="4" fill="#fff5df"/>
                  <path d="M32 73v-8h32v8M3 22h9m-9 7h9m-9 7h9m72-14h9m-9 7h9m-9 7h9"/>
                  <path v-if="collectionTab === 'favorites'" fill="#efbc53" d="m48 18 5 10 11 2-8 8 2 11-10-5-10 5 2-11-8-8 11-2Z"/>
                  <path v-else stroke="#bc1b2b" stroke-width="6" d="M26 43 40 23m1 20 14-20m1 20 14-20"/>
                </svg>
                <h2 v-if="showBrowseAction">{{ emptyTitle }}</h2>
                <p role="status">{{ emptyMessage }}</p>
                <button v-if="showBrowseAction" type="button" class="browse-games" @click="browseGames">浏览游戏 <span aria-hidden="true">›</span></button>
              </div>
            </div>
          </div>
        </section>
      </div>

      <footer v-if="!searchOpen || hasQuery" class="lobby-footer">
        <small aria-live="polite">{{ filtered.length }} 款<span v-if="loading"> · 正在读取游戏</span></small>
        <nav v-if="totalPages > 1" class="lobby-pagination" data-nav-row data-nav-fallback="[data-nav-primary]" aria-label="游戏分页">
          <button type="button" :disabled="currentPage <= 1" @click="changePage(-1)">‹ 上一页</button>
          <span>{{ currentPage }} / {{ totalPages }}</span>
          <button type="button" :disabled="currentPage >= totalPages" @click="changePage(1)">下一页 ›</button>
        </nav>
        <small v-if="visibleGames.length" class="lobby-help">{{ pspTab && visibleGames.every(game => !game.local) ? '确定查看游戏操作' : '确定进入 · 长按更多' }}</small>
      </footer>
    </template>
    <p v-if="launchError" class="lobby-status" role="alert">{{ launchError }}</p>
    <PlayerSaveList v-if="saveGame" ref="savePanel" :game-name="saveGame.name" :load="loadSaves" @close="closeSaves" />
    <LibraryLoading v-if="foreground" :name="foreground.game.name" action="download" :cancelling="false" backgroundable
      :message="foreground.task.status === '等待中' ? '正在排队，等待下载…' : undefined"
      :progress="foreground.task.progress" @background="dismissDownload(false)" @cancel="dismissDownload(true)" />
    <UpdateDialog v-if="updateService" ref="updater" :service="updateService"
      @modal-change="updateModal = $event" @auto-check-finished="autoCheckFinished = true" />
    <CurrentReleaseDialog ref="releaseDialog" :version="version"
      :enabled="!!showReleaseNotesOnStart && (!updateService || autoCheckFinished) && !updateModal"
      @modal-change="releaseModal = $event" />
    <slot name="footer" />
  </main>
</template>

<style scoped>
:global(html.game-lobby-page) { color-scheme: light; background: #f4e9d7; }
:global(.game-lobby-page body) { margin: 0; }
.game-lobby {
  --lobby-card-min: clamp(130px, 14.5vw, 243px);
  --lobby-search-card-min: clamp(110px, 13vw, 200px);
  --lobby-card-gap: clamp(9px, 1.15vw, 18px);
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  height: 100dvh;
  gap: clamp(10px, 1.6vh, 17px);
  margin: 0;
  overflow: hidden;
  font: 15px/1.35 system-ui, sans-serif;
}
.game-lobby > :is(.lobby-header, .lobby-platforms, .lobby-content, .lobby-footer, .lobby-settings) {
  width: 100%;
  max-width: 1600px;
  box-sizing: border-box;
  align-self: center;
}
.game-lobby[data-density="compact"] {
  --lobby-card-min: clamp(100px, 11vw, 185px);
  --lobby-search-card-min: clamp(94px, 10vw, 160px);
  --lobby-card-gap: 9px;
}
.game-lobby[data-density="large"] {
  --lobby-card-min: clamp(153px, 17.3vw, 288px);
  --lobby-search-card-min: clamp(126px, 14.6vw, 230px);
  --lobby-card-gap: 10px;
  --lobby-card-title: clamp(13px, 1.45vw, 20px);
  --lobby-card-title-lines: 2;
}
.game-lobby[data-density="extra-large"] {
  --lobby-card-min: clamp(178px, 20vw, 330px);
  --lobby-search-card-min: clamp(145px, 16.4vw, 270px);
  --lobby-card-gap: 12px;
  --lobby-card-title: clamp(14px, 1.55vw, 22px);
  --lobby-card-title-lines: 2;
}
.lobby-header, .lobby-header-actions, .lobby-platforms, .lobby-footer, .lobby-pagination, .lobby-status {
  display: flex;
  align-items: center;
  gap: 8px;
}
.lobby-header { min-height: 45px; gap: 11px; padding-inline: 5px; }
.lobby-logo { width: clamp(33px, 4.2vw, 46px); height: auto; flex: none; }
.lobby-header h1 { flex: 1; margin: 0; font-size: clamp(21px, 3vw, 38px); font-weight: 720; line-height: 1.16; }
.game-lobby :where(.lobby-header button, .lobby-pagination button, .lobby-status button, .psp-import button, .browse-games, .about-actions button) {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
  min-height: 36px;
  padding: 5px 13px;
  border: 1px solid var(--lobby-border);
  border-radius: 8px;
  background: var(--lobby-surface);
  color: inherit;
  font: inherit;
  cursor: pointer;
}
.game-lobby :is(.lobby-header button, .lobby-pagination button, .lobby-status button, .psp-import button, .about-actions button:where(:not(.about-check))):hover:not(:disabled) {
  border-color: var(--lobby-border-hover);
  background: var(--lobby-surface-hover);
}
.search-icon {
  position: relative;
  box-sizing: border-box;
  width: 11px;
  height: 11px;
  margin: 0 2px 2px 0;
  border: 1.5px solid currentColor;
  border-radius: 50%;
}
.search-icon::after {
  content: '';
  position: absolute;
  right: -4px;
  bottom: -2px;
  width: 5px;
  height: 1.5px;
  transform: rotate(45deg);
  background: currentColor;
}
.game-lobby button:disabled { opacity: .45; cursor: default; }
.lobby-header-actions button[aria-disabled="true"] { opacity: .55; cursor: default; }
.lobby-header-actions button { white-space: nowrap; }
@media (max-width: 650px) { .player-label { display:none } }
@media (max-width: 440px) { .lobby-header .lobby-logo { display:none } .lobby-header h1 { white-space:nowrap } }
@media (max-width: 365px) { .lobby-header:has(.download-shortcut) h1 { display:none } }
.lobby-refresh-status { margin: 0 5px 4px; color: var(--lobby-muted); font-size: .9em; }
.psp-import { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; margin-bottom: 8px; }
.psp-import span { color: var(--lobby-muted); font-size: .9em; }
.lobby-platforms {
  flex-wrap: wrap;
  gap: 5px;
  padding: 6px;
  border: 1px solid var(--lobby-border);
  border-radius: 12px;
  background: var(--retro-well);
}
.lobby-platforms button {
  min-height: 36px;
  padding: 5px 14px;
  border: 1px solid transparent;
  border-radius: 7px;
  background: transparent;
  color: var(--lobby-muted);
  font: inherit;
  font-weight: 600;
  white-space: nowrap;
  cursor: pointer;
}
.lobby-platforms button:hover { background: var(--lobby-surface-hover); color: var(--retro-ink); }
.lobby-platforms button[aria-selected="true"] {
  border-color: #f7d397;
  background: var(--lobby-accent);
  color: white;
}
.lobby-platforms button[aria-selected="true"]:not(:focus) { box-shadow: none !important; }
.lobby-platforms button[aria-selected="true"]:focus {
  --player-focus-shadow: inset 0 0 0 2px #fff0d7, inset 0 0 0 3px #5b4027;
}
.lobby-platform-filter {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  padding: 1px 5px 6px;
}
.lobby-platform-filter button {
  min-height: 30px;
  padding: 3px clamp(8px, 1.3vw, 13px);
  border: 1px solid transparent;
  border-radius: 7px;
  background: transparent;
  color: var(--lobby-muted);
  font: inherit;
  font-size: .9em;
  white-space: nowrap;
  cursor: pointer;
}
.lobby-platform-filter button:hover { background: var(--lobby-surface-hover); color: var(--retro-ink); }
.lobby-platform-filter button[aria-pressed="true"] {
  border-color: #745a3d;
  background: var(--retro-well);
  color: var(--lobby-accent);
}
.lobby-status {
  justify-content: space-between;
  padding: 6px 8px 6px 12px;
  border: 1px solid var(--retro-border);
  border-radius: 8px;
  background: var(--retro-panel);
  color: var(--retro-danger);
  font-size: .9em;
}
.lobby-scroll, .lobby-settings { flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain; }
.lobby-content, .lobby-tab-content { display: flex; flex: 1; flex-direction: column; min-width: 0; min-height: 0; }
.search-layout {
  display: grid;
  grid-template-columns: clamp(205px, 27vw, 330px) minmax(0, 1fr);
  gap: clamp(14px, 2.2vw, 32px);
  --lobby-card-min: var(--lobby-search-card-min);
}
.search-layout > .search-keyboard { max-height: 100%; overflow-y: auto; }
.lobby-scroll { padding: 5px; scrollbar-gutter: stable; scrollbar-width: thin; scrollbar-color: var(--retro-border) transparent; }
.lobby-tab-content h2, .lobby-settings h2 { margin: 0 0 7px; font-size: clamp(14px, 1.6vw, 21px); }
.lobby-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, var(--lobby-card-min)), 1fr)); gap: var(--lobby-card-gap); }
.lobby-footer {
  min-height: 41px;
  justify-content: space-between;
  padding: 5px 5px 0;
  border-top: 1px solid var(--lobby-border);
  color: var(--lobby-muted);
}
.lobby-footer > :first-child, .lobby-help { flex: 1; }
.lobby-pagination { justify-content: center; }
.lobby-pagination span { min-width: 45px; text-align: center; font-size: .86em; font-variant-numeric: tabular-nums; }
.lobby-help { text-align: right; white-space: nowrap; }
.lobby-empty {
  box-sizing: border-box;
  display: grid;
  place-items: center;
  min-height: min(41dvh, 320px);
  padding: 24px 16px;
  border: 1px dashed var(--retro-border);
  border-radius: 12px;
  background: var(--retro-well);
  color: var(--lobby-muted);
  text-align: center;
}
.lobby-empty-content p { margin: 0; }
.lobby-empty-content h2 {
  margin: 0 0 8px;
  color: var(--retro-ink);
  font-size: clamp(19px, 2.5vw, 27px);
  line-height: 1.25;
}
.game-lobby .browse-games { min-height: 40px; margin-top: 16px; background: var(--lobby-accent); color: white; font-weight: 650; }
.browse-games:hover { filter: brightness(1.08); }
.game-lobby > .lobby-settings { max-width: var(--settings-page-width); }
.lobby-settings { padding: 4px 5px 20px; scrollbar-width: thin; }
.settings-layout {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  grid-template-areas:
    "preferences platforms"
    "management platforms"
    "app app";
  gap: clamp(14px, 2.4dvh, 28px) clamp(16px, 2vw, 32px);
}
.download-shortcut { display: inline-flex; align-items: center; gap: 4px; font-variant-numeric: tabular-nums; }
.settings-management { grid-area: management; }
.settings-preferences { grid-area: preferences; }
.settings-platforms { grid-area: platforms; }
.settings-app {
  grid-area: app;
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 12px;
  padding: clamp(12px, 2vh, 22px) clamp(12px, 1.6vw, 20px);
  background: var(--retro-key);
}
.settings-group { display: flex; flex-direction: column; min-width: 0; }
.settings-group .settings-surface { flex: 1; display: flex; flex-direction: column; }
.settings-platforms .settings-link { flex: 1; }
.settings-platforms .settings-link-label { font-size: 1.04em; }
.settings-platforms .settings-detail { font-variant-numeric: tabular-nums; }
.lobby-settings { font-size: clamp(15px, 1.16vw, 20px); }
.settings-group h2::before {
  content: "";
  display: inline-block;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  margin: 0 9px 3px 0;
  background: var(--lobby-accent);
}
.settings-group h2 {
  margin: 0 0 9px 5px;
  color: var(--lobby-muted);
  font-size: .94em;
  font-weight: 650;
}
.settings-surface {
  border: 1px solid var(--retro-border);
  border-radius: 14px;
  background: var(--retro-panel);
  box-shadow: 0 8px 22px #0d0b112b;
}
.settings-row {
  box-sizing: border-box;
  display: flex;
  align-items: center;
  justify-content: space-between;
  min-height: clamp(54px, calc((100dvh - 290px) / 6), 96px);
  gap: 12px;
  padding: 8px clamp(12px, 1.6vw, 20px);
}
.settings-row + .settings-row { border-top: 1px solid var(--retro-rule); }
.settings-group :deep(.remote-select) {
  flex: 0 1 clamp(174px, 16vw, 264px);
  min-height: 39px;
  border-color: var(--retro-border);
  border-radius: 8px;
  background: var(--retro-paper);
  color: inherit;
  font: inherit;
}
.settings-group :deep(.remote-select:hover),
.settings-group :deep(.remote-select[aria-expanded="true"]) {
  border-color: #8f795d;
  background: var(--retro-hover);
}
.settings-link {
  justify-content: flex-start;
  width: 100%;
  border: 0;
  border-radius: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.settings-link:first-child { border-radius: 13px 13px 0 0; }
.settings-link:last-child { border-radius: 0 0 13px 13px; }
.settings-link:only-child { border-radius: 13px; }
.settings-link:hover, .settings-link:focus-visible { background: var(--retro-hover); }
.settings-link-label { flex: 1; min-width: 0; font-weight: 650; }
.settings-detail { color: var(--lobby-muted); font-size: .82em; white-space: nowrap; }
.settings-chevron {
  flex: none;
  width: 7px;
  height: 7px;
  border-right: 2px solid var(--retro-muted);
  border-top: 2px solid var(--retro-muted);
  transform: translateX(-2px) rotate(45deg);
}
.platform-link[data-platform="nes"] { --platform-color: #ef91a0; }
.platform-link[data-platform="arcade"] { --platform-color: #f5c77f; }
.platform-link[data-platform="gba"] { --platform-color: #91d7bb; }
.platform-link[data-platform="sfc"] { --platform-color: #bbacf5; }
.platform-link[data-platform="psp"] { --platform-color: #8dc8ed; }
.platform-link[data-platform="ps1"] { --platform-color: #d5a3e7; }
.platform-marker {
  flex: none;
  width: 4px;
  height: 19px;
  border-radius: 4px;
  background: var(--platform-color);
}
.about-brand { display: flex; align-items: center; gap: 12px; }
.about-brand img { width: clamp(38px, 3vw, 52px); height: auto; }
.about-brand h2 { margin: 0 0 3px; font-size: 1em; }
.about-actions { display: flex; flex-wrap: wrap; gap: 10px; }
.game-lobby .about-actions button { min-height: 42px; padding-inline: 15px; }
.game-lobby .about-actions .about-check {
  border-color: #e3b56c;
  background: var(--lobby-accent);
  color: white;
  font-weight: 650;
}
.game-lobby .about-actions .about-check:hover:not([aria-disabled="true"]) {
  border-color: #f5c77f;
  background: var(--retro-danger);
}
.about-check:focus { --player-focus-shadow: inset 0 0 0 2px #50371d; }
.about-actions button[aria-disabled="true"] { opacity: .65; cursor: wait; }
.about-status { flex-basis: 100%; margin: 0; font-size: .88em; color: var(--lobby-muted); overflow-wrap: anywhere; }
:global(.lobby-settings-options.rs-popup) {
  --player-focus-shadow: inset 0 0 0 2px #ad1621;
  border-color: #b39c81;
  border-radius: 10px;
  background: #fff6e6;
}
:global(.lobby-settings-options .rs-option) { min-height: 36px; color: #30241b; }
:global(.lobby-settings-options .rs-option[data-selected="true"]) { color: #a11120; }
:global(.lobby-settings-options .rs-option[data-selected="true"]:not(:focus)) { box-shadow: none !important; }
:global(.lobby-settings-options .rs-option:is(:hover, :focus)) { background: #ffdfb6; }
@media (max-width: 550px) {
  .lobby-logo { display:none; }
  .game-lobby .lobby-header h1 { font-size:16px; }
  .game-lobby .lobby-header .lobby-header-actions button { padding-inline:6px; }
}
@media (min-width: 741px) and (max-height: 580px) {
  .settings-layout { row-gap: 10px; }
  .settings-row { padding-block: 4px; min-height: 44px; }
  .settings-group :deep(.remote-select) { min-height: 34px; }
  .settings-group h2 { margin-bottom: 5px; }
  .settings-app { padding-block: 8px; }
  .lobby-settings { padding-bottom: 8px; }
}
@media (max-width: 740px) {
  .lobby-settings { font-size: 14px; }
  .settings-group :deep(.remote-select) { flex-basis: min(64%, 190px); }
  .settings-layout {
    grid-template-columns: minmax(0, 1fr);
    grid-template-areas: "preferences" "management" "platforms" "app";
  }
  .settings-row { min-height: 53px; gap: 6px; }
  .settings-platforms .settings-surface { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .settings-platforms .platform-link {
    display: grid;
    grid-template-columns: 4px 1fr 10px;
    grid-template-rows: auto;
    gap: 1px 8px;
    align-content: center;
    border-radius: 0;
    min-height: 56px;
  }
  .platform-link .platform-marker { grid-area: 1 / 1 / 3; }
  .platform-link .settings-chevron { grid-area: 1 / 3 / 3; }
  .platform-link .settings-detail { grid-column: 2; }
  .settings-platforms .platform-link:nth-child(2) { border-top: 0; }
  .settings-platforms .platform-link:nth-child(even) { border-left: 1px solid var(--retro-rule); }
  .settings-app .about-actions { flex: 1 1 auto; justify-content: flex-end; }
  .settings-app .about-brand { flex: 1 0 auto; }
  .settings-app .about-brand img { width: 34px; }
  .settings-app .about-actions button { padding-inline: 9px; }
  .settings-app { gap: 8px; }
  .settings-app .about-actions button { flex: 1 0 auto; }
  .settings-platforms .settings-surface { overflow: hidden; }
  .settings-group .settings-row { padding-block: 6px; }
}
@media (max-width: 600px) {
  .game-lobby { font-size: 13px; gap: 8px; }
  .lobby-header { gap: 7px; }
  .lobby-header-actions { gap: 5px; }
  .game-lobby .lobby-header button { padding-inline: 9px; }
  .lobby-platforms { gap: 2px; padding: 4px; }
  .lobby-platforms button { padding-inline: clamp(6px, 1.75vw, 12px); }
  .lobby-footer { flex-wrap: wrap; }
  .lobby-footer > :first-child { flex: 0 1 auto; }
  .lobby-help { display: none; }
}
@media (max-width: 550px) {
  .search-layout { grid-template-columns: minmax(0, 1fr); grid-template-rows: auto minmax(0, 1fr); gap: 8px; }
  .game-lobby:not([data-density="compact"]) .search-layout { --lobby-card-min: min(43vw, 190px); --lobby-card-title-lines: 2; }
  .game-lobby[data-density="large"] .lobby-grid,
  .game-lobby[data-density="extra-large"] .lobby-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .game-lobby[data-density="large"] { --lobby-card-preview-ratio: 3 / 2; }
  .game-lobby[data-density="extra-large"] { --lobby-card-preview-ratio: 4 / 3; }
}
@media (max-height: 450px) {
  .game-lobby { gap: 6px; }
  .lobby-header { min-height: 34px; }
  .lobby-header h1 { font-size: clamp(19px, 3vw, 25px); }
  .lobby-logo { width: 33px; }
  .lobby-platforms { padding-block: 4px; }
  .lobby-platforms button { min-height: 31px; }
  .lobby-footer { min-height: 34px; padding-top: 3px; }
}
</style>

<style scoped src="./cartridgeConsole.css"></style>
