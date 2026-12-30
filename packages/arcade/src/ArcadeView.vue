<script setup lang="ts">
import TouchOptions from '../../player-ui/TouchOptions.vue'
import { finishTextEditing } from '../../player-ui/remoteNavigation'
import { useSettingsTab, settingsTabs as tabs } from '../../player-ui/useSettingsTab'
import PlayerSaveList from '../../player-ui/PlayerSaveList.vue'
import type { SaveListItem } from '../../player-ui/saveList'
import PauseMenu from '../../player-ui/PauseMenu.vue'
import LibraryLoading from '../../player-ui/LibraryLoading.vue'
import PlayerEntryError from '../../player-ui/PlayerEntryError.vue'
import { useLibraryOperation } from '../../player-ui/useLibraryOperation'
import { usePlaySession } from '../../player-ui/usePlayHistory'
import type { PlayerEntry } from '../../player-ui/playerEntry'
import { useAutoSave } from '../../player-ui/useAutoSave'
import { nextSaveLabel, type SaveKind } from '../../shared/saveSlots'
import { canSaveGamePreview, putGamePreview } from '../../console/src/store'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import fbaLicense from './assets/cores/FBA-LICENSE.txt?raw'
import fbneoLicense from './assets/cores/FBNEO-LICENSE.txt?raw'
import retroarchLicense from './assets/cores/RETROARCH-COPYING.txt?raw'
import SModal from '@qingfeng346/ui-kit/components/SModal.vue'
import SButton from '@qingfeng346/ui-kit/components/button/SButton.vue'
import SHint from '@qingfeng346/ui-kit/components/SHint.vue'
import SSwitch from '@qingfeng346/ui-kit/components/SSwitch.vue'
import TouchControls from './components/TouchControls.vue'
import RemoteSelect from '../../player-ui/RemoteSelect.vue'
import { findCachedCatalogGame, findCatalogGame } from './store/catalog'
import { createArcadeRunner, type ArcadeRunnerApi } from './emulator/runner'
import { ACTIONS, bindKey, defaultKeymap, keyLabel, settings, type Action, type TouchLayout } from './emulator/settings'
import { arcadeWasmSaveBuild } from '../../shared/saveBuilds'
import { bundleKey, getSnapshot, listArchiveSummaries, listSnapshots, putSnapshot, createSnapshot, renameSnapshot, saveKindOf, snapshotBundleKey, removeSnapshot, type Archive, type Snapshot } from './store/library'
import { prepareCatalogGame, type DependencyProgress } from './store/dependencies'
import { useArcadeInput } from './composables/useArcadeInput'
import { useFullscreen } from './composables/useFullscreen'
import { navEnabled, useRemoteNav } from './composables/useRemoteNav'
import '../../player-ui/player.css'
import KeyboardHelp from '../../player-ui/KeyboardHelp.vue'
import PlayerSettingsFrame from '../../player-ui/PlayerSettingsFrame.vue'
import '../../player-ui/library.css'

