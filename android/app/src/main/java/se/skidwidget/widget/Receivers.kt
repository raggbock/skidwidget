package se.skidwidget.widget

import android.content.Context
import androidx.glance.appwidget.GlanceAppWidgetReceiver

class NextRaceReceiver : GlanceAppWidgetReceiver() {
    override val glanceAppWidget = NextRaceWidget()
    override fun onEnabled(context: Context) {
        super.onEnabled(context)
        RefreshWorker.schedule(context)
        RefreshWorker.refreshNow(context)
    }
}

class RaceListReceiver : GlanceAppWidgetReceiver() {
    override val glanceAppWidget = RaceListWidget()
    override fun onEnabled(context: Context) {
        super.onEnabled(context)
        RefreshWorker.schedule(context)
        RefreshWorker.refreshNow(context)
    }
}
