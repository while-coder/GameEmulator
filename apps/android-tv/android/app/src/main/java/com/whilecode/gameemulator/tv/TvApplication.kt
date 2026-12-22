package com.whilecode.gameemulator.tv

import android.app.Application
import com.whilecode.gameemulator.nativecore.RomStorage
import org.mozilla.geckoview.GeckoRuntime
import org.mozilla.geckoview.GeckoRuntimeSettings

class TvApplication : Application() {
    // One runtime and asset server per process, surviving Activity recreation.
    val runtime: GeckoRuntime by lazy {
        GeckoRuntime.create(this, GeckoRuntimeSettings.Builder()
            .remoteDebuggingEnabled(BuildConfig.DEBUG)
            .consoleOutput(BuildConfig.DEBUG)
            .build())
    }
    private val romStorage by lazy { RomStorage(filesDir) }
    private var server: AssetServer? = null
    fun setNativeHandler(handler: ((String, String, ByteArray) -> AssetServer.NativeResponse)?) {
        server?.nativeHandler = { method, path, body ->
            if (path.startsWith("/native/roms/")) {
                AssetServer.NativeResponse(romStorage.request(method, path, body), "application/octet-stream")
            } else {
                checkNotNull(handler) { "原生模拟器尚未启动" }.invoke(method, path, body)
            }
        }
    }
    fun startServer() {
        if (server == null) server = AssetServer { assets.open("www/$it") }
    }
}
