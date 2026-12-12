package se.skidwidget.widget

import android.content.Context
import androidx.glance.appwidget.updateAll
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import se.skidwidget.Graph
import java.util.concurrent.TimeUnit

class RefreshWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result {
        Graph.repository(applicationContext).refresh()
        updateWidgets(applicationContext)
        // Misslyckad hämtning: widgeten är redan omritad med cachen; nästa period försöker igen.
        return Result.success()
    }

    companion object {
        private const val PERIODIC = "race-refresh"
        private const val ONCE = "race-refresh-now"
        // Inget nätverkskrav: även offline ska widgeten ritas om (dagsrubriker, "gammal data"-färg).

        fun schedule(context: Context) {
            val req = PeriodicWorkRequestBuilder<RefreshWorker>(30, TimeUnit.MINUTES).build()
            WorkManager.getInstance(context)
                .enqueueUniquePeriodicWork(PERIODIC, ExistingPeriodicWorkPolicy.KEEP, req)
        }

        fun refreshNow(context: Context) {
            val req = OneTimeWorkRequestBuilder<RefreshWorker>().build()
            WorkManager.getInstance(context).enqueueUniqueWork(ONCE, ExistingWorkPolicy.REPLACE, req)
        }

        suspend fun updateWidgets(context: Context) {
            NextRaceWidget().updateAll(context)
            RaceListWidget().updateAll(context)
        }
    }
}
