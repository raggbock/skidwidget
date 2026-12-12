package se.skidwidget.ui

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import se.skidwidget.data.Race
import se.skidwidget.data.RaceRepository
import se.skidwidget.data.STHLM
import se.skidwidget.data.dayLabel
import se.skidwidget.data.formatTime
import se.skidwidget.data.formatTv
import se.skidwidget.data.formatUpdated
import se.skidwidget.data.groupByDay
import java.time.LocalDate

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun RaceListScreen(
    repository: RaceRepository,
    onOpen: (String) -> Unit,
    onRefreshed: suspend () -> Unit,
    onPinWidget: (large: Boolean) -> Unit,
) {
    var payload by remember { mutableStateOf(repository.cached()) }
    var refreshing by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()

    suspend fun refresh() {
        refreshing = true
        repository.refresh()
            .onSuccess { payload = it; error = null }
            .onFailure { error = "Kunde inte uppdatera – visar sparad data" }
        onRefreshed()
        refreshing = false
    }

    LaunchedEffect(Unit) { refresh() }

    Surface(Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.background) {
        PullToRefreshBox(
            isRefreshing = refreshing,
            onRefresh = { scope.launch { refresh() } },
            modifier = Modifier.safeDrawingPadding(),
        ) {
            val today = LocalDate.now(STHLM)
            LazyColumn(Modifier.fillMaxSize().padding(horizontal = 16.dp)) {
                item {
                    Text("Längd & skidskytte", style = MaterialTheme.typography.headlineSmall, modifier = Modifier.padding(top = 16.dp))
                    Text(
                        payload?.let { formatUpdated(it) } ?: "Hämtar…",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                    error?.let { Text(it, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall) }
                    payload?.fel?.values?.firstOrNull()?.let {
                        Text("Datakälla: $it", color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall)
                    }
                    Row {
                        TextButton(onClick = { onPinWidget(false) }) { Text("+ Liten widget") }
                        TextButton(onClick = { onPinWidget(true) }) { Text("+ Stor widget") }
                    }
                }
                val days = groupByDay(payload?.races.orEmpty())
                if (payload != null && days.isEmpty()) {
                    item { Text("Inga lopp kommande 7 dagar", Modifier.padding(top = 24.dp)) }
                }
                days.forEach { (day, races) ->
                    item {
                        Text(
                            dayLabel(day, today), style = MaterialTheme.typography.titleMedium,
                            color = MaterialTheme.colorScheme.primary, modifier = Modifier.padding(top = 20.dp, bottom = 4.dp),
                        )
                    }
                    items(races, key = { it.id }) { race ->
                        RaceCard(race, onOpen)
                        HorizontalDivider()
                    }
                }
            }
        }
    }
}

@Composable
private fun RaceCard(race: Race, onOpen: (String) -> Unit) {
    Row(Modifier.fillMaxWidth().clickable { if (race.kalla.isNotBlank()) onOpen(race.kalla) }.padding(vertical = 10.dp)) {
        Text(formatTime(race), fontWeight = FontWeight.Bold, modifier = Modifier.width(64.dp))
        Column(Modifier.weight(1f)) {
            Text("${race.ort} (${race.land}) · ${race.serie}", style = MaterialTheme.typography.labelMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant)
            Text("${race.gren} · ${race.klass}", fontWeight = FontWeight.Medium)
            when {
                !race.startlistaKlar -> Text("Startlista ej klar", color = MaterialTheme.colorScheme.onSurfaceVariant)
                race.svenskar.isEmpty() -> Text("Inga svenskar", color = MaterialTheme.colorScheme.onSurfaceVariant)
                else -> race.svenskar.forEach { a ->
                    Text(listOfNotNull(a.startnr?.let { "#$it" }, a.namn).joinToString("  "),
                        color = MaterialTheme.colorScheme.primary)
                }
            }
            Text("📺 " + formatTv(race), style = MaterialTheme.typography.bodySmall)
        }
    }
}
