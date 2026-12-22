package com.whilecode.gameemulator.nativecore

import android.system.Os
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileNotFoundException
import java.io.RandomAccessFile
import java.nio.ByteBuffer

/** The same file and request format is used by the desktop and iOS app. */
class RomStorage(private val filesDir: File) {

    companion object {
        private const val CHUNK = 1024 * 1024
        private const val PREFIX = 36
        private const val MAX_ROM = 2L * 1024 * 1024 * 1024 + CHUNK
        private val platforms = setOf("nes", "arcade", "gba", "sfc", "ps1", "psp")
        private val extensions = mapOf("roms" to "rom", "saver" to "sav", "catalog" to "catalog", "covers" to "cover")
        private val keyPattern = Regex("[0-9a-f]{64}")
        private val revisionPattern = Regex("[0-9a-f]{32}")
    }

    private fun readHeader(file: RandomAccessFile): ByteArray {
        val prefix = ByteArray(PREFIX).also { file.readFully(it) }
        val length = ByteBuffer.wrap(prefix, 32, 4).int
        require(length in 1..CHUNK - PREFIX) { "无效的游戏文件元数据" }
        return prefix.copyOf(PREFIX + length).also { file.readFully(it, PREFIX, length) }
    }

    private fun list(directory: File, extension: String): ByteArray {
        val headers = JSONArray()
        val expired = System.currentTimeMillis() - 86400000
        for (file in directory.listFiles().orEmpty()) {
            if (file.extension == "part" && file.lastModified() < expired) file.delete()
            if (file.extension == extension) runCatching {
                val header = RandomAccessFile(file, "r").use { readHeader(it) }
                headers.put(JSONObject(String(header, PREFIX, header.size - PREFIX, Charsets.UTF_8)))
            }
        }
        return headers.toString().toByteArray()
    }

    fun request(method: String, path: String, bytes: ByteArray): ByteArray {
        require(path.startsWith("/native/roms/") && bytes.size <= CHUNK) { "无效的游戏存储请求" }
        val parts = path.removePrefix("/native/roms/").split('/')
        require(parts.size >= 2 && parts[0] in platforms) { "无效的游戏平台" }
        val extension = requireNotNull(extensions[parts[1]]) { "无效的游戏存储表" }
        val directory = File(filesDir, "${parts[0]}-library/${parts[1]}")
        if (parts.size == 2 && method == "GET") return list(directory, extension)
        require(parts.size >= 4 && keyPattern.matches(parts[2])) { "无效的游戏存储键" }
        val key = parts[2]
        val saved = File(directory, "$key.$extension")
        fun revision(): String = parts[4].also { require(revisionPattern.matches(it)) }
        fun staged(value: String) = File(directory, "$key-$value.part")
        when (parts[3]) {
            "header" -> {
                require(method == "GET" && parts.size == 4)
                return try { RandomAccessFile(saved, "r").use { readHeader(it) } }
                catch (error: FileNotFoundException) {
                    if (saved.exists()) throw error
                    ByteArray(0)
                }
            }
            "read" -> {
                require(method == "GET" && parts.size == 7)
                val version = revision()
                val offset = parts[5].toLong()
                val length = parts[6].toInt()
                require(offset in 0..MAX_ROM && length in 0..CHUNK)
                return RandomAccessFile(saved, "r").use { file ->
                    val actual = ByteArray(32).also { file.readFully(it) }
                    check(actual.contentEquals(version.toByteArray())) { "游戏文件在读取期间已更新" }
                    file.seek(offset)
                    ByteArray(length).also { file.readFully(it) }
                }
            }
            "upload" -> {
                require(method == "POST" && parts.size == 6 && bytes.isNotEmpty())
                val version = revision()
                val offset = parts[5].toLong()
                require(offset in 0..MAX_ROM - bytes.size)
                val pathToWrite = staged(version)
                if (offset == 0L) {
                    require(bytes.size >= 32 && bytes.copyOfRange(0, 32).contentEquals(version.toByteArray()))
                    directory.mkdirs()
                    check(pathToWrite.createNewFile()) { "游戏文件已在写入" }
                }
                check(pathToWrite.isFile) { "游戏缓存任务已关闭" }
                RandomAccessFile(pathToWrite, "rw").use { file ->
                    check(file.length() == offset) { "游戏文件传输中断" }
                    file.seek(offset)
                    file.write(bytes)
                }
            }
            "commit" -> {
                require(method == "POST" && parts.size == 6)
                val length = parts[5].toLong()
                require(length in 1..MAX_ROM)
                val temp = staged(revision())
                check(temp.isFile) { "游戏缓存任务已关闭" }
                RandomAccessFile(temp, "rw").use { file ->
                    val header = readHeader(file)
                    val files = JSONObject(String(header, PREFIX, header.size - PREFIX, Charsets.UTF_8)).getJSONArray("files")
                    var total = header.size.toLong()
                    for (index in 0 until files.length()) {
                        val size = files.getJSONObject(index).getLong("size")
                        require(size in 0..MAX_ROM - total)
                        total += size
                    }
                    check(length == total && length == file.length()) { "游戏文件不完整" }
                    file.fd.sync()
                }
                Os.rename(temp.path, saved.path)
            }
            "discard" -> {
                require(method == "POST" && parts.size == 5)
                delete(staged(revision()))
            }
            "remove" -> {
                require(method == "POST" && parts.size == 4)
                delete(saved)
            }
            else -> error("无效的游戏存储操作")
        }
        return ByteArray(0)
    }

    private fun delete(file: File) {
        check(file.delete() || !file.exists()) { "无法删除游戏文件" }
    }
}