const props=defineProps<{onLeave:()=>void|Promise<void>;entry?:PlayerEntry}>()
const canvas=ref<HTMLCanvasElement|null>(null)
const display=ref<HTMLElement|null>(null)
const root=ref<HTMLElement|null>(null)
const fullscreenRoot=computed(()=>root.value?.ownerDocument.documentElement??null)
const fullscreen=useFullscreen(fullscreenRoot)
const runner=shallowRef<ArcadeRunnerApi|null>(null)
const menuOpen=ref(props.entry?.kind==='settings'),busy=ref(false),leaving=ref(false)
const playbackFailed=ref(false)
const {operation,cancelling,cancelOperation,runOperation}=useLibraryOperation()
const layoutEditing=ref(false)
const touchLayoutDraft=ref<TouchLayout>()
const tab=useSettingsTab('arcade')
const pauseOpen=ref(false)
const savesOpen=ref(false)
const savePanel=ref<InstanceType<typeof PlayerSaveList>|null>(null)
const pauseMenu=ref<InstanceType<typeof PauseMenu>|null>(null)
function resumeGame(){if(!busy.value&&!leaving.value&&!pauseMenu.value?.cancelRestart())pauseOpen.value=false}
function restartGame() {
  const active = runner.value
  if (!active?.loaded) return
  return task(async () => {
    await active.reset()
    pauseOpen.value = false
  })
}
function showSettings(){menuOpen.value=true;pauseOpen.value=false}
function openMenu(){if(loaded.value)pauseOpen.value=true;else menuOpen.value=true}
watch(fullscreen.isFullscreen,(value,previous)=>{if(previous&&!value&&loaded.value&&!menuOpen.value)openMenu()})
function editTouchLayout(){touchLayoutDraft.value=JSON.parse(JSON.stringify(settings.touchLayout));layoutEditing.value=true;menuOpen.value=false}
function finishTouchLayout(){tab.value='keys';menuOpen.value=true;layoutEditing.value=false;touchLayoutDraft.value=undefined}
function saveTouchLayout(){if(touchLayoutDraft.value)settings.touchLayout=touchLayoutDraft.value;finishTouchLayout()}
function resetTouchLayout(){if(touchLayoutDraft.value)touchLayoutDraft.value[window.matchMedia('(orientation: portrait)').matches?'portrait':'landscape']={}}
function closeMenu(){
  if(busy.value||leaving.value)return
  if(playbackFailed.value)void leave()
  else menuOpen.value=false
}
const archives=ref<Omit<Archive, 'file'>[]>([]),snapshots=ref<Snapshot[]>([])
const currentGameName=computed(()=>current.value?(current.value.displayName||current.value.name.replace(/\.zip$/i,'')):'')
const snapshotGameName=(snapshot:Snapshot)=>archives.value.find(game=>game.hash.toLowerCase()===snapshot.gameHash.toLowerCase())?.displayName||snapshot.gameName.replace(/\.zip$/i,'')
const snapshotName=(snapshot:Snapshot)=>snapshot.label?.trim()||snapshotGameName(snapshot)
const current=shallowRef<Archive|null>(null)
const coreBuild=(gameHash=current.value?.hash)=>runner.value?.coreBuild??arcadeWasmSaveBuild(gameHash)
const currentBundle=(game:Archive, dependencies:Archive[])=>bundleKey(game,dependencies,coreBuild(game.hash))
const currentDependencies=shallowRef<Archive[]>([])
const loaded=computed(()=>!!current.value&&!!runner.value?.loaded)
const enabled=computed(()=>loaded.value&&!playbackFailed.value&&!menuOpen.value&&!pauseOpen.value&&!savesOpen.value&&!layoutEditing.value&&!busy.value&&!leaving.value)
const flushPlayHistory = usePlaySession('arcade',computed(()=>loaded.value?current.value!.hash:null),enabled)
const input=useArcadeInput(runner,enabled)
const player=ref(0)
const capturing=ref<Action|null>(null)
const error=ref(''),message=ref('')
const progress=ref<DependencyProgress|null>(null)
const retryAction=shallowRef<(()=>Promise<void>)|null>(null)
const downloads=new AbortController()
const progressText=computed(()=>progress.value?`正在下载 ${progress.value.name} · ${Math.floor(progress.value.received/progress.value.total*100)}%`:'正在处理，请稍候…')
let messageTimer: ReturnType<typeof setTimeout>|undefined
function notify(text:string){message.value=text;clearTimeout(messageTimer);messageTimer=setTimeout(()=>{message.value=''},2200)}
async function task(action:()=>Promise<void>){
  if(busy.value||leaving.value)return
  busy.value=true;error.value=''
  if(retryAction.value!==action)retryAction.value=null
  try{await action();retryAction.value=null}catch(err){if(!downloads.signal.aborted){error.value=err instanceof Error?err.message:String(err);retryAction.value=action;menuOpen.value=true;pauseOpen.value=false}}
  finally{busy.value=false;progress.value=null}
}
async function refresh(){[archives.value,snapshots.value]=await Promise.all([listArchiveSummaries(),listSnapshots()])}
function checkSnapshot(snapshot: Snapshot, game: Archive, dependencies: Archive[]) {
  if (snapshot.coreBuild !== coreBuild(game.hash)) throw new Error('此存档不属于当前街机核心版本，原存档已保留')
  if (snapshotBundleKey(snapshot) !== currentBundle(game, dependencies)) {
    throw new Error('存档所需的依赖版本与当前游戏不一致')
  }
}
async function applySnapshot(snapshot: Snapshot, game: Archive, dependencies: Archive[], signal?: AbortSignal) {
  signal?.throwIfAborted()
  checkSnapshot(snapshot, game, dependencies)
  const active = runner.value!
  active.pause()
  await active.restore(snapshot.state, signal)
}
async function loadPreparedGame(game:Archive,dependencies:Archive[],snapshot?:Snapshot,signal=downloads.signal){
  signal.throwIfAborted()
  if(snapshot)checkSnapshot(snapshot,game,dependencies)
  progress.value=null
  await refresh()
  signal.throwIfAborted()
  current.value=null;playbackFailed.value=false;input.releaseAll()
  let stopping:Promise<void>|undefined
  const cancel=()=>{
    stopping=Promise.resolve(runner.value?.dispose())
    void stopping.catch(()=>{}) // Await cleanup below, including native backends.
  }
  signal.addEventListener('abort',cancel,{once:true})
  try{
    await runner.value!.load(game,dependencies)
    signal.throwIfAborted()
    if(snapshot){
      // A loaded ROM does not guarantee that the driver has run its startup frame.
      await runner.value!.waitForFirstFrame(signal)
      await applySnapshot(snapshot, game, dependencies, signal)
    }
    signal.throwIfAborted()
    await nextTick();measure()
    signal.throwIfAborted()
  }catch(error){
    if(!signal.aborted)await Promise.resolve(runner.value?.dispose()).catch(()=>{})
    throw error
  }finally{
    signal.removeEventListener('abort',cancel)
    await stopping
  }
  signal.throwIfAborted()
  current.value=game;currentDependencies.value=dependencies
  void nextTick(measure)
}
async function libraryTask(signal:AbortSignal,action:()=>Promise<void>){
  if(busy.value||leaving.value)return
  signal.throwIfAborted()
  busy.value=true;error.value='';retryAction.value=null
  try{await action()}
  catch(error){await refresh();throw error}
  finally{busy.value=false;progress.value=null}
}
async function launchGame(entry: Extract<PlayerEntry, { kind: 'play' }>) {
  try {
    const completed = await runOperation(entry.name, 'play', signal => libraryTask(signal, async () => {
      const key = entry.key.toLowerCase()
      const snapshot = entry.saveKey ? await getSnapshot(entry.saveKey) : undefined
      if (entry.saveKey && (!snapshot || snapshot.gameHash !== key)) throw new Error('找不到此游戏的指定存档')
      if (snapshot && snapshot.coreBuild !== coreBuild(key)) throw new Error('此存档属于其他内核版本，已保留原存档')
      const match = await findCachedCatalogGame(key) ?? await findCatalogGame(key, signal)
      signal.throwIfAborted()
      if (!match) throw new Error('找不到游戏目录和依赖，请回大厅刷新后重试')
      const { game, dependencies } = await prepareCatalogGame(match.game, match.catalog, {
        signal,
        onProgress: value => { progress.value = value },
      })
      await loadPreparedGame(game, dependencies, snapshot, signal)
    }))
    if (!completed) await leave()
  } catch (reason) {
    error.value = reason instanceof Error ? reason.message : String(reason)
  }
}
async function newSave(){await save('normal')}
async function setGameCover() {
  const game = current.value, active = runner.value
  if (!game || !active?.loaded || busy.value || leaving.value) return
  busy.value = true
  message.value = ''
  try {
    await putGamePreview('arcade', game.hash, await active.capturePreview())
    notify('游戏封面已更新')
  } catch (error) {
    notify(error instanceof Error ? error.message : '无法保存游戏封面')
  } finally { busy.value = false }
}
async function save(kind:SaveKind='quick'){
  const game=current.value
  if(!game||!runner.value?.loaded)throw new Error('请先启动游戏')
  const dependencies=currentDependencies.value
  let preview: Blob | undefined
  const state=await runner.value.save(image => { preview = image })
  const snapshot:Snapshot={key:currentBundle(game,dependencies),kind,gameName:currentGameName.value,gameHash:game.hash,dependencies:dependencies.map(d=>({name:d.name,hash:d.hash})),coreBuild:coreBuild(),state,preview,savedAt:Date.now()}
  if(kind==='normal'){
    const label=nextSaveLabel(snapshots.value.filter(item=>item.gameHash===game.hash&&item.coreBuild===coreBuild()))
    await createSnapshot(snapshot,label)
  }else await putSnapshot(snapshot)
  if (kind === 'auto') return
  snapshots.value=await listSnapshots()
  notify(kind==='normal'?'已新建存档':'已快速存档')
}
async function restore(snapshot:Snapshot){
  if(!current.value)throw new Error('请先启动游戏')
  await applySnapshot(snapshot,current.value,currentDependencies.value)
  menuOpen.value=false;notify('已读取存档')
}
async function quickRestore(){
  if(!current.value)throw new Error('请先启动游戏')
  const snapshot=(await listSnapshots()).find(snapshot=>saveKindOf(snapshot)==='quick'&&snapshot.gameHash===current.value!.hash&&snapshot.coreBuild===coreBuild())
  if(!snapshot)throw new Error('当前游戏还没有快速存档')
  await restore(snapshot)
}
async function loadSaves(): Promise<SaveListItem[]> {
  const key = current.value?.hash
  if (!key) return []
  snapshots.value = await listSnapshots()
  return snapshots.value.filter(snapshot => snapshot.gameHash === key).map(snapshot => ({
    ...snapshot,
    label: snapshot.label?.trim() || (saveKindOf(snapshot) === 'quick' ? '快速存档' : snapshotName(snapshot)),
    kind: saveKindOf(snapshot),
    compatible: snapshot.coreBuild === coreBuild(),
    rename: label => renameSnapshot(snapshot.key, label),
    remove: () => removeSnapshot(snapshot.key),
    restore: async () => {
      await restore(snapshot)
      savesOpen.value = false
      resumeGame()
    },
  }))
}
async function stop(){layoutEditing.value=false;touchLayoutDraft.value=undefined;input.releaseAll();current.value=null;currentDependencies.value=[];playbackFailed.value=false;menuOpen.value=false;pauseOpen.value=false;await runner.value?.dispose();await fullscreen.exit()}
const saveOnExit = useAutoSave(enabled, async () => {
  if (!current.value || playbackFailed.value) return
  busy.value = true
  try { await save('auto') }
  finally { busy.value = false }
}, notify)
async function leave(){
  if(busy.value||leaving.value)return
  leaving.value=true
  if (!await saveOnExit()) { leaving.value = false; return }
  try{await stop();await flushPlayHistory();await props.onLeave()}catch(err){error.value=String(err)}finally{leaving.value=false}
}
function nativeBack(): 'handled'{
  if(operation.value){cancelOperation();return 'handled'}
  if(savesOpen.value){savePanel.value?.back();return 'handled'}
  if(busy.value||leaving.value)return 'handled'
  const filter=document.querySelector<HTMLElement>('.rs-backdrop')
  if(filter){filter.click();return 'handled'}
  if(layoutEditing.value)finishTouchLayout()
  else if(menuOpen.value)closeMenu()
  else if(pauseOpen.value)resumeGame()
  else if(loaded.value)openMenu()
  else void leave()
  return 'handled'
}
function shellKey(event:KeyboardEvent){
  if (event.code === 'Escape' && navEnabled.value && finishTextEditing()) {
    event.preventDefault()
    event.stopImmediatePropagation()
    return
  }
  if(event.code==='Escape'&&event.target instanceof Element&&event.target.closest('.rs-popup'))return
  const saveKey=!event.shiftKey&&!event.altKey&&!event.metaKey&&((event.ctrlKey&&event.code==='KeyS')||(!event.ctrlKey&&event.code==='F8'))
  const loadKey=!event.ctrlKey&&!event.shiftKey&&!event.altKey&&!event.metaKey&&event.code==='F9'
  if(event.code==='Escape'||event.code==='F11'||saveKey||loadKey){
    event.preventDefault();event.stopImmediatePropagation()
    if(event.repeat)return
    if(event.code==='Escape'){capturing.value=null;nativeBack();return}
    if(busy.value||leaving.value)return
    if(event.code==='F11'){void fullscreen.toggle();return}
    if(!menuOpen.value&&!pauseOpen.value&&!savesOpen.value&&!layoutEditing.value)void task(loadKey?quickRestore:save)
    return
  }
  if(capturing.value&&menuOpen.value){
    event.preventDefault();event.stopImmediatePropagation()
    if(!event.repeat&&!event.ctrlKey&&!event.altKey&&!event.metaKey){bindKey(player.value,capturing.value,event.code);capturing.value=null}
  }
}
// The shell owns these keys before menu navigation or the game sees them.
if(typeof window!=='undefined')window.addEventListener('keydown',shellKey,true)
const panel=ref<HTMLElement|null>(null)
const settingsFrame=ref<InstanceType<typeof PlayerSettingsFrame>|null>(null)
useRemoteNav({container:computed(()=>settingsFrame.value?.pageRoot??panel.value),active:computed(()=>navEnabled.value&&menuOpen.value&&!capturing.value),onBack:closeMenu,autoFocus:true,priority:10})
useRemoteNav({container:computed(()=>pauseMenu.value?.panel??null),active:computed(()=>navEnabled.value&&pauseOpen.value&&!savesOpen.value&&!busy.value&&!leaving.value),onBack:resumeGame,autoFocus:true,priority:10})
watch([menuOpen,pauseOpen,savesOpen,layoutEditing,busy,current,playbackFailed],()=>{
  if(!current.value||menuOpen.value||pauseOpen.value||savesOpen.value||layoutEditing.value||busy.value||playbackFailed.value)runner.value?.pause()
  else runner.value?.resume()
},{flush:'sync'})
watch(()=>settings.muted,value=>runner.value?.setMuted(value))
watch([menuOpen,tab,player],()=>{capturing.value=null})
watch(menuOpen, open => {
  if (!open && !loaded.value && !layoutEditing.value && !leaving.value) void leave()
})

