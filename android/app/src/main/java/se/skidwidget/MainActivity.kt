package se.skidwidget

import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import se.skidwidget.ui.RaceListScreen
import se.skidwidget.widget.NextRaceReceiver
import se.skidwidget.widget.RaceListReceiver
import se.skidwidget.widget.RefreshWorker

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        RefreshWorker.schedule(this)
        setContent {
            MaterialTheme(colorScheme = if (isSystemInDarkTheme()) darkColorScheme() else lightColorScheme()) {
                RaceListScreen(
                    repository = Graph.repository(this),
                    onOpen = { url -> startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url))) },
                    onRefreshed = { RefreshWorker.updateWidgets(this) },
                    onPinWidget = ::pinWidget,
                )
            }
        }
    }

    /** Ber startskärmen lägga till widgeten (Android 8+, om startskärmen stöder det). */
    private fun pinWidget(large: Boolean) {
        val manager = AppWidgetManager.getInstance(this)
        val receiver = if (large) RaceListReceiver::class.java else NextRaceReceiver::class.java
        if (manager.isRequestPinAppWidgetSupported) {
            manager.requestPinAppWidget(ComponentName(this, receiver), null, null)
        }
    }
}
