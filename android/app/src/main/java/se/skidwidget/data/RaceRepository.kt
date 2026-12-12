package se.skidwidget.data

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import okhttp3.OkHttpClient
import okhttp3.Request
import java.io.File
import java.io.IOException

class RaceRepository(
    private val dir: File,
    private val http: OkHttpClient,
    private val baseUrl: String,
) {
    private val json = Json { ignoreUnknownKeys = true }
    private val cacheFile get() = File(dir, "races.json")

    suspend fun refresh(): Result<RacesPayload> = withContext(Dispatchers.IO) {
        runCatching {
            val req = Request.Builder().url("$baseUrl/api/races").build()
            val text = http.newCall(req).execute().use { res ->
                if (!res.isSuccessful) throw IOException("HTTP ${res.code}")
                res.body!!.string()
            }
            val payload = json.decodeFromString(RacesPayload.serializer(), text)
            val tmp = File(dir, "races.json.tmp")
            tmp.writeText(text)
            if (!tmp.renameTo(cacheFile)) { cacheFile.delete(); tmp.renameTo(cacheFile) }
            payload
        }
    }

    fun cached(): RacesPayload? = runCatching {
        json.decodeFromString(RacesPayload.serializer(), cacheFile.readText())
    }.getOrNull()
}