const frameSize=ref({width:'100%',height:'100%'})
function measure(){
  const container=display.value
  if(!container)return
  const nativeAspect=runner.value?.aspectRatio??4/3
  const aspect=settings.aspect==='auto'?nativeAspect:settings.aspect==='4:3'?4/3:3/4
  let width=container.clientWidth,height=width/aspect
  if(height>container.clientHeight){height=container.clientHeight;width=height*aspect}
  frameSize.value={width:`${Math.floor(width)}px`,height:`${Math.floor(height)}px`}
  requestAnimationFrame(()=>runner.value?.syncDisplay?.(settings.smoothing))
  // The core observes the canvas CSS size and manages its backing buffer in
  // device pixels. Resizing it in CSS pixels here clips rendering on Retina.
}
watch(()=>settings.aspect,()=>nextTick(measure))
watch(()=>settings.smoothing,()=>runner.value?.syncDisplay?.(settings.smoothing))
const touchVisible=computed(()=>layoutEditing.value||settings.touch!=='never')
let resize:ResizeObserver|null=null
const blurCanvas=()=>canvas.value?.blur()
function pageHide(){downloads.abort();input.releaseAll();void Promise.resolve(runner.value?.dispose()).catch(err=>console.warn('[Arcade] 退出核心失败',err))}
onMounted(()=>{
  runner.value=createArcadeRunner(canvas.value!)
  runner.value.onError=(err,reason)=>{
    if(playbackFailed.value)return
    playbackFailed.value=loaded.value&&reason!=='native-pause'
    error.value=err.message
    if(loaded.value)menuOpen.value=true
  }
  runner.value.setMuted(settings.muted)
  canvas.value!.addEventListener('focus',blurCanvas)
  resize=new ResizeObserver(measure);resize.observe(display.value!)
  window.addEventListener('pagehide',pageHide)
  ;(window as Window&{__handleAndroidBack?:()=>string}).__handleAndroidBack=nativeBack
  measure()
  const entry=props.entry
  if(entry?.kind==='play')void launchGame(entry)
  else if(!entry)void leave()
})
onBeforeUnmount(()=>{
  downloads.abort()
  clearTimeout(messageTimer);resize?.disconnect()
  window.removeEventListener('keydown',shellKey,true);window.removeEventListener('pagehide',pageHide)
  canvas.value?.removeEventListener('focus',blurCanvas)
  delete (window as Window&{__handleAndroidBack?:()=>string}).__handleAndroidBack
  void Promise.resolve(runner.value?.dispose()).catch(err=>console.warn('[Arcade] 退出核心失败',err))
})
const PAD_LABELS:Record<number,string>={0:'A / ×',1:'B / ○',2:'X / □',3:'Y / △',4:'LB / L1',5:'RB / R1',8:'Select / Back',9:'Start',12:'↑',13:'↓',14:'←',15:'→'}
</script>

