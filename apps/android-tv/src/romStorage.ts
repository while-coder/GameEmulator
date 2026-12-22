import { httpNativeTransport } from '@game-emulator/android-native/transport'
import { registerNativeRomStorage } from '../../../packages/shared/romStorage'

// The Vite preview uses the browser library. The packaged app uses GeckoView's asset origin.
if (location.origin === 'http://127.0.0.1:17864') {
  registerNativeRomStorage(httpNativeTransport)
}
