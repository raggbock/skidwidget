package se.skidwidget.widget

import android.content.Context
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.glance.GlanceId
import androidx.glance.GlanceModifier
import androidx.glance.GlanceTheme
import androidx.glance.action.clickable
import androidx.glance.appwidget.GlanceAppWidget
import androidx.glance.appwidget.cornerRadius
import androidx.glance.appwidget.provideContent
import androidx.glance.background
import androidx.glance.layout.Column
import androidx.glance.layout.fillMaxSize
import androidx.glance.layout.padding
import androidx.glance.text.Text
import androidx.glance.text.TextStyle
import se.skidwidget.data.startInstant
import java.time.Duration
import java.time.Instant

class NextRaceWidget : GlanceAppWidget() {
    override suspend fun provideGlance(context: Context, id: GlanceId) {
        val payload = loadCached(context)
        val now = Instant.now()
        // Nästa lopp = första som inte startade för mer än 2 h sedan.
        val next = payload?.races?.firstOrNull { it.startInstant().plus(Duration.ofHours(2)).isAfter(now) }
        provideContent {
            GlanceTheme {
                Column(
                    GlanceModifier.fillMaxSize().background(GlanceTheme.colors.surface)
                        .cornerRadius(16.dp).padding(10.dp).clickable(openApp),
                ) {
                    when {
                        payload == null -> Text("Hämtar…", style = TextStyle(color = GlanceTheme.colors.onSurface))
                        next == null -> Text(
                            "Inga lopp kommande 7 dagar",
                            style = TextStyle(fontSize = 13.sp, color = GlanceTheme.colors.onSurface),
                        )
                        else -> RaceRow(next, maxSwedes = 2)
                    }
                    Footer(payload)
                }
            }
        }
    }
}