<template>
  <div ref="root" class="arcade-app" :class="{'is-pseudo-fullscreen':fullscreen.isFullscreen.value&&fullscreen.usePseudo.value,'game-playing':loaded||layoutEditing}">
    <LibraryLoading v-if="operation" :name="operation.name" :action="operation.action"
      :message="progress ? '正在下载并校验游戏…' : undefined" :progress="progress ? { ...progress, label: progress.name } : null"
      :cancelling="cancelling" @cancel="cancelOperation" />
    <PlayerEntryError v-if="error && !menuOpen && !savesOpen && !loaded && !operation && !layoutEditing" :message="error" @back="leave" />
    <main class="arcade-stage player-stage" :class="{'player-preparing':!loaded&&!layoutEditing,'has-touch':touchVisible,'always-controls':settings.touch==='always'||layoutEditing}">
      <div v-if="layoutEditing" class="layout-edit-tools" data-layout-toolbar>
        <div class="layout-edit-header">
          <span>拖动调整位置 · 保存后生效</span>
          <SButton @click="resetTouchLayout">重置当前方向</SButton>
          <SButton @click="finishTouchLayout">返回</SButton>
          <SButton class="layout-done" @click="saveTouchLayout">保存</SButton>
        </div>
      </div>
      <div ref="display" class="arcade-display">
        <div class="arcade-frame" :style="frameSize"><canvas ref="canvas" :style="{imageRendering:settings.smoothing?'auto':'pixelated'}" tabindex="-1" /></div>
      </div>
      <TouchControls v-if="touchVisible" class="arcade-touch" :class="{'touch-always':settings.touch==='always'||layoutEditing}" :disabled="!enabled" :editing="layoutEditing" :layout="touchLayoutDraft" @menu="openMenu" @save="task(save)" @press="(action,source)=>input.press(0,action,source)" @release="(action,source)=>input.release(0,action,source)" />
    </main>
    <PlayerSaveList v-if="savesOpen" ref="savePanel" :game-name="currentGameName" :load="loadSaves" :create="loaded ? newSave : undefined" @close="savesOpen = false" />
    <SModal v-if="!savesOpen" v-model:show="pauseOpen" class="player-pause-modal" :title="currentGameName || '游戏已暂停'" subtitle="游戏已暂停" width="400px" :closable="false" :mask-closable="!busy && !leaving" :close-on-esc="false">
      <PauseMenu ref="pauseMenu" :open="pauseOpen" :busy="busy || leaving" :message="message" @resume="resumeGame" @save="task(newSave)" @load="savesOpen = true" :cover="canSaveGamePreview()" @cover="setGameCover" @settings="showSettings()" @restart="restartGame" @exit="leave" />
    </SModal>
    <button v-if="loaded && !layoutEditing" class="play-menu-button" @click="openMenu">暂停 · Esc / 返回</button>
    <div v-if="message" class="arcade-toast" role="status">{{message}}</div>

    <PlayerSettingsFrame ref="settingsFrame" :modal="SModal" :show="menuOpen" :page="entry?.kind === 'settings' && !loaded"
      title="街机设置" class="arcade-modal" :closable="!busy && !leaving" @close="closeMenu">
      <div ref="panel" class="arcade-menu player-settings">
        <nav class="arcade-tabs player-settings-tabs" data-nav-row role="tablist" aria-label="街机设置分类"><SButton v-for="item in tabs" :key="item.id" :id="`arcade-tab-${item.id}`" class="arcade-tab" :class="{active:tab===item.id}" role="tab" :aria-selected="tab===item.id" :aria-controls="`arcade-panel-${item.id}`" :disabled="busy||leaving" @click="tab=item.id">{{item.label}}</SButton></nav>
        <div v-if="error||busy" class="player-settings-notices">
          <div v-if="error || retryAction" class="arcade-error">
            <span v-if="error" role="alert">{{error}}</span>
            <SButton v-if="retryAction" :aria-disabled="busy || leaving" @click="task(retryAction!)">{{ busy ? '正在重试…' : '重试' }}</SButton>
            <SButton v-if="playbackFailed" :disabled="busy || leaving" @click="task(stop)">返回游戏库</SButton>
          </div>
          <p v-if="busy" class="arcade-progress" role="status">{{progressText}}</p>
        </div>
        <fieldset :id="`arcade-panel-${tab}`" class="arcade-content player-settings-body" data-nav-row :key="tab" :disabled="busy||leaving" role="tabpanel" :aria-labelledby="`arcade-tab-${tab}`">
          <section v-if="tab==='keys'" class="keys-page">
            <div class="settings-card touch-layout-card">
              <label class="row">触屏手柄<RemoteSelect v-model="settings.touch" popup-class="player-settings-options" :options="[{value:'auto',label:'自动'},{value:'always',label:'显示'},{value:'never',label:'隐藏'}]" /></label>
              <div class="touch-layout-setting"><span>触屏按键布局</span><SButton @click="editTouchLayout">编辑布局</SButton></div>
              <SHint>可移动、缩放或隐藏按钮。横竖屏布局分别保存。</SHint>
              <TouchOptions :options="settings.touchOptions" />
            </div>
            <KeyboardHelp />
            <div class="settings-card key-bindings">
              <div class="player-switch"><SButton v-for="(_, i) in settings.players" :key="i" :aria-pressed="player === i" @click="player = i">玩家 {{ i + 1 }}</SButton></div>
              <SHint>六键为 Y / X / L、B / A / R 两排布局，投币后按开始。手柄按连接顺序分配给两位玩家，左摇杆与十字键均可控制方向；游戏按核心默认布局映射。</SHint>
              <div class="key-heading"><span>操作</span><span>键盘</span><span>手柄</span></div>
              <div v-for="action in ACTIONS" :key="action.id" class="arcade-key-row">
                <span>{{ action.label }}</span>
                <SButton :data-capturing="capturing === action.id" @click="capturing = action.id">{{ capturing === action.id ? '按下新按键…' : keyLabel(settings.players[player][action.id]) }}</SButton>
                <span>{{ PAD_LABELS[action.pad] }}</span>
              </div>
              <div class="settings-reset"><SButton @click="settings.players[player] = defaultKeymap(player)">恢复当前玩家默认按键</SButton></div>
            </div>
          </section>

          <div v-else class="general-page">
            <section class="settings-card">
              <h3>画面与声音</h3>
              <label class="row">画面平滑<SSwitch v-model:value="settings.smoothing" /></label>
              <label class="row">宽高比<RemoteSelect v-model="settings.aspect" popup-class="player-settings-options" :options="[{value:'auto',label:'跟随游戏方向'},{value:'4:3',label:'4:3 横屏'},{value:'3:4',label:'3:4 竖屏'}]" /></label>
              <label class="row">静音<SSwitch v-model:value="settings.muted" /></label>
            </section>
            <section class="settings-card">
              <h3>内核与许可</h3>
              <div class="row"><span>街机内核</span><span>FB Alpha 2012 / FinalBurn Neo</span></div>
              <details class="core-licenses"><summary tabindex="0">开源许可</summary><h4>FB Alpha 2012</h4><pre>{{fbaLicense}}</pre><h4>FinalBurn Neo</h4><pre>{{fbneoLicense}}</pre><h4>RetroArch</h4><pre>{{retroarchLicense}}</pre></details>
            </section>
          </div>
        </fieldset>
        <SHint v-if="tab==='keys'" class="player-settings-hint">点击「菜单」暂停游戏，可继续游戏或进入设置；点击「快存」快速存档。</SHint>
      </div>
    </PlayerSettingsFrame>
  </div>
