package se.skidwidget.data

import java.time.Duration
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale

val STHLM: ZoneId = ZoneId.of("Europe/Stockholm")
private val SV = Locale.forLanguageTag("sv-SE")
private val HHMM = DateTimeFormatter.ofPattern("HH:mm")
private val STALE_AFTER = Duration.ofHours(6)

fun Race.startInstant(): Instant = Instant.parse(start)

fun formatTime(race: Race, zone: ZoneId = STHLM): String =
    if (!race.startTidKand) "Tid ej klar" else HHMM.format(race.startInstant().atZone(zone))

fun formatTv(race: Race): String {
    val tv = race.tv?.takeIf { it.isNotEmpty() } ?: return "Okänd kanal"
    val text = tv.joinToString(" / ") { listOfNotNull(it.kanal, it.stream).joinToString(" · ") }
    return if (race.tvSakerhet == "trolig") "$text trol." else text
}

private fun shortName(namn: String): String {
    val parts = namn.trim().split(" ")
    return if (parts.size < 2) namn else "${parts.first().first()}. ${parts.drop(1).joinToString(" ")}"
}

fun formatSvenskar(race: Race, max: Int): String = when {
    !race.startlistaKlar -> "Startlista ej klar"
    race.svenskar.isEmpty() -> "Inga svenskar"
    else -> {
        val shown = race.svenskar.take(max).joinToString(", ") { shortName(it.namn) }
        val rest = race.svenskar.size - max
        if (rest > 0) "$shown +$rest" else shown
    }
}

fun isStale(payload: RacesPayload, now: Instant): Boolean {
    val upd = payload.uppdaterad?.let { Instant.parse(it) } ?: return true
    return Duration.between(upd, now) > STALE_AFTER
}

fun formatUpdated(payload: RacesPayload, zone: ZoneId = STHLM, now: Instant = Instant.now()): String {
    val upd = payload.uppdaterad?.let { Instant.parse(it).atZone(zone) } ?: return "Ej uppdaterad"
    val sameDay = upd.toLocalDate() == now.atZone(zone).toLocalDate()
    val day = if (sameDay) "" else upd.dayOfWeek.getDisplayName(java.time.format.TextStyle.SHORT, SV).trimEnd('.') + " "
    val failed = listOfNotNull(
        "längd".takeIf { "fis" in payload.fel },
        "skidskytte".takeIf { "ibu" in payload.fel },
    )
    val suffix = if (failed.isEmpty()) "" else " · ${failed.joinToString(" och ")} ej uppdaterad"
    return "Uppdaterad $day${HHMM.format(upd)}$suffix"
}

/** Varningsfärg i widgeten: gammal data eller någon källa som inte gick att uppdatera. */
fun hasProblem(payload: RacesPayload, now: Instant): Boolean = isStale(payload, now) || payload.fel.isNotEmpty()

fun groupByDay(races: List<Race>, zone: ZoneId = STHLM): Map<LocalDate, List<Race>> =
    races.sortedWith(compareBy({ it.start }, { it.id }))
        .groupBy { it.startInstant().atZone(zone).toLocalDate() }
        .toSortedMap()

fun dayLabel(day: LocalDate, today: LocalDate): String = when (day) {
    today -> "Idag"
    today.plusDays(1) -> "Imorgon"
    else -> {
        val wd = day.dayOfWeek.getDisplayName(java.time.format.TextStyle.SHORT, SV).trimEnd('.')
        val mon = day.month.getDisplayName(java.time.format.TextStyle.SHORT, SV).trimEnd('.')
        "${wd.replaceFirstChar { it.uppercase() }} ${day.dayOfMonth} $mon"
    }
}
