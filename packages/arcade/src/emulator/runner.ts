/// <reference path="../env.d.ts" />
import { Nostalgist } from 'nostalgist'
import { RetroArchStateLoader } from '../../../shared/retroArchState'
import { captureGameFrame, preserveGameFrame } from '../../../shared/gameFrame'
import { arcadeWasmSaveBuild, fbneoArcadeSaveBuild } from '../../../shared/saveBuilds'
import coreJs from '../assets/cores/fbalpha2012_libretro.js?url'
import coreWasm from '../assets/cores/fbalpha2012_libretro.wasm?url'
import fbneoJs from '../assets/cores/fbneo_libretro.js?url'
import fbneoWasm from '../assets/cores/fbneo_libretro.wasm?url'
import { ACTIONS, type Action } from './settings'
import type { Archive } from '../store/library'
type Instance = Awaited<ReturnType<typeof Nostalgist.prepare>>
export interface ArcadeRunnerApi {
  readonly loaded: boolean
  readonly aspectRatio: number
  readonly nativeInput?: boolean
  readonly coreBuild?: string
  onError?: (error: Error, reason?: 'native-pause') => void
  load(game: Archive, dependencies: Archive[]): Promise<void>
  waitForFirstFrame(signal: AbortSignal): Promise<void>
  press(player: number, action: Action): void
  release(player: number, action: Action): void
  pause(): void
  resume(): void
  reset(): void
  setMuted(value: boolean): void
  capturePreview(): Promise<Blob | undefined>
  save(onPreview?: (preview: Blob) => void): Promise<Blob>
  restore(state: Blob, signal?: AbortSignal): Promise<void>
  dispose(): void | Promise<void>
  syncDisplay?(smoothing: boolean): void
}
let factory: ((canvas: HTMLCanvasElement) => ArcadeRunnerApi) | undefined
export function registerArcadeRunnerFactory(value: (canvas: HTMLCanvasElement) => ArcadeRunnerApi) { factory = value }
export function createArcadeRunner(canvas: HTMLCanvasElement): ArcadeRunnerApi { return factory?.(canvas) ?? new ArcadeRunner(canvas) }
// These private virtual keys are separate from the application's real keymaps.
const virtualKeys=['i','k','j','l','q','w','e','a','s','d','z','x','t','g','f','h','u','o','p','v','b','n','m','c']
const inputConfig=Object.fromEntries([0,1].flatMap(player=>ACTIONS.map((action,i)=>[`input_player${player+1}_${action.id}`,virtualKeys[player*ACTIONS.length+i]])))
export class ArcadeRunner {
  private readonly stateLoader = new RetroArchStateLoader()
  private instance: Instance | null = null
  private readonly css: string
  private readonly removeProperty: (name:string)=>string
  private abort: AbortController | null = null
  private generation=0
  private muted=false
  private desiredMute=false
  private paused=false
  private rotation=0
  private geometryAspect=4/3
  constructor(private canvas: HTMLCanvasElement) {
    preserveGameFrame(canvas)
    this.css=canvas.style.cssText
    this.removeProperty=canvas.style.removeProperty.bind(canvas.style)
  }
  get loaded() { return this.instance!==null }
  get aspectRatio() { return this.rotation%2 ? 1/this.geometryAspect : this.geometryAspect }
  async load(game: Archive, dependencies: Archive[]): Promise<void> {
    this.dispose()
    const useFbneo = arcadeWasmSaveBuild(game.hash) === fbneoArcadeSaveBuild
    const core = useFbneo
      ? { name: 'fbneo', js: fbneoJs, wasm: fbneoWasm }
      : { name: 'fbalpha2012', js: coreJs, wasm: coreWasm }
    const generation=++this.generation
    const abort=new AbortController();this.abort=abort
    let diagnostic=''
    let failed=false
    let phase='加载模拟器资源'
    const emscriptenModule = {
      printErr:(message:string)=>{
        this.stateLoader.readLog(message)
        // The pinned RetroArch build reports core rotation/geometry here.
        const rotation=message.match(/SET_ROTATION:\s*"([0-3])"/)
        if(rotation)this.rotation=Number(rotation[1])
        const aspect=message.match(/SET_(?:GEOMETRY|SYSTEM_AV_INFO):.*?Aspect:\s*([0-9.]+)/)
        if(aspect&&Number(aspect[1])>0)this.geometryAspect=Number(aspect[1])
        if(/error|cannot load|not found|required/i.test(message))diagnostic=message
        if(/cannot load this game|failed to load content|content loading failed|failed initializing content/i.test(message))failed=true
        if(/error|warn/i.test(message))console.warn('[Arcade]',message)
      },
      onExit:(status:number)=>{if(status!==0)failed=true},
      quit:(status:number)=>{if(status!==0)failed=true},
    }
    try {
      const instance=await Nostalgist.prepare({
        element:this.canvas,core:core.name,signal:abort.signal,
        rom:[game,...dependencies].map(file=>({fileName:file.name,fileContent:file.file})),
        bios:dependencies.map(file=>({fileName:file.name,fileContent:file.file})),
        resolveCoreJs:()=>core.js,resolveCoreWasm:()=>core.wasm,
        respondToGlobalEvents:false,
        retroarchConfig:{...inputConfig,video_aspect_ratio_auto:true,video_scale_integer:false,log_verbosity:true,frontend_log_level:0,libretro_log_level:2},
        retroarchCoreConfig:useFbneo?undefined:{fbalpha2012_neogeo_mode:'MVS',fbalpha2012_aspect:'DAR'},
        emscriptenModule,
      })
      if(generation!==this.generation){instance.exit({removeCanvas:false});return}
      this.instance=instance
      // dispose() owns canvas preservation; Nostalgist's abort exit removes it.
      instance.getOptions().signal=undefined
      phase='启动街机核心'
      await instance.start()
      if(failed)throw new Error(diagnostic||'核心拒绝此游戏包')
      if(generation!==this.generation)return
      this.paused=false;this.muted=false;this.setMuted(this.desiredMute)
      // The view controls sizing. Emscripten may write fixed inline dimensions.
      this.canvas.style.removeProperty=this.removeProperty
      this.canvas.style.width='100%';this.canvas.style.height='100%'
    } catch(error) {
      if(generation!==this.generation)return
      this.dispose()
      const detail=error instanceof Error?error.message:String(error)
      console.error('[Arcade] 核心启动失败',diagnostic,error)
      const hint=failed?'请确认游戏包及其依赖与目录记录一致。':`${phase}失败。`
      throw new Error(`无法启动 ${game.name}。${hint}${detail?` (${detail.slice(0,180)})`:''}`)
    }
  }
  async waitForFirstFrame(signal: AbortSignal): Promise<void> {
    if (!this.instance) throw new Error('街机核心未启动')
    const module = this.instance.getEmscriptenModule() as { postMainLoop?: () => void }
    const previous = module.postMainLoop
    const deadline = AbortSignal.any([signal, AbortSignal.timeout(6000)])
    deadline.throwIfAborted()
    let onAbort = () => {}
    try {
      await new Promise<void>((resolve, reject) => {
        onAbort = () => reject(deadline.reason)
        deadline.addEventListener('abort', onAbort, { once: true })
        module.postMainLoop = () => { previous?.(); resolve() }
      })
    } catch (error) {
      signal.throwIfAborted()
      throw new Error('街机核心尚未开始运行，无法读取存档', { cause: error })
    } finally {
      deadline.removeEventListener('abort', onAbort)
      module.postMainLoop = previous
    }
  }
  press(player:number,action:Action){this.instance?.pressDown({button:action,player:player+1})}
  release(player:number,action:Action){this.instance?.pressUp({button:action,player:player+1})}
  pause(){if(this.instance){this.instance.pause();this.instance.getEmscripten().Module._cmd_pause();this.paused=true}}
  resume(){if(this.instance){this.instance.resume();this.instance.getEmscripten().Module._cmd_unpause();this.paused=false}}
  reset(){this.instance?.restart()}
  setMuted(value:boolean){
    this.desiredMute=value
    if(this.instance&&this.muted!==value){this.instance.sendCommand('MUTE');this.muted=value}
  }
  capturePreview() { return this.instance ? captureGameFrame(this.canvas) : Promise.resolve(undefined) }
  async save(onPreview?: (preview: Blob) => void): Promise<Blob> {
    if(!this.instance)throw new Error('请先启动游戏')
    const {state,thumbnail}=await this.instance.saveState()
    if(thumbnail?.size)onPreview?.(thumbnail)
    return state
  }
  async restore(state:Blob, signal?:AbortSignal){
    if(!this.instance)throw new Error('请先启动游戏')
    if(!state.size)throw new Error('存档为空，无法读取')
    const instance=this.instance
    try{
      await this.stateLoader.load(instance, state, signal)
    }finally{
      // Loading can change RetroArch's pause state without updating Nostalgist.
      if(this.instance===instance){
        const module=instance.getEmscripten().Module
        if(this.paused)module._cmd_pause()
        else module._cmd_unpause()
      }
    }
  }
  dispose(){
    this.stateLoader.cancel()
    this.generation++
    const instance=this.instance,abort=this.abort
    this.instance=null;this.abort=null
    abort?.abort()
    try{if(instance&&instance.getStatus()!=='terminated')instance.exit({removeCanvas:false})}catch(e){console.warn('[Arcade] 退出核心失败',e)}
    this.canvas.style.removeProperty=this.removeProperty
    this.canvas.style.cssText=this.css
    this.paused=false;this.muted=false;this.rotation=0;this.geometryAspect=4/3
  }
}
