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
import androidx.glance.appwidget.lazy.LazyColumn
import androidx.glance.appwidget.lazy.items
import androidx.glance.appwidget.provideContent
import androidx.glance.background
import androidx.glance.layout.Column
import androidx.glance.layout.fillMaxSize
import androidx.glance.layout.fillMaxWidth
import androidx.glance.layout.padding
import androidx.glance.text.FontWeight
import androidx.glance.text.Text
import androidx.glance.text.TextStyle
import se.skidwidget.data.Race
import se.skidwidget.data.STHLM
import se.skidwidget.data.dayLabel
import se.skidwidget.data.groupByDay
import java.time.LocalDate

private sealed interface Item {
    data class Header(val text: String) : Item
    data class Entry(val race: Race) : Item
}

class RaceListWidget : GlanceAppWidget() {
    override suspend fun provideGlance(context: Context, id: GlanceId) {
        val payload = loadCached(context)
        val today = LocalDate.now(STHLM)
        val items = groupByDay(payload?.races.orEmpty()).flatMap { (day, races) ->
            listOf<Item>(Item.Header(dayLabel(day, today))) + races.map { Item.Entry(it) }
        }
        provideContent {
            GlanceTheme {
                Column(
                    GlanceModifier.fillMaxSize().background(GlanceTheme.colors.surface)
                        .cornerRadius(16.dp).padding(10.dp),
                ) {
                    Text(
                        "Längd & skidskytte",
                        style = TextStyle(fontWeight = FontWeight.Bold, fontSize = 15.sp, color = GlanceTheme.colors.onSurface),
                        modifier = GlanceModifier.clickable(openApp),
                    )
                    if (payload == null) {
                        Text("Hämtar…", style = TextStyle(color = GlanceTheme.colors.onSurface))
                    } else if (items.isEmpty()) {
                        Text("Inga lopp kommande 7 dagar", style = TextStyle(color = GlanceTheme.colors.onSurface))
                    }
                    LazyColumn(GlanceModifier.defaultWeight().fillMaxWidth()) {
                        items(items) { item ->
                            when (item) {
                                is Item.Header -> Text(
                                    item.text,
                                    style = TextStyle(fontWeight = FontWeight.Bold, fontSize = 13.sp, color = GlanceTheme.colors.secondary),
                                    modifier = GlanceModifier.padding(top = 6.dp),
                                )
                                is Item.Entry -> Column(GlanceModifier.clickable(openApp)) {
                                    RaceRow(item.race, maxSwedes = 3)
                                }
                            }
                        }
                    }
                    Footer(payload)
                }
            }
        }
    }
}
