package se.skidwidget.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Instant
import java.time.LocalDate

fun race(
    id: String = "fis-1",
    start: String = "2026-11-29T09:00:00.000Z",
    startTidKand: Boolean = true,
    svenskar: List<Athlete> = emptyList(),
    startlistaKlar: Boolean = true,
    tv: List<TvInfo>? = null,
    tvSakerhet: String? = null,
) = Race(
    id = id, sport = "langd", serie = "Världscupen", ort = "Ruka", land = "FIN",
    gren = "20 km masstart fri stil", klass = "Herrar", start = start, startTidKand = startTidKand,
    svenskar = svenskar, startlistaKlar = startlistaKlar, tv = tv, tvSakerhet = tvSakerhet, kalla = "",
)

class FormatTest {
    @Test fun formatTime_convertsToStockholm() =
        assertEquals("10:00", formatTime(race()))

    @Test fun formatTime_unknownTime() =
        assertEquals("Tid ej klar", formatTime(race(startTidKand = false)))

    @Test fun formatTv_confirmed() = assertEquals(
        "SVT2 · SVT Play",
        formatTv(race(tv = listOf(TvInfo("SVT2", "SVT Play")), tvSakerhet = "bekraftad")),
    )

    @Test fun formatTv_probable() = assertEquals(
        "SVT2 trol.",
        formatTv(race(tv = listOf(TvInfo("SVT2", null)), tvSakerhet = "trolig")),
    )

    @Test fun formatTv_unknown() = assertEquals("Okänd kanal", formatTv(race()))

    @Test fun formatSvenskar_truncates() {
        val names = listOf("Ebba Andersson", "Frida Karlsson", "Linn Svahn", "Moa Ilar", "Jonna Sundling")
        assertEquals(
            "E. Andersson, F. Karlsson +3",
            formatSvenskar(race(svenskar = names.map { Athlete(it, 1) }), max = 2),
        )
    }

    @Test fun formatSvenskar_notPublished() =
        assertEquals("Startlista ej klar", formatSvenskar(race(startlistaKlar = false), max = 2))

    @Test fun formatSvenskar_none() =
        assertEquals("Inga svenskar", formatSvenskar(race(startlistaKlar = true), max = 2))

    @Test fun isStale_after6h() {
        val p = RacesPayload("2026-11-29T06:00:00.000Z", emptyList(), emptyMap())
        assertTrue(isStale(p, Instant.parse("2026-11-29T12:01:00Z")))
        assertFalse(isStale(p, Instant.parse("2026-11-29T11:59:00Z")))
        assertTrue(isStale(p.copy(uppdaterad = null), Instant.parse("2026-11-29T07:00:00Z")))
    }

    @Test fun groupByDay_usesStockholmDate() {
        val g = groupByDay(listOf(race(id = "a", start = "2026-11-28T23:30:00.000Z"), race(id = "b", start = "2026-11-29T09:00:00.000Z")))
        assertEquals(listOf(LocalDate.parse("2026-11-29")), g.keys.toList())
        assertEquals(listOf("a", "b"), g.values.first().map { it.id })
    }

    @Test fun dayLabel_relative() {
        val today = LocalDate.parse("2026-11-29")
        assertEquals("Idag", dayLabel(today, today))
        assertEquals("Imorgon", dayLabel(LocalDate.parse("2026-11-30"), today))
        assertEquals("Lör 5 dec", dayLabel(LocalDate.parse("2026-12-05"), today))
    }

    @Test fun formatUpdated_showsDayWhenNotToday() {
        val p = RacesPayload("2026-11-27T07:15:00.000Z", emptyList(), emptyMap())
        assertEquals("Uppdaterad 08:15", formatUpdated(p, now = Instant.parse("2026-11-27T20:00:00Z")))
        assertEquals("Uppdaterad fre 08:15", formatUpdated(p, now = Instant.parse("2026-11-29T20:00:00Z")))
    }

    @Test fun formatUpdated_flagsFailedSource() {
        val p = RacesPayload("2026-11-27T07:15:00.000Z", emptyList(), mapOf("fis" to "HTTP 502"))
        val now = Instant.parse("2026-11-27T08:00:00Z")
        assertEquals("Uppdaterad 08:15 · längd ej uppdaterad", formatUpdated(p, now = now))
        assertEquals(
            "Uppdaterad 08:15 · skidskytte ej uppdaterad",
            formatUpdated(p.copy(fel = mapOf("ibu" to "x")), now = now),
        )
        assertTrue(hasProblem(p, now))
    }
}