</template>

<style>
:root{color-scheme:dark;font-family:system-ui,-apple-system,'Segoe UI',sans-serif;background:#1a1a1a;color:#e8e8e8}*{box-sizing:border-box}html,body,#app{height:100%;margin:0}body{overflow:hidden}button,select,input{font:inherit}button{cursor:pointer}button:disabled{cursor:default}button:focus-visible,input:focus-visible,select:focus-visible,summary:focus-visible{outline:3px solid #82b1ff;outline-offset:3px}
</style>

<style scoped>
.arcade-app{height:100dvh;display:flex;flex-direction:column;background:#1a1a1a}.is-pseudo-fullscreen{position:fixed;inset:0;z-index:2000}
.arcade-stage{display:flex;flex-direction:column;position:relative;flex:1;min-height:0}.arcade-display{flex:1;min-height:0;display:flex;align-items:center;justify-content:center;position:relative}.arcade-frame{background:#000;flex-shrink:0;overflow:hidden;border-radius:4px}.arcade-frame canvas{display:block;width:100%!important;height:100%!important;outline:none}
.arcade-touch{display:none}.arcade-touch.touch-always{display:block}.arcade-toast{position:fixed;z-index:3000;bottom:30px;left:50%;transform:translateX(-50%);padding:12px 20px;border-radius:10px;background:var(--retro-panel);color:var(--retro-ink);border:1px solid var(--retro-border);pointer-events:none}
.arcade-error{margin:0 12px 10px;padding:12px;background:var(--retro-paper);border:1px solid var(--retro-red);border-radius:6px;color:var(--retro-danger);line-height:1.6;font-size:13px;overflow-wrap:anywhere}.arcade-progress{padding:0 16px;color:var(--retro-muted);font-size:13px}
@media(pointer:coarse){.arcade-touch{display:block}}
@media(pointer:coarse) and (orientation:landscape){.arcade-touch{position:absolute}.arcade-frame{border-radius:0}}
@media(orientation:portrait){
  .arcade-stage{grid-template-columns:minmax(0,1fr)}
  .arcade-stage.always-controls{display:grid;grid-template-rows:repeat(2,minmax(0,1fr))}
  .arcade-touch.touch-always{display:grid}
}
@media(pointer:coarse) and (orientation:portrait){
  .arcade-stage.has-touch{display:grid;grid-template-rows:repeat(2,minmax(0,1fr))}
  .arcade-touch{display:grid}
}
</style>
