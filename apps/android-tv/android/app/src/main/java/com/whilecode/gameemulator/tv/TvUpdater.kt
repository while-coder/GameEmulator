package com.whilecode.gameemulator.tv

import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.SystemClock
import android.provider.Settings
import androidx.core.content.FileProvider
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.FutureTask
import java.util.concurrent.TimeUnit
import java.util.concurrent.locks.ReentrantLock
import org.json.JSONObject

internal class TvUpdater(private val activity: MainActivity) {
    private val context = activity.applicationContext
    private val directory = File(context.cacheDir, "updates")
    private val apk = File(directory, "update.apk")
    private data class DownloadProgress(val version: String, val downloaded: Long, val total: Long?)
    @Volatile private var progress: DownloadProgress? = null

    fun handle(method: String, path: String, body: ByteArray): AssetServer.NativeResponse {
        require(method == "POST")
        check(!BuildConfig.DEBUG) { "调试版请通过调试渠道安装新版" }
        val result = when (path) {
            "/native/app/update/permission" ->
                JSONObject().put("granted", context.packageManager.canRequestPackageInstalls())
            "/native/app/update/request-permission" -> {
                val intent = Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${context.packageName}"))
                launch(intent, "无法打开安装授权设置")
                JSONObject()
            }
            else -> handlePackage(path, body.toString(Charsets.UTF_8))
        }
        return AssetServer.NativeResponse(result.toString().toByteArray(), "application/json")
    }

    private fun handlePackage(path: String, version: String): JSONObject {
        val parts = version.split('.')
        require(parts.size == 3 && parts.all { it.matches(Regex("0|[1-9][0-9]{0,2}")) }) { "更新版本无效" }
        val code = parts[0].toInt() * 1_000_000 + parts[1].toInt() * 1_000 + parts[2].toInt()
        require(code > BuildConfig.VERSION_CODE) { "安装包版本必须高于当前版本" }
        if (path == "/native/app/update/progress") {
            return JSONObject().apply {
                progress?.takeIf { it.version == version }?.let {
                    put("progress", JSONObject().put("downloaded", it.downloaded)
                        .put("total", it.total ?: JSONObject.NULL))
                }
            }
        }
        check(updateLock.tryLock()) { "应用正在处理更新，请稍后重试" }
        try {
            check(context.packageManager.canRequestPackageInstalls()) { "请先允许安装未知应用" }
            when (path) {
                "/native/app/update/download" -> download(version, code)
                "/native/app/update/install" -> install(code)
                else -> error("未知更新操作")
            }
        } finally {
            updateLock.unlock()
        }
        return JSONObject()
    }

    private fun download(version: String, code: Int) {
        if (validPackage(apk, code)) return
        check(directory.isDirectory || directory.mkdirs()) { "无法创建更新目录" }
        val partial = File(directory, "update-part.apk")
        val connection = URL(
            "https://github.com/while-coder/GameEmulator/releases/download/v$version/GameEmulator_${version}_android-tv.apk"
        ).openConnection() as HttpURLConnection
        connection.connectTimeout = 15_000
        connection.readTimeout = 30_000
        val deadline = SystemClock.elapsedRealtime() + 28 * 60_000L
        progress = DownloadProgress(version, 0, null)
        try {
            check(connection.responseCode == HttpURLConnection.HTTP_OK) { "安装包下载失败（HTTP ${connection.responseCode}）" }
            val length = connection.contentLengthLong.takeIf { it >= 0 }
            check(length == null || length <= maxApkBytes) { "更新安装包过大" }
            progress = DownloadProgress(version, 0, length)
            connection.inputStream.use { input ->
                partial.outputStream().use { output ->
                    val buffer = ByteArray(64 * 1024)
                    var total = 0L
                    while (true) {
                        val count = input.read(buffer)
                        if (count < 0) break
                        check(SystemClock.elapsedRealtime() < deadline) { "下载更新超时，请重试" }
                        total += count
                        check(total <= maxApkBytes) { "更新安装包过大" }
                        output.write(buffer, 0, count)
                        progress = DownloadProgress(version, total, length)
                    }
                    check(length == null || total == length) { "安装包未下载完整" }
                }
            }
            check(validPackage(partial, code)) { "安装包的应用、版本或签名校验失败" }
            check(partial.renameTo(apk)) { "无法保存更新安装包" }
        } finally {
            progress = null
            connection.disconnect()
            partial.delete()
        }
    }

    @Suppress("DEPRECATION")
    private fun validPackage(file: File, code: Int): Boolean {
        if (!file.isFile) return false
        val manager = context.packageManager
        val archive = manager.getPackageArchiveInfo(file.path, PackageManager.GET_SIGNATURES) ?: return false
        if (archive.packageName != context.packageName || archive.versionCode != code) return false
        val installed = manager.getPackageInfo(context.packageName, PackageManager.GET_SIGNATURES)
        val signatures = installed.signatures.orEmpty().toSet()
        return signatures.isNotEmpty() && signatures == archive.signatures.orEmpty().toSet()
    }

    private fun install(code: Int) {
        check(validPackage(apk, code)) { "更新安装包无效，请重新下载" }
        val uri = FileProvider.getUriForFile(context, "${context.packageName}.updates", apk)
        val intent = Intent(Intent.ACTION_VIEW).setDataAndType(uri, "application/vnd.android.package-archive")
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        launch(intent, "无法打开系统安装器")
    }

    private fun launch(intent: Intent, errorMessage: String) {
        val action = FutureTask { activity.startActivity(intent) }
        activity.runOnUiThread(action)
        try {
            action.get(5, TimeUnit.SECONDS)
        } catch (error: Exception) {
            action.cancel(false)
            throw IllegalStateException(errorMessage, error)
        }
    }

    private companion object {
        const val maxApkBytes = 1024L * 1024 * 1024
        val updateLock = ReentrantLock()
    }
}
