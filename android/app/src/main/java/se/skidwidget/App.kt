package se.skidwidget

import android.content.Context
import okhttp3.OkHttpClient
import se.skidwidget.data.RaceRepository
import java.util.concurrent.TimeUnit

object Graph {
    private val http by lazy {
        OkHttpClient.Builder().callTimeout(30, TimeUnit.SECONDS).build()
    }

    fun repository(context: Context) =
        RaceRepository(context.applicationContext.filesDir, http, BuildConfig.API_BASE_URL)
}
