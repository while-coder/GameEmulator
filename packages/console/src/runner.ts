/// <reference path="./env.d.ts" />
import { Nostalgist } from 'nostalgist'
import mgbaJs from './assets/mgba_libretro.js?url'
import mgbaWasm from './assets/mgba_libretro.wasm?url'
import snesJs from './assets/snes9x_libretro.js?url'
import ps1Js from './assets/ps1/pcsx_rearmed_libretro.js?url'
import ps1Wasm from './assets/ps1/pcsx_rearmed_libretro.wasm?url'
import snesWasm from './assets/snes9x_libretro.wasm?url'
import { systems, type Action, type ConsoleSystem, type NativeConsoleSystem } from './systems'
import { getBattery, putBattery, type SavedGame } from './store'
import { RetroArchStateLoader, retroArchStateLogging } from '../../shared/retroArchState'
import { wasmSaveBuilds } from '../../shared/saveBuilds'
import { setRetroArchCheats } from '../../shared/retroArchCheats'
import { captureGameFrame, preserveGameFrame } from '../../shared/gameFrame'

export interface ConsoleRunner {
  readonly build: string
  readonly nativeInput?: boolean
  onError?: (error: Error) => void
  load(game: SavedGame, signal: AbortSignal): Promise<void>
  pause(): void
  resume(): void
  reset(): void | Promise<void>
  input(player: number, action: Action, down: boolean): void
  analog?(x: number, y: number): void
  setSmoothing?(smoothing: boolean): void
  setMuted(muted: boolean): void
  setCheats?(codes: readonly string[]): void | Promise<void>
  capturePreview(): Promise<Blob | undefined>
  save(onPreview?: (preview: Blob) => void): Promise<Uint8Array>
  restore(data: Uint8Array, signal?: AbortSignal): Promise<void>
  flush(): Promise<void>
  dispose(): Promise<void>
}
type Factory = (canvas: HTMLCanvasElement, system: NativeConsoleSystem) => ConsoleRunner
let factory: Factory | undefined
export function registerConsoleRunnerFactory(value: Factory) { factory = value }
export async function createConsoleRunner(canvas: HTMLCanvasElement, system: ConsoleSystem): Promise<ConsoleRunner> {
  if (system === 'psp') {
    const { PspRunner } = await import('./pspRunner')
    return new PspRunner(canvas)
  }
  if (system === 'ps1') return new WasmConsoleRunner(canvas, system)
  return factory?.(canvas, system) ?? new WasmConsoleRunner(canvas, system)
}
const actions: Action[] = ['b', 'y', 'select', 'start', 'up', 'down', 'left', 'right', 'a', 'x', 'l', 'r']
const keys = ['z', 'a', 'rshift', 'enter', 'up', 'down', 'left', 'right', 'x', 's', 'q', 'w', 'c', 'd', 't', 'g', 'i', 'k', 'j', 'l', 'v', 'f', 'u', 'o']
const inputConfig = Object.fromEntries([0, 1].flatMap(player => actions.map((action, index) => [`input_player${player + 1}_${action}`, keys[player * actions.length + index]])))
const ps1Input = { input_player1_l2: 'm', input_player1_r2: 'n', input_player2_l2: 'h', input_player2_r2: 'b' }

