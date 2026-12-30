import './styles.css'
import { createApp, type Component } from 'vue'
import { configureWebInteractions } from '../../player-ui/interaction'
export { default as ConsoleView } from './ConsoleView.vue'
export { registerConsoleRunnerFactory, type ConsoleRunner } from './runner'
export { systems, RETRO, PADMAP, type ConsoleSystem, type NativeConsoleSystem, type Action } from './systems'
export type { SavedGame } from './store'
export { accessPspStorage, registerPspStorage, type PspStorageRequest } from './store'
export function mountConsoleApp(component: Component) {
  configureWebInteractions()
  document.documentElement.dataset.theme = 'light'
  return createApp(component).mount('#app')
}
