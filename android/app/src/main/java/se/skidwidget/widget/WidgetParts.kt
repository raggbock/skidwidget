package se.skidwidget.widget

import android.content.Context
import androidx.compose.runtime.Composable
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.glance.GlanceModifier
import androidx.glance.GlanceTheme
import androidx.glance.Image
import androidx.glance.ImageProvider
import androidx.glance.action.actionStartActivity
import androidx.glance.action.clickable
import androidx.glance.appwidget.action.actionRunCallback
import androidx.glance.layout.Alignment
import androidx.glance.layout.Column
import androidx.glance.layout.Row
import androidx.glance.layout.Spacer
import androidx.glance.layout.fillMaxWidth
import androidx.glance.layout.padding
import androidx.glance.layout.size
import androidx.glance.layout.width
import androidx.glance.text.FontWeight
import androidx.glance.text.Text
import androidx.glance.text.TextStyle
import se.skidwidget.Graph
import se.skidwidget.MainActivity
import se.skidwidget.R
import se.skidwidget.data.Race
import se.skidwidget.data.RacesPayload
import se.skidwidget.data.formatSvenskar
import se.skidwidget.data.formatTime
import se.skidwidget.data.formatTv
import se.skidwidget.data.formatUpdated
import se.skidwidget.data.hasProblem
import java.time.Instant

val openApp get() = actionStartActivity<MainActivity>()

fun loadCached(context: Context): RacesPayload? = Graph.repository(context).cached()

fun sportIcon(race: Race) = if (race.sport == "skidskytte") R.drawable.ic_target else R.drawable.ic_ski

@Composable
fun RaceRow(race: Race, maxSwedes: Int) {
    Row(GlanceModifier.fillMaxWidth().padding(vertical = 3.dp), verticalAlignment = Alignment.Top) {
        Text(
            formatTime(race),
            style = TextStyle(fontWeight = FontWeight.Bold, fontSize = 14.sp, color = GlanceTheme.colors.onSurface),
            modifier = GlanceModifier.width(52.dp),
        )
        Image(ImageProvider(sportIcon(race)), contentDescription = null, modifier = GlanceModifier.size(16.dp))
        Spacer(GlanceModifier.width(6.dp))
        Column(GlanceModifier.defaultWeight()) {
            Text(
                "${race.ort} · ${race.gren} · ${race.klass}", maxLines = 1,
                style = TextStyle(fontSize = 13.sp, fontWeight = FontWeight.Medium, color = GlanceTheme.colors.onSurface),
            )
            Text(
                formatSvenskar(race, maxSwedes), maxLines = 1,
                style = TextStyle(fontSize = 12.sp, color = GlanceTheme.colors.primary),
            )
            Text(
                formatTv(race), maxLines = 1,
                style = TextStyle(fontSize = 12.sp, color = GlanceTheme.colors.onSurfaceVariant),
            )
        }
    }
}

@Composable
fun Footer(payload: RacesPayload?) {
    val stale = payload == null || hasProblem(payload, Instant.now())
    Row(GlanceModifier.fillMaxWidth().padding(top = 4.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(
            payload?.let { formatUpdated(it) } ?: "Hämtar…",
            style = TextStyle(
                fontSize = 11.sp,
                color = if (stale) GlanceTheme.colors.error else GlanceTheme.colors.onSurfaceVariant,
            ),
            modifier = GlanceModifier.defaultWeight(),
        )
        Image(
            ImageProvider(R.drawable.ic_refresh), contentDescription = "Uppdatera",
            modifier = GlanceModifier.size(22.dp).clickable(actionRunCallback<RefreshAction>()),
        )
    }
}