class WasmConsoleRunner implements ConsoleRunner {
  readonly build: string
  private instance: Awaited<ReturnType<typeof Nostalgist.prepare>> | null = null
  private readonly stateLoader = new RetroArchStateLoader()
  private batteryKey = ''
  private running = false
  private muted = false
  private readonly css: string
  private readonly removeProperty: (name: string) => string
  private flushing: Promise<void> = Promise.resolve()
  constructor(private canvas: HTMLCanvasElement, private system: ConsoleSystem) {
    preserveGameFrame(canvas)
    this.build = wasmSaveBuilds[system]
    this.css = canvas.style.cssText; this.removeProperty = canvas.style.removeProperty.bind(canvas.style)
  }
  async load(game: SavedGame, signal: AbortSignal) {
    await this.dispose(); signal.throwIfAborted()
    this.batteryKey = `${this.system}:${game.hash}:${this.build}`
    const battery = await getBattery(this.batteryKey)
    signal.throwIfAborted()
    const ps1 = this.system === 'ps1'
    const gba = this.system === 'gba'
    const rom = { fileName: game.fileName, fileContent: game.file }
    const files = game.files ?? []
    const asContent = ({ fileName, file }: typeof files[number]) => ({ fileName, fileContent: file })
    const companionFiles = files.filter(file => file.kind !== 'bios').map(asContent)
    const bios = files.filter(file => file.kind === 'bios').map(asContent)
    let bootFailure = ''
    try {
      this.instance = await Nostalgist.prepare({
        element: this.canvas, core: systems[this.system].core, signal,
        rom: ps1 ? [rom, ...companionFiles] : rom,
        ...(bios.length ? { bios } : {}),
        ...(battery?.size ? { sram: battery } : {}),
        resolveCoreJs: () => ps1 ? ps1Js : gba ? mgbaJs : snesJs,
        resolveCoreWasm: () => ps1 ? ps1Wasm : gba ? mgbaWasm : snesWasm,
        respondToGlobalEvents: false,
        retroarchConfig: { ...inputConfig, ...retroArchStateLogging, ...(ps1 ? ps1Input : {}), video_smooth: false },
        emscriptenModule: { printErr: message => {
          this.stateLoader.readLog(message)
          if (ps1 && /failed (to load content|loading content|initializing content)|could not load content/i.test(message)) bootFailure = message
        } },
      })
      signal.throwIfAborted()
      this.instance.getOptions().signal = undefined
      await this.instance.start(); signal.throwIfAborted()
      if (bootFailure) throw new Error(`无法启动 PS1 游戏：${bootFailure}`)
      this.canvas.style.removeProperty = this.removeProperty
      this.canvas.style.width = '100%'; this.canvas.style.height = '100%'
      this.muted = false; this.running = true; this.pause()
    } catch (error) { await this.dispose(); throw error }
  }
  pause() { if (this.instance && this.running) { this.instance.pause(); this.instance.getEmscripten().Module._cmd_pause(); this.running = false } }
  resume() { if (this.instance && !this.running) { this.instance.resume(); this.instance.getEmscripten().Module._cmd_unpause(); this.running = true } }
  reset() { this.instance?.restart() }
  input(player: number, action: Action, down: boolean) { if (this.instance) { if (down) this.instance.pressDown({ button: action, player: player + 1 }); else this.instance.pressUp({ button: action, player: player + 1 }) } }
  setMuted(muted: boolean) { if (this.instance && muted !== this.muted) { this.instance.sendCommand('MUTE'); this.muted = muted } }
  setCheats(codes: readonly string[]) {
    if (!this.instance) throw new Error('请先启动游戏')
    setRetroArchCheats(this.instance.getEmscripten().Module, codes)
  }
  capturePreview() { return this.instance ? captureGameFrame(this.canvas) : Promise.resolve(undefined) }
  async save(onPreview?: (preview: Blob) => void) {
    if (!this.instance) throw new Error('请先启动游戏')
    const { state, thumbnail } = await this.instance.saveState()
    if (thumbnail?.size) onPreview?.(thumbnail)
    return new Uint8Array(await state.arrayBuffer())
  }
  async restore(data: Uint8Array, signal?: AbortSignal) {
    if (!this.instance || !data.length) throw new Error('存档不可用')
    const instance = this.instance
    const running = this.running
    try { await this.stateLoader.load(instance, new Blob([data as BlobPart]), signal) }
    finally {
      if (this.instance === instance) {
        const module = instance.getEmscripten().Module
        if (running) module._cmd_unpause()
        else module._cmd_pause()
      }
    }
  }
  flush() {
    const instance = this.instance, key = this.batteryKey
    const result = this.flushing.then(async () => {
      if (!instance || this.instance !== instance) return
      // Nostalgist.saveSRAM waits for a nonempty file even for cartridges without
      // battery RAM. RetroArch writes MEMFS synchronously; inspect its output so
      // those games can pause, switch and exit without a one-minute timeout.
      instance.getEmulator().callCommand('_cmd_savefiles')
      const fs = instance.getEmscriptenFS()
      const findSave = (directory: string): Uint8Array | undefined => {
        if (!fs.analyzePath(directory).exists) return
        for (const name of fs.readdir(directory)) {
          if (name === '.' || name === '..') continue
          const path = `${directory}/${name}`
          if (fs.isDir(fs.stat(path).mode)) { const data = findSave(path); if (data) return data }
          else if (name.endsWith('.srm') && fs.stat(path).size) return fs.readFile(path).slice()
        }
      }
      const data = findSave('/home/web_user/retroarch/userdata/saves')
      if (data?.length) await putBattery(key, new Blob([data as BlobPart]))
    })
    this.flushing = result.catch(() => {})
    return result
  }
  async dispose() {
    this.stateLoader.cancel()
    const instance = this.instance
    if (instance) {
      try { await this.flush() }
      finally { instance.exit({ removeCanvas: false }); this.instance = null; this.running = false }
    }
    this.canvas.style.removeProperty = this.removeProperty; this.canvas.style.cssText = this.css
  }
}
