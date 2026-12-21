import { startConsole } from './console'
import { closeLoopbackPspPlayer, connectPspStorage, isLoopbackPspPlayer } from './pspStorage'
import { mountConsoleApp } from '@game-emulator/console'
import { defineComponent, h } from 'vue'
import PlayerEntryError from '../../../packages/player-ui/PlayerEntryError.vue'

async function start() {
  try {
    startConsole('psp', isLoopbackPspPlayer() ? await connectPspStorage() : undefined)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    mountConsoleApp(defineComponent({
      setup: () => () => h(PlayerEntryError, { message, onBack: closeLoopbackPspPlayer }),
    }))
  }
}
void start()
